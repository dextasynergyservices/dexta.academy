import type {
	CohortAction,
	CohortFields,
	CohortDetail,
} from "@dexta/pkg-contracts";
export function validPlan(data: CohortFields) {
	const days = (Date.parse(data.end) - Date.parse(data.start)) / 86400000 + 1;
	return (
		days >= 1 &&
		data.offerings.length ===
			new Set(data.offerings.map((o) => o.trackId)).size &&
		data.offerings.every(
			(o) =>
				o.capacity <= data.capacity &&
				o.mentors.length === new Set(o.mentors).size,
		) &&
		data.calendar.every((event) => event.day <= days)
	);
}
export function transition(state: CohortDetail["state"], action: CohortAction) {
	switch (action) {
		case "schedule":
			return state === "draft" ? "scheduled" : null;
		case "activate":
			return state === "scheduled" ? "active" : null;
		case "complete":
			return state === "active" ? "completed" : null;
		case "archive":
			return state === "completed" ? "archived" : null;
		case "cancel":
			return state === "draft" || state === "scheduled" || state === "active"
				? "cancelled"
				: null;
	}
}
