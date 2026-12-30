import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import type { z } from "zod";
import { DatabaseService, record } from "../../database.js";
import { csvField } from "../../local-operations.js";
import { requestId } from "../../operation.js";
import { supportFilter } from "../../report-source.js";
import { reviewRows } from "../../review-page.js";
import { sortedPage } from "../../sorted-page.js";
import { SessionService } from "../identity/identity.module.js";
import { creditOptions } from "./credits.js";
import { reserveEnrollment } from "./index.js";
import {
	academyTotals,
	dashboard,
	detectLocalSupport,
	resolveSupport,
} from "./reporting.js";
import { attentionFilter, summaries } from "./summary.js";

export { csvField };

type Permissions = {
	admin: boolean;
	lead: string[];
	mentor: string[];
	actor: string;
};
const manage =
	"($1::boolean or c.program_id=any($2::uuid[]) or o.id=any($2::uuid[]))";
const view = `(${manage} or (o.id=any($3::uuid[]) or (c.program_id=any($3::uuid[]) and exists(select 1 from staff_assignments s where s.user_id=$4 and s.role='mentor' and s.scope_id=o.id))))`;
const args = (a: Permissions) => [a.admin, a.lead, a.mentor, a.actor];
const joins =
	"cohort_tracks o join cohorts c on c.id=o.cohort_id join tracks t on t.id=o.track_id";
@Injectable()
export class EnrollmentsService {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	private run<T>(
		req: Request,
		work: (tx: Transaction, a: Permissions) => Promise<T>,
	) {
		return this.db.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			const scopes = (role: string) =>
				actor.grants.filter((g) => g.role === role).map((g) => g.scope);
			const a = {
				admin: !!scopes("admin").length,
				actor: actor.id,
				lead: scopes("lead"),
				mentor: scopes("mentor"),
			};
			if (
				!actor.staffAuthorized ||
				!(a.admin || a.mentor.length || a.lead.length)
			)
				throw new ForbiddenException();
			return work(tx, a);
		});
	}
	private async access(tx: Transaction, a: Permissions, id: string) {
		const {
			rows: [track],
		} = await tx.query(
			`select c.id,${manage} as manager from ${joins} where ${view} and o.id=$5`,
			[...args(a), id],
		);
		if (!track) throw new NotFoundException();
		return track;
	}
	report(req: Request, id: string, q: c.ReportQuery) {
		return this.run(req, async (tx, a) => {
			const track = await this.access(tx, a, q.scope);
			if (track.id !== id) throw new NotFoundException();
			return dashboard(tx, q, track.manager);
		});
	}
	scan(req: Request, d: z.infer<typeof c.supportScope>) {
		return this.run(req, async (tx, a) => {
			const track = await this.access(tx, a, d.scope);
			await detectLocalSupport(tx, d.scope);
			return dashboard(tx, d, track.manager);
		});
	}
	support(
		req: Request,
		id: string,
		d: z.infer<typeof c.supportChange> | z.infer<typeof c.supportPause>,
	) {
		return this.run(req, async (tx, a) => {
			const track = await this.access(tx, a, d.scope);
			return resolveSupport(tx, a.actor, requestId(req), id, d, track.manager);
		});
	}
	audit(req: Request, q: z.infer<typeof c.auditFilter>) {
		return this.run(req, async (tx, a) => {
			if (!a.admin) throw new ForbiddenException();
			if (q.scope) await this.access(tx, a, q.scope);
			const size = Number(q.size ?? 20);
			const { rows } = await tx.query(
				`select e.id,u.name actor,c.name||' · '||t.name as "scopeName",e.action,e.created_at,e.reason
from academic_audit_history e join "user" u on u.id=e.actor_id join cohort_tracks o on o.id=e.scope_id join cohorts c on c.id=o.cohort_id join tracks t on t.id=o.track_id
where ($1::uuid is null or e.scope_id=$1)
and ($2::uuid is null or (e.created_at,e.id)<(select created_at,id from academic_audit_history where id=$2 and ($1::uuid is null or scope_id=$1)))
and ($3::text is null or split_part(replace(e.action,'-','.'),'.',1)=$3)
and ($4::date is null or (e.created_at >= ($4::date::timestamp at time zone 'Africa/Lagos') and e.created_at < (($4::date+1)::timestamp at time zone 'Africa/Lagos')))
order by e.created_at desc,e.id desc limit $5`,
				[
					q.scope ?? null,
					q.after ?? null,
					q.topic ?? null,
					q.day ?? null,
					size + 1,
				],
			);
			return c.auditPage.parse({
				items: rows.slice(0, size).map(({ created_at, ...r }) => ({
					...r,
					at: created_at.toISOString(),
				})),
				next: rows.length > size ? rows[size - 1].id : null,
			});
		});
	}
	oversight(req: Request, d: z.infer<typeof c.oversightPage>) {
		return this.run(req, async (tx, a) => {
			if (!a.admin) throw new ForbiddenException();
			const from = `from assessment_attempts x join assessment_versions v on v.id=x.assessment_id
 join cohort_tracks o on o.id=v.scope_id and o.curriculum_id=v.version_id
 join cohorts h on h.id=o.cohort_id
 join enrollments e on e.id=x.enrollment_id and e.scope_id=o.id
 join "user" u on u.id=e.user_id
 where ($1::uuid is null or o.id=$1) and h.state in ('active','scheduled') and e.state='active' and e.user_id<>$2 and x.submitted_at is not null`;
			const filtered = `from (select x.id,e.id as enrollment,u.name,v.body->>'title' as title,x.submitted_at,exists(select 1 from assessment_results r where r.attempt_id=x.id) as reviewed ${from}) q where $3='all' or reviewed=($3='reviewed')`;
			const args = [d.scope ?? null, a.actor, d.filter];
			const { rows, total } = await reviewRows(tx, filtered, args, d);
			return c.reviewOversight.parse({
				rows: rows.map(({ submitted_at, ...r }) => ({
					...r,
					submitted: submitted_at.toISOString(),
				})),
				total,
			});
		});
	}
	staff(req: Request) {
		return this.run(req, async (tx, a) => {
			const { rows } = await tx.query(
				`select o.id,c.id as "cohortId",c.name||' · '||t.name as name,${manage} and c.state in ('active','scheduled') as "canManage" from ${joins} where ${view} order by c.start_date desc,t.name,o.id`,
				args(a),
			);
			const { rows: workshops } = await tx.query(
				`select w.id,c.name as cohort,w.label,(c.start_date+w.day::int-1)::text as date,selected.scope
from cohort_calendar w join cohorts c on c.id=w.cohort_id
join lateral(select o.id as scope from cohort_tracks o where o.cohort_id=c.id and ${view}
and not exists(select 1 from workshops s join workshop_tracks t on t.workshop_id=s.id where t.scope_id=o.id and s.planned_day=w.day) order by o.id limit 1) selected on true
where w.workshop and c.state in ('scheduled','active')
and c.start_date+w.day::int-1 >= (now() at time zone 'Africa/Lagos')::date
union all
select w.id,c.name,w.title||' · '||to_char(w.starts_at at time zone c.timezone,'HH24:MI')||' WAT · '||w.location,
(w.starts_at at time zone c.timezone)::date::text,selected.scope
from workshops w join cohorts c on c.id=w.cohort_id
join lateral(select o.id as scope from workshop_tracks t join cohort_tracks o on o.id=t.scope_id where t.workshop_id=w.id and ${view} order by o.id limit 1) selected on true
where not w.cancelled and w.ends_at>now() and c.state in ('scheduled','active')
order by date,id limit 30`,
				args(a),
			);
			const deadlines = a.mentor.length
				? (
						await tx.query(
							`select p.id,p.rules->>'title' as title,c.name||' · '||t.name as track,r.due_at,v.body->>'kind'='practical' as task
from ${joins} join release_plans p on p.scope_id=o.id and p.version_id=o.curriculum_id
join activity_releases r on r.id=p.id join assessment_versions v on v.id=p.id
where c.state='active' and r.published and not r.manual_close and r.due_at>=now()
and (o.id=any($1::uuid[]) or (c.program_id=any($1::uuid[]) and exists(select 1 from staff_assignments s where s.user_id=$2 and s.role='mentor' and s.scope_id=o.id)))
order by r.due_at,p.id limit 30`,
							[a.mentor, a.actor],
						)
					).rows.map(({ due_at, ...r }) => ({
						...r,
						due: due_at.toISOString(),
					}))
				: [];
			return c.staffList.parse({ scopes: rows, workshops, deadlines });
		});
	}
	evidence(req: Request, id: string) {
		return this.run(req, async (tx, a) => {
			const { rows } = await tx.query(
				`select
 array(select json_build_object('id',p.id,'title',coalesce(v.body->>'title',b.body->>'title'),
  'kind',case when pa.id is not null then 'project' when v.body->>'kind'='practical' then 'assignment' else 'assessment' end,
  'submitted',case when pa.id is not null then exists(select 1 from project_submissions s where s.assignment_id=pa.id and s.submitted_at is not null)
    else exists(select 1 from assessment_attempts x where x.assessment_id=v.id and x.enrollment_id=e.id and x.submitted_at is not null) end)
  from release_plans p join activity_releases r on r.id=p.id and r.published
  left join assessment_versions v on v.id=p.id and v.published and v.scope_id=o.id and v.version_id=o.curriculum_id
  left join project_assignments pa on pa.id=p.id and pa.enrollment_id=e.id
  left join project_versions b on b.id=pa.version_id
  where p.scope_id=o.id and p.version_id=o.curriculum_id and (pa.id is not null or v.id is not null)
  order by r.opens_at desc,p.id) as work,
 array(select json_build_object('id',w.id,'title',w.title,'starts',w.starts_at,'status',a.status,
   'credited',a.confirmed_by is not null and a.status in ('present','equivalent'))
  from workshop_tracks wt join workshops w on w.id=wt.workshop_id and w.cohort_id=o.cohort_id
  left join workshop_attendance a on a.workshop_id=w.id and a.enrollment_id=e.id
  where wt.scope_id=o.id and not w.cancelled and w.starts_at<=now() order by w.starts_at desc,w.id) as sessions,
 array(select distinct sc.trigger_kind from support_cases sc where sc.enrollment_id=e.id and sc.state<>'resolved'
  and not exists(select 1 from support_pauses sp where sp.enrollment_id=e.id and sp.until>now()) order by sc.trigger_kind) as support
 from ${joins} join enrollments e on e.scope_id=o.id where ${view} and e.id=$5`,
				[...args(a), id],
			);
			if (!rows.length) throw new NotFoundException();
			return c.progressEvidence.parse(rows[0]);
		});
	}
	projects(req: Request, id: string) {
		return this.run(req, async (tx, a) => {
			const { rows } = await tx.query(
				`select count(distinct pa.id)::int total,count(distinct pa.id) filter(where r.published_at is not null)::int reviewed
from ${joins} join enrollments e on e.scope_id=o.id
left join project_assignments pa on pa.enrollment_id=e.id and exists(select 1 from release_plans p where p.id=pa.id and p.version_id=o.curriculum_id)
left join project_submissions s on s.assignment_id=pa.id left join project_recommendations r on r.submission_id=s.id
where ${view} and e.id=$5 group by e.id`,
				[...args(a), id],
			);
			if (!rows.length) throw new NotFoundException();
			return c.projectTotals.parse(rows[0]);
		});
	}
	totals(req: Request) {
		return this.run(req, async (tx, a) =>
			a.admin
				? academyTotals(tx)
				: c.staffTotals.parse(
						(
							await tx.query(
								`select count(*)::int total,count(distinct o.id)::int tracks,count(m.enrollment_id)::int measured,
 avg(100.0*(m.metrics->>'completed')::int/nullif((m.metrics->>'total')::int,0))::float8 average,
 coalesce(sum((m.metrics->>'pendingReview')::int),0)::int checks,
 count(*) filter(where (m.metrics->>'overdue')::int>0 or (m.metrics->>'blockers')::int>0)::int attention
from ${joins} join enrollments e on e.scope_id=o.id
left join learner_metrics m on m.enrollment_id=e.id and m.scope_id=o.id and m.stale_after>now()
where ${view} and e.state='active'`,
								args(a),
							)
						).rows[0],
					),
		);
	}
	list(
		req: Request,
		query: z.infer<typeof c.rosterQuery>,
		id?: string,
		workspace?: "admin" | "lead" | "mentor",
	) {
		return this.run(req, async (tx, grants) => {
			const a = workspace
				? {
						...grants,
						admin: workspace === "admin" && grants.admin,
						lead: workspace === "lead" ? grants.lead : [],
						mentor: workspace === "mentor" ? grants.mentor : [],
					}
				: grants;
			if (!a.admin && !a.lead.length && !a.mentor.length)
				throw new ForbiddenException();
			const size = Number(query.size ?? 20);
			const { rows } = await tx.query(
				sortedPage(
					`select e.id,e.scope_id as scope,u.name,c.name as cohort,t.name as track,e.state,e.revision,(now() at time zone 'Africa/Lagos')::date-c.start_date+1 as day,c.end_date-c.start_date+1 as days,
${manage} and c.state in ('scheduled','active') and e.user_id<>$4 as "canManage",
${manage} and (c.state='active' or (c.state='scheduled' and c.start_date>(now() at time zone 'Africa/Lagos')::date)) and e.state='active' as "canTransfer"
from ${joins} join enrollments e on e.scope_id=o.id join "user" u on u.id=e.user_id
where ${view} and ($5::uuid is null or o.id=$5) and ($6::text is null or e.state=$6)
and ($8::uuid is null or e.id=$8) and strpos(lower(u.name),lower($9))>0 and exists(select 1 from (select e.id) candidate where ${attentionFilter})`,
					query.sort,
					7,
					10,
				),
				[
					...args(a),
					query.scope ?? null,
					query.state ?? null,
					query.after ?? null,
					id ?? null,
					query.q ?? "",
					size + 1,
					query.attention ?? null,
				],
			);
			if (id && !rows.length) throw new NotFoundException();
			const page = rows.slice(0, size);
			const totals = await summaries(
				tx,
				page.map((r) => r.id),
			);
			const activity =
				!id && query.state === "active" && (a.admin || a.lead.length)
					? (
							await tx.query(
								`with members as (select e.id,o.curriculum_id from ${joins} join enrollments e on e.scope_id=o.id join "user" u on u.id=e.user_id where ${view} and ($5::uuid is null or o.id=$5) and e.state='active' and strpos(lower(u.name),lower($6))>0),
 days as (select (now() at time zone 'Africa/Lagos')::date - n as day from generate_series(0,6) n)
select d.day::text as date, count(p.confirmed_at)::int as confirmed
from days d left join resource_progress p on exists(select 1 from members e where e.id=p.enrollment_id and e.curriculum_id=p.version_id)
and p.confirmed_at >= (d.day::timestamp at time zone 'Africa/Lagos')
and p.confirmed_at < ((d.day+1)::timestamp at time zone 'Africa/Lagos')
group by d.day order by d.day`,
								[...args(a), query.scope ?? null, query.q ?? ""],
							)
						).rows
					: undefined;
			return c.roster.parse({
				activity,
				items: page.map((row) => ({
					...row,
					summary: totals.get(row.id) ?? {
						total: 0,
						completed: 0,
						overdue: 0,
						blockers: 0,
						pendingReview: 0,
					},
				})),
				next: rows.length > size ? rows[size - 1].id : null,
			});
		});
	}
	exportRoster(req: Request, query: z.infer<typeof c.rosterExport>) {
		return this.run(req, async (tx, a) => {
			const allowed = await tx.query(
				`select 1 from ${joins} where ${manage} and o.id=$3 and c.state in ('scheduled','active') for share of c`,
				[a.admin, a.lead, query.scope],
			);
			if (!allowed.rowCount) throw new ForbiddenException();
			const { rows } = await tx.query(
				`select u.name,case when u.email_verified then u.email else '' end as email,c.name as cohort,t.name as track,e.state
from ${joins} join enrollments e on e.scope_id=o.id join "user" u on u.id=e.user_id
where o.id=$1 and ($2::text is null or e.state=$2) and strpos(lower(u.name),lower($3))>0 and ${supportFilter} and ($5::uuid[] is null or e.id=any($5)) and exists(select 1 from (select e.id) candidate where ${attentionFilter.replaceAll("$11", "$6")}) order by e.id`,
				[
					query.scope,
					query.state ?? null,
					query.q ?? "",
					query.support ?? null,
					query.ids ?? null,
					query.attention ?? null,
				],
			);
			if (query.ids && rows.length !== query.ids.length)
				throw new ConflictException();
			await record(
				tx,
				a.actor,
				query.scope,
				requestId(req),
				"export-roster",
				query.scope,
				"Roster CSV with verified email",
				{ count: rows.length, state: query.state },
			);
			return {
				csv: `${["Name,Verified email,Cohort,Track,Status", ...rows.map((row) => [row.name, row.email, row.cohort, row.track, row.state].map(csvField).join(","))].join("\r\n")}\r\n`,
			};
		});
	}
	private async allowed(tx: Transaction, a: Permissions, scope: string) {
		const {
			rows: [offering],
		} = await tx.query(
			`select c.id,c.state,c.start_date>(now() at time zone 'Africa/Lagos')::date as future from ${joins} where ${manage} and o.id=$3 for update of c`,
			[a.admin, a.lead, scope],
		);
		if (!offering) throw new NotFoundException();
		if (!["active", "scheduled"].includes(offering.state))
			throw new ConflictException();
		return offering;
	}
	private async add(
		tx: Transaction,
		a: Permissions,
		scope: string,
		user: string,
		reason: string,
		req: Request,
	) {
		if (a.actor === user) throw new ForbiddenException();
		const id = await reserveEnrollment(
			tx,
			scope,
			user,
			a.actor,
			requestId(req),
			reason,
		);
		const grant = await tx.query(
			`insert into role_grants(user_id,scope_id,role) select id,$2,'learner' from "user" where id=$1 and email_verified on conflict do nothing`,
			[user, scope],
		);
		if (!grant.rowCount) throw new ConflictException();
		return c.result.parse({ id });
	}
	create(req: Request, input: z.infer<typeof c.enroll>) {
		return this.run(req, async (tx, a) => {
			await this.allowed(tx, a, input.scope);
			return this.add(tx, a, input.scope, input.userId, input.reason, req);
		});
	}
	preview(req: Request, id: string, destination: string) {
		return this.run(req, async (tx, a) => {
			const {
				rows: [source],
			} = await tx.query(
				"select scope_id from enrollments where id=$1 and user_id<>$2",
				[id, a.actor],
			);
			if (!source) throw new NotFoundException();
			await this.allowed(tx, a, source.scope_id);
			await this.allowed(tx, a, destination);
			return creditOptions(tx, id, destination);
		});
	}
	change(req: Request, id: string, data: z.infer<typeof c.enrollmentChange>) {
		return this.run(req, async (tx, a) => {
			const {
				rows: [row],
			} = await tx.query(
				"select scope_id,user_id,state,revision from enrollments where id=$1",
				[id],
			);
			if (!row) throw new NotFoundException();
			const cohort = await this.allowed(tx, a, row.scope_id);
			if (row.user_id === a.actor) throw new ForbiddenException();
			const action = data.action;
			if (
				data.revision !== row.revision ||
				!(row.state === "active"
					? action !== "reinstate"
					: row.state === "suspended" &&
						["reinstate", "withdraw"].includes(action))
			)
				throw new ConflictException();
			if (
				action === "transfer" &&
				(!data.destination ||
					data.destination === row.scope_id ||
					(cohort.state === "scheduled" && !cohort.future) ||
					(await this.allowed(tx, a, data.destination)).id !== cohort.id)
			)
				throw new ConflictException();
			if (action !== "transfer" && data.credit) throw new ConflictException();
			if (action === "transfer" && data.destination) {
				const plan = await creditOptions(tx, id, data.destination);
				const credit = data.credit;
				if (plan.required) {
					if (
						!credit ||
						credit.source !== plan.source ||
						credit.target !== plan.target
					)
						throw new ConflictException();
					const from = new Set(),
						to = new Set();
					for (const match of credit.matches) {
						if (
							from.has(match.from) ||
							to.has(match.to) ||
							!plan.completed.some((l) => l.id === match.from) ||
							!plan.lessons.some((l) => l.id === match.to)
						)
							throw new ConflictException();
						from.add(match.from);
						to.add(match.to);
					}
				} else if (credit) throw new ConflictException();
			}
			const state = {
				suspend: "suspended",
				withdraw: "withdrawn",
				reinstate: "active",
				transfer: "transferred",
				complete: "completed",
			}[action];
			const grant = await tx.query(
				`update role_grants set revision=revision+1,${action === "suspend" ? "suspended_at=now()" : action === "reinstate" ? "suspended_at=null" : "revoked_at=now()"} where user_id=$1 and scope_id=$2 and role='learner' and revoked_at is null`,
				[row.user_id, row.scope_id],
			);
			if (!grant.rowCount) throw new ConflictException();
			const result = await tx.query(
				"update enrollments set revision=revision+1,state=$2 where id=$1 and revision=$3",
				[id, state, data.revision],
			);
			if (!result.rowCount) throw new ConflictException();
			await record(
				tx,
				a.actor,
				row.scope_id,
				requestId(req),
				`enrollment-${action}`,
				id,
				data.reason,
				{ from: row.state, to: state, destination: data.destination },
			);
			if (action === "transfer" && data.destination) {
				const added = await this.add(
					tx,
					a,
					data.destination,
					row.user_id,
					data.reason,
					req,
				);
				if (data.credit) {
					for (const match of data.credit.matches)
						await tx.query(
							"insert into lesson_credits(enrollment_id,version_id,lesson_id,origin_enrollment,origin_version,origin_lesson,reason,actor) values($1,$2,$3,$4,$5,$6,$7,$8)",
							[
								added.id,
								data.credit.target,
								match.to,
								id,
								data.credit.source,
								match.from,
								data.reason,
								a.actor,
							],
						);
					await record(
						tx,
						a.actor,
						data.destination,
						requestId(req),
						"transfer-credit",
						added.id,
						data.reason,
						{ original: id, ...data.credit },
					);
				}
				return added;
			}
			return { id };
		});
	}
}
