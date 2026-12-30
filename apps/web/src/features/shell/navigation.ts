import {
	Blocks,
	BookOpen,
	CalendarDays,
	ChartNoAxesCombined,
	ClipboardCheck,
	ContactRound,
	FileText,
	GraduationCap,
	Group,
	History,
	Home,
	Layers,
	LayoutDashboard,
	Library,
	ListChecks,
	MessagesSquare,
	Presentation,
	Settings,
	ShieldCheck,
	UserRound,
	Users,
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
	cohorts: Group,
	calendar: CalendarDays,
	reports: ChartNoAxesCombined,
	graduation: GraduationCap,
	access: ShieldCheck,
	audit: History,
	candidates: ContactRound,
	evidence: ClipboardCheck,
	policies: ListChecks,
	settings: Settings,
};
export type Page = keyof typeof icons;
export const menus = {
	learner: ["home", "learn", "projects", "teams", "community", "profile"],
	mentor: [
		"overview",
		"learners",
		"reviews",
		"competencies",
		"teams",
		"community",
		"workshops",
		"reports",
		"settings",
	],
	evaluator: ["overview", "reviews", "competencies", "defence", "settings"],
	lead: [
		"overview",
		"programs",
		"content",
		"cohorts",
		"learners",
		"calendar",
		"reviews",
		"competencies",
		"teams",
		"community",
		"reports",
		"settings",
		"graduation",
	],
	admin: [
		"overview",
		"programs",
		"content",
		"cohorts",
		"learners",
		"calendar",
		"reviews",
		"competencies",
		"teams",
		"community",
		"reports",
		"settings",
		"policies",
		"access",
		"audit",
	],
	talent: ["overview", "candidates", "evidence", "settings"],
} satisfies Record<string, Page[]>;
export type Role = keyof typeof menus;
export function navKey(role: Role, page: Page) {
	if (page === "settings")
		return role === "lead" || role === "admin"
			? "settingsAudit"
			: "preferences";
	if (page === "reviews")
		return role === "mentor" ? "assignedWork" : "reviewList";
	if (page === "competencies" && role === "evaluator") return "skills";
	if (page === "learners" && role === "mentor") return "myLearners";
	if (page === "community" && role === "mentor") return "talk";
	if (page === "teams" && role === "mentor") return "myTeams";
	if (page === "candidates") return "pool";
	if (page === "programs") return "programTracks";
	if (page === "content") return "curriculumNav";
	if (page === "calendar") return "releaseNav";
	if (page === "access") return "adminAccess";
	if (page === "audit") return "adminLog";
	return page;
}
export const roles = Object.keys(menus) as Role[];
export const tracks = ["engineering", "product", "graphics"] as const;
export const pages = (role: Role): Page[] => menus[role];
export function isRole(role: string): role is Role {
	return roles.some((value) => role === value);
}
export function address(role: Role, page: Page) {
	return role === "learner" ? `/app/${page}` : `/admin/${role}/${page}`;
}
