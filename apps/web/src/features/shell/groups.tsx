import { Link, useLocation } from "@tanstack/react-router";
import { Bell, ChevronDown, ChevronRight } from "lucide-react";
import {
	createContext,
	useContext,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { address, icons, navKey, type Page, type Role } from "./navigation";
import "./navigation.css";

const groups = [
	["workspace", ["overview", "home"]],
	[
		"academyGroup",
		[
			"programs",
			"content",
			"cohorts",
			"learners",
			"calendar",
			"workshops",
			"learn",
			"projects",
		],
	],
	[
		"academicGroup",
		["reviews", "competencies", "teams", "community", "defence", "graduation"],
	],
	["candidateGroup", ["candidates", "evidence"]],
	["insightGroup", ["reports"]],
	["adminGroup", ["policies", "access", "audit", "settings", "profile"]],
] as const satisfies readonly (readonly [string, readonly Page[]])[];
export const WorkCount = createContext<(count: number | undefined) => void>(
	() => {},
);
export function useWorkCount(count: number | undefined) {
	const publish = useContext(WorkCount);
	useEffect(() => {
		publish(count);
		return () => publish(undefined);
	}, [count, publish]);
}

type Options = {
	role: Role;
	page: Page;
	items: Page[];
	compact?: boolean;
	mobile?: boolean;
	account?: string;
	reset: () => void;
	pending?: number;
	badges?: import("@dexta/pkg-contracts").InboxPage["badges"];
	unread?: number;
	notifications?: () => void;
};
export function Groups({
	role,
	page,
	items,
	compact,
	mobile,
	account,
	reset,
	pending,
	badges,
	unread,
	notifications,
}: Options) {
	const { t } = useTranslation("shell");
	const prefix = useId();
	const root = useRef<HTMLDivElement>(null);
	const [opened, setOpened] = useState<string | undefined>(() =>
		items.includes(page)
			? groups.find(([, entries]) => entries.some((item) => item === page))?.[0]
			: undefined,
	);
	useEffect(() => {
		const link = root.current?.querySelector('[aria-current="page"]');
		if (link && !mobile) link.scrollIntoView({ block: "nearest" });
	}, [mobile]);
	return (
		<div className="nav-sections" ref={root}>
			{groups.map(([name, entries]) => {
				const list = entries.filter((item) => items.includes(item));
				if (!list.length) return null;
				const selected = list.some((i) => i === page);
				const expanded = !!compact || opened === name;
				const group =
					name === "adminGroup" && role !== "admin"
						? "accountTitle"
						: name === "academicGroup" && role === "learner"
							? "collaborateGroup"
							: name;
				return (
					<section key={name} className="nav-section">
						{!compact && (
							<button
								type="button"
								className="nav-heading"
								data-selected={selected && !expanded}
								onClick={() => setOpened(expanded ? undefined : name)}
								aria-controls={prefix + name}
								aria-expanded={expanded}
							>
								{t(group)}
								<ChevronDown size={14} aria-hidden />
							</button>
						)}
						<div id={prefix + name} hidden={!expanded}>
							{list.map((item) => {
								const Icon = icons[item],
									title = t(account ? navKey(role, item) : item);
								const badge = badges?.find(
									(b) => b.role === role && b.page === item,
								)?.count;
								const count =
									item === "reviews" || item === "candidates" ? pending : badge;
								const description = count
									? t(badge ? "unreadNav" : "pendingNav", { count })
									: "";
								const link = (
									<Link
										key={item}
										to={address(role, item)}
										aria-current={item === page ? "page" : undefined}
										onClick={reset}
									>
										<Icon size={19} aria-hidden />
										<span className={compact ? "sr-only" : ""}>{title}</span>
										{!!count && (
											<span
												className="nav-count"
												role="img"
												aria-label={description}
												title={description}
											>
												{count > 99 ? "99+" : count}
											</span>
										)}
									</Link>
								);
								return compact ? (
									<Tooltip key={item}>
										<TooltipTrigger render={link} />
										<TooltipContent side="right" role="tooltip">
											{title}
											{description && ` · ${description}`}
										</TooltipContent>
									</Tooltip>
								) : (
									link
								);
							})}
							{name === "workspace" && notifications && (
								<button
									className="nav-alert"
									type="button"
									title={t("notifications")}
									onClick={notifications}
								>
									<Bell aria-hidden size={18} />
									<span className={compact ? "sr-only" : ""}>
										{t("notifications")}
									</span>
									{!!unread && (
										<span className="nav-count">
											{unread > 99 ? "99+" : unread}
										</span>
									)}
								</button>
							)}
						</div>
					</section>
				);
			})}
		</div>
	);
}

export function Breadcrumb({
	role,
	page,
	mobile = false,
}: {
	role: Role;
	page: Page;
	mobile?: boolean;
}) {
	const { t } = useTranslation("shell");
	const hash = useLocation({ select: (l) => l.hash });
	const params = new URLSearchParams(hash);
	const start = role === "learner" ? "home" : "overview";
	const detail =
		page === "learners" && params.has("learner")
			? params.get("view") === "progress"
				? "progressNav"
				: "profile"
			: page === "cohorts" && params.has("cohort")
				? params.get("cohort") === "new"
					? "addCohort"
					: "cohortNav"
				: page === "teams" && params.has("team")
					? "teamNav"
					: page === "learn" && hash
						? params.has("course")
							? "courseNav"
							: "lessonNav"
						: page === "projects" && params.has("project")
							? "projectNav"
							: page === "content" && params.has("lesson")
								? "lessonNav"
								: page === "content" && params.has("course")
									? "courseNav"
									: page === "content" && hash
										? params.has("briefs")
											? "projects"
											: "content"
										: page === "reviews" && params.has("attempt")
											? "evidenceTab"
											: undefined;
	const title = t(navKey(role, page));
	if (mobile && !detail) return null;
	return (
		<nav
			className={mobile ? "nested-crumb" : "desk-crumb"}
			aria-label={t("breadcrumb")}
		>
			{!mobile && page !== start && (
				<>
					<Link to={address(role, start)}>{t("workspace")}</Link>
					<ChevronRight size={14} aria-hidden />
				</>
			)}
			{detail && (
				<>
					<Link to={address(role, page)} hash="">
						{title}
					</Link>
					<ChevronRight size={14} aria-hidden />
				</>
			)}
			<strong aria-current="page">{detail ? t(detail) : title}</strong>
		</nav>
	);
}
