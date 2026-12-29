import { z } from "zod";

const origin = z
	.string()
	.url()
	.refine((value) => {
		if (!URL.canParse(value)) return false;
		const url = new URL(value);
		return url.origin === value && ["http:", "https:"].includes(url.protocol);
	});
const schema = z.object({
	NODE_ENV: z
		.enum(["development", "test", "production"])
		.default("development"),
	PORT: z.coerce.number().int().min(1).max(65535).default(3000),
	WEB_ORIGIN: origin,
	FILE_MAX_BYTES: z.coerce.number().int().positive().max(25000000).optional(),
	FILE_USER_BYTES: z.coerce
		.number()
		.int()
		.positive()
		.max(2000000000)
		.optional(),
	LOG_LEVEL: z
		.enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"])
		.default("info"),
	TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
	SENTRY_DSN: z.union([z.string().url(), z.literal("")]).optional(),
	SENTRY_RELEASE: z.string().optional(),
	SENTRY_ENVIRONMENT: z.string().optional(),
});
export function config(env: NodeJS.ProcessEnv) {
	if (env.RENDER === "true" && env.NODE_ENV !== "production")
		throw Error("Set NODE_ENV=production on the Render API service");
	if (env.NODE_ENV === "production" && env.WEB_ORIGIN && !env.DATABASE_URL)
		throw Error("DATABASE_URL required");
	if (
		env.NODE_ENV === "production" &&
		env.DATABASE_URL &&
		(!origin.safeParse(env.BETTER_AUTH_URL).success ||
			!env.BETTER_AUTH_URL?.startsWith("https://") ||
			!env.WEB_ORIGIN?.startsWith("https://") ||
			!env.BETTER_AUTH_SECRET ||
			env.BETTER_AUTH_SECRET.trim().length < 32 ||
			!env.TURNSTILE_SECRET_KEY?.trim())
	)
		throw Error(
			"HTTPS origins, Better Auth secret and Turnstile configuration required",
		);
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
	return {
		...result.data,
		prettyLogs: env.NODE_ENV === "development" && env.LOG_JSON !== "true",
	};
}
