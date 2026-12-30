// Only translate known status codes. Never render provider messages or response bodies.
export class RequestFailure extends Error {
	readonly status: number;
	constructor(status: number) {
		super("Request failed");
		this.status = status;
	}
}
export function ensureOk(response: Response) {
	if (!response.ok) throw new RequestFailure(response.status);
}
export function issue(error: unknown, write = false) {
	if (error instanceof RequestFailure) {
		const status = error.status;
		if (status >= 500) return "serviceUnavailable";
		if (status === 429) return "rateLimited";
		if (status === 401) return "sessionExpired";
		if (status === 403) return "denied";
		if (status === 404) return "notFound";
		if (status === 409) return "recordChanged";
		if (status === 422 || status === 400) return "invalid";
		if (status === 413) return "tooLarge";
	}
	if (error instanceof Error && error.name === "TimeoutError")
		return write ? "saveUnknown" : "readTimeout";
	if (!navigator.onLine || error instanceof TypeError)
		return write ? "connectionWrite" : "connectionRead";
	return write ? "saveUnknown" : "readFailed";
}
export type Issue = ReturnType<typeof issue>;
