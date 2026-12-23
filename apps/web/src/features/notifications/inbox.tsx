import {
	type AlertPreferences,
	alertLink,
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
	ClipboardCheck,
	MessagesSquare,
	RefreshCw,
	Settings2,
	Users,
	X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { address } from "../shell/navigation";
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
export function NotificationBell() {
	const live = useNotifications();
	const { t } = useTranslation("notifications");
	const navigate = useNavigate();
	const hash = useLocation({ select: (l) => l.hash });
	const [open, set] = useState(false);
	useEffect(() => {
		if (hash === "notifications") set(true);
	}, [hash]);
	function toggle(value: boolean) {
		set(value);
		if (!value && hash === "notifications")
			void navigate({ to: ".", hash: "", replace: true });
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
				<DialogContent showCloseButton={false} className="modal inbox">
					<header>
						<div>
							<DialogTitle>{t("title")}</DialogTitle>
							<small>{t("subtitle")}</small>
						</div>
						<DialogClose aria-label={t("close")}>
							<X size={18} />
						</DialogClose>
					</header>
					{open && <Feed live={live} close={() => set(false)} />}
				</DialogContent>
			</Dialog>
		</>
	);
}
function Feed({ live, close }: { live: Live; close: () => void }) {
	const { t, i18n } = useTranslation("notifications");
	const navigate = useNavigate();
	const [filter, select] = useState<"all" | "unread">("all");
	const [cursors, page] = useState<string[]>([]);
	const [prefs, edit] = useState<AlertPreferences>();
	const [saved, confirm] = useState(false);
	const [error, fail] = useState<"denied" | "failed">();
	const [busy, wait] = useState(false);
	const before = cursors.at(-1);
	const query = useRead(
		[before, filter, live.version].join(":"),
		(signal) =>
			api.GET("/api/v1/notifications", {
				params: { query: { filter, before } },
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
	const group = (stamp: string) =>
		date.format(new Date(stamp)) === date.format(new Date())
			? t("today")
			: date.format(new Date(stamp));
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
				hash: dest.room ? `channel=${dest.room}` : "",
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
			{!live.connected && <small role="status">{t("reconnect")}</small>}
			{saved && <p role="status">{t("saved")}</p>}
			{error && <p role="alert">{t(error)}</p>}
			{read.error}
			{query.state}
			{data && (
				<>
					{data.deliveryFailed && <p role="alert">{t("deliveryFailed")}</p>}
					{first && !before && data.unread > 0 && (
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
							<p>{t(filter === "unread" || before ? "done" : "empty")}</p>
						</div>
					)}
					<div className="inbox-items">
						{data.items.map((x, i) => {
							const Icon = icons[x.kind];
							const stamp = new Date(x.created);
							return (
								<div key={x.id}>
									{(!i ||
										group(data.items[i - 1].created) !== group(x.created)) && (
										<h3>{group(x.created)}</h3>
									)}
									<div className="inbox-row" data-read={x.read}>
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
												<time dateTime={x.created}>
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
								</div>
							);
						})}
					</div>
					<div className="inbox-tools">
						{before && (
							<button type="button" onClick={() => page(cursors.slice(0, -1))}>
								{t("previous")}
							</button>
						)}
						{data.next && (
							<button
								type="button"
								onClick={() => {
									if (data.next) page([...cursors, data.next]);
								}}
							>
								{t("next")}
							</button>
						)}
					</div>
				</>
			)}
		</>
	);
}
function Options({
	value,
	back,
	saved,
}: {
	value: AlertPreferences;
	back: () => void;
	saved: () => void;
}) {
	const { t } = useTranslation("notifications");
	const [draft, set] = useState(value);
	const write = useWrite(saved);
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
			<button type="button" onClick={back}>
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
			<button className="action" type="submit" disabled={write.busy}>
				{t("save")}
			</button>
		</form>
	);
}
