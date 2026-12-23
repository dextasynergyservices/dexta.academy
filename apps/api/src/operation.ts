import { apiError } from "@dexta/pkg-contracts";
import {
	applyDecorators,
	HttpCode,
	UnprocessableEntityException,
} from "@nestjs/common";
import {
	ApiBody,
	ApiCookieAuth,
	ApiExtension,
	ApiOkResponse,
	ApiOperation,
	ApiParam,
	ApiResponse,
} from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";

const schema = (type: z.ZodType) =>
	z.toJSONSchema(type, { target: "openapi-3.0" }) as Record<string, unknown>;
const standardError = apiError.extend({
	code: apiError.shape.code.exclude(["ACTIVITY_CLOSED"]),
});
const activityWrites = new Set([
	"syncProgress",
	"saveProjectEvidence",
	"submitProjectEvidence",
	"startTest",
	"saveAnswers",
	"submitTest",
]);
export function input<T extends z.ZodType>(
	type: T,
	value: unknown,
): z.infer<T> {
	const parsed = type.safeParse(value);
	if (!parsed.success) throw new UnprocessableEntityException();
	return parsed.data;
}
export function requestId(req: Request) {
	return String(req.id);
}
export function operation(
	id: string,
	summary: string,
	scope: string,
	output: z.ZodType,
	body?: z.ZodType,
	withId = false,
	read = false,
) {
	const isPublic = scope === "invited";
	const sensitive = !read && !isPublic;
	return applyDecorators(
		HttpCode(200),
		ApiOperation({
			operationId: id,
			summary,
			description:
				summary +
				". Scope: " +
				scope +
				". " +
				(read
					? "Read only."
					: "Changes require exact browser origin and explicit intent. Refresh state before retrying.") +
				([
					"listAccess",
					"listPrograms",
					"listProjects",
					"listTracks",
					"listCohorts",
					"listEnrollments",
					"listVersions",
				].includes(id)
					? " Rate limited. Pass next as after for the next 20 records."
					: " Rate limited. No pagination."),
		}),
		ApiExtension("x-required-permissions", isPublic ? [] : [scope]),
		ApiExtension("x-resource-scope", scope),
		ApiExtension("x-side-effects", read ? [] : [id]),
		ApiExtension("x-human-confirmation", sensitive),
		ApiExtension("x-dexta-risk", sensitive ? "high" : "low"),
		ApiExtension(
			"x-idempotency",
			read
				? "safe"
				: ["inviteMember", "commitMigration"].includes(id)
					? "idempotencyKey"
					: "check-state",
		),
		...(withId ? [ApiParam({ name: "id", format: "uuid", type: String })] : []),
		...(!isPublic ? [ApiCookieAuth()] : []),
		...(body ? [ApiBody({ schema: schema(body) })] : []),
		ApiOkResponse({ description: summary, schema: schema(output) }),
		...[400, 401, 403, 404, 409, 413, 422, 429, 500, 503].map((status) =>
			ApiResponse({
				status,
				description: "Safe API error",
				schema: schema(
					status === 409 && activityWrites.has(id) ? apiError : standardError,
				),
			}),
		),
	);
}
