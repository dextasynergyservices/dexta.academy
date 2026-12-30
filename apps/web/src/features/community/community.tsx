import { type Channel, type ChatMessage, channels } from "@dexta/pkg-contracts";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	AtSign,
	Bell,
	BellOff,
	BookOpen,
	Ellipsis,
	Hash,
	MessageCircle,
	RefreshCw,
	Reply,
	Users,
	X,
} from "lucide-react";
import {
	Fragment,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { ModerationNotice, Questions } from "../discussions/questions";
import { Report, Reports } from "../discussions/reports";
import { AttachmentPicker, DirectBlock, Notices } from "../discussions/sharing";
import { useLocalPage } from "../pagination";
import { ScopePicker } from "../shell/track-picker";
import { useRead } from "../teams/data";
import { Composer, MessageText } from "./composer";
import { Actions, FilePreview, MessageBrowser } from "./message-tools";
import { type Memory, useChat } from "./use-chat";
import "./community.css";
import "./conversation.css";

export default function Community({
	account,
	role,
}: {
	account: string;
	role: string;
}) {
	const { t } = useTranslation("community");
	const { t: d } = useTranslation("discussions");
	const navigate = useNavigate();
	const management = role === "lead" || role === "admin";
	const frame = useRef<HTMLElement>(null);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		const resize = () =>
			frame.current?.style.setProperty(
				"--chat-viewport",
				`${viewport.height}px`,
			);
		resize();
		viewport.addEventListener("resize", resize);
		return () => viewport.removeEventListener("resize", resize);
	}, []);
	const [memory] = useState<Memory>(() => ({
		drafts: new Map(),
		outbox: new Map(),
	}));
	const hash = useLocation({ select: (l) => l.hash });
	const target = new URLSearchParams(hash).get("channel") ?? "";
	const [kind, scope] = target.split(":");
	const [browse, expand] = useState<string>();
	const track = kind === "course" || kind === "lesson" ? scope : browse;
	const list = useRead(
		"rooms",
		(signal) => api.GET("/api/v1/channels", { signal }),
		channels,
	);
	const study = useRead(
		track || "",
		(signal) =>
			api.GET("/api/v1/channels", {
				params: { query: { scope: track } },
				signal,
			}),
		channels,
	);
	const [flags, patch] = useState<Record<string, Partial<Channel>>>({});
	const [revoked, remove] = useState<string[]>([]);
	const [wide, size] = useState(() => matchMedia("(min-width: 900px)").matches);
	useEffect(() => {
		const query = matchMedia("(min-width: 900px)");
		const change = () => size(query.matches);
		query.addEventListener("change", change);
		return () => query.removeEventListener("change", change);
	}, []);
	const rooms = [...(list.data ?? []), ...(study.data ?? [])]
		.filter((x) => !revoked.includes(x.id))
		.map((x) => ({ ...x, ...flags[x.id] }));
	const [filter, setFilter] = useState("");
	const term = filter.trim().toLocaleLowerCase();
	const visibleRooms = rooms.filter((x) =>
		[
			x.title,
			x.context,
			x.kind === "announcements"
				? d("announcements")
				: x.kind === "track"
					? t("track")
					: "",
		]
			.join(" ")
			.toLocaleLowerCase()
			.includes(term),
	);
	const directory = useLocalPage(visibleRooms, JSON.stringify([term, track]));
	const pageRooms = directory.rows ?? [];
	const selected = target
		? rooms.find((x) => x.id === target)
		: wide
			? rooms.find((x) => x.kind !== "dm")
			: undefined;
	const id = selected?.id;
	const removed = useCallback(() => {
		if (id) remove((old) => [...old, id]);
	}, [id]);
	const mark = useCallback(
		(key: string, muted: boolean) =>
			patch((old) => ({ ...old, [key]: { unread: 0, muted } })),
		[],
	);
	const refresh = () => {
		patch({});
		remove([]);
		list.reload();
		study.reload();
	};
	const render = (x: Channel) => {
		const Icon =
			x.kind === "track"
				? Hash
				: x.kind === "team"
					? Users
					: x.kind === "announcements"
						? Bell
						: x.kind === "dm" || x.kind === "cohort"
							? MessageCircle
							: BookOpen;
		return (
			<Link
				key={x.id}
				to="."
				activeOptions={{ includeHash: true }}
				hash={`channel=${x.id}`}
				className="chat-channel"
				data-selected={id === x.id}
			>
				<span className="channel-symbol">
					<Icon size={18} />
				</span>
				<span>
					<strong>
						{x.kind === "track" && !management
							? t("track")
							: x.kind === "announcements"
								? d("announcements")
								: x.title}
					</strong>
					<small>
						{id !== x.id &&
							(memory.drafts.get(x.id)?.body.trim() ||
								memory.drafts.get(x.id)?.file) && <b>{t("draft")} · </b>}
						{x.kind === "track" && !management ? `${x.title} · ` : ""}
						{x.kind === "announcements" && `${x.title} · `}
						{x.context}
					</small>
				</span>
				{x.muted ? (
					<BellOff size={16} aria-label={t("muted")} />
				) : (
					x.unread > 0 && (
						<b>
							<span aria-hidden="true">{x.unread}</span>
							<span className="sr-only">
								{t("unread", { count: x.unread })}
							</span>
						</b>
					)
				)}
			</Link>
		);
	};
	return (
		<section ref={frame} className="chat-page flow" data-room={!!target}>
			<div className="chat-scope">
				<ScopePicker
					label={t("study")}
					all={t("select")}
					options={(list.data ?? [])
						.filter((x) => x.kind === "track")
						.map((x) => ({
							id: x.id.split(":")[1],
							name: `${x.context} · ${x.title}`,
						}))}
					value={track ?? ""}
					choose={(id) => {
						expand(id);
						if (kind === "course" || kind === "lesson")
							void navigate({ to: ".", hash: "" });
					}}
				/>
			</div>
			<div className="chat-heading">
				<h1>
					{t(
						management
							? "moderation"
							: role === "mentor"
								? "mentorTitle"
								: "title",
					)}
				</h1>
				<p>
					{t(
						management
							? "managedIntro"
							: role === "mentor"
								? "mentorIntro"
								: "intro",
					)}
				</p>
			</div>
			<div className="chat-shell panel">
				<nav aria-label={t("channels")}>
					<div className="chat-row">
						<h2>{t("channels")}</h2>
						<button type="button" aria-label={t("refresh")} onClick={refresh}>
							<RefreshCw size={16} />
						</button>
					</div>
					{(management || role === "mentor") && <Reports />}
					{list.state}
					{rooms.length > 0 && (
						<input
							className="room-search"
							type="search"
							placeholder={t("findRooms")}
							aria-label={t("findRooms")}
							value={filter}
							onChange={(e) => setFilter(e.target.value)}
						/>
					)}
					{rooms.length > 0 && !visibleRooms.length && (
						<p role="status">{t("noRooms")}</p>
					)}
					{list.data && !rooms.length && <p>{t("empty")}</p>}
					{pageRooms
						.filter(
							(x) =>
								x.kind !== "dm" && x.kind !== "course" && x.kind !== "lesson",
						)
						.map(render)}
					{study.state}
					{study.data?.length === 0 && <p>{t("empty")}</p>}
					{pageRooms
						.filter((x) => x.kind === "course" || x.kind === "lesson")
						.map(render)}
					{pageRooms.some((x) => x.kind === "dm") && (
						<>
							<h2 className="qa-label">{d("direct")}</h2>
							{pageRooms.filter((x) => x.kind === "dm").map(render)}
						</>
					)}
					{directory.controls}
				</nav>
				{selected ? (
					selected.kind === "lesson" || selected.kind === "course" ? (
						<Questions
							refresh={refresh}
							key={hash}
							room={selected}
							account={account}
						/>
					) : selected.kind === "announcements" ? (
						<Notices key={selected.id} room={selected} />
					) : selected.blocked ? (
						<section className="qa-panel">
							<header className="chat-row">
								<Link
									to="."
									className="chat-back"
									hash=""
									aria-label={t("back")}
								>
									<ArrowLeft />
								</Link>
								<h2>{selected.title}</h2>
							</header>
							<p>{d("blocked")}</p>
							<DirectBlock room={selected} refresh={refresh} />
						</section>
					) : (
						<Conversation
							refresh={refresh}
							key={selected.id}
							room={selected}
							account={account}
							memory={memory}
							removed={removed}
							mark={mark}
						/>
					)
				) : (
					<section className="chat-empty">
						<Link to="." hash="" aria-label={t("back")}>
							<ArrowLeft />
						</Link>
						{target ? (
							list.state || study.state || <p role="alert">{t("denied")}</p>
						) : (
							<p>{t("select")}</p>
						)}
					</section>
				)}
			</div>
		</section>
	);
}
function Conversation({
	account,
	room,
	memory,
	removed,
	refresh,
	mark,
}: {
	account: string;
	room: Channel;
	memory: Memory;
	refresh: () => void;
	removed: () => void;
	mark: (key: string, muted: boolean) => void;
}) {
	const { t, i18n } = useTranslation("community");
	const { id } = room;
	const { t: d } = useTranslation("discussions");
	const chat = useChat(id, account, memory, removed, refresh);
	const { draft, change, connection, items, outbox } = chat;
	const input = useRef<HTMLTextAreaElement>(null);
	const box = useRef<HTMLDivElement>(null);
	const [bottom, pin] = useState(true);
	const [tools, showTools] = useState<string>();
	const [anchor, setAnchor] = useState<number>();
	const unseen =
		anchor === undefined
			? 0
			: items.filter(
					(x) => x.cursor > anchor && x.author !== account && !x.hidden,
				).length;
	const [error, fail] = useState(false);
	const last = items.at(-1)?.cursor ?? 0;
	const [initialUnread] = useState(room.unread);
	const [boundary, setBoundary] = useState<number>();
	useEffect(() => {
		if (connection === "online" && boundary === undefined)
			setBoundary(Math.max(0, last - initialUnread));
	}, [last, connection, boundary, initialUnread]);
	const seen = useRef(0);
	const latest = useRef(0);
	const position = useRef<{ height: number; top: number } | null>(null);
	const pending = outbox.at(-1)?.clientMessageId;
	useLayoutEffect(() => {
		const el = box.current;
		if (!el) return;
		if (position.current && !chat.loading) {
			el.scrollTop =
				position.current.top + el.scrollHeight - position.current.height;
			position.current = null;
		} else if (bottom && (latest.current !== last || pending))
			el.scrollTop = el.scrollHeight;
		latest.current = last;
	}, [last, bottom, pending, chat.loading]);
	useLayoutEffect(() => {
		const el = box.current;
		if (!el || !bottom) return;
		const observer = new ResizeObserver(() => {
			el.scrollTop = el.scrollHeight;
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [bottom]);
	const update = useCallback(
		async (cursor: number, muted?: boolean) => {
			try {
				const r = await api.POST("/api/v1/channels/{id}/read-markers", {
					params: { path: { id } },
					body: { cursor, muted },
					signal: AbortSignal.timeout(10000),
				});
				if (!r.data) throw new Error();
				seen.current = r.data.cursor;
				mark(id, r.data.muted);
				fail(false);
			} catch {
				fail(true);
			}
		},
		[id, mark],
	);
	useEffect(() => {
		function read() {
			if (
				document.visibilityState === "visible" &&
				bottom &&
				last > seen.current &&
				connection === "online"
			)
				void update(last);
		}
		const timer = setTimeout(read, 450);
		document.addEventListener("visibilitychange", read);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", read);
		};
	}, [bottom, last, connection, update]);
	const time = new Intl.DateTimeFormat(i18n.language, {
		timeZone: "Africa/Lagos",

		timeStyle: "short",
	});
	const date = new Intl.DateTimeFormat(i18n.language, {
		timeZone: "Africa/Lagos",
		dateStyle: "medium",
	});
	const today = date.format(Date.now());
	const reply = (m: ChatMessage) => {
		change({ ...draft, reply: m });
		input.current?.focus();
	};
	function send() {
		chat.send();
		pin(true);
		input.current?.focus();
	}
	return (
		<section className="chat-thread">
			<div className="chat-row thread-heading">
				<Link className="chat-back" to="." hash="" aria-label={t("back")}>
					<ArrowLeft size={19} />
				</Link>
				<div>
					<h2>{room.kind === "track" ? t("track") : room.title}</h2>
					<small role="status">
						{room.kind === "track" && `${room.title} · `}
						{t(connection)}
					</small>
				</div>
				<MessageBrowser
					room={id}
					replace={chat.replace}
					writable={room.writable}
				/>
				<button
					type="button"
					aria-label={t(room.muted ? "unmute" : "mute")}
					onClick={() => update(seen.current, !room.muted)}
				>
					{room.muted ? <BellOff size={18} /> : <Bell size={18} />}
				</button>
				{room.kind === "dm" && (
					<DirectBlock
						room={room}
						refresh={() => {
							memory.drafts.delete(id);
							memory.outbox.delete(id);
							refresh();
						}}
					/>
				)}
			</div>
			<ModerationNotice room={room} />
			{!bottom && (
				<button
					type="button"
					className="thread-jump"
					onClick={() => {
						const el = box.current;
						if (el) el.scrollTop = el.scrollHeight;
						pin(true);
						setAnchor(undefined);
					}}
				>
					{unseen ? t("newMessages", { count: unseen }) : t("jumpLatest")} ↓
				</button>
			)}
			{error && (
				<button type="button" onClick={() => update(last)}>
					{t("marker")} {t("retry")}
				</button>
			)}
			<div
				className="chat-feed"
				role="log"
				aria-label={room.title}
				ref={box}
				onScroll={(e) => {
					const el = e.currentTarget;
					const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 35;
					pin(atEnd);
					setAnchor((old) => (atEnd ? undefined : (old ?? last)));
				}}
			>
				{chat.more && (
					<button
						className="chat-earlier"
						type="button"
						disabled={chat.loading}
						onClick={() => {
							const el = box.current;
							if (el)
								position.current = {
									height: el.scrollHeight,
									top: el.scrollTop,
								};
							void chat.earlier();
						}}
					>
						{t(chat.failure ? "retry" : "older")}
					</button>
				)}
				{connection === "connecting" && (
					<p className="skeleton">{t("loading")}</p>
				)}
				{connection === "failed" && (
					<p role="alert">
						{t("failed")}{" "}
						<button className="action" type="button" onClick={chat.retry}>
							{t("retry")}
						</button>
					</p>
				)}
				{!items.length && connection === "online" && (
					<p className="chat-empty">{t("first")}</p>
				)}
				{items.map((m, i) => {
					const prior = items[i - 1];
					const day = date.format(new Date(m.at));
					const newDay = !prior || date.format(new Date(prior.at)) !== day;
					const unread =
						(boundary !== undefined &&
							m.cursor === boundary + 1 &&
							initialUnread > 0) ||
						(anchor !== undefined && m.cursor === anchor + 1 && !initialUnread);
					const grouped =
						!!prior &&
						!newDay &&
						!unread &&
						!prior.hidden &&
						prior.author === m.author &&
						!m.reply &&
						Date.parse(m.at) - Date.parse(prior.at) < 300000;
					return (
						<Fragment key={m.id}>
							{newDay && (
								<div className="thread-day">
									<time dateTime={m.at}>
										{day === today ? t("today") : day}
									</time>
								</div>
							)}
							{unread && (
								<div className="thread-day unread-line">{t("unreadLine")}</div>
							)}
							{m.hidden ? (
								<p key={m.id} className="qa-label">
									{d("deleted")}
								</p>
							) : (
								<article
									key={m.id}
									className="chat-message"
									data-grouped={grouped}
									data-mine={m.author === account}
								>
									<span className="chat-icon" aria-hidden="true">
										{m.name
											.split(" ")
											.slice(0, 2)
											.map((x) => x[0])
											.join("")}
									</span>
									<div>
										<div className="chat-by">
											<strong>{m.name}</strong>
											{m.pinned && <small>{t("pinned")}</small>}
											<time dateTime={m.at}>
												{time.format(new Date(m.at))} WAT
											</time>
											{m.author === account && <small>{t("sent")}</small>}
										</div>
										{m.file && <FilePreview item={m} />}
										{m.quote && (
											<blockquote>
												{m.quoteName && <b>{m.quoteName}</b>}
												{m.quote}
											</blockquote>
										)}
										<p>
											<MessageText text={m.body} />
										</p>
										{!!m.reactions?.length && (
											<div className="reaction-tally">
												{m.reactions.map((r) => (
													<span data-mine={r.emoji === m.mine} key={r.emoji}>
														{r.emoji} {r.count}
													</span>
												))}
											</div>
										)}
									</div>
									<div className="chat-tools" data-open={tools === m.id}>
										<button
											type="button"
											className="touch-actions"
											aria-expanded={tools === m.id}
											aria-label={t("actions", { name: m.name })}
											onClick={() =>
												showTools(tools === m.id ? undefined : m.id)
											}
										>
											<Ellipsis size={18} />
										</button>
										<Actions
											item={m}
											replace={chat.replace}
											writable={room.writable}
										/>
										{room.writable && (
											<>
												<button
													type="button"
													aria-label={`${t("reply")} · ${m.name}`}
													onClick={() => reply(m)}
												>
													<Reply size={16} />
												</button>
												<button
													type="button"
													aria-label={`${t("mention")} · ${m.name}`}
													onClick={() => {
														change({
															...draft,
															body: `${draft.body} @${m.name} `
																.trimStart()
																.slice(0, 2000),
														});
														input.current?.focus();
													}}
												>
													<AtSign size={16} />
												</button>
											</>
										)}
										{m.author !== account && (
											<Report
												target={{ kind: "message", target: m.id }}
												refresh={refresh}
											/>
										)}
									</div>
								</article>
							)}
						</Fragment>
					);
				})}
				{outbox.map((m) => (
					<article
						className="chat-wait"
						data-status={m.status}
						key={m.clientMessageId}
					>
						<p>{m.body}</p>
						<small role="status">{t(m.status)}</small>
						{m.status !== "pending" && (
							<>
								<button
									type="button"
									disabled={connection !== "online"}
									onClick={() => chat.send(m)}
								>
									{t("retry")}
								</button>
								<button
									type="button"
									aria-label={t("dismiss")}
									onClick={() => chat.dismiss(m.clientMessageId)}
								>
									<X size={16} />
								</button>
							</>
						)}
					</article>
				))}
			</div>
			{room.writable ? (
				<form
					onSubmit={(e) => {
						e.preventDefault();
						send();
					}}
				>
					{draft.reply && (
						<div className="chat-row reply-strip">
							<small>
								{draft.reply.name} · {draft.reply.body.slice(0, 90)}
							</small>
							<button
								type="button"
								aria-label={t("cancel")}
								onClick={() => change({ ...draft, reply: null })}
							>
								<X size={16} />
							</button>
						</div>
					)}
					{draft.file && (
						<div className="chat-row">
							<small>{d("reviewed")}</small>
							<button
								type="button"
								aria-label={d("detach")}
								onClick={() => change({ ...draft, file: undefined })}
							>
								<X size={16} />
							</button>
						</div>
					)}
					<Composer
						group={room.kind !== "dm"}
						input={input}
						items={items}
						account={account}
						body={draft.body}
						write={(body) => change({ ...draft, body })}
						online={connection === "online"}
						send={send}
					>
						<AttachmentPicker
							id={id}
							choose={(file) => change({ ...draft, file })}
						/>
					</Composer>
				</form>
			) : (
				<p className="chat-empty">{t("readonly")}</p>
			)}
		</section>
	);
}
