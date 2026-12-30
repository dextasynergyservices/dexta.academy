import { z } from "zod";
import { gradeBreakdown } from "./assessment.js";
import { evidenceItem } from "./assignments.js";
import { pageSize } from "./pagination.js";

const id = z.uuid(),
	score = z.number().min(0).max(100),
	level = z.number().int().min(0).max(4),
	note = z.string().trim().min(3).max(800);
const revision = z.number().int().min(0);
export const reviewMarks = z.strictObject({
	daily: z
		.array(z.strictObject({ activity: id, level }))
		.min(1)
		.max(100),
	professionalism: level,
	evidence: note,
});
export const submitMarks = z.strictObject({ revision, marks: reviewMarks });
const confirmed = z.strictObject({ reason: note, confirm: z.literal(true) });
export const decideGraduation = confirmed.extend({
	snapshot: z.string().length(64),
	revision,
	review: id,
});
export const certificateChange = confirmed.extend({
	decision: id,
	action: z.enum(["issue", "revoke", "reissue"]),
	previous: id.nullable(),
});
export const outcomeId = z.strictObject({ id });
export const legacyCertificate = z.strictObject({ pdf: z.string() });
export const certificateFile = z.union([
	z.strictObject({ pdf: z.string() }),
	z.strictObject({ url: z.url({ protocol: /^https$/ }) }),
]);
const task = z.strictObject({ id, title: z.string() });
export const graduationStatus = z.strictObject({
	details: z
		.strictObject({
			scope: id,
			pass: score,
			minimumCompetency: level,
			defenceMinimum: score,
			workshops: revision,
			credits: revision,
			reviewValid: z.boolean(),
			canPublish: z.boolean(),
			skills: z.array(
				z.strictObject({
					skill: z.string(),
					current: level,
					baseline: level.nullable(),
				}),
			),
			sessions: z.array(
				task.extend({ status: z.string().nullable(), credited: z.boolean() }),
			),
			assessments: z.array(
				task.extend({ score, feedback: z.string().nullable() }),
			),
			work: z.array(
				z.strictObject({
					id,
					items: z.array(evidenceItem),
					reflection: z.string().nullable(),
					feedback: z.string().nullable(),
				}),
			),
			decisions: z.array(
				z.strictObject({
					revision,
					date: z.iso.datetime(),
					reason: z.string(),
					score,
				}),
			),
		})
		.optional(),
	evaluator: z.boolean(),
	lead: z.boolean(),
	requiredProjects: z.number().int().optional(),
	daily: z.array(task),
	projects: z.array(task.extend({ score })),
	capstone: z
		.strictObject({ id, team: score, individual: score, defence: score })
		.nullable(),
	revision,
	marks: reviewMarks.nullable(),
	review: id.nullable(),
	snapshot: z.string(),
	grade: gradeBreakdown.nullable(),
	decision: id.nullable(),
	decisionRevision: revision,
	date: z.iso.datetime().nullable(),
	published: score.nullable(),
	certificate: id.nullable(),
	revoked: z.boolean(),
});
export const exportAcademics = z.strictObject({
	support: z.enum(["open", "paused"]).optional(),
	scope: id,
	q: z.string().trim().max(100),
});
export const assignCandidate = z.strictObject({
	reviewer: id,
	decision: id,
	confirm: z.literal(true),
});
export const talentOptions = z.array(
	z.strictObject({ id, name: z.string(), assigned: z.boolean().optional() }),
);
export const recommendationState = z.enum([
	"shortlist",
	"hold",
	"decline",
	"offer-record",
]);
export const panelReview = z.strictObject({
	decision: recommendationState,
	discipline: level,
	thinking: level,
	learning: level,
	collaboration: level,
	initiative: level,
	professionalism: level,
	rationale: note,
});
export const panelDecision = z.strictObject({
	revision,
	review: panelReview,
	confirm: z.literal(true),
});
export const competencyTimeline = z.strictObject({
	capturedAt: z.iso.datetime().nullable(),
	priorRevision: revision,
	entries: z.array(
		z.strictObject({
			skill: z.string(),
			level: z.number().int().min(1).max(4),
			verifiedAt: z.iso.datetime(),
			week: z.number().int().positive().nullable(),
			entry: z.boolean(),
			title: z.string(),
			feedback: z.string().nullable(),
		}),
	),
});
export const candidateList = z.array(
	z.strictObject({
		id,
		name: z.string(),
		track: z.string(),
		overall: score,
		projects: z.array(task.extend({ score })),
		defence: score,
		skills: z.array(
			z.strictObject({
				skill: z.string(),
				current: level,
				baseline: level.nullable(),
			}),
		),
		history: z.array(
			z.strictObject({ revision, review: panelReview, date: z.iso.datetime() }),
		),
	}),
);

export const compareCases = z.strictObject({ left: id, right: id });
export const releasedPair = z
	.array(candidateList.element.omit({ history: true }))
	.length(2);
export const candidateQuery = z.strictObject({
	track: z.string().trim().min(1).max(300).optional(),
	after: id.optional(),
	size: pageSize.optional(),
	selected: id.optional(),
	status: z.union([recommendationState, z.literal("pendingResult")]).optional(),
	q: z.string().trim().max(100).optional(),
});
export const candidatePage = z.strictObject({
	tracks: z.array(z.string()).optional(),
	items: candidateList,
	next: id.nullable(),
	total: z.number(),
	pending: z.number(),
	shortlist: z.number(),
});
