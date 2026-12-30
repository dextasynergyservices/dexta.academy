import { renderMail } from "@dexta/pkg-email";
import { afterEach, describe, expect, it, vi } from "vitest";
import { origin } from "./auth.js";
import { R2 } from "./modules/files/r2.js";
import {
	localStaffFixture,
	passwordLoginMode,
} from "./modules/identity/local-login.js";
import { Turnstile } from "./modules/identity/turnstile.js";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});
describe("provider boundaries", () => {
	it("limits challenge-free fixture login to direct local development", () => {
		const env = {
			NODE_ENV: "development",
			DATABASE_URL: "postgresql://127.0.0.1/dexta",
			BETTER_AUTH_URL: "http://localhost:3000",
			WEB_ORIGIN: "http://localhost:5173",
		};
		const headers = { host: "localhost:3000", origin: env.WEB_ORIGIN };
		const allowed = (
			changes: NodeJS.ProcessEnv = {},
			peer = "::1",
			extra = {},
			email = "learner@example.invalid",
		) =>
			passwordLoginMode(
				{ ...env, ...changes },
				peer,
				{ ...headers, ...extra },
				email,
			) === "fixture";
		expect(passwordLoginMode(env, "::1", headers, "typo@example.invalid")).toBe(
			"reject",
		);
		expect(
			passwordLoginMode(
				{ ...env, NODE_ENV: "production" },
				"::1",
				headers,
				"typo@example.invalid",
			),
		).toBe("challenge");
		expect(allowed()).toBe(true);
		for (const n of [0, 1, 4, 5, 8, 9]) {
			const email = `phase3-${n}@example.invalid`;
			expect(allowed({}, "::1", {}, email)).toBe(true);
			expect(allowed({ NODE_ENV: "production" }, "::1", {}, email)).toBe(false);
		}
		expect(allowed({}, "::1", {}, "phase3-12@example.invalid")).toBe(false);
		for (const change of [
			{ NODE_ENV: "production" },
			{ NODE_ENV: "test" },
			{ NODE_ENV: undefined },
			{ TURNSTILE_SECRET_KEY: "configured" },
			{ DATABASE_URL: "postgresql://remote.invalid/dexta" },
			{ DATABASE_URL: "postgresql://localhost/dexta?host=remote.invalid" },
			{ WEB_ORIGIN: "https://remote.invalid" },
			{ BETTER_AUTH_URL: "https://remote.invalid" },
		])
			expect(allowed(change)).toBe(false);
		expect(allowed({}, "192.0.2.1")).toBe(false);
		expect(allowed({}, "::1", { "x-forwarded-for": "127.0.0.1" })).toBe(false);
		expect(allowed({}, "::1", {}, "other@example.invalid")).toBe(false);
	});
	it("only skips enrollment for the exact unenrolled local staff fixtures", () => {
		const env = {
			NODE_ENV: "development",
			DATABASE_URL: "postgresql://127.0.0.1/dexta",
			BETTER_AUTH_URL: "http://localhost:3000",
			WEB_ORIGIN: "http://localhost:5173",
		};
		const headers = { host: "localhost:3000", origin: env.WEB_ORIGIN };
		const admin = {
			id: "00000000-0000-4000-8000-000000000015",
			email: "admin@example.invalid",
		};
		const allow = (
			user = admin,
			changes: NodeJS.ProcessEnv = {},
			policy = "fixture",
			enabled = false,
		) =>
			localStaffFixture(
				{ ...env, ...changes },
				"::1",
				headers,
				user,
				policy,
				enabled,
			);
		expect(allow()).toBe(true);
		expect(allow({ ...admin, id: "other" })).toBe(false);
		expect(allow({ ...admin, email: "mentor@example.invalid" })).toBe(false);
		expect(
			allow({
				id: "00000000-0000-4000-8000-000000000011",
				email: "learner@example.invalid",
			}),
		).toBe(false);
		expect(allow(admin, {}, "v1")).toBe(false);
		expect(allow(admin, {}, "fixture", true)).toBe(false);
		for (const change of [
			{ NODE_ENV: "production" },
			{ NODE_ENV: "test" },
			{ DEV_REQUIRE_SEED_MFA: "true" },
			{ DATABASE_URL: "postgresql://remote.invalid/dexta" },
		])
			expect(allow(admin, change)).toBe(false);
	});
	it("requires a successful challenge for the exact hostname and action and refuses replay", async () => {
		vi.stubEnv("TURNSTILE_SECRET_KEY", "synthetic");
		const challenge = new Turnstile();
		const valid = {
			success: true,
			hostname: new URL(origin()).hostname,
			action: "invite",
		};
		const site = vi.fn();
		vi.stubGlobal("fetch", site);
		for (const invalid of [
			{ ...valid, action: "other" },
			{ ...valid, hostname: "other.invalid" },
			{ success: false, "error-codes": ["timeout-or-duplicate"] },
		]) {
			site.mockResolvedValueOnce(Response.json(invalid));
			await expect(challenge.check("fixture", "invite")).rejects.toThrow();
		}
		site.mockResolvedValueOnce(Response.json(valid));
		await challenge.check("fresh", "invite");
		site.mockRejectedValueOnce(new Error("offline"));
		await expect(challenge.check("fixture", "invite")).rejects.toThrow();
	});
	it("binds signed PUT and GET requests to private keys without a network call", async () => {
		vi.stubEnv("R2_ACCOUNT_ID", "a".repeat(32));
		vi.stubEnv("R2_BUCKET", "synthetic");
		vi.stubEnv("R2_ACCESS_KEY_ID", "fixture");
		vi.stubEnv("R2_SECRET_ACCESS_KEY", "synthetic-secret");
		const r2 = new R2();
		try {
			const put = new URL(
				await r2.put("private/fixture", "application/pdf", 30, "a".repeat(64)),
			);
			const headers = put.searchParams.get("X-Amz-SignedHeaders")?.split(";");
			for (const header of [
				"if-none-match",
				"content-length",
				"content-type",
				"x-amz-meta-sha256",
			])
				expect(headers).toContain(header);
			expect(put.searchParams.get("X-Amz-Expires")).toBe("300");
			const get = new URL(await r2.get("private/fixture"));
			expect(get.searchParams.get("X-Amz-Expires")).toBe("60");
			expect(get.searchParams.get("response-content-disposition")).toBe(
				"attachment",
			);
		} finally {
			r2.onModuleDestroy();
		}
	});
	it("renders only the unread count and secure destination in a daily digest", async () => {
		const preview = await renderMail(
			"digest",
			"de",
			"https://example.invalid/app/home#notifications",
			false,
			7,
		);
		expect(preview.text).toContain("Unread updates in your daily summary · 7");
		expect(preview.html).toContain('lang="en"');
	});
	it("renders every version-one email with a safe app link", async () => {
		for (const kind of [
			"invite",
			"reset",
			"verify",
			"feedback",
			"deadline",
			"digest",
			"critical",
		] as const) {
			const mail = await renderMail(
				kind,
				"en",
				"https://example.invalid/login",
			);
			expect(mail.html).toContain("https://example.invalid/login");
			expect(mail.subject).not.toMatch(/grade|score/i);
			const french = await renderMail(
				kind,
				"fr",
				"https://example.invalid/login",
				true,
			);
			expect(french.subject).not.toEqual(mail.subject);
			expect(french.html).toContain('lang="fr"');
			expect(french.text).toContain("https://example.invalid/login");
		}
	});
});
