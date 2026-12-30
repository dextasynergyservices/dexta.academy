import { z } from "zod";
import { pageSize, rosterSort } from "./pagination.js";
export const enrollmentState = z.enum([
	"active",
	"suspended",
	"completed",
	"withdrawn",
	"transferred",
]);
export const enrollmentAction = z.enum([
	"transfer",
	"suspend",
	"reinstate",
	"withdraw",
	"complete",
]);
const transferLesson = z.strictObject({
	id: z.uuid(),
	title: z.string(),
	objectives: z.string(),
});
export const transferRequest = z.strictObject({ destination: z.uuid() });
export const transferPreview = z.strictObject({
	source: z.uuid().nullable(),
	target: z.uuid().nullable(),
	required: z.boolean(),
	completed: z.array(transferLesson),
	lessons: z.array(transferLesson),
});
export const transferApproval = z.strictObject({
	source: z.uuid(),
	target: z.uuid(),
	matches: z.array(z.strictObject({ from: z.uuid(), to: z.uuid() })),
});
export const enrollmentChange = z.strictObject({
	action: enrollmentAction,
	reason: z.string().trim().min(3).max(500),
	revision: z.number().int().positive(),
	destination: z.uuid().optional(),
	credit: transferApproval.optional(),
});
export const enroll = z.strictObject({
	scope: z.uuid(),
	userId: z.uuid(),
	reason: z.string().trim().min(3).max(500),
});
export const rosterQuery = z.strictObject({
	attention: z.enum(["delayed", "blocked", "awaiting"]).optional(),
	scope: z.uuid().optional(),
	q: z.string().trim().max(100).optional(),
	state: enrollmentState.optional(),
	size: pageSize.optional(),
	sort: rosterSort.optional(),
	after: z.uuid().optional(),
});
export const rosterExport = rosterQuery
	.omit({ after: true, sort: true, size: true })
	.extend({
		ids: z.array(z.uuid()).min(1).max(500).optional(),
		scope: z.uuid(),
		support: z.enum(["open", "paused"]).optional(),
	});
export const rosterCsv = z.strictObject({ csv: z.string() });
export const rosterRow = z.strictObject({
	day: z.number().int().optional(),
	days: z.number().int().positive().optional(),
	id: z.uuid(),
	scope: z.uuid(),
	name: z.string(),
	cohort: z.string(),
	track: z.string(),
	state: enrollmentState,
	revision: z.number().int(),
	canManage: z.boolean(),
	canTransfer: z.boolean(),
	summary: z
		.strictObject({
			total: z.number().int(),
			completed: z.number().int(),
			pendingReview: z.number().int().optional(),
			overdue: z.number().int(),
			blockers: z.number().int(),
		})
		.optional(),
});
export const projectTotals = z.strictObject({
	total: z.number().int().nonnegative(),
	reviewed: z.number().int().nonnegative(),
});
const previewRow = rosterRow.pick({
	id: true,
	scope: true,
	name: true,
	track: true,
	summary: true,
});
export const staffTotals = z.strictObject({
	academy: z
		.strictObject({
			integrationSetup: z
				.strictObject({
					storage: z.boolean(),
					mail: z.boolean(),
					github: z.boolean(),
					monitoring: z.boolean(),
				})
				.optional(),
			learners: z.number().int(),
			cohorts: z.number().int(),
			pending: z.number().int(),
			reviews: z.array(previewRow),
			support: z.array(previewRow),
		})
		.optional(),
	measured: z.number().int().nonnegative(),
	average: z.number().nullable(),
	checks: z.number().int().nonnegative(),
	attention: z.number().int().nonnegative(),
	total: z.number().int().nonnegative(),
	tracks: z.number().int().nonnegative(),
});
export const roster = z.strictObject({
	activity: z
		.array(
			z.strictObject({
				date: z.iso.date(),
				confirmed: z.number().int().nonnegative(),
			}),
		)
		.length(7)
		.optional(),
	items: z.array(rosterRow),
	next: z.uuid().nullable(),
});
export const staffList = z.strictObject({
	deadlines: z
		.array(
			z.strictObject({
				id: z.uuid(),
				title: z.string(),
				track: z.string(),
				due: z.iso.datetime(),
				task: z.boolean(),
			}),
		)
		.optional(),
	workshops: z
		.array(
			z.strictObject({
				id: z.uuid(),
				cohort: z.string(),
				scope: z.uuid().optional(),
				label: z.string(),
				date: z.iso.date(),
			}),
		)
		.optional(),
	scopes: z.array(
		z.strictObject({
			id: z.uuid(),
			name: z.string(),
			cohortId: z.uuid(),
			canManage: z.boolean(),
		}),
	),
});
export type RosterRow = z.infer<typeof rosterRow>;
