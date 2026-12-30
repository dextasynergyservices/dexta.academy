import { z } from "zod";
import { channelId, sendChat } from "./chat.js";
import { pageSize } from "./pagination.js";

const id = z.uuid(),
	revision = z.number().int().positive(),
	body = sendChat.shape.body;
export const roomInput = z.strictObject({ room: channelId });
export const threadQuery = roomInput.extend({
	thread: id.optional(),
	search: z.string().trim().max(100).optional(),
	sort: z.enum(["recent", "answered", "open"]).optional(),
	size: pageSize.optional(),
	before: id.optional(),
});
export const askQuestion = roomInput.extend({ id, body });
export const postAnswer = z.strictObject({ id, body, reply: id.nullable() });
export const changePost = z.discriminatedUnion("action", [
	z.strictObject({ action: z.literal("edit"), body, revision }),
	z.strictObject({ action: z.literal("delete"), revision }),
	z.strictObject({ action: z.literal("verify"), revision }),
	z.strictObject({ action: z.enum(["resolve", "reopen"]), revision }),
]);
export const discussionPost = z.strictObject({
	id,
	author: id.nullable(),
	name: z.string(),
	body: z.string().nullable(),
	at: z.iso.datetime(),
	revision,
	reply: id.nullable(),
	verified: z.boolean(),
});
export const threadItem = z.strictObject({
	question: discussionPost,
	resolved: z.boolean(),
	answers: z.number().int().nonnegative(),
});
export const unansweredPreview = z.array(
	z.strictObject({
		room: channelId,
		title: z.string(),
		count: z.number().int().positive(),
		oldest: z.iso.datetime(),
	}),
);
export const discussionPage = z.strictObject({
	items: z.array(threadItem),
	next: id.nullable(),
	mentor: z.boolean(),
	writable: z.boolean(),
});
export const answersPage = z.strictObject({
	items: z.array(discussionPost),
	next: id.nullable(),
});
export const reportReason = z.enum(["harassment", "spam", "unsafe", "other"]);
const reason = z.string().trim().min(3).max(500);
export const reportContent = z.strictObject({
	kind: z.enum(["post", "message"]),
	target: id,
	category: reportReason,
	reason,
});
export const moderate = z.strictObject({
	action: z.enum(["dismiss", "hide", "remove", "mute", "unmute"]),
	reason,
	revision,
});
export const reportQueue = z.array(
	z.strictObject({
		id,
		kind: reportContent.shape.kind,
		category: reportReason,
		reason,
		content: z.string(),
		room: z.string(),
		at: z.iso.datetime(),
		status: z.enum(["pending", "dismiss", "hide", "remove"]),
		revision,
		muted: z.boolean(),
	}),
);
export type DiscussionPost = z.infer<typeof discussionPost>;
export type ThreadItem = z.infer<typeof threadItem>;
export type ReportItem = z.infer<typeof reportQueue>[number];
export type ReportTarget = Pick<
	z.infer<typeof reportContent>,
	"kind" | "target"
>;
export type Moderate = z.infer<typeof moderate>;
export const blockDirect = z.strictObject({ blocked: z.boolean() });
export const chatFiles = z.array(
	z.strictObject({
		id,
		mime: z.string(),
		bytes: z.number().int(),
		at: z.iso.datetime(),
	}),
);
export const announcements = z.array(
	z.strictObject({ id, kind: z.string(), at: z.iso.datetime() }),
);
