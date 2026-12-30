import { z } from "zod";
import { channelId } from "./chat.js";
import { pageSize } from "./pagination.js";

const id = z.uuid();
export const alertKind = z.enum([
	"mention",
	"reply",
	"team",
	"release",
	"result",
	"feedback",
	"due",
	"workshop",
]);
export const alertPreferences = z.strictObject({
	revision: z.number().int().nonnegative(),
	mention: z.boolean(),
	reply: z.boolean(),
	team: z.boolean(),
	feedback: z.boolean(),
	digest: z.boolean(),
});
export const inboxQuery = z.strictObject({
	kind: alertKind.optional(),
	size: pageSize.optional(),
	before: id.optional(),
	filter: z.enum(["all", "unread"]).optional(),
});
const alertRole = z.enum(["learner", "mentor", "lead"]);
const alertPage = z.enum([
	"community",
	"learn",
	"projects",
	"profile",
	"teams",
	"home",
]);
const badges = z
	.array(
		z.strictObject({
			role: alertRole,
			page: alertPage,
			count: z.number().int().positive(),
		}),
	)
	.optional();
export const inboxItem = z.strictObject({
	id,
	kind: alertKind,
	group: id.optional(),
	page: alertPage.optional(),
	created: z.iso.datetime(),
	read: z.boolean(),
});
export const inboxPage = z.strictObject({
	badges,
	deliveryFailed: z.boolean().optional(),
	items: z.array(inboxItem),
	next: id.nullable(),
	unread: z.number().int().nonnegative(),
	preferences: alertPreferences,
});
export const readAlerts = z.union([
	z.strictObject({ id }),
	z.strictObject({ through: id }),
]);
export const alertLink = z.strictObject({
	role: alertRole,
	enrollment: id.optional(),
	record: id.optional(),
	target: z
		.enum(["team", "project", "test", "lesson", "workshop", "message", "post"])
		.optional(),
	page: alertPage,
	room: channelId.nullable(),
});
export const alertEvent = z.strictObject({
	v: z.literal(1),
	event: z.enum([
		"notification.created",
		"notification.updated",
		"notification.ready",
	]),
});
export const alertCount = z.strictObject({
	badges,
	unread: z.number().int().nonnegative(),
});
export type AlertPreferences = z.infer<typeof alertPreferences>;
export type AlertKind = z.infer<typeof alertKind>;
export type InboxPage = z.infer<typeof inboxPage>;
