import type { Pathway } from "@dexta/pkg-contracts";
export function completion(data: Pathway) {
	const releases = new Map(data.activities.map((a) => [a.lesson, a]));
	const required = data.lessons.filter((l) => releases.get(l.id)?.required);
	const done = required.filter((l) => l.complete).length;
	const percent = required.length
		? Math.round((done / required.length) * 100)
		: null;
	return { releases, required, done, percent };
}
