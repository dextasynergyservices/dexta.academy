import { sign } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import { z } from "zod";

type Binding = { installation: string; repository: string; fullName: string };
const encode = (value: object) =>
	Buffer.from(JSON.stringify(value)).toString("base64url");
function jwt() {
	const key = process.env.GITHUB_APP_PRIVATE_KEY?.replaceAll("\\n", "\n");
	const iss = process.env.GITHUB_APP_CLIENT_ID;
	if (!key || !iss) throw new ServiceUnavailableException();
	const now = Math.floor(Date.now() / 1000);
	const body =
		encode({ alg: "RS256", typ: "JWT" }) +
		"." +
		encode({ iat: now - 60, exp: now + 480, iss });
	return (
		body +
		"." +
		sign("RSA-SHA256", Buffer.from(body), key).toString("base64url")
	);
}
export async function githubRepository(binding: Binding, commits: string[]) {
	const { installation, repository, fullName } = binding;
	const signal = AbortSignal.timeout(8500);
	const request = async (
		path: string,
		auth: string,
		body?: string,
		accept = "application/vnd.github+json",
	) => {
		const result = await fetch(`https://api.github.com/${path}`, {
			method: body ? "POST" : "GET",
			body,
			redirect: "error",
			signal,
			headers: {
				Authorization: `Bearer ${auth}`,
				Accept: accept,
				"User-Agent": "DEXTA-Academy",
				"Content-Type": "application/json",
				"X-GitHub-Api-Version": "2022-11-28",
			},
		});
		if (!result.ok && result.status !== 404)
			throw new ServiceUnavailableException();
		return result;
	};
	try {
		const tokenResponse = await request(
			`app/installations/${installation}/access_tokens`,
			jwt(),
			JSON.stringify({
				repository_ids: [Number(repository)],
				permissions: { contents: "read" },
			}),
		);
		const { token } = z
			.object({ token: z.string().min(1) })
			.parse(await tokenResponse.json());
		const repo = await request(`repos/${fullName}`, token);
		const details = z
			.object({ id: z.number().int(), full_name: z.string() })
			.parse(await repo.json());
		if (
			String(details.id) !== repository ||
			details.full_name.toLowerCase() !== fullName
		)
			throw new ServiceUnavailableException();
		const verified = new Set<string>();
		for (const sha of new Set(commits)) {
			if (!/^[0-9a-f]{40}$/.test(sha)) continue;
			const check = await request(
				`repos/${fullName}/commits/${sha}`,
				token,
				undefined,
				"application/vnd.github.sha",
			);
			if (check.ok && (await check.text()).trim() === sha) verified.add(sha);
		}
		return verified;
	} catch {
		throw new ServiceUnavailableException();
	}
}
