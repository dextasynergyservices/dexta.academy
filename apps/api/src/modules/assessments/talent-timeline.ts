// Freeze only evidence pinned by both the approved result and verification revision.
// Published evaluator feedback is separate from verification notes and review drafts.
export const captureTimeline = `insert into talent_timelines(case_id,prior_revision,entries)
select t.id,coalesce((select max(revision) from talent_reviews where case_id=t.id),0),
coalesce((
 select jsonb_agg(jsonb_build_object(
 'skill',v.skill,'level',v.level,'verifiedAt',to_char(v.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'entry',a.body->>'kind'='entry','title',a.body->>'title',
 'week',case when (v.created_at at time zone h.timezone)::date between h.start_date and h.end_date
 then 1+((v.created_at at time zone h.timezone)::date-h.start_date)/7 end,
 'feedback',case when exists(select 1 from role_grants g where g.user_id=p.reviewer and g.scope_id=e.scope_id
 and g.role='evaluator' and g.revoked_at is null and g.suspended_at is null) then nullif(trim(p.feedback),'') end
 ) order by v.created_at,v.revision,v.id)
 from skill_verifications v
 join assessment_results p on p.id=v.result_id
 join assessment_attempts x on x.id=p.attempt_id and x.enrollment_id=e.id
 join assessment_versions a on a.id=x.assessment_id and a.scope_id=e.scope_id
 join activity_releases r on r.id=a.id
 left join lateral (select closes_at from activity_overrides where release_id=r.id and enrollment_id=e.id
 and revision>r.closed_revision and team_member_id is null order by revision desc limit 1) o on true
 where v.enrollment_id=e.id and v.level between 1 and 4 and v.created_at<=d.created_at
 and p.published_at<=d.created_at and x.submitted_at is not null and a.published and r.published
 and (a.body->>'visibility'='on-review' or (r.manual_close and o.closes_at is null) or coalesce(o.closes_at,r.closes_at)<=now())
 and a.version_id::text=d.snapshot->>'version'
 and (d.snapshot->'results') ? v.result_id::text
 and (d.snapshot->'skills') @> jsonb_build_array(jsonb_build_object('skill',v.skill))
 and (d.snapshot->'verifications') @> jsonb_build_array(jsonb_build_array(v.skill,v.revision,v.result_id))
), '[]'::jsonb)
from talent_cases t join graduation_decisions d on d.id=t.decision_id
join enrollments e on e.id=d.enrollment_id join cohorts h on h.id=e.cohort_id
where t.id=$1 and not exists(select 1 from graduation_decisions n where n.enrollment_id=e.id and n.revision>d.revision)
on conflict do nothing returning jsonb_array_length(entries) as total`;
