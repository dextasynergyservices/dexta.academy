import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { session, user } from "./auth.js";
export const mfaProofs = pgTable("mfa_proofs", {
	session_id: uuid()
		.primaryKey()
		.references(() => session.id, { onDelete: "cascade" }),
	verified_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
const time = () => timestamp({ withTimezone: true });
const base = () => ({
	id: uuid().defaultRandom().primaryKey(),
	created_at: time().notNull().defaultNow(),
	revision: integer().notNull().default(1),
});
const subject = () =>
	uuid()
		.notNull()
		.references(() => user.id);
export const role = pgEnum("academy_role", [
	"learner",
	"mentor",
	"evaluator",
	"lead",
	"admin",
	"talent",
]);
export const scopes = pgTable(
	"access_scopes",
	{
		...base(),
		kind: text().notNull(),
		label: text().notNull(),
		active: boolean().notNull().default(true),
	},
	(t) => [
		check(
			"known_scope",
			sql`${t.kind} in ('program','cohort-track','team','assessment','talent','platform')`,
		),
	],
);
export const profiles = pgTable("profiles", {
	user_id: subject().primaryKey(),
	theme: text(),
	preferred_locale: text().notNull().default("en"),
	timezone: text().notNull(),
	support_request: text(),
	device_ready: boolean().notNull(),
	policy_version: text().notNull(),
	acknowledged_at: time().notNull().defaultNow(),
	disabled_at: time(),
	revision: integer().notNull().default(1),
});
const scoped = () => ({
	scope_id: uuid()
		.notNull()
		.references(() => scopes.id),
	role: role().notNull(),
	revoked_at: time(),
});
export const grants = pgTable(
	"role_grants",
	{ ...base(), ...scoped(), user_id: subject(), suspended_at: time() },
	(t) => [
		uniqueIndex("one_active_grant")
			.on(t.user_id, t.scope_id, t.role)
			.where(sql`${t.revoked_at} is null`),
		index("grant_scope").on(t.scope_id),
		check(
			"only_suspend_learner",
			sql`${t.suspended_at} is null or ${t.role}='learner'`,
		),
	],
);
export const invitations = pgTable(
	"invitations",
	{
		...base(),
		...scoped(),
		email: text().notNull(),
		token_hash: text().unique().notNull(),
		expires_at: time().notNull(),
		accepted_at: time(),
		accepted_by: uuid().references(() => user.id),
		created_by: subject(),
	},
	(t) => [
		uniqueIndex("one_pending_invite")
			.on(t.email, t.scope_id, t.role)
			.where(sql`${t.revoked_at} is null and ${t.accepted_at} is null`),
		check("normalized_email", sql`${t.email}=lower(trim(${t.email}))`),
	],
);
export const audit = pgTable(
	"audit_events",
	{
		...base(),
		actor_id: subject(),
		scope_id: uuid().references(() => scopes.id),
		request_id: uuid().notNull(),
		action: text().notNull(),
		reason: text().notNull(),
		target_id: uuid().notNull(),
		changes: jsonb().notNull(),
	},
	(t) => [index("audit_scope").on(t.scope_id, t.created_at)],
);
export const keys = pgTable(
	"idempotency_keys",
	{
		actor_id: subject(),
		key: uuid().notNull(),
		fingerprint: text().notNull(),
		result_id: uuid().notNull(),
		created_at: time().notNull().defaultNow(),
	},
	(t) => [primaryKey({ columns: [t.actor_id, t.key] })],
);
export const files = pgTable(
	"stored_objects",
	{
		...base(),
		owner_id: subject(),
		scope_id: uuid()
			.notNull()
			.references(() => scopes.id),
		curriculum: boolean().notNull().default(false),
		object_key: text().unique().notNull(),
		state: text().notNull().default("pending"),
		mime: text().notNull(),
		bytes: integer().notNull(),
		checksum: text().notNull(),
		attached_at: time(),
		reviewed_at: time(),
	},
	(t) => [
		index("file_owner").on(t.owner_id, t.scope_id),
		check(
			"safe_file",
			sql`${t.bytes}>0 and ${t.state} in ('pending','quarantine','ready','rejected','deleting') and (${t.state}<>'ready' or ${t.reviewed_at} is not null) and (${t.attached_at} is null or ${t.state}='ready')`,
		),
	],
);
export const outbox = pgTable(
	"email_outbox",
	{
		...base(),
		kind: text().notNull(),
		locale: text().notNull(),
		recipient: text().notNull(),
		sealed: text(),
		digest_count: integer(),
		event_key: text().unique().notNull(),
		provider_id: text().unique(),
		status: text().default("pending").notNull(),
		attempts: integer().notNull().default(0),
		next_at: time().notNull().defaultNow(),
	},
	(t) => [index("dispatch_due").on(t.status, t.next_at)],
);
export const deliveries = pgTable("email_deliveries", {
	event_id: text().primaryKey(),
	provider_id: text().notNull(),
	kind: text().notNull(),
	received_at: time().defaultNow().notNull(),
});
export const suppressed = pgTable("email_suppressions", {
	email: text().primaryKey(),
	created_at: time().defaultNow().notNull(),
});
export const emailProofs = pgTable("used_email_proofs", {
	digest: text().primaryKey(),
	used_at: time().notNull().defaultNow(),
});
