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
import { DatabaseService, record } from "../../database.js";
import { requestId } from "../../operation.js";
import { sortedPage } from "../../sorted-page.js";
import { SessionService } from "../identity/identity.module.js";

type Access = { actor: string; admin: boolean; programs: string[] };
type Kind = "program" | "track";
type Create = z.infer<typeof c.programInput> | z.infer<typeof c.trackInput>;
type Edit =
	| z.infer<typeof c.programEdit>
	| z.infer<typeof c.trackEdit>
	| z.infer<typeof c.archiveInput>;
type Filter = z.infer<typeof c.catalogueQuery> & { programId?: string };

const select = {
	program: `select p.id,p.code,p.name,p.description,p.revision,p.archived_at is not null as archived,
p.duration_days as "durationDays",null as "programId",array[]::text[] as competencies,(select count(*)::int from tracks where program_id=p.id) as "trackCount",null as "activeVersion"
from programs p`,
	track: `select p.id,p.code,p.name,p.description,p.revision,p.archived_at is not null or owner.archived_at is not null as archived,
p.program_id as "programId",p.competencies,0 as "trackCount",owner.duration_days as "durationDays", latest.label as "activeVersion",
 coalesce((select sum(jsonb_array_length(course->'modules'))::int from jsonb_array_elements(latest.body->'courses') course),0) as "moduleCount",
 (select count(distinct e.user_id)::int from cohort_tracks o join cohorts h on h.id=o.cohort_id join enrollments e on e.scope_id=o.id where o.track_id=p.id and h.state='active' and e.state='active') as "learnerCount"
from tracks p join programs owner on owner.id=p.program_id
left join lateral (select 'v'||v.version as label,m.body from published_versions v join content_manifests m on m.id=v.id where v.track_id=p.id and v.kind='curriculum' and v.retired_at is null order by v.version desc limit 1) latest on true`,
};

@Injectable()
export class ProgramsService {
	constructor(
		@Inject(DatabaseService) private readonly storage: DatabaseService,
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	private async run<T>(
		req: Request,
		work: (tx: Transaction, access: Access) => Promise<T>,
	) {
		return this.storage.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			if (!actor.staffAuthorized) throw new ForbiddenException();
			const admin = actor.grants.some((g) => g.role === "admin");
			const programs = actor.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			if (!admin && !programs.length) throw new ForbiddenException();
			return work(tx, { actor: actor.id, admin, programs });
		});
	}
	private async parent(
		tx: Transaction,
		access: Access,
		id: string,
		write = false,
	) {
		if (!access.admin && !access.programs.includes(id))
			throw new NotFoundException();
		const {
			rows: [row],
		} = await tx.query(
			"select archived_at from programs where id=$1" +
				(write ? " for update" : ""),
			[id],
		);
		if (!row) throw new NotFoundException();
		if (write && row.archived_at) throw new ConflictException();
		return !row.archived_at;
	}
	list(req: Request, kind: Kind, filter: Filter) {
		return this.run(req, async (tx, a) => {
			const canCreate = filter.programId
				? await this.parent(tx, a, filter.programId)
				: a.admin;
			const size = Number(filter.size ?? 20);
			const { rows } = await tx.query(
				sortedPage(
					`${select[kind]} where ${kind === "program" ? "($1::uuid is null and ($2::boolean or p.id=any($3::uuid[])))" : "p.program_id=$1::uuid and ($2::boolean or p.program_id=any($3::uuid[]))"}
and strpos(lower(p.code||' '||p.name),lower($5))>0
and ($6='all' or ($6='archived')=(p.archived_at is not null ${kind === "track" ? "or owner.archived_at is not null" : ""}))`,
					filter.sort,
					4,
					7,
				),
				[
					filter.programId ?? null,
					a.admin,
					a.programs,
					filter.after ?? null,
					filter.q ?? "",
					filter.status ?? "all",
					size + 1,
				],
			);
			return c.cataloguePage.parse({
				items: rows.slice(0, size),
				next: rows.length > size ? rows[size - 1].id : null,
				canCreate,
			});
		});
	}
	private async one(tx: Transaction, a: Access, kind: Kind, id: string) {
		const {
			rows: [item],
		} = await tx.query(
			`${select[kind]} where p.id=$1 and ($2::boolean or ${kind === "track" ? "p.program_id" : "p.id"}=any($3::uuid[]))`,
			[id, a.admin, a.programs],
		);
		if (!item) throw new NotFoundException();
		return c.catalogueItem.parse(item);
	}
	get(req: Request, kind: Kind, id: string) {
		return this.run(req, (tx, a) => this.one(tx, a, kind, id));
	}
	create(req: Request, data: Create) {
		return this.run(req, async (tx, a) => {
			const track = "programId" in data;
			let scope: string;
			if (track) {
				scope = data.programId;
				await this.parent(tx, a, scope, true);
			} else {
				if (!a.admin) throw new ForbiddenException();
				const result = await tx.query(
					"insert into access_scopes(id,kind,label) values(gen_random_uuid(),'program',$1) returning id",
					[data.name],
				);
				scope = result.rows[0].id;
			}
			const {
				rows: [item],
			} = await tx.query(
				track
					? "insert into tracks(program_id,code,name,description,competencies) values($1,$2,$3,$4,$5) on conflict do nothing returning id"
					: "insert into programs(id,code,name,description,duration_days) values($1,$2,$3,$4,$5) on conflict do nothing returning id",
				[
					scope,
					data.code,
					data.name,
					data.description,
					track ? data.competencies : (data.durationDays ?? 30),
				],
			);
			if (!item) throw new ConflictException();
			const kind = track ? "track" : "program";
			await record(
				tx,
				a.actor,
				scope,
				requestId(req),
				`${kind}-create`,
				item.id,
				"Catalogue creation",
				{ code: data.code },
			);
			return this.one(tx, a, kind, item.id);
		});
	}
	change(req: Request, kind: Kind, id: string, data: Edit) {
		return this.run(req, async (tx, a) => {
			const before = await this.one(tx, a, kind, id);
			const scope = before.programId ?? id;
			await this.parent(tx, a, scope, true);
			const archive = "reason" in data;
			const values = archive
				? []
				: [
						data.name,
						data.description,
						"competencies" in data
							? data.competencies
							: (data.durationDays ?? before.durationDays),
					];
			const update = archive
				? "archived_at=now()"
				: "name=$3,description=$4" +
					(kind === "track" ? ",competencies=$5" : ",duration_days=$5");
			const result = await tx.query(
				`update ${kind === "track" ? "tracks" : "programs"} set revision=revision+1,${update} where id=$1 and revision=$2 and archived_at is null`,
				[id, data.revision, ...values],
			);
			if (!result.rowCount) throw new ConflictException();
			if (kind === "program" && !archive)
				await tx.query("update access_scopes set label=$2 where id=$1", [
					scope,
					data.name,
				]);
			await record(
				tx,
				a.actor,
				scope,
				requestId(req),
				kind + (archive ? "-archive" : "-edit"),
				id,
				archive ? data.reason : "Catalogue edit",
				{ revision: data.revision + 1 },
			);
			return this.one(tx, a, kind, id);
		});
	}
}
