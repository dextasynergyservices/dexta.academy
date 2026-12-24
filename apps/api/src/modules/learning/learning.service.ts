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
import { DatabaseService, hash } from "../../database.js";
import { ActivityClosed } from "../../errors.js";
import { R2 } from "../files/files.module.js";
import { SessionService } from "../identity/identity.module.js";
import {
	flatten,
	outstandingChecks,
	resolve,
	statusAt,
} from "../releases/index.js";

const eligibility = `from enrollments e join cohort_tracks o on o.id=e.scope_id join tracks t on t.id=o.track_id join cohorts h on h.id=e.cohort_id and h.id=o.cohort_id join published_versions v on v.id=o.curriculum_id join content_manifests m on m.id=o.curriculum_id where e.user_id=$1 and e.scope_id=any($2::uuid[]) and e.state='active' and h.state='active'`;
type Learner = { id: string; scopes: string[] };
@Injectable()
export class LearningService {
	constructor(
		@Inject(R2) private readonly r2: R2,
		@Inject(DatabaseService) private readonly storage: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	private run<T>(
		req: Request,
		work: (tx: Transaction, user: Learner) => Promise<T>,
	) {
		return this.storage.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			const scopes = actor.grants
				.filter((g) => g.role === "learner")
				.map((g) => g.scope);
			if (!scopes.length) throw new ForbiddenException();
			return work(tx, { id: actor.id, scopes });
		});
	}
	home(req: Request) {
		return this.run(req, async (tx, user) => {
			const { rows } = await tx.query(
				`select e.id,t.name as track,h.name as cohort,o.curriculum_id as version ${eligibility} order by h.start_date desc,e.id`,
				[user.id, user.scopes],
			);
			return c.learningHome.parse({ paths: rows });
		});
	}
	get(req: Request, id: string) {
		return this.run(req, (tx, user) => this.path(tx, user, id));
	}
	async path(tx: Transaction, user: Learner, id: string) {
		const {
			rows: [path],
		} = await tx.query(
			`select e.scope_id as scope,h.id,h.name as cohort,h.start_date::text as start,h.end_date::text as "end",t.name as track,m.body,o.curriculum_id as version,v.version as revision ${eligibility} and e.id=$3 for share of h,e,o`,
			[user.id, user.scopes, id],
		);
		if (!path) throw new NotFoundException();
		const releases = await resolve(tx, path.scope, path.version, path.body, id);
		const activities = releases.filter(
			(r) => r.status !== "draft" && (r.status !== "scheduled" || r.upcoming),
		);
		const { rows: progress } = await tx.query(
			"select lesson_id as lesson,resource_id as resource,visited_at is not null as visited,confirmed_at is not null as confirmed,revision from resource_progress where enrollment_id=$1 and version_id=$2",
			[id, path.version],
		);
		const { rows: reflections } = await tx.query(
			"select lesson_id as lesson,reflection,blocker,revision from lesson_reflections where enrollment_id=$1 and version_id=$2",
			[id, path.version],
		);
		const { rows: events } = await tx.query(
			`select day,label,workshop from (
select p.day,p.label,p.workshop,p.id from cohort_calendar p where p.cohort_id=$1 and
(not p.workshop or not exists(select 1 from workshop_tracks t join workshops w on w.id=t.workshop_id where t.scope_id=$2 and w.planned_day=p.day))
union all
select (w.starts_at at time zone c.timezone)::date-c.start_date+1,
w.title||' · '||to_char(w.starts_at at time zone c.timezone,'HH24:MI')||' WAT · '||w.location,true,w.id
from workshops w join workshop_tracks t on t.workshop_id=w.id join cohorts c on c.id=w.cohort_id
where t.scope_id=$2 and w.cohort_id=$1 and not w.cancelled
) events order by day,id`,
			[path.id, path.scope],
		);
		const { rows: notices } = await tx.query(
			"select kind from learning_notices where scope_id=$1 and (enrollment_id is null or enrollment_id=$2) and created_at>=(select created_at from enrollments where id=$2) order by created_at desc limit 5",
			[path.scope, id],
		);
		const { rows: credits } = await tx.query(
			"select lesson_id from lesson_credits where enrollment_id=$1 and version_id=$2",
			[id, path.version],
		);
		const { rows: checks } = await tx.query(
			`select lesson_id,status from (${outstandingChecks}) checks where enrollment_id=$1 and version_id=$2`,
			[id, path.version],
		);
		const completed = new Set<string>();
		const confirmed = new Set(
			progress.filter((x) => x.confirmed).map((x) => x.resource),
		);
		const lessons = flatten(path.body).flatMap((lesson) => {
			const release = activities.find((r) => r.lesson === lesson.id);
			if (!release) return [];
			const checkState = checks.find((r) => r.lesson_id === lesson.id)?.status;
			const complete =
				!checkState &&
				(credits.some((row) => row.lesson_id === lesson.id) ||
					(lesson.resources.every((r) => !r.required || confirmed.has(r.id)) &&
						reflections.some(
							(r) => r.lesson === lesson.id && r.reflection.trim(),
						)));
			if (complete) completed.add(lesson.id);
			const locked =
				release.status !== "open" ||
				!lesson.prerequisites.every((key) => completed.has(key));
			return [
				{
					...lesson,
					checkState,
					complete,
					locked,
					resources: locked ? [] : lesson.resources,
					...(locked
						? {
								instructions: "—",
								practice: "—",
								evidence: "—",
								discussion: "",
							}
						: {}),
				},
			];
		});
		return c.pathway.parse({
			enrollment: id,
			scope: path.scope,
			version: path.version,
			revision: path.revision,
			title: path.body.title,
			cohort: path.cohort,
			track: path.track,
			start: path.start,
			end: path.end,
			lessons,
			activities,
			progress,
			reflections,
			events,
			notices: notices.map((n) => n.kind),
		});
	}
	material(req: Request, id: string, version: string, resource: string) {
		return this.run(req, async (tx, user) => {
			const path = await this.path(tx, user, id);
			const item = path.lessons
				.flatMap((l) => (l.locked ? [] : l.resources))
				.find((r) => r.id === resource);
			if (path.version !== version || !item?.file)
				throw new NotFoundException();
			const {
				rows: [row],
			} = await tx.query(
				"select f.object_key from stored_objects f join cohorts h on h.program_id=f.scope_id join cohort_tracks o on o.cohort_id=h.id where o.id=$1 and f.id=$2 and f.curriculum and f.attached_at is not null and f.reviewed_at is not null and f.state='ready'",
				[path.scope, item.file],
			);
			if (!row) throw new NotFoundException();
			return { id: item.file, url: await this.r2.get(row.object_key) };
		});
	}
	sync(req: Request, changes: c.SyncEntry[]) {
		return this.run(req, async (tx, user) => {
			const first = changes[0];
			if (
				changes.some(
					(change) =>
						change.enrollment !== first.enrollment ||
						change.version !== first.version,
				)
			)
				throw new UnprocessableEntityException();
			await tx.query("select pg_advisory_xact_lock(hashtext($1))", [
				first.enrollment,
			]);
			const path = await this.path(tx, user, first.enrollment);
			if (path.version !== first.version) throw new ConflictException();
			for (const change of changes) {
				const fingerprint = hash(JSON.stringify(change));
				const claimed = await tx.query(
					"insert into idempotency_keys(actor_id,key,fingerprint,result_id) values($1,$2,$3,$4) on conflict do nothing",
					[user.id, change.idempotencyKey, fingerprint, path.enrollment],
				);
				if (!claimed.rowCount) {
					const exists = await tx.query(
						"select 1 from idempotency_keys where actor_id=$1 and key=$2 and fingerprint=$3",
						[user.id, change.idempotencyKey, fingerprint],
					);
					if (!exists.rowCount) throw new ConflictException();
					continue;
				}
				const lesson = path.lessons.find((l) => l.id === change.lesson);
				const activity = path.activities.find(
					(a) => a.lesson === change.lesson,
				);
				const {
					rows: [clock],
				} = await tx.query("select clock_timestamp() as instant");
				if (
					activity?.status !== "open" ||
					statusAt(activity, clock.instant.getTime(), true, false) !== "open"
				)
					throw new ActivityClosed();
				if (!lesson || lesson.locked) throw new ForbiddenException();
				const { enrollment, version, revision, resource } = change;
				const params = [enrollment, version, lesson.id];
				if (change.action === "reflect") {
					if (!change.reflection?.trim() && !change.blocker?.trim())
						throw new UnprocessableEntityException();
					const result = await tx.query(
						revision === 0
							? "insert into lesson_reflections(enrollment_id,version_id,lesson_id,reflection,blocker) values($1,$2,$3,$4,$5) on conflict do nothing"
							: "update lesson_reflections set reflection=$4,blocker=$5,revision=revision+1,updated_at=now() where enrollment_id=$1 and version_id=$2 and lesson_id=$3 and revision=$6",
						[
							...params,
							change.reflection ?? "",
							change.blocker ?? "",
							...(revision ? [revision] : []),
						],
					);
					if (!result.rowCount) throw new ConflictException();
				} else {
					if (!resource || !lesson.resources.some((r) => r.id === resource))
						throw new UnprocessableEntityException();
					const stamp =
						change.action === "visit" ? "visited_at" : "confirmed_at";
					const result = await tx.query(
						revision === 0
							? `insert into resource_progress(enrollment_id,version_id,lesson_id,resource_id,${stamp}) values($1,$2,$3,$4,now()) on conflict do nothing`
							: `update resource_progress set ${stamp}=coalesce(${stamp},now()),revision=revision+1,updated_at=now() where enrollment_id=$1 and version_id=$2 and lesson_id=$3 and resource_id=$4 and revision=$5`,
						[...params, resource, ...(revision ? [revision] : [])],
					);
					if (!result.rowCount) throw new ConflictException();
				}
			}
			return { ok: true };
		});
	}
}
