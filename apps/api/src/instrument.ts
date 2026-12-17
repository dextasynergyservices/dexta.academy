import * as Sentry from "@sentry/nestjs";
import { config } from "./config.js";
const env = config(process.env);
if (env.SENTRY_DSN && env.NODE_ENV !== "test") {
	Sentry.init({
		dsn: env.SENTRY_DSN,
		environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV,
		release: env.SENTRY_RELEASE || undefined,
		dataCollection: {
			userInfo: false,
			cookies: false,
			httpHeaders: false,
			httpBodies: [],
			urlQueryParams: false,
			databaseQueryData: false,
			frameContextLines: 0,
		},
		tracesSampleRate: 0.05,
		beforeBreadcrumb: () => null,
		beforeSend(event) {
			const values = event.exception?.values?.map((item) => ({
				type: "Error",
				value: "API failure",
				stacktrace: {
					frames: item.stacktrace?.frames?.map(
						({ filename, lineno, colno, in_app }) => ({
							filename: filename?.split(/[?#]/)[0],
							lineno,
							colno,
							in_app,
						}),
					),
				},
			}));
			return {
				type: undefined,
				event_id: event.event_id,
				platform: event.platform,
				timestamp: event.timestamp,
				level: event.level,
				release: event.release,
				environment: event.environment,
				exception: { values },
				tags: { requestId: event.tags?.requestId },
			};
		},
		beforeSendTransaction(event) {
			return {
				type: event.type,
				event_id: event.event_id,
				timestamp: event.timestamp,
				start_timestamp: event.start_timestamp,
				release: event.release,
				environment: event.environment,
				transaction: "api",
				contexts: {
					trace: event.contexts?.trace && {
						trace_id: event.contexts.trace.trace_id,
						span_id: event.contexts.trace.span_id,
						op: "http.server",
					},
				},
				request: undefined,
				user: undefined,
				extra: undefined,
				tags: undefined,
				spans: [],
				breadcrumbs: [],
			};
		},
	});
}
