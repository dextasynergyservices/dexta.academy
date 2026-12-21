import { Pool, type PoolClient } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema/index.js";
export { schema };
export type Transaction = PoolClient;
export function connect(connectionString: string) {
	const pool = new Pool({
		connectionString,
		max: 5,
		connectionTimeoutMillis: 2500,
		idleTimeoutMillis: 15000,
		statement_timeout: 5000,
		options: "-c timezone=UTC",
	});
	pool.on("error", () => console.error("Database connection interrupted"));
	async function transaction<T>(work: (tx: Transaction) => Promise<T>) {
		const tx = await pool.connect();
		try {
			await tx.query("begin");
			const result = await work(tx);
			await tx.query("commit");
			return result;
		} catch (error) {
			await tx.query("rollback");
			throw error;
		} finally {
			tx.release();
		}
	}
	return { pool, transaction, orm: drizzle(pool, { schema }) };
}
export type Database = ReturnType<typeof connect>;
export const scopedOrm = (client: Transaction) => drizzle(client, { schema });
export const seedUsers = (
	["learner", "mentor", "evaluator", "lead", "admin", "talent"] as const
).map((role, index) => ({
	role,
	email: `${role}@example.invalid`,
	id: `00000000-0000-4000-8000-${String(index + 11).padStart(12, "0")}`,
}));
