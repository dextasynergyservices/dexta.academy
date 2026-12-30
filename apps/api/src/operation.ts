import { apiError, expandedJson } from "@dexta/pkg-contracts";
import {
	applyDecorators,
	HttpCode,
	UnprocessableEntityException,
	UseInterceptors,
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
import { negotiateJson, originalJson } from "./response-variants.js";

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
function pagination(id: string) {
	if (
		[
			"listAccess",
			"searchAccessPeople",
			"previewEnrollment",
			"listPrograms",
			"listProjects",
			"listTracks",
			"listCohorts",
			"listEnrollments",
			"listVersions",
			"attendanceRoster",
			"cohortDashboard",
			"academicHistory",
			"candidatePage",
			"discussionAnswers",
		].includes(id)
	)
		return " Use next as after. Keep the same filters and size (10, 20 or 50) until next is null.";
	if (["notificationInbox", "discussionThreads"].includes(id))
		return " Use next as before. Keep the same filters and size (10, 20 or 50) until next is null.";
	if (["queue", "reviewOversight"].includes(id))
		return " Send the last displayed attempt ID as after with the same filters, order and size. Page indices start at zero.";
	if (
		[
			"listFiles",
			"projectTargets",
			"projectPublications",
			"projectReviews",
			"assignedDefenceSessions",
			"listDefences",
			"manageTeams",
			"teamCandidates",
			"learnerTeams",
			"mentorTeams",
			"teamWorkspace",
			"peerObservations",
			"moderationQueue",
			"chatFiles",
			"communityAnnouncements",
		].includes(id)
	)
		return " Set take to the displayed count plus one (maximum 51). If the extra record exists, pass the last displayed ID as after. For nested lists this applies to files, learners or events. For scheduled defences use the team ID.";
	if (id === "availableReviewers")
		return " Pass the last reviewer ID as after. Stop on a short page.";
	if (id === "messageHistory")
		return " Continue from the first or last message position while more is true.";
	return " No pagination.";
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
	const original = originalJson.get(output);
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
				" Rate limited." +
				pagination(id),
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
		...(original
			? [
					UseInterceptors(negotiateJson(original, output)),
					ApiOkResponse({
						description: `${summary}. Send Accept: ${expandedJson} for the expanded fields. Standard JSON is the default.`,
						content: {
							"application/json": { schema: schema(original) },
							[expandedJson]: { schema: schema(output) },
						},
					}),
				]
			: [ApiOkResponse({ description: summary, schema: schema(output) })]),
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
