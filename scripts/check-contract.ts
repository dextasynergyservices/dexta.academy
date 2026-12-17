import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
type Operation = {
	operationId: string;
	responses: Record<string, unknown>;
	[key: string]: unknown;
};
type Spec = { paths: Record<string, Record<string, Operation>> };
const path = "docs/api/openapi.json";
const current: Spec = JSON.parse(readFileSync(path, "utf8"));
const ids = new Set<string>();
for (const operations of Object.values(current.paths)) {
	for (const [method, op] of Object.entries(operations)) {
		if (!/^(get|post|put|patch|delete|options|head|trace)$/.test(method))
			continue;
		if (
			!op.operationId ||
			ids.has(op.operationId) ||
			!Object.keys(op.responses).some((status) => /^2\d\d$/.test(status)) ||
			!op.summary ||
			!op.description ||
			!op["x-resource-scope"] ||
			!Array.isArray(op["x-side-effects"]) ||
			!Array.isArray(op["x-required-permissions"]) ||
			typeof op["x-human-confirmation"] !== "boolean"
		)
			throw new Error(`Invalid contract: ${op.operationId}`);
		ids.add(op.operationId);
	}
}
if (!ids.size) throw new Error("Missing API operations");
console.log(ids.size, "documented operations");

function baseline() {
	const { BASE_SHA, CONTRACT_BASE, GITHUB_EVENT_NAME } = process.env;
	if (!BASE_SHA) {
		if (GITHUB_EVENT_NAME === "pull_request")
			throw Error("Missing PR base SHA");
		return CONTRACT_BASE ? readFileSync(CONTRACT_BASE, "utf8") : undefined;
	}
	if (!/^[0-9a-f]{40}$/i.test(BASE_SHA)) throw Error("Invalid base commit SHA");
	// A missing commit fails ls-tree. An empty result means this PR introduces the spec.
	const files = execFileSync(
		"git",
		["ls-tree", "--name-only", `${BASE_SHA}^{commit}`, "--", path],
		{ encoding: "utf8" },
	);
	if (!files.trim()) {
		console.log(
			"First OpenAPI contract on this branch. No previous version to compare.",
		);
		return;
	}
	return execFileSync("git", ["show", `${BASE_SHA}:${path}`], {
		encoding: "utf8",
		maxBuffer: 32 * 1024 * 1024,
	});
}

const base = baseline();
if (base !== undefined) {
	const previous: Spec = JSON.parse(base);
	// Preserve client identifiers and DEXTA policy metadata beyond OpenAPI wire compatibility.
	for (const [route, ops] of Object.entries(previous.paths)) {
		for (const [method, op] of Object.entries(ops)) {
			if (!op.operationId) continue;
			const next = current.paths[route]?.[method];
			if (!next) throw Error(`Removed operation: ${op.operationId}`);
			for (const key of [
				"operationId",
				"x-required-permissions",
				"x-resource-scope",
				"x-human-confirmation",
				"x-idempotency",
				"x-dexta-risk",
				"x-side-effects",
			]) {
				if (!isDeepStrictEqual(op[key], next[key]))
					throw Error(`Review ${key} change for ${op.operationId}`);
			}
		}
	}
	execFileSync(
		"bun",
		[
			"x",
			"--no-install",
			"oasdiff",
			"breaking",
			"-",
			path,
			"--allow-external-refs=false",
			"--fail-on",
			"ERR",
		],
		{ input: base, stdio: ["pipe", "inherit", "inherit"] },
	);
}
