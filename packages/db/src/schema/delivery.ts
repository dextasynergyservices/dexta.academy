import { sql } from "drizzle-orm";
import {
	pgTable,
	uuid,
	text,
	integer,
	jsonb,
	timestamp,
	boolean,
	index,
	uniqueIndex,
	check,
	primaryKey,
} from "drizzle-orm/pg-core";
import { cohortTracks, releasesOfContent } from "./cohorts.js";
import { enrollments } from "./enrollments.js";
import { user } from "./auth.js";
const time = () => timestamp({ withTimezone: true }).notNull();
const scope = () =>
	uuid()
		.notNull()
		.references(() => cohortTracks.id);
const version = () =>
	uuid()
		.notNull()
		.references(() => releasesOfContent.id);
const enrollment = () =>
	uuid()
		.notNull()
		.references(() => enrollments.id);
export const credits = pgTable(
	"lesson_credits",
	{
		enrollment_id: enrollment(),
		version_id: version(),
		lesson_id: uuid().notNull(),
		origin_enrollment: enrollment(),
		origin_version: version(),
		origin_lesson: uuid().notNull(),
		reason: text().notNull(),
		actor: uuid()
			.notNull()
			.references(() => user.id),
		created_at: time().defaultNow(),
	},
	(t) => [
		primaryKey({ columns: [t.enrollment_id, t.version_id, t.lesson_id] }),
		uniqueIndex("one_lesson_credit").on(
			t.enrollment_id,
			t.version_id,
			t.origin_enrollment,
			t.origin_version,
			t.origin_lesson,
		),
	],
);
export const migrations = pgTable("migration_mappings", {
	id: uuid().primaryKey(),
	scope_id: scope(),
	source: version(),
	target: version(),
	mapping: jsonb().notNull(),
	reason: text().notNull(),
	actor: uuid()
		.notNull()
		.references(() => user.id),
	created_at: time().defaultNow(),
});
export const notices = pgTable(
	"learning_notices",
	{
		id: uuid().primaryKey().defaultRandom(),
		scope_id: scope(),
		enrollment_id: uuid().references(() => enrollments.id),
		kind: text().notNull(),
		created_at: time().defaultNow(),
	},
	(t) => [index("learning_notices_scope").on(t.scope_id, t.created_at)],
);
export const plans = pgTable(
	"release_plans",
	{
		id: uuid().primaryKey().defaultRandom(),
		scope_id: scope(),
		version_id: version(),
		lesson_id: uuid(),
		rules: jsonb().notNull(),
	},
	(t) => [uniqueIndex("plan_lesson").on(t.scope_id, t.version_id, t.lesson_id)],
);
const window = () => ({
	opens_at: time(),
	due_at: time(),
	closes_at: time(),
	attempts: integer().notNull(),
});
export const activities = pgTable(
	"activity_releases",
	{
		id: uuid()
			.primaryKey()
			.references(() => plans.id),
		...window(),
		published: boolean().notNull().default(false),
		manual_close: boolean().notNull().default(false),
		revision: integer().notNull().default(1),
		closed_revision: integer().notNull().default(0),
		reason: text(),
	},
	(t) => [
		check(
			"release_window",
			sql`${t.opens_at}<=${t.due_at} and ${t.due_at}<=${t.closes_at} and ${t.opens_at}<${t.closes_at} and ${t.attempts}>0`,
		),
	],
);
// Projection of assigned team members for one release. Team management owns the assignments.
export const teamRecipients = pgTable(
	"release_team_members",
	{
		id: uuid().primaryKey().defaultRandom(),
		release_id: uuid()
			.notNull()
			.references(() => activities.id),
		team_id: uuid().notNull(),
		team_name: text().notNull(),
		enrollment_id: enrollment(),
		removed_at: timestamp({ withTimezone: true }),
	},
	(t) => [
		uniqueIndex("one_active_release_team")
			.on(t.release_id, t.enrollment_id)
			.where(sql`${t.removed_at} is null`),
		index("release_team_scope").on(t.release_id, t.team_id),
	],
);
export const overrides = pgTable(
	"activity_overrides",
	{
		id: uuid().primaryKey().defaultRandom(),
		release_id: uuid()
			.notNull()
			.references(() => activities.id),
		enrollment_id: enrollment(),
		team_member_id: uuid().references(() => teamRecipients.id),
		...window(),
		reason: text().notNull(),
		revision: integer().notNull(),
	},
	(t) => [
		uniqueIndex("override_revision").on(
			t.release_id,
			t.enrollment_id,
			t.revision,
		),
		check(
			"override_window",
			sql`${t.opens_at}<=${t.due_at} and ${t.due_at}<=${t.closes_at} and ${t.opens_at}<${t.closes_at} and ${t.attempts}>0`,
		),
	],
);
// Assessment integration records only reconciliation facts, never answers or scores.
export const lessonChecks = pgTable(
	"lesson_checks",
	{
		id: uuid().primaryKey().defaultRandom(),
		release_id: uuid()
			.notNull()
			.references(() => plans.id),
		assessment_version: uuid().notNull(),
		criterion: text().notNull(),
	},
	(t) => [
		uniqueIndex("pinned_check").on(t.release_id, t.assessment_version),
		check("check_criterion", sql`${t.criterion} in ('submitted','passed')`),
	],
);
export const checkProgress = pgTable(
	"check_progress",
	{
		check_id: uuid()
			.notNull()
			.references(() => lessonChecks.id),
		enrollment_id: enrollment(),
		state: text().notNull(),
		updated_at: time().defaultNow(),
	},
	(t) => [
		primaryKey({ columns: [t.check_id, t.enrollment_id] }),
		check(
			"check_status",
			sql`${t.state} in ('submitted','pending-review','passed','failed')`,
		),
	],
);
export const progress = pgTable(
	"resource_progress",
	{
		enrollment_id: enrollment(),
		version_id: version(),
		lesson_id: uuid().notNull(),
		resource_id: uuid().notNull(),
		visited_at: timestamp({ withTimezone: true }),
		confirmed_at: timestamp({ withTimezone: true }),
		revision: integer().notNull().default(1),
		updated_at: time().defaultNow(),
	},
	(t) => [
		primaryKey({ columns: [t.enrollment_id, t.version_id, t.resource_id] }),
	],
);
export const reflections = pgTable(
	"lesson_reflections",
	{
		enrollment_id: enrollment(),
		version_id: version(),
		lesson_id: uuid().notNull(),
		reflection: text().notNull(),
		blocker: text().notNull(),
		revision: integer().notNull().default(1),
		updated_at: time().defaultNow(),
	},
	(t) => [
		primaryKey({ columns: [t.enrollment_id, t.version_id, t.lesson_id] }),
	],
);
