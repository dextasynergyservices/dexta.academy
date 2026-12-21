import * as Sentry from "@sentry/react";
export function initialize() {
	Sentry.init({
		dsn: import.meta.env.VITE_SENTRY_DSN,
		environment:
			import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
		release: import.meta.env.VITE_SENTRY_RELEASE,
		integrations: [Sentry.browserTracingIntegration()],
		tracesSampleRate: 0.05,
		dataCollection: {
			userInfo: false,
			cookies: false,
			httpHeaders: false,
			httpBodies: [],
			urlQueryParams: false,
		},
		beforeBreadcrumb: () => null,
		beforeSend(event) {
			const values = event.exception?.values?.map((item) => ({
				type: "Error",
				value: "Web failure",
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
				tags:
					typeof event.tags?.requestId === "string" &&
					/^[a-f0-9-]{36}$/i.test(event.tags.requestId)
						? { requestId: event.tags.requestId }
						: undefined,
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
				transaction: "web",
				contexts: {
					trace: event.contexts?.trace && {
						trace_id: event.contexts.trace.trace_id,
						span_id: event.contexts.trace.span_id,
						op: "navigation",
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
export const report = Sentry.captureException;
