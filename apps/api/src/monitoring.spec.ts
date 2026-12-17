import { expect, it, vi } from "vitest";
const init = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nestjs", () => ({
	init,
	captureException: vi.fn(),
	browserTracingIntegration: vi.fn(),
}));
it("strips sensitive exception and trace data before transport", async () => {
	try {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("SENTRY_DSN", "https://public@example.invalid/1");
		await import("./instrument.js");
		expect(init).toHaveBeenCalledTimes(1);
		const [options] = init.mock.calls[0];
		const marker = "private-synthetic";
		const event = {
			release: "release-id",
			request: { url: marker },
			user: { email: marker },
			extra: { answer: marker },
			transaction: marker,
			contexts: { trace: { data: { grade: marker } } },
			spans: [{ description: marker }],
			exception: {
				values: [
					{
						value: marker,
						stacktrace: {
							frames: [{ filename: `app.js?token=${marker}`, lineno: 23 }],
						},
					},
				],
			},
		};
		const error = options.beforeSend(event);
		expect(JSON.stringify(error)).not.toContain(marker);
		expect(error.exception.values[0].stacktrace.frames[0]).toMatchObject({
			filename: "app.js",
			lineno: 23,
		});
		const trace = options.beforeSendTransaction({
			...event,
			type: "transaction",
		});
		expect(trace.release).toBe("release-id");
		expect(JSON.stringify(trace)).not.toContain(marker);
		expect(options.beforeBreadcrumb({ message: marker })).toBeNull();
	} finally {
		vi.unstubAllEnvs();
	}
});
