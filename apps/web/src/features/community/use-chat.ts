import {
	type ChatMessage,
	type ChatRequest,
	chatEvent,
	chatPage,
	type SendChat,
} from "@dexta/pkg-contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, apiOrigin } from "@/lib/api";

type State =
	"connecting" | "online" | "reconnecting" | "offline" | "denied" | "failed";
type Pending = SendChat & { status: "pending" | "error" | "limited" };
type Draft = { file?: string; body: string; reply: ChatMessage | null };
export type Memory = {
	drafts: Map<string, Draft>;
	outbox: Map<string, Pending[]>;
};
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
	const byId = new Map(current.map((x) => [x.id, x]));
	for (const x of incoming) byId.set(x.id, x);
	return [...byId.values()].sort((a, b) => a.cursor - b.cursor);
}
export function useChat(
	id: string,
	account: string,
	memory: Memory,
	removed: () => void,
	refresh: () => void,
) {
	const invalidate = useRef(refresh);
	useEffect(() => {
		invalidate.current = refresh;
	}, [refresh]);
	const [connection, set] = useState<State>("connecting");
	const [items, show] = useState<ChatMessage[]>([]);
	const [draft, edit] = useState<Draft>(
		() => memory.drafts.get(id) ?? { body: "", reply: null },
	);
	const [outbox, update] = useState<Pending[]>(
		() => memory.outbox.get(id) ?? [],
	);
	const [more, older] = useState(false);
	const [loading, wait] = useState(false);
	const [failure, fail] = useState(false);
	const [attempt, retry] = useState(0);
	const socket = useRef<WebSocket | null>(null);
	const cursor = useRef<number | null>(null);
	const sending = useRef(new Map<string, ReturnType<typeof setTimeout>>());
	const pending = useCallback(
		(fn: (old: Pending[]) => Pending[]) => {
			const next = fn(memory.outbox.get(id) ?? []);
			memory.outbox.set(id, next);
			update(next);
		},
		[memory, id],
	);
	const change = (value: Draft) => {
		memory.drafts.set(id, value);
		edit(value);
	};
	const accept = useCallback(
		(messages: ChatMessage[]) => {
			show((old) => mergeMessages(old, messages));
			const mine = new Set(
				messages
					.filter((m) => m.author === account)
					.map((m) => m.clientMessageId),
			);
			if (mine.size) {
				for (const key of mine) {
					clearTimeout(sending.current.get(key));
					sending.current.delete(key);
				}
				pending((old) => old.filter((x) => !mine.has(x.clientMessageId)));
			}
		},
		[account, pending],
	);
	const deny = useCallback(() => {
		set("denied");
		show([]);
		edit({ body: "", reply: null });
		update([]);
		memory.drafts.delete(id);
		memory.outbox.delete(id);
		removed();
	}, [id, memory, removed]);
	const page = useCallback(
		async (
			direction: "before" | "after",
			position?: number,
			signal?: AbortSignal,
		) => {
			const r = await api.GET("/api/v1/channels/{id}/messages", {
				params: {
					path: { id },
					query: { direction, cursor: position?.toString() },
				},
				signal: AbortSignal.any([
					AbortSignal.timeout(12000),
					...(signal ? [signal] : []),
				]),
			});
			if ([401, 403, 404].includes(r.response.status))
				throw new Error("denied");
			return chatPage.parse(r.data);
		},
		[id],
	);
	useEffect(() => {
		if (attempt) set("connecting");
		let disposed = false,
			paused = false,
			backoff = 0;
		let reconnect: ReturnType<typeof setTimeout> | undefined;
		const timers = sending.current;
		function close() {
			const ws = socket.current;
			socket.current = null;
			ws?.close();
			for (const timer of timers.values()) clearTimeout(timer);
			timers.clear();
			pending((list) =>
				list.map((x) =>
					x.status === "pending" ? { ...x, status: "error" } : x,
				),
			);
		}
		function lost() {
			close();
			clearTimeout(reconnect);
			if (disposed || paused) return;
			if (!navigator.onLine) {
				set("offline");
				return;
			}
			set("reconnecting");
			reconnect = setTimeout(
				connect,
				Math.min(30000, 600 * 2 ** backoff++) * (0.75 + Math.random() / 2),
			);
		}
		function revoke() {
			paused = true;
			close();
			deny();
		}
		function connect() {
			if (disposed || paused) return;
			clearTimeout(reconnect);
			if (!navigator.onLine) {
				lost();
				return;
			}
			const ws = new WebSocket(
				`${apiOrigin.replace(/^http/, "ws")}/api/v1/chat`,
			);
			socket.current = ws;
			const current = () => !disposed && socket.current === ws;
			let syncing = false;
			const queued: ChatMessage[] = [];
			const timeout = setTimeout(() => {
				if (current()) ws.close();
			}, 12000);
			ws.onopen = () =>
				ws.send(
					JSON.stringify({
						event: "subscribe",
						channelId: id,
						v: 1,
					} satisfies ChatRequest),
				);
			ws.onclose = (e) => {
				clearTimeout(timeout);
				if (!current()) return;
				if (e.code === 4010) {
					paused = true;
					close();
					cursor.current = null;
					show([]);
					const saved = memory.drafts.get(id);
					if (saved) memory.drafts.set(id, { ...saved, reply: null });
					invalidate.current();
					return;
				}
				if (e.code === 4003) {
					revoke();
					return;
				}
				if (backoff >= 6) {
					paused = true;
					close();
					set("failed");
					return;
				}
				lost();
			};
			async function sync() {
				if (syncing) return;
				syncing = true;
				try {
					const batch: ChatMessage[] = [];
					let pos = cursor.current;
					do {
						const first = pos === null;
						const part = await page(
							first ? "before" : "after",
							pos ?? undefined,
						);
						if (!current()) return;
						if (first) older(part.more);
						batch.push(...part.items);
						pos = part.items.at(-1)?.cursor ?? pos ?? 0;
						if (first || !part.more) break;
					} while (current());
					if (!current()) return;
					queued.sort((a, b) => a.cursor - b.cursor);
					for (const msg of queued) {
						if (msg.cursor > pos + 1) {
							ws.close();
							return;
						}
						pos = Math.max(pos, msg.cursor);
					}
					cursor.current = pos;
					accept([...batch, ...queued.splice(0)]);
					set("online");
					backoff = 0;
				} catch (e) {
					if (!current()) return;
					if (e instanceof Error && e.message === "denied") revoke();
					else ws.close();
				} finally {
					syncing = false;
				}
			}
			ws.onmessage = (e) => {
				if (!current()) return;
				let value: unknown;
				try {
					value = JSON.parse(e.data);
				} catch {
					ws.close();
					return;
				}
				const result = chatEvent.safeParse(value);
				if (!result.success || result.data.channelId !== id) return;
				const data = result.data;
				if (data.event === "subscribed") {
					clearTimeout(timeout);
					void sync();
					return;
				}
				if (data.event === "error") {
					if (data.code === "denied") {
						revoke();
						return;
					}
					const key = data.clientMessageId;
					if (key) {
						clearTimeout(timers.get(key));
						timers.delete(key);
						pending((old) =>
							old.map((x) =>
								x.clientMessageId === key
									? {
											...x,
											status: data.code === "limited" ? "limited" : "error",
										}
									: x,
							),
						);
					}
					return;
				}
				if (data.event === "reactions.changed") {
					show((old) =>
						old.map((m) =>
							m.id === data.messageId && !m.hidden
								? { ...m, reactions: data.reactions }
								: m,
						),
					);
					return;
				}
				if (data.event !== "ack" && data.event !== "message.created") return;
				const msg = data.message;
				if (
					syncing ||
					cursor.current === null ||
					msg.cursor > cursor.current + 1
				) {
					queued.push(msg);
					void sync();
					return;
				}
				cursor.current = Math.max(cursor.current, msg.cursor);
				accept([msg]);
			};
		}
		function online() {
			if (!socket.current) connect();
		}
		connect();
		window.addEventListener("online", online);
		window.addEventListener("offline", lost);
		return () => {
			disposed = true;
			clearTimeout(reconnect);
			close();
			window.removeEventListener("online", online);
			window.removeEventListener("offline", lost);
		};
	}, [memory, id, attempt, accept, deny, page, pending]);
	async function earlier() {
		if (loading || !items.length) return;
		wait(true);
		fail(false);
		try {
			const result = await page("before", items[0].cursor);
			if (!socket.current) return;
			accept(result.items);
			older(result.more);
		} catch (e) {
			if (e instanceof Error && e.message === "denied") deny();
			else fail(true);
		} finally {
			wait(false);
		}
	}
	function send(data?: SendChat) {
		if (
			connection !== "online" ||
			socket.current?.readyState !== WebSocket.OPEN
		)
			return;
		const msg = data
			? {
					body: data.body,
					file: data.file,
					reply: data.reply,
					clientMessageId: data.clientMessageId,
				}
			: {
					body: draft.body.trim(),
					file: draft.file,
					reply: draft.reply?.id ?? null,
					clientMessageId: crypto.randomUUID(),
				};
		if (!msg.body || sending.current.has(msg.clientMessageId)) return;
		pending((old) => [
			...old.filter((x) => x.clientMessageId !== msg.clientMessageId),
			{ ...msg, status: "pending" },
		]);
		socket.current.send(
			JSON.stringify({
				v: 1,
				event: "message.send",
				channelId: id,
				data: msg,
			} satisfies ChatRequest),
		);
		sending.current.set(
			msg.clientMessageId,
			setTimeout(() => {
				sending.current.delete(msg.clientMessageId);
				pending((old) =>
					old.map((x) =>
						x.clientMessageId === msg.clientMessageId
							? { ...x, status: "error" }
							: x,
					),
				);
			}, 12000),
		);
		if (!data) change({ body: "", reply: null });
	}
	return {
		connection,
		replace: (message: ChatMessage) =>
			show((old) =>
				old.map((m) => (m.id === message.id && !m.hidden ? message : m)),
			),
		items,
		draft,
		change,
		outbox,
		more,
		loading,
		failure,
		earlier,
		send,
		retry: () => retry((x) => x + 1),
		dismiss: (key: string) =>
			pending((old) => old.filter((x) => x.clientMessageId !== key)),
	};
}
