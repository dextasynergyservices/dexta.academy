import { fileTypeFromBuffer } from "file-type";
import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
const handle = await open(process.argv[2], "r");
try {
	const stat = await handle.stat();
	if (!stat.isFile() || stat.size < 1 || stat.size > 25000000)
		throw Error("Invalid file size");
	const bytes = Buffer.alloc(stat.size);
	let offset = 0;
	while (offset < bytes.length) {
		const { bytesRead } = await handle.read(
			bytes,
			offset,
			bytes.length - offset,
		);
		if (!bytesRead) throw Error("Incomplete read");
		offset += bytesRead;
	}
	const type = await fileTypeFromBuffer(bytes);
	console.log({
		bytes: bytes.length,
		mime: type?.mime ?? "unknown",
		sha256: createHash("sha256").update(bytes).digest("hex"),
	});
} finally {
	await handle.close();
}
