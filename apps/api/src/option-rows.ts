import type { Transaction } from "@dexta/pkg-db";

// Scoped pickers and linked snapshots need every option for selection and validation.
// Seek inside the already authorized projection, using its unique ID as a tie-breaker.
export async function optionRows(
	tx: Transaction,
	source: string,
	args: unknown[],
	key: "id" | "room" | "revision" = "id",
) {
	const rows = [];
	const type = key === "room" ? "text" : key === "revision" ? "int" : "uuid";
	let after: unknown = null;
	const n = args.length + 1;
	for (;;) {
		const batch = await tx.query(
			`select * from (${source}) options where ($${n}::${type} is null or ${key}>$${n}) order by ${key} limit 100`,
			[...args, after],
		);
		rows.push(...batch.rows);
		if (batch.rows.length < 100) break;
		const last = batch.rows.at(-1)?.[key];
		if (last == null || last === after) throw Error("Invalid list cursor");
		after = last;
	}
	return rows;
}
