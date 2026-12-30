import { z } from "zod";
import { nameSort, pageSize } from "./pagination.js";

const limit = z.number().int().min(1).max(100000);
export const cohortState = z.enum([
	"draft",
	"scheduled",
	"active",
	"completed",
	"archived",
	"cancelled",
]);
export const cohortAction = z.enum([
	"schedule",
	"activate",
	"complete",
	"archive",
	"cancel",
]);
export const lifecycle = z.strictObject({
	revision: z.number().int().positive(),
	reason: z.string().trim().min(3).max(500),
});
export const cohortFields = z.strictObject({
	name: z.string().trim().min(1).max(100),
	start: z.iso.date(),
	end: z.iso.date(),
	capacity: limit,
	offerings: z
		.array(
			z.strictObject({
				trackId: z.uuid(),
				capacity: limit,
				curriculumId: z.uuid().nullable(),
				policyId: z.uuid().nullable(),
				mentors: z.array(z.uuid()).max(100),
			}),
		)
		.min(1)
		.max(100),
	calendar: z
		.array(
			z.strictObject({
				day: z.number().int().positive(),
				label: z.string().trim().min(1).max(120),
				workshop: z.boolean(),
			}),
		)
		.max(500),
});
export const createCohort = cohortFields.extend({ programId: z.uuid() });
export const editCohort = cohortFields.extend({
	revision: z.number().int().positive(),
});
export const cohortHeader = cohortFields
	.pick({ name: true, start: true, end: true, capacity: true })
	.extend({
		id: z.uuid(),
		programId: z.uuid(),
		revision: z.number().int(),
		state: cohortState,
		timezone: z.literal("Africa/Lagos"),
	});
export const cohortDetail = cohortHeader.extend({
	offerings: z.array(
		cohortFields.shape.offerings.element.extend({
			scope: z.uuid(),
			curriculumVersion: z.number().int().nullable(),
			policyVersion: z.number().int().nullable(),
			name: z.string(),
		}),
	),
	calendar: cohortFields.shape.calendar,
	blockers: z.array(
		z.enum(["curriculum", "policy", "mentor", "calendar", "archived"]),
	),
});
export const cohortPage = z.strictObject({
	items: z.array(cohortHeader),
	next: z.uuid().nullable(),
});
export const cohortFilter = z.strictObject({
	size: pageSize.optional(),
	sort: nameSort.optional(),
	after: z.uuid().optional(),
	programId: z.uuid().optional(),
	q: z.string().max(100).optional(),
	state: cohortState.optional(),
});
export const offeringOptions = z.strictObject({
	tracks: z.array(
		z.strictObject({
			id: z.uuid(),
			name: z.string(),
			versions: z.array(
				z.strictObject({
					id: z.uuid(),
					kind: z.enum(["policy", "curriculum"]),
					version: z.number().int(),
				}),
			),
		}),
	),
	mentors: z.array(z.strictObject({ id: z.uuid(), name: z.string() })),
});
export type CohortDetail = z.infer<typeof cohortDetail>;
export type CohortFields = z.infer<typeof cohortFields>;
export type CohortOptions = z.infer<typeof offeringOptions>;
export type CohortAction = z.infer<typeof cohortAction>;
export const watDay = (start: string, day: number) => {
	if (!Number.isSafeInteger(day) || day < 1) return "";
	const local = new Date(
		Date.parse(`${start}T00:00:00Z`) + (day - 1) * 86400000,
	);
	return Number.isFinite(local.getTime()) && local.getUTCFullYear() <= 9999
		? local.toISOString().slice(0, 10)
		: "";
};
