import { twoFactor } from "better-auth/plugins";
export const authOptions = {
	appName: "DEXTA Academy",
	basePath: "/api/auth",
	plugins: [twoFactor({ issuer: "DEXTA Academy" })],
	advanced: {
		database: { generateId: "uuid" as const },
		defaultCookieAttributes: { httpOnly: true, sameSite: "lax" as const },
	},
	session: {
		expiresIn: 60 * 60 * 24 * 7,
		updateAge: 60 * 60 * 24,
		cookieCache: { enabled: false },
	},
	rateLimit: { enabled: true, window: 60, max: 30 },
	telemetry: { enabled: false },
};
