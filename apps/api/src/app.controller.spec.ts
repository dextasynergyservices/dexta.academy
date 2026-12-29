import { ServiceUnavailableException } from "@nestjs/common";
import { vi } from "vitest";
import { config } from "./config.js";
import { DatabaseService } from "./database.js";
import { HealthService } from "./modules/health/health.service.js";
import { ReadinessRepository } from "./modules/health/readiness.repository.js";

describe("API bootstrap", () => {
	it("requires an exact HTTPS auth origin and populated production secrets", () => {
		const env = {
			NODE_ENV: "production",
			WEB_ORIGIN: "https://academy.example.invalid",
			BETTER_AUTH_URL: "https://api.example.invalid",
			DATABASE_URL: "postgresql://localhost/dexta_test",
			BETTER_AUTH_SECRET: "synthetic".repeat(5),
			TURNSTILE_SECRET_KEY: "synthetic",
		};
		expect(config(env).WEB_ORIGIN).toBe(env.WEB_ORIGIN);
		for (const url of [
			"https://",
			"http://api.example.invalid",
			"https://user@api.example.invalid",
			"https://api.example.invalid/reset?token=synthetic",
		]) {
			expect(() => config({ ...env, BETTER_AUTH_URL: url })).toThrow("HTTPS");
		}
		for (const key of ["BETTER_AUTH_SECRET", "TURNSTILE_SECRET_KEY"]) {
			expect(() => config({ ...env, [key]: " ".repeat(32) })).toThrow("HTTPS");
		}
	});
	it("does not substitute localhost for missing production configuration", () => {
		expect(() => config({ NODE_ENV: "production" })).toThrow("WEB_ORIGIN");
		expect(() => config({ PORT: "invalid" })).toThrow("PORT");
		expect(() => config({ WEB_ORIGIN: "https://example.org/path" })).toThrow(
			"WEB_ORIGIN",
		);
	});
	it("tracks startup and shutdown without a database", () => {
		const repository = new ReadinessRepository();
		expect(repository.isReady()).toBe(false);
		repository.onApplicationBootstrap();
		expect(repository.isReady()).toBe(true);
		repository.onModuleDestroy();
		expect(repository.isReady()).toBe(false);
	});
	it("reports unavailable until startup and a database probe succeed", async () => {
		const repository = new ReadinessRepository();
		const storage = new DatabaseService();
		const query = vi
			.fn()
			.mockRejectedValueOnce(Error("offline"))
			.mockResolvedValue({});
		vi.spyOn(storage, "db", "get").mockReturnValue({
			pool: { query },
		} as unknown as DatabaseService["db"]);
		const service = new HealthService(repository, storage);
		await expect(service.readiness()).rejects.toThrow(
			ServiceUnavailableException,
		);
		repository.onApplicationBootstrap();
		await expect(service.readiness()).rejects.toThrow(
			ServiceUnavailableException,
		);
		expect(await service.readiness()).toEqual({ status: "ready" });
	});
});
