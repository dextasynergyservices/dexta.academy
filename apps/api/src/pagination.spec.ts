import { candidateQuery, reviewPage, rosterQuery } from "@dexta/pkg-contracts";
import { expect, it } from "vitest";
import { listWindow } from "./list-window.js";

it("limits query sizes and accepts only valid cursor IDs", () => {
	const after = crypto.randomUUID();
	for (const size of ["10", "20", "50"]) {
		expect(
			rosterQuery.parse({ size, after, attention: "blocked" }),
		).toMatchObject({ after, size });
		expect(candidateQuery.parse({ size, after, status: "hold" })).toMatchObject(
			{ after, size },
		);
		expect(
			reviewPage.parse({
				size,
				after,
				scope: after,
				page: 2,
				filter: "all",
				q: "abc",
				order: "byName",
			}),
		).toMatchObject({ after, size });
	}
	for (const size of ["0", "30", "999", 10, ["20"]]) {
		expect(rosterQuery.safeParse({ size }).success).toBe(false);
	}
	expect(candidateQuery.safeParse({ after: "invalid" }).success).toBe(false);
	expect(listWindow({ after, take: "51" })).toEqual({ after, take: 51 });
	for (const take of ["0", "52", "1.1", "bad"])
		expect(() => listWindow({ take })).toThrow();
});
