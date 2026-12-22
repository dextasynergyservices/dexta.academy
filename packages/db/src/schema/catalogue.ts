import { sql } from "drizzle-orm";
import {
	check,
	integer,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { scopes } from "./academy.js";

const fields = () => ({
	code: text().notNull(),
	name: text().notNull(),
	description: text().notNull(),
	revision: integer().notNull().default(1),
	archived_at: timestamp({ withTimezone: true }),
});
export const programs = pgTable(
	"programs",
	{
		id: uuid()
			.primaryKey()
			.references(() => scopes.id),
		duration_days: integer().notNull().default(30),
		...fields(),
	},
	(t) => [
		check("program_duration", sql`${t.duration_days}>0`),
		uniqueIndex("program_code").on(t.code),
		check("program_code_format", sql`${t.code} ~ '^[A-Z][A-Z0-9_-]{1,31}$'`),
	],
);
export const tracks = pgTable(
	"tracks",
	{
		id: uuid().primaryKey().defaultRandom(),
		program_id: uuid()
			.notNull()
			.references(() => programs.id),
		...fields(),
		competencies: text().array().notNull(),
	},
	(t) => [
		uniqueIndex("track_code").on(t.program_id, t.code),
		check("track_code_format", sql`${t.code} ~ '^[A-Z][A-Z0-9_-]{1,31}$'`),
	],
);
