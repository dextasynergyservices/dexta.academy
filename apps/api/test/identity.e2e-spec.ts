import { FilesService } from "../src/modules/files/files.service.js";
import { randomUUID, createHmac, randomBytes } from "node:crypto";
import request from "supertest";
import { vi } from "vitest";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { R2 } from "../src/modules/files/r2.js";
import { createApp } from "../src/bootstrap.js";
import { DatabaseService, hash, token } from "../src/database.js";
import { MailService } from "../src/modules/mail/mail.module.js";
import { Turnstile } from "../src/modules/identity/turnstile.js";
import { SessionService } from "../src/modules/identity/session.service.js";
import { origin } from "../src/auth.js";
const local = process.env.DATABASE_URL && new URL(process.env.DATABASE_URL);
const isolated =
	local &&
	local.hostname === "127.0.0.1" &&
	local.pathname === "/dexta_test" &&
	!local.search &&
	process.env.NODE_ENV === "test";
describe.runIf(!!isolated)("Isolated identity workflow", () => {
	it("claims an invitation atomically, verifies, signs in and revokes scoped access", async () => {
		const app = await createApp();
		await app.init();
		const { pool } = app.get(DatabaseService).db;
		const email = `${randomUUID()}@example.invalid`;
		const raw = token();
		const scope = "00000000-0000-4000-8000-000000000001";
		const creator = "00000000-0000-4000-8000-000000000015";
		const agent = request.agent(app.getHttpServer());
		const post = (path: string) => agent.post(path).set("Origin", origin());
		const claim = {
			email,
			name: "Synthetic Learner",
			password: token(),
			timezone: "Africa/Lagos",
			deviceReady: true,
			policy: "v1",
			token: raw,
			challenge: "test",
		};
		const mail = app.get(MailService);
		const sent = new Map<string, string>();
		const delivery = vi
			.spyOn(mail, "deliver")
			.mockImplementation(async (to, kind, _locale, link, id) => {
				sent.set(to + kind, link);
				return id;
			});
		vi.spyOn(app.get(Turnstile), "check").mockResolvedValue();
		try {
			await pool.query(
				"insert into invitations(email,role,scope_id,token_hash,expires_at,created_by) values($1,'learner',$2,$3,now()+interval '1 hour',$4)",
				[email, scope, hash(raw), creator],
			);
			await post("/api/auth/sign-up/email").send({}).expect(404);
			// Public signup and other unknown routes share the same bounded bucket.
			for (let n = 1; n < 10; n++)
				await post("/api/auth/unknown").send({}).expect(404);
			await post("/api/auth/unknown").send({}).expect(429);
			await pool.query(
				"update invitations set expires_at=now()-interval '1 minute' where token_hash=$1",
				[hash(raw)],
			);
			await post("/api/v1/invitations/accept").send(claim).expect(403);
			await pool.query(
				"update invitations set expires_at=now()+interval '1 hour' where token_hash=$1",
				[hash(raw)],
			);
			await post("/api/v1/invitations/accept")
				.send({ ...claim, email: "other@example.invalid" })
				.expect(403);
			await post("/api/v1/invitations/accept").send(claim).expect(200);
			await post("/api/v1/invitations/accept").send(claim).expect(403);
			for (let i = 0; i < 20 && (await mail.dispatch()); i++) {}
			const verify = new URL(sent.get(`${email}verify`) as string);
			await post("/api/auth/verify-email")
				.send({
					token: new URLSearchParams(verify.hash.slice(1)).get("verify"),
				})
				.expect(200);
			await post("/api/auth/verify-email")
				.send({
					token: new URLSearchParams(verify.hash.slice(1)).get("verify"),
				})
				.expect(401);
			await post("/api/auth/sign-in/email")
				.send({ email, password: claim.password, challenge: "test" })
				.expect(200);
			const me = await agent.get("/api/v1/me").expect(200);
			expect(me.body.grants).toMatchObject([{ scope, role: "learner" }]);
			await agent.get("/api/v1/access?kind=invitations").expect(403);
			await agent
				.patch("/api/v1/me")
				.set("Origin", origin())
				.send({ theme: "dark", locale: "en", timezone: "Africa/Lagos" })
				.expect(200);
			expect((await agent.get("/api/v1/me").expect(200)).body.theme).toBe(
				"dark",
			);
			const r2 = app.get(R2);
			vi.spyOn(r2, "put").mockResolvedValue("https://objects.invalid/test");
			const item = {
				scope,
				mime: "application/pdf",
				bytes: 25,
				checksum: hash("test"),
			};
			await post("/api/v1/files/initiate")
				.send({ ...item, scope: randomUUID() })
				.expect(403);
			await post("/api/v1/files/initiate")
				.send({ ...item, mime: "image/svg+xml" })
				.expect(422);
			await post("/api/v1/files/initiate")
				.send({ ...item, bytes: 25_000_001 })
				.expect(422);
			vi.stubEnv("FILE_USER_BYTES", "30");
			const file = await post("/api/v1/files/initiate").send(item).expect(200);
			await post("/api/v1/files/initiate").send(item).expect(409);
			vi.stubEnv("FILE_USER_BYTES", "250000000");
			const head = vi.spyOn(r2, "head").mockResolvedValue({
				$metadata: {},
				ContentLength: 25,
				ContentType: item.mime,
				Metadata: { sha256: item.checksum },
			});
			const resource = `/api/v1/files/${file.body.id}`;
			for (let i = 0; i < 2; i++)
				expect(
					(await post(`${resource}/complete`).send({}).expect(200)).body.state,
				).toBe("quarantine");
			await post(`${resource}/attach`).send({}).expect(409);
			await post(`${resource}/download-url`).send({}).expect(403);
			for (const mismatch of [
				{ ContentLength: item.bytes + 1 },
				{ ContentType: "text/html" },
				{ Metadata: { sha256: hash("different") } },
			]) {
				const pending = await post("/api/v1/files/initiate")
					.send(item)
					.expect(200);
				const path = `/api/v1/files/${pending.body.id}`;
				head.mockResolvedValueOnce({
					$metadata: {},
					ContentLength: item.bytes,
					ContentType: item.mime,
					Metadata: { sha256: item.checksum },
					...mismatch,
				});
				expect(
					(await post(`${path}/complete`).send({}).expect(200)).body.state,
				).toBe("rejected");
				await post(`${path}/attach`).send({}).expect(409);
				await post(`${path}/download-url`).send({}).expect(403);
			}
			const orphan = token(),
				attached = token();
			await pool.query(
				`insert into stored_objects(owner_id,scope_id,object_key,state,mime,bytes,checksum,created_at,reviewed_at,attached_at)
values($1,$2,$3,'pending',$5,25,$6,now()-interval '2 days',null,null),
($1,$2,$4,'ready',$5,25,$6,now()-interval '2 days',now(),now())`,
				[me.body.id, scope, orphan, attached, item.mime, item.checksum],
			);
			const remove = vi
				.spyOn(r2, "remove")
				.mockResolvedValue({ $metadata: {} });
			await app.get(FilesService).cleanup();
			expect(remove).toHaveBeenCalledWith(orphan);
			expect(remove).not.toHaveBeenCalledWith(attached);
			expect(
				(
					await pool.query(
						"select object_key from stored_objects where object_key in ($1,$2)",
						[orphan, attached],
					)
				).rows,
			).toEqual([{ object_key: attached }]);
			await post("/api/v1/roles/grants")
				.send({ role: "admin", scope, userId: me.body.id, reason: "denied" })
				.expect(403);
			await pool.query(
				"insert into role_grants(user_id,role,scope_id) values($1,'lead',$2)",
				[me.body.id, scope],
			);
			const invitation = {
				email: `${randomUUID()}@example.invalid`,
				scope,
				role: "learner",
				idempotencyKey: randomUUID(),
			};
			await post("/api/v1/invitations").send(invitation).expect(403);
			const setup = await post("/api/auth/two-factor/enable")
				.send({ password: claim.password })
				.expect(200);
			const secret =
				new URL(setup.body.totpURI).searchParams.get("secret") ?? "";
			const code = await createOTP(base32.decode(secret)).totp();
			await post("/api/auth/two-factor/verify-totp").send({ code }).expect(200);
			const invite = await post("/api/v1/invitations")
				.send(invitation)
				.expect(200);
			expect(
				(await post("/api/v1/invitations").send(invitation).expect(200)).body
					.id,
			).toBe(invite.body.id);
			await post("/api/v1/invitations")
				.send({ ...invitation, scope: randomUUID() })
				.expect(403);
			await post(`/api/v1/invitations/${invite.body.id}/revoke`)
				.send({})
				.expect(200);
			const list = (
				await agent.get("/api/v1/access?kind=invitations").expect(200)
			).body;
			expect(list.rows).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ id: invite.body.id, state: "revoked" }),
				]),
			);
			expect(list.scopes).toEqual([
				expect.objectContaining({ id: scope, roles: ["learner"] }),
			]);
			const csv = await post("/api/v1/invitations/preview")
				.send({
					csv: `email,role,scope\n${invitation.email},learner,${scope}\ninvalid,learner,${scope}`,
				})
				.expect(200);
			expect(csv.body.rows.map((r: { valid: boolean }) => r.valid)).toEqual([
				true,
				false,
			]);
			await pool.query(
				"insert into role_grants(user_id,role,scope_id) values($1,'admin','00000000-0000-4000-8000-000000000005')",
				[me.body.id],
			);
			await post("/api/v1/roles/grants")
				.send({
					role: "mentor",
					scope,
					userId: me.body.id,
					reason: "Block self elevation",
				})
				.expect(403);
			expect(
				(await agent.get("/api/v1/access?kind=grants").expect(200)).body.rows
					.length,
			).toBeGreaterThan(0);
			await post("/api/v1/invitations")
				.send({
					...invitation,
					email,
					role: "mentor",
					idempotencyKey: randomUUID(),
				})
				.expect(403);
			const review = {
				verifiedMime: item.mime,
				checksum: item.checksum,
				approved: true,
				reason: "Synthetic isolated verification",
			};
			await post(`${resource}/review`).send(review).expect(403);
			const foreign = await pool.query(
				"insert into stored_objects(owner_id,scope_id,object_key,state,mime,bytes,checksum) values($1,$2,$3,'quarantine',$4,25,$5) returning id",
				[
					"00000000-0000-4000-8000-000000000011",
					scope,
					token(),
					item.mime,
					item.checksum,
				],
			);
			const other = `/api/v1/files/${foreign.rows[0].id}`;
			expect(
				(await post(`${other}/review`).send(review).expect(200)).body.state,
			).toBe("ready");
			await post(`${other}/download-url`).send({}).expect(403);
			// Exercise the actual staff-generated invitation through a separate browser session.
			const learner = request.agent(app.getHttpServer());
			const act = (path: string) => learner.post(path).set("Origin", origin());
			const nextEmail = `${randomUUID()}@example.invalid`;
			const password = token();
			async function issue(scopeId: string) {
				await post("/api/v1/invitations")
					.send({
						...invitation,
						email: nextEmail,
						scope: scopeId,
						idempotencyKey: randomUUID(),
					})
					.expect(200);
				await mail.drain();
				return new URLSearchParams(
					new URL(sent.get(`${nextEmail}invite`) as string).hash.slice(1),
				).get("token");
			}
			const learnerClaim = {
				...claim,
				email: nextEmail,
				password,
				token: await issue(scope),
			};
			await act("/api/v1/invitations/accept").send(learnerClaim).expect(200);
			await mail.drain();
			await act("/api/auth/verify-email")
				.send({
					token: new URLSearchParams(
						new URL(sent.get(`${nextEmail}verify`) as string).hash.slice(1),
					).get("verify"),
				})
				.expect(200);
			await act("/api/auth/sign-in/email")
				.send({ email: nextEmail, password, challenge: "test" })
				.expect(200);
			const second = "00000000-0000-4000-8000-000000000002";
			const additional = await issue(second);
			await act("/api/v1/invitations/accept")
				.send({ ...learnerClaim, token: additional, password: undefined })
				.expect(200);
			const joined = (await learner.get("/api/v1/me").expect(200)).body;
			expect(joined.grants).toHaveLength(2);
			const scopedPath = (id: string) => `/api/v1/roles/grants/${id}/suspend`;
			const suspension = { reason: "Synthetic access pause" };
			const firstGrant = joined.grants[0].id;
			const secondGrant = joined.grants[1].id;
			await act(scopedPath(firstGrant)).send(suspension).expect(403);
			await post(scopedPath(firstGrant)).send({ reason: "   " }).expect(422);
			await post(scopedPath(secondGrant)).send(suspension).expect(403);
			await post(scopedPath(me.body.grants[0].id)).send(suspension).expect(403);
			// Drop the test actor's admin grant. Only its first scope has a lead assignment.
			await pool.query(
				"update role_grants set revoked_at=now() where user_id=$1 and role='admin' and revoked_at is null",
				[me.body.id],
			);
			await post(`/api/v1/members/${joined.id}/suspend`)
				.send(suspension)
				.expect(403);
			const leadList = (
				await agent.get("/api/v1/access?kind=grants").expect(200)
			).body.rows;
			expect(leadList).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ id: firstGrant, state: "active" }),
				]),
			);
			expect(leadList).not.toEqual(
				expect.arrayContaining([expect.objectContaining({ id: secondGrant })]),
			);
			for (let attempt = 0; attempt < 2; attempt++)
				await post(scopedPath(firstGrant))
					.send(suspension)
					.expect(200, { id: firstGrant });
			expect((await learner.get("/api/v1/me").expect(200)).body.grants).toEqual(
				[expect.objectContaining({ scope: second })],
			);
			await act("/api/v1/files/initiate").send(item).expect(403);
			await act("/api/v1/files/initiate")
				.send({ ...item, scope: second })
				.expect(200);
			expect(
				(await agent.get("/api/v1/access?kind=grants").expect(200)).body.rows,
			).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ id: firstGrant, state: "scopeSuspended" }),
				]),
			);
			await pool.query(
				"insert into role_grants(user_id,role,scope_id) values($1,'admin','00000000-0000-4000-8000-000000000005')",
				[me.body.id],
			);
			await post(`/api/v1/roles/grants/${joined.grants[0].id}/revoke`)
				.send({ reason: "Synthetic scoped revocation" })
				.expect(200);
			await act("/api/v1/files/initiate").send(item).expect(403);
			await post(`/api/v1/members/${joined.id}/suspend`)
				.send({ reason: "Synthetic suspension" })
				.expect(200);
			await learner.get("/api/v1/me").expect(401);
			await act("/api/auth/sign-in/email")
				.send({ email: nextEmail, password, challenge: "test" })
				.expect(401);
			const newPassword = token();
			await post("/api/auth/request-password-reset")
				.send({ email, challenge: "test" })
				.expect(202);
			delivery.mockRejectedValueOnce(Error("temporary outage"));
			await mail.dispatch();
			const pending = await pool.query(
				"update email_outbox set next_at=now() where recipient=$1 and kind='reset' and status='pending' returning id",
				[email],
			);
			expect(pending.rowCount).toBe(1);
			await mail.dispatch();
			const reset = new URL(sent.get(`${email}reset`) as string);
			const resetToken = new URLSearchParams(reset.hash.slice(1)).get("token");
			await post("/api/auth/reset-password")
				.send({ token: resetToken, newPassword, challenge: "test" })
				.expect(200);
			await agent.get("/api/v1/me").expect(401);
			// Both user agents share loopback. Respect Better Auth's three sign-ins per ten seconds.
			await new Promise((resolve) => setTimeout(resolve, 10100));
			const challenge = await post("/api/auth/sign-in/email")
				.send({ email, password: newPassword, challenge: "test" })
				.expect(200);
			expect(challenge.body.mfa).toBe(true);
			await post("/api/auth/two-factor/verify-backup-code")
				.send({ code: setup.body.backupCodes[0] })
				.expect(200);
			expect((await agent.get("/api/v1/me").expect(200)).body.verifiedMfa).toBe(
				true,
			);
			const secretBytes = randomBytes(32);
			vi.stubEnv(
				"RESEND_WEBHOOK_SECRET",
				`whsec_${secretBytes.toString("base64")}`,
			);
			vi.stubEnv("RESEND_API_KEY", "fixture");
			const eventId = randomUUID();
			const timestamp = String(Math.floor(Date.now() / 1000));
			const payload = JSON.stringify({
				type: "email.bounced",
				data: { email_id: pending.rows[0].id },
			});
			const signature = createHmac("sha256", secretBytes)
				.update([eventId, timestamp, payload].join("."))
				.digest("base64");
			const callback = () =>
				agent
					.post("/api/webhooks/resend")
					.set("Content-Type", "application/json")
					.set("svix-id", eventId)
					.set("svix-timestamp", timestamp);
			await callback()
				.set("svix-signature", "v1,invalid")
				.send(payload)
				.expect(401);
			for (let i = 0; i < 2; i++)
				await callback()
					.set("svix-signature", `v1,${signature}`)
					.send(payload)
					.expect(204);
			expect(
				(
					await pool.query("select 1 from email_suppressions where email=$1", [
						email,
					])
				).rowCount,
			).toBe(1);
			await pool.query(
				"update role_grants set revoked_at=now() where user_id=$1",
				[me.body.id],
			);
			expect((await agent.get("/api/v1/me").expect(200)).body.grants).toEqual(
				[],
			);
			await post("/api/auth/sign-out").send({}).expect(200);
			await agent.get("/api/v1/me").expect(401);
			expect(delivery).toHaveBeenCalled();
			expect(app.get(SessionService)).toBeDefined();
		} finally {
			vi.restoreAllMocks();
			vi.unstubAllEnvs();
			await app.close();
		}
	}, 60000);
});
