import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
	UnprocessableEntityException,
} from "@nestjs/common";
import type { Request } from "express";
import { record } from "../../database.js";
import { requestId } from "../../operation.js";
import { optionRows } from "../../option-rows.js";
import { reviewRows } from "../../review-page.js";
import { publishedResult } from "../notifications/index.js";
import { Authoring, saveEdition } from "./Authoring.js";

import { latestResults } from "./Profiles.js";

const fields = `x.id,u.name,a.body->>'title' as title,x.submitted_at,coalesce(r.revision,0) as revision,r.reviewer as assignee,exists(select 1 from assessment_results p where p.attempt_id=x.id) reviewed`;
const source = `from assessment_attempts x join assessment_versions a on a.id=x.assessment_id join enrollments e on e.id=x.enrollment_id and e.scope_id=a.scope_id join "user" u on u.id=e.user_id left join assessment_reviews r on r.attempt_id=x.id where a.scope_id=$1 and a.version_id=$2 and x.submitted_at is not null and ($3 or r.reviewer=$4) and e.user_id<>$4 and e.state='active'`;
const staff = `select distinct u.id,u.name from staff_assignments s join "user" u on u.id=s.user_id join cohort_tracks o on o.id=s.scope_id join cohorts h on h.id=o.cohort_id join role_grants g on g.user_id=s.user_id and (g.scope_id=s.scope_id or (s.role='mentor' and g.scope_id=h.program_id)) and g.role::text=s.role where s.scope_id=$1 and s.role in ('mentor','evaluator') and g.revoked_at is null and g.suspended_at is null union select u.id,u.name from role_grants g join "user" u on u.id=g.user_id join profiles p on p.user_id=u.id where g.scope_id=$1 and g.role='evaluator' and g.revoked_at is null and g.suspended_at is null and p.disabled_at is null`;
const row = ({
	submitted_at,
	...r
}: Record<string, unknown> & { submitted_at: Date }) => ({
	...r,
	submitted: submitted_at.toISOString(),
});
export function total(review: c.Review, d: c.Evaluation) {
	const manual = review.questions.filter((q) => !c.objective(q));
	if (
		d.marks.length !== manual.length ||
		!d.feedback.trim() ||
		(review.history.length && !d.reason.trim())
	)
		throw new UnprocessableEntityException();
	// One unit is one quarter of a hundredth of a point. Preserve integer weights until display.
	let quarters = review.earned * 400;
	for (const q of manual) {
		const levels = d.marks.find((m) => m.id === q.id)?.levels;
		const criteria = review.rubric?.body.criteria;
		if (
			!levels ||
			!criteria ||
			levels.length !== criteria.length ||
			levels.some((n) => n < 0)
		)
			throw new UnprocessableEntityException();
		quarters += criteria.reduce(
			(sum, k, i) => sum + q.points * k.weight * levels[i],
			0,
		);
	}
	return {
		quarters,
		possible: 100 * review.questions.reduce((sum, q) => sum + q.points, 0),
	};
}
@Injectable()
export class Reviews {
	constructor(@Inject(Authoring) readonly auth: Authoring) {}
	rubrics(req: Request, id: string) {
		return this.auth.run(req, id, (tx, s) => this.list(tx, s));
	}
	async list(tx: Transaction, s: c.AcademicScope) {
		return c.rubricList.parse(
			(
				await tx.query(
					"select id,scope_id as scope,version_id as version,revision,body,published as publish from rubric_versions where scope_id=$1 and version_id=$2 order by updated_at desc",
					[s.scope, s.version],
				)
			).rows,
		);
	}
	saveRubric(req: Request, d: c.Rubric) {
		return this.auth.run(req, d.scope, async (tx, s, actor) => {
			if (
				s.version !== d.version ||
				d.body.criteria.reduce((n, k) => n + k.weight, 0) !== 100
			)
				throw new UnprocessableEntityException();
			await saveEdition(tx, "rubric_versions", d, actor);
			await record(
				tx,
				actor,
				s.scope,
				requestId(req),
				"rubric.save",
				d.id,
				"Rubric edition",
				{ revision: d.revision + 1, published: d.publish },
			);
			return { id: d.id };
		});
	}
	queue(req: Request, d: ReturnType<typeof c.reviewPage.parse>) {
		return this.auth.run(
			req,
			d.scope,
			async (tx, s, actor) => {
				const params = [s.scope, s.version, s.lead, actor, d.filter];
				const sql = `from (select ${fields} ${source}) q where $5='all' or reviewed=($5='reviewed')`;
				const { rows, total } = await reviewRows(tx, sql, params, d);
				const { assigned, pending } = (
					await tx.query(
						`select count(*)::int assigned,count(*) filter(where not reviewed)::int pending from (select ${fields} ${source}) q`,
						params.slice(0, 4),
					)
				).rows[0];
				// A result needs verification while any assessed skill lacks a record.
				const unverified =
					s.author &&
					s.grader &&
					!s.lead &&
					d.filter === "pending" &&
					d.page === 0
						? (
								await tx.query(
									`select count(*)::int as total from (${latestResults}) r
join enrollments e on e.id=r.enrollment_id and e.scope_id=$1 and e.state='active'
where e.user_id<>$3 and exists (
select 1 from jsonb_array_elements(r.body->'questions') q
where not exists (select 1 from skill_verifications v
where v.enrollment_id=e.id and v.result_id=r.id and v.skill=q->>'skill'))`,
									[s.scope, s.version, actor],
								)
							).rows[0].total
						: undefined;
				return c.reviewQueue.parse({
					unverified,
					rows: rows.map(row),
					assigned,
					pending,
					total,
					staff: s.lead ? (await tx.query(staff, [s.scope])).rows : [],
				});
			},
			true,
		);
	}
	async detail(tx: Transaction, s: c.AcademicScope, actor: string, id: string) {
		const {
			rows: [x],
		} = await tx.query(
			`select ${fields},x.answers,x.disclosure,x.earned,x.question_order,a.body,r.draft ${source} and x.id=$5 for update of x`,
			[s.scope, s.version, s.lead, actor, id],
		);
		if (!x) throw new NotFoundException();
		const { body, question_order, draft, ...info } = x;
		const b = c.assessmentBody.parse(body);
		const rubric = b.rubric
			? (await this.list(tx, s)).find((r) => r.id === b.rubric)
			: null;
		const history = (
			await tx.query(
				"select revision,reason,feedback,25.0*quarters/possible as score from assessment_results where attempt_id=$1 order by revision desc",
				[id],
			)
		).rows.map((r) => ({ ...r, score: Number(r.score) }));
		const previousAttempts = (
			await optionRows(
				tx,
				`select x.id,x.sequence,x.submitted_at,latest.score,latest.feedback
			from assessment_attempts current_attempt join assessment_attempts x on x.assessment_id=current_attempt.assessment_id and x.enrollment_id=current_attempt.enrollment_id and x.sequence<current_attempt.sequence
			left join assessment_reviews r on r.attempt_id=x.id
			left join lateral(select 25.0*quarters/possible as score,feedback from assessment_results where attempt_id=x.id order by revision desc limit 1) latest on true
			where current_attempt.id=$1 and x.submitted_at is not null and ($2::boolean or r.reviewer=$3)
			`,
				[id, s.lead, actor],
			)
		)
			.sort((a, b) => b.sequence - a.sequence)
			.map(({ sequence, submitted_at, score, feedback }) => ({
				sequence,
				submitted: submitted_at.toISOString(),
				score: score === null ? null : Number(score),
				feedback,
			}));
		return c.evidence.parse({
			previousAttempts,
			...row(info),
			questions: question_order.map((k: string) =>
				b.questions.find((q) => q.id === k),
			),
			draft:
				x.assignee === actor && draft
					? c.reviewDraft.parse({
							feedback: draft.feedback,
							marks: draft.marks,
							reason: draft.reason,
						})
					: null,
			recommendation: s.lead && draft?.shared ? draft.shared : null,
			retest: draft?.retest === true,
			history,
			rubric,
		});
	}
	evidence(req: Request, id: string, d: { id: string }) {
		return this.auth.run(
			req,
			d.id,
			(tx, s, actor) => this.detail(tx, s, actor, id),
			true,
		);
	}
	assign(req: Request, id: string, d: ReturnType<typeof c.assignReview.parse>) {
		return this.auth.run(req, d.scope, async (tx, s, actor) => {
			if (
				!s.lead ||
				!(await tx.query(staff, [s.scope])).rows.some(
					(r) => r.id === d.assignee,
				)
			)
				throw new ForbiddenException();
			const x = await this.detail(tx, s, actor, id);
			if (x.revision !== d.revision || x.assignee)
				throw new ConflictException();
			await tx.query(
				"insert into assessment_reviews(attempt_id,reviewer,revision,draft) values($1,$2,1,$3)",
				[id, d.assignee, { marks: [], reason: "", feedback: "" }],
			);
			await record(
				tx,
				actor,
				s.scope,
				requestId(req),
				"review.assign",
				id,
				"Review assignment",
				{ assignee: d.assignee },
			);
			return { id };
		});
	}
	evaluate(req: Request, id: string, d: c.Evaluation) {
		return this.auth.run(
			req,
			d.scope,
			async (tx, s, actor) => {
				const x = await this.detail(tx, s, actor, id);
				if (d.revision !== x.revision) throw new ConflictException();
				if (
					(d.action === "publish" && !s.grader) ||
					(d.action !== "publish" && x.assignee && x.assignee !== actor)
				)
					throw new ForbiddenException();
				if (d.action === "retest" && !d.reason.trim())
					throw new UnprocessableEntityException();
				const draft = {
					feedback: d.feedback,
					reason: d.reason,
					marks: d.marks,
				};
				if (d.action === "recommend") total(x, d);
				const handoff = {
					...draft,
					shared:
						d.action === "recommend" || d.action === "retest" ? draft : null,
					retest: d.action === "retest",
				};
				const updated = await tx.query(
					`insert into assessment_reviews(attempt_id,reviewer,revision,draft) values($1,$2,1,$3) on conflict(attempt_id) do update set revision=assessment_reviews.revision+1,updated_at=now(),draft=case when assessment_reviews.reviewer=$2 then $3 else assessment_reviews.draft end where assessment_reviews.revision=$4 returning revision`,
					[id, actor, handoff, x.revision],
				);
				if (!updated.rowCount || updated.rows[0].revision !== x.revision + 1)
					throw new ConflictException();
				if (d.action === "publish") {
					const { quarters, possible } = total(x, d);
					const {
						rows: [result],
					} = await tx.query(
						"insert into assessment_results(attempt_id,revision,reviewer,feedback,reason,marks,quarters,possible) values($1,$2,$3,$4,$5,$6,$7,$8) returning id",
						[
							id,
							x.revision + 1,
							actor,
							d.feedback,
							d.reason,
							JSON.stringify(d.marks),
							quarters,
							possible,
						],
					);
					await tx.query(
						"insert into assessment_outbox(result_id) values($1)",
						[result.id],
					);
					await publishedResult(tx, result.id);
					// Serialize components for the same learner before taking an immutable grade snapshot.
					await tx.query(
						"select e.id from enrollments e join assessment_attempts x on x.enrollment_id=e.id where x.id=$1 for update of e",
						[id],
					);
					await tx.query(
						`with pinned as (
 select e.id,o.policy_id,o.curriculum_id,o.id as scope from enrollments e join assessment_attempts x on x.enrollment_id=e.id join cohort_tracks o on o.id=e.scope_id where x.id=$1
 ), latest as (
 select distinct on(a.id) a.id,p.id as source,p.quarters,p.possible
 from pinned t join assessment_versions a on a.scope_id=t.scope and a.version_id=t.curriculum_id
 left join assessment_attempts x on x.assessment_id=a.id and x.enrollment_id=t.id
 left join assessment_results p on p.attempt_id=x.id
 where a.published and a.body->>'kind'='knowledge'
 order by a.id,(p.id is not null) desc,x.sequence desc,p.revision desc
 )
 insert into grade_snapshots(enrollment_id,policy_id,version_id,sources,breakdown)
 select id,policy_id,curriculum_id,(select coalesce(jsonb_agg(source) filter(where source is not null),'[]'::jsonb) from latest),
 jsonb_build_object('assessments',(select case when count(*)=count(source) then 25.0*sum(quarters)/nullif(sum(possible),0) end from latest),'result',$2::uuid) from pinned`,
						[id, result.id],
					);
				}
				await record(
					tx,
					actor,
					s.scope,
					requestId(req),
					`review.${d.action}`,
					id,
					d.reason || "Assessment evaluation",
					{ revision: x.revision + 1 },
				);
				return { id };
			},
			true,
		);
	}
}
