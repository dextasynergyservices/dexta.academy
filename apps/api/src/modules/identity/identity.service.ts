import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	UnprocessableEntityException,
} from "@nestjs/common";
import type { Request } from "express";
import type { z } from "zod";
import { createAuth, origin } from "../../auth.js";
import { DatabaseService, hash, record, token } from "../../database.js";
import { requestId } from "../../operation.js";
import { sortedPage } from "../../sorted-page.js";
import { reserveEnrollment, syncEnrollment } from "../enrollments/index.js";
import { enqueue } from "../mail/mail.module.js";
import { searchPeople } from "./people.js";
import { confirmSelection, previewSelection } from "./selection.js";
import {
	AuthorizationService as Access,
	type Actor,
	SessionService,
} from "./session.service.js";
import { Turnstile } from "./turnstile.js";

type Invite = z.infer<typeof c.invitation>;
export function validZone(zone: string) {
	try {
		new Intl.DateTimeFormat("en", { timeZone: zone });
	} catch {
		throw new UnprocessableEntityException();
	}
}
function validScope(kind: string, role: string) {
	if (role === "admin") return kind === "platform";
	if (role === "talent") return kind === "talent";
	if (role === "learner") return kind === "cohort-track";
	return !["platform", "talent"].includes(kind);
}
async function allowed(
	tx: Transaction,
	actor: Actor,
	scope: string,
	role: string,
) {
	Access.require(actor, scope, "invite", role);
	const {
		rows: [row],
	} = await tx.query("select kind from access_scopes where id=$1 and active", [
		scope,
	]);
	if (!row || !validScope(row.kind, role)) throw new ForbiddenException();
}
async function duplicate(
	tx: Transaction,
	email: string,
	scope: string,
	role: string,
) {
	return !!(
		await tx.query(
			`select 1 from invitations where email=$1 and scope_id=$2 and role=$3 and revoked_at is null and accepted_at is null and expires_at>now()
 union all select 1 from role_grants g join "user" u on u.id=g.user_id where u.email=$1 and g.scope_id=$2 and g.role=$3 and g.revoked_at is null`,
			[email, scope, role],
		)
	).rowCount;
}
@Injectable()
export class IdentityService {
	update(req: Request, data: z.infer<typeof c.settings>) {
		validZone(data.timezone);
		return this.run(req, async (tx, actor) => {
			await tx.query(
				"update profiles set preferred_locale=$1,timezone=$2,theme=coalesce($4,theme),revision=revision+1 where user_id=$3",
				[data.locale, data.timezone, actor.id, data.theme],
			);
			return { ok: true };
		});
	}
	constructor(
		@Inject(DatabaseService) private readonly storage: DatabaseService,
		@Inject(SessionService) readonly sessions: SessionService,
		@Inject(Turnstile) private readonly challenge: Turnstile,
	) {}
	run<T>(req: Request, work: (tx: Transaction, actor: Actor) => Promise<T>) {
		return this.storage.db.transaction(async (tx) => {
			const actor = await this.sessions.current(req, tx);
			const programs = actor.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			if (!programs.length) return work(tx, actor);
			const { rows } = await tx.query(
				`select o.id,o.id as scope,'lead' as role,s.label from cohort_tracks o join cohorts c on c.id=o.cohort_id join access_scopes s on s.id=o.id where c.program_id=any($1::uuid[]) and c.state in ('scheduled','active') and s.active and not(o.id=any($1::uuid[]))`,
				[programs],
			);
			return work(tx, { ...actor, grants: [...actor.grants, ...rows] });
		});
	}
	activity(req: Request) {
		return this.run(req, async (tx, actor) => {
			const admin = Access.permits(actor, "", "manage");
			const programs = actor.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || (!admin && !programs.length))
				throw new ForbiddenException();
			const { rows } = await tx.query(
				`select action,created_at from audit_events where ($1 or scope_id=any($2::uuid[])) and action=any($3::text[]) order by created_at desc,action limit 3`,
				[admin, programs, c.workspaceActivity.element.shape.action.options],
			);
			return c.workspaceActivity.parse(
				rows.map((row) => ({
					action: row.action,
					at: row.created_at.toISOString(),
				})),
			);
		});
	}
	people(req: Request, query: z.infer<typeof c.peopleQuery>) {
		return this.run(req, (tx, actor) => searchPeople(tx, actor, query));
	}
	previewEnrollment(
		req: Request,
		query: z.infer<typeof c.enrollmentPreviewQuery>,
	) {
		return this.run(req, (tx, actor) => previewSelection(tx, actor, query));
	}
	confirmEnrollment(req: Request, data: z.infer<typeof c.bulkEnrollment>) {
		return this.run(req, (tx, actor) =>
			confirmSelection(tx, actor, data, requestId(req)),
		);
	}
	directory(req: Request, query: z.infer<typeof c.directoryQuery>) {
		return this.run(req, async (tx, actor) => {
			const admin = Access.permits(actor, "", "manage");
			const assigned = actor.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || (!admin && !assigned.length))
				throw new ForbiddenException();
			const { rows: available } = await tx.query(
				"select id,label,kind from access_scopes where active and ($1 or id=any($2::uuid[])) order by label,id",
				[admin, assigned],
			);
			const scopes = available
				.map(({ id, label, kind }) => ({
					id,
					label,
					roles: c.roleName.options.filter(
						(role) =>
							Access.permits(actor, id, "invite", role) &&
							validScope(kind, role),
					),
				}))
				.filter((s) => s.roles.length);
			const size = Number(query.size ?? 20);
			const params = [
				available.map((s) => s.id),
				admin,
				query.after ?? null,
				size + 1,
				query.q ?? "",
				query.role ?? null,
			];
			const { rows } = await tx.query(
				sortedPage(
					query.kind === "invitations"
						? `select id,email,role,scope_id as scope,null as "memberId",case when accepted_at is not null then 'accepted' when revoked_at is not null then 'revoked' when expires_at<=now() then 'expired' else 'pending' end as state
from invitations where scope_id=any($1::uuid[]) and ($2 or role='learner') and strpos(lower(email),lower($5))>0 and ($6::text is null or role::text=$6)`
						: `select g.id,u.email,g.role,g.scope_id as scope,u.id as "memberId",case when p.disabled_at is not null then 'suspended' when g.suspended_at is not null then 'scopeSuspended' else 'active' end as state
from role_grants g join "user" u on g.user_id=u.id join profiles p on p.user_id=u.id where g.revoked_at is null and g.scope_id=any($1::uuid[]) and ($2 or g.role in ('learner','mentor','evaluator','lead')) and strpos(lower(u.email),lower($5))>0 and ($6::text is null or g.role::text=$6) and ($7::uuid is null or g.user_id=$7)`,
					query.sort,
					3,
					4,
				),
				query.kind === "invitations"
					? params
					: [...params, query.member ?? null],
			);
			return c.directory.parse({
				scopes,
				rows: rows.slice(0, size),
				next: rows.length > size ? rows[size - 1].id : null,
			});
		});
	}
	async preview(req: Request, csv: string) {
		const [header, ...lines] = csv.trim().split(/\r?\n/);
		if (header !== "email,role,scope" || !lines.length || lines.length > 100)
			throw new UnprocessableEntityException();
		return this.run(req, async (tx, actor) => {
			if (
				!actor.staffAuthorized ||
				!actor.grants.some((g) => g.role === "admin" || g.role === "lead")
			)
				throw new ForbiddenException();
			const seen = new Set<string>();
			const rows = [];
			for (const [i, line] of lines.entries()) {
				const parts = line.trim().toLowerCase().split(",");
				const [email = "", role = "", scope = ""] = parts;
				const key = parts.join(",");
				let valid =
					parts.length === 3 &&
					!seen.has(key) &&
					c.invitation
						.omit({ idempotencyKey: true })
						.safeParse({ email, scope, role }).success;
				if (valid) {
					try {
						await allowed(tx, actor, scope, role);
						valid =
							email !== actor.email.toLowerCase() &&
							!(await duplicate(tx, email, scope, role));
					} catch (error) {
						if (!(error instanceof ForbiddenException)) throw error;
						valid = false;
					}
				}
				seen.add(key);
				rows.push({ line: i + 2, email, role, scope, valid });
			}
			return { rows };
		});
	}
	invite(req: Request, data: Invite) {
		const { role, scope, idempotencyKey: key } = data;
		const email = data.email.toLowerCase();
		return this.run(req, async (tx, actor) => {
			if (email === actor.email.toLowerCase()) throw new ForbiddenException();
			await allowed(tx, actor, scope, role);
			await tx.query("select pg_advisory_xact_lock(hashtext($1))", [email]);
			const fingerprint = hash(JSON.stringify([email, scope, role]));
			const prior = (
				await tx.query(
					"select fingerprint,result_id from idempotency_keys where actor_id=$1 and key=$2",
					[actor.id, key],
				)
			).rows[0];
			if (prior) {
				if (prior.fingerprint !== fingerprint) throw new ConflictException();
				return { id: prior.result_id };
			}
			if (await duplicate(tx, email, scope, role))
				throw new ConflictException();
			await tx.query(
				"update invitations set revoked_at=now() where email=$1 and accepted_at is null and expires_at<=now() and revoked_at is null",
				[email],
			);
			const raw = token();
			const {
				rows: [invite],
			} = await tx.query(
				"insert into invitations(email,role,scope_id,token_hash,expires_at,created_by) values($1,$2,$3,$4,now()+interval '48 hours',$5) returning id",
				[email, role, scope, hash(raw), actor.id],
			);
			await tx.query(
				"insert into idempotency_keys(actor_id,key,fingerprint,result_id) values($1,$2,$3,$4)",
				[actor.id, key, fingerprint, invite.id],
			);
			await enqueue(
				tx,
				"invite",
				email,
				`${origin()}/invite#token=${raw}`,
				hash(raw),
			);
			await record(
				tx,
				actor.id,
				scope,
				requestId(req),
				"invite",
				invite.id,
				"Membership invitation",
				{ role },
			);
			return { id: invite.id };
		});
	}
	changeInvite(req: Request, id: string, resend: boolean) {
		return this.run(req, async (tx, actor) => {
			const {
				rows: [invite],
			} = await tx.query(
				"select * from invitations where id=$1 and accepted_at is null and revoked_at is null for update",
				[id],
			);
			if (!invite) throw new ConflictException();
			await allowed(tx, actor, invite.scope_id, invite.role);
			const raw = token();
			await tx.query(
				"update email_outbox set status='cancelled',sealed=null where event_key=$1 and status='pending'",
				[`v1:${invite.token_hash}`],
			);
			if (resend) {
				await tx.query(
					"update invitations set revision=revision+1,token_hash=$2,expires_at=now()+interval '48 hours' where id=$1",
					[id, hash(raw)],
				);
				await enqueue(
					tx,
					"invite",
					invite.email,
					`${origin()}/invite#token=${raw}`,
					hash(raw),
				);
			} else
				await tx.query(
					"update invitations set revision=revision+1,revoked_at=now() where id=$1",
					[id],
				);
			await record(
				tx,
				actor.id,
				invite.scope_id,
				requestId(req),
				resend ? "resend" : "revoke",
				id,
				"Invitation management",
				{ role: invite.role },
			);
			return { id };
		});
	}
	async accept(req: Request, data: z.infer<typeof c.claim>) {
		await this.challenge.check(data.challenge, "invite");
		validZone(data.timezone);
		const email = data.email.toLowerCase();
		return this.storage.db.transaction(async (tx) => {
			const {
				rows: [invite],
			} = await tx.query(
				"select i.* from invitations i join access_scopes s on s.id=i.scope_id where token_hash=$1 and email=$2 and revoked_at is null and accepted_at is null and expires_at>now() and s.active for update of i",
				[hash(data.token), email],
			);
			if (!invite) throw new ForbiddenException();
			await tx.query("select pg_advisory_xact_lock(hashtext($1))", [email]);
			const known = (
				await tx.query('select id from "user" where email=$1', [email])
			).rows[0];
			let userId: string;
			if (known) {
				const current = await this.sessions.current(req, tx);
				if (known.id === invite.created_by || known.id !== current.id)
					throw new ForbiddenException();
				userId = current.id;
			} else {
				if (!data.password) throw new UnprocessableEntityException();
				const result = await createAuth(this.storage.db, tx).api.signUpEmail({
					body: { email, password: data.password, name: data.name },
				});
				userId = result.user.id;
			}
			await tx.query(
				"insert into profiles(user_id,timezone,support_request,device_ready,policy_version) values($1,$2,$3,$4,$5) on conflict(user_id) do update set policy_version=excluded.policy_version,acknowledged_at=now(),device_ready=excluded.device_ready,revision=profiles.revision+1",
				[userId, data.timezone, data.support, data.deviceReady, data.policy],
			);
			if (invite.role === "learner")
				await reserveEnrollment(
					tx,
					invite.scope_id,
					userId,
					userId,
					requestId(req),
					"Invitation accepted",
					true,
				);
			await tx.query(
				"insert into role_grants(user_id,scope_id,role) values($1,$2,$3) on conflict do nothing",
				[userId, invite.scope_id, invite.role],
			);
			await tx.query(
				"update invitations set accepted_at=now(),accepted_by=$2,revision=revision+1 where id=$1",
				[invite.id, userId],
			);
			await record(
				tx,
				userId,
				invite.scope_id,
				requestId(req),
				"accept",
				invite.id,
				"Policy v1 acknowledged",
				{ role: invite.role },
			);
			return { ok: true };
		});
	}
	grant(req: Request, data: z.infer<typeof c.change>) {
		return this.run(req, async (tx, actor) => {
			Access.require(actor, data.scope, "manage");
			if (data.userId === actor.id) throw new ForbiddenException();
			await allowed(tx, actor, data.scope, data.role);
			if (data.role === "learner")
				await reserveEnrollment(
					tx,
					data.scope,
					data.userId,
					actor.id,
					requestId(req),
					data.reason,
					true,
				);
			const {
				rows: [added],
			} = await tx.query(
				'insert into role_grants(user_id,scope_id,role) select u.id,$2,$3 from "user" u join profiles p on p.user_id=u.id where u.id=$1 and u.email_verified and p.disabled_at is null on conflict do nothing returning id',
				[data.userId, data.scope, data.role],
			);
			if (!added) throw new ConflictException();
			await record(
				tx,
				actor.id,
				data.scope,
				requestId(req),
				"grant",
				added.id,
				data.reason,
				{ role: data.role, user: data.userId },
			);
			return { id: added.id };
		});
	}
	suspendLearner(req: Request, id: string, reason: string) {
		return this.run(req, async (tx, actor) => {
			const assigned = actor.grants
				.filter((g) => g.role === "lead")
				.map((g) => g.scope);
			if (!actor.staffAuthorized || !assigned.length)
				throw new ForbiddenException();
			const {
				rows: [grant],
			} = await tx.query(
				`select g.scope_id,g.user_id,g.role,g.suspended_at from role_grants g join access_scopes s on s.id=g.scope_id
where g.id=$1 and g.scope_id=any($2::uuid[]) and g.user_id<>$3 and g.role='learner' and g.revoked_at is null and s.kind='cohort-track' and s.active for update of g`,
				[id, assigned, actor.id],
			);
			if (!grant) throw new ForbiddenException();
			Access.require(actor, grant.scope_id, "suspend-learner", grant.role);
			if (grant.suspended_at) return { id };
			await tx.query(
				"update role_grants set suspended_at=now(),revision=revision+1 where id=$1",
				[id],
			);
			await syncEnrollment(tx, grant.user_id, grant.scope_id, "suspended");
			await record(
				tx,
				actor.id,
				grant.scope_id,
				requestId(req),
				"suspend-learner",
				id,
				reason,
				{
					user: grant.user_id,
					role: grant.role,
					from: "active",
					to: "suspended",
				},
			);
			return { id };
		});
	}
	restrict(req: Request, id: string, reason: string, suspend: boolean) {
		return this.run(req, async (tx, actor) => {
			Access.require(actor, "", "manage");
			const row = suspend
				? (
						await tx.query(
							"update profiles set disabled_at=now(),revision=revision+1 where user_id=$1 and user_id<>$2 and disabled_at is null returning user_id",
							[id, actor.id],
						)
					).rows[0]
				: (
						await tx.query(
							"update role_grants set revoked_at=now(),revision=revision+1 where id=$1 and revoked_at is null returning scope_id,user_id,role",
							[id],
						)
					).rows[0];
			if (!row) throw new ConflictException();
			if (suspend) await tx.query("delete from session where user_id=$1", [id]);
			else if (row.role === "learner")
				await syncEnrollment(tx, row.user_id, row.scope_id, "withdrawn");
			await record(
				tx,
				actor.id,
				row.scope_id ?? null,
				requestId(req),
				suspend ? "suspend" : "revoke-grant",
				id,
				reason,
				{ role: row.role, user: row.user_id },
			);
			return { id };
		});
	}
}
