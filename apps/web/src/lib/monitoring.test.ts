import { expect, it, vi } from "vitest";
import { initialize } from "./monitoring";

const init = vi.hoisted(() => vi.fn<typeof import("@sentry/react").init>());
vi.mock("@sentry/react", () => ({
	init,
	browserTracingIntegration: vi.fn(),
	captureException: vi.fn(),
}));

it("removes private paths and form data from browser telemetry", async () => {
	initialize();
	const [options] = init.mock.calls[0];
	if (!options?.beforeSend || !options.beforeSendTransaction)
		throw Error("Missing browser filters");
	const requestId = crypto.randomUUID();
	const data = {
		request: { url: "https://example.invalid/reset#private", data: "private" },
		tags: { requestId, email: "private" },
		breadcrumbs: [{ message: "private" }],
		extra: { draft: "private" },
	};
	const error = await options.beforeSend(
		{
			...data,
			type: undefined,
			exception: { values: [{ value: "private" }] },
		},
		{},
	);
	const trace = await options.beforeSendTransaction(
		{
			...data,
			type: "transaction",
			transaction: "/private",
		},
		{},
	);
	expect(error).toMatchObject({
		tags: { requestId },
		exception: { values: [{ value: "Web failure" }] },
	});
	expect(trace).toMatchObject({ transaction: "web", spans: [] });
	expect(JSON.stringify([error, trace])).not.toContain("private");
});
