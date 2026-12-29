import { z } from "zod";
import { rubricVersion } from "./assessment.js";
import { releaseInput } from "./delivery.js";
import { projectBrief } from "./projects.js";

const id = z.uuid();
const person = z.strictObject({ id, name: z.string() });
export const targets = z.array(
	person.extend({
		scope: id,
		cohort: z.string(),
		track: z.string(),
		mentors: z.array(person),
	}),
);
export const assignProject = releaseInput
	.pick({ opens: true, due: true, closes: true, late: true, attempts: true })
	.extend({ id, program: id, version: id, enrollment: id, mentor: id });
export type ProjectAssignment = z.infer<typeof assignProject>;
export const evidenceItem = z.strictObject({
	position: z.number().int().min(1).max(40),
	value: z.string().trim().max(4000),
	sha: z.string().trim().max(40),
});
export const repositoryStatus = z.array(
	z.strictObject({ position: z.number().int(), observed: z.boolean() }),
);
export const projectEvidence = z.strictObject({
	items: z.array(evidenceItem).max(40),
	reflection: z.string().trim().max(3000),
	disclosure: z.string().trim().max(3000),
});
export type Evidence = z.infer<typeof projectEvidence>;
export const draftEvidence = projectEvidence.extend({
	id,
	revision: z.number().int().min(0),
});
export const submitEvidence = z.strictObject({
	revision: z.number().int().positive(),
});
export const projectVerdict = z.strictObject({
	decision: z.enum(["approved", "rejected"]),
	feedback: z.string().trim().min(3).max(3000),
	levels: z.array(z.number().int().min(0).max(4)).min(1).max(20),
});
export const recommendation = projectVerdict.extend({
	revision: z.number().int().nonnegative(),
});
export const publishVerdict = z.strictObject({
	revision: z.number().int().positive(),
	reason: z.string().trim().min(3).max(500),
});
export const projectResult = projectVerdict.extend({
	score: z.number().min(0).max(100),
});
export const submission = draftEvidence.extend({
	attempt: z.number().int().positive(),
	submitted: z.iso.datetime().nullable(),
	feedback: z.string().nullable(),
	result: projectResult.optional(),
	underReview: z.boolean().optional(),
});
export const projectWork = z.strictObject({
	id,
	brief: projectBrief,
	version: z.number().int(),
	track: id,
	late: z.enum(["allow", "deny"]),
	opens: z.iso.datetime(),
	due: z.iso.datetime(),
	closes: z.iso.datetime(),
	attempts: z.number().int(),
	status: z.enum(["scheduled", "open", "closed"]),
	history: z.array(submission),
});
export const workList = z.array(projectWork);
export type ProjectWork = z.infer<typeof projectWork>;
export const reviewWork = z.array(
	z.strictObject({
		id,
		learner: z.string(),
		title: z.string(),
		due: z.iso.datetime(),
		evidence: submission,
		previous: z.array(submission).optional(),
		recommendation: projectResult
			.extend({ revision: z.number().int() })
			.optional(),
		specs: z.array(
			projectBrief.shape.deliverables.element.extend({
				position: z.number().int(),
			}),
		),
		rubric: rubricVersion.shape.body,
	}),
);
export const requestRevision = z.strictObject({
	feedback: z.string().trim().min(3).max(3000),
});
export const projectReceipt = z.strictObject({ id });
export const projectFile = z.strictObject({ file: id });
export function scopedSpecs(brief: ProjectWork["brief"], track: string) {
	return brief.deliverables
		.map((spec, i) => ({ ...spec, position: i + 1 }))
		.filter((d) => !d.track || d.track === track);
}
export function validEvidence(
	type: ProjectWork["brief"]["deliverables"][number]["type"],
	item: Evidence["items"][number],
) {
	const { value, sha } = item;
	if (!value || (type !== "repository" && sha)) return false;
	if (type === "pdf" || type === "image") return id.safeParse(value).success;
	if (!["repository", "deployment", "source", "design"].includes(type))
		return true;
	try {
		const url = new URL(value);
		if (
			url.protocol !== "https:" ||
			url.username ||
			url.password ||
			url.port ||
			!url.hostname.includes(".") ||
			(url.pathname === "/" && type !== "deployment")
		)
			return false;
		if (type === "repository")
			return (
				["github.com", "gitlab.com", "bitbucket.org"].includes(url.hostname) &&
				/^\/[\w.-]+\/[\w.-]+\/?$/.test(url.pathname) &&
				/^[a-f0-9]{40}$/i.test(sha)
			);
		if (type === "design" || type === "source")
			return /^(www\.)?(figma\.com|canva\.com)$/.test(url.hostname);
		return true;
	} catch {
		return false;
	}
}

export const repositoryBinding = z.strictObject({
	installation: z.string().regex(/^[1-9][0-9]{0,14}$/),
	repository: z.string().regex(/^[1-9][0-9]{0,14}$/),
	fullName: z
		.string()
		.max(200)
		.regex(/^[a-z0-9-]+\/[a-z0-9_-][a-z0-9._-]*$/),
	reason: z.string().trim().min(5).max(500),
});
export const boundAssignment = z.strictObject({ id: z.uuid() });
