import { twoFactor } from "better-auth/plugins";

export function sessionCookieAttributes(web: string, api: string) {
	// Render service hostnames are separate sites on the public suffix list.
	const renderSite = /^https:\/\/[a-z0-9-]+\.onrender\.com$/;
	if (web !== api && renderSite.test(web) && renderSite.test(api))
		return {
			httpOnly: true,
			secure: true,
			sameSite: "none" as const,
			partitioned: true,
		};
	return { httpOnly: true, sameSite: "lax" as const };
}

export const authOptions = {
	appName: "DEXTA Academy",
	basePath: "/api/auth",
	plugins: [twoFactor({ issuer: "DEXTA Academy" })],
	advanced: {
		database: { generateId: "uuid" as const },
	},
	session: {
		expiresIn: 60 * 60 * 24 * 7,
		updateAge: 60 * 60 * 24,
		cookieCache: { enabled: false },
	},
	rateLimit: { enabled: true, window: 60, max: 30 },
	telemetry: { enabled: false },
};
