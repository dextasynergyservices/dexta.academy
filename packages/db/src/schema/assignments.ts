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
import { user } from "./auth.js";
import { activities } from "./delivery.js";
import { enrollments } from "./enrollments.js";
import { projectVersions } from "./projects.js";
export const assignments = pgTable(
	"project_assignments",
	{
		id: uuid()
			.primaryKey()
			.references(() => activities.id),
		version_id: uuid()
			.notNull()
			.references(() => projectVersions.id),
		enrollment_id: uuid()
			.notNull()
			.references(() => enrollments.id),
		mentor_id: uuid()
			.notNull()
			.references(() => user.id),
	},
	(t) => [
		uniqueIndex("assigned_project_once").on(t.enrollment_id, t.version_id),
		index("project_mentor").on(t.mentor_id, t.id),
	],
);
export const submissions = pgTable(
	"project_submissions",
	{
		id: uuid().primaryKey(),
		assignment_id: uuid()
			.notNull()
			.references(() => assignments.id),
		attempt: integer().notNull(),
		revision: integer().notNull().default(1),
		evidence: jsonb().notNull(),
		submitted_at: timestamp({ withTimezone: true }),
	},
	(t) => [
		uniqueIndex("project_attempt").on(t.assignment_id, t.attempt),
		check("positive_project_revision", sql`${t.attempt}>0 and ${t.revision}>0`),
	],
);
export const requests = pgTable("project_revision_requests", {
	submission_id: uuid()
		.primaryKey()
		.references(() => submissions.id),
	actor: uuid()
		.notNull()
		.references(() => user.id),
	feedback: text().notNull(),
	created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
export const projectEvents = pgTable("project_outbox", {
	submission_id: uuid()
		.primaryKey()
		.references(() => submissions.id),
	created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
	delivered_at: timestamp({ withTimezone: true }),
});
