import {
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { enrollments } from "./enrollments.js";
import { teams } from "./teams.js";

const time = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const member = () =>
	uuid()
		.notNull()
		.references(() => enrollments.id);
const team = () =>
	uuid()
		.notNull()
		.references(() => teams.id);
const actor = () =>
	uuid()
		.notNull()
		.references(() => user.id);
export const proposals = pgTable("team_proposals", {
	id: uuid().primaryKey(),
	team_id: team(),
	revision: integer().notNull(),
	lead: member(),
	evidence: jsonb().notNull(),
	created_at: time(),
});
const proposal = () =>
	uuid()
		.notNull()
		.references(() => proposals.id);
export const approvals = pgTable(
	"team_confirmations",
	{
		proposal_id: proposal(),
		enrollment_id: member(),
		actor: actor(),
		exception: text(),
		created_at: time(),
	},
	(t) => [uniqueIndex("confirmation_once").on(t.proposal_id, t.enrollment_id)],
);
export const teamDeliveries = pgTable("team_deliveries", {
	proposal_id: proposal().primaryKey(),
	team_id: team().unique(),
	snapshot: jsonb().notNull(),
	submitted_at: time(),
});
const delivery = () =>
	uuid()
		.notNull()
		.references(() => teamDeliveries.proposal_id);
export const contributions = pgTable(
	"private_contributions",
	{
		id: uuid().primaryKey(),
		proposal_id: delivery(),
		enrollment_id: member(),
		evidence: jsonb().notNull(),
		submitted_at: time(),
	},
	(t) => [uniqueIndex("contribution_once").on(t.proposal_id, t.enrollment_id)],
);
export const sharedReviews = pgTable("shared_reviews", {
	proposal_id: delivery().primaryKey(),
	actor: actor(),
	marks: jsonb().notNull(),
	created_at: time(),
});
export const individualReviews = pgTable("defence_reviews", {
	contribution_id: uuid()
		.primaryKey()
		.references(() => contributions.id),
	actor: actor(),
	marks: jsonb().notNull(),
	created_at: time(),
});
