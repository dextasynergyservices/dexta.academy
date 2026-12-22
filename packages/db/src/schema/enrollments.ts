import { sql } from "drizzle-orm";
import {
	pgTable,
	uuid,
	integer,
	text,
	timestamp,
	uniqueIndex,
	index,
	check,
} from "drizzle-orm/pg-core";
import { cohorts, cohortTracks } from "./cohorts.js";
import { user } from "./auth.js";
export const enrollments = pgTable(
	"enrollments",
	{
		id: uuid().primaryKey().defaultRandom(),
		cohort_id: uuid()
			.notNull()
			.references(() => cohorts.id),
		scope_id: uuid()
			.notNull()
			.references(() => cohortTracks.id),
		user_id: uuid()
			.notNull()
			.references(() => user.id),
		state: text().notNull().default("active"),
		revision: integer().notNull().default(1),
		created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		uniqueIndex("primary_enrollment")
			.on(t.cohort_id, t.user_id)
			.where(sql`${t.state} in ('active','suspended','completed')`),
		index("roster_scope").on(t.scope_id, t.id),
		check(
			"enrollment_state",
			sql`${t.state} in ('active','suspended','completed','withdrawn','transferred')`,
		),
	],
);
