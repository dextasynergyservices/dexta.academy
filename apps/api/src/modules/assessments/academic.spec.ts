import { type Item, policy } from "@dexta/pkg-contracts";
import { expect, it } from "vitest";
import { ranks, visibleRanks } from "./Boards.js";
import { finalGrade, readiness } from "./grades.js";
import { score, validAnswer } from "./scoring.js";

const p = policy.parse({
	kind: "policy",
	title: "Fixture",
	weights: {
		daily: 15,
		assessments: 10,
		weekly: 25,
		capstone: 30,
		defence: 15,
		professionalism: 5,
	},
	teamPercent: 40,
	pass: 75,
	defenceMinimum: 60,
	minimumCompetency: 3,
	workshops: 3,
});
it("keeps fractional points and every readiness gate", () => {
	const c = {
		daily: 80,
		assessments: 75,
		weekly: 85,
		team: 80,
		individual: 90,
		defence: 70,
		professionalism: 90,
	};
	const value = finalGrade(p, c);
	expect(value).toBe(81.55);
	expect(finalGrade(p, { ...c, weekly: undefined })).toBeNull();
	expect(readiness(p, value, [4, 3])).toEqual([
		"projects",
		"capstone",
		"defence",
		"attendance",
	]);
	expect(
		readiness(p, value, [4, 3], {
			projects: 3,
			capstone: true,
			defence: 60,
			attendance: 3,
		}),
	).toEqual([]);
});
it("blocks each missing graduation requirement even with an 81.55 overall", () => {
	const complete = { projects: 3, capstone: true, defence: 70, attendance: 3 };
	expect(
		readiness(p, 81.55, [3, 4], { ...complete, requiredProjects: 4 }),
	).toEqual(["projects"]);
	expect(
		readiness(p, 81.55, [3, 4], {
			...complete,
			projects: 2,
			requiredProjects: 2,
		}),
	).toEqual([]);
	for (const gate of [
		"projects",
		"capstone",
		"defence",
		"attendance",
	] as const) {
		expect(
			readiness(p, 81.55, [3, 4], { ...complete, [gate]: undefined }),
		).toEqual([gate]);
	}
	for (const levels of [[], [0, 4], [2, 3]])
		expect(readiness(p, 81.55, levels, complete)).toEqual(["skills"]);
	expect(readiness(p, null, [3, 4], complete)).toEqual(["overall"]);
	expect(readiness(p, 74.999, [3, 4], complete)).toEqual(["overall"]);
	expect(readiness(p, 81.55, [3, 4], { ...complete, defence: 59.999 })).toEqual(
		["defence"],
	);
});
it("ranks unrounded common points using competition ties", () => {
	const list = ranks(
		[90000, 89001, 89001, 89000].map((earned, i) => ({
			earned,
			possible: 25000,
			hidden: false,
			id: String(5 - i),
			alias: String(i),
		})),
	);
	expect(list.map((x) => x.rank)).toEqual([1, 2, 2, 4]);
	expect(list[1].score).toEqual(list[3].score);
	expect(list[1].id).toEqual("3");
});
it("scores exact sets independently of response order and leaves manual work to reviewers", () => {
	const q: Item = {
		id: "a",
		prompt: "Example",
		points: 8,
		type: "multiple",
		skill: "Logic",
		choices: ["A", "B", "C"],
	};
	const key = [{ id: "a", correct: [0, 2] }];
	expect(score([q, { ...q, type: "oral", id: "b" }], { a: "2,0" }, key)).toBe(
		8,
	);
	expect(score([q], { a: "2" }, key)).toBe(0);
	expect(validAnswer(q, "0,0")).toBe(false);
	expect(validAnswer({ ...q, type: "external" }, "http://invalid.test")).toBe(
		false,
	);
});

it("suppresses four peers, separates private ranks and pages only safe fields", () => {
	const entries = ranks(
		Array.from({ length: 22 }, (_, i) => ({
			earned: 100 - i,
			possible: 25,
			id: String(i),
			alias: `A${String(i)}`,
			hidden: i === 0,
		})),
	);
	for (const size of [10, 20, 50]) {
		const pages = Array.from({ length: Math.ceil(21 / size) }, (_, index) =>
			visibleRanks(entries, "0", index, size),
		);
		expect(pages.flatMap((x) => x.rows)).toEqual(
			visibleRanks(entries, "0", 0, 50).rows,
		);
		expect(
			pages.every(
				(x) => x.count === 21 && x.own?.rank === 1 && x.rows.length <= size,
			),
		).toBe(true);
	}
	const suppressed = visibleRanks(entries.slice(0, 5), "0", 0);
	expect(suppressed.rows).toEqual([]);
	expect(suppressed.count).toBe(0);
	expect(suppressed.own?.rank).toBe(1);
	const peers = visibleRanks(entries.slice(0, 6), null, 0);
	expect(peers.rows).toHaveLength(5);
	expect(peers.rows[0]).toEqual({ alias: "A1", rank: 2, score: 99 });
	expect(visibleRanks(entries, null, 1).rows).toEqual([
		{ alias: "A21", rank: 22, score: 79 },
	]);
});
