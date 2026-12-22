import {
	pgTable,
	text,
	uuid,
	integer,
	jsonb,
	timestamp,
	uniqueIndex,
	index,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { tracks } from "./catalogue.js";
import { releasesOfContent } from "./cohorts.js";
export const drafts = pgTable(
	"content_drafts",
	{
		id: uuid().primaryKey().defaultRandom(),
		track_id: uuid()
			.notNull()
			.references(() => tracks.id),
		kind: text().notNull(),
		body: jsonb().notNull(),
		revision: integer().notNull().default(1),
		author: uuid()
			.notNull()
			.references(() => user.id),
		source: uuid().references(() => releasesOfContent.id),
	},
	(t) => [uniqueIndex("one_track_draft").on(t.track_id, t.kind)],
);
export const manifests = pgTable(
	"content_manifests",
	{
		id: uuid()
			.primaryKey()
			.references(() => releasesOfContent.id),
		body: jsonb().notNull(),
		checksum: text().notNull(),
		changelog: text().notNull(),
		author: uuid()
			.notNull()
			.references(() => user.id),
		published_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
	},
	(t) => [index("manifest_digest").on(t.checksum)],
);
