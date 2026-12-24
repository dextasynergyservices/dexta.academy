import { z } from "zod";
import { pageSize } from "./pagination.js";

const line = (max: number) => z.string().trim().min(1).max(max);
const session = z.strictObject({
	title: line(120),
	facilitator: line(120),
	location: line(240),
	remote: z.boolean(),
	agenda: line(2000),
	starts: z.iso.datetime(),
	ends: z.iso.datetime(),
});
const tracks = z.array(z.uuid()).min(1).max(100);
export const learnerWorkshops = z.array(
	session.extend({
		id: z.uuid(),
		revision: z.number().int().positive(),
		summary: z.string(),
		assignment: z.uuid().nullable(),
	}),
);
export const agendaTopics = z.strictObject({
	questions: z.number().int(),
	blockers: z.number().int(),
	incomplete: z.number().int(),
	reviews: z.number().int(),
});
export const workshopChange = z.strictObject({
	id: z.uuid(),
	revision: z.number().int().nonnegative(),
	reason: line(500),
	scopes: tracks,
	plannedDay: z.number().int().positive().nullable(),
	// A cancellation cannot silently change the published agenda.
	session: session.nullable(),
});
export const workshopList = z.strictObject({
	topics: agendaTopics.optional(),
	start: z.iso.date(),
	end: z.iso.date(),
	planned: z.array(
		z.strictObject({ day: z.number().int().positive(), label: z.string() }),
	),
	sessions: z.array(
		session.extend({
			id: z.uuid(),
			scopes: tracks,
			trackNames: z.array(z.string()).optional(),
			plannedDay: z.number().int().positive().nullable(),
			revision: z.number().int().positive(),
			cancelled: z.boolean(),
			editable: z.boolean(),
		}),
	),
});
export type WorkshopChange = z.infer<typeof workshopChange>;
export type WorkshopList = z.infer<typeof workshopList>;
export const attendanceStatus = z.enum([
	"pending",
	"present",
	"absent",
	"excused",
	"proposed",
	"equivalent",
]);
export const attendanceQuery = z.strictObject({
	scope: z.uuid(),
	size: pageSize.optional(),
	q: z.string().trim().max(100).optional(),
	after: z.uuid().optional(),
});
export const workshopFollowup = z.strictObject({
	summary: z.string().trim().max(2000),
	assignment: z.uuid().nullable(),
	revision: z.number().int().nonnegative(),
});
export const publishFollowup = workshopFollowup.extend({
	scope: z.uuid(),
	sessionRevision: z.number().int().positive(),
	reason: line(500),
});
export const attendanceChange = z.strictObject({
	retrospective: z.string().trim().max(1000).optional(),
	scope: z.uuid(),
	enrollment: z.uuid(),
	revision: z.number().int().nonnegative(),
	sessionRevision: z.number().int().positive(),
	status: attendanceStatus,
	reason: line(500),
	evidence: z.string().trim().max(500),
});
export const workshopReflection = z.strictObject({
	body: line(1000),
	revision: z.number().int().positive(),
});
export const saveReflection = z.strictObject({
	workshop: z.uuid(),
	body: line(1000),
	revision: z.number().int().nonnegative(),
});
export const attendanceRow = z.strictObject({
	ownProposal: z.boolean().optional(),
	reflection: workshopReflection.nullable().optional(),
	retrospective: z.string(),
	id: z.uuid(),
	name: z.string(),
	revision: z.number().int().nonnegative(),
	status: attendanceStatus,
	checkedIn: z.iso.datetime().nullable(),
	evidence: z.string(),
});
export const attendancePage = z.strictObject({
	followup: workshopFollowup,
	assignments: z.array(z.strictObject({ id: z.uuid(), title: z.string() })),
	canApprove: z.boolean(),
	open: z.boolean(),
	items: z.array(attendanceRow),
	next: z.uuid().nullable(),
});
export const attendanceHistory = z.array(
	z.strictObject({
		reflection: workshopReflection.nullable(),
		required: z.number().int().nonnegative().nullable(),
		credited: z.boolean(),
		canReflect: z.boolean(),
		retrospective: z.string(),
		id: z.uuid(),
		title: z.string(),
		starts: z.iso.datetime(),
		status: attendanceStatus,
		checkedIn: z.iso.datetime().nullable(),
	}),
);
export type AttendanceChange = z.infer<typeof attendanceChange>;
