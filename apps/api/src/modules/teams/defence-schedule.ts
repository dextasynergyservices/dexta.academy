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
import { record } from "../../database.js";
import type { ListWindow } from "../../list-window.js";
import { requestId } from "../../operation.js";
import { teamChanged } from "../notifications/index.js";
import { grants, management, TeamAccess } from "./access.js";

@Injectable()
export class DefenceSchedule {
	constructor(@Inject(TeamAccess) private readonly access: TeamAccess) {}
	list(req: Request, page: ListWindow & { scope?: string } = {}) {
		return this.access.run(req, async (tx, user) => {
			const scopes = grants(user, "evaluator");
			if (!user.staffAuthorized || !scopes.length)
				throw new ForbiddenException();
			const { rows } = await tx.query(
				`select t.id team,t.name,t.defence_at,h.name cohort,v.body->>'title' project,eligible.scopes
from teams t join team_releases r on r.id=t.release_id
join cohorts h on h.id=r.cohort_id join project_versions v on v.id=r.version_id
left join team_deliveries d on d.team_id=t.id
join lateral (
 select array_agg(distinct e.scope_id) filter(where sa.user_id is not null) scopes,
 bool_or(e.user_id=$1) own
 from enrollments e join (
  select m.enrollment_id id from team_members m where d.team_id is null and m.team_id=t.id and m.ended_at is null
  union all select p.id from jsonb_to_recordset(d.snapshot->'policies') as p(id uuid)
 ) members on members.id=e.id
 left join staff_assignments sa on sa.scope_id=e.scope_id and sa.role='evaluator' and sa.user_id=$1 and sa.scope_id=any($2::uuid[])
 where d.team_id is not null or e.state='active'
) eligible on not eligible.own and eligible.scopes is not null
where t.defence_at>=now() and h.state in ('scheduled','active')
and ($3::uuid is null or (t.defence_at,t.id)>(select defence_at,id from teams where id=$3)) and ($4::uuid is null or $4=any(eligible.scopes)) order by t.defence_at,t.id limit $5`,
				[
					user.id,
					scopes,
					page.after ?? null,
					page.scope ?? null,
					page.take ?? 100,
				],
			);
			return c.defenceSessions.parse(
				rows.map(({ defence_at, ...row }) => ({
					...row,
					starts: defence_at.toISOString(),
				})),
			);
		});
	}
	save(
		req: Request,
		id: string,
		input: ReturnType<typeof c.defenceAppointment.parse>,
	) {
		return this.access.run(req, async (tx, user) => {
			const { admin, programs } = management(user);
			const [team] = (
				await tx.query(
					`select h.program_id,t.defence_at,t.defence_revision,t.revision,clock_timestamp() instant
from teams t join team_releases r on r.id=t.release_id join cohorts h on h.id=r.cohort_id
where t.id=$1 and ($2::boolean or h.program_id=any($3::uuid[])) and h.state in ('active','scheduled')
for update of t for share of h`,
					[id, admin, programs],
				)
			).rows;
			if (!team) throw new NotFoundException();
			const before = team.defence_at?.toISOString() ?? null;
			const starts = input.starts === null ? null : new Date(input.starts);
			if (
				input.revision !== team.defence_revision ||
				before === (starts?.toISOString() ?? null)
			)
				throw new ConflictException();
			if (
				starts &&
				(!Number.isFinite(starts.getTime()) || starts <= team.instant)
			)
				throw new UnprocessableEntityException();
			if (team.defence_at && team.defence_at <= team.instant)
				throw new ConflictException();
			await tx.query(
				"update teams set defence_at=$2,defence_revision=defence_revision+1 where id=$1",
				[id, starts],
			);
			await record(
				tx,
				user.id,
				team.program_id,
				requestId(req),
				starts
					? before
						? "team.defence.rescheduled"
						: "team.defence.scheduled"
					: "team.defence.cancelled",
				id,
				input.reason,
				{
					before,
					after: starts?.toISOString() ?? null,
					revision: input.revision + 1,
				},
			);
			await teamChanged(tx, id, true);
			return { id };
		});
	}
}
