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
import { submissions } from "./assignments.js";
import { user } from "./auth.js";
import { enrollments } from "./enrollments.js";
import { teams } from "./teams.js";

const stamp = () => timestamp({ withTimezone: true });
export const projectRecommendations = pgTable(
	"project_recommendations",
	{
		submission_id: uuid()
			.primaryKey()
			.references(() => submissions.id),
		reviewer: uuid()
			.notNull()
			.references(() => user.id),
		revision: integer().notNull().default(1),
		review: jsonb().notNull(),
		reviewed_at: stamp().notNull().defaultNow(),
		publisher: uuid().references(() => user.id),
		published_at: stamp(),
		reason: text(),
	},
	(t) => [
		check(
			"project_separation",
			sql`${t.reviewer}<>${t.publisher} and ${t.revision}>0 and (${t.publisher} is null)=(${t.published_at} is null)`,
		),
	],
);
export const observations = pgTable(
	"peer_observations",
	{
		id: uuid().primaryKey().defaultRandom(),
		team_id: uuid()
			.notNull()
			.references(() => teams.id),
		author: uuid()
			.notNull()
			.references(() => enrollments.id),
		subject: uuid()
			.notNull()
			.references(() => enrollments.id),
		body: text().notNull(),
		created_at: stamp().notNull().defaultNow(),
		moderator: uuid().references(() => user.id),
		decision: text(),
		reason: text(),
		decided_at: stamp(),
	},
	(t) => [
		uniqueIndex("peer_once").on(t.team_id, t.author, t.subject),
		index("peer_queue").on(t.team_id, t.created_at),
		check(
			"peer_scope",
			sql`${t.author}<>${t.subject} and length(${t.body}) between 3 and 1500 and ${t.decision} in ('verified','dismissed')`,
		),
	],
);
