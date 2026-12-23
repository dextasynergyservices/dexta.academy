import {
	answersPage,
	type Channel,
	changePost,
	type DiscussionPost,
	discussionPage,
	type ThreadItem,
} from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import {
	ArrowLeft,
	CheckCircle2,
	ChevronRight,
	RefreshCw,
	Search,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api, apiOrigin } from "@/lib/api";
import { useRead, useWrite } from "../teams/data";
import { Report } from "./reports";

export function ModerationNotice({ room }: { room: Channel }) {
	const { t } = useTranslation("discussions");
	if (!room.notice) return null;
	const labels = {
		pending: "ownPending",
		dismiss: "ownRestored",
		hide: "ownHidden",
		remove: "ownRemoved",
		restricted: "restricted",
	} as const;
	return (
		<p className="qa-label" role="status">
			{t(labels[room.notice])}
		</p>
	);
}
export function Questions({
	refresh,
	room,
	account,
}: {
	room: Channel;
	refresh: () => void;
	account: string;
}) {
	const { t } = useTranslation("discussions");
	const { t: chat } = useTranslation("community");
	const invalidate = useRef(refresh);
	useEffect(() => {
		invalidate.current = refresh;
	}, [refresh]);
	useEffect(() => {
		const socket = new WebSocket(
			`${apiOrigin.replace(/^http/, "ws")}/api/v1/chat`,
		);
		socket.onopen = () =>
			socket.send(
				JSON.stringify({ v: 1, event: "subscribe", channelId: room.id }),
			);
		socket.onclose = (e) => {
			if (e.code === 4010 || e.code === 4003) invalidate.current();
		};
		return () => {
			socket.onclose = null;
			socket.close();
		};
	}, [room.id]);
	const [q, query] = useState("");
	const [sort, order] = useState<"recent" | "answered" | "open">("recent");
	const [before, advance] = useState<string[]>([]);
	const [focus, select] = useState("");
	const [body, set] = useState("");
	const [reported, notify] = useState(false);
	const filters = { room: room.id, search: q, sort, before: before.at(-1) };
	const list = useRead(
		JSON.stringify(filters),
		(signal) =>
			api.GET("/api/v1/threads", { params: { query: filters }, signal }),
		discussionPage,
	);
	const ask = useWrite(() => {
		set("");
		query("");
		order("recent");
		advance([]);
		list.reload();
	});
	const item = list.data?.items.find((x) => x.question.id === focus);
	const writable = !!list.data?.writable;
	return (
		<section className="qa-panel">
			<header className="chat-row">
				{focus ? (
					<button
						type="button"
						aria-label={t("back")}
						onClick={() => select("")}
					>
						<ArrowLeft size={18} />
					</button>
				) : (
					<Link className="chat-back" to="." hash="" aria-label={chat("back")}>
						<ArrowLeft size={18} />
					</Link>
				)}
				<div>
					<h2>{t(room.kind === "course" ? "courseQa" : "qa")}</h2>
					<small>{room.title}</small>
				</div>
				<button type="button" aria-label={chat("retry")} onClick={list.reload}>
					<RefreshCw size={16} />
				</button>
			</header>
			<ModerationNotice room={room} />
			{reported && <p role="status">{t("reported")}</p>}
			{list.state}
			{list.data && !item && (
				<>
					<form
						className="qa-search"
						onSubmit={(e) => {
							e.preventDefault();
							select("");
							advance([]);
							query(String(new FormData(e.currentTarget).get("search")).trim());
						}}
					>
						<input
							aria-label={t("search")}
							type="search"
							name="search"
							defaultValue={q}
							maxLength={100}
							placeholder={t("search")}
						/>
						<button type="submit" aria-label={t("search")}>
							<Search size={17} />
						</button>
						<select
							aria-label={t("sort")}
							value={sort}
							onChange={(e) => {
								const value = e.target.value;
								if (
									value === "open" ||
									value === "answered" ||
									value === "recent"
								) {
									order(value);
									advance([]);
								}
							}}
						>
							{(["recent", "answered", "open"] as const).map((s) => (
								<option key={s} value={s}>
									{t(s)}
								</option>
							))}
						</select>
					</form>
					{writable ? (
						<form
							className="qa-form"
							onSubmit={(e) => {
								e.preventDefault();
								notify(false);
								void ask.send(() =>
									api.POST("/api/v1/threads", {
										body: { room: room.id, id: crypto.randomUUID(), body },
										signal: AbortSignal.timeout(12000),
									}),
								);
							}}
						>
							<textarea
								aria-label={t("ask")}
								value={body}
								onChange={(e) => set(e.target.value)}
								required
								maxLength={2000}
								placeholder={t("ask")}
							/>
							{ask.error}
							<button
								className="action"
								type="submit"
								disabled={!body.trim() || ask.busy}
							>
								{t("ask")}
							</button>
						</form>
					) : (
						<p>{t("readonly")}</p>
					)}
					{list.data.items.length === 0 && <p>{t("empty")}</p>}
					{list.data.items.map((x) => (
						<button
							type="button"
							className="qa-item"
							key={x.question.id}
							onClick={() => {
								notify(false);
								select(x.question.id);
							}}
						>
							<strong>{x.question.body ?? t("deleted")}</strong>
							<small>
								{x.question.name} · {t("answers")} {x.answers} ·{" "}
								{t(x.resolved ? "resolved" : "unresolved")}
							</small>
							<ChevronRight size={16} />
						</button>
					))}
					<div className="qa-actions">
						{!!before.length && (
							<button
								type="button"
								onClick={() => advance(before.slice(0, -1))}
							>
								{t("back")}
							</button>
						)}
						{list.data.next && (
							<button
								type="button"
								onClick={() => {
									const next = list.data?.next;
									if (next) advance([...before, next]);
								}}
							>
								{t("more")}
							</button>
						)}
					</div>
				</>
			)}
			{item && (
				<Thread
					item={item}
					account={account}
					writable={writable}
					mentor={!!list.data?.mentor}
					reload={list.reload}
					report={() => {
						notify(true);
						list.reload();
					}}
				/>
			)}
		</section>
	);
}
function Thread({
	item,
	account,
	writable,
	mentor,
	reload,
	report,
}: {
	item: ThreadItem;
	account: string;
	writable: boolean;
	mentor: boolean;
	reload: () => void;
	report: () => void;
}) {
	const { t, i18n } = useTranslation("discussions");
	const { t: chat } = useTranslation("community");
	const id = item.question.id;
	const [pages, advance] = useState<string[]>([]);
	const [draft, set] = useState("");
	const [reply, choose] = useState<DiscussionPost>();
	const [editing, edit] = useState<DiscussionPost>();
	const [deleting, confirmDelete] = useState<DiscussionPost>();
	const [value, update] = useState("");
	const after = pages.at(-1);
	const answers = useRead(
		id + (after ?? ""),
		(signal) =>
			api.GET("/api/v1/threads/{id}/posts", {
				params: { path: { id }, query: { after } },
				signal,
			}),
		answersPage,
	);
	const change = useWrite(() => {
		edit(undefined);
		reload();
	});
	const answer = useWrite(() => {
		set("");
		choose(undefined);
		answers.reload();
	});
	function act(
		p: DiscussionPost,
		action: "resolve" | "reopen" | "verify" | "delete" | "edit",
	) {
		const payload = changePost.parse({
			revision: p.revision,
			action,
			...(action === "edit" ? { body: value } : {}),
		});
		void change.send(() =>
			api.PATCH("/api/v1/posts/{id}", {
				params: { path: { id: p.id } },
				body: payload,
				signal: AbortSignal.timeout(12000),
			}),
		);
	}
	const posts = [item.question, ...(answers.data?.items ?? [])];
	return (
		<>
			{posts.map((p) => {
				const own = p.author === account;
				const parent = posts.find((x) => x.id === p.reply);
				return (
					<article key={p.id} className="qa-post">
						{p.body === null ? (
							<small>{t("deleted")}</small>
						) : (
							<>
								<strong>{p.name}</strong>
								<small>
									{new Date(p.at).toLocaleString(i18n.language, {
										timeZone: "Africa/Lagos",
									})}{" "}
									WAT
								</small>
								{p.verified && (
									<span className="qa-check">
										<CheckCircle2 size={15} />
										{t("verified")}
									</span>
								)}
								{p.reply && (
									<blockquote>
										{parent?.body?.slice(0, 140) ?? chat("reply")}
									</blockquote>
								)}
								{editing?.id === p.id ? (
									<form
										className="qa-form"
										onSubmit={(e) => {
											e.preventDefault();
											act(p, "edit");
										}}
									>
										<textarea
											aria-label={t("change")}
											value={value}
											maxLength={2000}
											onChange={(e) => update(e.target.value)}
										/>
										<div className="qa-actions">
											<button
												type="submit"
												className="action"
												disabled={!value.trim() || change.busy}
											>
												{t("save")}
											</button>
											<button type="button" onClick={() => edit(undefined)}>
												{t("cancel")}
											</button>
										</div>
									</form>
								) : (
									<p>{p.body}</p>
								)}
								<div className="qa-actions">
									{writable && !item.resolved && item.question.body && (
										<>
											<button type="button" onClick={() => choose(p)}>
												{chat("reply")}
											</button>
											<button
												type="button"
												onClick={() =>
													set((old) =>
														`${old} @${p.name} `.trimStart().slice(0, 2000),
													)
												}
											>
												{chat("mention")}
											</button>
										</>
									)}
									{writable && own && (
										<>
											<button
												type="button"
												onClick={() => {
													edit(p);
													update(p.body ?? "");
												}}
											>
												{t("edit")}
											</button>
											<button
												type="button"
												disabled={change.busy}
												onClick={() => {
													confirmDelete(p);
												}}
											>
												{t("delete")}
											</button>
											{p.id === id && (
												<button
													type="button"
													disabled={change.busy}
													onClick={() =>
														act(p, item.resolved ? "reopen" : "resolve")
													}
												>
													{t(item.resolved ? "reopen" : "resolve")}
												</button>
											)}
										</>
									)}
									{mentor && !own && writable && p.id !== id && !p.verified && (
										<button
											type="button"
											disabled={change.busy}
											onClick={() => act(p, "verify")}
										>
											{t("verify")}
										</button>
									)}
									{!own && (
										<Report
											target={{ kind: "post", target: p.id }}
											refresh={report}
										/>
									)}
								</div>
							</>
						)}
					</article>
				);
			})}
			<Dialog
				open={!!deleting}
				onOpenChange={(v) => {
					if (!v) confirmDelete(undefined);
				}}
			>
				<DialogContent>
					<DialogTitle>{t("delete")}?</DialogTitle>
					<p>{deleting?.body?.slice(0, 140)}</p>
					<div className="qa-actions">
						<button type="button" onClick={() => confirmDelete(undefined)}>
							{t("cancel")}
						</button>
						<button
							type="button"
							className="action"
							onClick={() => {
								if (deleting) act(deleting, "delete");
								confirmDelete(undefined);
							}}
						>
							{t("delete")}
						</button>
					</div>
				</DialogContent>
			</Dialog>
			{change.error}
			{answers.state}
			<div className="qa-actions">
				{!!pages.length && (
					<button type="button" onClick={() => advance(pages.slice(0, -1))}>
						{chat("older")}
					</button>
				)}
				{answers.data?.next && (
					<button
						type="button"
						onClick={() => {
							const next = answers.data?.next;
							if (next) advance([...pages, next]);
						}}
					>
						{t("more")}
					</button>
				)}
			</div>
			{writable && !item.resolved && item.question.body && (
				<form
					className="qa-form"
					onSubmit={(e) => {
						e.preventDefault();
						void answer.send(() =>
							api.POST("/api/v1/threads/{id}/posts", {
								params: { path: { id } },
								body: {
									body: draft,
									reply: reply?.id ?? null,
									id: crypto.randomUUID(),
								},
								signal: AbortSignal.timeout(12000),
							}),
						);
					}}
				>
					{reply && (
						<div>
							{t("replyTo", { name: reply.name })}{" "}
							<button type="button" onClick={() => choose(undefined)}>
								{t("cancel")}
							</button>
						</div>
					)}
					<textarea
						required
						value={draft}
						placeholder={t("answer")}
						aria-label={t("answer")}
						maxLength={2000}
						onChange={(e) => set(e.target.value)}
					/>
					{answer.error}
					<button
						type="submit"
						className="action"
						disabled={answer.busy || !draft.trim()}
					>
						{t("answer")}
					</button>
				</form>
			)}
		</>
	);
}
