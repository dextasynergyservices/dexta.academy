import {
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { cohortTracks, releasesOfContent } from "./cohorts.js";

const edition = () => ({
	id: uuid().primaryKey(),
	scope_id: uuid()
		.notNull()
		.references(() => cohortTracks.id),
	version_id: uuid()
		.notNull()
		.references(() => releasesOfContent.id),
	revision: integer().notNull(),
	body: jsonb().notNull(),
	published: boolean().notNull(),
	author: uuid()
		.notNull()
		.references(() => user.id),
	updated_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
});
export const rubrics = pgTable("rubric_versions", edition(), (t) => [
	index("rubric_scope").on(t.scope_id, t.version_id),
]);
export const definitions = pgTable("assessment_versions", edition(), (t) => [
	index("assessment_scope").on(t.scope_id, t.version_id),
]);
export const assessmentKeys = pgTable("assessment_keys", {
	assessment_id: uuid()
		.primaryKey()
		.references(() => definitions.id),
	answers: jsonb().notNull(),
});

import { text, uniqueIndex } from "drizzle-orm/pg-core";
import { enrollments } from "./enrollments.js";

const stamp = () => timestamp({ withTimezone: true });
const student = () =>
	uuid()
		.notNull()
		.references(() => enrollments.id);
export const attempts = pgTable(
	"assessment_attempts",
	{
		id: uuid().primaryKey().defaultRandom(),
		assessment_id: uuid()
			.notNull()
			.references(() => definitions.id),
		enrollment_id: student(),
		request_id: uuid().notNull(),
		sequence: integer().notNull(),
		revision: integer().notNull().default(1),
		question_order: jsonb().notNull(),
		started_at: stamp().defaultNow().notNull(),
		deadline: stamp().notNull(),
		answers: jsonb().notNull().default({}),
		disclosure: text().notNull().default(""),
		submitted_at: stamp(),
		earned: integer(),
	},
	(t) => [
		uniqueIndex("attempt_number").on(
			t.assessment_id,
			t.enrollment_id,
			t.sequence,
		),
		uniqueIndex("attempt_request").on(t.enrollment_id, t.request_id),
	],
);
const source = () =>
	uuid()
		.notNull()
		.references(() => attempts.id);
const reviewer = () =>
	uuid()
		.notNull()
		.references(() => user.id);
export const reviews = pgTable("assessment_reviews", {
	attempt_id: source().primaryKey(),
	reviewer: reviewer(),
	revision: integer().notNull(),
	draft: jsonb().notNull(),
	updated_at: stamp().defaultNow().notNull(),
});
export const results = pgTable(
	"assessment_results",
	{
		id: uuid().primaryKey().defaultRandom(),
		attempt_id: source(),
		revision: integer().notNull(),
		reviewer: reviewer(),
		feedback: text().notNull(),
		reason: text().notNull(),
		marks: jsonb().notNull(),
		quarters: integer().notNull(),
		possible: integer().notNull(),
		published_at: stamp().defaultNow().notNull(),
	},
	(t) => [uniqueIndex("result_revision").on(t.attempt_id, t.revision)],
);
export const resultEvents = pgTable("assessment_outbox", {
	result_id: uuid()
		.references(() => results.id)
		.primaryKey(),
	created_at: stamp().defaultNow().notNull(),
});

import { primaryKey } from "drizzle-orm/pg-core";
export const verifications = pgTable(
	"skill_verifications",
	{
		id: uuid().primaryKey().defaultRandom(),
		result_id: uuid()
			.notNull()
			.references(() => results.id),
		enrollment_id: student(),
		skill: text().notNull(),
		level: integer().notNull(),
		revision: integer().notNull(),
		reviewer: reviewer(),
		notes: text().notNull(),
		next_action: text().notNull(),
		reason: text().notNull(),
		created_at: stamp().defaultNow().notNull(),
	},
	(t) => [
		uniqueIndex("verification_revision").on(
			t.enrollment_id,
			t.skill,
			t.revision,
		),
	],
);
export const grades = pgTable(
	"grade_snapshots",
	{
		id: uuid().primaryKey().defaultRandom(),
		enrollment_id: student(),
		policy_id: uuid()
			.notNull()
			.references(() => releasesOfContent.id),
		version_id: uuid()
			.notNull()
			.references(() => releasesOfContent.id),
		sources: jsonb().notNull(),
		breakdown: jsonb().notNull(),
		created_at: stamp().defaultNow().notNull(),
	},
	(t) => [index("grades_by_student").on(t.enrollment_id, t.created_at)],
);
export const boards = pgTable(
	"ranking_policies",
	{
		scope_id: uuid()
			.notNull()
			.references(() => cohortTracks.id),
		version_id: uuid()
			.notNull()
			.references(() => releasesOfContent.id),
		revision: integer().notNull(),
		included: jsonb().notNull(),
		enabled: boolean().notNull(),
		reason: text().notNull(),
		actor: reviewer(),
		created_at: stamp().defaultNow().notNull(),
	},
	(t) => [primaryKey({ columns: [t.scope_id, t.version_id, t.revision] })],
);
export const privacy = pgTable("ranking_privacy", {
	enrollment_id: student().primaryKey(),
	hidden: boolean().notNull(),
	alias: uuid().defaultRandom().notNull(),
});
export const projection = pgTable(
	"ranking_projection",
	{
		scope_id: uuid()
			.notNull()
			.references(() => cohortTracks.id),
		version_id: uuid()
			.notNull()
			.references(() => releasesOfContent.id),
		window: text().notNull(),
		entries: jsonb().notNull(),
		updated_at: stamp().defaultNow().notNull(),
		expires_at: stamp(),
	},
	(t) => [primaryKey({ columns: [t.scope_id, t.version_id, t.window] })],
);
