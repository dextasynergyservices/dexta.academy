import { randomUUID } from "node:crypto";
import type { ApiError } from "@dexta/pkg-contracts";
import {
	type ArgumentsHost,
	Catch,
	type ExceptionFilter,
	HttpException,
} from "@nestjs/common";
import * as Sentry from "@sentry/nestjs";
import type { Request, Response } from "express";

const codes: Record<number, ApiError["code"]> = {
	400: "INVALID_INPUT",
	401: "UNAUTHENTICATED",
	403: "FORBIDDEN",
	404: "NOT_FOUND",
	409: "CONFLICT",
	413: "TOO_LARGE",
	422: "INVALID_INPUT",
	429: "RATE_LIMITED",
	503: "UNAVAILABLE",
};
export type EnrollmentIssue =
	"alreadyEnrolled" | "cohortFull" | "trackFull" | "insufficientSeats";
export class EnrollmentConflict extends HttpException {
	constructor(readonly issue: EnrollmentIssue) {
		super("CONFLICT", 409);
	}
}
export class ActivityClosed extends HttpException {
	constructor() {
		super("ACTIVITY_CLOSED", 409);
	}
}
export function reject(
	res: Response,
	status: number,
	closed = false,
	issue?: EnrollmentIssue,
) {
	const requestId = String(res.getHeader("X-Request-Id") ?? randomUUID());
	res.setHeader("X-Request-Id", requestId);
	const code = closed ? "ACTIVITY_CLOSED" : (codes[status] ?? "INTERNAL_ERROR");
	const body: ApiError = {
		code,
		...(issue ? { fieldErrors: { selection: [issue] } } : {}),
		message: status >= 500 ? "Service unavailable" : "Request rejected",
		requestId,
	};
	res.status(status).json(body);
}
@Catch()
export class SafeErrors implements ExceptionFilter {
	catch(error: unknown, host: ArgumentsHost) {
		const http = host.switchToHttp();
		const res = http.getResponse<Response>();
		const status = error instanceof HttpException ? error.getStatus() : 500;
		if (status >= 500 && Sentry.isInitialized())
			res.locals.sentryEventId = Sentry.captureException(error, {
				tags: { requestId: String(http.getRequest<Request>().id) },
			});
		if (!res.headersSent)
			reject(
				res,
				status,
				error instanceof ActivityClosed,
				error instanceof EnrollmentConflict ? error.issue : undefined,
			);
	}
}
