import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/features/shell/workspace";
export const Route = createFileRoute("/admin/$role/$page")({
	component: Staff,
});
function Staff() {
	return (
		<Workspace
			workspace={Route.useParams().role}
			page={Route.useParams().page}
		/>
	);
}
