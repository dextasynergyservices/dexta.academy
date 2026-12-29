import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";

const init = vi.hoisted(() => vi.fn<typeof import("@sentry/nestjs").init>());
vi.mock("@sentry/nestjs", () => ({ init }));

it("retains the release and request ID while stripping private telemetry", async () => {
	vi.stubEnv("NODE_ENV", "development");
	vi.stubEnv("SENTRY_DSN", "https://example@monitor.example.invalid/1");
	try {
		await import("./instrument.js");
		const [options] = init.mock.calls[0];
		if (!options?.beforeSend || !options.beforeSendTransaction)
			throw Error("Missing telemetry filters");
		const requestId = randomUUID();
		const data = {
			release: "local-release",
			request: { url: "https://example.invalid/?private", data: "private" },
			user: { email: "private@example.invalid" },
			tags: { requestId, learner: "private" },
			extra: { answers: "private", rationale: "private" },
			breadcrumbs: [{ message: "private" }],
		};
		const event = await options.beforeSend(
			{
				...data,
				type: undefined,
				exception: {
					values: [
						{
							value: "private",
							stacktrace: {
								frames: [{ filename: "server.js?private", lineno: 3 }],
							},
						},
					],
				},
			},
			{},
		);
		expect(event).toMatchObject({
			release: data.release,
			tags: { requestId },
			exception: {
				values: [
					{
						value: "API failure",
						stacktrace: { frames: [{ filename: "server.js", lineno: 3 }] },
					},
				],
			},
		});
		const trace = await options.beforeSendTransaction(
			{
				...data,
				type: "transaction",
				transaction: "/private",
			},
			{},
		);
		expect(trace).toMatchObject({
			release: data.release,
			transaction: "api",
			spans: [],
		});
		expect(JSON.stringify([event, trace])).not.toContain("private");
	} finally {
		vi.unstubAllEnvs();
	}
});
