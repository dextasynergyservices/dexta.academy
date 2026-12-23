import { sql } from "drizzle-orm";
import {
	type AnyPgColumn,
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
import { files } from "./academy.js";
import { user } from "./auth.js";
import { chatChannels, messages } from "./chat.js";
import { cohorts, cohortTracks } from "./cohorts.js";

const key = () => uuid().primaryKey().defaultRandom();
const actor = () =>
	uuid()
		.notNull()
		.references(() => user.id);
const room = () =>
	text()
		.notNull()
		.references(() => chatChannels.id);
const time = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const rev = () => integer().notNull().default(1);
export const directBlocks = pgTable(
	"direct_blocks",
	{ channel_id: room(), user_id: actor(), blocked: boolean().notNull() },
	(t) => [primaryKey({ columns: [t.channel_id, t.user_id] })],
);
export const chatAttachments = pgTable("chat_attachments", {
	message_id: uuid()
		.primaryKey()
		.references(() => messages.id),
	file_id: uuid()
		.notNull()
		.references(() => files.id),
});
export const discussionThreads = pgTable(
	"discussion_threads",
	{
		id: key(),
		channel_id: room(),
		resolved: boolean().notNull().default(false),
		created_at: time(),
	},
	(t) => [index("thread_room").on(t.channel_id, t.created_at, t.id)],
);
export const discussionPosts = pgTable(
	"discussion_posts",
	{
		id: key(),
		thread_id: uuid()
			.notNull()
			.references(() => discussionThreads.id),
		author_id: actor(),
		body: text().notNull(),
		reply_id: uuid().references((): AnyPgColumn => discussionPosts.id),
		revision: rev(),
		verified_by: uuid().references(() => user.id),
		deleted: boolean().notNull().default(false),
		created_at: time(),
	},
	(t) => [
		index("thread_posts").on(t.thread_id, t.created_at, t.id),
		check("post_size", sql`length(${t.body}) between 1 and 2000`),
	],
);
export const postRevisions = pgTable(
	"discussion_revisions",
	{
		post_id: uuid()
			.notNull()
			.references(() => discussionPosts.id),
		revision: integer().notNull(),
		body: text().notNull(),
		actor_id: actor(),
		created_at: time(),
	},
	(t) => [primaryKey({ columns: [t.post_id, t.revision] })],
);
export const moderationReports = pgTable(
	"moderation_reports",
	{
		id: key(),
		channel_id: room(),
		cohort_id: uuid()
			.notNull()
			.references(() => cohorts.id),
		scope_id: uuid().references(() => cohortTracks.id),
		post_id: uuid().references(() => discussionPosts.id),
		message_id: uuid().references(() => messages.id),
		reporter_id: actor(),
		subject_id: actor(),
		category: text().notNull(),
		reason: text().notNull(),
		content: text().notNull(),
		status: text().notNull().default("pending"),
		revision: rev(),
		created_at: time(),
	},
	(t) => [
		check("report_target", sql`num_nonnulls(${t.post_id},${t.message_id})=1`),
		check(
			"report_status",
			sql`${t.status} in ('pending','hide','remove','dismiss')`,
		),
		index("moderation_queue").on(t.cohort_id, t.status, t.created_at),
		uniqueIndex("reported_post").on(t.post_id, t.reporter_id),
		uniqueIndex("reported_message").on(t.message_id, t.reporter_id),
	],
);
export const moderationActions = pgTable("moderation_actions", {
	id: key(),
	report_id: uuid()
		.notNull()
		.references(() => moderationReports.id),
	actor_id: actor(),
	action: text().notNull(),
	reason: text().notNull(),
	created_at: time(),
});
export const channelRestrictions = pgTable(
	"channel_restrictions",
	{
		channel_id: room(),
		user_id: actor(),
		report_id: uuid()
			.notNull()
			.references(() => moderationReports.id),
		restricted: boolean().notNull(),
	},
	(t) => [primaryKey({ columns: [t.channel_id, t.user_id] })],
);
