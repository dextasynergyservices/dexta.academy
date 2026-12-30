import { z } from "zod";
import { pageSize } from "./pagination.js";

const title = z.string().trim().min(1).max(160);
const text = z.string().trim().min(1).max(3000);
export const evidenceTypes = [
	"repository",
	"deployment",
	"design",
	"text",
	"pdf",
	"image",
	"source",
	"rationale",
	"qa",
	"credits",
	"disclosure",
] as const;
const deliverable = z.strictObject({
	type: z.enum(evidenceTypes),
	instructions: text,
	required: z.boolean(),
	owner: z.enum(["individual", "team"]),
	dueRule: title,
	track: z.uuid().nullable(),
});
export const projectBrief = z
	.strictObject({
		title,
		scenario: text,
		objectives: text,
		criteria: text,
		tracks: z.array(z.uuid()).min(1).max(32),
		milestones: z.array(title).max(30),
		deliverables: z.array(deliverable).min(1).max(40),
		ai: z.enum(["assisted", "guided", "independent"]),
		rubric: z.uuid(),
	})
	.refine(
		(b) =>
			new Set(b.tracks).size === b.tracks.length &&
			b.deliverables.every((d) => !d.track || b.tracks.includes(d.track)) &&
			b.tracks.every((track) =>
				b.deliverables.some(
					(d) => d.required && (!d.track || d.track === track),
				),
			),
	);
export type ProjectBrief = z.infer<typeof projectBrief>;
const id = z.uuid();
export const projectWrite = z.strictObject({
	program: id,
	id,
	revision: z.number().int().nonnegative(),
	source: id.optional(),
	body: projectBrief,
});
export const projectTransition = z.strictObject({
	program: id,
	revision: z.number().int().positive(),
	action: z.enum(["publish", "retire"]),
});
export const projectVersion = z.strictObject({
	id,
	definition: id,
	version: z.number().int().positive(),
	revision: z.number().int().positive(),
	state: z.enum(["draft", "published", "retired"]),
	body: projectBrief,
});
export type ProjectVersion = z.infer<typeof projectVersion>;
export const projectFilter = z.strictObject({
	version: id.optional(),
	archive: z.enum(["active", "all"]).optional(),
	program: id,
	size: pageSize.optional(),
	after: id.optional(),
});
export const projectPage = z.strictObject({
	archived: z.number().optional(),
	items: z.array(projectVersion),
	next: id.nullable(),
	tracks: z.array(z.strictObject({ id, title })),
	rubrics: z.array(
		z.strictObject({ id, title, track: id, cohort: z.string() }),
	),
});
export type ProjectPage = z.infer<typeof projectPage>;
