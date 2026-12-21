// Explicit, manual check. No listing or deletion of existing objects.
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { R2 } from "../dist/modules/files/r2.js";
if (process.argv[2] !== "--synthetic-object")
	throw Error("Explicit synthetic object flag required");
const key = `private/diagnostic-${randomUUID()}`;
const client = new R2();
const body = await readFile(
	new URL("../../web/public/academy-192.png", import.meta.url),
);
const checksum = createHash("sha256").update(body).digest("hex");
const headers = {
	"Content-Type": "image/png",
	"If-None-Match": "*",
	"x-amz-meta-sha256": checksum,
};
const send = (url, options = {}) =>
	fetch(url, {
		...options,
		redirect: "error",
		signal: AbortSignal.timeout(15000),
	});
let created = false;
let stage = "signing";
function verify(pass) {
	if (!pass) throw Error();
	console.log(stage, "passed");
}
try {
	const put = await client.put(key, "image/png", body.length, checksum);
	stage = "signed PUT";
	const upload = await send(put, { method: "PUT", body, headers });
	created = upload.ok;
	console.log("Upload status", upload.status);
	verify(created);
	stage = "metadata";
	const head = await client.head(key);
	verify(
		head.ContentLength === body.length &&
			head.ContentType === "image/png" &&
			head.Metadata?.sha256 === checksum,
	);
	stage = "overwrite prevention";
	const repeat = await send(put, { method: "PUT", body, headers });
	verify(repeat.status === 412);
	stage = "private access";
	const get = await client.get(key);
	const anonymous = new URL(get);
	anonymous.search = "";
	const denied = await send(anonymous);
	const detail = await denied.text();
	// The R2 S3 endpoint also rejects unsigned requests as InvalidArgument.
	verify(
		[401, 403].includes(denied.status) ||
			(denied.status === 400 &&
				detail.includes("<Code>InvalidArgument</Code>") &&
				/authorization|signature|credential/i.test(detail)),
	);
	stage = "signed GET and content integrity";
	const result = await send(get);
	verify(
		result.ok &&
			result.headers.get("content-disposition")?.includes("attachment") &&
			Buffer.from(await result.arrayBuffer()).equals(body),
	);
	stage = "signed GET expiration";
	await delay(65000);
	const expired = await send(get);
	console.log("Expired GET status", expired.status);
	verify(
		[401, 403].includes(expired.status) && /expir/i.test(await expired.text()),
	);
} catch {
	console.error(stage, "failed");
	process.exitCode = 1;
} finally {
	if (created) {
		try {
			await client.remove(key);
			const gone = await client.head(key).then(
				() => false,
				(e) => e?.$metadata?.httpStatusCode === 404,
			);
			if (gone) console.log("Synthetic object deleted and absence verified");
			else {
				console.error("Could not confirm deletion of", key);
				process.exitCode = 1;
			}
		} catch {
			console.error("Check cleanup of", key);
			process.exitCode = 1;
		}
	}
	client.onModuleDestroy();
}
