import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/features/shell/workspace";
export const Route = createFileRoute("/app/$page")({ component: Learner });
function Learner() {
	return <Workspace workspace="learner" page={Route.useParams().page} />;
}
