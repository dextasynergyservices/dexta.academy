import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import type { z } from "zod";
import { DatabaseService, hash, record } from "../../database.js";
import { requestId } from "../../operation.js";
import { SessionService } from "../identity/identity.module.js";

const versions = `select d.id,d.track_id as "trackId",d.kind,d.body->>'title' as title,d.revision,'draft' as state,'' as changelog,null::text as checksum,d.body from content_drafts d
union all select v.id,v.track_id,v.kind,m.body->>'title',v.version,case when v.retired_at is null then 'published' else 'retired' end,m.changelog,m.checksum,m.body from published_versions v join content_manifests m on m.id=v.id`;
type Context = { actor: string; program: string; track: string };
@Injectable()
export class ContentService {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	private run<T>(
		req: Request,
		key: { track: string } | { id: string },
		write: boolean,
		work: (tx: Transaction, ctx: Context) => Promise<T>,
	) {
		return this.db.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			const admin = actor.grants.some((g) => g.role === "admin");
			const scopes = actor.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || (!admin && !scopes.length))
				throw new ForbiddenException();
			const {
				rows: [track],
			} = await tx.query(
				`select t.id,p.id as program,p.archived_at is not null or t.archived_at is not null as archived from tracks t join programs p on t.program_id=p.id where t.id=${"track" in key ? "$1::uuid" : `(select "trackId" from (${versions}) entries where id=$1)`} and ($2 or p.id=any($3::uuid[])) ${write ? "for update of t" : ""}`,
				["track" in key ? key.track : key.id, admin, scopes],
			);
			if (!track) throw new NotFoundException();
			if (write && track.archived) throw new ConflictException();
			return work(tx, {
				actor: actor.id,
				program: track.program,
				track: track.id,
			});
		});
	}
	list(req: Request, query: z.infer<typeof c.versionQuery>) {
		return this.run(req, { track: query.trackId }, false, async (tx, ctx) => {
			const size = Number(query.size ?? 20);
			const { rows } = await tx.query(
				`select id,"trackId",kind,title,revision,state,changelog,checksum from (${versions}) entries where "trackId"=$1 and kind=$2 and ($3::uuid is null or id>$3) order by id limit $4`,
				[ctx.track, query.kind, query.after ?? null, size + 1],
			);
			return c.versionPage.parse({
				items: rows.slice(0, size),
				next: rows.length > size ? rows[size - 1].id : null,
			});
		});
	}
	private async one(tx: Transaction, ctx: Context, id: string) {
		const {
			rows: [row],
		} = await tx.query(
			`select * from (${versions}) entries where id=$1 and "trackId"=$2`,
			[id, ctx.track],
		);
		if (!row) throw new NotFoundException();
		return c.versionDetail.parse(row);
	}
	get(req: Request, id: string) {
		return this.run(req, { id }, false, (tx, ctx) => this.one(tx, ctx, id));
	}
	create(req: Request, data: z.infer<typeof c.draftInput>) {
		return this.run(req, { track: data.trackId }, true, async (tx, ctx) => {
			if (data.source) {
				const source = await this.one(tx, ctx, data.source);
				if (source.state === "draft" || source.kind !== data.body.kind)
					throw new ConflictException();
			}
			const {
				rows: [entry],
			} = await tx.query(
				"insert into content_drafts(track_id,kind,body,author,source) values($1,$2,$3,$4,$5) on conflict do nothing returning id",
				[ctx.track, data.body.kind, data.body, ctx.actor, data.source ?? null],
			);
			if (!entry) throw new ConflictException();
			await record(
				tx,
				ctx.actor,
				ctx.program,
				requestId(req),
				"create-draft",
				entry.id,
				"Start draft",
				{ source: data.source },
			);
			return this.one(tx, ctx, entry.id);
		});
	}
	edit(req: Request, id: string, data: z.infer<typeof c.draftEdit>) {
		return this.run(req, { id }, true, async (tx, ctx) => {
			const updated = await tx.query(
				"update content_drafts set body=$2,author=$3,revision=revision+1 where id=$1 and revision=$4 and kind=$5 and track_id=$6",
				[id, data.body, ctx.actor, data.revision, data.body.kind, ctx.track],
			);
			if (!updated.rowCount) throw new ConflictException();
			return this.one(tx, ctx, id);
		});
	}
	publish(req: Request, id: string, data: z.infer<typeof c.publishInput>) {
		return this.run(req, { id }, true, async (tx, ctx) => {
			const version = await this.one(tx, ctx, id);
			if (version.state !== "draft" || data.revision !== version.revision)
				throw new ConflictException();
			if (version.body.kind === "curriculum") {
				const files = [
					...new Set(
						version.body.courses.flatMap((course) =>
							course.modules.flatMap((module) =>
								module.lessons.flatMap((lesson) =>
									lesson.resources.flatMap((r) => (r.file ? [r.file] : [])),
								),
							),
						),
					),
				];
				if (files.length) {
					const linked = await tx.query(
						"update stored_objects set attached_at=coalesce(attached_at,now()) where id=any($1::uuid[]) and scope_id=$2 and curriculum and state='ready' and reviewed_at is not null",
						[files, ctx.program],
					);
					if (linked.rowCount !== files.length) throw new ConflictException();
				}
			}
			const digest = hash(JSON.stringify(version.body));
			const result = await tx.query(
				"insert into published_versions(id,track_id,kind,version) select $1,$2,$3,coalesce(max(version),0)+1 from published_versions where track_id=$2 and kind=$3 returning version",
				[id, ctx.track, version.kind],
			);
			await tx.query(
				"insert into content_manifests(id,body,checksum,changelog,author) values($1,$2,$3,$4,$5)",
				[id, version.body, digest, data.changelog, ctx.actor],
			);
			await tx.query("delete from content_drafts where id=$1", [id]);
			await record(
				tx,
				ctx.actor,
				ctx.program,
				requestId(req),
				"publish-content",
				id,
				data.changelog,
				{ checksum: digest, version: result.rows[0].version },
			);
			return this.one(tx, ctx, id);
		});
	}
	discard(req: Request, id: string, d: z.infer<typeof c.discardDraft>) {
		return this.run(req, { id }, true, async (tx, ctx) => {
			const removed = await tx.query(
				"delete from content_drafts where id=$1 and track_id=$2 and revision=$3",
				[id, ctx.track, d.revision],
			);
			if (!removed.rowCount) throw new ConflictException();
			await record(
				tx,
				ctx.actor,
				ctx.program,
				requestId(req),
				"discard-content-draft",
				id,
				d.reason,
				{ revision: d.revision },
			);
			return { id };
		});
	}
	retire(req: Request, id: string, reason: string) {
		return this.run(req, { id }, true, async (tx, ctx) => {
			const result = await tx.query(
				"update published_versions set retired_at=now() where id=$1 and track_id=$2 and retired_at is null",
				[id, ctx.track],
			);
			if (!result.rowCount) throw new ConflictException();
			await record(
				tx,
				ctx.actor,
				ctx.program,
				requestId(req),
				"retire-content",
				id,
				reason,
				{ state: "retired" },
			);
			return this.one(tx, ctx, id);
		});
	}
}
