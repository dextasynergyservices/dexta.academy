import { sql } from "drizzle-orm";
import {
	check,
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
import { rubrics } from "./assessment.js";
import { user } from "./auth.js";
import { programs } from "./catalogue.js";
export const projects = pgTable(
	"project_definitions",
	{
		id: uuid().primaryKey(),
		program_id: uuid()
			.notNull()
			.references(() => programs.id),
	},
	(t) => [index("project_program").on(t.program_id, t.id)],
);
export const projectVersions = pgTable(
	"project_versions",
	{
		id: uuid().primaryKey(),
		definition_id: uuid()
			.notNull()
			.references(() => projects.id),
		version: integer().notNull(),
		revision: integer().notNull().default(1),
		state: text().notNull().default("draft"),
		rubric_id: uuid()
			.notNull()
			.references(() => rubrics.id),
		body: jsonb().notNull(),
		author: uuid()
			.notNull()
			.references(() => user.id),
		updated_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		uniqueIndex("project_edition").on(t.definition_id, t.version),
		uniqueIndex("project_draft")
			.on(t.definition_id)
			.where(sql`${t.state}='draft'`),
		check(
			"project_lifecycle",
			sql`${t.state} in ('draft','published','retired') and ${t.version}>0 and ${t.revision}>0`,
		),
	],
);
export const deliverableSpecs = pgTable(
	"deliverable_specs",
	{
		version_id: uuid()
			.notNull()
			.references(() => projectVersions.id),
		position: integer().notNull(),
		spec: jsonb().notNull(),
	},
	(t) => [
		primaryKey({ columns: [t.version_id, t.position] }),
		check("spec_position", sql`${t.position}>0`),
	],
);
