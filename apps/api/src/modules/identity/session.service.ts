import type { IncomingMessage } from "node:http";
import type { Transaction } from "@dexta/pkg-db";
import {
	ForbiddenException,
	Inject,
	Injectable,
	UnauthorizedException,
} from "@nestjs/common";
import { createAuth } from "../../auth.js";
import { DatabaseService, hash } from "../../database.js";
import { localStaffFixture } from "./local-login.js";
export type Actor = {
	id: string;
	sessionId: string;
	email: string;
	name: string;
	verifiedMfa: boolean;
	staffAuthorized: boolean;
	enabledMfa: boolean;
	theme: string | null;
	locale: string;
	timezone: string;
	requiresMfa: boolean;
	grants: { id: string; scope: string; role: string; label: string }[];
};
@Injectable()
export class SessionService {
	constructor(
		@Inject(DatabaseService) private readonly store: DatabaseService,
	) {}
	private instance?: ReturnType<typeof createAuth>;
	get auth() {
		this.instance ??= createAuth(this.store.db);
		return this.instance;
	}
	verify(request: globalThis.Request, token: string) {
		return this.store.db.transaction(async (tx) => {
			const reply = await createAuth(this.store.db, tx).handler(request);
			if (!reply.ok) throw new UnauthorizedException();
			const claimed = await tx.query(
				"insert into used_email_proofs(digest) values($1) on conflict do nothing",
				[hash(token)],
			);
			if (!claimed.rowCount) throw new UnauthorizedException();
			return reply;
		});
	}
	async prove(cookie: string) {
		const active = await this.auth.api.getSession({
			headers: new Headers({ cookie }),
		});
		if (
			!active ||
			!("twoFactorEnabled" in active.user) ||
			!active.user.twoFactorEnabled
		)
			throw new ForbiddenException();
		await this.store.db.pool.query(
			"insert into mfa_proofs(session_id) values($1) on conflict do nothing",
			[active.session.id],
		);
	}
	async current(
		req: IncomingMessage,
		tx?: Transaction,
		onExpiry?: (time: number) => void,
	): Promise<Actor> {
		const cookie = req.headers.cookie;
		if (!cookie) throw new UnauthorizedException();
		const auth = tx ? createAuth(this.store.db, tx) : this.auth;
		const session = await auth.api.getSession({
			headers: new Headers({ cookie }),
		});
		if (!session?.user.emailVerified) throw new UnauthorizedException();
		const db = tx ?? this.store.db.pool;
		const {
			rows: [profile],
		} = await db.query(
			`select p.policy_version,p.theme,p.preferred_locale,p.timezone,m.session_id,u.two_factor_enabled,
			exists(select 1 from role_grants g join access_scopes a on g.scope_id=a.id where a.active and g.user_id=p.user_id and g.revoked_at is null and g.role<>'learner') as staff
			from profiles p join "user" u on u.id=p.user_id join session s on s.user_id=u.id and s.id=$2 and s.expires_at>now() left join mfa_proofs m on m.session_id=s.id where p.user_id=$1 and p.disabled_at is null`,
			[session.user.id, session.session.id],
		);
		if (!profile) throw new UnauthorizedException();
		onExpiry?.(session.session.expiresAt.getTime());
		const verifiedMfa = Boolean(
			profile.session_id && profile.two_factor_enabled,
		);
		const staffAuthorized =
			verifiedMfa ||
			(profile.staff &&
				localStaffFixture(
					process.env,
					req.socket.remoteAddress,
					req.headers,
					session.user,
					profile.policy_version,
					profile.two_factor_enabled,
				));
		const { rows: grants } = await db.query(
			`select g.id,g.scope_id as scope,g.role,s.label from role_grants g join access_scopes s on s.id=g.scope_id where s.active and g.user_id=$1 and g.revoked_at is null and g.suspended_at is null and (g.role='learner' or $2) and (g.role<>'learner' or not exists(select 1 from cohort_tracks ct join cohorts h on h.id=ct.cohort_id where ct.id=g.scope_id and h.state in ('cancelled','archived'))) order by g.created_at` +
				(tx ? " for share of g" : ""),
			[session.user.id, staffAuthorized],
		);
		return {
			id: session.user.id,
			sessionId: session.session.id,
			email: session.user.email,
			name: session.user.name,
			theme: profile.theme,
			locale: profile.preferred_locale,
			timezone: profile.timezone,
			requiresMfa: profile.staff && !staffAuthorized,
			staffAuthorized,
			enabledMfa: !!profile.two_factor_enabled,
			verifiedMfa,
			grants,
		};
	}
}
function permits(
	actor: Actor,
	scope: string,
	action:
		| "suspend-learner"
		| "manage"
		| "invite"
		| "file"
		| "review"
		| "workspace",
	role?: string,
) {
	return actor.grants.some((g) => {
		if (action === "suspend-learner")
			return (
				actor.staffAuthorized &&
				g.role === "lead" &&
				g.scope === scope &&
				role === "learner"
			);
		if (
			g.role === "admin" &&
			actor.staffAuthorized &&
			action !== "file" &&
			action !== "workspace"
		)
			return true;
		if (g.scope !== scope) return false;
		if (action === "workspace")
			return g.role === role && (role === "learner" || actor.staffAuthorized);
		if (action === "file") return g.role === "learner";
		return (
			action === "invite" &&
			actor.staffAuthorized &&
			g.role === "lead" &&
			role === "learner"
		);
	});
}
export const AuthorizationService = {
	permits,
	require(...args: Parameters<typeof permits>) {
		if (!permits(...args)) throw new ForbiddenException();
	},
};
