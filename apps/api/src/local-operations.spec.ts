import { ForbiddenException } from "@nestjs/common";
import { afterEach, expect, it, vi } from "vitest";
import { csvField, requireLocalOperations } from "./local-operations.js";

afterEach(() => {
	vi.unstubAllEnvs();
});

it.each([
	["production", "postgresql://127.0.0.1/dexta"],
	["production", "postgresql://db.example.invalid/dexta"],
	["development", "postgresql://db.example.invalid/dexta"],
	["development", "postgresql://localhost/other"],
	["test", "postgresql://localhost/dexta_test?host=db.example.invalid"],
])("keeps demo-only operations closed for %s on %s", (mode, database) => {
	vi.stubEnv("NODE_ENV", mode);
	vi.stubEnv("DATABASE_URL", database);
	expect(requireLocalOperations).toThrow(ForbiddenException);
});

it("preserves Unicode names and neutralizes spreadsheet formulas in exports", () => {
	expect(csvField('Adé, "Zoë"')).toBe('"Adé, ""Zoë"""');
	for (const marker of ["=", "-", "+", "@", "＝", "＋", "－", "＠"]) {
		expect(csvField(`\t\u200b${marker}Example\r\n`)).toBe(
			`"' \u200b${marker}Example  "`,
		);
	}
});
