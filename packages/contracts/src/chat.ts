import { z } from "zod";

const uuid = z.uuid();
export const channelId = z
	.string()
	.max(130)
	.regex(
		/^(?:(?:announcements|track|cohort|team):[0-9a-f-]{36}|dm:[0-9a-f-]{36}:[0-9a-f-]{36}|(?:course|lesson):[0-9a-f-]{36}:[0-9a-f-]{36}:[0-9a-f-]{36})$/,
	)
	.refine((key) =>
		key
			.split(":")
			.slice(1)
			.every((part) => uuid.safeParse(part).success),
	);
const number = z.number().int().min(0).max(2147483647);
export const channel = z.strictObject({
	id: channelId,
	kind: z.enum([
		"track",
		"cohort",
		"team",
		"course",
		"lesson",
		"announcements",
		"dm",
	]),
	blocked: z.boolean().optional(),
	notice: z
		.enum(["pending", "hide", "dismiss", "remove", "restricted"])
		.optional(),
	title: z.string(),
	context: z.string(),
	writable: z.boolean(),
	unread: number,
	muted: z.boolean(),
});
export const channels = z.array(channel);
export const sendChat = z.strictObject({
	file: z.uuid().optional(),
	clientMessageId: uuid,
	body: z
		.string()
		.trim()
		.min(1)
		.max(2000)
		.refine((body) =>
			Array.from(body).every(
				(ch) => ch.charCodeAt(0) >= 32 || "\n\r\t".includes(ch),
			),
		),
	reply: uuid.nullable(),
});
export const reaction = z.enum(["👍", "❤️", "😂", "🎉", "👏", "💡"]);
export const reactionCounts = z.array(
	z.strictObject({ emoji: reaction, count: z.number().int().positive() }),
);
export const messageAction = z.discriminatedUnion("kind", [
	z.strictObject({
		message: uuid,
		kind: z.literal("reaction"),
		emoji: reaction.nullable(),
	}),
	z.strictObject({
		message: uuid,
		kind: z.literal("pin"),
		enabled: z.boolean(),
	}),
]);
export const chatMessage = sendChat.extend({
	body: z.string().max(2000),
	hidden: z.boolean().optional(),
	reactions: reactionCounts.optional(),
	mine: reaction.nullable().optional(),
	pinned: z.boolean().optional(),
	attachment: z.strictObject({ mime: z.string(), bytes: number }).optional(),
	quoteName: z.string().nullable().optional(),
	id: uuid,
	channelId,
	author: uuid,
	name: z.string(),
	cursor: number,
	at: z.iso.datetime(),
	quote: z.string().nullable(),
});
export const chatPage = z.strictObject({
	items: z.array(chatMessage),
	more: z.boolean(),
});
export const chatQuery = z.strictObject({
	message: z.uuid().optional(),
	q: z.string().trim().min(1).max(100).optional(),
	pins: z.literal("true").optional(),
	cursor: z
		.string()
		.regex(/^\d{1,10}$/)
		.optional(),
	direction: z.enum(["before", "after"]).optional(),
});
export const readMarker = z.strictObject({
	cursor: number,
	muted: z.boolean().optional(),
});
export const updatedMarker = z.strictObject({
	cursor: number,
	muted: z.boolean(),
});
const frame = z.strictObject({ v: z.literal(1), channelId });
export const chatRequest = z.discriminatedUnion("event", [
	frame.extend({ event: z.literal("subscribe") }),
	frame.extend({ event: z.literal("unsubscribe") }),
	frame.extend({ event: z.literal("message.send"), data: sendChat }),
]);
export const chatEvent = z.discriminatedUnion("event", [
	frame.extend({ event: z.literal("subscribed"), cursor: number }),
	frame.extend({
		event: z.literal("reactions.changed"),
		messageId: uuid,
		reactions: reactionCounts,
	}),
	frame.extend({ event: z.literal("unsubscribed") }),
	frame.extend({ event: z.literal("ack"), message: chatMessage }),
	frame.extend({ event: z.literal("message.created"), message: chatMessage }),
	frame.extend({
		event: z.literal("error"),
		code: z.enum(["denied", "invalid", "retry", "limited"]),
		clientMessageId: uuid.optional(),
	}),
]);
export type Channel = z.infer<typeof channel>;
export type ChatMessage = z.infer<typeof chatMessage>;
export type ChatRequest = z.infer<typeof chatRequest>;
export type ChatEvent = z.infer<typeof chatEvent>;
export type SendChat = z.infer<typeof sendChat>;
