import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const launcher = join(import.meta.dir, "dev.ts");
function start(cwd: string, mode: string) {
	return Bun.spawn([process.execPath, launcher, mode], {
		cwd,
		stdout: "ignore",
		stderr: "inherit",
	});
}

function fixture(parent: string, name: string) {
	const root = join(parent, name);
	mkdirSync(join(root, "node_modules"), { recursive: true });
	writeFileSync(
		join(root, "package.json"),
		JSON.stringify({
			name,
			private: true,
			workspaces: ["apps/*"],
			scripts: { "build:packages": "bun --version" },
		}),
	);
	for (const app of ["api", "web"]) {
		const folder = join(root, "apps", app);
		mkdirSync(folder, { recursive: true });
		writeFileSync(
			join(folder, "package.json"),
			JSON.stringify({
				name: `@dexta/app-${app}`,
				scripts: { dev: "bun serve.ts" },
			}),
		);
		writeFileSync(
			join(folder, "serve.ts"),
			`
			const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch:()=>new Response("ready")});
			await Bun.write("port",String(server.port));
		`,
		);
	}
	return root;
}

async function running(root: string, app: string) {
	try {
		const port = await Bun.file(join(root, "apps", app, "port")).text();
		return (
			await fetch(`http://127.0.0.1:${port}`, {
				signal: AbortSignal.timeout(500),
			})
		).ok;
	} catch {
		return false;
	}
}

test("rejects duplicate starts and stops only this checkout's descendants", async () => {
	const parent = mkdtempSync(join(tmpdir(), "dexta-dev-"));
	const first = fixture(parent, "first");
	const other = fixture(parent, "other");
	const both = start(first, "all");
	const api = start(other, "api");
	try {
		await Bun.sleep(100);
		for (let i = 0; i < 100; i++) {
			if (
				(await running(first, "web")) &&
				(await running(first, "api")) &&
				(await running(other, "api"))
			)
				break;
			await Bun.sleep(100);
		}
		expect(await running(first, "web")).toBe(true);
		expect(await running(first, "api")).toBe(true);
		expect(await start(first, "api").exited).toBe(1);
		expect(await start(first, "stop").exited).toBe(0);
		await both.exited;
		await Bun.sleep(250);
		expect(await running(first, "web")).toBe(false);
		expect(await running(first, "api")).toBe(false);
		expect(await running(other, "api")).toBe(true);
		if (process.platform === "win32") {
			// Simulate losing the terminal without a JS shutdown callback.
			api.kill("SIGKILL");
			await api.exited;
			await Bun.sleep(250);
			expect(await running(other, "api")).toBe(false);
		}
	} finally {
		await Promise.all([
			start(first, "stop").exited,
			start(other, "stop").exited,
		]);
		await Promise.all([both.exited, api.exited]);
		rmSync(parent, { recursive: true, force: true });
	}
}, 20000);
