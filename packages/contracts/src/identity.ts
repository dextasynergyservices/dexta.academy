import { z } from "zod";
import { pageSize } from "./pagination.js";
export const roleName = z.enum([
	"learner",
	"mentor",
	"lead",
	"evaluator",
	"admin",
	"talent",
]);
const email = z.email().max(254);
export const grant = z.strictObject({ role: roleName, scope: z.uuid() });
export const invitation = grant.extend({ email, idempotencyKey: z.uuid() });
export const claim = z.strictObject({
	email,
	token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
	password: z.string().min(12).max(128).optional(),
	name: z.string().trim().min(1).max(100),
	timezone: z.string().min(1).max(80),
	policy: z.literal("v1"),
	deviceReady: z.boolean(),
	support: z.string().max(1000).optional(),
	challenge: z.string().min(1).max(2048),
});
export const change = grant.extend({
	userId: z.uuid(),
	reason: z.string().trim().min(3).max(200),
});
export const reason = z.strictObject({
	reason: z.string().trim().min(3).max(200),
});
export const theme = z.enum(["light", "dark", "system"]);
export const settings = z.strictObject({
	locale: z.literal("en"),
	theme: theme.optional(),
	timezone: z.string().min(1).max(80),
});
export const csv = z.strictObject({ csv: z.string().max(50000) });
export const result = z.strictObject({ id: z.uuid() });
export const ok = z.strictObject({ ok: z.boolean() });
export const preview = z.strictObject({
	rows: z.array(
		z.object({
			line: z.number(),
			valid: z.boolean(),
			email: z.string(),
			role: z.string(),
			scope: z.string(),
		}),
	),
});
export const accountView = z.strictObject({
	id: z.uuid(),
	email,
	name: z.string(),
	locale: z.string(),
	timezone: z.string(),
	theme: theme.nullish(),
	requiresMfa: z.boolean(),
	verifiedMfa: z.boolean(),
	enabledMfa: z.boolean(),
	grants: z.array(grant.extend({ id: z.uuid(), label: z.string() })),
});
export const upload = z.strictObject({
	curriculum: z.boolean().optional(),
	scope: z.uuid(),
	mime: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp"]),
	bytes: z.number().int().positive().max(25_000_000),
	checksum: z.string().regex(/^[a-f0-9]{64}$/),
});
export const review = z.strictObject({
	checksum: upload.shape.checksum,
	verifiedMime: upload.shape.mime,
	approved: z.boolean(),
	reason: reason.shape.reason,
});
export const signed = z.strictObject({ id: z.uuid(), url: z.url() });
export const fileStatus = z.object({ id: z.uuid(), state: z.string() });
export const fileList = z.object({
	files: z.array(
		fileStatus.extend({
			bytes: z.number(),
			mime: z.string(),
			checksum: z.string(),
			scope: z.uuid(),
			attached: z.boolean(),
			reviewKey: z.string().optional(),
		}),
	),
});
export const directoryQuery = z.strictObject({
	kind: z.enum(["invitations", "grants"]),
	size: pageSize.optional(),
	after: z.uuid().optional(),
});
export const directory = z.strictObject({
	scopes: z.array(
		z.object({ id: z.uuid(), label: z.string(), roles: z.array(roleName) }),
	),
	rows: z.array(
		grant.extend({
			id: z.uuid(),
			email,
			memberId: z.uuid().nullable(),
			state: z.enum([
				"pending",
				"expired",
				"accepted",
				"revoked",
				"active",
				"suspended",
				"scopeSuspended",
			]),
		}),
	),
	next: z.uuid().nullable(),
});

export const workspaceActivity = z
	.array(
		z.strictObject({
			action: z.enum([
				"team.created",
				"team.roster",
				"publish-content",
				"retire-content",
				"project.publish",
				"project.retire",
			]),
			at: z.iso.datetime(),
		}),
	)
	.max(3);
