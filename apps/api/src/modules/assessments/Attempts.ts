import { randomInt } from "node:crypto";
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
import { ActivityClosed } from "../../errors.js";
import { LearningService } from "../learning/index.js";
import { resolve } from "../releases/index.js";
import { Authoring } from "./Authoring.js";
import { score, validAnswer } from "./scoring.js";

type Card = c.TestCard;
type Write = ReturnType<typeof c.answerWrite.parse>;
@Injectable()
export class Attempts {
	constructor(
		@Inject(Authoring) readonly auth: Authoring,
		@Inject(LearningService) readonly learning: LearningService,
	) {}
	run<T>(
		req: Request,
		enrollment: string,
		work: (tx: Transaction, cards: Card[], path: c.Pathway) => Promise<T>,
	) {
		return this.auth.storage.db.transaction(async (tx) => {
			const user = await this.auth.sessions.current(req, tx);
			const scopes = user.grants
				.filter((g) => g.role === "learner")
				.map((g) => g.scope);
			if (!scopes.length) throw new ForbiddenException();
			if (
				!(
					await tx.query(
						"select 1 from enrollments where id=$1 and user_id=$2 for update",
						[enrollment, user.id],
					)
				).rowCount
			)
				throw new NotFoundException();
			const path = await this.learning.path(
				tx,
				{ id: user.id, scopes },
				enrollment,
			);
			const {
				rows: [manifest],
			} = await tx.query("select body from content_manifests where id=$1", [
				path.version,
			]);
			const windows = await resolve(
				tx,
				path.scope,
				path.version,
				manifest.body,
				enrollment,
				true,
			);
			const { rows } = await tx.query(
				`select a.id,a.revision,a.body from assessment_versions a where a.scope_id=$1 and a.version_id=$2 and published`,
				[path.scope, path.version],
			);
			const { rows: attempts } = await tx.query(
				`select x.id,x.assessment_id,x.sequence,x.submitted_at,x.deadline,p.feedback,25.0*p.quarters/p.possible as score from assessment_attempts x left join lateral(select * from assessment_results where attempt_id=x.id order by revision desc limit 1)p on true where x.enrollment_id=$1 order by x.sequence`,
				[enrollment],
			);
			const cards = windows.flatMap((w) => {
				const row = rows.find((r) => r.id === w.id);
				if (!row || w.status === "draft") return [];
				const {
					questions,
					rubric: _,
					randomize: __,
					...b
				} = c.assessmentBody.parse(row.body);
				const status =
					w.status === "open" &&
					b.lesson &&
					!path.lessons.some((l) => l.id === b.lesson && !l.locked)
						? "locked"
						: w.status;
				const visible = b.visibility === "on-review" || w.status === "closed";
				return [
					{
						...b,
						id: w.id,
						revision: row.revision,
						opens: w.opens,
						due: w.due,
						closes: w.closes,
						attempts: w.attempts,
						status,
						count: questions.length,
						manual: questions.some((q) => !c.objective(q)),
						history: attempts
							.filter((a) => a.assessment_id === w.id)
							.map((a) => ({
								id: a.id,
								number: a.sequence,
								submitted: a.submitted_at?.toISOString() ?? null,
								deadline: a.deadline.toISOString(),
								score: visible && a.score !== null ? Number(a.score) : null,
								feedback: visible ? a.feedback : null,
							})),
					},
				];
			});
			return work(tx, c.testList.parse(cards), path);
		});
	}
	listTests(req: Request, id: string) {
		return this.run(req, id, async (_tx, cards) => cards);
	}
	async session(tx: Transaction, id: string, card: Card) {
		const {
			rows: [x],
		} = await tx.query(
			`select x.*,a.body,clock_timestamp() as clock from assessment_attempts x join assessment_versions a on a.id=x.assessment_id where x.id=$1`,
			[id],
		);
		const questions = c.assessmentBody.parse(x.body).questions;
		return c.testSession.parse({
			id,
			revision: x.revision,
			deadline: new Date(
				Math.min(x.deadline.valueOf(), Date.parse(card.closes)),
			).toISOString(),
			now: x.clock.toISOString(),
			submitted: x.submitted_at?.toISOString() ?? null,
			answers: x.submitted_at ? {} : x.answers,
			disclosure: x.disclosure,
			questions: x.submitted_at
				? []
				: x.question_order.map((key: string) =>
						questions.find((q) => q.id === key),
					),
		});
	}
	startTest(req: Request, id: string, d: ReturnType<typeof c.startTest.parse>) {
		return this.run(req, d.enrollment, async (tx, cards) => {
			const card = cards.find((c) => c.id === id);
			if (card?.status !== "open") throw new ActivityClosed();
			const {
				rows: [prior],
			} = await tx.query(
				`select id,deadline>clock_timestamp() as valid,submitted_at from assessment_attempts where enrollment_id=$1 and assessment_id=$2 and (request_id=$3 or (submitted_at is null and deadline>clock_timestamp())) order by (request_id=$3) desc limit 1`,
				[d.enrollment, id, d.request],
			);
			if (prior) {
				if (!prior.valid && !prior.submitted_at) throw new ActivityClosed();
				return this.session(tx, prior.id, card);
			}
			if (card.history.length >= card.attempts) throw new ConflictException();
			const {
				rows: [a],
			} = await tx.query("select body from assessment_versions where id=$1", [
				id,
			]);
			const b = c.assessmentBody.parse(a.body);
			const order = b.questions.map((q) => q.id);
			if (b.randomize)
				for (let i = order.length - 1; i > 0; i--) {
					const j = randomInt(i + 1);
					[order[i], order[j]] = [order[j], order[i]];
				}
			const {
				rows: [x],
			} = await tx.query(
				`insert into assessment_attempts(enrollment_id,assessment_id,request_id,sequence,question_order,deadline) select $1,$2,$3,$4,$5,least($6::timestamptz,clock_timestamp()+make_interval(mins=>$7)) where clock_timestamp()<$6 returning id`,
				[
					d.enrollment,
					id,
					d.request,
					card.history.length + 1,
					JSON.stringify(order),
					card.closes,
					b.minutes,
				],
			);
			if (!x) throw new ActivityClosed();
			return this.session(tx, x.id, card);
		});
	}
	saveAnswers(req: Request, id: string, d: Write) {
		return this.write(req, id, d, false);
	}
	submitTest(req: Request, id: string, d: Write) {
		return this.write(req, id, d, true);
	}
	write(req: Request, id: string, d: Write, submit: boolean) {
		return this.run(req, d.enrollment, async (tx, cards) => {
			const card = cards.find((c) => c.history.some((h) => h.id === id));
			if (!card) throw new NotFoundException();
			const current = await this.session(tx, id, card);
			if (submit && current.submitted) return current;
			if (current.submitted || current.revision !== d.revision)
				throw new ConflictException();
			if (card.status !== "open") throw new ActivityClosed();
			if (
				Object.keys(d.answers).some(
					(key) => !current.questions.some((q) => q.id === key),
				)
			)
				throw new UnprocessableEntityException();
			let earned = null;
			if (submit) {
				if (
					!d.disclosure ||
					current.questions.some((q) => !validAnswer(q, d.answers[q.id] ?? ""))
				)
					throw new UnprocessableEntityException();
				const {
					rows: [k],
				} = await tx.query(
					"select answers from assessment_keys where assessment_id=$1",
					[card.id],
				);
				earned = score(
					current.questions,
					d.answers,
					c.itemKeys.parse(k.answers),
				);
			}
			const saved = await tx.query(
				`update assessment_attempts set answers=$2,disclosure=$3,revision=revision+1,earned=$4,submitted_at=case when $5 then clock_timestamp() end where id=$1 and clock_timestamp()<$6::timestamptz and submitted_at is null`,
				[id, d.answers, d.disclosure, earned, submit, current.deadline],
			);
			if (!saved.rowCount) throw new ActivityClosed();
			if (submit)
				await tx.query(
					`insert into check_progress(check_id,enrollment_id,state) select id,$2,'submitted' from lesson_checks where assessment_version=$1 on conflict(check_id,enrollment_id) do nothing`,
					[card.id, d.enrollment],
				);
			return this.session(tx, id, card);
		});
	}
}
