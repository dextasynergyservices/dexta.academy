import { config } from "./config.js";
import { DatabaseService } from "./database.js";
import { vi } from "vitest";
import { HealthService } from "./modules/health/health.service.js";
import { ReadinessRepository } from "./modules/health/readiness.repository.js";
import { ServiceUnavailableException } from "@nestjs/common";
describe("API bootstrap", () => {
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
