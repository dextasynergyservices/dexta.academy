import { createFileRoute, redirect } from "@tanstack/react-router";
const previewMode =
	import.meta.env.DEV && import.meta.env.VITE_WORKSPACE_PREVIEW === "true";
export const Route = createFileRoute("/")({
	beforeLoad() {
		throw redirect({
			href: previewMode ? "/app/home" : "/login",
			replace: true,
		});
	},
});
