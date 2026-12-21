import { SignOut } from "../identity/sign-out";
import { Brand } from "./brand";
import { lazy, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
	Search,
	Ellipsis,
	ChevronLeft,
	SlidersHorizontal,
	X,
	ArrowLeftRight,
} from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogClose,
} from "@/components/ui/dialog";
import { Loading, Problem } from "./states";
import {
	address,
	icons,
	isRole,
	pages,
	roles,
	tracks,
	type Page,
	type Role,
} from "./navigation";
import { preference, persist } from "@/i18n";
import { Preferences } from "./preferences";
import { previewMode, me, type Member } from "../identity/client";
const Dashboard = lazy(() => import("../identity/dashboard"));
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
			<Shell role={role} page={current} />
		) : (
			<Guard role={role} page={current} key={role + page} />
		)
	) : (
		<Problem state="restricted" />
	);
}
function Guard({ role, page }: { role: Role; page: Page }) {
	const { t } = useTranslation();
	const [expired, expire] = useState(false);
	const [member, set] = useState<Member | null>();
	useEffect(() => {
		let active = true;
		let sequence = 0;
		async function refresh() {
			const current = ++sequence;
			try {
				const next = await me();
				if (active && current === sequence) {
					expire(false);
					set(next);
				}
			} catch (error) {
				if (active && current === sequence) {
					expire(error instanceof Error && error.message === "SESSION_ENDED");
					set(null);
				}
			}
		}
		void refresh();
		window.addEventListener("focus", refresh);
		window.addEventListener("academy-session", refresh);
		window.addEventListener("pageshow", refresh);
		return () => {
			active = false;
			window.removeEventListener("focus", refresh);
			window.removeEventListener("academy-session", refresh);
			window.removeEventListener("pageshow", refresh);
		};
	}, []);
	if (expired)
		return (
			<section className="panel center">
				<h2>{t("sessionExpired")}</h2>
				<a className="action" href="/login">
					{t("login")}
				</a>
			</section>
		);
	if (member === undefined) return <Loading />;
	if (!member?.grants.some((g) => g.role === role))
		return <Problem state="restricted" />;
	return <Shell role={role} page={page} member={member} />;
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
		"search" | "preferences" | "more" | "preview" | null
	>(null);
	const [query, search] = useState("");
	const [track, selectTrack] = useState<(typeof tracks)[number]>("engineering");
	const [state, selectState] = useState<(typeof states)[number]>("normal");
	const [collapsed, collapse] = useState(
		() => preference("collapsed") === "yes",
	);
	const [online, setOnline] = useState(navigator.onLine);
	const [checked, setChecked] = useState<Date>();
	const main = useRef<HTMLElement>(null);
	function show(next: NonNullable<typeof dialog>) {
		selectDialog(next);
		setOpen(true);
	}
	const menu = pages(role);
	const learner = role === "learner";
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
		function network() {
			setOnline(navigator.onLine);
			if (navigator.onLine) setChecked(new Date());
		}
		network();
		window.addEventListener("keydown", shortcut);
		window.addEventListener("online", network);
		window.addEventListener("offline", network);
		return () => {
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
		requestAnimationFrame(() => main.current?.focus());
	}
	const links = (items: Page[], compact = false) =>
		items.map((item) => {
			const Icon = icons[item];
			return (
				<Link
					key={item}
					to={address(role, item)}
					aria-current={item === page ? "page" : undefined}
					title={t(item)}
					onClick={reset}
				>
					<Icon size={20} strokeWidth={1.7} />
					<span className={compact ? "sr-only" : ""}>{t(item)}</span>
				</Link>
			);
		});
	const matches = menu.filter((item) =>
		t(item).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
	);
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
							persist("collapsed", collapsed ? "no" : "yes");
						} catch {}
					}}
					aria-label={t("collapse")}
					title={t("collapse")}
					aria-controls="sidebar-links"
					aria-expanded={!collapsed}
				>
					<ChevronLeft size={18} aria-hidden="true" />
				</button>
				<nav id="sidebar-links">{links(menu, collapsed)}</nav>
			</aside>
			<div className="stage">
				<header>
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
						<span>{t("find")}</span>
						<kbd>⌘ K</kbd>
					</button>
					<button
						type="button"
						aria-label={t("preferences")}
						onClick={() => show("preferences")}
					>
						<SlidersHorizontal size={18} />
					</button>
					{member ? (
						<span className="switcher">{t(role)}</span>
					) : (
						<button
							type="button"
							className="switcher"
							aria-label={t("role")}
							onClick={() => show("preview")}
						>
							<ArrowLeftRight size={15} />
							{t(role)}
						</button>
					)}
					{member && <SignOut />}
				</header>
				<main id="main" tabIndex={-1} ref={main}>
					{!member && (
						<div className="between meta">
							<button type="button" onClick={() => show("preview")}>
								{t("previewHint")}
							</button>
							<span className="track-label">{t(learner ? track : role)}</span>
						</div>
					)}
					{offline ? (
						<>
							<Problem
								state="offline"
								retry={() => {
									setOnline(navigator.onLine);
									selectState("normal");
								}}
							/>
							<p>
								{checked
									? t("synced", {
											time: new Intl.DateTimeFormat(i18n.language, {
												timeStyle: "short",
												timeZone: "Africa/Lagos",
											}).format(checked),
										})
									: t("none")}
							</p>
						</>
					) : state === "loading" ? (
						<Loading />
					) : state !== "normal" ? (
						<Problem state={state} retry={reset} />
					) : null}
					<div hidden={offline || state !== "normal"}>
						{member ? (
							<Dashboard
								key={member.id}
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
							Preview && <Preview role={role} page={page} track={track} />
						)}
					</div>
				</main>
			</div>
			<nav className="bottom">
				{links(menu.slice(0, learner ? 5 : Math.min(4, menu.length - 1)))}
				{!learner && (
					<button type="button" onClick={() => show("more")}>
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
						search("");
					}
				}}
				onOpenChange={(open) => {
					if (!open) close();
				}}
			>
				<DialogContent showCloseButton={false} className="modal">
					<div className="between">
						<DialogTitle>{t(dialog ?? "workspace")}</DialogTitle>
						<DialogClose aria-label={t("close")}>
							<X size={18} />
						</DialogClose>
					</div>
					{dialog === "preferences" && (
						<Preferences member={member} hideHeading />
					)}
					{dialog === "search" && (
						<>
							<input
								type="search"
								aria-label={t("find")}
								placeholder={t("find")}
								value={query}
								onChange={(e) => search(e.target.value)}
							/>
							<nav>
								{links(matches)}
								{!matches.length && t("noResults")}
							</nav>
						</>
					)}
					{dialog === "more" && (
						<nav>{links(menu.slice(Math.min(4, menu.length - 1)))}</nav>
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
