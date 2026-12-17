import {
	Home,
	BookOpen,
	Layers,
	MessagesSquare,
	UserRound,
	LayoutDashboard,
	Users,
	ClipboardCheck,
	CalendarDays,
	ListChecks,
	Blocks,
	Presentation,
	Library,
	GraduationCap,
	FileText,
	ChartNoAxesCombined,
	ShieldCheck,
	Settings,
	History,
	ContactRound,
} from "lucide-react";
export const icons = {
	home: Home,
	learn: BookOpen,
	projects: Layers,
	community: MessagesSquare,
	profile: UserRound,
	overview: LayoutDashboard,
	learners: Users,
	reviews: ClipboardCheck,
	workshops: CalendarDays,
	competencies: ListChecks,
	teams: Blocks,
	defence: Presentation,
	programs: Library,
	content: FileText,
	cohorts: Users,
	calendar: CalendarDays,
	reports: ChartNoAxesCombined,
	graduation: GraduationCap,
	access: ShieldCheck,
	audit: History,
	candidates: ContactRound,
	settings: Settings,
};
export type Page = keyof typeof icons;
export const menus = {
	learner: ["home", "learn", "projects", "community", "profile"],
	mentor: [
		"overview",
		"learners",
		"reviews",
		"workshops",
		"competencies",
		"teams",
		"community",
		"settings",
	],
	evaluator: ["overview", "reviews", "competencies", "defence", "settings"],
	lead: [
		"overview",
		"programs",
		"content",
		"cohorts",
		"calendar",
		"reviews",
		"competencies",
		"teams",
		"community",
		"reports",
		"graduation",
		"settings",
	],
	admin: [
		"overview",
		"programs",
		"content",
		"cohorts",
		"calendar",
		"reviews",
		"competencies",
		"teams",
		"community",
		"reports",
		"access",
		"audit",
		"settings",
	],
	talent: ["overview", "candidates", "settings"],
} satisfies Record<string, Page[]>;
export type Role = keyof typeof menus;
export const roles = Object.keys(menus) as Role[];
export const tracks = ["engineering", "product", "graphics"] as const;
export const pages = (role: Role): Page[] => menus[role];
export function isRole(role: string): role is Role {
	return roles.some((value) => role === value);
}
export function address(role: Role, page: Page) {
	return role === "learner" ? `/app/${page}` : `/admin/${role}/${page}`;
}
