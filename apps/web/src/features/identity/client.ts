import { accountView } from "@dexta/pkg-contracts";
import type { z } from "zod";
import i18n, { preference, resolveLocale } from "@/i18n";
import { api, apiOrigin } from "@/lib/api";
import { useTheme } from "@/lib/appearance";
import { purgeDrafts } from "@/lib/drafts";
import { ensureOk, RequestFailure } from "@/lib/feedback";
import { address, pages } from "../shell/navigation";
export type Member = z.infer<typeof accountView>;
export async function me() {
	const { data, response } = await api.GET("/api/v1/me", {
		headers: { Accept: "application/json; features=1" },
		signal: AbortSignal.timeout(9000),
	});
	if (response.status === 401) {
		await purgeDrafts().catch(() => {});
		throw Error("SESSION_ENDED");
	}
	ensureOk(response);
	const member = accountView.parse(data);
	if (member.theme) useTheme.getState().setTheme(member.theme);
	const language = resolveLocale(preference("locale"), member.locale);
	if (language !== i18n.language) await i18n.changeLanguage(language);
	return member;
}
export async function auth(path: string, body: object = {}) {
	const response = await fetch(`${apiOrigin}/api/auth/${path}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		credentials: "include",
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(15000),
	});
	ensureOk(response);
	return (await response.json()) as {
		mfa: boolean;
		totpURI?: string;
		backupCodes?: string[];
	};
}
export async function logout() {
	try {
		await auth("sign-out");
	} catch {
		await purgeDrafts().catch(() => {});
		throw Error("Sign-out failed");
	}
	await purgeDrafts().catch(() => {});
	location.replace("/login");
}
export function landing(member: Member) {
	const role = member.grants[0]?.role;
	if (role) location.replace(address(role, pages(role)[0]));
}
export function checked<T>(result: {
	data?: T;
	error?: unknown;
	response?: Response;
}): T {
	if (!result.data || result.error)
		throw new RequestFailure(result.response?.status ?? 0);
	return result.data;
}
export const previewMode =
	import.meta.env.DEV && import.meta.env.VITE_WORKSPACE_PREVIEW === "true";
