import type { accessSort, rosterSort } from "@dexta/pkg-contracts";

type Sort =
	(typeof rosterSort.options)[number] | (typeof accessSort.options)[number];

// Resolve the cursor inside the same authorized, filtered relation as the page.
export function sortedPage(
	sql: string,
	sort: Sort | undefined,
	cursor: 3 | 4 | 7,
	limit: 4 | 7 | 10,
) {
	const key =
		sort === "email" || sort === "-email"
			? "lower(email)"
			: sort === "track" || sort === "-track"
				? "lower(track)"
				: sort === "state" || sort === "-state"
					? "state"
					: sort
						? "lower(name)"
						: "id";
	const desc = sort?.startsWith("-");
	const columns = sort ? `${key},id` : "id";
	const order = desc ? `${key} desc,id desc` : columns;
	return `with matching as not materialized (${sql})
select * from matching where ($${cursor}::uuid is null or (${columns}) ${desc ? "<" : ">"} (select ${columns} from matching where id=$${cursor}))
order by ${order} limit $${limit}`;
}
