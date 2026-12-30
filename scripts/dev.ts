import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { connect, createServer } from "node:net";

const windows = process.platform === "win32";
const root = realpathSync.native(process.cwd());
const key = createHash("sha256")
	.update(root.toLowerCase())
	.digest("hex")
	.slice(0, 24);
const apps = ["api", "web"] as const;
type App = (typeof apps)[number];
const endpoint = (app: App) =>
	windows
		? `\\\\.\\pipe\\dexta-${key}-${app}`
		: `./node_modules/.dexta-${app}.sock`;

// Control only launchers belonging to this checkout. Never kill by port or PID file.
function requestStop(app: App) {
	return new Promise<boolean>((resolve, reject) => {
		const client = connect(endpoint(app));
		client.once("close", () => resolve(false));
		client.once("connect", () => client.write("stop\n"));
		client.once("data", (reply) => {
			client.destroy();
			if (reply.toString() === "stopping\n") resolve(true);
			else reject(Error("Unexpected response from development launcher."));
		});
		client.once("error", (error: NodeJS.ErrnoException) => {
			if (
				["ENOENT", "ECONNREFUSED", "ECONNRESET", "EPIPE"].includes(
					error.code ?? "",
				)
			)
				resolve(false);
			else reject(error);
		});
		client.setTimeout(3000, () =>
			client.destroy(Error("Development launcher did not respond.")),
		);
	});
}

let child: Bun.Subprocess | undefined;
function shutdown(code: number): never {
	if (!windows && child) {
		try {
			process.kill(-child.pid, "SIGTERM");
		} catch (error) {
			if (
				!(error instanceof Error && "code" in error && error.code === "ESRCH")
			)
				throw error;
		}
	}
	process.exit(code);
}

function claim(app: App) {
	return new Promise<void>((resolve, reject) => {
		const server = createServer((client) => {
			client.on("error", () => client.destroy());
			client.setTimeout(2000, () => client.destroy());
			client.once("data", (command) => {
				if (command.toString() !== "stop\n") return client.destroy();
				client.end("stopping\n", () => shutdown(0));
			});
		});
		server.once("error", () =>
			reject(
				Error(
					"Cannot reserve DEXTA " +
						app +
						". If already running, use bun run dev:stop first.",
				),
			),
		);
		server.listen(endpoint(app), () => {
			process.once("exit", () => server.close());
			resolve();
		});
	});
}

async function run(...args: string[]) {
	child = Bun.spawn([process.execPath, "run", ...args], {
		stdio: ["inherit", "inherit", "inherit"],
		detached: !windows,
	});
	const code = await child.exited;
	if (code !== 0) shutdown(code);
	child = undefined;
}

async function main(mode: string) {
	if (mode === "stop") {
		const results = await Promise.all(apps.map(requestStop));
		console.log(
			results.some(Boolean)
				? "Stopping DEXTA development servers."
				: "No managed DEXTA session running.",
		);
		return;
	}
	if (mode !== "all" && mode !== "api" && mode !== "web")
		throw Error("Unknown development command.");
	if (windows) {
		const { containDevProcesses } = await import("./windows-dev-job.ts");
		containDevProcesses();
	}
	process.on("SIGINT", () => shutdown(130));
	process.on("SIGTERM", () => shutdown(143));
	for (const app of apps) if (mode === "all" || mode === app) await claim(app);
	if (mode === "all") {
		await run("build:packages");
		await run("--parallel", "--filter", "@dexta/app-*", "dev");
	} else {
		if (mode === "web") await run("--filter", "@dexta/pkg-contracts", "build");
		await run("--filter", `@dexta/app-${mode}`, "dev");
	}
	shutdown(0);
}

main(process.argv[2]).catch((error) => {
	console.error(error.message);
	shutdown(1);
});
