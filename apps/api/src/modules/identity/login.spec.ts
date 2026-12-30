import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { SafeErrors } from "../../errors.js";
import { AuthController } from "./auth.controller.js";
import { SessionService } from "./session.service.js";
import { Turnstile } from "./turnstile.js";

afterEach(() => vi.unstubAllEnvs());

it("returns the same 401 for local email typos and wrong passwords while preserving outages", async () => {
	vi.stubEnv("NODE_ENV", "development");
	vi.stubEnv("TURNSTILE_SECRET_KEY", "");
	vi.stubEnv("DATABASE_URL", "postgresql://127.0.0.1/dexta");
	vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
	vi.stubEnv("WEB_ORIGIN", "http://localhost:5173");
	const handler = vi
		.fn()
		.mockResolvedValueOnce(new Response(null, { status: 401 }))
		.mockResolvedValueOnce(new Response(null, { status: 500 }));
	const module = await Test.createTestingModule({
		controllers: [AuthController],
		providers: [
			Turnstile,
			{ provide: SessionService, useValue: { auth: { handler } } },
		],
	}).compile();
	const app = module.createNestApplication();
	app.useGlobalFilters(new SafeErrors());
	await app.init();
	try {
		const login = (email: string) =>
			request(app.getHttpServer())
				.post("/api/auth/sign-in/email")
				.set("Host", "localhost:3000")
				.set("Origin", "http://localhost:5173")
				.send({ email, password: "synthetic-wrong-password" });
		for (const email of ["typo@example.invalid", "learner@example.invalid"]) {
			const response = await login(email).expect(401);
			expect(response.body).toMatchObject({
				code: "UNAUTHENTICATED",
				message: "Request rejected",
			});
		}
		expect(handler).toHaveBeenCalledTimes(1);
		await login("learner@example.invalid").expect(503);
	} finally {
		await app.close();
	}
});
