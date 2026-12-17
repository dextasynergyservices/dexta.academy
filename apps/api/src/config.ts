import { z } from "zod";

const origin = z
	.string()
	.url()
	.refine((value) => {
		const url = new URL(value);
		return url.origin === value && ["http:", "https:"].includes(url.protocol);
	});
const schema = z.object({
	NODE_ENV: z
		.enum(["development", "test", "production"])
		.default("development"),
	PORT: z.coerce.number().int().min(1).max(65535).default(3000),
	WEB_ORIGIN: origin,
	LOG_LEVEL: z
		.enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"])
		.default("info"),
	TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
	SENTRY_DSN: z.union([z.string().url(), z.literal("")]).optional(),
	SENTRY_RELEASE: z.string().optional(),
	SENTRY_ENVIRONMENT: z.string().optional(),
});
export function config(env: NodeJS.ProcessEnv) {
	const result = schema.safeParse({
		...env,
		WEB_ORIGIN:
			env.WEB_ORIGIN ||
			(env.NODE_ENV === "production" ? undefined : "http://localhost:5173"),
	});
	if (!result.success)
		throw new Error(
			"Invalid environment keys: " +
				result.error.issues.map((i) => i.path.join(".")).join(", "),
		);
	return result.data;
}
