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
	return (
		available.find((l) => l.id === last && !l.complete) ??
		available.find((l) => !l.complete) ??
		(review ? available[0] : undefined)
	);
}
