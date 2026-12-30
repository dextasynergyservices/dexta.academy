import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
	UnprocessableEntityException,
} from "@nestjs/common";
import type { Request } from "express";
import type { z } from "zod";
import { DatabaseService, record } from "../../database.js";
import type { ListWindow } from "../../list-window.js";
import { requestId } from "../../operation.js";
import { optionRows } from "../../option-rows.js";
import { SessionService } from "../identity/identity.module.js";
import { ReleasesService } from "../releases/releases.module.js";

const columns =
	"v.id,v.definition_id as definition,v.version,v.revision,v.state,v.body";
const from =
	" from project_versions v join project_definitions d on v.definition_id=d.id where d.program_id=$1";
@Injectable()
export class ProjectsService {
	constructor(
		@Inject(DatabaseService) private readonly storage: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
		@Inject(ReleasesService) private readonly releases: ReleasesService,
	) {}
	private run<T>(
		req: Request,
		program: string,
		work: (tx: Transaction, actor: string) => Promise<T>,
	) {
		return this.storage.db.transaction(async (tx) => {
			const user = await this.sessions.current(req, tx);
			if (
				!user.staffAuthorized ||
				!user.grants.some(
					(g) =>
						g.role === "admin" || (g.role === "lead" && g.scope === program),
				)
			)
				throw new ForbiddenException();
			if (
				!(
					await tx.query(
						"select id from programs where id=$1 and archived_at is null for share",
						[program],
					)
				).rowCount
			)
				throw new NotFoundException();
			return work(tx, user.id);
		});
	}
	list(req: Request, q: z.infer<typeof c.projectFilter>) {
		return this.run(req, q.program, async (tx) => {
			const size = Number(q.size ?? 20);
			const { rows } = await tx.query(
				"select " +
					columns +
					from +
					" and ($2::uuid is null or v.id>$2) and ($4 or v.state<>'retired') and ($5::uuid is null or v.id=$5) order by v.id limit $3",
				[
					q.program,
					q.after ?? null,
					size + 1,
					q.archive !== "active",
					q.version ?? null,
				],
			);
			const tracks = await optionRows(
				tx,
				"select id,name as title from tracks where program_id=$1 and archived_at is null",
				[q.program],
			);
			const rubrics = await optionRows(
				tx,
				`select r.id,r.body->>'title' as title,o.track_id as track,h.name as cohort from rubric_versions r join cohort_tracks o on o.id=r.scope_id join cohorts h on h.id=o.cohort_id where r.published and h.program_id=$1`,
				[q.program],
			);
			const archived = (
				await tx.query(
					`select count(*)::int total ${from} and v.state='retired'`,
					[q.program],
				)
			).rows[0].total;
			return c.projectPage.parse({
				archived,
				items: rows.slice(0, size),
				next: rows.length > size ? rows[size - 1].id : null,
				tracks: tracks.sort((a, b) => a.title.localeCompare(b.title)),
				rubrics: rubrics.sort((a, b) => a.title.localeCompare(b.title)),
			});
		});
	}
	private async validate(tx: Transaction, program: string, b: c.ProjectBrief) {
		const tracks = await tx.query(
			"select id from tracks where program_id=$1 and id=any($2::uuid[]) and archived_at is null for share",
			[program, b.tracks],
		);
		const rubric = await tx.query(
			`select r.id from rubric_versions r join cohort_tracks o on o.id=r.scope_id join cohorts h on h.id=o.cohort_id where r.id=$1 and r.published and h.program_id=$2 and o.track_id=any($3::uuid[]) for share of r,o,h`,
			[b.rubric, program, b.tracks],
		);
		if (tracks.rowCount !== b.tracks.length || !rubric.rowCount)
			throw new UnprocessableEntityException();
	}
	private async get(tx: Transaction, program: string, id: string) {
		const [row] = (
			await tx.query(`select ${columns}${from} and v.id=$2 for update of v`, [
				program,
				id,
			])
		).rows;
		if (!row) throw new NotFoundException();
		return c.projectVersion.parse(row);
	}
	targets(
		req: Request,
		program: string,
		version: string,
		page: ListWindow = {},
	) {
		return this.run(req, program, async (tx) => {
			const v = await this.get(tx, program, version);
			if (v.state !== "published") throw new ConflictException();
			const { rows } = await tx.query(
				`select e.id,u.name,o.id as scope,h.name as cohort,t.name as track,
			array(select json_build_object('id',m.user_id,'name',person.name) from staff_assignments m join "user" person on person.id=m.user_id
			where m.role='mentor' and m.scope_id=o.id and m.user_id<>e.user_id and exists(select 1 from role_grants g where g.role='mentor' and g.user_id=m.user_id and g.scope_id in (o.id,h.program_id) and g.suspended_at is null and g.revoked_at is null) order by person.name,m.user_id) mentors
			from enrollments e join "user" u on u.id=e.user_id join cohort_tracks o on o.id=e.scope_id join tracks t on t.id=o.track_id join cohorts h on h.id=o.cohort_id and e.cohort_id=h.id
			where h.program_id=$1 and o.track_id=any($2::uuid[]) and t.archived_at is null and h.state in ('scheduled','active') and e.state='active' and o.curriculum_id is not null
			and not exists(select 1 from project_assignments a where a.version_id=$3 and a.enrollment_id=e.id)
			and ($4::uuid is null or e.id>$4) order by e.id limit $5`,
				[program, v.body.tracks, version, page.after ?? null, page.take ?? 200],
			);
			return c.targets.parse(rows);
		});
	}
	assign(req: Request, d: c.ProjectAssignment) {
		return this.run(req, d.program, async (tx, actor) => {
			const v = await this.get(tx, d.program, d.version);
			if (v.state !== "published") throw new ConflictException();
			const [target] = (
				await tx.query(
					`select o.track_id,o.id,o.curriculum_id from enrollments e join cohort_tracks o on e.scope_id=o.id join cohorts h on h.id=o.cohort_id and e.cohort_id=h.id join tracks t on t.id=o.track_id
			join staff_assignments m on m.scope_id=o.id and m.role='mentor' join role_grants g on g.user_id=m.user_id and g.role='mentor' and g.scope_id in (o.id,h.program_id) join profiles pf on pf.user_id=m.user_id
			where e.id=$1 and h.program_id=$2 and m.user_id=$3 and m.user_id<>e.user_id and g.suspended_at is null and g.revoked_at is null and pf.disabled_at is null and t.archived_at is null
			and e.state='active' and h.state in ('scheduled','active') and o.curriculum_id is not null for share of e,o,h,t,g,pf`,
					[d.enrollment, d.program, d.mentor],
				)
			).rows;
			if (!target) throw new NotFoundException();
			const specs = c.scopedSpecs(v.body, target.track_id);
			if (
				!v.body.tracks.includes(target.track_id) ||
				!specs.length ||
				specs.some((s) => s.owner === "team")
			)
				throw new UnprocessableEntityException();
			await this.releases.assignProject(
				tx,
				d,
				target.id,
				target.curriculum_id,
				v.body,
			);
			const added = await tx.query(
				"insert into project_assignments(id,version_id,enrollment_id,mentor_id) values($1,$2,$3,$4) on conflict do nothing",
				[d.id, d.version, d.enrollment, d.mentor],
			);
			if (!added.rowCount) throw new ConflictException();
			await record(
				tx,
				actor,
				target.id,
				requestId(req),
				"project.assign",
				d.id,
				"Confirm individual assignment",
				{
					version: d.version,
					enrollment: d.enrollment,
					mentor: d.mentor,
					due: d.due,
				},
			);
			return { id: d.id };
		});
	}
	save(req: Request, d: z.infer<typeof c.projectWrite>) {
		return this.run(req, d.program, async (tx, actor) => {
			await this.validate(tx, d.program, d.body);
			if (d.revision === 0) {
				let definition = d.id;
				if (d.source) {
					const prior = await this.get(tx, d.program, d.source);
					if (prior.state === "draft") throw new ConflictException();
					definition = prior.definition;
					await tx.query("select pg_advisory_xact_lock(hashtext($1))", [
						definition,
					]);
				} else if (
					!(
						await tx.query(
							"insert into project_definitions(id,program_id) values($1,$2) on conflict do nothing",
							[definition, d.program],
						)
					).rowCount
				)
					throw new ConflictException();
				const created = await tx.query(
					`insert into project_versions(id,definition_id,version,author,rubric_id,body)
select $1,$2,coalesce(max(version),0)+1,$3,$4,$5 from project_versions where definition_id=$2 on conflict do nothing`,
					[d.id, definition, actor, d.body.rubric, d.body],
				);
				if (!created.rowCount) throw new ConflictException();
			} else {
				if (d.source) throw new UnprocessableEntityException();
				const version = await this.get(tx, d.program, d.id);
				if (version.state !== "draft" || version.revision !== d.revision)
					throw new ConflictException();
				await tx.query(
					"update project_versions set body=$2,rubric_id=$3,revision=revision+1,updated_at=now() where id=$1",
					[d.id, d.body, d.body.rubric],
				);
			}
			await record(
				tx,
				actor,
				d.program,
				requestId(req),
				"project.draft",
				d.id,
				"Save project brief",
				{ source: d.source, revision: d.revision + 1 },
			);
			return this.get(tx, d.program, d.id);
		});
	}
	discard(req: Request, id: string, d: z.infer<typeof c.discardBrief>) {
		return this.run(req, d.program, async (tx, actor) => {
			const v = await this.get(tx, d.program, id);
			if (v.state !== "draft" || v.revision !== d.revision)
				throw new ConflictException();
			const removed = await tx.query(
				"delete from project_versions where id=$1 and revision=$2 and state='draft'",
				[id, d.revision],
			);
			if (!removed.rowCount) throw new ConflictException();
			await record(
				tx,
				actor,
				d.program,
				requestId(req),
				"project.discard",
				id,
				d.reason,
				{ revision: d.revision, definition: v.definition },
			);
			return { id };
		});
	}
	change(req: Request, id: string, d: z.infer<typeof c.projectTransition>) {
		return this.run(req, d.program, async (tx, actor) => {
			const v = await this.get(tx, d.program, id);
			const publish = d.action === "publish";
			if (
				v.revision !== d.revision ||
				v.state !== (publish ? "draft" : "published")
			)
				throw new ConflictException();
			if (publish) {
				await this.validate(tx, d.program, v.body);
				await tx.query(
					`insert into deliverable_specs(version_id,position,spec) select $1,ordinality,value from jsonb_array_elements($2::jsonb) with ordinality`,
					[id, JSON.stringify(v.body.deliverables)],
				);
			}
			const state = publish ? "published" : "retired";
			await tx.query(
				"update project_versions set state=$2,revision=revision+1,updated_at=now() where id=$1",
				[id, state],
			);
			await record(
				tx,
				actor,
				d.program,
				requestId(req),
				`project.${d.action}`,
				id,
				`Confirmed project ${d.action}`,
				{
					from: v.state,
					to: state,
					revision: v.revision + 1,
					rubric: v.body.rubric,
				},
			);
			return this.get(tx, d.program, id);
		});
	}
}
