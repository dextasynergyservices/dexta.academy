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
import type { z } from "zod";
import { DatabaseService, record } from "../../database.js";
import { ActivityClosed } from "../../errors.js";
import { requestId } from "../../operation.js";
import { FilesService } from "../files/files.module.js";
import { SessionService } from "../identity/identity.module.js";
import { resolve } from "../releases/index.js";

@Injectable()
export class WorkService {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
		@Inject(FilesService) private readonly files: FilesService,
	) {}
	private async run<T>(
		req: Request,
		selector:
			| { enrollment: string }
			| { assignment: string }
			| { submission: string },
		work: (
			tx: Transaction,
			items: c.ProjectWork[],
			actor: string,
			scope: string,
		) => Promise<T>,
	) {
		return this.db.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			const scopes = actor.grants
				.filter((g) => g.role === "learner")
				.map((g) => g.scope);
			if (!scopes.length) throw new ForbiddenException();
			const key =
				"enrollment" in selector
					? "$3"
					: "assignment" in selector
						? "(select enrollment_id from project_assignments where id=$3)"
						: "(select a.enrollment_id from project_assignments a join project_submissions s on a.id=s.assignment_id where s.id=$3)";
			const [path] = (
				await tx.query(
					`select e.id,e.scope_id,o.curriculum_id,o.track_id,m.body from enrollments e join cohort_tracks o on o.id=e.scope_id join cohorts h on h.id=e.cohort_id and h.id=o.cohort_id join content_manifests m on m.id=o.curriculum_id where e.user_id=$1 and e.scope_id=any($2::uuid[]) and e.id=${key} and e.state='active' and h.state='active' for update of e for share of h,o`,
					[actor.id, scopes, Object.values(selector)[0]],
				)
			).rows;
			if (!path) throw new NotFoundException();
			const windows = await resolve(
				tx,
				path.scope_id,
				path.curriculum_id,
				path.body,
				path.id,
				"projects",
			);
			const rows = (
				await tx.query(
					`select a.id,v.body,v.version,s.id as receipt,s.attempt,s.evidence,s.revision,s.submitted_at,r.feedback,pr.submission_id is not null as reviewing,case when pr.published_at is not null then pr.review end as result
from project_assignments a join project_versions v on v.id=a.version_id join release_plans p on p.id=a.id
left join project_submissions s on s.assignment_id=a.id left join project_revision_requests r on r.submission_id=s.id left join project_recommendations pr on pr.submission_id=s.id
where a.enrollment_id=$1 and p.version_id=$2 order by a.id,s.attempt`,
					[path.id, path.curriculum_id],
				)
			).rows;
			const items = new Map<string, c.ProjectWork>();
			const times = new Map(windows.map((w) => [w.id, w]));
			for (const row of rows) {
				const window = times.get(row.id);
				if (!window || window.status === "draft") continue;
				const { id, status, opens, due, closes, attempts } = window;
				const item =
					items.get(id) ??
					c.projectWork.parse({
						id,
						brief: row.body,
						version: row.version,
						track: path.track_id,
						status,
						opens,
						due,
						late: window.late,
						closes,
						attempts,
						history: [],
					});
				if (row.receipt)
					item.history.push(
						c.submission.parse({
							...row.evidence,
							id: row.receipt,
							revision: row.revision,
							attempt: row.attempt,
							submitted: row.submitted_at?.toISOString() ?? null,
							feedback: row.feedback,
							result: row.result ?? undefined,
							underReview: row.reviewing && !row.result,
						}),
					);
				items.set(id, item);
			}
			return work(tx, [...items.values()], actor.id, path.scope_id);
		});
	}
	list(req: Request, enrollment: string) {
		return this.run(req, { enrollment }, async (_, items) => items);
	}
	save(req: Request, assignment: string, d: z.infer<typeof c.draftEvidence>) {
		return this.run(req, { assignment }, async (tx, items) => {
			const item = items.find((x) => x.id === assignment);
			if (!item) throw new NotFoundException();
			if (item.status !== "open") throw new ActivityClosed();
			const last = item.history.at(-1);
			const body = c.projectEvidence.parse({
				items: d.items,
				reflection: d.reflection,
				disclosure: d.disclosure,
			});
			const specs = c.scopedSpecs(item.brief, item.track);
			if (
				new Set(body.items.map((i) => i.position)).size !== body.items.length ||
				body.items.some((i) => !specs.some((s) => s.position === i.position))
			)
				throw new UnprocessableEntityException();
			if (last && !last.submitted) {
				if (
					last.id !== d.id ||
					d.revision !== last.revision ||
					last.attempt > item.attempts
				)
					throw new ConflictException();
				await tx.query(
					"update project_submissions set evidence=$1,revision=revision+1 where id=$2",
					[body, d.id],
				);
			} else {
				if (
					d.revision ||
					item.history.length >= item.attempts ||
					(last && !last.feedback)
				)
					throw new ConflictException();
				const result = await tx.query(
					"insert into project_submissions(id,assignment_id,attempt,evidence) values($1,$2,$3,$4) on conflict do nothing",
					[d.id, assignment, item.history.length + 1, body],
				);
				if (!result.rowCount) throw new ConflictException();
			}
			return c.submission.parse({
				...d,
				revision: d.revision + 1,
				submitted: null,
				feedback: null,
				attempt:
					last && !last.submitted ? last.attempt : item.history.length + 1,
			});
		});
	}
	submit(req: Request, id: string, revision: number) {
		return this.run(
			req,
			{ submission: id },
			async (tx, items, actor, scope) => {
				const item = items.find((x) => x.history.some((s) => s.id === id));
				const draft = item?.history.find((s) => s.id === id);
				if (!item || !draft) throw new NotFoundException();
				if (draft.submitted) return draft;
				if (draft.revision !== revision || draft.attempt > item.attempts)
					throw new ConflictException();
				if (item.status !== "open") throw new ActivityClosed();
				if (!draft.disclosure || !draft.reflection)
					throw new UnprocessableEntityException();
				const files: { id: string; type: string }[] = [];
				for (const spec of c.scopedSpecs(item.brief, item.track)) {
					const field = draft.items.find((i) => i.position === spec.position);
					if (!spec.required && !field?.value && !field?.sha) continue;
					if (!field || !c.validEvidence(spec.type, field))
						throw new UnprocessableEntityException();
					if (spec.type === "image" || spec.type === "pdf")
						files.push({ id: field.value, type: spec.type });
				}
				await this.files.attachEvidence(tx, actor, scope, files);
				const [receipt] = (
					await tx.query(
						`update project_submissions set submitted_at=clock_timestamp(),revision=revision+1 where id=$1 and revision=$2 and submitted_at is null
and clock_timestamp()<$3::timestamptz and ($4='allow' or clock_timestamp()<=$5::timestamptz) returning submitted_at`,
						[id, revision, item.closes, item.late, item.due],
					)
				).rows;
				if (!receipt) throw new ActivityClosed();
				await tx.query("insert into project_outbox(submission_id) values($1)", [
					id,
				]);
				await record(
					tx,
					actor,
					scope,
					requestId(req),
					"project.submit",
					id,
					"Confirm evidence submission",
					{ assignment: item.id, attempt: draft.attempt },
				);
				return {
					...draft,
					revision: revision + 1,
					submitted: receipt.submitted_at.toISOString(),
				};
			},
		);
	}
}
