import { expect, it } from "vitest";
import { statusAt, validWindow } from "./window.js";

const rule = {
	opens: "2026-12-21T09:00:00Z",
	due: "2026-12-21T11:00:00Z",
	closes: "2026-12-21T12:00:00Z",
	late: "allow" as const,
};
it("uses inclusive start and exclusive close without a scheduler", () => {
	const start = Date.parse(rule.opens),
		end = Date.parse(rule.closes);
	expect(statusAt(rule, start - 1, true, false)).toBe("scheduled");
	expect(statusAt(rule, start, true, false)).toBe("open");
	expect(statusAt(rule, end - 1, true, false)).toBe("open");
	expect(statusAt(rule, end, true, false)).toBe("closed");
	expect(statusAt(rule, start, true, true)).toBe("closed");
	expect(statusAt(rule, start, false, false)).toBe("draft");
	expect(statusAt({ ...rule, late: "deny" }, end - 1, true, false)).toBe(
		"closed",
	);
	expect(validWindow({ ...rule, due: "2027-01-01T00:00:00Z" })).toBe(false);
});

it("distinguishes a due instant from a hard close in equivalent time zones", () => {
	const due = Date.parse("2026-12-21T12:00:00+01:00");
	const strict = { ...rule, late: "deny" as const };
	expect(statusAt(strict, due, true, false)).toBe("open");
	expect(statusAt(strict, due + 1, true, false)).toBe("closed");
	expect(statusAt(rule, due + 1, true, false)).toBe("open");
	expect(statusAt({ ...rule, closes: rule.due }, due, true, false)).toBe(
		"closed",
	);
});
