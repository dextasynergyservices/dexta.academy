import { sql } from "drizzle-orm";
import {
	check,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { scopes } from "./academy.js";
import { assignments } from "./assignments.js";
import { user } from "./auth.js";
import { enrollments } from "./enrollments.js";

const key = () => uuid().primaryKey().defaultRandom();
const actor = () =>
	uuid()
		.notNull()
		.references(() => user.id);
const student = () =>
	uuid()
		.notNull()
		.references(() => enrollments.id);
const time = () => timestamp({ withTimezone: true }).defaultNow().notNull();
export const outcomeReviews = pgTable(
	"outcome_reviews",
	{
		id: key(),
		enrollment_id: student(),
		version_id: uuid().notNull(),
		revision: integer().notNull(),
		actor: actor(),
		marks: jsonb().notNull(),
		created_at: time(),
	},
	(t) => [uniqueIndex("outcome_revision").on(t.enrollment_id, t.revision)],
);
export const graduationDecisions = pgTable(
	"graduation_decisions",
	{
		id: key(),
		enrollment_id: student(),
		review_id: uuid()
			.notNull()
			.references(() => outcomeReviews.id),
		actor: actor(),
		snapshot: jsonb().notNull(),
		reason: text().notNull(),
		revision: integer().notNull(),
		created_at: time(),
	},
	(t) => [uniqueIndex("decision_revision").on(t.enrollment_id, t.revision)],
);
export const certificates = pgTable(
	"certificates",
	{
		id: key(),
		decision_id: uuid()
			.notNull()
			.references(() => graduationDecisions.id),
		actor: actor(),
		created_at: time(),
		revoked_at: timestamp({ withTimezone: true }),
		revoked_by: uuid().references(() => user.id),
		reason: text(),
		document: text().notNull(),
	},
	(t) => [
		uniqueIndex("valid_certificate")
			.on(t.decision_id)
			.where(sql`${t.revoked_at} is null`),
	],
);
export const talentCases = pgTable(
	"talent_cases",
	{
		id: key(),
		decision_id: uuid()
			.notNull()
			.references(() => graduationDecisions.id),
		scope_id: uuid()
			.notNull()
			.references(() => scopes.id),
		reviewer: actor(),
		created_at: time(),
	},
	(t) => [
		uniqueIndex("assigned_case").on(t.decision_id, t.reviewer),
		index("case_access").on(t.reviewer, t.scope_id),
	],
);
// One insert-only supplement to the approved decision. Existing reviews keep their original evidence boundary.
export const talentTimelines = pgTable(
	"talent_timelines",
	{
		case_id: uuid()
			.primaryKey()
			.references(() => talentCases.id),
		entries: jsonb().notNull(),
		prior_revision: integer().notNull(),
		created_at: time(),
	},
	(t) => [check("timeline_prior_revision", sql`${t.prior_revision} >= 0`)],
);
export const talentReviews = pgTable(
	"talent_reviews",
	{
		id: key(),
		case_id: uuid()
			.notNull()
			.references(() => talentCases.id),
		actor: actor(),
		revision: integer().notNull(),
		review: jsonb().notNull(),
		created_at: time(),
	},
	(t) => [uniqueIndex("talent_revision").on(t.case_id, t.revision)],
);
export const repositoryBindings = pgTable(
	"repository_bindings",
	{
		assignment_id: uuid()
			.primaryKey()
			.references(() => assignments.id),
		installation: text().notNull(),
		repository: text().notNull(),
		full_name: text().notNull(),
	},
	(t) => [index("installed_repository").on(t.installation, t.repository)],
);
export const webhookDeliveries = pgTable(
	"webhook_deliveries",
	{
		id: uuid().primaryKey(),
		repository: text().notNull(),
		installation: text().notNull(),
		full_name: text().notNull(),
		sha: text().notNull(),
		received_at: time(),
	},
	(t) => [index("observed_commit").on(t.installation, t.repository, t.sha)],
);
export const jobRuns = pgTable(
	"job_runs",
	{
		id: key(),
		job: text().notNull(),
		window_at: timestamp({ withTimezone: true }).notNull(),
		lease: uuid().notNull(),
		expires_at: timestamp({ withTimezone: true }).notNull(),
		status: text().notNull(),
		processed: integer().default(0).notNull(),
		created_at: time(),
	},
	(t) => [
		uniqueIndex("job_window").on(t.job, t.window_at),
		check("job_status", sql`${t.status} in ('running','done','failed')`),
	],
);
