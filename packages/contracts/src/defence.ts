import { z } from "zod";
import { rubricVersion } from "./assessment.js";
import { teamSummary } from "./teams.js";

const id = z.uuid(),
	text = z.string().trim().min(3).max(3000);
export const defenceAppointment = z.strictObject({
	revision: z.number().int().nonnegative(),
	starts: z.iso.datetime().nullable(),
	reason: z.string().trim().min(3).max(500),
});
export const defenceSessions = z.array(
	z.strictObject({
		team: id,
		name: z.string(),
		project: z.string(),
		cohort: z.string(),
		scopes: z.array(id),
		starts: z.iso.datetime(),
	}),
);
const artifact = z.strictObject({
	work: text,
	link: z
		.url({ protocol: /^https$/ })
		.max(1500)
		.refine((value) => {
			try {
				const u = new URL(value);
				return !u.username && !u.password && u.hostname.includes(".");
			} catch {
				return false;
			}
		}),
	disclosure: text,
});
const personal = artifact.extend({ defence: text });
export const deliveryAction = z.discriminatedUnion("action", [
	z.strictObject({
		action: z.literal("propose"),
		id,
		revision: z.number().int().positive(),
		evidence: artifact,
	}),
	z.strictObject({ action: z.literal("confirm"), proposal: id }),
	z.strictObject({
		action: z.literal("except"),
		proposal: id,
		member: id,
		reason: text.max(500),
	}),
	z.strictObject({ action: z.literal("deliver"), proposal: id }),
	z.strictObject({
		action: z.literal("contribute"),
		proposal: id,
		id,
		evidence: personal,
	}),
]);
const proposal = z.strictObject({
	id,
	lead: id,
	evidence: artifact,
	confirmed: z.array(id),
	exceptions: z.array(id),
});
export const deliveryState = z.strictObject({
	me: id.nullable(),
	proposals: z.array(proposal),
	submitted: z.iso.datetime().nullable(),
	canWrite: z.boolean(),
	members: teamSummary.shape.members,
	private: personal.nullable(),
});
const levels = z.array(z.number().int().min(0).max(4)).min(1).max(20);
export const markDefence = z.strictObject({
	team: levels.optional(),
	individual: levels,
	defence: levels,
	rationale: text,
});
export const defenceQueue = z.array(
	z.strictObject({
		id,
		team: z.string(),
		name: z.string(),
		title: z.string(),
		shared: artifact,
		personal,
		teamScore: z.number().nullable(),
		teamId: id.optional(),
		scope: id.optional(),
		submitted: z.iso.datetime().optional(),
		teamWeight: z.number().int().min(0).max(100).optional(),
		individualScore: z.number().nullable(),
		defenceScore: z.number().nullable(),
		capstone: z.number().nullable(),
		rubric: rubricVersion.shape.body,
	}),
);
export type DeliveryAction = z.infer<typeof deliveryAction>;
export type DefenceCase = z.infer<typeof defenceQueue>[number];
export type Marks = z.infer<typeof markDefence>;
