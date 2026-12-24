import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import { DatabaseService, record } from "../../database.js";
import type { ListWindow } from "../../list-window.js";
import { requestId } from "../../operation.js";
import { type Actor, SessionService } from "../identity/identity.module.js";

export const grants = (user: Actor, role: string) =>
	user.grants.filter((g) => g.role === role).map((g) => g.scope);
export const management = (user: Actor) => {
	const admin = grants(user, "admin").length > 0;
	const programs = grants(user, "lead");
	if (!user.staffAuthorized || (!admin && !programs.length))
		throw new ForbiddenException();
	return { admin, programs };
};
export const mentorCheck = `exists(select 1 from staff_assignments sa join cohort_tracks ct on ct.id=sa.scope_id
where ct.cohort_id=h.id and sa.user_id=t.mentor_id and sa.role='mentor' and (h.program_id=any($3::uuid[]) or ct.id=any($3::uuid[])))`;
const summary = `select t.id,t.name,t.revision,t.defence_at,t.defence_revision as "defenceRevision",r.cohort_id as cohort,r.version_id as version,h.name as "cohortName",
v.body->>'title' as title,r.opens_at,r.due_at,r.closes_at,clock_timestamp() as instant,h.state,
json_build_object('id',u.id,'name',u.name) mentor,
array(select json_build_object('name',p.name,'enrollment',e.id,'role',m.role,'responsibility',m.responsibility,'track',tr.name,'active',e.state='active')
from team_members m join enrollments e on e.id=m.enrollment_id join "user" p on p.id=e.user_id join cohort_tracks o on o.id=e.scope_id join tracks tr on tr.id=o.track_id
where m.team_id=t.id and m.ended_at is null order by tr.name,p.name,e.id) members
from teams t join team_releases r on r.id=t.release_id join cohorts h on h.id=r.cohort_id join project_versions v on v.id=r.version_id join "user" u on u.id=t.mentor_id
where h.state in ('scheduled','active')`;
@Injectable()
export class TeamAccess {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	run<T>(req: Request, work: (tx: Transaction, user: Actor) => Promise<T>) {
		return this.db.db.transaction(async (tx) =>
			work(tx, await this.sessions.current(req, tx)),
		);
	}
	async list(
		tx: Transaction,
		user: Actor,
		view: "staff" | "mentor" | "learner",
		enrollment?: string,
		id?: string,
		page: ListWindow & { q?: string } = {},
	) {
		const staff = view === "staff" ? management(user) : undefined;
		if (
			view === "mentor" &&
			(!user.staffAuthorized || !grants(user, "mentor").length)
		)
			throw new ForbiddenException();
		if (view === "learner" && !grants(user, "learner").length)
			throw new ForbiddenException();
		const allowed = staff
			? "($2::boolean or h.program_id=any($3::uuid[]))"
			: view === "mentor"
				? `t.mentor_id=$2 and ${mentorCheck}`
				: `h.state='active' and exists(select 1 from team_members mine join enrollments e on e.id=mine.enrollment_id where mine.team_id=t.id and mine.ended_at is null and e.user_id=$2 and e.state='active' and e.scope_id=any($3::uuid[]) and ($4::uuid is null or e.id=$4))`;
		const args = [
			id ?? null,
			staff?.admin ?? user.id,
			staff?.programs ?? grants(user, view),
			...(view === "learner" ? [enrollment ?? null] : []),
		];
		const n = args.length;
		const rows = (
			await tx.query(
				`${summary} and ($1::uuid is null or t.id=$1) and ${allowed} and ($${n + 1}::uuid is null or (r.due_at,t.name,t.id)>(select r2.due_at,t2.name,t2.id from teams t2 join team_releases r2 on r2.id=t2.release_id where t2.id=$${n + 1}))
 and (strpos(lower(concat_ws(' ',t.name,v.body->>'title',u.name,h.name)),lower($${n + 2}))>0 or exists(select 1 from team_members tm join enrollments e on e.id=tm.enrollment_id join "user" member on member.id=e.user_id where tm.team_id=t.id and tm.ended_at is null and strpos(lower(member.name),lower($${n + 2}))>0))
 order by r.due_at,t.name,t.id limit $${n + 3}`,
				[...args, page.after ?? null, page.q ?? "", page.take ?? 100],
			)
		).rows;
		return rows.map(
			({ opens_at, due_at, closes_at, instant, state, defence_at, ...row }) =>
				c.teamSummary.parse({
					...row,
					defenceAt: defence_at?.toISOString() ?? null,
					opens: opens_at.toISOString(),
					due: due_at.toISOString(),
					closes: closes_at.toISOString(),
					status:
						instant >= closes_at
							? "closed"
							: state !== "active" || instant < opens_at
								? "scheduled"
								: "open",
				}),
		);
	}
	async access(tx: Transaction, user: Actor, id: string, write = false) {
		const [row] = (
			await tx.query(
				`select h.program_id from teams t join team_releases r on r.id=t.release_id join cohorts h on h.id=r.cohort_id where t.id=$1 for ${write ? "update" : "share"} of t for share of h`,
				[id],
			)
		).rows;
		if (!row) throw new NotFoundException();
		for (const viewer of ["mentor", "learner"] as const) {
			if (
				!grants(user, viewer).length ||
				(viewer === "mentor" && !user.staffAuthorized)
			)
				continue;
			const [team] = await this.list(tx, user, viewer, undefined, id);
			if (team) return { team, viewer, program: row.program_id };
		}
		throw new NotFoundException();
	}
	async log(
		tx: Transaction,
		req: Request,
		user: Actor,
		program: string,
		team: string,
		action: string,
		title: string,
		reason: string,
		details: object,
	) {
		await tx.query(
			"insert into team_activity(team_id,actor_id,action,title) values($1,$2,$3,$4)",
			[team, user.id, action, title],
		);
		await record(
			tx,
			user.id,
			program,
			requestId(req),
			`team.${action}`,
			team,
			reason,
			details,
		);
	}
}
