import type { IncomingMessage } from "node:http";
import * as c from "@dexta/pkg-contracts";
import {
	ConflictException,
	ForbiddenException,
	HttpException,
	Inject,
	Injectable,
	UnprocessableEntityException,
} from "@nestjs/common";
import type { z } from "zod";
import { conversationEvent } from "../notifications/index.js";
import { Channels } from "./channels.js";
import { Sharing } from "./sharing.js";
import { canWrite, visibleMessage } from "./visibility.js";

const projection = `select m.id,m.channel_id as "channelId",m.author_id as author,u.name,m.client_id as "clientMessageId",m.body,m.reply_id as reply,case when ${visibleMessage("parent")} then left(parent.body,140) end quote,m.position as cursor,m.created_at as at,not (${visibleMessage("m")}) hidden,a.file_id file
 from chat_messages m join "user" u on u.id=m.author_id left join chat_attachments a on a.message_id=m.id left join chat_messages parent on parent.channel_id=m.channel_id and parent.id=m.reply_id where m.channel_id=$1`;
function message(row: Record<string, unknown>) {
	return c.chatMessage.parse({
		...row,
		file: row.file ?? undefined,
		...(row.hidden
			? {
					body: "",
					file: undefined,
					quote: null,
					reply: null,
					name: "",
					author: "00000000-0000-0000-0000-000000000000",
					clientMessageId: row.id,
				}
			: {}),
		at: row.at instanceof Date ? row.at.toISOString() : row.at,
	});
}
@Injectable()
export class Messages {
	constructor(
		@Inject(Channels) private readonly access: Channels,
		@Inject(Sharing) private readonly sharing: Sharing,
	) {}
	subscribe(req: IncomingMessage, id: string) {
		return this.access.run(req, async (tx, user) => {
			await this.access.authorize(tx, user, id);
			return (
				(await tx.query("select latest from chat_channels where id=$1", [id]))
					.rows[0]?.latest ?? 0
			);
		});
	}
	history(
		req: IncomingMessage,
		id: string,
		query: z.infer<typeof c.chatQuery>,
	) {
		return this.access.run(req, async (tx, user) => {
			await this.access.authorize(tx, user, id);
			const after = query.direction === "after";
			const cursor = Number(query.cursor ?? (after ? 0 : 2147483647));
			if (cursor > 2147483647) throw new UnprocessableEntityException();
			const rows = (
				await tx.query(
					`${projection} and m.position ${after ? ">" : "<"} $2 order by m.position ${after ? "asc" : "desc"} limit 41`,
					[id, cursor],
				)
			).rows;
			const items = rows.slice(0, 40).map(message);
			return { items: after ? items : items.reverse(), more: rows.length > 40 };
		});
	}
	send(req: IncomingMessage, id: string, d: c.SendChat) {
		return this.access.run(req, async (tx, user) => {
			const room = await this.access.authorize(tx, user, id);
			if (
				!room.writable ||
				["lesson", "course"].includes(room.kind) ||
				!(await canWrite(tx, id, user.id))
			)
				throw new ForbiddenException();
			await tx.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
				user.id,
			]);
			const previous = (
				await tx.query(`${projection} and m.author_id=$2 and m.client_id=$3`, [
					id,
					user.id,
					d.clientMessageId,
				])
			).rows[0];
			if (previous) {
				if (
					previous.hidden ||
					previous.body !== d.body ||
					previous.reply !== d.reply ||
					(previous.file ?? undefined) !== d.file
				)
					throw new ConflictException();
				return { message: message(previous), created: false };
			}
			if (
				(
					await tx.query(
						"select 1 from chat_messages where author_id=$1 and created_at>clock_timestamp()-interval '1 minute' offset 29 limit 1",
						[user.id],
					)
				).rowCount
			)
				throw new HttpException("Slow down", 429);
			if (
				d.reply &&
				!(
					await tx.query(
						`select 1 from chat_messages m where channel_id=$1 and id=$2 and ${visibleMessage("m")}`,
						[id, d.reply],
					)
				).rowCount
			)
				throw new UnprocessableEntityException();
			const seq = (
				await tx.query(
					"insert into chat_channels(id,latest) values($1,1) on conflict(id) do update set latest=chat_channels.latest+1 returning latest",
					[id],
				)
			).rows[0].latest;
			const inserted = await tx.query(
				"insert into chat_messages(channel_id,author_id,client_id,position,body,reply_id,created_at) values($1,$2,$3,$4,$5,$6,clock_timestamp()) returning id",
				[id, user.id, d.clientMessageId, seq, d.body, d.reply],
			);
			await conversationEvent(
				tx,
				id,
				inserted.rows[0].id,
				user.id,
				d.body,
				d.reply,
			);
			if (d.file)
				await this.sharing.attach(tx, id, user.id, d.file, inserted.rows[0].id);
			const row = (await tx.query(`${projection} and m.position=$2`, [id, seq]))
				.rows[0];
			return { message: message(row), created: true };
		});
	}
	mark(req: IncomingMessage, id: string, d: z.infer<typeof c.readMarker>) {
		return this.access.run(req, async (tx, user) => {
			await this.access.authorize(tx, user, id);
			await tx.query(
				"insert into chat_channels(id) values($1) on conflict do nothing",
				[id],
			);
			const latest = (
				await tx.query("select latest from chat_channels where id=$1", [id])
			).rows[0].latest;
			if (d.cursor > latest) throw new UnprocessableEntityException();
			await tx.query(
				`insert into chat_markers as m(channel_id,user_id,position,muted) values($1,$2,$3,coalesce($4,false)) on conflict(channel_id,user_id) do update set position=greatest(m.position,$3),muted=coalesce($4,m.muted) where m.position<$3 or ($4 is not null and m.muted<>$4)`,
				[id, user.id, d.cursor, d.muted ?? null],
			);
			return c.updatedMarker.parse(
				(
					await tx.query(
						"select position as cursor,muted from chat_markers where channel_id=$1 and user_id=$2",
						[id, user.id],
					)
				).rows[0],
			);
		});
	}
}
