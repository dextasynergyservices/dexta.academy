import { ForbiddenException } from "@nestjs/common";
export function localOperations() {
	if (!["test", "development"].includes(process.env.NODE_ENV ?? ""))
		return false;
	try {
		const u = new URL(process.env.DATABASE_URL ?? "");
		return (
			["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) &&
			!u.search &&
			/^\/dexta(_test)?$/.test(u.pathname)
		);
	} catch {
		return false;
	}
}
export function requireLocalOperations() {
	if (!localOperations()) throw new ForbiddenException();
}
// Local report fixtures use reserved, non-deliverable domains. Keep the production export gate separate.
export const demoReportUser =
	"(u.email like '%@example.invalid' or u.email like '%@demo.example.invalid' or u.email like '%@leaderboard.example.invalid')";
export function csvField(value: string) {
	const clean = value.replace(/[\r\n\t]/g, " ");
	return (
		'"' +
		(/^[\s\u200b]*[=+@\-＝＋＠－]/u.test(clean) ? "'" : "") +
		clean.replaceAll('"', '""') +
		'"'
	);
}

export type HostedFeature =
	| "ORPHAN_CLEANUP"
	| "GRADUATION"
	| "TALENT"
	| "SUPPORT"
	| "GITHUB"
	| "JOBS"
	| "CERTIFICATES";
export function hosted(feature: HostedFeature) {
	return (
		process.env.NODE_ENV === "production" &&
		process.env[`ENABLE_${feature}`] === "true"
	);
}
export function requireFeature(feature: HostedFeature) {
	if (!hosted(feature)) requireLocalOperations();
}
export function reportUsers() {
	return localOperations() ? demoReportUser : "true";
}
