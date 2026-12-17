import { createFileRoute } from "@tanstack/react-router";
import { Entry } from "@/features/shell/entry";
export const Route = createFileRoute("/reset")({
	component: () => <Entry title="reset" />,
});
