// Bind scope, learner name, optional enrollment and support state after authorizing the track.
export const supportFilter = `($4::text is null or case when $4='paused' then exists(select 1 from support_pauses sp where sp.enrollment_id=e.id and sp.until>now())
 else exists(select 1 from support_cases sc where sc.enrollment_id=e.id and sc.state<>'resolved')
 and not exists(select 1 from support_pauses sp where sp.enrollment_id=e.id and sp.until>now()) end)`;
export const waitingQueue = `waiting as (
select x.enrollment_id,x.submitted_at from assessment_attempts x join members e on e.id=x.enrollment_id join assessment_versions a on a.id=x.assessment_id and a.version_id=e.curriculum_id
where x.submitted_at is not null and not exists(select 1 from assessment_results r where r.attempt_id=x.id)
union all
select e.id,x.submitted_at from project_submissions x join project_assignments pa on pa.id=x.assignment_id join members e on e.id=pa.enrollment_id join release_plans p on p.id=pa.id and p.version_id=e.curriculum_id
where x.submitted_at is not null and not exists(select 1 from project_recommendations r where r.submission_id=x.id)
), queue as (select enrollment_id,count(*)::int pending,min(submitted_at) oldest from waiting group by enrollment_id)`;
export const source = `with members as (
select e.id,u.name,e.scope_id,o.curriculum_id,e.created_at from enrollments e join "user" u on u.id=e.user_id join cohort_tracks o on o.id=e.scope_id
where e.scope_id=$1 and e.state='active' and strpos(lower(u.name),lower($2))>0 and ($3::uuid is null or e.id=$3)
 and ${supportFilter}
), marked as (
select a.enrollment_id,count(*) filter(where a.status in ('present','equivalent') and a.confirmed_by is not null)::int present
 from workshop_attendance a join members e on e.id=a.enrollment_id join workshops w on w.id=a.workshop_id join workshop_tracks wt on wt.workshop_id=w.id and wt.scope_id=$1
 where not w.cancelled and w.starts_at<=now() group by a.enrollment_id
), ${waitingQueue},
 report as (select e.id,e.name,m.measured_at,coalesce(m.stale_after>now(),false) fresh,coalesce((metrics->>'total')::int,0) total,coalesce((metrics->>'completed')::int,0) completed,
 coalesce((metrics->>'overdue')::int,0) overdue,coalesce((metrics->>'blockers')::int,0) blockers,coalesce(a.present,0) present,
 (select count(*)::int from workshop_tracks wt join workshops w on wt.workshop_id=w.id where wt.scope_id=$1 and not w.cancelled and w.starts_at<=now()) held,
 coalesce(q.pending,0) pending,q.oldest,p.until paused,coalesce(p.revision,0) as "pauseRevision",
 exists(select 1 from support_cases s where s.enrollment_id=e.id and s.state<>'resolved' and (p.until is null or p.until<=now())) flagged
 from members e left join learner_metrics m on m.enrollment_id=e.id and m.scope_id=$1 left join marked a on a.enrollment_id=e.id left join queue q on q.enrollment_id=e.id left join support_pauses p on p.enrollment_id=e.id), latest as (select distinct on(x.enrollment_id,x.assessment_id) x.enrollment_id,r.quarters,r.possible from assessment_attempts x join members e on e.id=x.enrollment_id
 join assessment_versions a on a.id=x.assessment_id and a.version_id=e.curriculum_id join activity_releases ar on ar.id=a.id
 left join lateral(select closes_at from activity_overrides where release_id=ar.id and enrollment_id=e.id and revision>ar.closed_revision and team_member_id is null order by revision desc limit 1) g on true
 join assessment_results r on r.attempt_id=x.id where a.published and ar.published and a.body->>'kind'='knowledge' and (a.body->>'visibility'='on-review' or (ar.manual_close and g.closes_at is null) or coalesce(g.closes_at,ar.closes_at)<=now())
 order by x.enrollment_id,x.assessment_id,x.sequence desc,r.revision desc),
 scores as (select enrollment_id,25.0*sum(quarters)/nullif(sum(possible),0) score from latest group by enrollment_id)`;
