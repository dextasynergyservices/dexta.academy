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
// Call before switching accounts or invalidating enrollment permissions.
export async function purgeDrafts() {
	await (await store()).clear("reflections");
}
