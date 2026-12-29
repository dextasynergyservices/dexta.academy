import { fileURLToPath } from "node:url";
import { UnprocessableEntityException } from "@nestjs/common";
import PDFDocument from "pdfkit";

const font = fileURLToPath(
	new URL("../../../fonts/NotoSans-Regular.ttf", import.meta.url),
);
export async function certificatePdf(
	name: string,
	track: string,
	date: string,
	ref: string,
) {
	const doc = new PDFDocument({
		layout: "landscape",
		size: "A4",
		margin: 0,
		font,
	});
	const parts: Buffer[] = [];
	const done = new Promise<Buffer>((resolve, reject) => {
		doc.on("data", (chunk: Buffer) => parts.push(chunk));
		doc.on("end", () => resolve(Buffer.concat(parts)));
		doc.on("error", reject);
	});
	const width = doc.page.width;
	doc
		.rect(25, 25, width - 50, doc.page.height - 50)
		.lineWidth(1.5)
		.stroke("#18463D");
	function line(text: string, y: number, size: number, color = "#192F2B") {
		const value = text.normalize("NFC").trim();
		// PDFKit's embedded font exposes the underlying fontkit cmap. Refuse missing glyphs.
		const face = Reflect.get(doc, "_font")?.font;
		if (
			!value ||
			/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value) ||
			!Array.from(value).every((ch) =>
				face?.hasGlyphForCodePoint(ch.codePointAt(0)),
			)
		)
			throw new UnprocessableEntityException();
		doc.fontSize(size);
		const scaled = Math.min(
			size,
			(size * (width - 120)) / doc.widthOfString(value),
		);
		if (scaled < 10) throw new UnprocessableEntityException();
		doc
			.fillColor(color)
			.fontSize(scaled)
			.text(value, 60, y, {
				width: width - 120,
				align: "center",
				lineBreak: false,
			});
	}
	line("DEXTA ACADEMY", 76, 16);
	line("Certificate of graduation", 125, 34);
	line(name, 222, 40, "#146B55");
	line(track, 320, 21);
	line(date, 390, 16);
	line(ref, 494, 12);
	doc.end();
	return done;
}
