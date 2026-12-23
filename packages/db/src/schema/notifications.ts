import { sql } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { cohortTracks } from "./cohorts.js";

const stamp = () => timestamp({ withTimezone: true });
const recipient = () =>
	uuid()
		.notNull()
		.references(() => user.id);
export const notifications = pgTable(
	"notifications",
	{
		id: uuid().primaryKey().defaultRandom(),
		recipient: recipient(),
		scope_id: uuid()
			.notNull()
			.references(() => cohortTracks.id),
		role: text().notNull(),
		kind: text().notNull(),
		event_key: text().notNull(),
		room: text(),
		source: uuid(),
		created_at: stamp().notNull().defaultNow(),
		read_at: stamp(),
		dispatched_at: stamp(),
	},
	(t) => [
		uniqueIndex("notification_event").on(t.recipient, t.event_key),
		index("notification_inbox").on(t.recipient, t.created_at, t.id),
		index("notification_unread")
			.on(t.recipient, t.scope_id)
			.where(sql`${t.read_at} is null`),
		index("notification_pending")
			.on(t.created_at)
			.where(sql`${t.dispatched_at} is null`),
	],
);
export const notificationPreferences = pgTable("notification_preferences", {
	recipient: recipient().primaryKey(),
	revision: integer().notNull().default(1),
	mention: boolean().notNull().default(true),
	reply: boolean().notNull().default(true),
	team: boolean().notNull().default(true),
	feedback: boolean().notNull().default(true),
	digest: boolean().notNull().default(false),
});
