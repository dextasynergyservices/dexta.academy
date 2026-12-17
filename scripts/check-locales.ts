import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
function dictionary(path: string) {
	const data: Record<string, unknown> = JSON.parse(readFileSync(path, "utf8"));
	const signature: Record<string, string> = {};
	for (const key of Object.keys(data).sort()) {
		const value = data[key];
		if (typeof value !== "string" || !value.trim())
			throw Error(`Invalid translation ${path} ${key}`);
		signature[key] = (value.match(/{{[^}]+}}/g) ?? []).sort().join();
	}
	return JSON.stringify(signature);
}
for (const root of ["apps/web/src", "packages/email/src"]) {
	const folders = readdirSync(root, {
		recursive: true,
		encoding: "utf8",
	}).filter((item) => item.endsWith("locales"));
	if (!folders.length) throw Error(`Missing dictionaries in ${root}`);
	for (const folder of folders) {
		const base = join(root, folder);
		const en = dictionary(join(base, "en.json"));
		for (const file of new Set([
			"fr.json",
			...readdirSync(base).filter((f) => f.endsWith(".json")),
		])) {
			if (en !== dictionary(join(base, file)))
				throw Error(`Mismatched keys or placeholders: ${join(base, file)}`);
		}
		console.log("Verified", base);
	}
}
