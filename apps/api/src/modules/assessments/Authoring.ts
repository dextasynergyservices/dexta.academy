import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	UnprocessableEntityException,
} from "@nestjs/common";
import type { Request } from "express";
import { DatabaseService, record } from "../../database.js";
import { requestId } from "../../operation.js";
import { SessionService } from "../identity/identity.module.js";
import { flatten } from "../releases/index.js";
import { ReleasesService } from "../releases/releases.module.js";

@Injectable()
export class Authoring {
	constructor(
		@Inject(DatabaseService) readonly storage: DatabaseService,
		@Inject(SessionService) readonly sessions: SessionService,
		@Inject(ReleasesService) readonly releases: ReleasesService,
	) {}
	async scopes(tx: Transaction, req: Request, scope?: string) {
		const user = await this.sessions.current(req, tx);
		if (!user.staffAuthorized) throw new ForbiddenException();
		const grants = (role: string) =>
			user.grants.filter((g) => g.role === role).map((g) => g.scope);
		const rows = (
			await tx.query(
				`select o.id as scope,o.curriculum_id as version,h.name||' · '||t.name as title,m.body,
 (h.program_id=any($1::uuid[]) or o.id=any($1::uuid[])) as lead,case when h.program_id=any($1::uuid[]) or o.id=any($1::uuid[]) then exists(
 select 1 from grading_assignments ga join role_grants rg on rg.id=ga.grant_id
 where ga.enabled and ga.track_id=t.id and rg.user_id=$4 and rg.role='lead' and rg.scope_id=h.program_id
 and rg.revoked_at is null and rg.suspended_at is null for share of ga,rg
 ) else o.id=any($2::uuid[]) end as grader,
 (o.id=any($2::uuid[]) and exists(select 1 from staff_assignments where scope_id=o.id and role='evaluator' and user_id=$4)) as evaluator,
 ((o.id=any($3::uuid[]) or h.program_id=any($3::uuid[])) and exists(select 1 from staff_assignments where scope_id=o.id and role='mentor' and user_id=$4)) as mentor
 from cohort_tracks o join cohorts h on h.id=o.cohort_id join tracks t on t.id=o.track_id join content_manifests m on m.id=o.curriculum_id
 where h.state in ('draft','scheduled','active') and ($5::uuid is null or o.id=$5)
 and (o.id=any($1::uuid[]||$2::uuid[]||$3::uuid[]) or h.program_id=any($1::uuid[]||$3::uuid[])) order by h.start_date desc,o.id for share of h,o`,
				[
					grants("lead"),
					grants("evaluator"),
					grants("mentor"),
					user.id,
					scope ?? null,
				],
			)
		).rows;
		return {
			actor: user.id,
			scopes: c.academicScopes.parse(
				rows
					.filter((r) => r.lead || r.grader || r.mentor)
					.map(({ body, evaluator, mentor: _, ...r }) => ({
						...r,
						author: r.lead || evaluator,
						grader: r.grader,
						lessons: flatten(body).map(({ id, title }) => ({ id, title })),
					})),
			),
		};
	}
	academicTracks(req: Request) {
		return this.storage.db.transaction(
			async (tx) => (await this.scopes(tx, req)).scopes,
		);
	}
	run<T>(
		req: Request,
		scope: string,
		work: (tx: Transaction, s: c.AcademicScope, actor: string) => Promise<T>,
		review = false,
	) {
		return this.storage.db.transaction(async (tx) => {
			const {
				actor,
				scopes: [s],
			} = await this.scopes(tx, req, scope);
			if (!s || (!review && !s.author)) throw new ForbiddenException();
			return work(tx, s, actor);
		});
	}
	assessments(req: Request, id: string) {
		return this.run(req, id, async (tx, s) =>
			c.assessmentList.parse(
				(
					await tx.query(
						`select id,scope_id as scope,version_id as version,revision,body,published as publish,answers as keys from assessment_versions a join assessment_keys k on k.assessment_id=a.id where scope_id=$1 and version_id=$2 order by updated_at desc`,
						[id, s.version],
					)
				).rows,
			),
		);
	}
	saveAssessment(req: Request, v: c.Definition) {
		return this.run(req, v.scope, async (tx, s, actor) => {
			if (
				v.version !== s.version ||
				!c.validDefinition(v) ||
				(v.body.lesson && !s.lessons.some((l) => l.id === v.body.lesson))
			)
				throw new UnprocessableEntityException();
			if (
				v.body.rubric &&
				!(
					await tx.query(
						"select 1 from rubric_versions where scope_id=$1 and version_id=$2 and id=$3 and published",
						[v.scope, v.version, v.body.rubric],
					)
				).rowCount
			)
				throw new UnprocessableEntityException();
			await saveEdition(tx, "assessment_versions", v, actor);
			await tx.query(
				"insert into assessment_keys(assessment_id,answers) values($1,$2) on conflict(assessment_id) do update set answers=excluded.answers",
				[v.id, JSON.stringify(v.keys)],
			);
			if (v.publish) await this.releases.publishAssessment(tx, v);
			await record(
				tx,
				actor,
				v.scope,
				requestId(req),
				v.publish ? "assessment.publish" : "assessment.save",
				v.id,
				"Assessment edition",
				{ revision: v.revision + 1 },
			);
			return c.edition.parse({
				scope: v.scope,
				id: v.id,
				version: v.version,
				revision: v.revision + 1,
			});
		});
	}
}
export async function saveEdition(
	tx: Transaction,
	table: "assessment_versions" | "rubric_versions",
	v: Pick<c.Definition, "scope" | "version" | "revision" | "id" | "publish"> & {
		body: object;
	},
	actor: string,
) {
	const result = await tx.query(
		v.revision
			? `update ${table} set body=$4,published=$5,author=$6,revision=revision+1,updated_at=now() where id=$1 and scope_id=$2 and version_id=$3 and revision=$7 and not published`
			: `insert into ${table}(id,scope_id,version_id,body,published,author,revision) values($1,$2,$3,$4,$5,$6,1) on conflict do nothing`,
		[
			v.id,
			v.scope,
			v.version,
			v.body,
			v.publish,
			actor,
			...(v.revision ? [v.revision] : []),
		],
	);
	if (!result.rowCount) throw new ConflictException();
}
