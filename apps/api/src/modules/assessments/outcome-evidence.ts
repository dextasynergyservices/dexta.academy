import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import { ConflictException } from "@nestjs/common";
import { hash } from "../../database.js";
import { finalGrade, readiness } from "./grades.js";
import type { Profiles } from "./Profiles.js";

export function verifiedSkills(p: c.AcademicProfile) {
	return p.skills.map((skill) => {
		const rows = p.history.filter((v) => v.skill === skill);
		const current = rows.find((v) =>
			p.sources.some((s) => !s.baseline && s.id === v.result),
		);
		const entry = rows.find((v) =>
			p.sources.some((s) => s.baseline && s.id === v.result),
		);
		return {
			skill,
			current: current?.level ?? 0,
			baseline:
				entry?.level &&
				current?.level &&
				Date.parse(entry.date) < Date.parse(current.date)
					? entry.level
					: null,
		};
	});
}
export async function outcomeEvidence(
	tx: Transaction,
	profiles: Profiles,
	id: string,
	scope: string,
	version: string,
) {
	const [p] = await profiles.profiles(tx, scope, version, true, id);
	if (!p?.policy || !p.grade) throw new ConflictException();
	const daily = (
		await tx.query(
			`select v.id,v.body->>'title' title from assessment_versions v join release_plans p on p.id=v.id join activity_releases a on a.id=v.id
 where v.scope_id=$1 and v.version_id=$2 and v.published and a.published and v.body->>'kind'='practical' and (p.rules->>'required')::boolean order by v.id limit 101`,
			[scope, version],
		)
	).rows;
	const policyRow = (
		await tx.query(
			"select b.body from cohort_tracks o join cohorts h on h.id=o.cohort_id left join business_policies b on b.revision=h.business_revision where o.id=$1",
			[scope],
		)
	).rows[0];
	const required = c.operatingRules.parse(
		policyRow?.body ?? c.initialRules,
	).requiredProjects;
	const projects = (
		await tx.query(
			`select s.id,v.body->>'title' title,(r.review->>'score')::float8 score from project_assignments a join project_versions v on v.id=a.version_id join release_plans p on p.id=a.id
 join lateral(select id from project_submissions where assignment_id=a.id and submitted_at is not null order by attempt desc limit 1) s on true
 join project_recommendations r on r.submission_id=s.id where a.enrollment_id=$1 and p.version_id=$2 and r.published_at is not null and r.review->>'decision'='approved' and (p.rules->>'required')::boolean order by a.id limit 31`,
			[id, version],
		)
	).rows;
	const finals = (
		await tx.query(
			`select a.id,(s.marks->>'score')::float8 team,(g.marks->>'individualScore')::float8 individual,(g.marks->>'defenceScore')::float8 defence
 from private_contributions a join team_deliveries d on d.proposal_id=a.proposal_id join shared_reviews s on s.proposal_id=d.proposal_id join defence_reviews g on g.contribution_id=a.id
 join lateral jsonb_to_recordset(d.snapshot->'policies') pin(id uuid,scope uuid,policy uuid) on pin.id=a.enrollment_id join cohort_tracks o on o.id=pin.scope and pin.policy=o.policy_id where a.enrollment_id=$1 and pin.scope=$2 limit 2`,
			[id, scope],
		)
	).rows;
	const capstone = finals.length === 1 ? finals[0] : null;
	const attendance = (
		await tx.query(
			`select a.workshop_id,a.revision from workshop_attendance a join workshops w on w.id=a.workshop_id join workshop_tracks t on t.workshop_id=w.id where a.enrollment_id=$1 and t.scope_id=$2 and not w.cancelled and w.starts_at<=now() and a.status in ('present','equivalent') and a.confirmed_by is not null order by w.id`,
			[id, scope],
		)
	).rows;
	const review = (
		await tx.query(
			"select * from outcome_reviews where enrollment_id=$1 order by revision desc limit 1",
			[id],
		)
	).rows[0];
	const marks =
		review?.version_id === version ? c.reviewMarks.parse(review.marks) : null;
	const submissions = (
		await tx.query(
			`select distinct on(assessment_id) assessment_id,id from assessment_attempts where enrollment_id=$1 and assessment_id=any($2::uuid[]) and submitted_at is not null order by assessment_id,sequence desc`,
			[id, daily.map((x) => x.id)],
		)
	).rows;
	const valid =
		marks &&
		daily.length > 0 &&
		submissions.length === daily.length &&
		daily.length === marks.daily.length &&
		daily.every((x) => marks.daily.some((y) => y.activity === x.id));
	const skills = verifiedSkills(p);
	const overall = finalGrade(p.policy, {
		assessments: p.grade.assessments ?? undefined,
		weekly:
			projects.length === required
				? projects.reduce((n, x) => n + x.score, 0) / required
				: undefined,
		team: capstone?.team,
		individual: capstone?.individual,
		defence: capstone?.defence,
		daily: valid
			? (25 * marks.daily.reduce((n, x) => n + x.level, 0)) / marks.daily.length
			: undefined,
		professionalism: valid ? 25 * marks.professionalism : undefined,
	});
	const grade = {
		assessments: p.grade.assessments,
		overall,
		gates: readiness(
			p.policy,
			overall,
			skills.map((s) => s.current),
			{
				requiredProjects: required,
				projects: projects.length === required ? required : 0,
				capstone: !!capstone,
				defence: capstone?.defence,
				attendance: attendance.length,
			},
		),
	};
	// Preserve the published evidence token for cohorts created before policy versioning.
	const snapshot = {
		...(policyRow?.body ? { requiredProjects: required } : {}),
		version,
		submissions,
		grade,
		attendance,
		projects,
		capstone,
		skills,
		policy: p.policy,
		daily,
		review: review?.id ?? null,
		results: p.sources.map((x) => x.id).sort(),
		verifications: p.history.map((x) => [x.skill, x.revision, x.result]).sort(),
	};
	return {
		snapshot,
		token: hash(JSON.stringify(snapshot)),
		review,
		marks,
		valid,
	};
}
