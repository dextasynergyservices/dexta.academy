import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type assessments from "./features/assessments/locales/en.json";
import type cohorts from "./features/cohorts/locales/en.json";
import type community from "./features/community/locales/en.json";
import type content from "./features/content/locales/en.json";
import type decisions from "./features/decisions/locales/en.json";
import type discussions from "./features/discussions/locales/en.json";
import type home from "./features/home/locales/en.json";
import type identity from "./features/identity/locales/en.json";
import type learning from "./features/learning/locales/en.json";
import type notifications from "./features/notifications/locales/en.json";
import type programs from "./features/programs/locales/en.json";
import type shell from "./features/shell/locales/en.json";
import type teams from "./features/teams/locales/en.json";

declare module "i18next" {
	interface CustomTypeOptions {
		defaultNS: "shell";
		resources: {
			shell: typeof shell;
			home: typeof home;
			identity: typeof identity;
			programs: typeof programs;
			cohorts: typeof cohorts;
			content: typeof content;
			learning: typeof learning;
			teams: typeof teams;
			community: typeof community;
			discussions: typeof discussions;
			notifications: typeof notifications;
			assessments: typeof assessments;
			decisions: typeof decisions;
		};
	}
}
const bundles = import.meta.glob<{ default: Record<string, string> }>(
	"./features/*/locales/*.json",
);
export const languages = import.meta.env.DEV ? ["en", "fr"] : ["en"];
export function resolveLocale(
	choice: string | null,
	profile?: string,
	browser = navigator.language,
) {
	return (
		[choice, profile, browser, "en"]
			.map((l) => l?.split("-")[0])
			.find((l) => l && languages.includes(l)) || "en"
	);
}
export function preference(key: string) {
	try {
		return localStorage.getItem(`academy.${key}`);
	} catch {
		return null;
	}
}
export function persist(key: string, value: string) {
	localStorage.setItem(`academy.${key}`, value);
}
function applyLanguage(language: string) {
	document.documentElement.lang = language;
	document.documentElement.dir = i18n.dir(language);
}
i18n.on("languageChanged", applyLanguage);
i18n.use(initReactI18next).use({
	type: "backend",
	read(
		lang: string,
		ns: string,
		callback: (
			error: Error | null,
			data: Record<string, string> | false,
		) => void,
	) {
		const load = bundles[`./features/${ns}/locales/${lang}.json`];
		if (!load) return callback(new Error("Unknown namespace"), false);
		load().then(
			(m) => callback(null, m.default),
			(err) => callback(err, false),
		);
	},
});
export const initialized = i18n.init({
	lng: resolveLocale(preference("locale")),
	fallbackLng: "en",
	supportedLngs: languages,
	ns: ["shell"],
	defaultNS: "shell",
	interpolation: { escapeValue: false },
	saveMissing: import.meta.env.DEV,
	missingKeyHandler: (_l, ns, key) =>
		console.warn("Missing translation", ns, key),
});
export default i18n;
