import { defineConfig } from "@playwright/test";
export default defineConfig({
	testDir: "e2e",
	outputDir: "test-results/playwright",
	workers: 1,
	timeout: 90000,
	expect: { timeout: 15000 },
	use: {
		baseURL: "http://127.0.0.1:5199",
		reducedMotion: "reduce",
		trace: "retain-on-failure",
	},
	globalSetup: "./e2e/server.ts",
});
