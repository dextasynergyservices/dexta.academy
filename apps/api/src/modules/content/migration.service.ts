import * as c from "@dexta/pkg-contracts";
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
import { DatabaseService, hash, record } from "../../database.js";
import { requestId } from "../../operation.js";
import { SessionService } from "../identity/identity.module.js";
import { scheduleEvent } from "../notifications/index.js";
import { outstandingChecks } from "../releases/index.js";

type Migration = z.infer<typeof c.migration>;
type Commit = z.infer<typeof c.migrationCommit>;
function lessons(body: unknown) {
	return c.curriculum
		.parse(body)
		.courses.flatMap((course) =>
			course.modules.flatMap((module) => module.lessons),
		);
}
@Injectable()
export class MigrationService {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	async run(req: Request, input: Migration | Commit) {
		return this.db.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			const scopes = actor.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || !scopes.length)
				throw new ForbiddenException();
			const {
				rows: [row],
			} = await tx.query(
				`select c.id,c.state,c.revision,o.track_id,o.curriculum_id from cohort_tracks o join cohorts c on c.id=o.cohort_id where o.id=$1 and c.program_id=any($2::uuid[]) for update of c`,
				[input.scope, scopes],
			);
			if (!row) throw new NotFoundException();
			if ("mapping" in input) {
				const prior = await tx.query(
					"select fingerprint from idempotency_keys where actor_id=$1 and key=$2",
					[actor.id, input.idempotencyKey],
				);
				if (prior.rowCount) {
					if (prior.rows[0].fingerprint !== hash(JSON.stringify(input)))
						throw new ConflictException();
					return { ok: true };
				}
			}
			if (
				row.revision !== input.revision ||
				row.curriculum_id !== input.source ||
				input.source === input.target ||
				!["active", "scheduled"].includes(row.state)
			)
				throw new ConflictException();
			const { rows } = await tx.query(
				`select v.id,m.body from published_versions v join content_manifests m on m.id=v.id where v.track_id=$1 and v.kind='curriculum' and (v.id=$2 or (v.id=$3 and retired_at is null)) for share of v`,
				[row.track_id, input.source, input.target],
			);
			if (rows.length !== 2) throw new ConflictException();
			const old = lessons(rows.find((v) => v.id === input.source).body);
			const next = lessons(rows.find((v) => v.id === input.target).body);
			const {
				rows: [stats],
			} = await tx.query(
				`select (select count(*)::int from enrollments where scope_id=$1) as learners,(select count(*)::int from resource_progress p join enrollments e on p.enrollment_id=e.id where e.scope_id=$1 and p.version_id=$2) as progress,(select count(*)::int from release_plans where scope_id=$1 and version_id=$2) as releases,
(select count(*)::int from assessment_attempts a join assessment_versions v on v.id=a.assessment_id where v.scope_id=$1 and v.version_id=$2) as attempts`,
				[input.scope, input.source],
			);
			const refs = ({ id, title }: c.Lesson) => ({ id, title });
			const impact = {
				source: old.map(refs),
				target: next.map(refs),
				...stats,
			};
			const digest = hash(
				JSON.stringify([
					row.id,
					row.revision,
					input.source,
					input.target,
					impact,
				]),
			);
			if (!("mapping" in input))
				return c.migrationPreview.parse({ ...impact, digest });
			if (input.digest !== digest) throw new ConflictException();
			const from = new Set(),
				to = new Set();
			for (const pair of input.mapping) {
				const source = old.find((l) => l.id === pair.from),
					target = next.find((l) => l.id === pair.to);
				if (!source || !target || from.has(pair.from) || to.has(pair.to))
					throw new UnprocessableEntityException();
				from.add(pair.from);
				to.add(pair.to);
				const { rows: eligible } = await tx.query(
					`select e.id,array(select resource_id from resource_progress p where p.enrollment_id=e.id and p.version_id=$2 and p.lesson_id=$3 and confirmed_at is not null) as confirmations,
exists(select 1 from lesson_credits l where l.enrollment_id=e.id and l.version_id=$2 and l.lesson_id=$3) as credited
from enrollments e where e.scope_id=$1 and e.state in ('active','suspended') and not exists(select 1 from (${outstandingChecks}) checks where enrollment_id=e.id and version_id=$2 and lesson_id=$3) and
(exists(select 1 from lesson_reflections f where f.enrollment_id=e.id and f.version_id=$2 and f.lesson_id=$3 and length(trim(f.reflection))>0)
or exists(select 1 from lesson_credits l where l.enrollment_id=e.id and l.version_id=$2 and l.lesson_id=$3))`,
					[input.scope, input.source, pair.from],
				);
				const earned = eligible
					.filter(
						(row) =>
							row.credited ||
							source.resources.every(
								(resource) =>
									!resource.required || row.confirmations.includes(resource.id),
							),
					)
					.map((row) => row.id);
				if (earned.length)
					await tx.query(
						"insert into lesson_credits(enrollment_id,version_id,lesson_id,origin_enrollment,origin_version,origin_lesson,reason,actor) select id,$2,$3,id,$4,$5,$6,$7 from enrollments where id=any($1::uuid[]) on conflict do nothing",
						[
							earned,
							input.target,
							pair.to,
							input.source,
							pair.from,
							input.reason,
							actor.id,
						],
					);
				for (const resource of source.resources) {
					if (!target.resources.some((r) => r.id === resource.id)) continue;
					await tx.query(
						`insert into resource_progress(enrollment_id,version_id,lesson_id,resource_id,visited_at,confirmed_at)
select p.enrollment_id,$3,$4,p.resource_id,p.visited_at,p.confirmed_at from resource_progress p join enrollments e on p.enrollment_id=e.id where e.scope_id=$1 and p.version_id=$2 and p.lesson_id=$5 and p.resource_id=$6 and p.confirmed_at is not null on conflict do nothing`,
						[
							input.scope,
							input.source,
							input.target,
							pair.to,
							pair.from,
							resource.id,
						],
					);
				}
			}
			await tx.query(
				"insert into migration_mappings(id,scope_id,source,target,mapping,reason,actor) values($1,$2,$3,$4,$5,$6,$7)",
				[
					input.idempotencyKey,
					input.scope,
					input.source,
					input.target,
					JSON.stringify(input.mapping),
					input.reason,
					actor.id,
				],
			);
			await tx.query("update cohort_tracks set curriculum_id=$2 where id=$1", [
				input.scope,
				input.target,
			]);
			await tx.query("update cohorts set revision=revision+1 where id=$1", [
				row.id,
			]);
			await tx.query(
				"insert into learning_notices(scope_id,kind) values($1,'migration')",
				[input.scope],
			);
			await scheduleEvent(tx, "release", input.idempotencyKey, input.scope);
			await tx.query(
				"insert into idempotency_keys(actor_id,key,fingerprint,result_id) values($1,$2,$3,$2)",
				[actor.id, input.idempotencyKey, hash(JSON.stringify(input))],
			);
			await record(
				tx,
				actor.id,
				input.scope,
				requestId(req),
				"migrate-curriculum",
				input.idempotencyKey,
				input.reason,
				{
					from: input.source,
					to: input.target,
					approved: input.mapping.length,
				},
			);
			return { ok: true };
		});
	}
}
