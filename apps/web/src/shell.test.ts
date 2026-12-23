import { describe, expect, it } from "vitest";
import { address, pages, roles } from "./features/shell/navigation";
import { resolveLocale } from "./i18n";

describe("workspace navigation", () => {
	it("keeps recruitment separate", () => {
		expect(roles.filter((r) => pages(r).includes("candidates"))).toEqual([
			"talent",
		]);
		expect(pages("talent")).not.toContain("reviews");
		expect(address("learner", "home")).toBe("/app/home");
	});
	it("keeps Teams between Projects and Community in learner navigation", () =>
		expect(pages("learner")).toEqual([
			"home",
			"learn",
			"projects",
			"teams",
			"community",
			"profile",
		]));
	it("resolves language by preference then profile then fallback", () => {
		expect(resolveLocale("en", "fr", "fr")).toBe("en");
		expect(resolveLocale(null, "fr", "en")).toBe("fr");
		expect(resolveLocale(null, undefined, "xx")).toBe("en");
	});
});
