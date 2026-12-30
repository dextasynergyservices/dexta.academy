import "../workspace-details.css";
import { ListMemory, ListOwner } from "../list-tools";
import "./desk.css";
import { useTabScroll } from "@/lib/mobile";
import "./mobile.css";
import { Breadcrumb, Groups, WorkCount } from "./groups";
import { Palette } from "./palette";
import "./reviewed.css";
import "./staff.css";
import "./delivery.css";
import "./workspace-lists.css";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeftRight,
	ChevronLeft,
	Ellipsis,
	Search,
	SlidersHorizontal,
	Wifi,
	WifiOff,
	X,
} from "lucide-react";
import { lazy, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTitle,
} from "@/components/ui/dialog";
import { persist, preference } from "@/i18n";
import { type Issue, issue, RequestFailure } from "@/lib/feedback";
import { type Member, me, previewMode } from "../identity/client";
import { defaults, WorkspaceFeatures } from "../identity/features";
import { SignOut } from "../identity/sign-out";
import { NotificationBell } from "../notifications/inbox";
import { Brand } from "./brand";
import {
	address,
	icons,
	isRole,
	navKey,
	type Page,
	pages,
	type Role,
	roles,
	tracks,
} from "./navigation";
import { Preferences, ThemeSwitch } from "./preferences";
import { Feedback, Loading, Problem } from "./states";

const Policies = lazy(() => import("../identity/policies"));
const Dashboard = lazy(() => import("../identity/dashboard"));
const Community = lazy(() => import("../community/community"));
const Programs = lazy(() => import("../programs/catalogue"));
const Cohorts = lazy(() => import("../cohorts/cohorts"));
const Roster = lazy(() => import("../cohorts/roster"));
const Library = lazy(() => import("../content/library"));
const Calendar = lazy(() => import("../learning/calendar"));
const Reports = lazy(() => import("../assessments/ranking"));
const Matrix = lazy(() => import("../assessments/profiles"));
const Reviews = lazy(() => import("../assessments/reviews"));
const Builder = lazy(() => import("../assessments/builder"));
const Learning = lazy(() => import("../learning/pathway"));
const Preview =
	import.meta.env.DEV && previewMode
		? lazy(() => import("../home/preview"))
		: null;
const Catalog =
	import.meta.env.DEV && previewMode ? lazy(() => import("./catalog")) : null;
const states = [
	"normal",
	"loading",
	"empty",
	"error",
	"offline",
	"restricted",
	"closed",
] as const;
export function Workspace({
	workspace: role,
	page,
}: {
	workspace: string;
	page: string;
}) {
	if (Catalog && role === "learner" && page === "catalog") return <Catalog />;
	if (!isRole(role)) return <Problem state="restricted" />;
	const current = pages(role).find((key) => key === page);
	return current ? (
		Preview ? (
			<Shell key={role} role={role} page={current} />
		) : (
			<Guard role={role} page={current} key={role + page} />
		)
	) : (
		<Problem state="restricted" />
	);
}
function Guard({ role, page }: { role: Role; page: Page }) {
	const { t } = useTranslation();
	const [failure, fail] = useState<Issue>();
	const [attempt, retry] = useState(0);
	const [expired, expire] = useState(false);
	const [member, set] = useState<Member | null>();
	useEffect(() => {
		let active = true;
		let sequence = attempt;
		async function refresh(event?: Event) {
			if (event?.type === "academy-unauthorized") set(undefined);
			if (event?.type === "focus" && !navigator.onLine) return;
			const current = ++sequence;
			try {
				const next = await me();
				if (active && current === sequence) {
					fail(undefined);
					expire(false);
					set(next);
				}
			} catch (error) {
				if (active && current === sequence) {
					if (error instanceof Error && error.message === "SESSION_ENDED") {
						expire(true);
						set(null);
						fail(undefined);
					} else if (
						error instanceof RequestFailure &&
						[403, 404].includes(error.status)
					) {
						set(null);
						fail(undefined);
					} else fail(issue(error));
				}
			}
		}
		void refresh();
		window.addEventListener("focus", refresh);
		window.addEventListener("online", refresh);
		window.addEventListener("academy-session", refresh);
		window.addEventListener("academy-unauthorized", refresh);
		window.addEventListener("pageshow", refresh);
		return () => {
			active = false;
			window.removeEventListener("focus", refresh);
			window.removeEventListener("online", refresh);
			window.removeEventListener("academy-session", refresh);
			window.removeEventListener("academy-unauthorized", refresh);
			window.removeEventListener("pageshow", refresh);
		};
	}, [attempt]);
	if (expired)
		return (
			<section className="panel center">
				<h2>{t("sessionExpired")}</h2>
				<a className="action" href="/login">
					{t("login")}
				</a>
			</section>
		);
	const notice = failure && (
		<Feedback
			error={failure}
			retry={() => {
				fail(undefined);
				retry((x) => x + 1);
			}}
		/>
	);
	if (!member && notice) return notice;
	if (member === undefined)
		return (
			<Loading
				layout={
					[
						"learners",
						"reviews",
						"access",
						"audit",
						"reports",
						"candidates",
					].includes(page)
						? "table"
						: page === "profile"
							? "profile"
							: page === "learn"
								? "lesson"
								: page === "policies"
									? "form"
									: page === "community"
										? "rows"
										: "dashboard"
				}
			/>
		);
	if (!member?.grants.some((g) => g.role === role))
		return <Problem state="restricted" />;
	return (
		<>
			{notice}
			<Shell
				key={member.id + JSON.stringify(member.grants)}
				role={role}
				page={page}
				member={member}
			/>
		</>
	);
}
function Shell({
	role,
	page,
	member,
}: {
	role: Role;
	page: Page;
	member?: Member;
}) {
	const { t, i18n } = useTranslation();
	const navigate = useNavigate();
	const [open, setOpen] = useState(false);
	const [dialog, selectDialog] = useState<
		"switchWorkspace" | "search" | "preferences" | "more" | "preview" | null
	>(null);
	const [pending, setPending] = useState<number>();
	const [inbox, showInbox] = useState(false);
	const [alerts, setUnread] = useState<
		Pick<import("@dexta/pkg-contracts").InboxPage, "unread" | "badges">
	>({ unread: 0 });
	const { unread, badges } = alerts;
	const [listMemory] = useState(
		() => new Map<string, { search: string; history: string[]; top: number }>(),
	);
	const railKey = `collapsed.${member?.id ?? "preview"}.${role}`;
	const [track, selectTrack] = useState<(typeof tracks)[number]>("engineering");
	const [state, selectState] = useState<(typeof states)[number]>("normal");
	const [collapsed, collapse] = useState(
		() => (preference(railKey) ?? preference("collapsed")) === "yes",
	);
	const [online, setOnline] = useState(navigator.onLine);
	const visit = useTabScroll(railKey, page);
	const [reconnected, announce] = useState(false);
	const main = useRef<HTMLElement>(null);
	function show(next: NonNullable<typeof dialog>) {
		selectDialog(next);
		setOpen(true);
	}
	const combined = member && (role === "admin" || role === "lead");
	const menu = pages(role).filter((item) => !combined || item !== "cohorts");
	const label = (item: Page) => (member ? navKey(role, item) : item);
	const learner = role === "learner";

	const availableRoles = roles.filter((r) =>
		member?.grants.some((g) => g.role === r),
	);
	const reading = member && learner && (page === "home" || page === "learn");
	useEffect(() => {
		function shortcut(e: KeyboardEvent) {
			if (
				!document.querySelector('[role="dialog"]') &&
				(e.ctrlKey || e.metaKey) &&
				e.key.toLowerCase() === "k"
			) {
				e.preventDefault();
				selectDialog("search");
				setOpen(true);
			}
		}
		let timer: number | undefined;
		function network() {
			setOnline(navigator.onLine);
			clearTimeout(timer);
			announce(navigator.onLine);
			if (navigator.onLine)
				timer = window.setTimeout(() => announce(false), 4000);
		}
		window.addEventListener("keydown", shortcut);
		window.addEventListener("online", network);
		window.addEventListener("offline", network);
		return () => {
			clearTimeout(timer);
			window.removeEventListener("keydown", shortcut);
			window.removeEventListener("online", network);
			window.removeEventListener("offline", network);
		};
	}, []);
	function close() {
		setOpen(false);
	}
	function reset() {
		close();
		selectState("normal");
		requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
	}
	const links = (items: Page[], compact = false, mobile = false) =>
		items.map((item) => {
			const Icon = icons[item];
			const incoming = badges?.find(
				(b) => b.role === role && b.page === item,
			)?.count;
			return (
				<Link
					key={item}
					to={address(role, item)}
					aria-current={item === page ? "page" : undefined}
					title={t(label(item))}
					onClick={(e) => {
						if (
							mobile &&
							!e.ctrlKey &&
							!e.metaKey &&
							!e.shiftKey &&
							!e.altKey
						) {
							if (item === page && !location.hash) e.preventDefault();
							visit(item);
						}
						reset();
					}}
				>
					<Icon size={20} strokeWidth={1.7} />
					{mobile && !!incoming && (
						<b
							className="mobile-alert-dot"
							role="img"
							aria-label={t("unreadNav", { count: incoming })}
						/>
					)}
					<span className={compact ? "sr-only" : ""}>
						{t(
							mobile && learner && item === "community"
								? "chatTab"
								: mobile && item === "competencies"
									? "skillsShort"
									: mobile && item === "defence"
										? "defenceShort"
										: mobile
											? item
											: label(item),
						)}
					</span>
				</Link>
			);
		});
	const picker = (
		<label>
			{t("track")}
			<select
				value={track}
				onChange={(e) =>
					selectTrack(tracks.find((k) => k === e.target.value) ?? "engineering")
				}
			>
				{tracks.map((k) => (
					<option key={k} value={k}>
						{t(k)}
					</option>
				))}
			</select>
		</label>
	);
	const offline = !online || state === "offline";
	return (
		<div className={collapsed ? "shell compact" : "shell"}>
			<a href="#main" className="skip">
				{t("skip")}
			</a>
			<aside>
				<Brand compact={collapsed} />

				<button
					type="button"
					className="rail"
					onClick={() => {
						collapse(!collapsed);
						try {
							persist(railKey, collapsed ? "no" : "yes");
						} catch {}
					}}
					aria-label={t("collapse")}
					title={t("collapse")}
					aria-controls="sidebar-links"
					aria-expanded={!collapsed}
				>
					<ChevronLeft size={18} aria-hidden="true" />
				</button>
				{member && !collapsed && (
					<span className="workspace-chip">
						{t(role)} {t("workspace").toLocaleLowerCase(i18n.language)}
					</span>
				)}
				<nav id="sidebar-links" aria-label={t("workspace")}>
					<Groups
						key={page}
						role={role}
						page={page}
						items={pages(role).filter((item) => !member || item !== "profile")}
						account={member?.id}
						compact={collapsed}
						badges={badges}
						unread={unread}
						notifications={
							member
								? () => void navigate({ to: ".", hash: "notification-centre" })
								: undefined
						}
						pending={pending}
						reset={reset}
					/>
				</nav>
			</aside>
			<div className="stage">
				<header className={member ? "workspace-header" : undefined}>
					{member && <Breadcrumb role={role} page={page} />}
					{page !== menu[0] && (
						<Link
							className="mobile mobile-return"
							to={address(role, menu[0])}
							aria-label={t("back")}
						>
							←
						</Link>
					)}
					<Brand mobile />
					<button
						type="button"
						className="search"
						aria-label={t("search")}
						onClick={() => show("search")}
					>
						<Search size={18} />
						<span>{t("findWorkspace")}</span>
						<kbd>{/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"} K</kbd>
					</button>
					{member ? (
						<>
							{availableRoles.length > 1 && (
								<button
									type="button"
									className="top-icon"
									aria-label={t("switchWorkspace")}
									title={t("switchWorkspace")}
									onClick={() => show("switchWorkspace")}
								>
									<ArrowLeftRight size={18} />
								</button>
							)}
							<ThemeSwitch member={member} />
							<NotificationBell
								key={member.id}
								report={setUnread}
								open={inbox}
								set={showInbox}
							/>
							<Link
								className="desk-account"
								title={member.name}
								aria-label={t(learner ? "profile" : "settings")}
								to={address(role, learner ? "profile" : "settings")}
							>
								<span className="desk-avatar">
									{member.name
										.trim()
										.split(/\s+/)
										.slice(0, 2)
										.map((n) => n.charAt(0))
										.join("")}
								</span>
								<span>
									<strong>{member.name}</strong>
									<small>{t(role)}</small>
								</span>
							</Link>
							<SignOut />
						</>
					) : (
						<>
							<button
								type="button"
								aria-label={t("preferences")}
								onClick={() => show("preferences")}
							>
								<SlidersHorizontal size={18} />
							</button>
							<button
								type="button"
								className="switcher"
								aria-label={t("role")}
								onClick={() => show("preview")}
							>
								<ArrowLeftRight size={15} />
								{t(role)}
							</button>
						</>
					)}
				</header>
				<WorkspaceFeatures.Provider value={member?.features ?? defaults}>
					<WorkCount.Provider value={setPending}>
						<ListMemory.Provider value={listMemory}>
							<ListOwner.Provider value={[member?.id, role, page].join(".")}>
								<main id="main" tabIndex={-1} ref={main}>
									{member && <Breadcrumb role={role} page={page} mobile />}
									{!member && (
										<div className="between meta">
											<button type="button" onClick={() => show("preview")}>
												{t("previewHint")}
											</button>
											<span className="track-label">
												{t(learner ? track : role)}
											</span>
										</div>
									)}
									{(!online || reconnected) && (
										<div role="status" className="network-note">
											{online ? (
												<Wifi size={17} aria-hidden />
											) : (
												<WifiOff size={17} aria-hidden />
											)}
											{t(online ? "connectedAgain" : "offlineNotice")}
										</div>
									)}
									{state === "loading" ? (
										<Loading />
									) : state !== "normal" ? (
										<Problem state={state} retry={reset} />
									) : null}
									<div
										hidden={state !== "normal"}
										className="page-surface"
										key={page}
									>
										{member && role === "admin" && page === "policies" ? (
											<Policies />
										) : member && page === "community" ? (
											<Community
												role={role}
												account={member.id}
												key={member.id + role + JSON.stringify(member.grants)}
											/>
										) : member && reading ? (
											<Learning
												name={member.name}
												account={member.id}
												home={page === "home"}
												key={member.id + JSON.stringify(member.grants)}
											/>
										) : member &&
											((page === "reports" &&
												(role === "lead" ||
													role === "admin" ||
													role === "mentor")) ||
												(page === "audit" && role === "admin")) ? (
											<Reports
												key={member.id + role + page}
												role={role}
												audit={page === "audit"}
											/>
										) : member && page === "calendar" ? (
											<Calendar
												admin={role === "admin"}
												key={member.id + JSON.stringify(member.grants)}
											/>
										) : member &&
											(page === "competencies" || page === "graduation") &&
											(["mentor", "lead", "evaluator"].includes(role) ||
												(role === "admin" && page === "competencies")) ? (
											<Matrix
												key={member.id + role + page}
												graduation={page === "graduation"}
											/>
										) : member &&
											page === "reviews" &&
											["mentor", "evaluator", "lead"].includes(role) ? (
											<Reviews
												key={member.id + role}
												lead={role === "lead"}
												evaluator={role === "evaluator"}
											/>
										) : member && page === "content" ? (
											<div className="flow">
												{role === "lead" ? (
													<Builder
														key={member.id + JSON.stringify(member.grants)}
													>
														<Library lead />
													</Builder>
												) : (
													<Library
														key={member.id + JSON.stringify(member.grants)}
													/>
												)}
											</div>
										) : member && page === "cohorts" ? (
											<Cohorts
												key={member.id + JSON.stringify(member.grants)}
												lead={role === "lead" ? member.id : undefined}
											/>
										) : member && page === "learners" ? (
											<Roster
												self={member.id}
												role={role}
												key={member.id + JSON.stringify(member.grants)}
												mentor={role === "mentor"}
											/>
										) : member && page === "programs" ? (
											<Programs
												role={role === "admin" ? "admin" : "lead"}
												key={member.id + JSON.stringify(member.grants)}
											/>
										) : member ? (
											<Dashboard
												key={
													member.id +
													role +
													page +
													JSON.stringify(member.grants)
												}
												member={member}
												role={role}
												page={page}
											/>
										) : page === "settings" || page === "profile" ? (
											<div className="panel flow">
												<h1>{t(page)}</h1>
												{learner && picker}
												<Preferences member={member} />
											</div>
										) : (
											Preview && (
												<Preview role={role} page={page} track={track} />
											)
										)}
									</div>
								</main>
							</ListOwner.Provider>
						</ListMemory.Provider>
					</WorkCount.Provider>
				</WorkspaceFeatures.Provider>
			</div>
			<nav className="bottom" aria-label={t("tabBar")}>
				{links(
					menu.slice(0, learner ? menu.length : Math.min(4, menu.length - 1)),
					false,
					true,
				)}
				{!learner && (
					<button
						type="button"
						aria-current={
							!menu.slice(0, Math.min(4, menu.length - 1)).includes(page)
								? "page"
								: undefined
						}
						aria-haspopup="dialog"
						aria-expanded={dialog === "more" && open}
						onClick={() => show("more")}
					>
						<Ellipsis size={20} />
						{t("more")}
					</button>
				)}
			</nav>
			<Dialog
				open={open}
				onOpenChangeComplete={(visible) => {
					if (!visible) {
						selectDialog(null);
					}
				}}
				onOpenChange={(open) => {
					if (!open) close();
				}}
			>
				<DialogContent
					showCloseButton={false}
					className={dialog === "search" ? "modal palette-modal" : "modal"}
				>
					<div className="between">
						<DialogTitle>{t(dialog ?? "workspace")}</DialogTitle>
						<DialogClose aria-label={t("close")}>
							<X size={18} />
						</DialogClose>
					</div>
					{member && dialog === "switchWorkspace" && (
						<nav>
							{availableRoles.map((r) => (
								<Link
									key={r}
									aria-current={r === role ? "page" : undefined}
									onClick={reset}
									to={address(r, pages(r)[0])}
								>
									{t(r)}
								</Link>
							))}
						</nav>
					)}
					{dialog === "preferences" && (
						<Preferences member={member} hideHeading />
					)}
					{dialog === "search" && (
						<Palette
							role={role}
							member={member}
							offline={offline}
							reset={reset}
							unread={unread}
							notifications={() => {
								close();
								showInbox(true);
							}}
							pending={pending}
							preferences={() => show("preferences")}
							switchRole={
								availableRoles.length > 1
									? () => show("switchWorkspace")
									: undefined
							}
						/>
					)}
					{dialog === "more" && (
						<nav aria-label={t("more")}>
							<Groups
								key={page}
								mobile
								badges={badges}
								role={role}
								page={page}
								items={pages(role).filter(
									(item) =>
										!menu.slice(0, Math.min(4, menu.length - 1)).includes(item),
								)}
								account={member?.id}
								reset={reset}
								pending={pending}
							/>
						</nav>
					)}
					{!member && dialog === "preview" && (
						<>
							<label>
								{t("role")}
								<select
									value={role}
									onChange={(e) => {
										const r = e.target.value;
										if (isRole(r)) {
											reset();
											void navigate({ to: address(r, pages(r)[0]) });
										}
									}}
								>
									{roles.map((r) => (
										<option value={r} key={r}>
											{t(r)}
										</option>
									))}
								</select>
							</label>
							{learner && picker}
							<label>
								{t("state")}
								<select
									value={state}
									onChange={(e) => {
										selectState(
											states.find((s) => s === e.target.value) ?? "normal",
										);
										close();
									}}
								>
									{states.map((s) => (
										<option key={s} value={s}>
											{t(s)}
										</option>
									))}
								</select>
							</label>
						</>
					)}
				</DialogContent>
			</Dialog>
		</div>
	);
}
