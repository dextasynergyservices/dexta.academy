import type { reviewPage } from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";

// The cursor is resolved inside the same authorized query. Keep PostgreSQL timestamp precision.
export async function reviewRows(
	tx: Transaction,
	source: string,
	args: unknown[],
	d: Partial<ReturnType<typeof reviewPage.parse>>,
) {
	const size = Number(d.size ?? 20);
	const fields =
		d.order === "byName"
			? "lower(name),id"
			: d.order === "newest" || d.order === "oldest"
				? "submitted_at,id"
				: "reviewed,submitted_at,id";
	const descending = d.order === "newest";
	const sort = descending ? "submitted_at desc,id desc" : fields;
	const n = args.length;
	const filtered = `from (select * ${source}) visible where strpos(lower(name||' '||title),lower($${n + 1}))>0`;
	const values = [...args, d.q ?? ""];
	const { rows } = await tx.query(
		`with matches as not materialized (select * ${filtered})
 select * from matches where ($${n + 2}::uuid is null or (${fields}) ${descending ? "<" : ">"} (select ${fields} from matches where id=$${n + 2}))
 order by ${sort} limit $${n + 3} offset $${n + 4}`,
		[...values, d.after ?? null, size, d.after ? 0 : (d.page ?? 0) * size],
	);
	const total = (
		await tx.query(`select count(*)::int total ${filtered}`, values)
	).rows[0].total;
	return { rows, total };
}
