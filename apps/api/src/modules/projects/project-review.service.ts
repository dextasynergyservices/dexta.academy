import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import { DatabaseService, record } from "../../database.js";
import { requireGrading } from "../../grading-access.js";
import type { ListWindow } from "../../list-window.js";
import { hosted, reportUsers, requireFeature } from "../../local-operations.js";
import { requestId } from "../../operation.js";
import { score } from "../../rubric-score.js";
import { FilesService } from "../files/files.module.js";
import { SessionService } from "../identity/identity.module.js";
import { projectFeedback } from "../notifications/index.js";
import { githubRepository } from "./github.js";

const source = (
	lead = false,
) => `from project_submissions s join project_assignments a on a.id=s.assignment_id join project_versions v on v.id=a.version_id join rubric_versions r on r.id=v.rubric_id
join activity_releases w on w.id=a.id join enrollments e on e.id=a.enrollment_id join "user" u on u.id=e.user_id join cohort_tracks o on e.scope_id=o.id join cohorts h on h.id=o.cohort_id
join staff_assignments m on m.user_id=a.mentor_id and m.scope_id=o.id and m.role='mentor'
left join project_recommendations pr on pr.submission_id=s.id
where ${lead ? "h.program_id=any($2::uuid[]) and a.mentor_id<>$1" : "a.mentor_id=$1 and (o.id=any($2::uuid[]) or h.program_id=any($2::uuid[]))"} and e.user_id<>$1 and s.submitted_at is not null and e.state='active' and h.state='active'`;
@Injectable()
export class ProjectReviewService {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
		@Inject(FilesService) private readonly files: FilesService,
	) {}
	private run<T>(
		req: Request,
		fn: (tx: Transaction, actor: string, grants: string[]) => Promise<T>,
		lead = false,
	) {
		return this.db.db.transaction(async (tx) => {
			const user = await this.sessions.current(req, tx);
			const scopes = user.grants
				.filter((g) => g.role === (lead ? "lead" : "mentor"))
				.map((g) => g.scope);
			if (!user.staffAuthorized || !scopes.length)
				throw new ForbiddenException();
			return fn(tx, user.id, scopes);
		});
	}
	async bind(
		req: Request,
		id: string,
		data: ReturnType<typeof c.repositoryBinding.parse>,
	) {
		if (!hosted("GITHUB")) throw new ForbiddenException();
		const check = async (tx: Transaction) => {
			const actor = await this.sessions.current(req, tx);
			if (
				!actor.staffAuthorized ||
				!actor.grants.some((g) => g.role === "admin")
			)
				throw new ForbiddenException();
			const row = (
				await tx.query(
					"select e.scope_id from project_assignments a join enrollments e on e.id=a.enrollment_id join cohorts h on h.id=e.cohort_id where a.id=$1 and e.state='active' and h.state='active' for share of a,e,h",
					[id],
				)
			).rows[0];
			if (!row) throw new NotFoundException();
			return { actor: actor.id, scope: row.scope_id };
		};
		await this.db.db.transaction(check);
		await githubRepository(data, []);
		return this.db.db.transaction(async (tx) => {
			const { actor, scope } = await check(tx);
			const inserted = await tx.query(
				"insert into repository_bindings(assignment_id,installation,repository,full_name) values($1,$2,$3,$4) on conflict do nothing",
				[id, data.installation, data.repository, data.fullName],
			);
			if (!inserted.rowCount) throw new ConflictException();
			await record(
				tx,
				actor,
				scope,
				requestId(req),
				"repository.bind",
				id,
				data.reason,
				{ repository: data.repository, installation: data.installation },
			);
			return { id };
		});
	}
	async metadata(req: Request, id: string, lead: boolean) {
		requireFeature("GITHUB");
		const read = () =>
			this.run(
				req,
				async (tx, actor, grants) => {
					const {
						rows: [item],
					} = await tx.query(
						`select s.evidence,a.id ${source(lead)} and s.id=$3 and ${reportUsers()}`,
						[actor, grants, id],
					);
					if (!item) throw new NotFoundException();
					const items = c.projectEvidence.parse(item.evidence).items;
					const deliveries = await tx.query(
						`select distinct b.full_name,d.sha from repository_bindings b join webhook_deliveries d using(installation,repository,full_name) where b.assignment_id=$1 and d.sha=any($2::text[])`,
						[item.id, items.map((x) => x.sha.toLowerCase())],
					);
					const binding = (
						await tx.query(
							'select installation,repository,full_name as "fullName" from repository_bindings where assignment_id=$1',
							[item.id],
						)
					).rows[0];
					return {
						binding,
						items: items
							.filter((x) => x.sha)
							.map((x) => ({
								position: x.position,
								repo: x.value.toLowerCase().replace(/\/$/, ""),
								sha: x.sha.toLowerCase(),
							})),
						observed: new Set<string>(deliveries.rows.map((d) => d.sha)),
					};
				},
				lead,
			);
		const sourceData = await read();
		const { binding, items } = sourceData;
		const matches = items.filter(
			(x) => binding && x.repo === `https://github.com/${binding.fullName}`,
		);
		if (hosted("GITHUB") && matches.length) {
			const verified = await githubRepository(
				c.repositoryBinding.parse({ ...binding, reason: "Check commit" }),
				matches.map((x) => x.sha),
			);
			const latest = await read();
			if (
				JSON.stringify(latest.binding) !== JSON.stringify(binding) ||
				JSON.stringify(latest.items) !== JSON.stringify(items)
			)
				throw new ConflictException();
			sourceData.observed = verified;
		}
		return c.repositoryStatus.parse(
			items.map((x) => ({
				position: x.position,
				observed: matches.includes(x) && sourceData.observed.has(x.sha),
			})),
		);
	}
	list(req: Request, scope: string, lead = false, page: ListWindow = {}) {
		return this.run(
			req,
			async (tx, actor, grants) => {
				const { rows } = await tx.query(
					`select s.id,u.name as learner,v.body->>'title' as title,w.due_at,s.evidence,s.attempt,s.revision,s.submitted_at,r.body as rubric,v.body,o.track_id,pr.review,pr.revision as review_revision,
(select jsonb_agg(jsonb_build_object('id',old.id,'attempt',old.attempt,'revision',old.revision,'submitted',old.submitted_at,'feedback',changes.feedback)||old.evidence order by old.attempt) from project_submissions old left join project_revision_requests changes on changes.submission_id=old.id where old.assignment_id=a.id and old.attempt<s.attempt and old.submitted_at is not null) previous
${source(lead)} and o.id=$3 and pr.published_at is null ${lead ? "and pr.submission_id is not null" : ""} and not exists(select 1 from project_revision_requests x where x.submission_id=s.id) and ($4::uuid is null or (s.submitted_at,s.id)>(select submitted_at,id from project_submissions where id=$4)) order by s.submitted_at,s.id limit $5`,
					[actor, grants, scope, page.after ?? null, page.take ?? 20],
				);
				return c.reviewWork.parse(
					rows.map((x) => ({
						id: x.id,
						title: x.title,
						previous: (x.previous ?? []).map((p: { submitted: string }) => ({
							...p,
							submitted: new Date(p.submitted).toISOString(),
						})),
						recommendation: x.review
							? { ...x.review, revision: x.review_revision }
							: undefined,
						learner: x.learner,
						due: x.due_at.toISOString(),
						rubric: x.rubric,
						specs: c.scopedSpecs(c.projectBrief.parse(x.body), x.track_id),
						evidence: {
							...x.evidence,
							id: x.id,
							revision: x.revision,
							attempt: x.attempt,
							submitted: x.submitted_at.toISOString(),
							feedback: null,
						},
					})),
				);
			},
			lead,
		);
	}
	evaluate(
		req: Request,
		id: string,
		d:
			| ReturnType<typeof c.recommendation.parse>
			| ReturnType<typeof c.publishVerdict.parse>,
	) {
		const lead = "reason" in d;
		return this.run(
			req,
			async (tx, actor, grants) => {
				const row = (
					await tx.query(
						`select o.track_id,o.id as scope,r.body as rubric ${source(lead)} and s.id=$3 for update of s`,
						[actor, grants, id],
					)
				).rows[0];
				if (!row) throw new NotFoundException();
				if (lead) await requireGrading(tx, actor, row.track_id);
				if (
					(
						await tx.query(
							"select 1 from project_revision_requests where submission_id=$1",
							[id],
						)
					).rowCount
				)
					throw new ConflictException();
				if ("reason" in d) {
					const result = await tx.query(
						"update project_recommendations set publisher=$2,reason=$3,published_at=clock_timestamp(),revision=revision+1 where submission_id=$1 and reviewer<>$2 and revision=$4 and published_at is null",
						[id, actor, d.reason, d.revision],
					);
					if (!result.rowCount) throw new ConflictException();
					await projectFeedback(tx, id, true);
				} else {
					const rubric = c.rubricVersion.shape.body.parse(row.rubric);
					const { revision, ...input } = d;
					const review = c.projectResult.parse({
						...input,
						score: score(rubric.criteria, d.levels),
					});
					const result =
						revision === 0
							? await tx.query(
									"insert into project_recommendations(submission_id,reviewer,review) values($1,$2,$3) on conflict do nothing",
									[id, actor, review],
								)
							: await tx.query(
									"update project_recommendations set review=$3,revision=revision+1,reviewed_at=clock_timestamp() where submission_id=$1 and reviewer=$2 and revision=$4 and published_at is null",
									[id, actor, review, revision],
								);
					if (!result.rowCount) throw new ConflictException();
				}
				await record(
					tx,
					actor,
					row.scope,
					requestId(req),
					lead ? "project.publish" : "project.recommend",
					id,
					"reason" in d ? d.reason : "Private rubric review",
					{ revision: d.revision },
				);
				return { id };
			},
			lead,
		);
	}
	request(req: Request, id: string, feedback: string) {
		return this.run(req, async (tx, actor, grants) => {
			const [row] = (
				await tx.query(
					`select o.id as scope ${source()} and s.id=$3 for update of s`,
					[actor, grants, id],
				)
			).rows;
			if (!row) throw new NotFoundException();
			if (
				!(
					await tx.query(
						"insert into project_revision_requests(submission_id,actor,feedback) select $1,$2,$3 where not exists(select 1 from project_recommendations where submission_id=$1) on conflict do nothing",
						[id, actor, feedback],
					)
				).rowCount
			)
				throw new ConflictException();
			await projectFeedback(tx, id);
			await record(
				tx,
				actor,
				row.scope,
				requestId(req),
				"project.revision",
				id,
				"Request changes to submitted work",
				{ state: "changes_requested" },
			);
			return { id };
		});
	}
	async download(req: Request, id: string, file: string, lead = false) {
		const key = await this.run(
			req,
			async (tx, actor, grants) => {
				const [row] = (
					await tx.query(
						`select o.id as scope,e.user_id,s.evidence,v.body,o.track_id ${source(lead)} and s.id=$3 ${lead ? "and exists(select 1 from project_submissions latest join project_recommendations rec on rec.submission_id=latest.id where latest.assignment_id=a.id and rec.published_at is null)" : ""}`,
						[actor, grants, id],
					)
				).rows;
				if (!row) throw new NotFoundException();
				const items = c.projectEvidence.parse(row.evidence).items;
				if (
					!c
						.scopedSpecs(c.projectBrief.parse(row.body), row.track_id)
						.some(
							(spec) =>
								["pdf", "image"].includes(spec.type) &&
								items.some(
									(i) => i.position === spec.position && i.value === file,
								),
						)
				)
					throw new NotFoundException();
				return this.files.evidenceKey(tx, row.user_id, row.scope, file);
			},
			lead,
		);
		return this.files.signEvidence(file, key);
	}
}
