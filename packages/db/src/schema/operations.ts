import { sql } from "drizzle-orm";
import {
	pgTable,
	uuid,
	timestamp,
	integer,
	text,
	jsonb,
	index,
	check,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import { cohortTracks } from "./cohorts.js";
import { enrollments } from "./enrollments.js";
import { user } from "./auth.js";
const stamp = () => timestamp({ withTimezone: true });
export const learnerMetrics = pgTable(
	"learner_metrics",
	{
		enrollment_id: uuid()
			.primaryKey()
			.references(() => enrollments.id),
		scope_id: uuid()
			.notNull()
			.references(() => cohortTracks.id),
		measured_at: stamp().notNull().defaultNow(),
		stale_after: stamp().notNull(),
		metrics: jsonb().notNull(),
	},
	(t) => [index("metrics_refresh").on(t.scope_id, t.stale_after)],
);
export const supportCases = pgTable(
	"support_cases",
	{
		id: uuid().primaryKey().defaultRandom(),
		enrollment_id: uuid()
			.notNull()
			.references(() => enrollments.id),
		trigger_kind: text().notNull(),
		evidence_at: stamp().notNull(),
		opened_at: stamp().notNull().defaultNow(),
		state: text().notNull().default("open"),
		plan: text().notNull().default(""),
		revision: integer().notNull().default(1),
		actor_id: uuid().references(() => user.id),
	},
	(t) => [
		uniqueIndex("risk_trigger").on(
			t.enrollment_id,
			t.trigger_kind,
			t.evidence_at,
		),
		index("support_by_state").on(t.enrollment_id, t.state),
		check(
			"support_state",
			sql`${t.state} in ('open','acknowledged','resolved')`,
		),
	],
);
export const supportPauses = pgTable("support_pauses", {
	enrollment_id: uuid()
		.primaryKey()
		.references(() => enrollments.id),
	until: stamp().notNull(),
	actor_id: uuid()
		.notNull()
		.references(() => user.id),
	revision: integer().notNull().default(1),
});
