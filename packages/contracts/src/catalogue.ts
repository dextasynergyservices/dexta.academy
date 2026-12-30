import { z } from "zod";
import { nameSort, pageSize } from "./pagination.js";

const code = z.string().regex(/^[A-Z][A-Z0-9_-]{1,31}$/);
const detail = {
	name: z.string().trim().min(1).max(100),
	description: z.string().trim().max(1200),
};
const competencies = z
	.array(z.string().trim().min(1).max(80))
	.max(40)
	.refine(
		(values) =>
			new Set(values.map((v) => v.toLowerCase())).size === values.length,
	);
const revision = z.number().int().positive();
const durationDays = z.number().int().positive().max(2147483647).optional();
export const programInput = z.strictObject({ code, ...detail, durationDays });
export const trackInput = programInput.omit({ durationDays: true }).extend({
	programId: z.uuid(),
	competencies,
});
export const archiveInput = z.strictObject({
	revision,
	reason: z.string().trim().min(3).max(500),
});
export const programEdit = z.strictObject({
	...detail,
	revision,
	durationDays,
});
export const trackEdit = programEdit
	.omit({ durationDays: true })
	.extend({ competencies });
export const catalogueItem = z.strictObject({
	id: z.uuid(),
	code,
	...detail,
	revision,
	archived: z.boolean(),
	programId: z.uuid().nullable(),
	competencies,
	trackCount: z.number().int(),
	activeVersion: z.string().nullable(),
	durationDays,
	moduleCount: z.number().int().nonnegative().optional(),
	learnerCount: z.number().int().nonnegative().optional(),
});
export const cataloguePage = z.strictObject({
	items: z.array(catalogueItem),
	next: z.uuid().nullable(),
	canCreate: z.boolean(),
});
export const catalogueQuery = z.strictObject({
	size: pageSize.optional(),
	sort: nameSort.optional(),
	after: z.uuid().optional(),
	q: z.string().trim().max(100).optional(),
	status: z.enum(["all", "active", "archived"]).optional(),
});
export const tracksQuery = catalogueQuery.extend({ programId: z.uuid() });
export type CatalogueItem = z.infer<typeof catalogueItem>;
