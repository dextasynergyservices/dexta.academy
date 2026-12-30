import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	HttpException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import type { z } from "zod";
import { record } from "../../database.js";
import { requestId } from "../../operation.js";
import type { Actor } from "../identity/identity.module.js";
import { conversationEvent } from "../notifications/index.js";
import { Channels } from "./channels.js";
import { canWrite, postVisible } from "./visibility.js";

const projection = `p.id,p.author_id author,u.name,p.body,p.created_at as at,p.revision,p.reply_id reply,(p.verified_by is not null) verified,${postVisible} visible`;
function view(row: Record<string, unknown>) {
	const { id, author, name, body, at, revision, reply, verified, visible } =
		row;
	return c.discussionPost.parse({
		id,
		author: visible ? author : null,
		name: visible ? name : "",
		body: visible ? body : null,
		at: at instanceof Date ? at.toISOString() : at,
		revision,
		reply,
		verified: !!visible && verified,
	});
}
@Injectable()
export class Discussions {
	constructor(@Inject(Channels) private readonly access: Channels) {}
	async rights(tx: Transaction, user: Actor, id: string) {
		const room = await this.access.authorize(tx, user, id);
		if (room.kind !== "course" && room.kind !== "lesson")
			throw new NotFoundException();
		const scope = id.split(":")[1];
		const scopes = (role: string) =>
			user.grants.filter((x) => x.role === role).map((x) => x.scope);
		const mentor =
			user.staffAuthorized &&
			!!(
				await tx.query(
					`select 1 from staff_assignments a join cohort_tracks o on o.id=a.scope_id join cohorts h on h.id=o.cohort_id where a.scope_id=$1 and a.user_id=$2 and a.role='mentor' and (h.program_id=any($3::uuid[]) or o.id=any($3::uuid[]))`,
					[scope, user.id, scopes("mentor")],
				)
			).rowCount;
		const learner =
			scopes("learner").includes(scope) &&
			!!(
				await tx.query(
					"select 1 from enrollments where scope_id=$1 and user_id=$2 and state='active'",
					[scope, user.id],
				)
			).rowCount;
		return {
			scope,
			mentor,
			writable: (learner || mentor) && (await canWrite(tx, id, user.id)),
		};
	}
	unanswered(req: Request) {
		return this.access.run(req, async (tx, user) => {
			const scopes = user.grants
				.filter((g) => g.role === "mentor")
				.map((g) => g.scope);
			if (!user.staffAuthorized || !scopes.length)
				throw new ForbiddenException();
			const result = await tx.query(
				`select t.channel_id room,h.name||' · '||tr.name as title,count(*)::int as count,min(t.created_at) oldest
from staff_assignments m join cohort_tracks o on o.id=m.scope_id join cohorts h on h.id=o.cohort_id join tracks tr on tr.id=o.track_id
join discussion_threads t on split_part(t.channel_id,':',2)=o.id::text and split_part(t.channel_id,':',3)=o.curriculum_id::text
join discussion_posts p on p.id=t.id
where m.user_id=$1 and m.role='mentor' and (o.id=any($2::uuid[]) or h.program_id=any($2::uuid[])) and h.state='active'
and not t.resolved and ${postVisible}
and exists(select 1 from enrollments e where e.user_id=p.author_id and e.scope_id=o.id and e.state='active')
and not exists(select 1 from discussion_posts p where p.thread_id=t.id and p.id<>t.id and ${postVisible})
group by t.channel_id,h.name,tr.name order by oldest,t.channel_id limit 3`,
				[user.id, scopes],
			);
			return c.unansweredPreview.parse(
				result.rows.map((row) => ({
					...row,
					oldest: row.oldest.toISOString(),
				})),
			);
		});
	}
	list(req: Request, q: z.infer<typeof c.threadQuery>) {
		return this.access.run(req, async (tx, user) => {
			const { mentor, writable } = await this.rights(tx, user, q.room);
			const size = Number(q.size ?? 20);
			const rows = (
				await tx.query(
					`select ${projection},t.resolved,(select count(*)::int from discussion_posts a where a.thread_id=t.id and a.id<>t.id) answers
 from discussion_threads t join discussion_posts p on p.id=t.id join "user" u on u.id=p.author_id
 where t.channel_id=$1 and ($6::uuid is null or t.id=$6) and ($2::text='' or exists(select 1 from discussion_posts p where p.thread_id=t.id and ${postVisible} and strpos(lower(p.body),lower($2))>0))
 and ($3::text='recent' or ($3='open' and not t.resolved) or ($3='answered' and exists(select 1 from discussion_posts p where p.thread_id=t.id and p.id<>t.id and ${postVisible})))
 and ($4::uuid is null or (t.created_at,t.id)<(select created_at,id from discussion_threads where channel_id=$1 and id=$4))
 order by t.created_at desc,t.id desc limit $5`,
					[
						q.room,
						q.search ?? "",
						q.sort ?? "recent",
						q.before ?? null,
						size + 1,
						q.thread ?? null,
					],
				)
			).rows;
			return c.discussionPage.parse({
				mentor,
				writable,
				next: rows.length > size ? rows[size - 1].id : null,
				items: rows.slice(0, size).map((r) => ({
					question: view(r),
					answers: r.answers,
					resolved: r.resolved,
				})),
			});
		});
	}
	answers(req: Request, id: string, after?: string, size = 40) {
		return this.access.run(req, async (tx, user) => {
			const thread = (
				await tx.query(
					"select channel_id from discussion_threads where id=$1",
					[id],
				)
			).rows[0];
			if (!thread) throw new NotFoundException();
			await this.rights(tx, user, thread.channel_id);
			const rows = (
				await tx.query(
					`select ${projection} from discussion_posts p join "user" u on p.author_id=u.id where p.thread_id=$1 and p.id<>$1 and ($2::uuid is null or (p.created_at,p.id)>(select created_at,id from discussion_posts where thread_id=$1 and id=$2)) order by p.created_at,p.id limit $3`,
					[id, after ?? null, size + 1],
				)
			).rows;
			return c.answersPage.parse({
				items: rows.slice(0, size).map(view),
				next: rows.length > size ? rows[size - 1].id : null,
			});
		});
	}
	create(
		req: Request,
		d: z.infer<typeof c.askQuestion> | z.infer<typeof c.postAnswer>,
		parent?: string,
	) {
		return this.access.run(req, async (tx, user) => {
			const thread = parent
				? (
						await tx.query(
							`select t.channel_id,t.resolved,${postVisible} visible from discussion_threads t join discussion_posts p on p.id=t.id where t.id=$1 for update of t`,
							[parent],
						)
					).rows[0]
				: null;
			const room = "room" in d ? d.room : thread?.channel_id;
			if (!room) throw new NotFoundException();
			const { writable } = await this.rights(tx, user, room);
			if (!writable) throw new ForbiddenException();
			if (thread && (thread.resolved || !thread.visible))
				throw new ConflictException();
			const reply = "reply" in d ? d.reply : null;
			if (
				reply &&
				!(
					await tx.query(
						`select 1 from discussion_posts p where p.thread_id=$1 and p.id=$2 and ${postVisible}`,
						[parent, reply],
					)
				).rowCount
			)
				throw new NotFoundException();
			if (
				(
					await tx.query(
						"select 1 from discussion_posts where author_id=$1 and created_at>now()-interval '1 minute' offset 19 limit 1",
						[user.id],
					)
				).rowCount
			)
				throw new HttpException("Slow down", 429);
			if (!parent) {
				await tx.query(
					"insert into chat_channels(id) values($1) on conflict do nothing",
					[room],
				);
				if (
					!(
						await tx.query(
							"insert into discussion_threads(id,channel_id) values($1,$2) on conflict do nothing",
							[d.id, room],
						)
					).rowCount
				)
					throw new ConflictException();
			}
			if (
				!(
					await tx.query(
						"insert into discussion_posts(id,thread_id,author_id,body,reply_id) values($1,$2,$3,$4,$5) on conflict do nothing",
						[d.id, parent ?? d.id, user.id, d.body, reply],
					)
				).rowCount
			)
				throw new ConflictException();
			await conversationEvent(
				tx,
				room,
				d.id,
				user.id,
				d.body,
				reply ?? parent ?? null,
			);
			return { id: d.id };
		});
	}
	change(req: Request, id: string, d: z.infer<typeof c.changePost>) {
		return this.access.run(req, async (tx, user) => {
			const row = (
				await tx.query(
					`select p.*,t.channel_id,t.resolved,${postVisible} visible from discussion_posts p join discussion_threads t on t.id=p.thread_id where p.id=$1 for update of p,t`,
					[id],
				)
			).rows[0];
			if (!row?.visible) throw new NotFoundException();
			const { mentor, writable, scope } = await this.rights(
				tx,
				user,
				row.channel_id,
			);
			if (
				!writable ||
				(d.action === "verify"
					? !mentor || row.author_id === user.id
					: row.author_id !== user.id)
			)
				throw new ForbiddenException();
			if (row.revision !== d.revision) throw new ConflictException();
			if (d.action === "resolve" || d.action === "reopen") {
				if (id !== row.thread_id || row.resolved === (d.action === "resolve"))
					throw new ConflictException();
				await tx.query(
					"update discussion_threads set resolved=$2 where id=$1",
					[id, d.action === "resolve"],
				);
			} else if (d.action === "verify") {
				if (id === row.thread_id || row.verified_by)
					throw new ConflictException();
				await tx.query(
					"update discussion_posts set verified_by=$2 where id=$1",
					[id, user.id],
				);
			} else {
				await tx.query(
					"insert into discussion_revisions(post_id,revision,body,actor_id) values($1,$2,$3,$4)",
					[id, row.revision, row.body, user.id],
				);
				await tx.query(
					"update discussion_posts set body=$2,deleted=$3,verified_by=null where id=$1",
					[id, d.action === "edit" ? d.body : row.body, d.action === "delete"],
				);
			}
			await tx.query(
				"update discussion_posts set revision=revision+1 where id=$1",
				[id],
			);
			await record(
				tx,
				user.id,
				scope,
				requestId(req),
				`discussion.${d.action}`,
				id,
				"Discussion revision",
				{ revision: row.revision },
			);
			return { id };
		});
	}
}
