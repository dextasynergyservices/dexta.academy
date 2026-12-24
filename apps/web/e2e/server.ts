import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

// Start the Vite CLI directly so Windows teardown only needs to stop one child.
export default async function startServer() {
	return startTestWeb(5199, true);
}
export async function startTestWeb(port: number, preview: boolean) {
	const cli = fileURLToPath(
		new URL("./bin/vite.js", import.meta.resolve("vite/package.json")),
	);
	const server = spawn(
		process.execPath,
		[
			cli,
			"--host",
			"127.0.0.1",
			"--port",
			String(port),
			"--strictPort",
			"--bypass-lock",
		],
		{
			windowsHide: true,
			stdio: "inherit",
			env: {
				...process.env,
				// A preceding Vite preview can leave the test worker in production mode.
				NODE_ENV: "development",
				DEXTA_E2E: "true",
				VITE_SENTRY_DSN: "",
				VITE_TURNSTILE_SITE_KEY: "",
				VITE_API_BASE_URL: "",
				VITE_WORKSPACE_PREVIEW: String(preview),
			},
		},
	);
	const stop = () => {
		if (server.exitCode === null) server.kill();
	};
	try {
		for (let count = 0; count < 180; count++) {
			await delay(500);
			if (server.exitCode !== null) throw Error("Vite failed to start");
			const response = await fetch(`http://127.0.0.1:${port}`, {
				signal: AbortSignal.timeout(1000),
			}).catch(() => null);
			if (response?.ok) {
				await response.body?.cancel();
				return stop;
			}
		}
		throw Error("Vite startup timed out");
	} catch (error) {
		stop();
		throw error;
	}
}
