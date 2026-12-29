import { type MailKind, renderMail } from "@dexta/pkg-email";
import { expect, it } from "vitest";

const routes = {
	invite: "/invite#token=synthetic-invite",
	verify: "/login#verify=synthetic-verification",
	reset: "/reset#token=synthetic-reset",
	deadline: "/app/learn",
	feedback: "/app/home#notifications",
	critical: "/app/home#notifications",
	digest: "/app/home#notifications",
} satisfies Record<MailKind, string>;

it.each(Object.keys(routes) as MailKind[])(
	"renders %s in English and French preview with the original destination",
	async (kind) => {
		const link = new URL(routes[kind], "https://academy.example.invalid").href;
		const en = await renderMail(kind, "en", link, false, 7);
		const fr = await renderMail(kind, "fr", link, true, 7);
		expect(fr.subject).not.toBe(en.subject);
		for (const [lang, message] of [
			["en", en],
			["fr", fr],
		] as const) {
			expect(message.html).toContain(`lang="${lang}"`);
			expect(message.html).toContain(`href="${link}"`);
			expect(message.text.split("\n").at(-1)).toBe(link);
			expect(message.text.startsWith(message.subject)).toBe(true);
			expect(message.subject).not.toMatch(/synthetic-|https?:/);
			expect(message.text.includes("· 7")).toBe(kind === "digest");
		}
		const fallback = await renderMail(kind, "fr", link, false, 7);
		expect(fallback.text).toBe(en.text);
	},
);
