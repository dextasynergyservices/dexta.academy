import { lazy, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
	Search,
	Ellipsis,
	PanelLeft,
	SlidersHorizontal,
	X,
	ChevronDown,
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
const Preview = import.meta.env.DEV
	? lazy(() => import("../home/preview"))
	: null;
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
	if (!Preview || !isRole(role)) return <Problem state="restricted" />;
	const current = pages(role).find((key) => key === page);
	return current ? (
		<Shell role={role} page={current} />
	) : (
		<Problem state="restricted" />
	);
}
function Shell({ role, page }: { role: Role; page: Page }) {
	const { t, i18n } = useTranslation();
	const navigate = useNavigate();
	const [dialog, show] = useState<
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
	const previous = useRef<HTMLElement | null>(null);
	const menu = pages(role);
	const learner = role === "learner";
	useEffect(() => {
		function shortcut(e: KeyboardEvent) {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				show("search");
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
	useEffect(() => {
		if (dialog)
			previous.current =
				document.activeElement instanceof HTMLElement
					? document.activeElement
					: null;
	}, [dialog]);
	function close() {
		show(null);
		search("");
		requestAnimationFrame(() => previous.current?.focus());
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
				<div className="brand">
					<img src="/favicon.svg" width="34" alt="" />
					{!collapsed && t("brand")}
				</div>
				<nav>{links(menu, collapsed)}</nav>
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
				>
					<PanelLeft size={19} />
					{!collapsed && t("collapse")}
				</button>
			</aside>
			<div className="stage">
				<header>
					<div className="brand mobile">
						<img src="/favicon.svg" width="32" alt="" />
						{t("title")}
					</div>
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
					<button
						type="button"
						className="switcher"
						aria-label={t("role")}
						onClick={() => show("preview")}
					>
						<span className="dot" />
						{t(role)}
						<ChevronDown size={15} />
					</button>
				</header>
				<main id="main" tabIndex={-1} ref={main}>
					<div className="between meta">
						<button type="button" onClick={() => show("preview")}>
							{t("previewHint")}
						</button>
						<span>{t(learner ? track : role)}</span>
					</div>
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
						{page === "settings" || page === "profile" ? (
							<div className="panel flow">
								<h1>{t(page)}</h1>
								{learner && picker}
								<Preferences />
							</div>
						) : (
							Preview && <Preview role={role} page={page} track={track} />
						)}
					</div>
				</main>
			</div>
			<nav className="bottom">
				{links(menu.slice(0, learner ? 5 : 4))}
				{!learner && (
					<button type="button" onClick={() => show("more")}>
						<Ellipsis size={20} />
						{t("more")}
					</button>
				)}
			</nav>
			<Dialog
				open={dialog !== null}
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
					{dialog === "preferences" && <Preferences />}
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
					{dialog === "more" && <nav>{links(menu.slice(4))}</nav>}
					{dialog === "preview" && (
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
