import { z } from "zod";
import { pageSize } from "./pagination.js";

const label = z.string().trim().min(1).max(160);
const prose = z.string().trim().max(10000);
const base = { id: z.uuid(), title: label };
const link = z
	.string()
	.max(2048)
	.url()
	.refine((value) => {
		const url = URL.parse(value);
		return url?.protocol === "https:" && !url.username && !url.password;
	});
export const material = z
	.strictObject({
		...base,
		required: z.boolean(),
		creator: label,
		reviewed: z.iso.date(),
		duration: z.number().int().nonnegative(),
		section: z.string().max(180),
		file: z.uuid().optional(),
		url: link.optional(),
		text: prose.optional(),
	})
	.refine((v) => [v.file, v.url, v.text].filter(Boolean).length === 1);
export const lesson = z.strictObject({
	...base,
	objectives: label,
	instructions: prose.min(1),
	practice: prose.min(1),
	evidence: prose.min(1),
	discussion: prose,
	duration: z.number().int().positive(),
	prerequisites: z.array(z.uuid()),
	resources: z.array(material).min(1),
	evaluatorNotes: prose,
});
export const courseModule = z.strictObject({
	...base,
	lessons: z.array(lesson).min(1),
});
export const course = z.strictObject({
	...base,
	modules: z.array(courseModule).min(1),
});
export const curriculum = z
	.strictObject({
		kind: z.literal("curriculum"),
		title: label,
		locale: z.literal("en"),
		competencies: z.array(label).min(1),
		courses: z.array(course).min(1),
	})
	.refine((value) => {
		const seen = new Set<string>(),
			prior = new Set<string>();
		for (const course of value.courses) {
			if (seen.has(course.id)) return false;
			seen.add(course.id);
			for (const module of course.modules) {
				if (seen.has(module.id)) return false;
				seen.add(module.id);
				for (const lesson of module.lessons) {
					if (
						lesson.prerequisites.some((id) => !prior.has(id)) ||
						new Set(lesson.prerequisites).size !== lesson.prerequisites.length
					)
						return false;
					prior.add(lesson.id);
					for (const node of [lesson, ...lesson.resources]) {
						if (seen.has(node.id)) return false;
						seen.add(node.id);
					}
				}
			}
		}
		return true;
	});
const percent = z.number().min(0).max(100);
export const policy = z
	.strictObject({
		kind: z.literal("policy"),
		title: label,
		weights: z.strictObject({
			daily: percent,
			assessments: percent,
			weekly: percent,
			capstone: percent,
			defence: percent,
			professionalism: percent,
		}),
		teamPercent: percent,
		pass: percent,
		defenceMinimum: percent,
		minimumCompetency: z.number().int().min(0).max(4),
		workshops: z.number().int().nonnegative(),
	})
	.refine(
		(v) => Object.values(v.weights).reduce((sum, w) => sum + w, 0) === 100,
	);
export const contentBody = z.union([curriculum, policy]);
export const versionQuery = z.strictObject({
	trackId: z.uuid(),
	kind: z.enum(["policy", "curriculum"]),
	size: pageSize.optional(),
	after: z.uuid().optional(),
});
export const draftInput = z.strictObject({
	trackId: z.uuid(),
	body: contentBody,
	source: z.uuid().optional(),
});
export const draftEdit = z.strictObject({
	revision: z.number().int().positive(),
	body: contentBody,
});
export const publishInput = z.strictObject({
	revision: z.number().int().positive(),
	changelog: z.string().trim().min(3).max(500),
});
export const retireInput = z.strictObject({
	reason: z.string().trim().min(3).max(500),
});
export const discardDraft = retireInput.extend({
	revision: z.number().int().positive(),
});
export const discardBrief = discardDraft.extend({ program: z.uuid() });
export const discardedDraft = z.strictObject({ id: z.uuid() });
export const versionHeader = z.strictObject({
	id: z.uuid(),
	trackId: z.uuid(),
	kind: z.enum(["policy", "curriculum"]),
	title: label,
	revision: z.number().int(),
	state: z.enum(["draft", "published", "retired"]),
	changelog: z.string(),
	checksum: z.string().nullable(),
});
export const versionDetail = versionHeader.extend({ body: contentBody });
export const versionPage = z.strictObject({
	items: z.array(versionHeader),
	next: z.uuid().nullable(),
});
export type ContentBody = z.infer<typeof contentBody>;
export type Curriculum = z.infer<typeof curriculum>;
export type Lesson = z.infer<typeof lesson>;
export type Version = z.infer<typeof versionDetail>;

export const contentLookup = z.strictObject({
	workspace: z.enum(["admin", "lead"]),
	q: z.string().trim().min(2).max(100),
});
export const contentMatches = z.strictObject({
	more: z.boolean(),
	items: z
		.array(
			z.strictObject({
				kind: z.enum(["course", "lesson", "project"]),
				id: z.uuid(),
				title: label,
				program: z.uuid(),
				context: z.string(),
				track: z.uuid().nullable(),
				version: z.uuid(),
				revision: z.number().int().positive(),
			}),
		)
		.max(10),
});
