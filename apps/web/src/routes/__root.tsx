import { Connectivity } from "@/features/shell/connectivity";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { Suspense } from "react";
import { Loading } from "@/features/shell/states";
export const Route = createRootRoute({
	component: () => (
		<Suspense fallback={<Loading />}>
			<Connectivity />
			<Outlet />
		</Suspense>
	),
});
