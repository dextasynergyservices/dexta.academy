import { theme as schema } from "@dexta/pkg-contracts";
import { Moon, Sun } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { languages, persist } from "@/i18n";
import { api } from "@/lib/api";
import { useTheme } from "@/lib/appearance";
import type { Member } from "../identity/client";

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
	presentation,
}: {
	member?: Member;
	hideHeading?: boolean;
	presentation?: "personal" | "workspace" | "learner" | "advanced";
}) {
	const { theme, apply, busy, result } = usePreferences(member);
	const { t, i18n } = useTranslation();
	const { t: s } = useTranslation("shell");
	const darkSystem = useSyncExternalStore(
		subscribeAppearance,
		() => matchMedia("(prefers-color-scheme: dark)").matches,
	);
	const dark = theme === "dark" || (theme === "system" && darkSystem);
	if (presentation && presentation !== "advanced")
		return (
			<div className="pf-controls">
				{(presentation === "personal" || presentation === "workspace") && (
					<div className="pf-row">
						<span className="pf-icon">
							{dark ? <Moon size={18} /> : <Sun size={18} />}
						</span>
						<div>
							<strong>{s(dark ? "themeDark" : "themeLight")}</strong>
							<small>{s("themeHelp")}</small>
						</div>
						<button
							className="pf-switch"
							type="button"
							disabled={busy}
							onClick={() => apply(dark ? "light" : "dark", i18n.language)}
						>
							{s("switchTheme")}
						</button>
					</div>
				)}
				<label>
					{presentation === "workspace" ? s("defaultLanguage") : t("language")}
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
				{result && <output>{t(result)}</output>}
			</div>
		);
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
			{presentation !== "advanced" && (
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
			)}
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
