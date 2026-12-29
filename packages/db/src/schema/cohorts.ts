import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	date,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { grants, scopes } from "./academy.js";
import { user } from "./auth.js";
import { programs, tracks } from "./catalogue.js";
export const gradingScopes = pgTable(
	"grading_assignments",
	{
		grant_id: uuid()
			.notNull()
			.references(() => grants.id),
		track_id: uuid()
			.notNull()
			.references(() => tracks.id),
		revision: integer().notNull(),
		enabled: boolean().notNull(),
	},
	(t) => [primaryKey({ columns: [t.grant_id, t.track_id] })],
);
export const policies = pgTable("business_policies", {
	revision: integer().primaryKey(),
	body: jsonb().notNull(),
	author: uuid()
		.notNull()
		.references(() => user.id),
	reason: text().notNull(),
	published_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
export const cohorts = pgTable(
	"cohorts",
	{
		id: uuid().primaryKey().defaultRandom(),
		business_revision: integer().references(() => policies.revision),
		program_id: uuid()
			.notNull()
			.references(() => programs.id),
		name: text().notNull(),
		start_date: date().notNull(),
		end_date: date().notNull(),
		timezone: text().notNull().default("Africa/Lagos"),
		capacity: integer().notNull(),
		state: text().notNull().default("draft"),
		revision: integer().notNull().default(1),
	},
	(t) => [
		index("program_cohorts").on(t.program_id, t.id),
		check(
			"cohort_dates",
			sql`${t.end_date}>=${t.start_date} and ${t.timezone}='Africa/Lagos' and ${t.capacity}>0`,
		),
		check(
			"cohort_state",
			sql`${t.state} in ('draft','scheduled','active','completed','archived','cancelled')`,
		),
	],
);
export const releasesOfContent = pgTable(
	"published_versions",
	{
		id: uuid().primaryKey().defaultRandom(),
		track_id: uuid()
			.notNull()
			.references(() => tracks.id),
		kind: text().notNull(),
		version: integer().notNull(),
		retired_at: timestamp({ withTimezone: true }),
	},
	(t) => [
		uniqueIndex("track_version").on(t.track_id, t.kind, t.version),
		check(
			"version_kind",
			sql`${t.kind} in ('curriculum','policy') and ${t.version}>0`,
		),
	],
);
export const cohortTracks = pgTable(
	"cohort_tracks",
	{
		id: uuid()
			.primaryKey()
			.references(() => scopes.id),
		cohort_id: uuid()
			.notNull()
			.references(() => cohorts.id),
		track_id: uuid()
			.notNull()
			.references(() => tracks.id),
		capacity: integer().notNull(),
		curriculum_id: uuid().references(() => releasesOfContent.id),
		policy_id: uuid().references(() => releasesOfContent.id),
	},
	(t) => [
		uniqueIndex("one_cohort_track").on(t.cohort_id, t.track_id),
		check("offering_capacity", sql`${t.capacity}>0`),
	],
);
export const staffAssignments = pgTable(
	"staff_assignments",
	{
		scope_id: uuid()
			.notNull()
			.references(() => cohortTracks.id),
		user_id: uuid()
			.notNull()
			.references(() => user.id),
		role: text().notNull(),
	},
	(t) => [
		primaryKey({ columns: [t.scope_id, t.user_id, t.role] }),
		check("assignment_role", sql`${t.role} in ('mentor','evaluator','lead')`),
	],
);
export const cohortCalendar = pgTable(
	"cohort_calendar",
	{
		id: uuid().primaryKey().defaultRandom(),
		cohort_id: uuid()
			.notNull()
			.references(() => cohorts.id),
		day: integer().notNull(),
		label: text().notNull(),
		workshop: boolean().notNull().default(false),
	},
	(t) => [
		index("calendar_cohort").on(t.cohort_id, t.day),
		check("positive_day", sql`${t.day}>0`),
	],
);
