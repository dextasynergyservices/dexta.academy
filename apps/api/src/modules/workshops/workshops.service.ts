import {
	learnerWorkshops,
	type WorkshopChange,
	workshopList,
} from "@dexta/pkg-contracts";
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
import { DatabaseService, record } from "../../database.js";
import { requestId } from "../../operation.js";
import { SessionService } from "../identity/identity.module.js";
import { scheduleEvent } from "../notifications/index.js";
import { agendaTopics } from "./topics.js";

@Injectable()
export class WorkshopsService {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	itinerary(req: Request, id: string) {
		return this.db.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			const scopes = actor.grants
				.filter((g) => g.role === "learner")
				.map((g) => g.scope);
			const {
				rows: [e],
			} = await tx.query(
				"select e.scope_id from enrollments e join cohorts h on h.id=e.cohort_id where e.id=$1 and e.user_id=$2 and e.scope_id=any($3::uuid[]) and e.state='active' and h.state='active' for share of e,h",
				[id, actor.id, scopes],
			);
			if (!e) throw new NotFoundException();
			const { rows } = await tx.query(
				`select w.id,w.title,w.agenda,w.starts_at,w.ends_at,w.location,w.facilitator,w.remote,w.revision,t.summary,
case when exists(select 1 from assessment_versions a join cohort_tracks o on o.id=a.scope_id and o.curriculum_id=a.version_id join activity_releases r on r.id=a.id where a.id=t.assignment_id and o.id=t.scope_id and r.published and a.published and not r.manual_close and now()>=r.opens_at and now()<r.closes_at) then t.assignment_id end assignment
from workshops w join workshop_tracks t on t.workshop_id=w.id where t.scope_id=$1 and not w.cancelled order by w.starts_at,w.id`,
				[e.scope_id],
			);
			return learnerWorkshops.parse(
				rows.map(({ starts_at, ends_at, ...w }) => ({
					...w,
					starts: starts_at.toISOString(),
					ends: ends_at.toISOString(),
				})),
			);
		});
	}
	calendar(req: Request, scope: string, change?: WorkshopChange) {
		return this.db.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			if (!actor.staffAuthorized) throw new ForbiddenException();
			const grants = (role: string) =>
				actor.grants.filter((g) => g.role === role).map((g) => g.scope);
			// Serialize conflicting track combinations on the common cohort, including first inserts.
			const {
				rows: [cohort],
			} = await tx.query(
				`select c.id,c.start_date::text as start,c.end_date::text as "end" from cohorts c join cohort_tracks o on o.cohort_id=c.id
 where o.id=$1 and c.state in ('scheduled','active') and
 ($2::boolean or c.program_id=any($3::uuid[]) or o.id=any($3::uuid[]) or o.id=any($4::uuid[]) or
 (c.program_id=any($4::uuid[]) and exists(select 1 from staff_assignments a where a.scope_id=o.id and a.role='mentor' and a.user_id=$5)))
 ${change ? "for update of c" : "for share of c"}`,
				[
					scope,
					grants("admin").length > 0,
					grants("lead"),
					grants("mentor"),
					actor.id,
				],
			);
			if (!cohort) throw new NotFoundException();
			const { rows: managed } = await tx.query(
				"select o.id from cohort_tracks o join cohorts c on c.id=o.cohort_id where c.id=$1 and ($2::boolean or c.program_id=any($3::uuid[]) or o.id=any($3::uuid[]))",
				[cohort.id, grants("admin").length > 0, grants("lead")],
			);
			const allowed = managed.map((row) => row.id);
			if (change) {
				if (
					!change.scopes.includes(scope) ||
					change.scopes.some((id) => !allowed.includes(id))
				)
					throw new ForbiddenException();
				await this.write(tx, cohort.id, change, actor.id, requestId(req));
			}
			const { rows: planned } = await tx.query(
				`select day,label from cohort_calendar p where cohort_id=$1 and workshop and not exists(select 1 from workshops w join workshop_tracks t on w.id=t.workshop_id where t.scope_id=$2 and w.planned_day=p.day) order by day,id`,
				[cohort.id, scope],
			);
			const { rows } = await tx.query(
				`select w.*,array(select s.scope_id from workshop_tracks s where s.workshop_id=w.id order by s.scope_id) as targets,
 array(select tr.name from workshop_tracks s join cohort_tracks ct on ct.id=s.scope_id and ct.cohort_id=w.cohort_id
 join tracks tr on tr.id=ct.track_id where s.workshop_id=w.id order by tr.name,ct.id) as names
 from workshops w join workshop_tracks t on w.id=t.workshop_id where t.scope_id=$1 order by starts_at,w.id`,
				[scope],
			);
			return workshopList.parse({
				topics: await agendaTopics(tx, scope),
				start: cohort.start,
				end: cohort.end,
				planned,
				sessions: rows.map((w) => {
					const editable = w.targets.every((id: string) =>
						allowed.includes(id),
					);
					return {
						id: w.id,
						title: w.title,
						facilitator: w.facilitator,
						location: w.location,
						remote: w.remote,
						agenda: w.agenda,
						starts: w.starts_at.toISOString(),
						ends: w.ends_at.toISOString(),
						cancelled: w.cancelled,
						revision: w.revision,
						plannedDay: w.planned_day,
						scopes: editable ? w.targets : [scope],
						trackNames: w.names,
						editable,
					};
				}),
			});
		});
	}
	private async write(
		tx: Transaction,
		cohort: string,
		d: WorkshopChange,
		actor: string,
		request: string,
	) {
		const s = d.session;
		if (new Set(d.scopes).size !== d.scopes.length || (!s && !d.revision))
			throw new UnprocessableEntityException();
		const {
			rows: [before],
		} = await tx.query(
			`select starts_at,ends_at,revision from workshops w where w.id=$1 and cohort_id=$2 and not cancelled and planned_day is not distinct from $3 and array(select t.scope_id from workshop_tracks t where t.workshop_id=w.id order by t.scope_id)=$4::uuid[]`,
			[d.id, cohort, d.plannedDay, [...d.scopes].sort()],
		);
		if ((before?.revision ?? 0) !== d.revision) throw new ConflictException();
		if (s) {
			const {
				rows: [valid],
			} = await tx.query(
				`select 1 from cohorts c where c.id=$1 and $2::timestamptz<$3::timestamptz and
 ($2::timestamptz at time zone c.timezone)::date>=start_date and ($3::timestamptz at time zone c.timezone)::date<=end_date
 and ($4::int is null or exists(select 1 from cohort_calendar where cohort_id=c.id and workshop and day=$4))`,
				[cohort, s.starts, s.ends, d.plannedDay],
			);
			if (!valid) throw new UnprocessableEntityException();
			const clash = await tx.query(
				`select 1 from workshops w join workshop_tracks t on t.workshop_id=w.id where t.scope_id=any($1::uuid[]) and w.id<>$2 and
 ((not w.cancelled and w.starts_at<$4 and w.ends_at>$3) or w.planned_day=$5) limit 1`,
				[d.scopes, d.id, s.starts, s.ends, d.plannedDay],
			);
			if (clash.rowCount) throw new ConflictException();
			const params = [
				d.id,
				s.title,
				s.facilitator,
				s.location,
				s.remote,
				s.agenda,
				s.starts,
				s.ends,
			];
			if (before)
				await tx.query(
					"update workshops set title=$2,facilitator=$3,location=$4,remote=$5,agenda=$6,starts_at=$7,ends_at=$8,revision=revision+1 where id=$1",
					params,
				);
			else {
				const added = await tx.query(
					"insert into workshops(id,title,facilitator,location,remote,agenda,starts_at,ends_at,cohort_id,planned_day) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing",
					[...params, cohort, d.plannedDay],
				);
				if (!added.rowCount) throw new ConflictException();
				await tx.query(
					"insert into workshop_tracks(workshop_id,scope_id) select $1,unnest($2::uuid[])",
					[d.id, d.scopes],
				);
			}
		} else
			await tx.query(
				"update workshops set cancelled=true,revision=revision+1 where id=$1",
				[d.id],
			);
		for (const target of d.scopes) {
			await record(
				tx,
				actor,
				target,
				request,
				!s
					? "workshop.cancel"
					: before
						? "workshop.reschedule"
						: "workshop.create",
				d.id,
				d.reason,
				{ before, revision: d.revision + 1, starts: s?.starts, ends: s?.ends },
			);
			await scheduleEvent(tx, "workshop", `${d.id}:${d.revision + 1}`, target);
		}
	}
}
