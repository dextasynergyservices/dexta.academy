import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: { tsconfigPaths: true },
	test: {
		globals: true,
		env: { NODE_ENV: "test" },
		testTimeout: 20000,
		root: "./",
		include: ["**/*.e2e-spec.ts"],
	},
});
