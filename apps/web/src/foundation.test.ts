import { it, expect } from "vitest";
import { cohortTime } from "./lib/format";
import { messageKey } from "./lib/api";
import i18n, { initialized } from "./i18n";

it("keeps the Lagos calendar day when the locale changes", () => {
	const instant = new Date("2026-12-18T23:30:00Z");
	expect(cohortTime(instant, "en")).toMatch(/Saturday.*00:30 WAT/);
	expect(cohortTime(instant, "fr")).toMatch(/samedi.*00:30 WAT/);
});
it("maps server codes to localized messages", async () => {
	await initialized;
	const key = messageKey("FORBIDDEN");
	expect(i18n.t(key, { lng: "en" })).toBe("Access restricted");
	await i18n.loadLanguages("fr");
	expect(i18n.t(key, { lng: "fr" })).not.toBe("Access restricted");
});
