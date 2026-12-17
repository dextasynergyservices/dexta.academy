import { writeFile, mkdir } from "node:fs/promises";
// No listener, external services, monitoring or developer configuration during export.
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
const { createApp, contract } = await import("./bootstrap.js");
const app = await createApp();
try {
	const dir = new URL("../../../docs/api/", import.meta.url);
	await mkdir(dir, { recursive: true });
	await writeFile(
		new URL("openapi.json", dir),
		`${JSON.stringify(contract(app), null, 2)}\n`,
	);
} finally {
	await app.close();
}
