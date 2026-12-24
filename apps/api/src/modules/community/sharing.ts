import type { IncomingMessage } from "node:http";
import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { ListWindow } from "../../list-window.js";
import { FilesService } from "../files/files.module.js";
import { Channels } from "./channels.js";
import { visibleMessage } from "./visibility.js";

@Injectable()
export class Sharing {
	constructor(
		@Inject(Channels) private readonly access: Channels,
		@Inject(FilesService) private readonly files: FilesService,
	) {}
	async scopes(tx: Transaction, id: string, owner: string) {
		const [kind, key] = id.split(":");
		if (kind === "track") return [key];
		if (kind === "dm")
			return (
				await tx.query("select scope_id from enrollments where id=$1", [key])
			).rows.map((x) => x.scope_id);
		if (kind === "team")
			return (
				await tx.query(
					"select e.scope_id from team_members m join enrollments e on e.id=m.enrollment_id where m.team_id=$1 and m.ended_at is null and e.user_id=$2 and e.state='active'",
					[key, owner],
				)
			).rows.map((x) => x.scope_id);
		if (kind === "cohort")
			return (
				await tx.query(
					"select scope_id from enrollments where cohort_id=$1 and state='active' and user_id=$2",
					[key, owner],
				)
			).rows.map((x) => x.scope_id);
		return [];
	}
	async available(
		tx: Transaction,
		id: string,
		owner: string,
		file?: string,
		page: ListWindow = {},
	) {
		const scopes = await this.scopes(tx, id, owner);
		return (
			await tx.query(
				`select id,scope_id,mime,bytes,created_at from stored_objects where owner_id=$1 and scope_id=any($2::uuid[]) and ($3::uuid is null or id=$3) and not curriculum and reviewed_at is not null and state='ready' and mime in ('application/pdf','image/png','image/jpeg','image/webp') and ($4::uuid is null or (created_at,id)<(select created_at,id from stored_objects where id=$4)) order by created_at desc,id desc limit $5`,
				[owner, scopes, file ?? null, page.after ?? null, page.take ?? 50],
			)
		).rows;
	}
	list(req: IncomingMessage, id: string, page: ListWindow = {}) {
		return this.access.run(req, async (tx, user) => {
			await this.access.authorize(tx, user, id);
			return c.chatFiles.parse(
				(await this.available(tx, id, user.id, undefined, page)).map((x) => ({
					id: x.id,
					mime: x.mime,
					bytes: x.bytes,
					at: x.created_at.toISOString(),
				})),
			);
		});
	}
	async attach(
		tx: Transaction,
		id: string,
		owner: string,
		file: string,
		message: string,
	) {
		const [f] = await this.available(tx, id, owner, file);
		if (!f) throw new ForbiddenException();
		await this.files.attachEvidence(tx, owner, f.scope_id, [
			{ id: file, type: f.mime === "application/pdf" ? "pdf" : "image" },
		]);
		await tx.query(
			"insert into chat_attachments(message_id,file_id) values($1,$2)",
			[message, file],
		);
	}
	async download(req: IncomingMessage, message: string) {
		const result = await this.access.run(req, async (tx, user) => {
			const [row] = (
				await tx.query(
					`select m.channel_id,m.author_id,a.file_id,f.scope_id from chat_messages m join chat_attachments a on a.message_id=m.id join stored_objects f on f.id=a.file_id where m.id=$1 and ${visibleMessage("m")}`,
					[message],
				)
			).rows;
			if (!row) throw new NotFoundException();
			await this.access.authorize(tx, user, row.channel_id);
			return {
				id: row.file_id,
				key: await this.files.evidenceKey(
					tx,
					row.author_id,
					row.scope_id,
					row.file_id,
				),
			};
		});
		return this.files.signEvidence(result.id, result.key);
	}
	block(req: IncomingMessage, id: string, blocked: boolean) {
		return this.access.run(req, async (tx, user) => {
			if (!id.startsWith("dm:")) throw new ForbiddenException();
			await tx.query("select pg_advisory_xact_lock(hashtextextended($1,2))", [
				id,
			]);
			if (!(await this.access.rooms(tx, user, undefined, id)).has(id))
				throw new NotFoundException();
			await tx.query(
				"insert into chat_channels(id) values($1) on conflict do nothing",
				[id],
			);
			await tx.query(
				"insert into direct_blocks(channel_id,user_id,blocked) values($1,$2,$3) on conflict(channel_id,user_id) do update set blocked=$3",
				[id, user.id, blocked],
			);
			return { blocked };
		});
	}
	notices(req: IncomingMessage, id: string, page: ListWindow = {}) {
		return this.access.run(req, async (tx, user) => {
			if ((await this.access.authorize(tx, user, id)).kind !== "announcements")
				throw new ForbiddenException();
			const rows = (
				await tx.query(
					"select id,kind,created_at from learning_notices where scope_id=$1 and enrollment_id is null and ($2::uuid is null or (created_at,id)<(select created_at,id from learning_notices where id=$2)) order by created_at desc,id desc limit $3",
					[id.split(":")[1], page.after ?? null, page.take ?? 50],
				)
			).rows;
			return c.announcements.parse(
				rows.map((x) => ({
					id: x.id,
					kind: x.kind,
					at: x.created_at.toISOString(),
				})),
			);
		});
	}
}
