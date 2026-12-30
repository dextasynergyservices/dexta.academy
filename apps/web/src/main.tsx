import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DiscardDialog } from "./components/ui/discard";
import { Loading, Problem } from "./features/shell/states";
import i18n, { initialized } from "./i18n";
import { watchAppearance } from "./lib/appearance";
import { routeTree } from "./routeTree.gen";
import "./index.css";

const router = createRouter({
	routeTree,
	defaultPendingComponent: Loading,
	defaultPendingMs: 150,
	defaultPendingMinMs: 0,
	scrollRestoration: true,
	defaultNotFoundComponent: () => <Problem state="notFound" />,
	defaultErrorComponent: ({ reset }) => <Problem state="error" retry={reset} />,
	defaultOnCatch: (error) => {
		if (import.meta.env.VITE_SENTRY_DSN)
			void import("./lib/monitoring").then((m) => m.report(error));
	},
});
declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}

import { watchViewport } from "./lib/mobile";

async function start() {
	watchViewport();
	if (import.meta.env.VITE_SENTRY_DSN)
		await import("./lib/monitoring").then((m) => m.initialize());
	watchAppearance();
	await initialized;
	const root = document.getElementById("root");
	if (!root) throw Error("Root element missing");
	createRoot(root, {
		onUncaughtError: (error) => {
			if (import.meta.env.VITE_SENTRY_DSN)
				void import("./lib/monitoring").then((m) => m.report(error));
			root.textContent = i18n.t("error");
			const retry = document.createElement("button");
			retry.textContent = i18n.t("retry");
			retry.onclick = () => location.reload();
			root.append(retry);
		},
	}).render(
		<StrictMode>
			<RouterProvider router={router} />
			<DiscardDialog />
		</StrictMode>,
	);
}
void start();
