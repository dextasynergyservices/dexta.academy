import { describe, expect, it } from "vitest";
import { pages, roles, address } from "./features/shell/navigation";
import { resolveLocale } from "./i18n";
describe("workspace navigation", () => {
	it("keeps recruitment separate", () => {
		expect(roles.filter((r) => pages(r).includes("candidates"))).toEqual([
			"talent",
		]);
		expect(pages("talent")).not.toContain("reviews");
		expect(address("learner", "home")).toBe("/app/home");
	});
	it("supports the five learner tabs", () =>
		expect(pages("learner")).toEqual([
			"home",
			"learn",
			"projects",
			"community",
			"profile",
		]));
	it("resolves language by preference then profile then fallback", () => {
		expect(resolveLocale("en", "fr", "fr")).toBe("en");
		expect(resolveLocale(null, "fr", "en")).toBe("fr");
		expect(resolveLocale(null, undefined, "xx")).toBe("en");
	});
});
