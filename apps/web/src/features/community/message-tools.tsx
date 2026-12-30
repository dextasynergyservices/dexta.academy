import {
	type ChatMessage,
	chatMessage,
	chatPage,
	type messageAction,
	reaction,
} from "@dexta/pkg-contracts";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
	FileText,
	ImageIcon,
	Pin,
	PinOff,
	Search,
	SmilePlus,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { Download } from "../discussions/sharing";
import { useRead } from "../teams/data";

type Action = ReturnType<typeof messageAction.parse>;
export function Actions({
	item,
	replace,
	writable,
}: {
	item: ChatMessage;
	replace: (m: ChatMessage) => void;
	writable: boolean;
}) {
	const { t } = useTranslation("community");
	const [open, set] = useState(false);
	const [state, status] = useState<"busy" | "error">();
	async function save(body: Action) {
		status("busy");
		try {
			const res = await api.POST("/api/v1/channels/{id}/message-actions", {
				params: { path: { id: item.channelId } },
				body,
				signal: AbortSignal.timeout(12000),
			});
			replace(chatMessage.parse(res.data));
			status(undefined);
			set(false);
		} catch {
			status("error");
		}
	}
	return (
		<>
			{writable && (
				<button
					type="button"
					title={t("react")}
					aria-label={t("react")}
					onClick={() => set(true)}
				>
					<SmilePlus size={17} />
				</button>
			)}
			<button
				type="button"
				title={t(item.pinned ? "unpin" : "pin")}
				aria-label={t(item.pinned ? "unpin" : "pin")}
				disabled={state === "busy"}
				onClick={() =>
					save({ kind: "pin", message: item.id, enabled: !item.pinned })
				}
			>
				{item.pinned ? <PinOff size={16} /> : <Pin size={16} />}
			</button>
			{!open && state === "error" && (
				<small role="alert">{t("actionFailed")}</small>
			)}
			<Dialog open={open} onOpenChange={set}>
				<DialogContent className="modal flow">
					<DialogTitle>{t("react")}</DialogTitle>
					<p className="reaction-quote">{item.body.slice(0, 120)}</p>
					<div className="reaction-options">
						{reaction.options.map((emoji) => (
							<button
								key={emoji}
								type="button"
								disabled={state === "busy"}
								aria-pressed={item.mine === emoji}
								onClick={() =>
									save({
										kind: "reaction",
										message: item.id,
										emoji: item.mine === emoji ? null : emoji,
									})
								}
							>
								{emoji}
							</button>
						))}
					</div>
					<small>{t("reactHint")}</small>
					{state === "error" && <p role="alert">{t("actionFailed")}</p>}
				</DialogContent>
			</Dialog>
		</>
	);
}
export function FilePreview({ item }: { item: ChatMessage }) {
	const { t } = useTranslation("community");
	const [src, load] = useState("");
	const [status, set] = useState<"busy" | "error">();
	const image =
		item.attachment &&
		["image/png", "image/jpeg", "image/webp"].includes(item.attachment.mime);
	return (
		<div className="message-file">
			{item.attachment && (
				<small>
					{image ? <ImageIcon size={15} /> : <FileText size={15} />}
					{item.attachment.mime} · {Math.ceil(item.attachment.bytes / 1024)} KiB
				</small>
			)}
			{image &&
				(src ? (
					<img
						alt={t("preview")}
						src={src}
						referrerPolicy="no-referrer"
						onError={() => {
							load("");
							set("error");
						}}
					/>
				) : (
					<button
						type="button"
						disabled={status === "busy"}
						onClick={async () => {
							set("busy");
							try {
								const r = await api.POST("/api/v1/messages/{id}/download", {
									params: { path: { id: item.id } },
									signal: AbortSignal.timeout(12000),
								});
								if (!r.data?.url.startsWith("https://")) throw Error();
								load(r.data.url);
								set(undefined);
							} catch {
								set("error");
							}
						}}
					>
						{t(
							status === "error"
								? "retry"
								: status === "busy"
									? "loading"
									: "preview",
						)}
					</button>
				))}
			<Download id={item.id} />
		</div>
	);
}
export function MessageBrowser({
	room,
	replace,
	writable,
}: {
	room: string;
	replace: (m: ChatMessage) => void;
	writable: boolean;
}) {
	const { t } = useTranslation("community");
	const message = useLocation({
		select: (l) => new URLSearchParams(l.hash).get("message") ?? undefined,
	});
	const navigate = useNavigate();
	const [choice, open] = useState<"find" | "pins">();
	const mode = message ? "linkedMessage" : choice;
	return (
		<>
			<button
				type="button"
				title={t("find")}
				aria-label={t("find")}
				onClick={() => open("find")}
			>
				<Search size={18} />
			</button>
			<button
				type="button"
				title={t("pins")}
				aria-label={t("pins")}
				onClick={() => open("pins")}
			>
				<Pin size={17} />
			</button>
			<Dialog
				open={!!mode}
				onOpenChange={(v) => {
					if (!v) {
						open(undefined);
						if (message)
							void navigate({
								to: ".",
								hash: `channel=${room}`,
								replace: true,
							});
					}
				}}
			>
				<DialogContent className="modal flow thread-search">
					<DialogTitle>{t(mode ?? "find")}</DialogTitle>
					{mode && (
						<Results
							message={message}
							room={room}
							pins={mode === "pins"}
							writable={writable}
							replace={replace}
						/>
					)}
				</DialogContent>
			</Dialog>
		</>
	);
}
function Results({
	message,
	room,
	pins,
	replace,
	writable,
}: {
	room: string;
	message?: string;
	pins: boolean;
	replace: (m: ChatMessage) => void;
	writable: boolean;
}) {
	const { t, i18n } = useTranslation("community");
	const [q, query] = useState("");
	const [cursors, page] = useState<number[]>([]);
	const cursor = cursors.at(-1)?.toString();
	const results = useRead(
		pins || q || message
			? JSON.stringify([room, q, cursor, pins, message])
			: "",
		(signal) =>
			api.GET("/api/v1/channels/{id}/messages", {
				params: {
					path: { id: room },
					query: {
						direction: "before",
						message,
						cursor,
						q: q || undefined,
						pins: pins ? "true" : undefined,
					},
				},
				signal,
				cache: "no-store",
			}),
		chatPage,
	);
	return (
		<>
			{!pins && !message && (
				<form
					className="thread-query"
					onSubmit={(e) => {
						e.preventDefault();
						page([]);
						query(String(new FormData(e.currentTarget).get("term")).trim());
						results.reload();
					}}
				>
					<input
						aria-label={t("find")}
						type="search"
						placeholder={t("find")}
						name="term"
						maxLength={100}
						required
					/>
					<button className="action" type="submit">
						{t("searchText")}
					</button>
				</form>
			)}
			{results.state}
			{results.data && (
				<>
					<div className="thread-results">
						{!results.data.items.length && (
							<p role="status">
								{t(message ? "denied" : pins ? "emptyPins" : "noResults")}
							</p>
						)}
						{results.data.items
							.slice()
							.reverse()
							.map((m) => (
								<article key={m.id}>
									<strong>{m.name}</strong>{" "}
									<small>
										{new Date(m.at).toLocaleString(i18n.language, {
											timeZone: "Africa/Lagos",
										})}{" "}
										WAT
									</small>
									<p>{m.body}</p>
									{m.file && <FilePreview item={m} />}
									<Actions
										item={m}
										writable={writable}
										replace={(value) => {
											replace(value);
											results.reload();
										}}
									/>
								</article>
							))}
					</div>
					<div className="between">
						{cursors.length > 0 && (
							<button type="button" onClick={() => page(cursors.slice(0, -1))}>
								{t("newer")}
							</button>
						)}
						{results.data.more && (
							<button
								type="button"
								onClick={() => {
									const first = results.data?.items[0];
									if (first) page([...cursors, first.cursor]);
								}}
							>
								{t("older")}
							</button>
						)}
					</div>
				</>
			)}
		</>
	);
}
