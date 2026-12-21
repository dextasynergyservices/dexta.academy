import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "@dexta/pkg-db";
import { renderMail } from "@dexta/pkg-email";
import { openLink } from "../dist/modules/mail/mail.module.js";
const recipient = process.argv[2];
const url = new URL(process.env.DATABASE_URL);
if (
	process.env.NODE_ENV !== "development" ||
	!["localhost", "127.0.0.1"].includes(url.hostname) ||
	url.search ||
	!/^\/dexta(_test)?$/.test(url.pathname) ||
	!/^[-+.\w]+@example\.invalid$/.test(recipient) ||
	process.env.RESEND_API_KEY
)
	throw Error(
		"Requires local development, synthetic recipient and disabled Resend",
	);
const db = connect(url.href);
try {
	const {
		rows: [mail],
	} = await db.pool.query(
		"select * from email_outbox where status='pending' and recipient=$1 order by created_at desc limit 1",
		[recipient],
	);
	if (!mail) throw Error("No pending synthetic message");
	const link = openLink(mail.sealed);
	if (!["localhost", "127.0.0.1"].includes(new URL(link).hostname))
		throw Error("Local links only");
	const { html } = await renderMail(
		mail.kind,
		process.argv[3] === "fr" ? "fr" : mail.locale,
		link,
		true,
	);
	const file = join(await mkdtemp(join(tmpdir(), "dexta-")), "preview.html");
	await writeFile(file, html, { mode: 0o600, flag: "wx" });
	console.log("Private preview. Delete after use.", file);
} finally {
	await db.pool.end();
}
