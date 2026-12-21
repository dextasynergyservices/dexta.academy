import { usePrompt } from "@/components/ui/prompt";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
export function Connectivity() {
	const { t } = useTranslation();
	const { ask, prompt } = usePrompt();
	const [offline, change] = useState(!navigator.onLine);
	const [waiting, update] = useState<ServiceWorker>();
	useEffect(() => {
		function network() {
			change(!navigator.onLine);
		}
		window.addEventListener("offline", network);
		window.addEventListener("online", network);
		let alive = true;
		let registration: ServiceWorkerRegistration | undefined;
		function inspect() {
			if (alive && registration?.waiting && navigator.serviceWorker.controller)
				update(registration.waiting);
		}
		function installing() {
			registration?.installing?.addEventListener("statechange", inspect);
		}
		if ("serviceWorker" in navigator)
			void navigator.serviceWorker.ready.then((r) => {
				if (!alive) return;
				registration = r;
				inspect();
				installing();
				r.addEventListener("updatefound", installing);
			});
		return () => {
			alive = false;
			registration?.removeEventListener("updatefound", installing);
			window.removeEventListener("offline", network);
			window.removeEventListener("online", network);
		};
	}, []);
	return (
		<>
			{prompt}
			{offline && (
				<output className="notice">
					{t("offline")} · {t("offlineHint")}
				</output>
			)}
			{waiting && (
				<button
					type="button"
					className="notice"
					onClick={async () => {
						if (!(await ask(t("updateHint")))) return;
						navigator.serviceWorker.addEventListener(
							"controllerchange",
							() => location.reload(),
							{ once: true },
						);
						waiting.postMessage({ type: "SKIP_WAITING" });
					}}
				>
					{t("update")}
				</button>
			)}
		</>
	);
}
