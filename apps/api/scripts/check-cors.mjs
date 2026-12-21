// Simulate a browser preflight without reading credentials or transferring an object.
const {
	R2_ACCOUNT_ID: account,
	R2_BUCKET: bucket,
	WEB_ORIGIN: origin,
} = process.env;
if (
	!/^[a-f0-9]{32}$/.test(account) ||
	!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
	!origin ||
	new URL(origin).origin !== origin
)
	throw Error("Check R2 account, bucket and WEB_ORIGIN");
const headers = ["content-type", "if-none-match", "x-amz-meta-sha256"];
async function preflight(site) {
	const response = await fetch(
		`https://${account}.r2.cloudflarestorage.com/${bucket}/private/cors-check`,
		{
			method: "OPTIONS",
			redirect: "error",
			signal: AbortSignal.timeout(10000),
			headers: {
				Origin: site,
				"Access-Control-Request-Method": "PUT",
				"Access-Control-Request-Headers": headers.join(", "),
			},
		},
	);
	await response.body?.cancel();
	const allowed = response.headers.get("access-control-allow-origin");
	const values = (name) =>
		(response.headers.get(`access-control-allow-${name}`) ?? "")
			.toLowerCase()
			.split(",")
			.map((v) => v.trim());
	if (site !== origin) return allowed !== site && allowed !== "*";
	return (
		response.ok &&
		allowed === origin &&
		values("methods").includes("put") &&
		headers.every((h) => values("headers").includes(h))
	);
}
try {
	const expected = await preflight(origin);
	const rejected = await preflight("https://untrusted.invalid");
	console.log({
		configuredOriginAllowed: expected,
		untrustedOriginDenied: rejected,
	});
	if (!expected || !rejected) process.exitCode = 1;
} catch {
	console.error(
		"R2 preflight unavailable. Check network connectivity and endpoint settings.",
	);
	process.exitCode = 2;
}
