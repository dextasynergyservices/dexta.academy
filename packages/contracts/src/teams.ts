import { z } from "zod";

const id = z.uuid(),
	label = z.string().trim().min(1).max(160),
	note = z.string().trim().min(3).max(500),
	revision = z.number().int().positive();
const person = z.strictObject({ id, name: z.string() });
export const teamParticipant = z.strictObject({
	enrollment: id,
	role: label,
	responsibility: label,
});
export const teamRoster = z.strictObject({
	mentor: id,
	members: z.array(teamParticipant).min(1).max(100),
	reason: note,
});
export const createTeam = teamRoster.extend({
	id,
	cohort: id,
	version: id,
	name: label,
});
export const editTeam = teamRoster.extend({ revision, handoff: id.optional() });
export const teamId = z.strictObject({ id });
export const teamPlan = z.strictObject({
	cohorts: z.array(
		person.extend({ program: id, start: z.iso.date(), end: z.iso.date() }),
	),
	versions: z.array(
		z.strictObject({
			id,
			title: z.string(),
			version: revision,
			tracks: z.array(id),
			program: id,
		}),
	),
});
export const teamOptions = z.strictObject({ cohort: id, version: id });
export const teamCandidates = z.strictObject({
	limits: z
		.strictObject({
			min: z.number().int(),
			max: z.number().int(),
			exceptions: z.boolean(),
		})
		.optional(),
	learners: z.array(
		person.extend({ track: z.string(), assigned: id.nullable() }),
	),
	mentors: z.array(person),
});
export const taskStatus = z.enum(["todo", "doing", "blocked", "done"]);
export const createTask = z.strictObject({
	id,
	title: label,
	owner: id,
	milestone: id.nullable(),
	due: z.iso.datetime(),
	resource: z
		.string()
		.max(1500)
		.refine((v) => {
			if (!v) return true;
			try {
				const u = new URL(v);
				return (
					u.protocol === "https:" &&
					!u.username &&
					!u.password &&
					u.hostname.includes(".")
				);
			} catch {
				return false;
			}
		}),
});
export const taskChange = z.strictObject({
	revision,
	status: taskStatus,
	reason: z.string().trim().max(500),
});
export const teamTask = createTask.extend({
	revision,
	status: taskStatus,
	blocker: z.string(),
	ownerName: z.string(),
});
export const teamSummary = z.strictObject({
	defenceAt: z.iso.datetime().nullable().optional(),
	defenceRevision: z.number().int().nonnegative().optional(),
	id,
	name: label,
	cohort: id,
	version: id,
	title: z.string(),
	cohortName: z.string(),
	revision,
	mentor: person,
	members: z.array(
		teamParticipant.extend({
			name: z.string(),
			track: z.string(),
			active: z.boolean(),
		}),
	),
	opens: z.iso.datetime(),
	due: z.iso.datetime(),
	closes: z.iso.datetime(),
	status: z.enum(["scheduled", "open", "closed"]),
});
export const teamList = z.array(teamSummary);
export const observePeer = z.strictObject({
	subject: id,
	body: z.string().trim().min(3).max(1500),
});
export const verifyPeer = z.strictObject({
	id,
	decision: z.enum(["verified", "dismissed"]),
	reason: z.string().trim().min(3).max(500),
});
export const peerQueue = z.array(
	observePeer.extend({ id, decision: verifyPeer.shape.decision.nullable() }),
);
export const teamSpace = teamSummary.extend({
	scenario: z.string(),
	objectives: z.string(),
	criteria: z.string(),
	milestones: z.array(z.strictObject({ id, title: z.string() })),
	tasks: z.array(teamTask),
	viewer: z.enum(["mentor", "learner"]),
	peerTargets: z.array(id).optional(),
	events: z.array(
		z.strictObject({
			id,
			actor: z.string(),
			action: z.string(),
			at: z.iso.datetime(),
			title: z.string(),
		}),
	),
});
export type TeamPlan = z.infer<typeof teamPlan>;
export type TeamSummary = z.infer<typeof teamSummary>;
export type TeamSpace = z.infer<typeof teamSpace>;
export type TeamTask = z.infer<typeof teamTask>;
export type TeamRoster = z.infer<typeof teamRoster>;
export type TeamCandidates = z.infer<typeof teamCandidates>;
export function canTransition(
	previous: TeamTask["status"],
	next: TeamTask["status"],
	mentor: boolean,
) {
	if (previous === "done") return mentor && next === "doing";
	if (previous === "todo") return next === "doing";
	if (previous === "blocked") return next === "doing" || next === "done";
	return next === "blocked" || next === "done";
}
