import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	Inject,
	Injectable,
	NotFoundException,
	UnprocessableEntityException,
} from "@nestjs/common";
import type { Request } from "express";
import type { z } from "zod";
import type { ListWindow } from "../../list-window.js";
import { optionRows } from "../../option-rows.js";
import type { Actor } from "../identity/identity.module.js";
import { teamChanged } from "../notifications/index.js";
import { management, TeamAccess } from "./access.js";

type Options = z.infer<typeof c.teamOptions>;
type Create = z.infer<typeof c.createTeam>;
type Edit = z.infer<typeof c.editTeam>;
// Lock by account, not enrollment. Two enrollments can identify the same learner.
const occupied = `from enrollments other join team_members member on member.enrollment_id=other.id and member.ended_at is null
join team_releases slot on slot.id=member.release_id join cohorts host on host.id=slot.cohort_id
where other.user_id=e.user_id and host.state in ('scheduled','active') and slot.closes_at>clock_timestamp()`;
const eligibleMentors = `from staff_assignments sa join cohort_tracks o on o.id=sa.scope_id join cohorts h on h.id=o.cohort_id
join "user" u on u.id=sa.user_id join profiles p on p.user_id=u.id join role_grants g on g.role='mentor' and g.user_id=u.id and g.scope_id=h.program_id
where o.cohort_id=$1 and sa.role='mentor' and p.disabled_at is null and g.revoked_at is null and g.suspended_at is null`;
@Injectable()
export class RosterService {
	constructor(@Inject(TeamAccess) private readonly access: TeamAccess) {}
	plan(req: Request) {
		return this.access.run(req, async (tx, user) => {
			const { admin, programs } = management(user);
			const args = [admin, programs];
			const cohorts = (
				await optionRows(
					tx,
					`select id,name,program_id as program,start_date::text as start,end_date::text as "end" from cohorts where state in ('scheduled','active') and ($1 or program_id=any($2::uuid[]))`,
					args,
				)
			).sort((a, b) => b.start.localeCompare(a.start));
			const versions = (
				await optionRows(
					tx,
					`select v.id,v.version,v.body->>'title' as title,v.body->'tracks' as tracks,d.program_id as program from project_versions v join project_definitions d on d.id=v.definition_id join programs p on p.id=d.program_id where v.state='published' and p.archived_at is null and ($1 or d.program_id=any($2::uuid[]))`,
					args,
				)
			).sort((a, b) => b.version - a.version);
			return c.teamPlan.parse({ cohorts, versions });
		});
	}
	private async context(tx: Transaction, user: Actor, d: Options) {
		const { admin, programs } = management(user);
		const [row] = (
			await tx.query(
				`select h.program_id,(select body from business_policies where revision=h.business_revision) rules,v.body,v.state from cohorts h join programs p on h.program_id=p.id join project_definitions d on d.program_id=p.id join project_versions v on v.definition_id=d.id
where h.id=$1 and v.id=$2 and v.state<>'draft' and p.archived_at is null and h.state in ('scheduled','active') and ($3 or p.id=any($4::uuid[])) for share of h,p,v`,
				[d.cohort, d.version, admin, programs],
			)
		).rows;
		if (!row) throw new NotFoundException();
		return {
			rules: c.operatingRules.parse(row.rules ?? c.initialRules),
			program: row.program_id,
			brief: c.projectBrief.parse(row.body),
			published: row.state === "published",
		};
	}
	options(req: Request, d: Options, page: ListWindow = {}) {
		return this.access.run(req, async (tx, user) => {
			const { brief, rules } = await this.context(tx, user, d);
			const learners = (
				await tx.query(
					`select e.id,u.name,t.name as track,m.team_id as assigned from enrollments e join "user" u on u.id=e.user_id join cohort_tracks o on o.id=e.scope_id join tracks t on t.id=o.track_id
join cohorts h on h.id=e.cohort_id left join team_releases r on r.cohort_id=h.id and r.version_id=$2
left join lateral (select case when slot.id=r.id then member.team_id else e.id end team_id ${occupied}
and slot.opens_at<coalesce(r.closes_at,(h.start_date+30)::timestamp at time zone h.timezone)
and slot.closes_at>coalesce(r.opens_at,(h.start_date+14)::timestamp at time zone h.timezone)
order by (slot.id=r.id) desc limit 1) m on true
where e.cohort_id=$1 and o.cohort_id=$1 and o.track_id=any($3::uuid[]) and e.state='active' and t.archived_at is null and ($4::uuid is null or e.id>$4) order by e.id limit $5`,
					[
						d.cohort,
						d.version,
						brief.tracks,
						page.after ?? null,
						page.take ?? 500,
					],
				)
			).rows;
			const mentors = (
				await optionRows(tx, `select distinct u.id,u.name ${eligibleMentors}`, [
					d.cohort,
				])
			).sort((a, b) => a.name.localeCompare(b.name));
			return c.teamCandidates.parse({
				learners,
				mentors,
				limits: {
					min: rules.teamMin,
					max: rules.teamMax,
					exceptions: rules.allowExceptions,
				},
			});
		});
	}
	async save(req: Request, id: string, input: Create | Edit) {
		return this.access.run(req, async (tx, user) => {
			management(user);
			const previous =
				"revision" in input
					? (
							await tx.query(
								`select t.revision,t.name,t.mentor_id,t.release_id,r.cohort_id as cohort,r.version_id as version from teams t join team_releases r on r.id=t.release_id where t.id=$1 for update of t`,
								[id],
							)
						).rows[0]
					: undefined;
			if ("revision" in input && !previous) throw new NotFoundException();
			const d = "cohort" in input ? input : previous;
			const { program, brief, published, rules } = await this.context(
				tx,
				user,
				d,
			);
			if ("revision" in input && input.revision !== previous.revision)
				throw new ConflictException();
			const sizeException =
				input.members.length < rules.teamMin ||
				input.members.length > rules.teamMax;
			if (
				sizeException &&
				(!rules.allowExceptions || input.reason.trim().length < 3)
			)
				throw new UnprocessableEntityException();
			if (!previous && !published) throw new ConflictException();
			const ids = input.members.map((m) => m.enrollment);
			if (new Set(ids).size !== ids.length)
				throw new UnprocessableEntityException();
			const mentor = await tx.query(
				`select u.id ${eligibleMentors} and u.id=$2 for share of p,g`,
				[d.cohort, input.mentor],
			);
			if (!mentor.rowCount) throw new UnprocessableEntityException();
			const selected = await tx.query(
				`select e.id from enrollments e join cohort_tracks o on o.id=e.scope_id join tracks t on t.id=o.track_id
where e.id=any($1::uuid[]) and e.cohort_id=$2 and o.cohort_id=$2 and t.id=any($3::uuid[]) and e.state='active' and t.archived_at is null and e.user_id<>$4 for share of e,o,t`,
				[ids, d.cohort, brief.tracks, input.mentor],
			);
			if (selected.rowCount !== ids.length)
				throw new UnprocessableEntityException();
			let release = previous?.release_id;
			if ("cohort" in input) {
				await tx.query(
					`insert into team_releases(cohort_id,version_id,opens_at,due_at,closes_at)
select id,$2,(start_date+14)::timestamp at time zone timezone,((start_date+29)::timestamp at time zone timezone)-interval '1 minute', (start_date+30)::timestamp at time zone timezone
from cohorts where id=$1 and end_date>=start_date+29 on conflict do nothing`,
					[d.cohort, d.version],
				);
				release = (
					await tx.query(
						"select id from team_releases where cohort_id=$1 and version_id=$2 and closes_at>clock_timestamp()",
						[d.cohort, d.version],
					)
				).rows[0]?.id;
				if (!release) throw new UnprocessableEntityException();
				const added = await tx.query(
					"insert into teams(id,release_id,name,mentor_id) values($1,$2,$3,$4) on conflict do nothing",
					[id, release, input.name, input.mentor],
				);
				if (!added.rowCount) throw new ConflictException();
				await tx.query(
					"insert into milestone_instances(team_id,position,title) select $1,ordinality,value from unnest($2::text[]) with ordinality as entries(value,ordinality)",
					[id, brief.milestones],
				);
			} else {
				await tx.query(
					"update teams set mentor_id=$1,revision=revision+1 where id=$2",
					[input.mentor, id],
				);
			}
			// Separate statements ensure a fresh READ COMMITTED snapshot after any competing save.
			const locked = await tx.query(
				`select u.id from "user" u join enrollments e on e.user_id=u.id where e.id=any($1::uuid[]) order by u.id for no key update of u`,
				[ids],
			);
			if (new Set(locked.rows.map((row) => row.id)).size !== ids.length)
				throw new ConflictException();
			const conflicts = await tx.query(
				`select 1 from enrollments e cross join team_releases target
where e.id=any($1::uuid[]) and target.id=$2 and exists(select 1 ${occupied}
and member.team_id<>$3 and slot.opens_at<target.closes_at and target.opens_at<slot.closes_at) limit 1`,
				[ids, release, id],
			);
			if (conflicts.rowCount) throw new ConflictException();
			const current = (
				await tx.query(
					"select enrollment_id as enrollment,role,responsibility from team_members where team_id=$1 and ended_at is null",
					[id],
				)
			).rows;
			const retained = current
				.filter((m) =>
					input.members.some(
						(x) =>
							x.enrollment === m.enrollment &&
							x.role === m.role &&
							x.responsibility === m.responsibility,
					),
				)
				.map((m) => m.enrollment);
			const adding = input.members.filter(
				(m) => !retained.includes(m.enrollment),
			);
			if (
				!published &&
				adding.some((m) => !current.some((x) => x.enrollment === m.enrollment))
			)
				throw new ConflictException();
			await tx.query(
				"update team_members set ended_at=clock_timestamp() where team_id=$1 and ended_at is null and not(enrollment_id=any($2::uuid[]))",
				[id, retained],
			);
			const inserted = await tx.query(
				`insert into team_members(team_id,release_id,enrollment_id,role,responsibility)
select $1,$2,x.enrollment,x.role,x.responsibility from jsonb_to_recordset($3::jsonb) as x(enrollment uuid,role text,responsibility text) on conflict do nothing`,
				[id, release, JSON.stringify(adding)],
			);
			if (inserted.rowCount !== adding.length) throw new ConflictException();
			await teamChanged(tx, id);
			const handoff = "revision" in input ? input.handoff : undefined;
			if (
				current.some((m) => !ids.includes(m.enrollment)) &&
				(!handoff || !ids.includes(handoff))
			)
				throw new UnprocessableEntityException();
			const reassigned = await tx.query(
				"update project_tasks set owner_id=$2,revision=revision+1 where team_id=$1 and status<>'done' and not(owner_id=any($3::uuid[])) returning id",
				[id, handoff, ids],
			);
			await this.access.log(
				tx,
				req,
				user,
				program,
				id,
				previous ? "roster" : "created",
				d.name,
				input.reason,
				{
					from: current.map((m) => m.enrollment),
					to: ids,
					previousMentor: previous?.mentor_id,
					mentor: input.mentor,
					handoff,
					sizeException,
					teamMin: rules.teamMin,
					teamMax: rules.teamMax,
					reassigned: reassigned.rows.map((t) => t.id),
				},
			);
			return { id };
		});
	}
}
