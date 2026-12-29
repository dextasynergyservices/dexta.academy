import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import {
	type Database,
	schema,
	scopedOrm,
	type Transaction,
} from "@dexta/pkg-db";
import { ServiceUnavailableException } from "@nestjs/common";
import { betterAuth } from "better-auth";
import { authOptions, sessionCookieAttributes } from "./auth-options.js";
import { hash } from "./database.js";
import { enqueue } from "./modules/mail/mail.module.js";
export const origin = () => process.env.WEB_ORIGIN || "http://localhost:5173";
export function createAuth(db: Database, tx?: Transaction) {
	const secret = process.env.BETTER_AUTH_SECRET;
	if (!secret || secret.length < 32) throw new ServiceUnavailableException();
	const notify = (kind: "verify" | "reset", email: string, token: string) => {
		const link =
			origin() +
			(kind === "verify" ? "/login#verify=" : "/reset#token=") +
			encodeURIComponent(token);
		const queue = (client: Transaction) =>
			enqueue(client, kind, email, link, hash(token));
		return tx ? queue(tx) : db.transaction(queue);
	};
	const baseURL = process.env.BETTER_AUTH_URL || "http://localhost:3000";
	return betterAuth({
		...authOptions,
		advanced: {
			...authOptions.advanced,
			defaultCookieAttributes: sessionCookieAttributes(origin(), baseURL),
		},
		secret,
		baseURL,
		trustedOrigins: [origin()],
		database: drizzleAdapter(tx ? scopedOrm(tx) : db.orm, {
			provider: "pg",
			schema,
		}),
		logger: { disabled: true },
		databaseHooks: {
			session: {
				create: {
					async before(session) {
						const active = await (tx ?? db.pool).query(
							"select 1 from profiles where user_id=$1 and disabled_at is null",
							[session.userId],
						);
						if (!active.rowCount) return false;
					},
				},
			},
		},
		emailAndPassword: {
			enabled: true,
			requireEmailVerification: true,
			autoSignIn: false,
			minPasswordLength: 12,
			revokeSessionsOnPasswordReset: true,
			sendResetPassword: ({ user, token }) =>
				notify("reset", user.email, token),
		},
		emailVerification: {
			sendOnSignUp: true,
			expiresIn: 3600,
			sendVerificationEmail: ({ user, token }) =>
				notify("verify", user.email, token),
		},
	});
}
