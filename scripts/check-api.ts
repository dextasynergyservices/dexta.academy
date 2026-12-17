import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const artifacts = [
	"docs/api/openapi.json",
	"packages/contracts/src/openapi.gen.ts",
];
const run = (command: string, ...args: string[]) =>
	execFileSync(command, args, { stdio: "inherit" });

// A clean checkout must include both files. Git diff alone ignores untracked output.
if (process.env.GITHUB_ACTIONS === "true") {
	run("git", "ls-files", "--error-unmatch", "--", ...artifacts);
}
const before = artifacts.map((file) =>
	existsSync(file)
		? readFileSync(file, "utf8").replaceAll("\r\n", "\n")
		: undefined,
);
run("bun", "run", "api:generate");
run("git", "diff", "--exit-code", "--", ...artifacts);
for (const [i, file] of artifacts.entries()) {
	if (before[i] !== readFileSync(file, "utf8").replaceAll("\r\n", "\n")) {
		throw Error(
			`Regenerated ${file}. Review and stage both generated artifacts.`,
		);
	}
}
run("bun", "run", "api:lint");
