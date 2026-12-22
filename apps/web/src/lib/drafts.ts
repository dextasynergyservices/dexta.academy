import { openDB } from "idb";

type Scope = { account: string; enrollment: string; version: string };
type Draft = { text: string; updatedAt: number };
function connect() {
	return openDB("academy-safe-drafts", 1, {
		upgrade(db) {
			db.createObjectStore("reflections");
		},
		blocking() {
			void connection?.then((db) => db.close());
			connection = undefined;
		},
		terminated() {
			connection = undefined;
		},
	});
}
let connection: ReturnType<typeof connect> | undefined;
function store(): ReturnType<typeof connect> {
	connection ??= connect().catch((error) => {
		connection = undefined;
		throw error;
	});
	return connection;
}
export function reflections(scope: Scope) {
	const key = [scope.account, scope.enrollment, scope.version];
	if (!key.every(Boolean)) throw new Error("Invalid draft scope");
	return {
		async get(): Promise<Draft | undefined> {
			return (await store()).get("reflections", key);
		},
		async put(text: string) {
			const updatedAt = Date.now();
			await (await store()).put("reflections", { text, updatedAt }, key);
			return updatedAt;
		},
		async clear() {
			await (await store()).delete("reflections", key);
		},
	};
}
export async function reconcileProgress(
	account: string,
	paths: { id: string; version: string }[],
) {
	const tx = (await store()).transaction("reflections", "readwrite");
	const drafts = tx.objectStore("reflections");
	let discarded = false;
	for (const key of await drafts.getAllKeys()) {
		if (!Array.isArray(key)) continue;
		if (key[0] !== account) await drafts.delete(key);
		else if (
			(String(key[2]).startsWith("attempt:") &&
				!paths.some(
					(p) =>
						p.id === key[1] &&
						String(key[2]).startsWith(`attempt:${p.version}:`),
				)) ||
			(String(key[2]).startsWith("progress:") &&
				!paths.some(
					(p) => p.id === key[1] && `progress:${p.version}` === key[2],
				))
		) {
			await drafts.delete(key);
			discarded = true;
		}
	}
	await tx.done;
	return discarded;
}
// Call before switching accounts or invalidating enrollment permissions.
export async function purgeDrafts() {
	await (await store()).clear("reflections");
}
