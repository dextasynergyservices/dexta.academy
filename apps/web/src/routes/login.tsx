import { createFileRoute } from "@tanstack/react-router";
import { Entry } from "@/features/shell/entry";
export const Route = createFileRoute("/login")({
	component: () => <Entry title="login" />,
});
