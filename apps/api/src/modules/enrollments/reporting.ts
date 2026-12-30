import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	NotFoundException,
	UnprocessableEntityException,
} from "@nestjs/common";
import { record } from "../../database.js";
import {
	demoReportUser,
	hosted,
	localOperations,
	reportUsers,
} from "../../local-operations.js";
import { source, waitingQueue } from "../../report-source.js";
import { summaries } from "./summary.js";

const localRisk = () => localOperations() || hosted("SUPPORT");
async function refresh(
	tx: Transaction,
	scope: string | null,
	syntheticOnly = false,
) {
	const { rows } = await tx.query(
		`select e.id,e.scope_id from enrollments e left join learner_metrics m on m.enrollment_id=e.id
 where ($1::uuid is null or e.scope_id=$1) and e.state='active' and (m.enrollment_id is null or m.stale_after<=now() or m.scope_id<>e.scope_id)
 and (not $2::boolean or exists(select 1 from "user" u where u.id=e.user_id and ${demoReportUser}))
 order by (m.scope_id is distinct from e.scope_id) desc,m.measured_at nulls first,e.id limit 100 for share of e`,
		[scope, syntheticOnly],
	);
	if (!rows.length) return;
	const counts = await summaries(
		tx,
		rows.map((x) => x.id),
		true,
	);
	await tx.query(
		`insert into learner_metrics(enrollment_id,scope_id,metrics,measured_at,stale_after)
 select x.id,x.scope_id,x.metrics,now(),now()+interval '5 minutes' from jsonb_to_recordset($1::jsonb) x(id uuid,scope_id uuid,metrics jsonb)
 on conflict(enrollment_id) do update set metrics=excluded.metrics,measured_at=excluded.measured_at,scope_id=excluded.scope_id,stale_after=excluded.stale_after
 where learner_metrics.measured_at<=excluded.measured_at`,
		[
			JSON.stringify(
				rows.map(({ id, scope_id }) => ({
					id,
					scope_id,
					metrics: counts.get(id) ?? {
						total: 0,
						completed: 0,
						overdue: 0,
						blockers: 0,
					},
				})),
			),
		],
	);
}

// Only called after the administrator check. Refresh at most one batch across the academy.
export async function academyTotals(tx: Transaction) {
	await refresh(tx, null);
	const {
		rows: [row],
	} = await tx.query(`with members as (
select e.id,e.user_id,e.scope_id,o.curriculum_id,u.name,c.name||' · '||t.name track
from enrollments e join cohort_tracks o on o.id=e.scope_id join tracks t on t.id=o.track_id
join cohorts c on c.id=e.cohort_id join "user" u on u.id=e.user_id where e.state='active'
), ${waitingQueue}, stats as (
select m.id,m.user_id,m.scope_id as scope,m.name,m.track,v.enrollment_id is not null fresh,
coalesce((v.metrics->>'completed')::int,0) completed,coalesce((v.metrics->>'total')::int,0) total,
coalesce((v.metrics->>'blockers')::int,0) blockers,coalesce((v.metrics->>'overdue')::int,0) overdue,
coalesce((v.metrics->>'pendingReview')::int,0) checks,coalesce(q.pending,0) pending,q.oldest
from members m left join learner_metrics v on v.enrollment_id=m.id and v.scope_id=m.scope_id and v.stale_after>now()
left join queue q on q.enrollment_id=m.id
), preview as (
select id,scope,name,track,oldest,pending,blockers,overdue,
jsonb_build_object('total',total,'completed',completed,'blockers',blockers,'overdue',overdue,'pendingReview',pending) summary from stats
)
select count(*)::int total,count(distinct scope)::int tracks,count(*) filter(where fresh)::int measured,
(100.0*sum(completed)/nullif(sum(total),0))::float8 average,coalesce(sum(checks),0)::int checks,
count(*) filter(where blockers>0 or overdue>0)::int attention,
jsonb_build_object('learners',count(distinct user_id),'cohorts',(select count(*) from cohorts where state='active'),
'pending',coalesce(sum(pending),0),
'reviews',array(select jsonb_build_object('id',id,'scope',scope,'name',name,'track',track,'summary',summary) from preview where pending>0 order by oldest,id limit 3),
'support',array(select jsonb_build_object('id',id,'scope',scope,'name',name,'track',track,'summary',summary) from preview where blockers>0 or overdue>0 order by blockers desc,overdue desc,id limit 3)) academy from stats`);
	const configured = (...keys: string[]) =>
		keys.every((key) => !!process.env[key]?.trim());
	return c.staffTotals.parse({
		...row,
		academy: {
			...row.academy,
			integrationSetup: {
				storage: configured(
					"R2_ACCOUNT_ID",
					"R2_BUCKET",
					"R2_ACCESS_KEY_ID",
					"R2_SECRET_ACCESS_KEY",
				),
				mail: configured(
					"RESEND_API_KEY",
					"RESEND_FROM",
					"RESEND_WEBHOOK_SECRET",
				),
				github: configured(
					"GITHUB_APP_CLIENT_ID",
					"GITHUB_APP_PRIVATE_KEY",
					"GITHUB_WEBHOOK_SECRET",
				),
				monitoring: configured("SENTRY_DSN"),
			},
		},
	});
}
export async function detectLocalSupport(tx: Transaction, scope: string) {
	if (!localRisk()) throw new ForbiddenException();
	await refresh(tx, scope, localOperations());
	const rule = (
		await tx.query(
			"select b.body from cohort_tracks o join cohorts h on h.id=o.cohort_id left join business_policies b on b.revision=h.business_revision where o.id=$1",
			[scope],
		)
	).rows[0];
	const rules = c.operatingRules.parse(rule?.body ?? c.initialRules);
	await tx.query(
		`with candidates as (
 select e.id,e.created_at,m.metrics,o.curriculum_id,greatest(p.until,e.created_at,h.start_date::timestamp at time zone h.timezone) resumed from enrollments e
 join cohorts h on h.id=e.cohort_id join cohort_tracks o on o.id=e.scope_id join "user" u on u.id=e.user_id
 join learner_metrics m on m.enrollment_id=e.id left join support_pauses p on p.enrollment_id=e.id
 where e.scope_id=$1 and e.state='active' and h.state='active' and h.start_date<=(now() at time zone h.timezone)::date
 and m.scope_id=e.scope_id and m.stale_after>now() and ${reportUsers()} and (p.until is null or p.until<=now()) order by m.measured_at desc,e.id limit 100
 ), assignments as (
 select e.id,coalesce(g.due_at,r.due_at) due,greatest(x.submitted_at,s.submitted_at) submitted,e.resumed
 from candidates e join release_plans rp on rp.scope_id=$1 and rp.version_id=e.curriculum_id
 join activity_releases r on r.id=rp.id and r.published
 left join project_assignments pa on pa.id=rp.id and pa.enrollment_id=e.id
 left join assessment_versions v on v.id=rp.id and v.published
 left join lateral(select max(submitted_at) submitted_at from assessment_attempts where assessment_id=v.id and enrollment_id=e.id) x on true
 left join lateral(select max(submitted_at) submitted_at from project_submissions where assignment_id=pa.id) s on true
 left join lateral(select due_at from activity_overrides where release_id=rp.id and enrollment_id=e.id and revision>r.closed_revision and team_member_id is null order by revision desc limit 1) g on true
 where (pa.id is not null or v.body->>'kind'='practical') and (rp.rules->>'required')::boolean
 ), signals as (
 select e.id,e.metrics,greatest(e.created_at,e.resumed,
 (select max(submitted) from assignments a where a.id=e.id),
 (select max(confirmed_at) from resource_progress where enrollment_id=e.id and version_id=e.curriculum_id),
 (select max(updated_at) from lesson_reflections where enrollment_id=e.id and version_id=e.curriculum_id and length(trim(reflection))>0)) last_seen,
 (select max(cp.updated_at) from check_progress cp join lesson_checks lc on lc.id=cp.check_id join release_plans rp on rp.id=lc.release_id where cp.enrollment_id=e.id and rp.version_id=e.curriculum_id and cp.state='failed' and cp.updated_at>=e.resumed having count(*)>=$2) failed
 ,(select max(due) from assignments a where a.id=e.id and submitted is null and due between resumed and now() having count(*)>=$3) missed
 from candidates e)
 insert into support_cases(enrollment_id,trigger_kind,evidence_at)
 select id,kind,stamp from signals cross join lateral (values
 ('inactive',case when (metrics->>'total')::int>(metrics->>'completed')::int and last_seen<=now()-make_interval(days=>$4) then last_seen+make_interval(days=>$4) end),
 ('missed',missed),('failed',failed)) risk(kind,stamp)
 where stamp is not null and not exists(select 1 from support_cases s where s.enrollment_id=signals.id and s.trigger_kind=risk.kind and s.state<>'resolved')
 on conflict do nothing`,
		[scope, rules.failed, rules.missed, rules.inactiveDays],
	);
}
export async function dashboard(
	tx: Transaction,
	q: c.ReportQuery,
	canManage: boolean,
) {
	await refresh(tx, q.scope);
	if (q.support && !localRisk()) throw new ForbiddenException();
	const args = [q.scope, q.q ?? "", q.enrollment ?? null, q.support ?? null];
	const {
		rows: [totals],
	} = await tx.query(
		`${source}
 select coalesce(min(measured_at),now()) stamp,count(*)::int active,count(*) filter(where fresh)::int measured,coalesce(sum(total),0)::int required,coalesce(sum(completed),0)::int completed,
 coalesce(sum(present),0)::int present,coalesce(sum(held),0)::int held,coalesce(sum(pending),0)::int pending,min(oldest) oldest,count(*) filter(where flagged)::int support,
 (select avg(score)::float8 from scores) assessment,(select count(*)::int from scores) assessed,
 array(select count(r.confirmed_at)::int from generate_series(6,0,-1) d left join (select rp.confirmed_at from resource_progress rp join members e on e.id=rp.enrollment_id and e.curriculum_id=rp.version_id where rp.confirmed_at>=now()-interval '7 days') r on (r.confirmed_at at time zone 'Africa/Lagos')::date=(now() at time zone 'Africa/Lagos')::date-d group by d order by d desc) activity from report`,
		args,
	);
	const size = Number(q.size ?? 20);
	const { rows } = await tx.query(
		`${source} select report.*,case when $6::boolean then (select (d.snapshot->'grade'->>'overall')::float8 from graduation_decisions d where d.enrollment_id=report.id order by revision desc limit 1) end as "publishedOverall",(select score::float8 from scores where enrollment_id=report.id) assessment from report where ($5::uuid is null or id>$5) order by id limit $7`,
		[
			...args,
			q.after ?? null,
			canManage && (localOperations() || hosted("GRADUATION")),
			size + 1,
		],
	);
	const page = rows.slice(0, size);
	const cases = localRisk()
		? (
				await tx.query(
					"select s.id,s.enrollment_id,s.trigger_kind kind,s.evidence_at,s.state,s.plan,s.revision from support_cases s where s.enrollment_id=any($1::uuid[]) and s.state<>'resolved' order by s.opened_at desc",
					[page.map((r) => r.id)],
				)
			).rows
		: [];
	const { stamp, ...metrics } = totals;
	return c.reportPage.parse({
		...metrics,
		asOf: stamp.toISOString(),
		oldest: metrics.oldest?.toISOString() ?? null,
		localSupport: localRisk(),
		canManage,
		next: rows.length > size ? page.at(-1)?.id : null,
		items: page.map(({ fresh, measured_at, flagged, ...item }) => ({
			...item,
			oldest: item.oldest?.toISOString() ?? null,
			paused: item.paused?.toISOString() ?? null,
			support:
				item.paused > new Date()
					? []
					: cases
							.filter((x) => x.enrollment_id === item.id)
							.map(({ enrollment_id, evidence_at, ...s }) => ({
								...s,
								evidence: evidence_at.toISOString(),
							})),
		})),
	});
}
export async function resolveSupport(
	tx: Transaction,
	actor: string,
	request: string,
	id: string,
	d:
		| ReturnType<typeof c.supportChange.parse>
		| ReturnType<typeof c.supportPause.parse>,
	manage: boolean,
) {
	if (!localRisk()) throw new ForbiddenException();
	const pause = "until" in d;
	if (pause && !manage) throw new ForbiddenException();
	if (pause && d.until !== null && Date.parse(d.until) <= Date.now())
		throw new UnprocessableEntityException();
	const {
		rows: [student],
	} = await tx.query(
		`select e.id from enrollments e join "user" u on u.id=e.user_id where e.scope_id=$1 and e.state='active' and e.user_id<>$3 and ${reportUsers()} and e.id=${pause ? "$2" : "(select enrollment_id from support_cases where id=$2)"} for update of e`,
		[d.scope, id, actor],
	);
	if (!student) throw new NotFoundException();
	const resume = pause && d.until === null;
	const changed = resume
		? await tx.query(
				"update support_pauses set until=now(),actor_id=$2,revision=revision+1 where enrollment_id=$1 and revision=$3 and until>now()",
				[id, actor, d.revision],
			)
		: pause
			? await tx.query(
					"insert into support_pauses(enrollment_id,until,actor_id) select $1,$2,$3 where $4::int=0 or exists(select 1 from support_pauses where enrollment_id=$1) on conflict(enrollment_id) do update set until=excluded.until,actor_id=excluded.actor_id,revision=support_pauses.revision+1 where support_pauses.revision=$4",
					[id, d.until, actor, d.revision],
				)
			: await tx.query(
					"update support_cases set state=$2,plan=$3,actor_id=$4,revision=revision+1 where id=$1 and revision=$5 and state<>'resolved' and not exists(select 1 from support_pauses p where p.enrollment_id=support_cases.enrollment_id and p.until>now())",
					[id, d.state, d.plan, actor, d.revision],
				);
	if (!changed.rowCount) throw new ConflictException();
	await record(
		tx,
		actor,
		d.scope,
		request,
		resume ? "support.resume" : pause ? "support.pause" : "support.review",
		id,
		d.reason,
		{ revision: d.revision + 1 },
	);
	return { revision: d.revision + 1 };
}
