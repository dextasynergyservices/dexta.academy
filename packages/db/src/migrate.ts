import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { connect } from "./index.js";
const url = process.env.DATABASE_DIRECT_URL;
if (!url) throw Error("DATABASE_DIRECT_URL required");
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--check-target"))
	throw Error("Unknown migration argument");
if (!URL.canParse(url)) throw Error("Invalid DATABASE_DIRECT_URL");
const target = new URL(url);
if (
	!["postgres:", "postgresql:"].includes(target.protocol) ||
	!target.hostname ||
	target.searchParams.has("host")
)
	throw Error("Expected a PostgreSQL URL with an explicit host");
const host = target.hostname;
const label = ["localhost", "127.0.0.1", "[::1]"].includes(host)
	? "local PostgreSQL"
	: host.endsWith(".neon.tech")
		? host.split(".")[0].endsWith("-pooler")
			? "Neon pooled"
			: "Neon direct"
		: "remote PostgreSQL";
console.log(`Migration target: ${label}`);
if (args[0] === "--check-target") {
	const file = new URL("../../../apps/api/.env", import.meta.url);
	const configured =
		existsSync(file) &&
		parseEnv(readFileSync(file, "utf8")).DATABASE_DIRECT_URL;
	console.log(
		!configured
			? "Using environment"
			: configured === url
				? "Matches apps/api/.env"
				: "Environment overrides apps/api/.env",
	);
	console.log("Check only. No database connection opened.");
} else {
	const db = connect(url);
	try {
		await migrate(db.orm, {
			migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
		});
		console.log("Migrations applied");
	} finally {
		await db.pool.end();
	}
}
