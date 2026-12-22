import type { Member } from "../identity/client";
import { api } from "@/lib/api";
import { theme as schema } from "@dexta/pkg-contracts";
import { useState, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/lib/appearance";
import { useTranslation } from "react-i18next";
import { languages, persist } from "@/i18n";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
	DialogClose,
	DialogDescription,
} from "@/components/ui/dialog";
function usePreferences(member?: Member) {
	const { theme, setTheme } = useTheme();
	const { i18n } = useTranslation();
	const [result, setResult] = useState<"failed" | "saved">();
	const [busy, wait] = useState(false);
	async function apply(nextTheme: string, language: string) {
		wait(true);
		try {
			if (member) {
				const { data } = await api.PATCH("/api/v1/me", {
					body: {
						locale: "en",
						theme: schema.parse(nextTheme),
						timezone: member.timezone,
					},
				});
				if (!data?.ok) throw Error();
			}
			persist("theme", nextTheme);
			persist("locale", language);
			setTheme(nextTheme);
			await i18n.changeLanguage(language);
			setResult("saved");
		} catch {
			setResult("failed");
		} finally {
			wait(false);
		}
	}
	return { theme, apply, busy, result };
}
function subscribeAppearance(change: () => void) {
	const media = matchMedia("(prefers-color-scheme: dark)");
	media.addEventListener("change", change);
	return () => media.removeEventListener("change", change);
}
export function ThemeSwitch({ member }: { member: Member }) {
	const { theme, apply, busy, result } = usePreferences(member);
	const { t, i18n } = useTranslation();
	const systemDark = useSyncExternalStore(
		subscribeAppearance,
		() => matchMedia("(prefers-color-scheme: dark)").matches,
	);
	const dark = theme === "dark" || (theme === "system" && systemDark);
	const label = t(dark ? "enableLight" : "enableDark");
	return (
		<>
			<button
				type="button"
				className="top-icon"
				title={label}
				aria-label={label}
				disabled={busy}
				onClick={() => void apply(dark ? "light" : "dark", i18n.language)}
			>
				{dark ? <Sun size={19} /> : <Moon size={19} />}
			</button>
			{result === "failed" && (
				<span className="theme-error" role="alert">
					{t("failed")}
				</span>
			)}
		</>
	);
}
export function Preferences({
	member,
	hideHeading,
}: {
	member?: Member;
	hideHeading?: boolean;
}) {
	const { theme, apply, busy, result } = usePreferences(member);
	const { t, i18n } = useTranslation();
	return (
		<section className="flow">
			{!hideHeading && <h2>{t("preferences")}</h2>}
			<label>
				{t("appearance")}
				<select
					disabled={busy}
					value={theme}
					onChange={(e) => apply(e.target.value, i18n.language)}
				>
					{(["system", "light", "dark"] as const).map((k) => (
						<option key={k} value={k}>
							{t(k)}
						</option>
					))}
				</select>
			</label>
			<label>
				{t("language")}
				<select
					disabled={busy}
					value={i18n.language}
					onChange={(e) => apply(theme || "system", e.target.value)}
				>
					{languages.map((l) => (
						<option key={l} value={l}>
							{t(l === "en" ? "english" : "french")}
						</option>
					))}
				</select>
			</label>
			<Dialog>
				<DialogTrigger disabled={busy} className="under">
					{t("restore")}
				</DialogTrigger>
				<DialogContent showCloseButton={false}>
					<DialogTitle>{t("confirm")}</DialogTitle>
					<DialogDescription>{t("confirmHint")}</DialogDescription>
					<div className="between">
						<DialogClose>{t("cancel")}</DialogClose>
						<DialogClose
							render={<Button />}
							onClick={() => apply("system", "en")}
						>
							{t("restore")}
						</DialogClose>
					</div>
				</DialogContent>
			</Dialog>
			<details>
				<summary>{t("install")}</summary>
				<p>{t("installHint")}</p>
			</details>
			<output>{result && t(result)}</output>
		</section>
	);
}
