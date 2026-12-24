// A private local PDF fixture. Only fixed drawing commands and hex-encoded text enter the stream.
export function renderCertificate(
	name: string,
	track: string,
	date: string,
	id: string,
) {
	const lines = [
		"DEXTA ACADEMY",
		"Certificate of graduation",
		name,
		track,
		date,
		id,
		"Local demonstration only",
	];
	const stream = lines
		.map((line, i) => {
			const value = Buffer.from(
				line
					.normalize("NFKD")
					.replace(/\p{Mark}/gu, "")
					.replace(/[^ -~]/g, "?"),
				"ascii",
			).toString("hex");
			const size = Math.min(
				[15, 30, 26, 17, 14, 12, 10][i],
				Math.floor(830 / Math.max(1, line.length)),
			);
			return `BT /F ${Math.max(5, size)} Tf 54 ${690 - i * 77} Td <${value}> Tj ET`;
		})
		.join("\n");
	const objects = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F 4 0 R >> >> /Contents 5 0 R >>",
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
		`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
	];
	let pdf = "%PDF-1.4\n",
		xref = "xref\n0 6\n0000000000 65535 f \n";
	for (const [i, obj] of objects.entries()) {
		xref += `${pdf.length.toString().padStart(10, "0")} 00000 n \n`;
		pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
	}
	return Buffer.from(
		pdf +
			xref +
			`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`,
	).toString("base64");
}
