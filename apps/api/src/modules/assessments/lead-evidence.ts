import type { Transaction } from "@dexta/pkg-db";
import { optionRows } from "../../option-rows.js";
import type { outcomeEvidence } from "./outcome-evidence.js";

export async function leadEvidence(
	tx: Transaction,
	id: string,
	scope: string,
	actor: string,
	packet: Awaited<ReturnType<typeof outcomeEvidence>>,
	previousToken?: string,
) {
	const { snapshot: s } = packet;
	const { pass, minimumCompetency, defenceMinimum, workshops } = s.policy;
	const decisions = (
		await optionRows(
			tx,
			`select revision,created_at,reason,(snapshot->'grade'->>'overall')::float8 score from graduation_decisions where enrollment_id=$1`,
			[id],
			"revision",
		)
	).sort((a, b) => b.revision - a.revision);
	const assessments = (
		await optionRows(
			tx,
			`select x.id,x.submitted_at,a.body->>'title' title,(25.0*r.quarters/nullif(r.possible,0))::float8 score,r.feedback
from assessment_results r join assessment_attempts x on x.id=r.attempt_id join assessment_versions a on a.id=x.assessment_id
where x.enrollment_id=$1 and a.scope_id=$2 and r.id=any($3::uuid[])`,
			[id, scope, s.results],
		)
	).sort((a, b) => a.submitted_at - b.submitted_at);
	const work = (
		await tx.query(
			`select s.id,s.evidence->>'reflection' reflection,s.evidence->'items' items,r.review->>'feedback' feedback
from project_submissions s join project_assignments a on a.id=s.assignment_id join project_recommendations r on r.submission_id=s.id
where a.enrollment_id=$1 and s.id=any($2::uuid[]) and r.published_at is not null and s.submitted_at is not null`,
			[id, s.projects.map((x) => x.id)],
		)
	).rows;
	const sessions = (
		await optionRows(
			tx,
			`select w.id,w.starts_at,w.title,a.status from workshops w join workshop_tracks t on t.workshop_id=w.id left join workshop_attendance a on a.workshop_id=w.id and a.enrollment_id=$1
where t.scope_id=$2 and not w.cancelled and w.starts_at<=now()`,
			[id, scope],
		)
	).sort((a, b) => a.starts_at - b.starts_at);
	return {
		scope,
		pass,
		minimumCompetency,
		defenceMinimum,
		workshops,
		skills: s.skills,
		credits: s.attendance.length,
		sessions: sessions.map((x) => ({
			id: x.id,
			title: x.title,
			status: x.status,
			credited: s.attendance.some((a) => a.workshop_id === x.id),
		})),
		assessments: assessments.map(({ submitted_at: _, ...row }) => row),
		work,
		reviewValid: !!packet.valid,
		canPublish:
			!!packet.valid &&
			packet.review?.actor !== actor &&
			!s.grade.gates.length &&
			previousToken !== packet.token,
		decisions: decisions.map(({ created_at, ...row }) => ({
			...row,
			date: created_at.toISOString(),
		})),
	};
}
