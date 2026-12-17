import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import ts from "typescript";

const graph = new Map<string, string[]>();
const feature = (file: string) =>
	file.match(/^apps\/api\/src\/modules\/([^/]+)\//)?.[1];
for (const root of ["apps/api/src", "apps/web/src", "packages/contracts/src"]) {
	for (const name of readdirSync(root, { recursive: true, encoding: "utf8" })) {
		if (!/\.tsx?$/.test(name) || /\.(test|spec)\.tsx?$/.test(name)) continue;
		const file = `${root}/${name.replaceAll("\\", "/")}`;
		const imports = ts.preProcessFile(
			readFileSync(file, "utf8"),
			true,
			true,
		).importedFiles;
		const edges: string[] = [];
		for (const { fileName: specifier } of imports) {
			const target = specifier.startsWith(".")
				? posix.normalize(posix.join(posix.dirname(file), specifier))
				: specifier.startsWith("@/")
					? `${root}/${specifier.slice(2)}`
					: specifier;
			const reject = () => {
				throw Error(`Dependency boundary: ${file} -> ${specifier}`);
			};
			if (
				root !== "apps/api/src" &&
				/^(apps\/api\/|packages\/(db|email)\/|@dexta\/(pkg-db|pkg-email|app-api)\b|node:|@nestjs\/)/.test(
					target,
				)
			)
				reject();
			if (
				root === "packages/contracts/src" &&
				/^(apps\/|@dexta\/)/.test(target)
			)
				reject();
			if (/^@dexta\/pkg-[^/]+\//.test(target)) reject();
			if (root === "apps/api/src") {
				if (
					feature(target) &&
					feature(target) !== feature(file) &&
					!/\/(index|[^/]+\.module)(\.js)?$/.test(target)
				)
					reject();
				if (
					file.endsWith(".controller.ts") &&
					/\.repository\b|pkg-db|drizzle-orm/.test(target)
				)
					reject();
				if (
					file.endsWith(".repository.ts") &&
					/\.(controller|service)\b/.test(target)
				)
					reject();
				edges.push(target.replace(/\.js$/, ""));
			}
		}
		graph.set(file.replace(/\.tsx?$/, ""), edges);
	}
}
const active = new Set<string>();
const visited = new Set<string>();
function visit(file: string) {
	if (active.has(file))
		throw Error(`Circular dependency: ${[...active, file].join(" -> ")}`);
	if (visited.has(file)) return;
	active.add(file);
	for (const child of graph.get(file) ?? []) visit(child);
	active.delete(file);
	visited.add(file);
}
for (const file of graph.keys()) visit(file);
console.log("Checked module boundaries in", graph.size, "files");
