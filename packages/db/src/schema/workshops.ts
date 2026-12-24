import { sql } from "drizzle-orm";
import {
	pgTable,
	uuid,
	text,
	timestamp,
	integer,
	boolean,
	primaryKey,
	check,
	index,
} from "drizzle-orm/pg-core";
import { cohorts, cohortTracks } from "./cohorts.js";
import { enrollments } from "./enrollments.js";
import { user } from "./auth.js";
import { definitions } from "./assessment.js";

export const workshops = pgTable(
	"workshops",
	{
		id: uuid().primaryKey(),
		cohort_id: uuid()
			.notNull()
			.references(() => cohorts.id),
		planned_day: integer(),
		title: text().notNull(),
		starts_at: timestamp({ withTimezone: true }).notNull(),
		ends_at: timestamp({ withTimezone: true }).notNull(),
		facilitator: text().notNull(),
		location: text().notNull(),
		remote: boolean().notNull(),
		agenda: text().notNull(),
		cancelled: boolean().notNull().default(false),
		revision: integer().notNull().default(1),
	},
	(t) => [
		index("workshop_calendar").on(t.cohort_id, t.starts_at),
		check(
			"workshop_window",
			sql`${t.starts_at}<${t.ends_at} and ${t.revision}>0 and ${t.planned_day}>0`,
		),
	],
);
export const workshopTracks = pgTable(
	"workshop_tracks",
	{
		workshop_id: uuid()
			.notNull()
			.references(() => workshops.id),
		scope_id: uuid()
			.notNull()
			.references(() => cohortTracks.id),
		summary: text().notNull().default(""),
		assignment_id: uuid().references(() => definitions.id),
		followup_revision: integer().notNull().default(0),
	},
	(t) => [
		primaryKey({ columns: [t.workshop_id, t.scope_id] }),
		index("workshop_scope").on(t.scope_id, t.workshop_id),
	],
);

export const workshopReflections = pgTable(
	"workshop_reflections",
	{
		workshop_id: uuid()
			.notNull()
			.references(() => workshops.id),
		enrollment_id: uuid()
			.notNull()
			.references(() => enrollments.id),
		body: text().notNull(),
		revision: integer().notNull().default(1),
		updated_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		primaryKey({ columns: [t.enrollment_id, t.workshop_id] }),
		check(
			"reflection_valid",
			sql`${t.revision}>0 and length(trim(${t.body})) between 1 and 1000`,
		),
	],
);

export const workshopAttendance = pgTable(
	"workshop_attendance",
	{
		workshop_id: uuid()
			.notNull()
			.references(() => workshops.id),
		enrollment_id: uuid()
			.notNull()
			.references(() => enrollments.id),
		status: text().notNull(),
		evidence: text().notNull(),
		retrospective: text().notNull().default(""),
		checked_in_at: timestamp({ withTimezone: true }),
		confirmed_by: uuid().references(() => user.id),
		recorded_by: uuid()
			.notNull()
			.references(() => user.id),
		recorded_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
		revision: integer().notNull().default(1),
	},
	(t) => [
		primaryKey({ columns: [t.workshop_id, t.enrollment_id] }),
		index("attendance_history").on(t.enrollment_id, t.workshop_id),
		check(
			"attendance_status",
			sql`${t.status} in ('pending','present','absent','excused','proposed','equivalent') and ${t.revision}>0 and (${t.status} in ('pending','proposed'))=(${t.confirmed_by} is null) and (${t.status} not in ('proposed','equivalent') or length(trim(${t.evidence}))>0)`,
		),
	],
);
