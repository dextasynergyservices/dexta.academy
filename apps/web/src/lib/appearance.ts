import { create } from "zustand";
import { preference } from "@/i18n";
type Theme = "system" | "light" | "dark";
function normalize(value: string | null): Theme {
	return value === "dark" || value === "light" ? value : "system";
}
export const useTheme = create<{
	theme: Theme;
	setTheme: (value: string) => void;
}>((set) => ({
	theme: normalize(preference("theme")),
	setTheme: (value) => set({ theme: normalize(value) }),
}));
export function watchAppearance() {
	const media = matchMedia("(prefers-color-scheme: dark)");
	function update() {
		const { theme } = useTheme.getState();
		const dark = theme === "dark" || (theme === "system" && media.matches);
		document.documentElement.classList.toggle("dark", dark);
		document.documentElement.style.colorScheme = dark ? "dark" : "light";
	}
	media.addEventListener("change", update);
	const unsubscribe = useTheme.subscribe(update);
	update();
	import.meta.hot?.dispose(() => {
		media.removeEventListener("change", update);
		unsubscribe();
	});
}
