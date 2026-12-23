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
import { requestId } from "../../operation.js";
import { SessionService } from "../identity/identity.module.js";
import { scheduleEvent } from "../notifications/index.js";
import { flatten, resolve } from "./index.js";
import { statusAt, validWindow } from "./window.js";

type Offering = {
	id: string;
	version: string;
	body: unknown;
	start: string;
	end: string;
	actor: string;
};
@Injectable()
export class ReleasesService {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	private run<T>(
		req: Request,
		key: { scope: string } | { release: string },
		work: (tx: Transaction, o: Offering) => Promise<T>,
	) {
		return this.db.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			const admin = actor.grants.some((g) => g.role === "admin");
			const leads = actor.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || (!admin && !leads.length))
				throw new ForbiddenException();
			const {
				rows: [o],
			} = await tx.query(
				`select o.id,o.curriculum_id as version,c.start_date::text as start,c.end_date::text as "end",m.body from cohort_tracks o join cohorts c on c.id=o.cohort_id join content_manifests m on m.id=o.curriculum_id where o.id=${"scope" in key ? "$1::uuid" : "(select scope_id from release_plans where id=$1)"} and c.state in ('draft','scheduled','active') and ($2 or c.program_id=any($3::uuid[]) or o.id=any($3::uuid[])) for update of c`,
				["scope" in key ? key.scope : key.release, admin, leads],
			);
			if (!o) throw new NotFoundException();
			return work(tx, { ...o, actor: actor.id });
		});
	}
	list(req: Request, scope: string) {
		return this.run(req, { scope }, async (tx, o) =>
			c.schedule.parse({
				start: o.start,
				end: o.end,
				version: o.version,
				teams: (
					await tx.query(
						`select m.team_id as id,min(m.team_name) as title,m.release_id as release from release_team_members m join release_plans p on p.id=m.release_id join enrollments e on e.id=m.enrollment_id and e.scope_id=p.scope_id where p.scope_id=$1 and p.version_id=$2 and m.removed_at is null and e.state='active' group by m.team_id,m.release_id order by title`,
						[scope, o.version],
					)
				).rows,
				lessons: flatten(o.body).map(({ id, title }) => ({ id, title })),
				activities: [
					...(await resolve(tx, scope, o.version, o.body)),
					...(await resolve(tx, scope, o.version, o.body, undefined, true)),
				],
			}),
		);
	}
	async assignProject(
		tx: Transaction,
		d: c.ProjectAssignment,
		scope: string,
		version: string,
		brief: c.ProjectBrief,
	) {
		if (!validWindow(d)) throw new UnprocessableEntityException();
		const rules = {
			title: brief.title,
			ai: brief.ai,
			required: true,
			upcoming: true,
			minutes: null,
			visibility: "on-review",
			late: d.late,
			recipient: d.enrollment,
		};
		const result = await tx.query(
			"insert into release_plans(id,scope_id,version_id,rules) values($1,$2,$3,$4) on conflict do nothing",
			[d.id, scope, version, rules],
		);
		if (!result.rowCount) throw new ConflictException();
		const release = await tx.query(
			"insert into activity_releases(id,opens_at,due_at,closes_at,attempts,published) select $1,$2,$3,$4,$5,true where $4::timestamptz>clock_timestamp() and ($6='allow' or $3::timestamptz>=clock_timestamp())",
			[d.id, d.opens, d.due, d.closes, d.attempts, d.late],
		);
		if (!release.rowCount) throw new UnprocessableEntityException();
	}
	async publishAssessment(
		tx: Transaction,
		{ id, scope, version, body: b }: c.Definition,
	) {
		if (!validWindow(b)) throw new UnprocessableEntityException();
		const rules = {
			title: b.title,
			required: true,
			upcoming: true,
			ai: b.ai,
			minutes: b.minutes,
			visibility: b.visibility,
			late: "allow",
		};
		await tx.query(
			"insert into release_plans(id,scope_id,version_id,rules) values($1,$2,$3,$4)",
			[id, scope, version, rules],
		);
		await tx.query(
			"insert into activity_releases(id,opens_at,due_at,closes_at,attempts,published) values($1,$2,$3,$4,$5,true)",
			[id, b.opens, b.due, b.closes, b.attempts],
		);
		if (b.lesson) {
			const link = await tx.query(
				"insert into lesson_checks(release_id,assessment_version,criterion) select id,$1,'submitted' from release_plans where scope_id=$2 and version_id=$3 and lesson_id=$4",
				[id, scope, version, b.lesson],
			);
			if (!link.rowCount) throw new UnprocessableEntityException();
		}
	}
	create(req: Request, input: z.infer<typeof c.releaseInput>) {
		return this.run(req, { scope: input.scope }, async (tx, o) => {
			const { scope, version, lesson, opens, due, closes, attempts, ...rules } =
				input;
			if (
				o.version !== version ||
				!validWindow(input) ||
				!flatten(o.body).some((l) => l.id === lesson)
			)
				throw new UnprocessableEntityException();
			const {
				rows: [plan],
			} = await tx.query(
				"insert into release_plans(scope_id,version_id,lesson_id,rules) values($1,$2,$3,$4) on conflict do nothing returning id",
				[scope, version, lesson, rules],
			);
			if (!plan) throw new ConflictException();
			await tx.query(
				"insert into activity_releases(id,opens_at,due_at,closes_at,attempts) values($1,$2,$3,$4,$5)",
				[plan.id, opens, due, closes, attempts],
			);
			await record(
				tx,
				o.actor,
				scope,
				requestId(req),
				"schedule-draft",
				plan.id,
				"Create activity release",
				{ version, lesson },
			);
			return { id: plan.id };
		});
	}
	change(
		req: Request,
		id: string,
		action: "open" | "close" | "overrides",
		input: z.infer<typeof c.releaseChange> | z.infer<typeof c.grantWindow>,
	) {
		return this.run(req, { release: id }, async (tx, o) => {
			const {
				rows: [row],
			} = await tx.query(
				"select r.*,p.rules,clock_timestamp() as server_time from activity_releases r join release_plans p on p.id=r.id where r.id=$1 and p.version_id=$2 and p.scope_id=$3 for update of r",
				[id, o.version, o.id],
			);
			if (!row || row.revision !== input.revision)
				throw new ConflictException();
			const revision = row.revision + 1;
			if ("opens" in input) {
				if (
					row.rules.recipient &&
					(!("enrollment" in input) || input.enrollment !== row.rules.recipient)
				)
					throw new NotFoundException();
				if (!validWindow(input) || !row.published)
					throw new UnprocessableEntityException();
				const grant = await tx.query(
					`insert into activity_overrides(release_id,enrollment_id,opens_at,due_at,closes_at,attempts,reason,revision,team_member_id)
select $1,e.id,$3,$4,$5,$6,$7,$8,m.id from enrollments e
left join release_team_members m on m.release_id=$1 and m.team_id=$10 and m.enrollment_id=e.id and m.removed_at is null
where e.scope_id=$9 and e.state='active' and (e.id=$2 or m.id is not null)`,
					[
						id,
						"enrollment" in input ? input.enrollment : null,
						input.opens,
						input.due,
						input.closes,
						input.attempts,
						input.reason,
						revision,
						o.id,
						"team" in input ? input.team : null,
					],
				);
				if (!grant.rowCount) throw new NotFoundException();
				await tx.query("update activity_releases set revision=$2 where id=$1", [
					id,
					revision,
				]);
			} else {
				const closed = action === "close";
				if (
					(closed && !row.published) ||
					(!closed && row.published && !row.manual_close) ||
					(!closed &&
						statusAt(
							{
								opens: row.opens_at.toISOString(),
								due: row.due_at.toISOString(),
								closes: row.closes_at.toISOString(),
								late: row.rules.late,
							},
							row.server_time.getTime(),
							true,
							false,
						) === "closed")
				)
					throw new ConflictException();
				await tx.query(
					"update activity_releases set revision=$2,published=true,manual_close=$3,reason=$4,closed_revision=case when $3 then $2 else closed_revision end where id=$1",
					[id, revision, closed, input.reason],
				);
			}
			const enrollment =
				"enrollment" in input
					? input.enrollment
					: (row.rules.recipient ?? null);
			if ("team" in input)
				await tx.query(
					"insert into learning_notices(scope_id,enrollment_id,kind) select $1,enrollment_id,$2 from activity_overrides where release_id=$3 and revision=$4",
					[o.id, action, id, revision],
				);
			else
				await tx.query(
					"insert into learning_notices(scope_id,enrollment_id,kind) values($1,$2,$3)",
					[o.id, enrollment, action],
				);
			await scheduleEvent(
				tx,
				"release",
				`${id}:${revision}`,
				o.id,
				enrollment,
				"team" in input ? { release: id, revision } : undefined,
			);
			await record(
				tx,
				o.actor,
				o.id,
				requestId(req),
				`release-${action}`,
				id,
				input.reason,
				{
					revision,
					enrollment,
					team: "team" in input ? input.team : undefined,
				},
			);
			return { id };
		});
	}
}
