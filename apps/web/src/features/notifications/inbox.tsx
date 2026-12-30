import {
	type AlertPreferences,
	alertKind,
	alertLink,
	type InboxPage,
	inboxPage,
} from "@dexta/pkg-contracts";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
	AlarmClock,
	ArrowLeft,
	AtSign,
	Bell,
	BookOpen,
	CalendarDays,
	Check,
	CheckCheck,
	ChevronDown,
	ClipboardCheck,
	Maximize2,
	MessagesSquare,
	RefreshCw,
	Settings2,
	Users,
	X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTitle,
} from "@/components/ui/dialog";
import { askDiscard } from "@/components/ui/discard";
import { api } from "@/lib/api";
import { CursorPager, usePageSize } from "../pagination";
import { address } from "../shell/navigation";
import { Success } from "../shell/states";
import { useRead, useWrite } from "../teams/data";
import { useNotifications } from "./live";
import "./inbox.css";

const icons = {
	mention: AtSign,
	reply: MessagesSquare,
	release: BookOpen,
	team: Users,
	due: AlarmClock,
	feedback: MessagesSquare,
	result: ClipboardCheck,
	workshop: CalendarDays,
};
type Live = ReturnType<typeof useNotifications>;
export function NotificationBell({
	report,
	open,
	set,
}: {
	report: (value: Pick<InboxPage, "unread" | "badges">) => void;
	open: boolean;
	set: (open: boolean) => void;
}) {
	const live = useNotifications();
	useEffect(() => {
		report({ unread: live.count ?? 0, badges: live.badges });
	}, [live.count, live.badges, report]);
	const { t } = useTranslation("notifications");
	const navigate = useNavigate();
	const hash = useLocation({ select: (l) => l.hash });

	const origin = useRef("");
	const previous = useRef(false);
	useEffect(() => {
		const active = hash === "notifications" || hash === "notification-centre";
		if (active || previous.current) set(active);
		if (!active) origin.current = hash;
		previous.current = active;
	}, [hash, set]);
	const full = hash === "notification-centre";
	const [protectedForm, protect] = useState<"dirty" | "busy" | "clean">(
		"clean",
	);
	async function toggle(value: boolean) {
		if (
			!value &&
			(protectedForm === "busy" ||
				(protectedForm === "dirty" && !(await askDiscard())))
		)
			return;
		set(value);
		if (!value && (hash === "notifications" || full))
			void navigate({ to: ".", hash: origin.current, replace: true });
	}
	return (
		<>
			<button
				className="top-icon inbox-bell"
				type="button"
				title={t("title")}
				aria-label={live.count ? t("count", { count: live.count }) : t("title")}
				onClick={() => toggle(true)}
			>
				<Bell size={19} />
				{!!live.count && (
					<span aria-hidden="true">{live.count > 99 ? "99+" : live.count}</span>
				)}
			</button>
			<Dialog open={open} onOpenChange={toggle}>
				<DialogContent
					showCloseButton={false}
					className={full ? "modal inbox centre" : "modal inbox"}
				>
					<header>
						<div>
							<DialogTitle>{t(full ? "centre" : "title")}</DialogTitle>
							<small>{t("subtitle")}</small>
						</div>
						{!full && (
							<button
								type="button"
								className="inbox-expand"
								title={t("centre")}
								aria-label={t("centre")}
								onClick={() =>
									void navigate({
										to: ".",
										hash: "notification-centre",
										replace: true,
									})
								}
							>
								<Maximize2 size={18} />
							</button>
						)}
						<DialogClose aria-label={t("close")}>
							<X size={18} />
						</DialogClose>
					</header>
					{open && (
						<Feed
							protect={protect}
							full={full}
							live={live}
							close={() => set(false)}
						/>
					)}
				</DialogContent>
			</Dialog>
		</>
	);
}
type Protect = (state: "dirty" | "busy" | "clean") => void;
function Feed({
	protect,
	full,
	live,
	close,
}: {
	protect: Protect;
	full: boolean;
	live: Live;
	close: () => void;
}) {
	const { t, i18n } = useTranslation("notifications");
	const navigate = useNavigate();
	const [filter, select] = useState<"all" | "unread">("all");
	const [kind, category] = useState<Item["kind"]>();
	const [size, resize] = usePageSize();
	const [cursors, page] = useState<string[]>([]);
	const [prefs, edit] = useState<AlertPreferences>();
	const [saved, confirm] = useState(false);
	const [error, fail] = useState<"denied" | "failed">();
	const [busy, wait] = useState(false);
	const before = cursors.at(-1);
	const query = useRead(
		[size, before, filter, kind, live.version].join(":"),
		(signal) =>
			api.GET("/api/v1/notifications", {
				params: { query: { filter, size, before, kind } },
				signal,
			}),
		inboxPage,
	);
	const read = useWrite(live.refresh);
	const mark = (body: { id: string } | { through: string }) =>
		read.send(() =>
			api.POST("/api/v1/notifications/read", {
				body,
				signal: AbortSignal.timeout(12000),
			}),
		);
	const date = new Intl.DateTimeFormat(i18n.language, {
		timeZone: "Africa/Lagos",
		dateStyle: "medium",
	});
	const time = new Intl.DateTimeFormat(i18n.language, {
		timeZone: "Africa/Lagos",
		timeStyle: "short",
	});
	const today = date.format(Date.now()),
		yesterday = date.format(Date.now() - 86400000);
	const group = (stamp: string): Day => {
		const day = date.format(new Date(stamp));
		return day === today
			? "today"
			: day === yesterday
				? "yesterday"
				: "earlier";
	};
	async function go(id: string) {
		wait(true);
		fail(undefined);
		try {
			const result = await api.GET("/api/v1/notifications/{id}/destination", {
				params: { path: { id } },
				signal: AbortSignal.timeout(10000),
			});
			if (!result.data) {
				fail(
					[401, 403, 404].includes(result.response.status)
						? "denied"
						: "failed",
				);
				return;
			}
			const dest = alertLink.parse(result.data);
			await mark({ id });
			await navigate({
				to: address(dest.role, dest.page),
				hash: destinationHash(dest),
			});
			close();
		} catch {
			fail("failed");
		} finally {
			wait(false);
		}
	}
	const data = query.data;
	if (prefs)
		return (
			<Options
				protect={protect}
				value={prefs}
				back={() => edit(undefined)}
				saved={() => {
					edit(undefined);
					confirm(true);
					live.refresh();
				}}
			/>
		);
	const first = data?.items[0];
	return (
		<>
			<div className="inbox-tools">
				{(["all", "unread"] as const).map((x) => (
					<button
						key={x}
						type="button"
						aria-pressed={filter === x}
						onClick={() => {
							select(x);
							page([]);
							fail(undefined);
						}}
					>
						{t(x)}
						{x === "unread" && data ? ` (${data.unread})` : ""}
					</button>
				))}
				<button
					type="button"
					aria-label={t("refresh")}
					onClick={() => {
						page([]);
						fail(undefined);
						live.refresh();
					}}
				>
					<RefreshCw size={16} />
				</button>
				<button
					type="button"
					aria-label={t("options")}
					title={t("options")}
					disabled={!data}
					onClick={() => {
						edit(data?.preferences);
						confirm(false);
					}}
				>
					<Settings2 size={18} />
				</button>
			</div>
			<div className="inbox-layout" data-full={full}>
				<nav className="inbox-categories" aria-label={t("categories")}>
					{[undefined, ...alertKind.options].map((k) => {
						const Icon = k ? icons[k] : Bell;
						return (
							<button
								type="button"
								key={k ?? "any"}
								aria-pressed={kind === k}
								onClick={() => {
									category(k);
									page([]);
									fail(undefined);
								}}
							>
								<Icon size={16} aria-hidden />
								{t(k ? (`category_${k}` as Category) : "categories")}
							</button>
						);
					})}
				</nav>
				<div className="inbox-stream">
					{!live.connected && <small role="status">{t("reconnect")}</small>}
					{saved && <Success>{t("saved")}</Success>}
					{error && <p role="alert">{t(error)}</p>}
					{read.error}
					{query.state}
					{data && (
						<>
							{data.deliveryFailed && <p role="alert">{t("deliveryFailed")}</p>}
							{first && !before && !kind && data.unread > 0 && (
								<button
									type="button"
									className="inbox-all"
									disabled={read.busy}
									onClick={() => void mark({ through: first.id })}
								>
									<CheckCheck size={17} />
									{t("markAll")}
								</button>
							)}
							{!first && (
								<div className="inbox-empty">
									<Bell size={25} />
									<p>
										{t(
											kind || before
												? "nothing"
												: filter === "unread"
													? "done"
													: "empty",
										)}
									</p>
								</div>
							)}
							<div className="inbox-items">
								{batches(data.items, group).map(({ items, day, heading }) => {
									const first = items[0],
										Icon = icons[first.kind];
									const render = (x: Item) => {
										const stamp = new Date(x.created);
										return (
											<div key={x.id} className="inbox-row" data-read={x.read}>
												<button
													type="button"
													disabled={busy}
													onClick={() => void go(x.id)}
												>
													<span>
														<Icon size={18} />
													</span>
													<div>
														<strong>{t(x.kind)}</strong>
														<small>
															{t(
																x.page === "projects"
																	? "projectPreview"
																	: x.page === "profile"
																		? "graduationPreview"
																		: x.page === "home" &&
																				(x.kind === "feedback" ||
																					x.kind === "result")
																			? "assessmentPreview"
																			: (`preview_${x.kind}` as Preview),
															)}
														</small>
														<time dateTime={x.created}>
															{day === "earlier"
																? `${date.format(stamp)} · `
																: ""}
															{time.format(stamp)} WAT
														</time>
													</div>
												</button>
												{!x.read && (
													<button
														type="button"
														disabled={read.busy}
														title={t("mark")}
														aria-label={`${t("mark")} · ${t(x.kind)}`}
														onClick={() => void mark({ id: x.id })}
													>
														<Check size={17} />
													</button>
												)}
											</div>
										);
									};
									return (
										<section key={first.id}>
											{heading && <h3>{t(day)}</h3>}
											{items.length === 1 ? (
												render(first)
											) : (
												<details className="inbox-batch">
													<summary>
														<Icon size={18} />
														<strong>
															{t(`category_${first.kind}` as Category)}
														</strong>
														<small>
															{t("updates", { count: items.length })}
														</small>
														{items.some((x) => !x.read) && (
															<i role="img" aria-label={t("unread")} />
														)}
														<ChevronDown size={16} />
													</summary>
													{items.map(render)}
												</details>
											)}
										</section>
									);
								})}
							</div>
							<CursorPager
								history={cursors}
								move={page}
								size={size}
								resize={resize}
								next={data.next}
							/>
						</>
					)}
				</div>
			</div>
		</>
	);
}
function Options({
	protect,
	value,
	back,
	saved,
}: {
	protect: Protect;
	value: AlertPreferences;
	back: () => void;
	saved: () => void;
}) {
	const { t } = useTranslation("notifications");
	const [draft, set] = useState(value);
	const write = useWrite(saved);
	const modified = JSON.stringify(value) !== JSON.stringify(draft);
	useEffect(() => {
		protect(write.busy ? "busy" : modified ? "dirty" : "clean");
		return () => protect("clean");
	}, [write.busy, modified, protect]);
	const keys = {
		mention: "mentions",
		reply: "replies",
		team: "teams",
		feedback: "feedbackMail",
		digest: "digest",
	} as const;
	const option = (key: keyof typeof keys) => (
		<label key={key}>
			{t(keys[key])}
			<input
				type="checkbox"
				disabled={write.busy}
				checked={draft[key]}
				onChange={(e) => set({ ...draft, [key]: e.target.checked })}
			/>
		</label>
	);
	return (
		<form
			className="inbox-options"
			onSubmit={(e) => {
				e.preventDefault();
				void write.send(() =>
					api.POST("/api/v1/notifications/preferences", {
						body: draft,
						signal: AbortSignal.timeout(12000),
					}),
				);
			}}
		>
			<button
				type="button"
				disabled={write.busy}
				onClick={async () => {
					if (!modified || (await askDiscard())) back();
				}}
			>
				<ArrowLeft size={16} />
				{t("back")}
			</button>
			<h3>{t("options")}</h3>
			<p>{t("critical")}</p>
			<fieldset>
				<legend>{t("app")}</legend>
				{option("mention")}
				{option("reply")}
				{option("team")}
			</fieldset>
			<fieldset>
				<legend>{t("mail")}</legend>
				{option("feedback")}
				{option("digest")}
			</fieldset>
			{write.error}
			<button
				className="action"
				type="submit"
				aria-busy={write.busy}
				disabled={write.busy || !modified}
			>
				{t("save")}
			</button>
		</form>
	);
}

type Item = InboxPage["items"][number];
type Category = `category_${Item["kind"]}`;
type Preview = `preview_${Item["kind"]}`;
type Day = "today" | "yesterday" | "earlier";
function batches(rows: Item[], dayOf: (stamp: string) => Day) {
	const result: { day: Day; heading: boolean; items: Item[] }[] = [];
	for (const item of rows) {
		const day = dayOf(item.created),
			previous = result.at(-1);
		if (
			previous &&
			previous.day === day &&
			item.group &&
			previous.items[0].group === item.group &&
			previous.items[0].kind === item.kind &&
			Date.parse(previous.items.at(-1)?.created ?? "") -
				Date.parse(item.created) <
				3600000
		) {
			previous.items.push(item);
		} else result.push({ day, heading: previous?.day !== day, items: [item] });
	}
	return result;
}
function destinationHash(dest: ReturnType<typeof alertLink.parse>) {
	const { room, record, target, enrollment, page } = dest;
	const focus = record && target ? `${target}=${record}` : "";
	const view = room
		? `channel=${room}${focus ? `&${focus}` : ""}`
		: target === "lesson"
			? record
			: target === "workshop"
				? `calendar&${focus}`
				: focus || (page === "home" ? "calendar" : "");
	return [view, enrollment && `enrollment=${enrollment}`]
		.filter(Boolean)
		.join("&");
}
