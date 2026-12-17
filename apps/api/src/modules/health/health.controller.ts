import {
	applyDecorators,
	Controller,
	Get,
	Header,
	Inject,
} from "@nestjs/common";
import {
	ApiTags,
	ApiOperation,
	ApiExtension,
	ApiOkResponse,
	ApiResponse,
} from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { type ApiError, type ProbeResult } from "@dexta/pkg-contracts";
import { HealthService } from "./health.service.js";

function probe(
	status: ProbeResult["status"],
	operationId: string,
	summary: string,
) {
	return applyDecorators(
		Header("Cache-Control", "no-store"),
		ApiOperation({
			operationId,
			summary,
			description:
				summary +
				". Public read without prerequisites, side effects, pagination or application throttling. Safe to retry.",
		}),
		ApiExtension("x-required-permissions", []),
		ApiExtension("x-resource-scope", "public"),
		ApiExtension("x-side-effects", []),
		ApiExtension("x-human-confirmation", false),
		ApiExtension("x-dexta-risk", "low"),
		ApiExtension("x-idempotency", "safe"),
		ApiOkResponse({
			description: "Probe succeeded",
			schema: {
				type: "object",
				required: ["status"],
				properties: {
					status: { type: "string", enum: [status], example: status },
				},
			},
		}),
		...(
			[
				[400, "INVALID_INPUT", "Request rejected"],
				[403, "FORBIDDEN", "Request rejected"],
				[413, "TOO_LARGE", "Request rejected"],
				[500, "INTERNAL_ERROR", "Service unavailable"],
				[503, "UNAVAILABLE", "Service unavailable"],
			] as const
		).map(([code, errorCode, message]) =>
			ApiResponse({
				status: code,
				description: errorCode,
				schema: {
					type: "object",
					required: ["code", "message", "requestId"],
					properties: {
						code: {
							type: "string",
							enum: [errorCode satisfies ApiError["code"]],
							example: errorCode,
						},
						message: { type: "string", example: message },
						requestId: {
							type: "string",
							format: "uuid",
							example: "11111111-1111-4111-8111-111111111111",
						},
					},
				},
			}),
		),
	);
}
@ApiTags("Health")
@SkipThrottle()
@Controller("health")
export class HealthController {
	constructor(@Inject(HealthService) private readonly health: HealthService) {}
	@Get("live")
	@probe("ok", "getLiveness", "Check API process liveness")
	live(): ProbeResult {
		return { status: "ok" };
	}
	@Get("ready")
	@probe("ready", "getReadiness", "Check required service readiness")
	ready() {
		return this.health.readiness();
	}
}
