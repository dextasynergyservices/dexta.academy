import { alertCount, alertEvent, type InboxPage } from "@dexta/pkg-contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, apiOrigin } from "@/lib/api";
export function useNotifications() {
	const [summary, show] = useState<Pick<InboxPage, "badges" | "unread">>();
	const [connected, connect] = useState(false);
	const [version, bump] = useState(0);
	const request = useRef<AbortController | null>(null);
	const refresh = useCallback(() => {
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		bump((x) => x + 1);
		void api
			.GET("/api/v1/notifications/count", {
				signal: AbortSignal.any([
					controller.signal,
					AbortSignal.timeout(10000),
				]),
			})
			.then((r) => {
				if (!controller.signal.aborted) show(alertCount.safeParse(r.data).data);
			})
			.catch(() => {
				if (!controller.signal.aborted) show(undefined);
			});
	}, []);
	useEffect(() => {
		let socket: WebSocket | undefined,
			timer: ReturnType<typeof setTimeout>,
			tries = 0,
			disposed = false;
		function stop() {
			clearTimeout(timer);
			socket?.close();
			socket = undefined;
			connect(false);
		}
		function start() {
			if (disposed || !navigator.onLine || socket) return;
			clearTimeout(timer);
			const ws = new WebSocket(
				`${apiOrigin.replace(/^http/, "ws")}/api/v1/notifications/live`,
			);
			socket = ws;
			ws.onmessage = (e) => {
				if (socket !== ws) return;
				try {
					const data = alertEvent.parse(JSON.parse(e.data));
					if (data.event === "notification.ready") {
						connect(true);
						tries = 0;
					}
					refresh();
				} catch {
					ws.close();
				}
			};
			ws.onclose = (e) => {
				if (socket !== ws || disposed) return;
				stop();
				if (e.code === 4003) {
					show(undefined);
					bump((x) => x + 1);
					return;
				}
				if (navigator.onLine)
					timer = setTimeout(
						start,
						Math.min(60000, 1000 * 2 ** tries++) * (0.75 + Math.random() / 2),
					);
			};
		}
		function visible() {
			if (document.visibilityState === "visible") {
				start();
				refresh();
			}
		}
		refresh();
		start();
		window.addEventListener("online", visible);
		window.addEventListener("offline", stop);
		document.addEventListener("visibilitychange", visible);
		return () => {
			disposed = true;
			request.current?.abort();
			stop();
			window.removeEventListener("online", visible);
			window.removeEventListener("offline", stop);
			document.removeEventListener("visibilitychange", visible);
		};
	}, [refresh]);
	return {
		count: summary?.unread,
		badges: summary?.badges,
		connected,
		version,
		refresh,
	};
}
