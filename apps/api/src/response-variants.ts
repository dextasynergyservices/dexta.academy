import * as c from "@dexta/pkg-contracts";
import { type NestInterceptor } from "@nestjs/common";
import type { Request, Response } from "express";
import { map } from "rxjs";
import { z } from "zod";

// Published JSON responses are closed objects. Strip additions only at the
// affected level, after validating the complete authorized result.
const profile = c.academicProfile.omit({ publishedOverall: true }).strip();
const schedule = { defenceAt: true, defenceRevision: true } as const;
export const originalJson = new Map<z.ZodType, z.ZodType>([
	[
		c.graduationStatus,
		c.graduationStatus.omit({ requiredProjects: true }).strip(),
	],
	[c.teamCandidates, c.teamCandidates.omit({ limits: true }).strip()],
	[c.academicProfile, profile],
	[c.matrix, z.array(profile)],
	[
		c.defenceQueue,
		z.array(
			c.defenceQueue.element
				.omit({ scope: true, submitted: true, teamId: true, teamWeight: true })
				.strip(),
		),
	],
	[c.teamList, z.array(c.teamSummary.omit(schedule).strip())],
	[c.teamSpace, c.teamSpace.omit(schedule).strip()],
	[c.projectPage, c.projectPage.omit({ archived: true }).strip()],
	[
		c.reviewQueue,
		c.reviewQueue
			.omit({ assigned: true, pending: true, unverified: true })
			.strip(),
	],
	[c.evidence, c.evidence.omit({ previousAttempts: true }).strip()],
	[
		c.staffList,
		c.staffList.extend({
			workshops: z
				.array(
					c.staffList.shape.workshops
						.unwrap()
						.element.omit({ scope: true })
						.strip(),
				)
				.optional(),
		}),
	],
]);

export function negotiateJson(
	original: z.ZodType,
	expanded: z.ZodType,
): NestInterceptor {
	return {
		intercept(context, next) {
			const http = context.switchToHttp();
			const req = http.getRequest<Request>();
			const res = http.getResponse<Response>();
			res.vary("Accept");
			const detailed =
				req.accepts(["application/json", c.expandedJson]) === c.expandedJson;
			return next.handle().pipe(
				map((body: unknown) => {
					const result = expanded.parse(body);
					if (!detailed) return original.parse(result);
					res.type(c.expandedJson);
					return result;
				}),
			);
		},
	};
}
