import type { Activity } from "@dexta/pkg-contracts";
type Window = Pick<Activity, "opens" | "due" | "closes" | "late">;
export function validWindow(w: Omit<Window, "late">) {
	const [start, due, end] = [w.opens, w.due, w.closes].map(Date.parse);
	return start <= due && due <= end && start < end;
}
export function statusAt(
	w: Window,
	now: number,
	published: boolean,
	closed: boolean,
): Activity["status"] {
	if (!published) return "draft";
	if (
		closed ||
		now >= Date.parse(w.closes) ||
		(w.late === "deny" && now > Date.parse(w.due))
	)
		return "closed";
	return now < Date.parse(w.opens) ? "scheduled" : "open";
}
