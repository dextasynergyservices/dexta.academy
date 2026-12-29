import { afterEach, it, vi, expect } from "vitest";
import { hosted, requireFeature, reportUsers } from "./local-operations.js";
afterEach(() => vi.unstubAllEnvs());
it("keeps provider switches independent and ignores them outside production", () => {
	vi.stubEnv("NODE_ENV", "production");
	vi.stubEnv("ENABLE_JOBS", "true");
	vi.stubEnv("ENABLE_GITHUB", "false");
	expect(hosted("JOBS")).toBe(true);
	expect(() => requireFeature("GITHUB")).toThrow();
	expect(reportUsers()).toBe("true");
	vi.stubEnv("NODE_ENV", "development");
	vi.stubEnv("DATABASE_URL", "postgres://localhost/dexta");
	expect(hosted("JOBS")).toBe(false);
	expect(reportUsers()).toContain("@example.invalid");
});
