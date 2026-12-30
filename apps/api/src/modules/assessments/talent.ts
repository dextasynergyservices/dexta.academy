import * as c from "@dexta/pkg-contracts";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import { record } from "../../database.js";
import { reportUsers, requireFeature } from "../../local-operations.js";
import { requestId } from "../../operation.js";
import { latestDecision, Outcomes } from "./outcomes.js";

import { captureTimeline } from "./talent-timeline.js";

const assignedCases =
	() => `from talent_cases t join graduation_decisions d on d.id=t.decision_id join enrollments e on e.id=d.enrollment_id join "user" u on u.id=e.user_id
 where t.reviewer=$1 and t.scope_id=any($2::uuid[]) and e.user_id<>$1 and ${reportUsers()} and e.state in ('active','completed') and not exists(select 1 from graduation_decisions n where n.enrollment_id=e.id and n.revision>d.revision)`;
const reviewers = () =>
	`select u.id,u.name,g.scope_id from role_grants g join "user" u on u.id=g.user_id join profiles p on p.user_id=u.id join access_scopes a on a.id=g.scope_id where g.role='talent' and g.revoked_at is null and g.suspended_at is null and a.active and p.disabled_at is null and ${reportUsers()}`;
@Injectable()
export class Talent {
	constructor(@Inject(Outcomes) private readonly outcomes: Outcomes) {}
	options(req: Request, id: string, after?: string, size = 100) {
		requireFeature("TALENT");
		return this.outcomes.run(req, id, async (tx, s) => {
			if (!s.lead) throw new ForbiddenException();
			const decision = (await tx.query(latestDecision, [id])).rows[0];
			if (!decision) return [];
			return c.talentOptions.parse(
				(
					await tx.query(
						`select distinct id,name,exists(select 1 from talent_cases tc where tc.decision_id=$2 and tc.reviewer=r.id) assigned from (${reviewers()}) r where id<>$1 and not exists(select 1 from enrollments e where e.id=$3 and e.user_id=r.id) and ($4::uuid is null or r.id>$4) order by id limit $5`,
						[s.actor, decision.id, id, after ?? null, size],
					)
				).rows,
			);
		});
	}
	assign(
		req: Request,
		id: string,
		d: ReturnType<typeof c.assignCandidate.parse>,
	) {
		requireFeature("TALENT");
		return this.outcomes.run(req, id, async (tx, s) => {
			if (!s.lead || s.actor === d.reviewer) throw new ForbiddenException();
			if ((await tx.query(latestDecision, [id])).rows[0]?.id !== d.decision)
				throw new ConflictException();
			const result = await tx.query(
				`insert into talent_cases(decision_id,scope_id,reviewer) select $1,r.scope_id,r.id from (${reviewers()}) r where r.id=$2 and not exists(select 1 from enrollments where id=$3 and user_id=r.id) order by r.scope_id limit 1 on conflict do nothing returning id,scope_id`,
				[d.decision, d.reviewer, id],
			);
			if (!result.rowCount) throw new ConflictException();
			const captured = await tx.query(captureTimeline, [result.rows[0].id]);
			if (!captured.rowCount) throw new ConflictException();
			await record(
				tx,
				s.actor,
				result.rows[0].scope_id,
				requestId(req),
				"talent.assign",
				result.rows[0].id,
				"Assign approved academic packet",
				{ verifiedEntries: captured.rows[0].total },
			);
			return { id: result.rows[0].id };
		});
	}
	timeline(req: Request, id: string) {
		requireFeature("TALENT");
		const auth = this.outcomes.profiles.auth;
		return auth.storage.db.transaction(async (tx) => {
			const actor = await auth.sessions.current(req, tx);
			const scopes = actor.grants
				.filter((g) => g.role === "talent")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || !scopes.length)
				throw new ForbiddenException();
			const {
				rows: [row],
			} = await tx.query(
				`select p.entries,p.prior_revision,p.created_at from (select t.id ${assignedCases()} and t.id=$3) visible left join talent_timelines p on p.case_id=visible.id`,
				[actor.id, scopes, id],
			);
			if (!row) throw new NotFoundException();
			return c.competencyTimeline.parse({
				entries: row.entries ?? [],
				priorRevision: row.prior_revision ?? 0,
				capturedAt: row.created_at?.toISOString() ?? null,
			});
		});
	}
	compare(
		req: Request,
		{ left, right }: ReturnType<typeof c.compareCases.parse>,
	) {
		requireFeature("TALENT");
		const auth = this.outcomes.profiles.auth;
		return auth.storage.db.transaction(async (tx) => {
			const actor = await auth.sessions.current(req, tx);
			const scopes = actor.grants
				.filter((g) => g.role === "talent")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || !scopes.length)
				throw new ForbiddenException();
			const { rows } = await tx.query(
				`select t.id,d.snapshot,e.user_id ${assignedCases()} and t.id=any($3::uuid[]) order by array_position($3::uuid[],t.id)`,
				[actor.id, scopes, [left, right]],
			);
			if (rows.length !== 2 || rows[0].user_id === rows[1].user_id)
				throw new NotFoundException();
			return c.releasedPair.parse(
				rows.map(({ id, snapshot: p }) => ({
					id,
					name: p.name,
					track: p.title,
					overall: p.grade.overall,
					projects: p.projects,
					defence: p.capstone.defence,
					skills: p.skills,
				})),
			);
		});
	}
	pool(
		req: Request,
		change?: { id: string; body: ReturnType<typeof c.panelDecision.parse> },
		query?: ReturnType<typeof c.candidateQuery.parse>,
	) {
		requireFeature("TALENT");
		const auth = this.outcomes.profiles.auth;
		return auth.storage.db.transaction(async (tx) => {
			const actor = await auth.sessions.current(req, tx);
			const scopes = actor.grants
				.filter((g) => g.role === "talent")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || !scopes.length)
				throw new ForbiddenException();
			const size = Number(query?.size ?? (query ? 20 : 100));
			const source = `from (select t.id,d.snapshot,coalesce((select review->>'decision' from talent_reviews r where r.case_id=t.id and r.actor=$1 order by revision desc limit 1),'pendingResult') as status ${assignedCases()}) cases
where ($3::uuid is null or id=$3) and ($4::text is null or status=$4) and strpos(lower((snapshot->>'name')||' '||(snapshot->>'title')),lower($5))>0 and ($6::text is null or snapshot->>'title'=$6)`;
			const args = [
				actor.id,
				scopes,
				change?.id ?? query?.selected ?? null,
				query?.status ?? null,
				query?.q ?? "",
				query?.track ?? null,
			];
			const rows = change
				? (
						await tx.query(
							`select t.id,t.scope_id,d.snapshot ${assignedCases()} and t.id=$3 for update of t`,
							args.slice(0, 3),
						)
					).rows
				: (
						await tx.query(
							`select id,snapshot ${source} and ($7::uuid is null or id>$7) order by id limit $8`,
							[...args, query?.after ?? null, size + 1],
						)
					).rows;
			const next = rows.length > size ? rows[size - 1].id : null;
			if (next) rows.pop();
			if (change) {
				if (!rows.length) throw new NotFoundException();
				const { review, revision } = change.body;
				const inserted = await tx.query(
					"insert into talent_reviews(case_id,actor,revision,review) select $1,$2,$3::int+1,$4 where $3=(select count(*) from talent_reviews where case_id=$1) on conflict do nothing returning id",
					[change.id, actor.id, revision, review],
				);
				if (!inserted.rowCount) throw new ConflictException();
				await record(
					tx,
					actor.id,
					rows[0].scope_id,
					requestId(req),
					"talent.review",
					change.id,
					"Confirmed private recommendation",
					{ revision: revision + 1 },
				);
			}
			const history = (
				await tx.query(
					"select case_id,revision,review,created_at from talent_reviews where case_id=any($1::uuid[]) and actor=$2 order by revision desc",
					[rows.map((x) => x.id), actor.id],
				)
			).rows;
			const items = c.candidateList.parse(
				rows.map(({ id, snapshot: p }) => ({
					id,
					name: p.name,
					track: p.title,
					overall: p.grade.overall,
					projects: p.projects,
					defence: p.capstone.defence,
					skills: p.skills,
					history: history
						.filter((h) => h.case_id === id)
						.map((h) => ({
							revision: h.revision,
							review: h.review,
							date: h.created_at.toISOString(),
						})),
				})),
			);
			const counts = query
				? (
						await tx.query(
							`select array(select distinct d.snapshot->>'title' ${assignedCases()} order by 1) tracks,count(*)::int total,count(*) filter(where status='pendingResult')::int pending,count(*) filter(where status='shortlist')::int shortlist ${source}`,
							args,
						)
					).rows[0]
				: { total: items.length, pending: 0, shortlist: 0 };
			return c.candidatePage.parse({ items, next, ...counts });
		});
	}
}
