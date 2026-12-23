import type { IncomingMessage } from "node:http";
import { Inject } from "@nestjs/common";
import { WebSocketGateway } from "@nestjs/websockets";
import { WebSocket } from "ws";
import { SessionService } from "../identity/identity.module.js";
import { signals } from "./index.js";

@WebSocketGateway({ path: "/api/v1/notifications/live" })
export class NotificationGateway {
	private clients = new Map<
		WebSocket,
		{ id: string; req: IncomingMessage; alive: boolean; timer: NodeJS.Timeout }
	>();
	private timer?: NodeJS.Timeout;
	constructor(
		@Inject(SessionService) private readonly sessions: SessionService,
	) {}
	private created = (id: string) => this.notify(id, "notification.created");
	private updated = (id: string) => this.notify(id, "notification.updated");
	onModuleInit() {
		signals.on("notification.created", this.created);
		signals.on("notification.updated", this.updated);
		this.timer = setInterval(() => {
			for (const [ws, p] of this.clients) {
				if (!p.alive) ws.terminate();
				else {
					p.alive = false;
					ws.ping();
				}
			}
		}, 30000).unref();
	}
	onModuleDestroy() {
		signals.off("notification.created", this.created);
		signals.off("notification.updated", this.updated);
		clearInterval(this.timer);
		for (const ws of this.clients.keys()) ws.terminate();
	}
	async handleConnection(ws: WebSocket, req: IncomingMessage) {
		ws.on("error", () => ws.terminate());
		ws.on("message", () => ws.close(1008));
		try {
			let expiry = Date.now() + 2147483647;
			const { id } = await this.sessions.current(req, undefined, (t) => {
				expiry = t;
			});
			if (ws.readyState !== WebSocket.OPEN) return;
			const peer = {
				id,
				req,
				alive: true,
				timer: setTimeout(
					() => ws.close(4003),
					Math.min(2147483647, Math.max(1, expiry - Date.now())),
				),
			};
			this.clients.set(ws, peer);
			ws.on("pong", () => {
				peer.alive = true;
			});
			ws.once("close", () => {
				clearTimeout(peer.timer);
				this.clients.delete(ws);
			});
			ws.send(JSON.stringify({ v: 1, event: "notification.ready" }));
		} catch {
			ws.close(4003);
		}
	}
	private notify(id: string, event: string) {
		for (const [ws, peer] of this.clients) {
			if (id !== peer.id) continue;
			void this.sessions.current(peer.req).then(
				(user) => {
					if (user.id !== id) return ws.close(4003);
					if (ws.readyState === WebSocket.OPEN)
						ws.send(JSON.stringify({ v: 1, event }));
				},
				() => ws.close(4003),
			);
		}
	}
}
