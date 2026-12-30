import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	integer,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
export const chatChannels = pgTable("chat_channels", {
	id: text().primaryKey(),
	latest: integer().notNull().default(0),
});
const room = () =>
	text()
		.notNull()
		.references(() => chatChannels.id);
const person = () =>
	uuid()
		.notNull()
		.references(() => user.id);
export const messages = pgTable(
	"chat_messages",
	{
		id: uuid().primaryKey().defaultRandom(),
		channel_id: room(),
		author_id: person(),
		client_id: uuid().notNull(),
		position: integer().notNull(),
		body: text().notNull(),
		reply_id: uuid(),
		created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		uniqueIndex("chat_dedup").on(t.channel_id, t.author_id, t.client_id),
		uniqueIndex("chat_order").on(t.channel_id, t.position),
		index("chat_rate").on(t.author_id, t.created_at),
		check("message_length", sql`length(${t.body}) between 1 and 2000`),
	],
);
export const chatMarkers = pgTable(
	"chat_markers",
	{
		channel_id: room(),
		user_id: person(),
		position: integer().notNull().default(0),
		muted: boolean().notNull().default(false),
	},
	(t) => [
		primaryKey({ columns: [t.channel_id, t.user_id] }),
		check("marker_position", sql`${t.position}>=0`),
	],
);

export const messageReactions = pgTable(
	"chat_reactions",
	{
		message_id: uuid()
			.notNull()
			.references(() => messages.id),
		user_id: person(),
		emoji: text().notNull(),
	},
	(t) => [
		primaryKey({ columns: [t.message_id, t.user_id] }),
		check(
			"chat_reaction_allowed",
			sql`${t.emoji} in ('👍','❤️','😂','🎉','👏','💡')`,
		),
	],
);
export const messagePins = pgTable(
	"chat_pins",
	{
		message_id: uuid()
			.notNull()
			.references(() => messages.id),
		user_id: person(),
	},
	(t) => [primaryKey({ columns: [t.user_id, t.message_id] })],
);
