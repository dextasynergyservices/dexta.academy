import { pino } from "pino";
import { expect, it } from "vitest";
import { logRedaction } from "./log-redaction.js";

it("preserves request correlation without academic, hiring or credential fields", () => {
	let line = "";
	const logger = pino(
		{ redact: logRedaction },
		{
			write: (value: string) => {
				line += value;
			},
		},
	);
	const privateData = {
		answers: ["synthetic-private"],
		feedback: "synthetic-private",
		rationale: "synthetic-private",
		accessToken: "synthetic-private",
		signedUrl: "synthetic-private",
		grade: 81.55,
	};
	logger.info({
		requestId: "sample",
		...privateData,
		detail: { ...privateData, data: privateData },
	});
	expect(JSON.parse(line)).toMatchObject({
		requestId: "sample",
		detail: { data: {} },
	});
	expect(line).not.toContain("synthetic-private");
	expect(line).not.toContain("81.55");
});
