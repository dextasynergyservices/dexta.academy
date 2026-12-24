import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	Body,
	ConflictException,
	Controller,
	ForbiddenException,
	Get,
	Inject,
	Injectable,
	NotFoundException,
	Param,
	ParseUUIDPipe,
	Post,
	Query,
	Req,
	UnprocessableEntityException,
} from "@nestjs/common";
import { ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { DatabaseService, record } from "../../database.js";
import { input, operation, requestId } from "../../operation.js";
import { optionRows } from "../../option-rows.js";
import { SessionService } from "../identity/identity.module.js";
import { scheduleEvent } from "../notifications/index.js";

const availableWork = `select a.id,a.body->>'title' title from assessment_versions a join cohort_tracks o on o.id=a.scope_id and o.curriculum_id=a.version_id
join activity_releases r on r.id=a.id join release_plans p on p.id=r.id
where o.id=$1 and a.published and r.published and r.opens_at<=now() and not r.manual_close and now()<r.closes_at and a.body->>'kind'='practical' and not (p.rules ? 'recipient')`;

const staff = "assigned mentor, assigned program lead or administrator";
const rowSelect = `select e.id,u.name,coalesce(a.revision,0) as revision,coalesce(a.status,'pending') status,coalesce(a.evidence,'') evidence,
a.checked_in_at,coalesce(a.retrospective,'') retrospective, f.body,f.revision reflection_revision,
coalesce(a.status='proposed' and a.recorded_by=$3,false) own_proposal
from enrollments e join "user" u on u.id=e.user_id left join workshop_attendance a on a.enrollment_id=e.id and a.workshop_id=$1
left join workshop_reflections f on f.enrollment_id=e.id and f.workshop_id=$1
where e.scope_id=$2 and e.state='active' and e.user_id<>$3`;
const reflection = (item: Record<string, unknown>) =>
	item.body ? { body: item.body, revision: item.reflection_revision } : null;
const row = (item: Record<string, unknown>) =>
	c.attendanceRow.parse({
		reflection: reflection(item),
		ownProposal: item.own_proposal,
		id: item.id,
		name: item.name,
		revision: item.revision,
		status: item.status,
		evidence: item.evidence,
		retrospective: item.retrospective,
		checkedIn:
			item.checked_in_at instanceof Date
				? item.checked_in_at.toISOString()
				: null,
	});

@Injectable()
export class AttendanceService {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	private learner<T>(
		req: Request,
		id: string,
		work: (tx: Transaction, scope: string, actor: string) => Promise<T>,
	) {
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
			return work(tx, e.scope_id, actor.id);
		});
	}
	reflect(
		req: Request,
		id: string,
		d: ReturnType<typeof c.saveReflection.parse>,
	) {
		return this.learner(req, id, async (tx, scope, actor) => {
			const allowed = await tx.query(
				`select w.id from workshops w join workshop_tracks t on t.workshop_id=w.id
				join cohort_tracks o on o.id=t.scope_id and o.cohort_id=w.cohort_id
				where w.id=$1 and t.scope_id=$2 and not w.cancelled and w.ends_at<=now() for share of w,t,o`,
				[d.workshop, scope],
			);
			if (!allowed.rowCount) throw new NotFoundException();
			const {
				rows: [result],
			} = await tx.query(
				d.revision === 0
					? "insert into workshop_reflections(workshop_id,enrollment_id,body) values($1,$2,$3) on conflict do nothing returning body,revision"
					: "update workshop_reflections set body=$3,revision=revision+1,updated_at=now() where workshop_id=$1 and enrollment_id=$2 and revision=$4 returning body,revision",
				d.revision === 0
					? [d.workshop, id, d.body]
					: [d.workshop, id, d.body, d.revision],
			);
			if (!result) throw new ConflictException();
			await record(
				tx,
				actor,
				scope,
				requestId(req),
				"workshop.reflect",
				d.workshop,
				"Learner reflection saved",
				{ revision: result.revision },
			);
			return c.workshopReflection.parse(result);
		});
	}
	history(req: Request, id: string) {
		return this.learner(req, id, async (tx, scope) => {
			const { rows } = await tx.query(
				`select w.id,w.title,w.starts_at,coalesce(a.status,'pending') status,a.checked_in_at,coalesce(a.retrospective,'') retrospective,
 (m.body->>'workshops')::int required, w.ends_at<=now() can_reflect,
 (a.confirmed_by is not null and a.status in ('present','equivalent')) credited,f.body,f.revision reflection_revision
 from workshop_tracks t join workshops w on w.id=t.workshop_id
 join cohort_tracks o on o.id=t.scope_id and o.cohort_id=w.cohort_id left join content_manifests m on m.id=o.policy_id
 left join workshop_reflections f on f.workshop_id=w.id and f.enrollment_id=$1
 left join workshop_attendance a on a.workshop_id=w.id and a.enrollment_id=$1 where t.scope_id=$2 and w.starts_at<=now() and not w.cancelled order by w.starts_at desc,w.id`,
				[id, scope],
			);
			return c.attendanceHistory.parse(
				rows.map((w) => ({
					id: w.id,
					title: w.title,
					starts: w.starts_at.toISOString(),
					status: w.status,
					checkedIn: w.checked_in_at?.toISOString() ?? null,
					retrospective: w.retrospective,
					required: w.required,
					credited: w.credited,
					canReflect: w.can_reflect,
					reflection: reflection(w),
				})),
			);
		});
	}
	private run<T>(
		req: Request,
		id: string,
		scope: string,
		fn: (
			tx: Transaction,
			actor: string,
			canApprove: boolean,
			open: boolean,
			revision: number,
		) => Promise<T>,
	) {
		return this.db.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			if (!actor.staffAuthorized) throw new ForbiddenException();
			const grant = (role: string) =>
				actor.grants.filter((g) => g.role === role).map((g) => g.scope);
			const {
				rows: [w],
			} = await tx.query(
				`select w.revision,w.starts_at<=now() as open,h.program_id,exists(select 1 from staff_assignments s where s.scope_id=t.scope_id and s.role='mentor' and s.user_id=$3) as assigned
 from workshops w join workshop_tracks t on w.id=t.workshop_id join cohort_tracks o on o.id=t.scope_id and o.cohort_id=w.cohort_id join cohorts h on h.id=w.cohort_id
 where w.id=$1 and t.scope_id=$2 and not w.cancelled and h.state='active' for share of h,w`,
				[id, scope, actor.id],
			);
			if (!w) throw new NotFoundException();
			const canApprove =
				grant("admin").length > 0 ||
				grant("lead").some((x) => x === scope || x === w.program_id);
			if (
				!canApprove &&
				!grant("mentor").some(
					(x) => x === scope || (x === w.program_id && w.assigned),
				)
			)
				throw new NotFoundException();
			return fn(tx, actor.id, canApprove, w.open, w.revision);
		});
	}
	roster(
		req: Request,
		id: string,
		q: ReturnType<typeof c.attendanceQuery.parse>,
	) {
		return this.run(req, id, q.scope, async (tx, actor, canApprove, open) => {
			const size = Number(q.size ?? 25);
			const { rows } = await tx.query(
				`${rowSelect} and ($4::uuid is null or e.id>$4) and strpos(lower(u.name),lower($5))>0 order by e.id limit $6`,
				[id, q.scope, actor, q.after ?? null, q.q ?? "", size + 1],
			);
			const {
				rows: [followup],
			} = await tx.query(
				"select summary,assignment_id assignment,followup_revision revision from workshop_tracks where workshop_id=$1 and scope_id=$2",
				[id, q.scope],
			);
			const assignments = await optionRows(tx, availableWork, [q.scope]);
			return c.attendancePage.parse({
				followup,
				assignments: assignments.sort((a, b) => a.title.localeCompare(b.title)),
				open,
				canApprove,
				items: rows.slice(0, size).map(row),
				next: rows.length > size ? rows[size - 1].id : null,
			});
		});
	}
	publish(
		req: Request,
		id: string,
		d: ReturnType<typeof c.publishFollowup.parse>,
	) {
		return this.run(
			req,
			id,
			d.scope,
			async (tx, actor, _approve, open, revision) => {
				if (!open || revision !== d.sessionRevision)
					throw new ConflictException();
				if (
					d.assignment &&
					!(
						await tx.query(`${availableWork} and a.id=$2 for share of a,r,o`, [
							d.scope,
							d.assignment,
						])
					).rowCount
				)
					throw new UnprocessableEntityException();
				const {
					rows: [result],
				} = await tx.query(
					"update workshop_tracks set summary=$3,assignment_id=$4,followup_revision=followup_revision+1 where workshop_id=$1 and scope_id=$2 and followup_revision=$5 returning summary,assignment_id assignment,followup_revision revision",
					[id, d.scope, d.summary, d.assignment, d.revision],
				);
				if (!result) throw new ConflictException();
				await record(
					tx,
					actor,
					d.scope,
					requestId(req),
					"workshop.followup",
					id,
					d.reason,
					{ revision: result.revision, assignment: d.assignment },
				);
				await scheduleEvent(
					tx,
					"workshop",
					`${id}:followup:${d.scope}:${result.revision}`,
					d.scope,
				);
				return c.workshopFollowup.parse(result);
			},
		);
	}
	save(req: Request, id: string, d: c.AttendanceChange) {
		return this.run(
			req,
			id,
			d.scope,
			async (tx, actor, canApprove, open, revision) => {
				if (!open || revision !== d.sessionRevision)
					throw new ConflictException();
				if (d.status === "equivalent" && !canApprove)
					throw new ForbiddenException();
				if (["equivalent", "proposed"].includes(d.status) && !d.evidence)
					throw new UnprocessableEntityException();
				const args = [id, d.scope, actor, d.enrollment];
				const {
					rows: [before],
				} = await tx.query(`${rowSelect} and e.id=$4 for share of e`, args);
				if (!before) throw new NotFoundException();
				if (before.revision !== d.revision) throw new ConflictException();
				if (d.status === "equivalent" && before.own_proposal)
					throw new ForbiddenException();
				if (before.status === "equivalent" && !canApprove)
					throw new ForbiddenException();
				const params = [
					id,
					d.enrollment,
					d.status,
					d.evidence,
					actor,
					d.revision,
					d.retrospective ?? before.retrospective,
				];
				const updated = await tx.query(
					`insert into workshop_attendance(workshop_id,enrollment_id,status,evidence,recorded_by,confirmed_by,checked_in_at,retrospective)
 values ($1,$2,$3,$4,$5,case when $3 in ('pending','proposed') then null else $5::uuid end,case when $3 in ('pending','present') then now() end,$7)
 on conflict(workshop_id,enrollment_id) do update set status=excluded.status,evidence=excluded.evidence,confirmed_by=excluded.confirmed_by,retrospective=excluded.retrospective,
 recorded_by=excluded.recorded_by,recorded_at=now(),checked_in_at=case when excluded.checked_in_at is not null then coalesce(workshop_attendance.checked_in_at,excluded.checked_in_at) end,
 revision=workshop_attendance.revision+1 where workshop_attendance.revision=$6`,
					params,
				);
				if (!updated.rowCount) throw new ConflictException();
				await record(
					tx,
					actor,
					d.scope,
					requestId(req),
					"attendance.record",
					id,
					d.reason,
					{
						enrollment: d.enrollment,
						from: before.status,
						to: d.status,
						revision: d.revision + 1,
					},
				);
				const { rows } = await tx.query(`${rowSelect} and e.id=$4`, args);
				return row(rows[0]);
			},
		);
	}
}
@ApiTags("Workshops")
@Controller("attendance")
export class AttendanceController {
	constructor(
		@Inject(AttendanceService) private readonly service: AttendanceService,
	) {}
	@Post(":id/reflection")
	@operation(
		"saveWorkshopReflection",
		"Create or edit your private reflection after a workshop ends. Use the current revision or zero on first save. Stale writes conflict. Attendance and grades are unchanged.",
		"active enrolled learner",
		c.workshopReflection,
		c.saveReflection,
		true,
	)
	reflect(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.reflect(req, id, input(c.saveReflection, body));
	}
	@Get(":id/history")
	@operation(
		"attendanceHistory",
		"Read own attendance by enrollment without private staff evidence",
		"active enrolled learner",
		c.attendanceHistory,
		undefined,
		true,
		true,
	)
	history(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.service.history(req, id);
	}
	@Get(":id")
	@ApiQuery({ name: "scope", type: String, required: true })
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({ name: "q", type: String, required: false })
	@ApiQuery({ name: "after", type: String, required: false })
	@operation(
		"attendanceRoster",
		"Read up to 50 eligible peers by workshop and cohort track, using next as the exclusive enrollment cursor",
		staff,
		c.attendancePage,
		undefined,
		true,
		true,
	)
	roster(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Query() query: unknown,
	) {
		return this.service.roster(req, id, input(c.attendanceQuery, query));
	}
	@Post(":id/follow-up")
	@operation(
		"publishWorkshopFollowup",
		"Publish a summary to one participating track and optionally link an existing open practical assignment. Requires current workshop and summary revisions and notifies active learners.",
		staff,
		c.workshopFollowup,
		c.publishFollowup,
		true,
	)
	publish(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.publish(req, id, input(c.publishFollowup, body));
	}
	@Post(":id")
	@operation(
		"recordAttendance",
		"Record a check-in or audited correction after session start. Expected row and session revisions required. Only leads and administrators approve equivalents with evidence.",
		staff,
		c.attendanceRow,
		c.attendanceChange,
		true,
	)
	save(
		@Req() req: Request,
		@Param("id", ParseUUIDPipe) id: string,
		@Body() body: unknown,
	) {
		return this.service.save(req, id, input(c.attendanceChange, body));
	}
}
