import { expect, it } from "vitest";
import { certificatePdf } from "./unicode.js";

it("embeds Unicode names and refuses missing glyphs", async () => {
	const pdf = await certificatePdf(
		"Adéọlá Ọláyínká • Łukasz",
		"Ingénierie",
		"2027-01-02",
		"synthetic",
	);
	expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
	expect(pdf.includes(Buffer.from("/ToUnicode"))).toBe(true);
	await expect(
		certificatePdf("No 🧪", "Engineering", "2027-01-02", "synthetic"),
	).rejects.toThrow();
});
