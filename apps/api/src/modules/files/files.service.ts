import type { review, upload } from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
} from "@nestjs/common";
import type { Request } from "express";
import type { z } from "zod";
import { DatabaseService, record, token } from "../../database.js";
import type { ListWindow } from "../../list-window.js";
import {
	AuthorizationService as Access,
	SessionService,
} from "../identity/identity.module.js";
import { R2 } from "./r2.js";
@Injectable()
export class FilesService {
	constructor(
		@Inject(DatabaseService) private readonly storage: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
		@Inject(R2) private readonly r2: R2,
	) {}
	private canAuthor(
		actor: Awaited<ReturnType<SessionService["current"]>>,
		scope: string,
	) {
		return (
			actor.staffAuthorized &&
			actor.grants.some(
				(g) => g.role === "admin" || (g.role === "lead" && g.scope === scope),
			)
		);
	}
	async list(
		req: Request,
		curriculum = false,
		page: ListWindow & {
			scope?: string;
			view?: "own" | "review" | "ready";
		} = {},
	) {
		const actor = await this.sessions.current(req);
		const admin = Access.permits(actor, "", "review");
		const scopes = actor.grants
			.filter(
				(g) =>
					g.role === "learner" || (actor.staffAuthorized && g.role === "lead"),
			)
			.map((g) => g.scope);
		const { rows } = await this.storage.db.pool.query(
			`select id,scope_id as scope,bytes,checksum,mime,state,attached_at is not null as attached,case when $3 and owner_id<>$1 and state='quarantine' then object_key end as "reviewKey" from stored_objects where ((owner_id=$1 and curriculum=$4 and (scope_id=any($2::uuid[]) or ($3 and curriculum))) or ($3 and state='quarantine' and owner_id<>$1)) and ($5::uuid is null or (created_at,id)<(select created_at,id from stored_objects where id=$5))
 and ($6::uuid is null or scope_id=$6) and ($7::text is null or ($7='review' and owner_id<>$1) or ($7='own' and owner_id=$1) or ($7='ready' and owner_id=$1 and state='ready'))
 order by created_at desc,id desc limit $8`,
			[
				actor.id,
				scopes,
				admin,
				curriculum,
				page.after ?? null,
				page.scope ?? null,
				page.view ?? null,
				page.take ?? 100,
			],
		);
		return {
			files: rows.map(({ reviewKey, ...file }) =>
				reviewKey ? { ...file, reviewKey } : file,
			),
		};
	}
	async initiate(req: Request, data: z.infer<typeof upload>) {
		const key = `private/${token()}`;
		return this.storage.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			if (data.curriculum) {
				if (
					!this.canAuthor(actor, data.scope) ||
					!(
						await tx.query(
							"select id from programs where id=$1 and archived_at is null for share",
							[data.scope],
						)
					).rowCount
				)
					throw new ForbiddenException();
			} else Access.require(actor, data.scope, "file");
			await tx.query("select pg_advisory_xact_lock(hashtext($1))", [actor.id]);
			const {
				rows: [used],
			} = await tx.query(
				"select coalesce(sum(bytes),0)::int as bytes from stored_objects where owner_id=$1 and state<>'deleting'",
				[actor.id],
			);
			const quota = Number(process.env.FILE_USER_BYTES || 250000000);
			if (
				!Number.isSafeInteger(quota) ||
				used.bytes + data.bytes > quota ||
				data.bytes > Number(process.env.FILE_MAX_BYTES || 25000000)
			)
				throw new ConflictException();
			const {
				rows: [row],
			} = await tx.query(
				"insert into stored_objects(owner_id,scope_id,object_key,mime,bytes,checksum,curriculum) values($1,$2,$3,$4,$5,$6,$7) returning id",
				[
					actor.id,
					data.scope,
					key,
					data.mime,
					data.bytes,
					data.checksum,
					!!data.curriculum,
				],
			);
			// Signing uses the configured local credentials. No upload or provider call happens in this transaction.
			const url = await this.r2.put(key, data.mime, data.bytes, data.checksum);
			return { id: row.id as string, url };
		});
	}
	private async owned(req: Request, id: string) {
		const actor = await this.sessions.current(req);
		const {
			rows: [file],
		} = await this.storage.db.pool.query(
			"select * from stored_objects where id=$1 and owner_id=$2",
			[id, actor.id],
		);
		if (!file) throw new ForbiddenException();
		if (file.curriculum) {
			if (!this.canAuthor(actor, file.scope_id)) throw new ForbiddenException();
		} else Access.require(actor, file.scope_id, "file");
		return file;
	}
	async complete(req: Request, id: string) {
		const file = await this.owned(req, id);
		if (file.state !== "pending") return { id, state: file.state };
		const head = await this.r2.head(file.object_key);
		const valid =
			head.ContentLength === file.bytes &&
			head.ContentType === file.mime &&
			head.Metadata?.sha256 === file.checksum;
		const {
			rows: [changed],
		} = await this.storage.db.pool.query(
			"update stored_objects set state=$2,revision=revision+1 where id=$1 and state='pending' returning state",
			[id, valid ? "quarantine" : "rejected"],
		);
		return { id, state: changed?.state ?? (await this.owned(req, id)).state };
	}
	async review(req: Request, id: string, data: z.infer<typeof review>) {
		return this.storage.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			Access.require(actor, "", "review");
			const {
				rows: [file],
			} = await tx.query(
				"select * from stored_objects where state='quarantine' and id=$1 for update",
				[id],
			);
			if (!file || file.owner_id === actor.id) throw new ForbiddenException();
			const state =
				data.approved &&
				file.checksum === data.checksum &&
				file.mime === data.verifiedMime
					? "ready"
					: "rejected";
			await tx.query(
				"update stored_objects set state=$2,reviewed_at=now(),revision=revision+1 where id=$1",
				[id, state],
			);
			await record(
				tx,
				actor.id,
				file.scope_id,
				String(req.id),
				"file-review",
				id,
				data.reason,
				{ from: "quarantine", to: state },
			);
			return { id, state };
		});
	}
	async evidenceKey(
		tx: Transaction,
		owner: string,
		scope: string,
		id: string,
	): Promise<string> {
		const [file] = (
			await tx.query(
				"select object_key from stored_objects where id=$1 and owner_id=$2 and scope_id=$3 and not curriculum and state='ready' and attached_at is not null and reviewed_at is not null",
				[id, owner, scope],
			)
		).rows;
		if (!file) throw new ForbiddenException();
		return file.object_key;
	}
	async signEvidence(id: string, key: string) {
		return { id, url: await this.r2.get(key) };
	}
	async attachEvidence(
		tx: Transaction,
		owner: string,
		scope: string,
		files: { id: string; type: string }[],
	) {
		if (!files.length) return;
		const result = await tx.query(
			`update stored_objects set attached_at=coalesce(attached_at,now())
		where owner_id=$1 and scope_id=$2 and not curriculum and state='ready' and reviewed_at is not null
		and id=any($3::uuid[]) returning id,mime`,
			[owner, scope, files.map((f) => f.id)],
		);
		if (
			files.some(
				(f) =>
					!result.rows.some(
						(row) =>
							row.id === f.id &&
							(f.type === "pdf"
								? row.mime === "application/pdf"
								: ["image/png", "image/jpeg", "image/webp"].includes(row.mime)),
					),
			)
		)
			throw new ForbiddenException();
	}
	async attach(req: Request, id: string) {
		const file = await this.owned(req, id);
		if (file.state !== "ready") throw new ConflictException();
		const changed = await this.storage.db.pool.query(
			"update stored_objects set attached_at=coalesce(attached_at,now()) where id=$1 and state='ready'",
			[id],
		);
		if (!changed.rowCount) throw new ConflictException();
		return { id };
	}
	async download(req: Request, id: string) {
		const file = await this.owned(req, id);
		if (file.state !== "ready") throw new ForbiddenException();
		return { id, url: await this.r2.get(file.object_key) };
	}
	async cleanup() {
		const { rows } = await this.storage.db.pool.query(
			"update stored_objects set state='deleting' where id in (select id from stored_objects where state in ('pending','rejected','deleting') and created_at<now()-interval '24 hours' and attached_at is null order by created_at,id limit 5 for update skip locked) returning object_key",
		);
		for (const row of rows) {
			await this.r2.remove(row.object_key);
			await this.storage.db.pool.query(
				"delete from stored_objects where object_key=$1 and state='deleting' and attached_at is null",
				[row.object_key],
			);
		}
		return rows.length;
	}
}
