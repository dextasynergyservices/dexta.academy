import { createAcademyClient, type ApiError } from "@dexta/pkg-contracts";
export const api = createAcademyClient(
	new URL(
		import.meta.env.VITE_API_BASE_URL ||
			(import.meta.env.DEV ? "http://localhost:3000" : location.origin),
		location.origin,
	).origin,
);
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
