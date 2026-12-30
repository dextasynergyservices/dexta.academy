import { z } from "zod";

export * from "./catalogue.js";
export * from "./cohorts.js";
export * from "./content.js";
export * from "./delivery.js";
export * from "./enrollments.js";
export * from "./identity.js";

import createClient from "openapi-fetch";
import type { paths } from "./openapi.gen.js";

export const expandedJson = "application/vnd.dexta.academy.expanded+json";
export function createAcademyClient(baseUrl: string) {
	return createClient<paths>({
		baseUrl,
		credentials: "include",
		headers: { Accept: `${expandedJson}, application/json;q=0.9` },
	});
}
export const errorCodes = [
	"INVALID_INPUT",
	"UNAUTHENTICATED",
	"FORBIDDEN",
	"NOT_FOUND",
	"CONFLICT",
	"ACTIVITY_CLOSED",
	"TOO_LARGE",
	"RATE_LIMITED",
	"UNAVAILABLE",
	"INTERNAL_ERROR",
] as const;
export const apiError = z.object({
	code: z.enum(errorCodes),
	message: z.string(),
	requestId: z.string(),
	fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
});
export type ApiError = z.infer<typeof apiError>;
export const probeResult = z.object({ status: z.enum(["ok", "ready"]) });
export type ProbeResult = z.infer<typeof probeResult>;

export * from "./assessment.js";
export * from "./assignments.js";
export * from "./business.js";
export * from "./chat.js";
export * from "./defence.js";
export * from "./discussions.js";
export * from "./notifications.js";
export type { operations, paths } from "./openapi.gen.js";
export * from "./outcomes.js";
export { nameSort, rosterSort } from "./pagination.js";
export * from "./projects.js";
export * from "./reporting.js";
export * from "./teams.js";
export * from "./workshops.js";
