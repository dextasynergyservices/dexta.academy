import { generateKeyPairSync } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { githubRepository } from "./github.js";
afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});
it("limits the token to the mapped repository and checks the submitted SHA without following redirects", async () => {
	const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	vi.stubEnv(
		"GITHUB_APP_PRIVATE_KEY",
		privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
	);
	vi.stubEnv("GITHUB_APP_CLIENT_ID", "synthetic");
	const sha = "a".repeat(40);
	const fake = vi
		.fn()
		.mockResolvedValueOnce(Response.json({ token: "test" }))
		.mockResolvedValueOnce(Response.json({ id: 2, full_name: "Academy/Demo" }))
		.mockResolvedValueOnce(new Response(sha))
		.mockResolvedValueOnce(Response.json({ token: "test" }))
		.mockResolvedValueOnce(Response.json({ id: 3, full_name: "Academy/Demo" }));
	vi.stubGlobal("fetch", fake);
	const binding = {
		installation: "1",
		repository: "2",
		fullName: "academy/demo",
	};
	expect(await githubRepository(binding, [sha, sha])).toEqual(new Set([sha]));
	expect(JSON.parse(fake.mock.calls[0][1].body)).toEqual({
		repository_ids: [2],
		permissions: { contents: "read" },
	});
	expect(fake.mock.calls[2][0]).toBe(
		`https://api.github.com/repos/academy/demo/commits/${sha}`,
	);
	expect(fake.mock.calls[2][1].redirect).toBe("error");
	await expect(githubRepository(binding, [sha])).rejects.toThrow();
	expect(fake).toHaveBeenCalledTimes(5);
});
