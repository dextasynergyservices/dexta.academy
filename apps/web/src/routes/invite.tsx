import { createFileRoute } from "@tanstack/react-router";
import { Entry } from "@/features/shell/entry";
export const Route = createFileRoute("/invite")({
	component: () => <Entry title="invite" />,
});
