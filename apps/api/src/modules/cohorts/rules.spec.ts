import { watDay } from "@dexta/pkg-contracts";
import { transition, validPlan } from "./rules.js";
import { it, expect } from "vitest";
it("uses local calendar days across leap dates and year boundaries", () => {
	expect(watDay("2028-02-01", 30)).toBe("2028-03-01");
	expect(watDay("2026-12-21", 30)).toBe("2027-01-19");
});
it("protects terminal cohorts and requires scheduling before activation", () => {
	expect(transition("draft", "activate")).toBeNull();
	expect(transition("scheduled", "activate")).toBe("active");
	expect(transition("active", "complete")).toBe("completed");
	expect(transition("completed", "archive")).toBe("archived");
	expect(transition("archived", "cancel")).toBeNull();
	expect(transition("cancelled", "schedule")).toBeNull();
});
it("rejects conflicting offerings and calendar days beyond the end", () => {
	const offering = {
		trackId: "a",
		capacity: 3,
		mentors: [],
		curriculumId: null,
		policyId: null,
	};
	const plan = {
		name: "Example",
		capacity: 4,
		start: "2026-12-21",
		end: "2027-01-19",
		calendar: [{ label: "Workshop", day: 30, workshop: true }],
		offerings: [offering],
	};
	expect(validPlan(plan)).toBe(true);
	expect(validPlan({ ...plan, offerings: [offering, offering] })).toBe(false);
	expect(validPlan({ ...plan, end: "2027-01-18" })).toBe(false);
});
