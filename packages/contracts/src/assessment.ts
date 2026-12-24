import { z } from "zod";
import { releaseInput } from "./delivery.js";
import { pageSize } from "./pagination.js";

const title = z.string().trim().min(1).max(160);
const note = z.string().trim().min(1).max(4000);
export const question = z.strictObject({
	id: z.uuid(),
	type: z.enum([
		"single",
		"multiple",
		"short",
		"long",
		"coding",
		"design",
		"external",
		"case",
		"oral",
		"practical",
		"rubric",
	]),
	prompt: note,
	points: z.number().int().min(1).max(1000),
	skill: title,
	choices: z.array(title).max(10),
});
export const assessmentBody = z.strictObject({
	title,
	instructions: note,
	kind: z.enum(["entry", "knowledge", "practical", "final"]),
	randomize: z.boolean(),
	lesson: z.uuid().nullable(),
	rubric: z.uuid().nullable(),
	questions: z.array(question).min(1).max(80),
	ai: releaseInput.shape.ai,
	visibility: releaseInput.shape.visibility,
	minutes: releaseInput.shape.minutes,
	attempts: releaseInput.shape.attempts,
	opens: z.iso.datetime(),
	due: z.iso.datetime(),
	closes: z.iso.datetime(),
	reveal: z.literal("never"),
});
export const itemKeys = z
	.array(
		z.strictObject({
			id: z.uuid(),
			correct: z.array(z.number().int().min(0).max(9)).max(10),
		}),
	)
	.max(80);
export const edition = z.strictObject({
	scope: z.uuid(),
	id: z.uuid(),
	revision: z.number().int().nonnegative(),
	version: z.uuid(),
});
export const assessmentWrite = edition.extend({
	body: assessmentBody,
	keys: itemKeys,
	publish: z.boolean(),
});
export const assessmentList = z.array(assessmentWrite);
export type Definition = z.infer<typeof assessmentWrite>;
export type Item = z.infer<typeof question>;
export function objective(q: Item) {
	return q.type === "single" || q.type === "multiple";
}
export function validDefinition({ body: b, keys }: Definition) {
	const qs = b.questions;
	if (
		Date.parse(b.opens) > Date.parse(b.due) ||
		Date.parse(b.due) > Date.parse(b.closes) ||
		b.opens === b.closes ||
		new Set(qs.map((q) => q.id)).size !== qs.length ||
		keys.length !== qs.filter(objective).length
	)
		return false;
	return qs.every((q) => {
		if (!objective(q)) return !!b.rubric && !q.choices.length;
		const a = keys.find((k) => k.id === q.id)?.correct;
		return (
			!!a?.length &&
			new Set(a).size === a.length &&
			a.every((i) => i < q.choices.length) &&
			q.choices.length >= 2 &&
			new Set(q.choices).size === q.choices.length &&
			(q.type !== "single" || a.length === 1)
		);
	});
}

export const academicScopes = z.array(
	z.strictObject({
		scope: z.uuid(),
		version: z.uuid(),
		title,
		lead: z.boolean(),
		author: z.boolean(),
		grader: z.boolean(),
		lessons: z.array(z.strictObject({ id: z.uuid(), title })),
	}),
);
export type AcademicScope = z.infer<typeof academicScopes>[number];

export const answerMap = z.record(z.uuid(), z.string().max(4000));
export const startTest = z.strictObject({
	enrollment: z.uuid(),
	request: z.uuid(),
});
export const answerWrite = z.strictObject({
	enrollment: z.uuid(),
	revision: z.number().int().positive(),
	answers: answerMap,
	disclosure: z.string().trim().max(2000),
});
export const testSession = z.strictObject({
	id: z.uuid(),
	revision: z.number().int(),
	deadline: z.iso.datetime(),
	now: z.iso.datetime(),
	submitted: z.iso.datetime().nullable(),
	questions: z.array(question),
	answers: answerMap,
	disclosure: z.string(),
});
export const receipt = z.strictObject({
	id: z.uuid(),
	number: z.number(),
	submitted: z.iso.datetime().nullable(),
	deadline: z.iso.datetime(),
	score: z.number().nullable(),
	feedback: z.string().nullable(),
});
export const testList = z.array(
	assessmentBody
		.omit({ questions: true, rubric: true, randomize: true })
		.extend({
			id: z.uuid(),
			revision: z.number(),
			status: z.enum(["scheduled", "locked", "open", "closed"]),
			count: z.number(),
			manual: z.boolean(),
			history: z.array(receipt),
		}),
);
export type TestCard = z.infer<typeof testList>[number];
export type TestSession = z.infer<typeof testSession>;

export const criterion = z.strictObject({
	id: z.uuid(),
	title,
	weight: z.number().int().min(1).max(100),
	anchors: z.array(title).length(5),
});
export const rubricVersion = edition.extend({
	publish: z.boolean(),
	body: z.strictObject({ title, criteria: z.array(criterion).min(1).max(20) }),
});
export const rubricList = z.array(rubricVersion);
export type Rubric = z.infer<typeof rubricVersion>;
export const reviewPage = z.strictObject({
	order: z.enum(["order", "oldest", "newest", "byName"]).optional(),
	after: z.uuid().optional(),
	q: z.string().trim().max(100).optional(),
	scope: z.uuid(),
	filter: z.enum(["all", "pending", "reviewed"]),
	size: pageSize.optional(),
	page: z.number().int().min(0).max(10000),
});
export const oversightPage = reviewPage.partial({ scope: true });
export const queueItem = z.strictObject({
	id: z.uuid(),
	title,
	name: title,
	submitted: z.iso.datetime(),
	reviewed: z.boolean(),
	revision: z.number().int(),
	assignee: z.uuid().nullable(),
});
export const reviewer = z.strictObject({ id: z.uuid(), name: title });
export const reviewQueue = z.strictObject({
	unverified: z.number().int().nonnegative().optional(),
	assigned: z.number().int().nonnegative().optional(),
	pending: z.number().int().nonnegative().optional(),
	rows: z.array(queueItem),
	total: z.number(),
	staff: z.array(reviewer),
});
export const reviewOversight = z.strictObject({
	rows: z.array(
		queueItem
			.omit({ revision: true, assignee: true })
			.extend({ enrollment: z.uuid() }),
	),
	total: z.number().int().nonnegative(),
});
export const assignReview = z.strictObject({
	scope: z.uuid(),
	assignee: z.uuid(),
	revision: z.number().int(),
});
export const marks = z
	.array(
		z.strictObject({
			id: z.uuid(),
			levels: z.array(z.number().int().min(-1).max(4)).max(20),
		}),
	)
	.max(80);
export const reviewDraft = z.strictObject({
	marks,
	feedback: z.string().max(4000),
	reason: z.string().max(500),
});
export const reviewWrite = reviewDraft.extend({
	scope: z.uuid(),
	revision: z.number().int().min(0),
	action: z.enum(["save", "recommend", "publish", "retest"]),
});
export const evidence = queueItem.extend({
	previousAttempts: z
		.array(
			z.strictObject({
				sequence: z.number().int(),
				submitted: z.iso.datetime(),
				score: z.number().nullable(),
				feedback: z.string().nullable(),
			}),
		)
		.optional(),
	answers: answerMap,
	questions: z.array(question),
	disclosure: z.string(),
	earned: z.number(),
	rubric: rubricVersion.nullable(),
	draft: reviewDraft.nullable(),
	recommendation: reviewDraft.nullable(),
	retest: z.boolean(),
	history: z.array(
		z.strictObject({
			revision: z.number(),
			reason: z.string(),
			score: z.number(),
			feedback: z.string(),
		}),
	),
});
export type Review = ReturnType<typeof evidence.parse>;
export type Evaluation = ReturnType<typeof reviewWrite.parse>;

import { policy } from "./content.js";

const skillRecord = z.strictObject({
	result: z.uuid(),
	skill: title,
	level: z.number().int().min(0).max(4),
	notes: note,
	next: note,
	revision: z.number().int().min(0),
});
export const verifySkill = skillRecord.extend({
	scope: z.uuid(),
	reason: z.string().max(500),
});
export const skillHistory = skillRecord.extend({
	date: z.iso.datetime(),
	reviewer: title,
});
export const gradeBreakdown = z.strictObject({
	assessments: z.number().nullable(),
	overall: z.number().nullable(),
	gates: z.array(
		z.enum([
			"overall",
			"projects",
			"capstone",
			"defence",
			"skills",
			"attendance",
		]),
	),
});
export const academicProfile = z.strictObject({
	publishedOverall: z.number().nullable().optional(),
	id: z.uuid(),
	name: title,
	skills: z.array(title),
	sources: z.array(
		z.strictObject({
			id: z.uuid(),
			title,
			skills: z.array(title),
			baseline: z.boolean(),
		}),
	),
	history: z.array(skillHistory),
	policy: policy.nullable(),
	grade: gradeBreakdown.nullable(),
	snapshots: z.array(
		z.strictObject({
			id: z.uuid(),
			date: z.iso.datetime(),
			assessments: z.number().nullable(),
		}),
	),
});
export const matrix = z.array(academicProfile);
export type AcademicProfile = z.infer<typeof academicProfile>;
export const boardPolicy = z.strictObject({
	scope: z.uuid(),
	revision: z.number().int().min(0),
	enabled: z.boolean(),
	included: z.array(z.uuid()).max(100),
	reason: z.string().trim().min(3).max(500),
});
export const boardSettings = boardPolicy.omit({ reason: true }).extend({
	choices: z.array(z.strictObject({ id: z.uuid(), title, week: z.number() })),
});
export const rankFilter = z.strictObject({
	id: z.uuid(),
	window: z.string().max(50),
	size: pageSize.optional(),
	page: z.number().int().min(0).max(10000),
});
export const rankRow = z.strictObject({
	rank: z.number(),
	alias: title,
	score: z.number(),
});
export const ranking = boardSettings
	.omit({ scope: true, included: true, revision: true })
	.extend({
		hidden: z.boolean(),
		own: rankRow.nullable(),
		rows: z.array(rankRow),
		count: z.number(),
		asOf: z.iso.datetime(),
	});
export const privacyChoice = z.strictObject({
	id: z.uuid(),
	hidden: z.boolean(),
});
