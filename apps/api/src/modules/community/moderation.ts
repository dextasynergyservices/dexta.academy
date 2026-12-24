import * as c from "@dexta/pkg-contracts";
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
import type { ListWindow } from "../../list-window.js";
import { requestId } from "../../operation.js";
import type { Actor } from "../identity/identity.module.js";
import { Channels } from "./channels.js";
import { canWrite, postVisible, visibleMessage } from "./visibility.js";

const permitted = `from moderation_reports r join cohorts h on h.id=r.cohort_id
 left join channel_restrictions b on b.channel_id=r.channel_id and b.user_id=r.subject_id
 where r.subject_id<>$1 and r.reporter_id<>$1 and ($2 or h.program_id=any($3::uuid[]) or (
 r.channel_id not like 'dm:%' and exists(select 1 from staff_assignments a join cohort_tracks o on o.id=a.scope_id where a.role='mentor' and a.user_id=$1 and o.cohort_id=h.id and (r.scope_id is null or r.scope_id=o.id) and (o.id=any($4::uuid[]) or h.program_id=any($4::uuid[]))
 and (r.channel_id not like 'team:%' or exists(select 1 from teams t where 'team:'||t.id=r.channel_id and t.mentor_id=$1)))))`;
function scopes(user: Actor) {
	const roles = (role: string) =>
		user.grants.filter((g) => g.role === role).map((g) => g.scope);
	if (
		!user.staffAuthorized ||
		!user.grants.some((g) => ["admin", "lead", "mentor"].includes(g.role))
	)
		throw new ForbiddenException();
	return [user.id, roles("admin").length > 0, roles("lead"), roles("mentor")];
}
@Injectable()
export class Moderation {
	constructor(@Inject(Channels) private readonly access: Channels) {}
	report(req: Request, d: z.infer<typeof c.reportContent>) {
		return this.access.run(req, async (tx, user) => {
			const post = d.kind === "post";
			const row = (
				await tx.query(
					post
						? `select p.author_id,t.channel_id,p.body,${postVisible} visible from discussion_posts p join discussion_threads t on t.id=p.thread_id where p.id=$1 for update of p`
						: `select m.author_id,m.channel_id,m.body,${visibleMessage("m")} visible from chat_messages m where m.id=$1`,
					[d.target],
				)
			).rows[0];
			if (!row || row.author_id === user.id) throw new NotFoundException();
			const room = await this.access.authorize(tx, user, row.channel_id);
			await tx.query("select pg_advisory_xact_lock(hashtextextended($1,3))", [
				d.target,
			]);
			const old = (
				await tx.query(
					"select id from moderation_reports where reporter_id=$1 and (message_id=$2 or post_id=$3)",
					[user.id, post ? null : d.target, post ? d.target : null],
				)
			).rows[0];
			if (old) return { id: old.id, room: room.id };
			if (
				!row.visible ||
				(
					await tx.query(
						"select 1 from moderation_reports where (message_id=$1 or post_id=$2) and status<>'dismiss'",
						[post ? null : d.target, post ? d.target : null],
					)
				).rowCount
			)
				throw new NotFoundException();
			if (
				(
					await tx.query(
						"select 1 from moderation_reports where reporter_id=$1 and created_at>now()-interval '1 minute' offset 9 limit 1",
						[user.id],
					)
				).rowCount
			)
				throw new HttpException("Slow down", 429);
			const key = room.id.split(":")[1];
			const [source] = (
				await tx.query(
					`select h.program_id,h.id as cohort,o.id as scope from cohorts h left join cohort_tracks o on o.cohort_id=h.id where
 ($2='cohort' and h.id=$1) or ($2='team' and exists(select 1 from teams t join team_releases rel on t.release_id=rel.id where t.id=$1 and rel.cohort_id=h.id))
 or ($2='dm' and exists(select 1 from enrollments e where e.id=$1 and e.scope_id=o.id))
 or ($2 in ('course','lesson','track') and o.id=$1) limit 1`,
					[key, room.kind],
				)
			).rows;
			if (!source) throw new NotFoundException();
			const [result] = (
				await tx.query(
					`insert into moderation_reports(channel_id,cohort_id,scope_id,post_id,message_id,reporter_id,subject_id,category,reason,content) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
					[
						room.id,
						source.cohort,
						["cohort", "team"].includes(room.kind) ? null : source.scope,
						post ? d.target : null,
						post ? null : d.target,
						user.id,
						row.author_id,
						d.category,
						d.reason,
						row.body,
					],
				)
			).rows;
			await record(
				tx,
				user.id,
				source.program_id,
				requestId(req),
				"community.report",
				result.id,
				"Content reported",
				{ kind: d.kind, category: d.category },
			);
			return { id: result.id, room: room.id };
		});
	}
	queue(req: Request, page: ListWindow = {}) {
		return this.access.run(req, async (tx, user) => {
			const rows = (
				await tx.query(
					`select r.id,case when r.message_id is null then 'post' else 'message' end kind,r.category,r.reason,r.content,h.name room,r.created_at,r.status,r.revision,coalesce(b.restricted,false) muted ${permitted} and ($5::uuid is null or (r.status='pending',coalesce(b.restricted,false),r.created_at,r.id) < (select r.status='pending',coalesce(b.restricted,false),r.created_at,r.id ${permitted} and r.id=$5)) order by (r.status='pending') desc,coalesce(b.restricted,false) desc,r.created_at desc,r.id desc limit $6`,
					[...scopes(user), page.after ?? null, page.take ?? 100],
				)
			).rows;
			return c.reportQueue.parse(
				rows.map(({ created_at, ...row }) => ({
					...row,
					at: created_at.toISOString(),
				})),
			);
		});
	}
	apply(req: Request, id: string, d: c.Moderate) {
		return this.access.run(req, async (tx, user) => {
			const [row] = (
				await tx.query(
					`select r.*,h.program_id ${permitted} and r.id=$5 for update of r`,
					[...scopes(user), id],
				)
			).rows;
			if (!row) throw new NotFoundException();
			if (row.revision !== d.revision) throw new ConflictException();
			const mute = d.action === "mute" || d.action === "unmute";
			if (mute) {
				const allowed = await canWrite(tx, row.channel_id, row.subject_id);
				if (allowed !== (d.action === "mute")) throw new ConflictException();
				await tx.query(
					"insert into channel_restrictions(channel_id,user_id,report_id,restricted) values($1,$2,$3,$4) on conflict(channel_id,user_id) do update set report_id=$3,restricted=$4",
					[row.channel_id, row.subject_id, id, d.action === "mute"],
				);
			} else if (
				row.status === "remove" ||
				row.status === d.action ||
				row.status === "dismiss"
			)
				throw new ConflictException();
			await tx.query(
				"update moderation_reports set status=$2,revision=revision+1 where id=$1",
				[id, mute ? row.status : d.action],
			);
			await tx.query(
				"insert into moderation_actions(report_id,actor_id,action,reason) values($1,$2,$3,$4)",
				[id, user.id, d.action, d.reason],
			);
			await record(
				tx,
				user.id,
				row.program_id,
				requestId(req),
				`moderation.${d.action}`,
				id,
				d.reason,
				{ prior: row.status, revision: row.revision },
			);
			return c.channelId.parse(row.channel_id);
		});
	}
}
