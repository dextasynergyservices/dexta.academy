import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	UnprocessableEntityException,
} from "@nestjs/common";
import type { Request } from "express";
import { record } from "../../database.js";
import { requestId } from "../../operation.js";
import { Attempts } from "./Attempts.js";
import { Authoring } from "./Authoring.js";
import { latestResults } from "./Profiles.js";

type Candidate = {
	id: string;
	alias: string;
	earned: number;
	possible: number;
	hidden: boolean;
};
export function ranks(entries: Candidate[]) {
	const ordered = entries
		.slice()
		.sort((a, b) => b.earned - a.earned || a.id.localeCompare(b.id));
	let rank = 0;
	return ordered.map((x, i) => {
		if (!i || ordered[i - 1].earned !== x.earned) rank = i + 1;
		return {
			rank,
			id: x.id,
			hidden: x.hidden,
			alias: x.alias,
			score: Math.round((x.earned * 2500) / x.possible) / 100,
		};
	});
}
@Injectable()
export class Boards {
	constructor(
		@Inject(Authoring) readonly auth: Authoring,
		@Inject(Attempts) readonly learner: Attempts,
	) {}
	async settings(tx: Transaction, scope: string, version: string) {
		const args = [scope, version];
		const {
			rows: [p],
		} = await tx.query(
			"select revision,enabled,included from ranking_policies where scope_id=$1 and version_id=$2 order by revision desc limit 1",
			args,
		);
		const { rows: choices } = await tx.query(
			`select a.id,a.body->>'title' as title,1+greatest(0,((r.opens_at at time zone 'Africa/Lagos')::date-h.start_date)/7) as week from assessment_versions a join activity_releases r on r.id=a.id join cohort_tracks o on o.id=a.scope_id join cohorts h on h.id=o.cohort_id where a.scope_id=$1 and a.version_id=$2 and a.published and a.body->>'kind'='knowledge' order by r.opens_at,a.id`,
			args,
		);
		return c.boardSettings.parse({
			scope,
			choices,
			...(p ?? { revision: 0, enabled: false, included: [] }),
		});
	}
	private manage<T>(
		req: Request,
		id: string,
		work: (
			tx: Transaction,
			p: { scope: string; version: string },
			actor: string,
		) => Promise<T>,
	) {
		return this.auth.storage.db.transaction(async (tx) => {
			const user = await this.auth.sessions.current(req, tx);
			const leads = user.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			const admin = user.grants.some((g) => g.role === "admin");
			if (!user.staffAuthorized || (!admin && !leads.length))
				throw new ForbiddenException();
			const {
				rows: [p],
			} = await tx.query(
				`select o.id as scope,o.curriculum_id as version from cohort_tracks o join cohorts h on h.id=o.cohort_id where o.id=$1 and h.state='active' and o.curriculum_id is not null and ($2 or h.program_id=any($3::uuid[]) or o.id=any($3::uuid[])) for share of h,o`,
				[id, admin, leads],
			);
			if (!p) throw new ForbiddenException();
			return work(tx, p, user.id);
		});
	}
	boardSettings(req: Request, id: string) {
		return this.manage(req, id, (tx, s) => {
			return this.settings(tx, id, s.version);
		});
	}
	updateBoard(req: Request, d: ReturnType<typeof c.boardPolicy.parse>) {
		return this.manage(req, d.scope, async (tx, s, actor) => {
			const p = await this.settings(tx, d.scope, s.version);
			if (p.revision !== d.revision) throw new ConflictException();
			if (
				(d.enabled && !d.included.length) ||
				new Set(d.included).size !== d.included.length ||
				d.included.some((id) => !p.choices.some((x) => x.id === id))
			)
				throw new UnprocessableEntityException();
			const r = await tx.query(
				"insert into ranking_policies(scope_id,version_id,revision,included,enabled,reason,actor) values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing",
				[
					s.scope,
					s.version,
					d.revision + 1,
					JSON.stringify(d.included),
					d.enabled,
					d.reason,
					actor,
				],
			);
			if (!r.rowCount) throw new ConflictException();
			await record(
				tx,
				actor,
				s.scope,
				requestId(req),
				"ranking.policy",
				s.scope,
				d.reason,
				{ revision: d.revision + 1 },
			);
			return { id: d.scope };
		});
	}
	privacy(req: Request, d: ReturnType<typeof c.privacyChoice.parse>) {
		return this.learner.run(req, d.id, async (tx, _cards, p) => {
			await tx.query(
				"insert into ranking_privacy(enrollment_id,hidden) values($1,$2) on conflict(enrollment_id) do update set hidden=excluded.hidden",
				[d.id, d.hidden],
			);
			const {
				rows: [e],
			} = await tx.query("select user_id from enrollments where id=$1", [d.id]);
			await record(
				tx,
				e.user_id,
				p.scope,
				requestId(req),
				"ranking.privacy",
				d.id,
				"Peer visibility",
				{ hidden: d.hidden },
			);
			return { id: d.id };
		});
	}
	rankings(req: Request, d: ReturnType<typeof c.rankFilter.parse>) {
		return this.learner.run(req, d.id, (tx, _cards, p) =>
			this.project(tx, p, d, d.id),
		);
	}
	staffRankings(req: Request, d: ReturnType<typeof c.rankFilter.parse>) {
		return this.manage(req, d.id, (tx, p) => this.project(tx, p, d, null));
	}
	private async project(
		tx: Transaction,
		p: { scope: string; version: string },
		d: ReturnType<typeof c.rankFilter.parse>,
		owner: string | null,
	) {
		await tx.query("select pg_advisory_xact_lock(hashtextextended($1,4))", [
			p.scope,
		]);
		const policy = await this.settings(tx, p.scope, p.version);
		const choices = policy.choices.filter(
			(x) => policy.enabled && policy.included.includes(x.id),
		);
		const ids = choices
			.filter(
				(x) =>
					d.window === "all" ||
					x.id === d.window ||
					`week-${x.week}` === d.window,
			)
			.map((x) => x.id);
		const hidden =
			(
				await tx.query(
					"select hidden from ranking_privacy where enrollment_id=$1",
					[owner],
				)
			).rows[0]?.hidden ?? false;
		const base = { enabled: policy.enabled, choices, hidden };
		if (!ids.length)
			return c.ranking.parse({
				...base,
				own: null,
				rows: [],
				count: 0,
				asOf: new Date().toISOString(),
			});
		const key = [p.scope, p.version, d.window];
		const {
			rows: [cache],
		} = await tx.query(
			'select entries,updated_at from ranking_projection where scope_id=$1 and version_id=$2 and "window"=$3 and (expires_at is null or expires_at>clock_timestamp())',
			key,
		);
		let entries: ReturnType<typeof ranks>;
		if (cache) entries = cache.entries;
		else {
			// Every included edition has one fixed denominator. Compare integer earned units, never displayed percentages.
			const { rows } = await tx.query(
				`select e.id,coalesce(v.hidden,false) hidden,upper(left(coalesce(v.alias::text,md5(e.id::text||e.scope_id::text)),10)) as alias,sum(r.quarters)::float8 as earned,sum(r.possible)::float8 as possible from (${latestResults}) r join enrollments e on e.id=r.enrollment_id and e.scope_id=$1 join profiles f on f.user_id=e.user_id left join ranking_privacy v on v.enrollment_id=e.id where r.assessment_id=any($3::uuid[]) and e.state='active' and f.disabled_at is null and exists(select 1 from role_grants g where g.user_id=e.user_id and g.role='learner' and g.scope_id=e.scope_id and g.suspended_at is null and g.revoked_at is null) group by e.id,v.alias,v.hidden having count(*)=cardinality($3::uuid[])`,
				[p.scope, p.version, ids],
			);
			entries = ranks(rows);
			await tx.query(
				`insert into ranking_projection(scope_id,version_id,"window",entries,expires_at) values($1,$2,$3,$4,(select min(closes_at) from (select closes_at from activity_releases where id=any($5::uuid[]) union all select closes_at from activity_overrides where release_id=any($5::uuid[])) z where closes_at>now())) on conflict(scope_id,version_id,"window") do update set entries=excluded.entries,updated_at=now(),expires_at=excluded.expires_at`,
				[...key, JSON.stringify(entries), ids],
			);
		}
		return c.ranking.parse({
			...base,
			...visibleRanks(entries, owner, d.page, Number(d.size ?? 20)),
			asOf: (cache?.updated_at ?? new Date()).toISOString(),
		});
	}
}
export function visibleRanks(
	entries: ReturnType<typeof ranks>,
	owner: string | null,
	page: number,
	size = 20,
) {
	const safe = ({ rank, score, alias }: (typeof entries)[number]) => ({
		rank,
		score,
		alias,
	});
	const own = entries.find((x) => x.id === owner);
	const peers = entries.filter((x) => !x.hidden);
	const show = peers.length >= 5;
	return {
		own: own ? safe(own) : null,
		rows: show ? peers.slice(page * size, (page + 1) * size).map(safe) : [],
		count: show ? peers.length : 0,
	};
}
