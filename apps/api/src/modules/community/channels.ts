import type { IncomingMessage } from "node:http";
import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { DatabaseService } from "../../database.js";
import { type Actor, SessionService } from "../identity/identity.module.js";
import { LearningService } from "../learning/learning.module.js";

type Room = Pick<
	c.Channel,
	"id" | "kind" | "title" | "context" | "writable" | "blocked"
>;
@Injectable()
export class Channels {
	constructor(
		@Inject(DatabaseService) private readonly store: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
		@Inject(LearningService) private readonly learning: LearningService,
	) {}
	run<T>(
		req: IncomingMessage,
		work: (tx: Transaction, user: Actor) => Promise<T>,
	) {
		return this.store.db.transaction(async (tx) =>
			work(tx, await this.sessions.current(req, tx)),
		);
	}
	async rooms(
		tx: Transaction,
		user: Actor,
		scope?: string,
		requested?: string,
	) {
		const [kind, resource] = requested?.split(":") ?? [];
		const grants = (role: string) =>
			user.grants
				.filter(
					(g) =>
						g.role === role && (role === "learner" || user.staffAuthorized),
				)
				.map((g) => g.scope);
		const args = [user.id, grants("learner"), grants("mentor"), grants("lead")];
		const rooms = new Map<string, Room>();
		const add = (
			kind: Room["kind"],
			key: string,
			title: string,
			context: string,
			writable = true,
		) => {
			const id = `${kind}:${key}`;
			rooms.set(id, { id, kind, title, context, writable });
		};
		if (!scope && (!kind || kind === "dm")) {
			const pairs = await tx.query(
				`select distinct 'dm:'||e.id||':'||sa.user_id as room,case when e.user_id=$1 then mentor.name else learner.name end title,h.name context,
			exists(select 1 from direct_blocks b where b.channel_id='dm:'||e.id||':'||sa.user_id and b.user_id=$1 and b.blocked) blocked
			from enrollments e join cohort_tracks o on o.id=e.scope_id and o.cohort_id=e.cohort_id join cohorts h on h.id=e.cohort_id
			join staff_assignments sa on sa.scope_id=o.id and sa.role='mentor'
			join "user" learner on learner.id=e.user_id join "user" mentor on mentor.id=sa.user_id
			join profiles lp on lp.user_id=e.user_id and lp.disabled_at is null join profiles mp on mp.user_id=sa.user_id and mp.disabled_at is null
			join role_grants lg on lg.user_id=e.user_id and lg.scope_id=o.id and lg.role='learner' and lg.revoked_at is null and lg.suspended_at is null
			join role_grants mg on mg.user_id=sa.user_id and mg.scope_id in (o.id,h.program_id) and mg.role='mentor' and mg.revoked_at is null and mg.suspended_at is null
			where e.state='active' and h.state='active' and e.user_id<>sa.user_id and ($4::uuid is null or e.id=$4)
			and ((e.user_id=$1 and o.id=any($2::uuid[])) or (sa.user_id=$1 and (o.id=any($3::uuid[]) or h.program_id=any($3::uuid[]))))
			and not exists(select 1 from direct_blocks b where b.channel_id='dm:'||e.id||':'||sa.user_id and b.user_id<>$1 and b.blocked)
			order by title,room limit 200`,
				[...args.slice(0, 3), resource ?? null],
			);
			for (const row of pairs.rows)
				rooms.set(row.room, {
					id: row.room,
					kind: "dm",
					title: row.title,
					context: row.context,
					blocked: row.blocked,
					writable: !row.blocked,
				});
		}
		if (kind !== "team" && kind !== "dm") {
			const tracks = (
				await tx.query(
					`select o.id,h.id cohort,h.name,t.name track,e.id enrollment,o.curriculum_id version
 from cohort_tracks o join cohorts h on h.id=o.cohort_id join tracks t on t.id=o.track_id
 left join enrollments e on e.scope_id=o.id and e.user_id=$1 and e.state='active' and e.cohort_id=h.id and o.id=any($2::uuid[])
 where h.state='active' and ($5::uuid is null or o.id=$5) and ($6::uuid is null or h.id=$6) and (e.id is not null or h.program_id=any($4::uuid[]) or
 ((h.program_id=any($3::uuid[]) or o.id=any($3::uuid[])) and exists(select 1 from staff_assignments where user_id=$1 and scope_id=o.id and role='mentor')))
 order by h.start_date desc,o.id limit 200 for share of h,o`,
					[
						...args,
						kind === "track" || kind === "announcements"
							? resource
							: (scope ?? null),
						kind === "cohort" ? resource : null,
					],
				)
			).rows;
			for (const row of tracks) {
				if (!scope) {
					add("track", row.id, row.track, row.name);
					add("announcements", row.id, row.track, row.name, false);
					add("cohort", row.cohort, row.name, "");
					continue;
				}
				const lessons = row.enrollment
					? (
							await this.learning.path(
								tx,
								{ id: user.id, scopes: grants("learner") },
								row.enrollment,
							)
						).lessons.filter((x) => !x.locked)
					: c.curriculum
							.parse(
								(
									await tx.query(
										"select body from content_manifests where id=$1",
										[row.version],
									)
								).rows[0]?.body,
							)
							.courses.flatMap((course) =>
								course.modules.flatMap((m) =>
									m.lessons.map((l) => ({
										id: l.id,
										title: l.title,
										course: course.title,
										courseId: course.id,
									})),
								),
							);
				for (const l of lessons) {
					const prefix = `${scope}:${row.version}:`;
					add("course", prefix + l.courseId, l.course, row.track);
					add("lesson", prefix + l.id, l.title, l.course);
				}
			}
		}
		if (!scope && (!kind || kind === "team")) {
			const teams = (
				await tx.query(
					`select t.id,t.name,v.body->>'title' project,clock_timestamp()<r.closes_at writable
 from teams t join team_releases r on r.id=t.release_id join cohorts h on h.id=r.cohort_id join project_versions v on v.id=r.version_id
 where h.state='active' and ($4::uuid is null or t.id=$4) and r.opens_at<=clock_timestamp() and (
 exists(select 1 from team_members m join enrollments e on e.id=m.enrollment_id where m.team_id=t.id and m.ended_at is null and e.user_id=$1 and e.state='active' and e.scope_id=any($2::uuid[]) and e.cohort_id=h.id)
 or (t.mentor_id=$1 and exists(select 1 from staff_assignments sa join cohort_tracks o on o.id=sa.scope_id where o.cohort_id=h.id and sa.user_id=$1 and sa.role='mentor' and (h.program_id=any($3::uuid[]) or o.id=any($3::uuid[])))))
 order by r.due_at desc,t.id limit 100 for share of t`,
					[...args.slice(0, 3), resource ?? null],
				)
			).rows;
			for (const row of teams)
				add("team", row.id, row.name, row.project, row.writable);
		}
		return rooms;
	}
	list(req: IncomingMessage, scope?: string) {
		return this.run(req, async (tx, user) => {
			const rooms = await this.rooms(tx, user, scope);
			const states = (
				await tx.query(
					`select c.id,n.status,c.latest-coalesce(m.position,0) unread,coalesce(m.muted,false) muted,coalesce(r.restricted,false) restricted from chat_channels c left join chat_markers m on m.channel_id=c.id and m.user_id=$1 left join channel_restrictions r on r.channel_id=c.id and r.user_id=$1 left join (select distinct on(channel_id) channel_id,status from moderation_reports where subject_id=$1 and channel_id=any($2::text[]) order by channel_id,created_at desc,id desc) n on n.channel_id=c.id where c.id=any($2::text[])`,
					[user.id, [...rooms.keys()]],
				)
			).rows;
			const byId = new Map(states.map((x) => [x.id, x]));
			return c.channels.parse(
				[...rooms.values()].map((x) => ({
					...x,
					notice: byId.get(x.id)?.restricted
						? "restricted"
						: (byId.get(x.id)?.status ?? undefined),
					unread: byId.get(x.id)?.unread ?? 0,
					muted: byId.get(x.id)?.muted ?? false,
					writable: x.writable && !byId.get(x.id)?.restricted,
				})),
			);
		});
	}
	async authorize(tx: Transaction, user: Actor, id: string) {
		if (id.startsWith("dm:"))
			await tx.query("select pg_advisory_xact_lock(hashtextextended($1,2))", [
				id,
			]);
		const [kind, scope] = id.split(":");
		const room = (
			await this.rooms(
				tx,
				user,
				kind === "course" || kind === "lesson" ? scope : undefined,
				id,
			)
		).get(id);
		if (!room || room.blocked) throw new NotFoundException();
		return room;
	}
}
