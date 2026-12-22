import { type Definition, type Item, objective } from "@dexta/pkg-contracts";
export function validAnswer(q: Item, value: string) {
	if (!value.trim()) return false;
	if (objective(q)) {
		const ids = value.split(",");
		return (
			(q.type === "multiple" || ids.length === 1) &&
			new Set(ids).size === ids.length &&
			ids.every((i) => /^\d$/.test(i) && Number(i) < q.choices.length)
		);
	}
	if (["coding", "design", "external"].includes(q.type)) {
		if (!URL.canParse(value)) return false;
		const url = new URL(value);
		return url.protocol === "https:" && !url.username && !url.password;
	}
	return true;
}
export function score(
	items: Item[],
	answers: Record<string, string>,
	keys: Definition["keys"],
) {
	let earned = 0;
	for (const q of items.filter(objective)) {
		const key = keys.find((k) => k.id === q.id);
		if (!key) throw Error("Missing scoring key");
		const selected = answers[q.id].split(",").map(Number);
		if (
			selected.length === key.correct.length &&
			key.correct.every((i) => selected.includes(i))
		)
			earned += q.points;
	}
	return earned;
}
