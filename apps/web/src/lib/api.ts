import { type ApiError, createAcademyClient } from "@dexta/pkg-contracts";
export const apiOrigin = new URL(
	import.meta.env.VITE_API_BASE_URL ||
		(import.meta.env.DEV ? "http://localhost:3000" : location.origin),
	location.origin,
).origin;
export const api = createAcademyClient(apiOrigin);
export function messageKey(code: ApiError["code"]) {
	switch (code) {
		case "UNAUTHENTICATED":
		case "FORBIDDEN":
			return "restricted";
		case "NOT_FOUND":
			return "notFound";
		case "INVALID_INPUT":
			return "invalid";
		default:
			return "error";
	}
}
api.use({
	onResponse({ request, response }) {
		if (
			response.status === 401 &&
			new URL(request.url).pathname !== "/api/v1/me"
		)
			window.dispatchEvent(new Event("academy-unauthorized"));
		const requestId = response.headers.get("X-Request-Id");
		if (
			response.status >= 500 &&
			import.meta.env.VITE_SENTRY_DSN &&
			requestId &&
			/^[a-f0-9-]{36}$/i.test(requestId)
		)
			void import("./monitoring").then((m) =>
				m.report(new Error("API unavailable"), { tags: { requestId } }),
			);
	},
});
