import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { connect } from "./index.js";
const url = process.env.DATABASE_DIRECT_URL;
if (!url) throw Error("DATABASE_DIRECT_URL required");
const db = connect(url);
try {
	await migrate(db.orm, {
		migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
	});
	console.log("Migrations applied");
} finally {
	await db.pool.end();
}
