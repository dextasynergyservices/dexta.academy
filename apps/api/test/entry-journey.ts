import { randomUUID } from "node:crypto";
import { learningHome } from "@dexta/pkg-contracts";
import request from "supertest";
import { expect, vi } from "vitest";
import { origin } from "../src/auth.js";
import type { createApp } from "../src/bootstrap.js";
import { token } from "../src/database.js";
import { Turnstile } from "../src/modules/identity/turnstile.js";
import { MailService } from "../src/modules/mail/mail.module.js";

export type EntryTrack = {
	scope: string;
	version: string;
	assessment: string;
	question: string;
};

export async function exerciseEntry(
	app: Awaited<ReturnType<typeof createApp>>,
	tracks: EntryTrack[],
	restoreSessions: () => void,
) {
	const mail = app.get(MailService);
	const links = new Map<string, string>();
	const delivery = vi
		.spyOn(mail, "deliver")
		.mockImplementation(async (to, kind, _locale, link, id) => {
			links.set(to + kind, link);
			return id;
		});
	const challenge = vi.spyOn(app.get(Turnstile), "check").mockResolvedValue();
	async function proof(email: string, kind: "invite" | "verify") {
		await mail.drain();
		const link = links.get(email + kind);
		if (!link) throw Error("Expected synthetic email");
		const value = new URLSearchParams(new URL(link).hash.slice(1)).get(
			kind === "invite" ? "token" : "verify",
		);
		if (!value) throw Error("Missing email proof");
		return value;
	}
	try {
		const server = app.getHttpServer();
		const roster = tracks.map((track) => ({
			...track,
			email: `${randomUUID()}@example.invalid`,
		}));
		for (const { scope, email } of roster) {
			await request(server)
				.post("/api/v1/invitations")
				.set("Origin", origin())
				.send({ email, scope, role: "learner", idempotencyKey: randomUUID() })
				.expect(200);
		}
		// Only the issuing lead used the staff fixture. Each learner starts without cookies.
		restoreSessions();
		const trackNames = new Set<string>();
		for (const { email, scope, version, assessment, question } of roster) {
			const agent = request.agent(server);
			const post = (path: string) => agent.post(path).set("Origin", origin());
			const password = token();
			await agent.get("/api/v1/learning").expect(401);
			await post("/api/v1/invitations/accept")
				.send({
					email,
					password,
					name: "Synthetic entrant",
					timezone: "Africa/Lagos",
					deviceReady: true,
					policy: "v1",
					challenge: "test",
					token: await proof(email, "invite"),
				})
				.expect(200);
			await post("/api/auth/verify-email")
				.send({ token: await proof(email, "verify") })
				.expect(200);
			await post("/api/auth/sign-in/email")
				.send({ email, password, challenge: "test" })
				.expect(200);
			const { paths } = learningHome.parse(
				(await agent.get("/api/v1/learning").expect(200)).body,
			);
			expect(paths).toHaveLength(1);
			const [path] = paths;
			trackNames.add(path.track);
			expect(path.version).toBe(version);
			const enrollment = path.id;
			const base = `/api/v1/learning/${enrollment}`;
			expect((await agent.get(base).expect(200)).body).toMatchObject({
				scope,
				version,
			});
			const list = async () =>
				(await agent.get(`${base}/assessments`).expect(200)).body;
			expect(await list()).toContainEqual(
				expect.objectContaining({ id: assessment, history: [] }),
			);
			const attempt = await post(`/api/v1/assessments/${assessment}/attempts`)
				.send({ enrollment, request: randomUUID() })
				.expect(200);
			expect(JSON.stringify(attempt.body)).not.toContain("correct");
			const url = `/api/v1/attempts/${attempt.body.id}`;
			const work = {
				enrollment,
				answers: { [question]: "1" },
				disclosure: "No AI",
			};
			await post(`${url}/answers`)
				.send({ ...work, revision: 1 })
				.expect(200);
			await post(`${url}/submit`)
				.send({ ...work, revision: 2 })
				.expect(200);
			expect(await list()).toContainEqual(
				expect.objectContaining({
					id: assessment,
					history: [expect.objectContaining({ score: null })],
				}),
			);
			await post("/api/auth/sign-out").send({}).expect(200);
			await agent.get(base).expect(401);
		}
		expect(trackNames.size).toBe(3);
	} finally {
		challenge.mockRestore();
		delivery.mockRestore();
	}
}
