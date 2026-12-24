import type { Transaction } from "@dexta/pkg-db";
import { flatten, outstandingChecks } from "../releases/index.js";

// Only receive IDs from the authorized roster page. Never select reflection text.
export async function summaries(
	tx: Transaction,
	ids: string[],
	releasedOnly = false,
) {
	const { rows } = await tx.query(lessonRows("$1", "$2"), [ids, releasedOnly]);
	const result = new Map<
		string,
		{
			total: number;
			completed: number;
			overdue: number;
			pendingReview: number;
			blockers: number;
		}
	>();
	const manifests = new Map<string, ReturnType<typeof flatten>>();
	if (!rows.length) return result;
	const versions = [...new Set(rows.map((row) => row.version))];
	const { rows: documents } = await tx.query(
		"select id,body from content_manifests where id=any($1::uuid[])",
		[versions],
	);
	for (const document of documents)
		manifests.set(document.id, flatten(document.body));
	for (const row of rows) {
		const lesson = manifests
			.get(row.version)
			?.find((l) => l.id === row.lesson_id);
		if (!lesson) continue;
		const summary = result.get(row.id) ?? {
			total: 0,
			completed: 0,
			overdue: 0,
			blockers: 0,
			pendingReview: 0,
		};
		result.set(row.id, summary);
		summary.total++;
		if (row.blocked) summary.blockers++;
		if (row.check_status === "review") {
			summary.pendingReview++;
			continue;
		}
		if (row.check_status) {
			if (row.overdue) summary.overdue++;
			continue;
		}
		if (
			row.credited ||
			(row.reflected &&
				lesson.resources.every(
					(r) => !r.required || row.confirmed.includes(r.id),
				))
		)
			summary.completed++;
		else if (row.overdue) summary.overdue++;
	}
	return result;
}

function lessonRows(ids: string, released: string) {
	return `select e.id,o.curriculum_id as version,p.lesson_id,checks.status as check_status,
exists(select 1 from lesson_credits lc where lc.enrollment_id=e.id and lc.version_id=m.id and lc.lesson_id=p.lesson_id) as credited,
coalesce(g.due_at,r.due_at)<clock_timestamp() as overdue,
length(trim(f.reflection))>0 as reflected,length(trim(f.blocker))>0 as blocked,
array(select resource_id from resource_progress rp where rp.enrollment_id=e.id and rp.version_id=m.id and rp.lesson_id=p.lesson_id and rp.confirmed_at is not null) as confirmed
from enrollments e join cohort_tracks o on o.id=e.scope_id
join content_manifests m on m.id=o.curriculum_id
join release_plans p on p.scope_id=o.id and p.version_id=m.id and p.lesson_id is not null
join activity_releases r on r.id=p.id
left join lateral(select due_at,opens_at from activity_overrides a where a.release_id=p.id and a.enrollment_id=e.id and a.revision>r.closed_revision and (a.team_member_id is null or exists(select 1 from release_team_members tm where tm.id=a.team_member_id and tm.enrollment_id=e.id and tm.release_id=p.id and tm.removed_at is null)) order by revision desc limit 1) g on true
left join (${outstandingChecks}) checks on checks.enrollment_id=e.id and checks.version_id=m.id and checks.lesson_id=p.lesson_id
left join lesson_reflections f on f.enrollment_id=e.id and f.version_id=m.id and f.lesson_id=p.lesson_id
where e.id=any(${ids}::uuid[]) and r.published and (p.rules->>'required')::boolean
and ((not ${released}::boolean and (p.rules->>'upcoming')::boolean) or coalesce(g.opens_at,r.opens_at)<=clock_timestamp() or r.manual_close and g.opens_at is null)`;
}

// Reuse the roster's release, override and evidence rules before the cursor limit.
export const attentionFilter = `($11::text is null or exists(
 select 1 from (${lessonRows("array[candidate.id]", "false")}) lesson
 where case $11
 when 'blocked' then blocked
 when 'awaiting' then check_status='review'
 when 'delayed' then overdue and check_status is distinct from 'review' and
 (check_status is not null or not credited and (not coalesce(reflected,false) or exists(
 select 1 from content_manifests cm cross join lateral jsonb_path_query(cm.body,'$.courses[*].modules[*].lessons[*]') l
 cross join lateral jsonb_array_elements(l->'resources') res
 where cm.id=lesson.version and l->>'id'=lesson.lesson_id::text and (res->>'required')::boolean and not (res->>'id'=any(lesson.confirmed::text[])))))
 else false end))`;
