import type { IncomingMessage } from "node:http";
import {
	type ChatEvent,
	type ChatMessage,
	chatRequest,
} from "@dexta/pkg-contracts";
import { HttpException, type INestApplication, Inject } from "@nestjs/common";
import { WsAdapter } from "@nestjs/platform-ws";
import { WebSocketGateway } from "@nestjs/websockets";
import { type VerifyClientCallbackAsync, WebSocket } from "ws";
import { SessionService } from "../identity/identity.module.js";
import { Messages } from "./messages.js";

const expires = new WeakMap<IncomingMessage, number>();

export class CommunityAdapter extends WsAdapter {
	constructor(
		private readonly host: INestApplication,
		private readonly origin: string,
	) {
		super(host);
	}
	override create(port: number, options?: Parameters<WsAdapter["create"]>[1]) {
		const verifyClient: VerifyClientCallbackAsync = ({ req }, done) => {
			if (
				req.headers.origin !== this.origin ||
				(req.url !== "/api/v1/chat" && req.url !== "/api/v1/notifications/live")
			)
				return done(false, 403);
			void this.host
				.get(SessionService)
				.current(req, undefined, (time) => expires.set(req, time))
				.then(
					() => done(true),
					() => done(false, 401),
				);
		};
		return super.create(port, {
			...options,
			verifyClient,
			perMessageDeflate: false,
			maxPayload: 16384,
		});
	}
	// The gateway validates the complete versioned envelope, including binary flags.
	override bindMessageHandlers() {}
}
type Peer = {
	req: IncomingMessage;
	room?: string;
	count: number;
	start: number;
	alive: boolean;
	busy: boolean;
	expiry?: ReturnType<typeof setTimeout>;
};
function send(ws: WebSocket, data: ChatEvent) {
	if (ws.readyState !== WebSocket.OPEN) return;
	if (ws.bufferedAmount > 128000) return ws.close(1013);
	ws.send(JSON.stringify(data));
}
@WebSocketGateway({ path: "/api/v1/chat" })
export class ChatGateway {
	private readonly peers = new Map<WebSocket, Peer>();
	private timer?: ReturnType<typeof setInterval>;
	constructor(@Inject(Messages) private readonly messages: Messages) {}
	handleConnection(ws: WebSocket, req: IncomingMessage) {
		const peer: Peer = {
			req,
			count: 0,
			start: Date.now(),
			alive: true,
			busy: false,
		};
		this.peers.set(ws, peer);
		const until = expires.get(req);
		if (until)
			peer.expiry = setTimeout(
				() => ws.close(4003),
				Math.max(0, Math.min(2147483647, until - Date.now())),
			);
		ws.on("error", () => ws.terminate());
		this.timer ??= setInterval(() => {
			for (const [socket, p] of this.peers) {
				if (!p.alive || (!p.room && Date.now() - p.start > 15000)) {
					socket.terminate();
					continue;
				}
				p.alive = false;
				socket.ping();
			}
		}, 30000);
		ws.on("pong", () => {
			peer.alive = true;
		});
		ws.on("message", (data, binary) => {
			if (binary || !Buffer.isBuffer(data)) return ws.close(1003);
			if (Date.now() - peer.start > 10000) {
				peer.start = Date.now();
				peer.count = 0;
			}
			if (++peer.count > 30) return ws.close(1008);
			void this.receive(ws, peer, data);
		});
	}
	handleDisconnect(ws: WebSocket) {
		clearTimeout(this.peers.get(ws)?.expiry);
		this.peers.delete(ws);
		if (!this.peers.size) {
			clearInterval(this.timer);
			this.timer = undefined;
		}
	}
	onModuleDestroy() {
		clearInterval(this.timer);
		for (const [ws, p] of this.peers) {
			clearTimeout(p.expiry);
			ws.terminate();
		}
	}
	private async receive(ws: WebSocket, peer: Peer, raw: Buffer) {
		let value: unknown;
		try {
			value = JSON.parse(raw.toString());
		} catch {
			return ws.close(1007);
		}
		const parsed = chatRequest.safeParse(value);
		if (!parsed.success) return ws.close(1008);
		const d = parsed.data;
		const channelId = d.channelId;
		const error = (code: "denied" | "invalid" | "retry" | "limited") =>
			send(ws, {
				v: 1,
				event: "error",
				channelId,
				code,
				...(d.event === "message.send"
					? { clientMessageId: d.data.clientMessageId }
					: {}),
			});
		if (peer.busy) return error("retry");
		peer.busy = true;
		try {
			if (d.event === "unsubscribe") {
				peer.room = undefined;
				return send(ws, { v: 1, event: "unsubscribed", channelId });
			}
			if (d.event === "subscribe") {
				const cursor = await this.messages.subscribe(peer.req, channelId);
				peer.room = channelId;
				return send(ws, { v: 1, event: "subscribed", channelId, cursor });
			}
			if (peer.room !== channelId) return error("denied");
			const { message, created } = await this.messages.send(
				peer.req,
				channelId,
				d.data,
			);
			send(ws, { v: 1, event: "ack", message, channelId });
			if (created) this.broadcast(message, ws);
		} catch (e) {
			const status = e instanceof HttpException ? e.getStatus() : 500;
			if ([401, 403, 404].includes(status)) {
				error("denied");
				ws.close(4003);
			} else
				error(status === 429 ? "limited" : status >= 500 ? "retry" : "invalid");
		} finally {
			peer.busy = false;
		}
	}
	broadcast(message: ChatMessage, except?: WebSocket) {
		for (const [ws, peer] of this.peers)
			if (ws !== except && peer.room === message.channelId)
				void this.check(ws, peer, message);
	}
	reactions(message: ChatMessage) {
		for (const [ws, peer] of this.peers)
			if (peer.room === message.channelId)
				void this.check(ws, peer, message, true);
	}
	revalidate() {
		for (const [ws, peer] of this.peers)
			if (peer.room) void this.check(ws, peer);
	}
	invalidate(id: string) {
		for (const [ws, p] of this.peers) if (p.room === id) ws.close(4010);
	}
	private async check(
		ws: WebSocket,
		peer: Peer,
		message?: ChatMessage,
		countsOnly = false,
	) {
		const channelId = peer.room;
		if (!channelId) return;
		try {
			await this.messages.subscribe(peer.req, channelId);
			if (peer.room === channelId && message)
				send(
					ws,
					countsOnly
						? {
								v: 1,
								event: "reactions.changed",
								channelId,
								messageId: message.id,
								reactions: message.reactions ?? [],
							}
						: { v: 1, event: "message.created", message, channelId },
				);
		} catch (e) {
			if (peer.room === channelId)
				ws.close(
					e instanceof HttpException && e.getStatus() < 500 ? 4003 : 1013,
				);
		}
	}
}
