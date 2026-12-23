import type { IncomingHttpHeaders } from "node:http";
import { seedUsers } from "@dexta/pkg-db";

// Only the six additional synthetic learners enabled by the local collaboration demo.
const demoLearners = new Set(
	[0, 1, 4, 5, 8, 9].map((n) => `phase3-${n}@example.invalid`),
);
const hosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const peers = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

// Only synthetic logins from a directly connected local browser may omit Siteverify.
export function localPasswordLogin(
	env: NodeJS.ProcessEnv,
	peer: string | undefined,
	headers: IncomingHttpHeaders,
	email: unknown,
) {
	if (
		env.NODE_ENV !== "development" ||
		env.TURNSTILE_SECRET_KEY ||
		!peer ||
		!peers.has(peer) ||
		Object.keys(headers).some(
			(key) => key === "forwarded" || key.startsWith("x-forwarded-"),
		) ||
		typeof email !== "string" ||
		(!demoLearners.has(email.toLowerCase()) &&
			!seedUsers.some((user) => user.email === email.toLowerCase()))
	)
		return false;
	try {
		const db = new URL(env.DATABASE_URL ?? "");
		const web = new URL(env.WEB_ORIGIN ?? "");
		const api = new URL(env.BETTER_AUTH_URL ?? "");
		return (
			hosts.has(db.hostname) &&
			["postgres:", "postgresql:"].includes(db.protocol) &&
			db.pathname === "/dexta" &&
			!db.search &&
			hosts.has(web.hostname) &&
			hosts.has(api.hostname) &&
			headers.host === api.host &&
			headers.origin === web.origin
		);
	} catch {
		return false;
	}
}
export function localStaffFixture(
	env: NodeJS.ProcessEnv,
	peer: string | undefined,
	headers: IncomingHttpHeaders,
	user: { id: string; email: string },
	policyVersion: string,
	enabledMfa: boolean,
) {
	return (
		policyVersion === "fixture" &&
		enabledMfa === false &&
		(!env.DEV_REQUIRE_SEED_MFA || env.DEV_REQUIRE_SEED_MFA === "false") &&
		localPasswordLogin(env, peer, headers, user.email) &&
		seedUsers.some(
			(f) => f.role !== "learner" && f.email === user.email && f.id === user.id,
		)
	);
}
