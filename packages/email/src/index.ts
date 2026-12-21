import english from "./locales/en.json" with { type: "json" };
import french from "./locales/fr.json" with { type: "json" };
export { renderMail, type MailKind } from "./message.js";

export function emailDictionary(
	locale: string,
	preview = false,
): Readonly<typeof english> {
	return preview && locale.split("-")[0] === "fr" ? french : english;
}
