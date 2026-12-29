import { z } from "zod";

const count = z.number().int().min(1).max(100);
export const operatingRules = z
	.strictObject({
		requiredProjects: z.number().int().min(1).max(30),
		teamMin: count,
		teamMax: count,
		allowExceptions: z.boolean(),
		missed: count,
		failed: count,
		inactiveDays: count,
		reminderHours: z.number().int().min(1).max(168),
	})
	.refine((x) => x.teamMin <= x.teamMax);
export const initialRules = operatingRules.parse({
	requiredProjects: 3,
	teamMin: 3,
	teamMax: 5,
	allowExceptions: true,
	missed: 2,
	failed: 2,
	inactiveDays: 2,
	reminderHours: 24,
});
export const businessPolicy = z.strictObject({
	revision: z.number().int().nonnegative(),
	rules: operatingRules,
});
export const publishRules = businessPolicy.extend({
	reason: z.string().trim().min(5).max(500),
});

export const gradingChange = z.strictObject({
	grant: z.uuid(),
	revision: z.number().int().nonnegative(),
	enabled: z.boolean(),
	reason: z.string().trim().min(5).max(500),
});
export const gradingList = z.strictObject({
	items: z.array(
		z.strictObject({
			grant: z.uuid(),
			name: z.string(),
			enabled: z.boolean(),
			revision: z.number().int(),
		}),
	),
	next: z.uuid().nullable(),
});
