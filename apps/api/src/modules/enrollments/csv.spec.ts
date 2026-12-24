import { expect, it } from "vitest";
import { csvField } from "./enrollments.service.js";

it("quotes roster cells and neutralizes spreadsheet formulas", () => {
	expect(csvField('Ada, "A"')).toBe('"Ada, ""A"""');
	expect(csvField('Ọlá, "Zoë"')).toBe('"Ọlá, ""Zoë"""');
	expect(csvField("A\r\nB")).toBe('"A  B"');
	for (const prefix of ["=", "+", "-", "@", "＝"])
		expect(csvField(`\t ${prefix}1`)).toBe(`"'  ${prefix}1"`);
});
