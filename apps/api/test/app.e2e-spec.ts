import { apiError } from "@dexta/pkg-contracts";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { PinoLogger } from "nestjs-pino";
import request from "supertest";
import { vi } from "vitest";
import { contract, createApp } from "../src/bootstrap.js";
import { ReadinessRepository } from "../src/modules/health/readiness.repository.js";

describe("API boundary", () => {
	let app: NestExpressApplication;
	beforeAll(async () => {
		app = await createApp();
		await app.init();
	}, 20000);
	afterAll(async () => {
		await app?.close();
	});
	it.each([
		["/health/live", "ok"],
		...(process.env.DATABASE_URL ? [["/health/ready", "ready"]] : []),
	])("uncached %s", async (path, status) => {
		await request(app.getHttpServer())
			.get(path)
			.expect("Cache-Control", "no-store")
			.expect("X-Request-Id", /.+/)
			.expect(200, { status });
	});
	it("denies other origins with correlated safe errors", async () => {
		const { body, headers } = await request(app.getHttpServer())
			.get("/health/live")
			.set("Origin", "https://other.invalid")
			.expect(403);
		expect(apiError.parse(body).requestId).toBe(headers["x-request-id"]);
	});
	it("rejects malformed input", async () => {
		const { body, headers } = await request(app.getHttpServer())
			.post("/api/v1/missing")
			.type("json")
			.send("{")
			.expect(400);
		expect(apiError.strict().parse(body)).toMatchObject({
			code: "INVALID_INPUT",
			requestId: headers["x-request-id"],
		});
	});
	it("logs a rejected request once without sensitive fields", async () => {
		const warn = vi.spyOn(PinoLogger.root, "warn");
		try {
			const { body } = await request(app.getHttpServer())
				.post("/api/v1/missing?token=synthetic-private")
				.set("Authorization", "Bearer synthetic-private")
				.send({ chat: "synthetic-private".repeat(20000) })
				.expect(413);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toMatchObject({
				requestId: body.requestId,
				statusCode: 413,
			});
			expect(JSON.stringify(warn.mock.calls)).not.toContain(
				"synthetic-private",
			);
		} finally {
			warn.mockRestore();
		}
	});
	it("keeps liveness independent when readiness is unavailable", async () => {
		const repository = app.get(ReadinessRepository);
		repository.onModuleDestroy();
		try {
			const { body } = await request(app.getHttpServer())
				.get("/health/ready")
				.expect(503);
			expect(apiError.strict().parse(body).code).toBe("UNAVAILABLE");
			await request(app.getHttpServer()).get("/health/live").expect(200);
		} finally {
			repository.onApplicationBootstrap();
		}
	});
	it("limits closure errors to activity conflicts and preserves the file list shape", () => {
		const { paths } = contract(app);
		const closed = [];
		for (const [path, route] of Object.entries(paths)) {
			for (const method of ["get", "post", "patch", "put", "delete"] as const) {
				for (const [status, response] of Object.entries(
					route[method]?.responses ?? {},
				)) {
					if (JSON.stringify(response).includes("ACTIVITY_CLOSED"))
						closed.push(`${method} ${path} ${status}`);
				}
			}
		}
		expect(closed.sort()).toEqual([
			"post /api/v1/assessments/{id}/attempts 409",
			"post /api/v1/assignments/{id}/submissions 409",
			"post /api/v1/attempts/{id}/answers 409",
			"post /api/v1/attempts/{id}/submit 409",
			"post /api/v1/learning/sync 409",
			"post /api/v1/submissions/{id}/submit 409",
		]);
		const files = paths["/api/v1/files"]?.get;
		expect(files?.parameters).toContainEqual(
			expect.objectContaining({
				name: "curriculum",
				in: "query",
				required: false,
			}),
		);
		expect(JSON.stringify(files?.responses["200"])).not.toContain("curriculum");
	});
	it("hides documentation outside development", async () => {
		const { body } = await request(app.getHttpServer())
			.get("/api/openapi.json")
			.expect(404);
		expect(apiError.parse(body).code).toBe("NOT_FOUND");
	});
});
