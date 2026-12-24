import { sql } from "drizzle-orm";
import {
	check,
	foreignKey,
	index,
	integer,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { cohorts } from "./cohorts.js";
import { enrollments } from "./enrollments.js";
import { projectVersions } from "./projects.js";

const time = () => timestamp({ withTimezone: true }).notNull();
const key = () => uuid().primaryKey().defaultRandom();
export const teamReleases = pgTable(
	"team_releases",
	{
		id: key(),
		cohort_id: uuid()
			.notNull()
			.references(() => cohorts.id),
		version_id: uuid()
			.notNull()
			.references(() => projectVersions.id),
		opens_at: time(),
		due_at: time(),
		closes_at: time(),
	},
	(t) => [
		uniqueIndex("cohort_team_release").on(t.cohort_id, t.version_id),
		check(
			"team_window",
			sql`${t.opens_at}<${t.due_at} and ${t.due_at}<=${t.closes_at}`,
		),
	],
);
export const teams = pgTable(
	"teams",
	{
		id: key(),
		release_id: uuid()
			.notNull()
			.references(() => teamReleases.id),
		name: text().notNull(),
		mentor_id: uuid()
			.notNull()
			.references(() => user.id),
		revision: integer().notNull().default(1),
		defence_at: timestamp({ withTimezone: true }),
		defence_revision: integer().notNull().default(0),
	},
	(t) => [
		uniqueIndex("team_release_key").on(t.id, t.release_id),
		uniqueIndex("team_name").on(t.release_id, sql`lower(${t.name})`),
		index("team_mentor").on(t.mentor_id),
		index("team_defence_schedule")
			.on(t.defence_at, t.id)
			.where(sql`${t.defence_at} is not null`),
		check("team_defence_revision", sql`${t.defence_revision} >= 0`),
	],
);
const team = () =>
	uuid()
		.notNull()
		.references(() => teams.id);
export const teamMembers = pgTable(
	"team_members",
	{
		id: key(),
		team_id: team(),
		release_id: uuid()
			.notNull()
			.references(() => teamReleases.id),
		enrollment_id: uuid()
			.notNull()
			.references(() => enrollments.id),
		role: text().notNull(),
		responsibility: text().notNull(),
		started_at: time().defaultNow(),
		ended_at: timestamp({ withTimezone: true }),
	},
	(t) => [
		foreignKey({
			columns: [t.team_id, t.release_id],
			foreignColumns: [teams.id, teams.release_id],
		}),
		uniqueIndex("active_team_release")
			.on(t.enrollment_id, t.release_id)
			.where(sql`${t.ended_at} is null`),
		index("team_roster").on(t.team_id, t.ended_at),
		check(
			"team_member_dates",
			sql`${t.ended_at} is null or ${t.ended_at}>=${t.started_at}`,
		),
	],
);
export const milestones = pgTable(
	"milestone_instances",
	{
		id: key(),
		team_id: team(),
		position: integer().notNull(),
		title: text().notNull(),
	},
	(t) => [uniqueIndex("team_milestone").on(t.team_id, t.position)],
);
export const tasks = pgTable(
	"project_tasks",
	{
		id: key(),
		team_id: team(),
		title: text().notNull(),
		milestone_id: uuid().references(() => milestones.id),
		owner_id: uuid()
			.notNull()
			.references(() => enrollments.id),
		due_at: time(),
		resource: text().notNull(),
		status: text().notNull().default("todo"),
		blocker: text().notNull().default(""),
		revision: integer().notNull().default(1),
	},
	(t) => [
		index("team_due_tasks").on(t.team_id, t.due_at),
		check(
			"project_task_status",
			sql`${t.status} in ('todo','doing','blocked','done') and (${t.status}='blocked')=(length(${t.blocker})>0)`,
		),
	],
);
export const teamActivity = pgTable(
	"team_activity",
	{
		id: key(),
		team_id: team(),
		actor_id: uuid()
			.notNull()
			.references(() => user.id),
		action: text().notNull(),
		title: text().notNull(),
		created_at: time().defaultNow(),
	},
	(t) => [index("recent_team_activity").on(t.team_id, t.created_at)],
);
