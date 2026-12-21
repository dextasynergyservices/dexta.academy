import { z } from "zod";
export * from "./identity.js";
import createClient from "openapi-fetch";
import type { paths } from "./openapi.gen.js";

export function createAcademyClient(baseUrl: string) {
	return createClient<paths>({ baseUrl, credentials: "include" });
}
export const errorCodes = [
	"INVALID_INPUT",
	"UNAUTHENTICATED",
	"FORBIDDEN",
	"NOT_FOUND",
	"CONFLICT",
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
export type { paths, operations } from "./openapi.gen.js";
