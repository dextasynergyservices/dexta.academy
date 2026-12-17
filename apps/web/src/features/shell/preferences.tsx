import { useState } from "react";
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
export function Preferences() {
	const { theme, setTheme } = useTheme();
	const { i18n, t } = useTranslation();
	const [result, setResult] = useState<"failed" | "saved">();
	async function apply(nextTheme: string, language: string) {
		try {
			persist("theme", nextTheme);
			persist("locale", language);
			setTheme(nextTheme);
			await i18n.changeLanguage(language);
			setResult("saved");
		} catch {
			setResult("failed");
		}
	}
	return (
		<section className="flow">
			<h2>{t("preferences")}</h2>
			<label>
				{t("appearance")}
				<select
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
				<DialogTrigger className="under">{t("restore")}</DialogTrigger>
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
			<output>{result && t(result)}</output>
		</section>
	);
}
