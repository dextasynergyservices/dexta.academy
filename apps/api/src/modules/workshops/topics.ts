import type { Transaction } from "@dexta/pkg-db";
import { agendaTopics as schema } from "@dexta/pkg-contracts";

// Staff only. Neither private learner text nor aggregate counts enter the published agenda.
export async function agendaTopics(tx: Transaction, scope: string) {
	const {
		rows: [row],
	} = await tx.query(
		`with track as (select id,curriculum_id as version from cohort_tracks where id=$1),
 learners as (select e.id from enrollments e where e.scope_id=$1 and e.state='active'),
 attempts as (select a.id,a.assessment_id,a.submitted_at,a.enrollment_id from assessment_attempts a join learners l on l.id=a.enrollment_id join assessment_versions v on v.id=a.assessment_id join track t on t.id=v.scope_id and t.version=v.version_id where v.published)
 select
 (select count(*)::int from discussion_threads d join discussion_posts p on p.id=d.id cross join track t
 where (d.channel_id like 'lesson:'||t.id||':'||t.version||':%' or d.channel_id like 'course:'||t.id||':'||t.version||':%')
 and not d.resolved and not p.deleted and not exists(select 1 from moderation_reports mr where mr.post_id=p.id and mr.status<>'dismiss')
 and not exists(select 1 from discussion_posts a where a.thread_id=d.id and a.id<>d.id and not a.deleted and not exists(select 1 from moderation_reports m where m.post_id=a.id and m.status<>'dismiss'))) as questions,
 (select count(*)::int from lesson_reflections f join learners l on f.enrollment_id=l.id join track t on f.version_id=t.version where length(trim(f.blocker))>0) as blockers,
 (select count(*)::int from attempts where submitted_at is null) as incomplete,
 (select count(*)::int from (select a.assessment_id from attempts a where a.submitted_at is not null and not exists(select 1 from assessment_results r where r.attempt_id=a.id) group by a.assessment_id having count(distinct a.enrollment_id)>1) pending) as reviews`,
		[scope],
	);
	return schema.parse(row);
}
