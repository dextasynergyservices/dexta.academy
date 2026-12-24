import { applyDecorators } from "@nestjs/common";
import { ApiQuery } from "@nestjs/swagger";
import { z } from "zod";
import { input } from "./operation.js";

const windowQuery = z.object({
	after: z.uuid().optional(),
	take: z.coerce.number().int().min(1).max(51).optional(),
});
export type ListWindow = z.infer<typeof windowQuery>;
export function listWindow(query: unknown) {
	return input(windowQuery, query);
}
export function ListParameters() {
	return applyDecorators(
		ApiQuery({
			name: "after",
			type: String,
			format: "uuid",
			required: false,
			description: "Exclusive ID of the last displayed row in this scope.",
		}),
		ApiQuery({
			name: "take",
			type: Number,
			required: false,
			description:
				"Fetch 1 to 51 records. Request one extra row to detect another page.",
		}),
	);
}
