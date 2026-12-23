import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import { statusAt } from "./window.js";

export { statusAt };

// Always join to the exact enrollment and pinned release. Absence of a receipt never passes a check.
export const outstandingChecks = `select student.id as enrollment_id,plan.version_id,plan.lesson_id,
case when bool_or(receipt.state is null or receipt.state='failed') then 'required' else 'review' end as status
from enrollments student join release_plans plan on plan.scope_id=student.scope_id
join lesson_checks req on req.release_id=plan.id
left join check_progress receipt on receipt.check_id=req.id and receipt.enrollment_id=student.id
where receipt.state is null or (req.criterion='passed' and receipt.state<>'passed')
group by student.id,plan.version_id,plan.lesson_id`;
export function flatten(body: unknown) {
	return c.curriculum.parse(body).courses.flatMap((course) =>
		course.modules.flatMap((module) =>
			module.lessons.map(({ evaluatorNotes: _, ...lesson }) => ({
				...lesson,
				courseId: course.id,
				moduleId: module.id,
				course: course.title,
				module: module.title,
			})),
		),
	);
}
export async function resolve(
	tx: Transaction,
	scope: string,
	version: string,
	body: unknown,
	enrollment?: string,
	assessments: boolean | "projects" = false,
) {
	const titles = new Map(flatten(body).map((l) => [l.id, l.title]));
	const { rows } = await tx.query(
		`select p.id,p.rules,v.body->>'kind' as kind,p.lesson_id,r.published,r.manual_close,r.revision,r.reason,
r.opens_at,r.due_at,r.closes_at,r.attempts,o.opens_at as grant_start,o.due_at as grant_due,o.closes_at as grant_end,o.attempts as grant_attempts,o.reason as grant_reason,
clock_timestamp() as server_time
from release_plans p join activity_releases r on r.id=p.id
left join assessment_versions v on v.id=p.id
left join lateral(select * from activity_overrides g where g.release_id=p.id and g.enrollment_id=$3 and g.revision>r.closed_revision and (g.team_member_id is null or exists(select 1 from release_team_members m where m.id=g.team_member_id and m.enrollment_id=g.enrollment_id and m.release_id=g.release_id and m.removed_at is null)) order by g.revision desc limit 1)o on true
where p.scope_id=$1 and p.version_id=$2 and
case when p.rules ? 'recipient' then ($5 or ($3::uuid is null and $4) or ($3::uuid is not null and not $4))
else not $5 and (p.lesson_id is null)=$4 end
and ($3::uuid is null or not (p.rules ? 'recipient') or p.rules->>'recipient'=$3::uuid::text)
order by r.opens_at,p.id for share of r`,
		[
			scope,
			version,
			enrollment ?? null,
			assessments === true,
			assessments === "projects",
		],
	);
	return rows.map((row) => {
		const overridden = !!row.grant_start;
		const timing = {
			opens: (row.grant_start ?? row.opens_at).toISOString(),
			due: (row.grant_due ?? row.due_at).toISOString(),
			closes: (row.grant_end ?? row.closes_at).toISOString(),
			attempts: row.grant_attempts ?? row.attempts,
			late: row.rules.late,
		};
		const { recipient, ...rules } = row.rules;
		return c.activity.parse({
			...rules,
			category: row.lesson_id
				? "lesson"
				: recipient || row.kind === "practical"
					? "task"
					: "assessment",
			...timing,
			id: row.id,
			scope,
			version,
			lesson: row.lesson_id ?? row.id,
			title: row.lesson_id ? titles.get(row.lesson_id) : row.rules.title,
			revision: row.revision,
			overridden,
			reason: enrollment ? row.grant_reason : row.reason,
			status: statusAt(
				timing,
				row.server_time.getTime(),
				row.published,
				row.manual_close && !overridden,
			),
		});
	});
}
