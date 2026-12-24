import { z } from "zod";
import { pageSize } from "./pagination.js";
import { attendanceStatus } from "./workshops.js";

const count = z.number().int().nonnegative();
export const supportResult = z.strictObject({ revision: count });
export const supportScope = z.strictObject({ scope: z.uuid() });
export const reportQuery = z.strictObject({
	support: z.enum(["open", "paused"]).optional(),
	enrollment: z.uuid().optional(),
	scope: z.uuid(),
	size: pageSize.optional(),
	after: z.uuid().optional(),
	q: z.string().trim().max(100).optional(),
});
const trigger = z.enum(["missed", "inactive", "failed"]);
export const progressEvidence = z.strictObject({
	work: z.array(
		z.strictObject({
			id: z.uuid(),
			title: z.string(),
			kind: z.enum(["assignment", "project", "assessment"]),
			submitted: z.boolean(),
		}),
	),
	sessions: z.array(
		z.strictObject({
			id: z.uuid(),
			title: z.string(),
			starts: z.iso.datetime({ offset: true }),
			status: attendanceStatus.nullable(),
			credited: z.boolean(),
		}),
	),
	support: z.array(trigger),
});
export const supportRecord = z.strictObject({
	id: z.uuid(),
	kind: trigger,
	evidence: z.iso.datetime(),
	state: z.enum(["open", "acknowledged", "resolved"]),
	plan: z.string(),
	revision: count,
});
export const supportChange = z.strictObject({
	scope: z.uuid(),
	revision: count,
	state: z.enum(["acknowledged", "resolved"]),
	plan: z.string().trim().min(1).max(1200),
	reason: z.string().trim().min(1).max(300),
});
export const supportPause = z.strictObject({
	scope: z.uuid(),
	until: z.iso.datetime().nullable(),
	reason: z.string().trim().min(1).max(300),
	revision: count,
});
export const reportRow = z.strictObject({
	publishedOverall: z.number().nullable().optional(),
	assessment: z.number().nullable().optional(),
	id: z.uuid(),
	name: z.string(),
	total: count,
	completed: count,
	overdue: count,
	blockers: count,
	present: count,
	held: count,
	pending: count,
	oldest: z.iso.datetime().nullable(),
	support: z.array(supportRecord),
	paused: z.iso.datetime().nullable(),
	pauseRevision: count,
});
export const reportPage = z.strictObject({
	asOf: z.iso.datetime(),
	active: count,
	measured: count,
	required: count,
	completed: count,
	present: count,
	held: count,
	pending: count,
	oldest: z.iso.datetime().nullable(),
	support: count,
	assessment: z.number().nullable(),
	assessed: count,
	activity: z.array(count).length(7),
	items: z.array(reportRow),
	next: z.uuid().nullable(),
	canManage: z.boolean(),
	localSupport: z.boolean(),
});
export const auditTopic = z.enum([
	"workshop",
	"attendance",
	"graduation",
	"certificate",
	"export",
	"support",
	"ranking",
]);
export const auditFilter = z.strictObject({
	scope: z.uuid().optional(),
	topic: auditTopic.optional(),
	day: z.iso.date().optional(),
	size: pageSize.optional(),
	after: z.uuid().optional(),
});
export const auditPage = z.strictObject({
	items: z.array(
		z.strictObject({
			id: z.uuid(),
			actor: z.string(),
			scopeName: z.string(),
			action: z.string(),
			reason: z.string(),
			at: z.iso.datetime(),
		}),
	),
	next: z.uuid().nullable(),
});
export type ReportQuery = z.infer<typeof reportQuery>;
