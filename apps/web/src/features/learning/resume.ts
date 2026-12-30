import type { Pathway } from "@dexta/pkg-contracts";

type Lesson = Pathway["lessons"][number];
const key = (data: Pathway) => `study:${data.enrollment}:${data.version}`;
export function rememberLesson(data: Pathway, id: string) {
	try {
		sessionStorage.setItem(key(data), id);
	} catch {}
}
export function resumeLesson(data: Pathway, lessons: Lesson[], review = false) {
	let last: string | null = null;
	try {
		last = sessionStorage.getItem(key(data));
	} catch {}
	const available = lessons.filter((l) => !l.locked);
	const open = new Set(
		data.activities.filter((x) => x.status === "open").map((x) => x.lesson),
	);
	const pending = available.filter(
		(l) => open.has(l.id) && !l.complete && l.checkState !== "review",
	);
	return (
		pending.find((l) => l.id === last) ??
		pending[0] ??
		available.find(
			(l) => open.has(l.id) && !l.complete && l.checkState === "review",
		) ??
		(review ? available[0] : undefined)
	);
}
