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
import { requireGrading } from "../../grading-access.js";
import { requestId } from "../../operation.js";
import { sortedPage } from "../../sorted-page.js";
import { SessionService } from "../identity/identity.module.js";
import { transition, validPlan } from "./rules.js";

type Access = { actor: string; admin: boolean; programs: string[] };
const fields =
	'id,name,program_id as "programId",start_date::text as start,end_date::text as "end",capacity,state,timezone,revision';
@Injectable()
export class CohortsService {
	constructor(
		@Inject(DatabaseService) private readonly store: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	private run<T>(
		req: Request,
		work: (tx: Transaction, a: Access) => Promise<T>,
	) {
		return this.store.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			const admin = actor.grants.some((g) => g.role === "admin");
			const programs = actor.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || (!admin && !programs.length))
				throw new ForbiddenException();
			return work(tx, { actor: actor.id, admin, programs });
		});
	}
	list(
		req: Request,
		filter: z.infer<typeof c.cohortFilter>,
		workspace?: "admin" | "lead",
	) {
		return this.run(req, async (tx, a) => {
			if (
				(workspace === "admin" && !a.admin) ||
				(workspace === "lead" && !a.programs.length)
			)
				throw new ForbiddenException();
			const size = Number(filter.size ?? 20);
			const { rows } = await tx.query(
				sortedPage(
					`select ${fields} from cohorts where ($1 or program_id=any($2::uuid[])) and ($3::uuid is null or program_id=$3) and ($5::text is null or state=$5) and strpos(lower(name),lower($6))>0`,
					filter.sort,
					4,
					7,
				),
				[
					a.admin && workspace !== "lead",
					a.programs,
					filter.programId ?? null,
					filter.after ?? null,
					filter.state ?? null,
					filter.q ?? "",
					size + 1,
				],
			);
			return c.cohortPage.parse({
				items: rows.slice(0, size),
				next: rows.length > size ? rows[size - 1].id : null,
			});
		});
	}
	private async choices(tx: Transaction, a: Access, program: string) {
		if (!a.admin && !a.programs.includes(program))
			throw new NotFoundException();
		const result = await tx.query(
			"select id from programs where id=$1 and archived_at is null for share",
			[program],
		);
		if (!result.rowCount) throw new NotFoundException();
		const tracks = await tx.query(
			`select t.id,t.name,coalesce((select json_agg(json_build_object('id',v.id,'kind',v.kind,'version',v.version) order by v.version desc) from published_versions v where v.track_id=t.id and retired_at is null),'[]') as versions from tracks t where t.program_id=$1 and t.archived_at is null order by t.name,t.id for share of t`,
			[program],
		);
		const mentors = await tx.query(
			`select u.id,u.name from role_grants g join "user" u on u.id=g.user_id join profiles p on u.id=p.user_id where g.scope_id=$1 and g.role='mentor' and g.revoked_at is null and g.suspended_at is null and p.disabled_at is null order by u.name,u.id for share of g`,
			[program],
		);
		return c.offeringOptions.parse({
			tracks: tracks.rows,
			mentors: mentors.rows,
		});
	}
	options(req: Request, id: string) {
		return this.run(req, (tx, a) => this.choices(tx, a, id));
	}
	private async read(tx: Transaction, a: Access, id: string, lock = false) {
		const {
			rows: [row],
		} = await tx.query(
			`select ${fields} from cohorts where id=$1 and ($2 or program_id=any($3::uuid[])) ${lock ? "for update" : ""}`,
			[id, a.admin, a.programs],
		);
		if (!row) throw new NotFoundException();
		const offers = await tx.query(
			`select o.id as scope,t.name,o.capacity,o.track_id as "trackId",o.curriculum_id as "curriculumId",o.policy_id as "policyId",
(select version from published_versions where id=o.curriculum_id) as "curriculumVersion",
(select version from published_versions where id=o.policy_id) as "policyVersion",
(t.archived_at is not null or p.archived_at is not null) as archived,
array(select m.user_id from staff_assignments m join profiles pf on pf.user_id=m.user_id and pf.disabled_at is null join role_grants g on g.user_id=m.user_id and g.role='mentor' and g.scope_id=p.id and g.revoked_at is null and g.suspended_at is null where m.scope_id=o.id and m.role='mentor' order by m.user_id) as mentors
from cohort_tracks o join tracks t on t.id=o.track_id join programs p on p.id=t.program_id where o.cohort_id=$1 order by t.name,t.id`,
			[id],
		);
		const calendar = await tx.query(
			"select day,label,workshop from cohort_calendar where cohort_id=$1 order by day,label,id",
			[id],
		);
		const blockers = new Set<string>();
		if (!calendar.rows.some((e) => e.workshop)) blockers.add("calendar");
		for (const o of offers.rows) {
			if (!o.curriculumId) blockers.add("curriculum");
			if (!o.policyId) blockers.add("policy");
			if (!o.mentors.length) blockers.add("mentor");
			if (o.archived) blockers.add("archived");
		}
		return c.cohortDetail.parse({
			...row,
			calendar: calendar.rows,
			offerings: offers.rows.map(({ archived: _, ...o }) => o),
			blockers: [...blockers],
		});
	}
	get(req: Request, id: string) {
		return this.run(req, (tx, a) => this.read(tx, a, id));
	}
	save(
		req: Request,
		data: z.infer<typeof c.createCohort> | z.infer<typeof c.editCohort>,
		id?: string,
	) {
		return this.run(req, async (tx, a) => {
			if (!validPlan(data)) throw new UnprocessableEntityException();
			const before = id ? await this.read(tx, a, id, true) : null;
			if (
				before &&
				(!["draft", "scheduled"].includes(before.state) ||
					!("revision" in data) ||
					before.revision !== data.revision)
			)
				throw new ConflictException();
			const program = "programId" in data ? data.programId : before?.programId;
			if (!program) throw new ConflictException();
			const choices = await this.choices(tx, a, program);
			if (before) {
				if (
					(before.start !== data.start ||
						before.end !== data.end ||
						JSON.stringify(before.calendar) !==
							JSON.stringify(
								[...data.calendar].sort(
									(a, b) => a.day - b.day || a.label.localeCompare(b.label),
								),
							)) &&
					(
						await tx.query(
							"select 1 from workshops where cohort_id=$1 limit 1",
							[before.id],
						)
					).rowCount
				)
					throw new ConflictException();
				const { rows } = await tx.query(
					"select scope_id,count(*)::int as seats from enrollments where cohort_id=$1 and state in ('active','suspended','completed') group by scope_id",
					[before.id],
				);
				if (
					rows.reduce((sum, row) => sum + row.seats, 0) > data.capacity ||
					rows.some((row) => {
						const current = before.offerings.find(
							(o) => o.scope === row.scope_id,
						);
						return (
							row.seats >
							(data.offerings.find((o) => o.trackId === current?.trackId)
								?.capacity ?? 0)
						);
					})
				)
					throw new ConflictException();
			}
			if (before && !a.admin) {
				for (const old of before.offerings) {
					if (
						old.policyId &&
						!data.offerings.some((o) => o.trackId === old.trackId)
					)
						await requireGrading(tx, a.actor, old.trackId);
				}
			}
			for (const o of data.offerings) {
				const existing = before?.offerings.find(
					(entry) => entry.trackId === o.trackId,
				);
				if (
					before?.state === "scheduled" &&
					existing?.curriculumId &&
					existing.curriculumId !== o.curriculumId
				)
					throw new ConflictException();
				if (!a.admin && (existing?.policyId ?? null) !== o.policyId)
					await requireGrading(tx, a.actor, o.trackId);
				const t = choices.tracks.find((t) => t.id === o.trackId);
				if (
					!t ||
					o.mentors.some((m) => !choices.mentors.some((v) => v.id === m)) ||
					(o.policyId &&
						!t.versions.some(
							(v) => v.kind === "policy" && v.id === o.policyId,
						)) ||
					(o.curriculumId &&
						!t.versions.some(
							(v) => v.kind === "curriculum" && v.id === o.curriculumId,
						))
				)
					throw new UnprocessableEntityException();
			}
			if (
				before?.offerings.some(
					(o) => !data.offerings.some((entry) => entry.trackId === o.trackId),
				)
			)
				throw new ConflictException();
			const {
				rows: [cohort],
			} = await tx.query(
				id
					? "update cohorts set name=$1,start_date=$2,end_date=$3,capacity=$4,revision=revision+1 where id=$5 returning id,revision"
					: "insert into cohorts(name,start_date,end_date,capacity,program_id,business_revision) values($1,$2,$3,$4,$5,(select max(revision) from business_policies)) returning id,revision",
				[data.name, data.start, data.end, data.capacity, id ?? program],
			);
			for (const offer of data.offerings) {
				const label =
					data.name +
					" · " +
					choices.tracks.find((t) => t.id === offer.trackId)?.name;
				const previous = before?.offerings.find(
					(o) => o.trackId === offer.trackId,
				);
				const scope =
					previous?.scope ??
					(
						await tx.query(
							"insert into access_scopes(id,kind,label) values(gen_random_uuid(),'cohort-track',$1) returning id",
							[label],
						)
					).rows[0].id;
				if (previous)
					await tx.query("update access_scopes set label=$2 where id=$1", [
						scope,
						label,
					]);
				await tx.query(
					`insert into cohort_tracks(id,cohort_id,track_id,capacity,curriculum_id,policy_id) values($1,$2,$3,$4,$5,$6) on conflict(id) do update set capacity=excluded.capacity,curriculum_id=excluded.curriculum_id,policy_id=excluded.policy_id`,
					[
						scope,
						cohort.id,
						offer.trackId,
						offer.capacity,
						offer.curriculumId,
						offer.policyId,
					],
				);
				await tx.query(
					"delete from staff_assignments where scope_id=$1 and role='mentor'",
					[scope],
				);
				await tx.query(
					"insert into staff_assignments(scope_id,user_id,role) select $1,m,'mentor' from unnest($2::uuid[]) m",
					[scope, offer.mentors],
				);
			}
			await tx.query("delete from cohort_calendar where cohort_id=$1", [
				cohort.id,
			]);
			await tx.query(
				"insert into cohort_calendar(cohort_id,day,label,workshop) select $1,day,label,workshop from jsonb_to_recordset($2::jsonb) as e(day int,label text,workshop boolean)",
				[cohort.id, JSON.stringify(data.calendar)],
			);
			await record(
				tx,
				a.actor,
				program,
				requestId(req),
				id ? "cohort-edit" : "cohort-create",
				cohort.id,
				"Configure cohort",
				{ revision: cohort.revision },
			);
			return this.read(tx, a, cohort.id);
		});
	}
	change(
		req: Request,
		id: string,
		action: c.CohortAction,
		input: z.infer<typeof c.lifecycle>,
	) {
		return this.run(req, async (tx, a) => {
			const current = await this.read(tx, a, id, true);
			const next = transition(current.state, action);
			if (!next || input.revision !== current.revision)
				throw new ConflictException();
			if (action === "activate" || action === "schedule") {
				const choices = await this.choices(tx, a, current.programId);
				if (
					current.offerings.some(
						(o) => !choices.tracks.some((t) => t.id === o.trackId),
					)
				)
					throw new ConflictException();
				if (
					action === "activate" &&
					(current.blockers.length ||
						!current.offerings.length ||
						current.offerings.some(
							(o) =>
								!o.mentors.some((m) => choices.mentors.some((v) => v.id === m)),
						))
				)
					throw new ConflictException();
			}
			await tx.query(
				"update cohorts set state=$2,revision=revision+1 where id=$1",
				[id, next],
			);
			await record(
				tx,
				a.actor,
				current.programId,
				requestId(req),
				`cohort-${action}`,
				id,
				input.reason,
				{ from: current.state, to: next },
			);
			return this.read(tx, a, id);
		});
	}
}
