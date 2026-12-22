import { z } from "zod";
import { lesson, material } from "./content.js";

const positive = z.number().int().positive();
const label = z.string().trim().min(1).max(160);
const reason = z.string().trim().min(3).max(500);
const ref = z.strictObject({ id: z.uuid(), title: label });
export const migration = z.strictObject({
	scope: z.uuid(),
	source: z.uuid(),
	target: z.uuid(),
	revision: positive,
});
export const migrationPreview = z.strictObject({
	source: z.array(ref),
	target: z.array(ref),
	learners: z.number().int(),
	progress: z.number().int(),
	releases: z.number().int(),
	attempts: z.number().int().nonnegative(),
	digest: z.string(),
});
export const migrationCommit = migration.extend({
	idempotencyKey: z.uuid(),
	reason,
	digest: z.string().length(64),
	mapping: z.array(z.strictObject({ from: z.uuid(), to: z.uuid() })),
});
const timing = {
	opens: z.iso.datetime(),
	due: z.iso.datetime(),
	closes: z.iso.datetime(),
	attempts: positive.max(100),
};
export const releaseInput = z.strictObject({
	...timing,
	scope: z.uuid(),
	version: z.uuid(),
	lesson: z.uuid(),
	required: z.boolean(),
	upcoming: z.boolean(),
	ai: z.enum(["assisted", "guided", "independent"]),
	late: z.enum(["allow", "deny"]),
	minutes: positive.max(1440).nullable(),
	visibility: z.enum(["on-review", "after-close"]),
});
export const releaseChange = z.strictObject({ revision: positive, reason });
export const grantWindow = z.union([
	releaseChange.extend({ ...timing, enrollment: z.uuid() }),
	releaseChange.extend({ ...timing, team: z.uuid() }),
]);
export const activity = releaseInput.extend({
	category: z.enum(["lesson", "assessment", "task"]).optional(),
	id: z.uuid(),
	title: label,
	revision: positive,
	status: z.enum(["draft", "scheduled", "open", "closed"]),
	reason: z.string().nullable(),
	overridden: z.boolean(),
});
export const schedule = z.strictObject({
	start: z.iso.date(),
	end: z.iso.date(),
	version: z.uuid(),
	teams: z.array(ref.extend({ release: z.uuid() })).optional(),
	lessons: z.array(ref),
	activities: z.array(activity),
});

export const publicLesson = lesson.omit({ evaluatorNotes: true }).extend({
	courseId: z.uuid(),
	moduleId: z.uuid(),
	course: label,
	module: label,
	resources: z.array(material),
	complete: z.boolean(),
	checkState: z.enum(["required", "review"]).optional(),
	locked: z.boolean(),
});
export const pathway = z.strictObject({
	revision: positive,
	enrollment: z.uuid(),
	scope: z.uuid(),
	version: z.uuid(),
	title: label,
	track: label,
	cohort: label,
	start: z.iso.date(),
	end: z.iso.date(),
	lessons: z.array(publicLesson),
	activities: z.array(activity),
	progress: z.array(
		z.strictObject({
			lesson: z.uuid(),
			resource: z.uuid(),
			visited: z.boolean(),
			confirmed: z.boolean(),
			revision: positive,
		}),
	),
	reflections: z.array(
		z.strictObject({
			lesson: z.uuid(),
			reflection: z.string(),
			blocker: z.string(),
			revision: positive,
		}),
	),
	events: z.array(
		z.strictObject({ day: positive, label: z.string(), workshop: z.boolean() }),
	),
	notices: z.array(z.string()),
});
export const learningHome = z.strictObject({
	paths: z.array(
		z.strictObject({
			id: z.uuid(),
			track: label,
			cohort: label,
			version: z.uuid(),
		}),
	),
});
export const materialRequest = z.strictObject({
	version: z.uuid(),
	resource: z.uuid(),
});
export const syncEntry = z.strictObject({
	idempotencyKey: z.uuid(),
	enrollment: z.uuid(),
	version: z.uuid(),
	lesson: z.uuid(),
	revision: z.number().int().nonnegative(),
	resource: z.uuid().optional(),
	action: z.enum(["visit", "confirm", "reflect"]),
	reflection: z.string().max(2000).optional(),
	blocker: z.string().max(1000).optional(),
});
export const syncBatch = z.strictObject({
	changes: z.array(syncEntry).min(1).max(25),
});
export type Pathway = z.infer<typeof pathway>;
export type Activity = z.infer<typeof activity>;
export type SyncEntry = z.infer<typeof syncEntry>;
