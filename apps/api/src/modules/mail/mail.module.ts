import {
	createCipheriv,
	createDecipheriv,
	hkdfSync,
	randomBytes,
} from "node:crypto";
import type { Transaction } from "@dexta/pkg-db";
import { type MailKind, renderMail } from "@dexta/pkg-email";
import {
	Controller,
	HttpCode,
	Inject,
	Injectable,
	Module,
	Post,
	type RawBodyRequest,
	Req,
	ServiceUnavailableException,
	UnauthorizedException,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { Request } from "express";
import { Resend } from "resend";
import { DatabaseService } from "../../database.js";

function cipherKey() {
	const secret = process.env.BETTER_AUTH_SECRET;
	if (!secret || secret.length < 32) throw new ServiceUnavailableException();
	return Buffer.from(hkdfSync("sha256", secret, "dexta", "outbox:v1", 32));
}
function seal(link: string) {
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", cipherKey(), iv);
	const data = Buffer.concat([cipher.update(link, "utf8"), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}
export function openLink(value: string) {
	const bytes = Buffer.from(value, "base64url");
	const cipher = createDecipheriv(
		"aes-256-gcm",
		cipherKey(),
		bytes.subarray(0, 12),
	);
	cipher.setAuthTag(bytes.subarray(12, 28));
	return Buffer.concat([
		cipher.update(bytes.subarray(28)),
		cipher.final(),
	]).toString("utf8");
}
export async function enqueue(
	tx: Transaction,
	kind: MailKind,
	email: string,
	link: string,
	event: string,
	locale = "en",
	nextAt?: Date,
) {
	if (
		new URL(link).origin !== (process.env.WEB_ORIGIN || "http://localhost:5173")
	)
		throw new Error("Invalid email destination");
	await tx.query(
		"insert into email_outbox(kind,recipient,sealed,event_key,locale,next_at) values($1,$2,$3,$4,$5,coalesce($6,now())) on conflict(event_key) do nothing",
		[
			kind,
			email.toLowerCase(),
			seal(link),
			`v1:${event}`,
			locale,
			nextAt ?? null,
		],
	);
}
@Injectable()
export class MailService {
	private draining = false;
	notificationAllowed?: (event: string, email: string) => Promise<number>;
	private stopped = false;
	private again = false;
	private timer?: NodeJS.Timeout;
	onModuleDestroy() {
		this.stopped = true;
		clearTimeout(this.timer);
	}
	onApplicationBootstrap() {
		this.wake();
	}
	wake() {
		if (
			this.stopped ||
			process.env.NODE_ENV === "test" ||
			!process.env.RESEND_API_KEY ||
			!process.env.RESEND_FROM
		)
			return;
		if (this.draining) {
			this.again = true;
			return;
		}
		clearTimeout(this.timer);
		this.draining = true;
		void this.drain()
			.then(async () => {
				const {
					rows: [row],
				} = await this.storage.db.pool.query(
					"select extract(epoch from (min(next_at)-now())) as delay from email_outbox where status='pending'",
				);
				if (!this.stopped && row.delay !== null)
					this.timer = setTimeout(
						() => this.wake(),
						Math.max(1000, Number(row.delay) * 1000),
					).unref();
			})
			.catch(() => console.error("Outbox dispatch unavailable"))
			.finally(() => {
				this.draining = false;
				if (this.again) {
					this.again = false;
					this.wake();
				}
			});
	}
	async drain() {
		await this.storage.db.pool.query(
			"update email_outbox set status='failed' where status='pending' and attempts>=8 and next_at<=now()",
		);
		for (let count = 0; count < 100; count++)
			if (!(await this.dispatch())) break;
	}
	constructor(
		@Inject(DatabaseService) private readonly storage: DatabaseService,
	) {}
	private get client() {
		if (!process.env.RESEND_API_KEY) throw new ServiceUnavailableException();
		return new Resend(process.env.RESEND_API_KEY);
	}
	async deliver(
		recipient: string,
		kind: MailKind,
		locale: string,
		link: string,
		id: string,
		digestCount?: number,
	) {
		if (recipient.endsWith("@example.invalid")) return `sink-${id}`;
		const message = await renderMail(kind, locale, link, false, digestCount);
		if (!process.env.RESEND_FROM) throw new ServiceUnavailableException();
		const { data, error } = await this.client.emails.send(
			{ from: process.env.RESEND_FROM, to: recipient, ...message },
			{ idempotencyKey: id, signal: AbortSignal.timeout(6000) },
		);
		if (error || !data) throw new Error("Delivery unavailable");
		return data.id;
	}
	async dispatch(syntheticOnly = false) {
		const { pool } = this.storage.db;
		const {
			rows: [row],
		} = await pool.query(
			`update email_outbox set attempts=attempts+1,next_at=now()+interval '5 minutes' where id=(select id from email_outbox where status='pending' and next_at<=now() and attempts<8 and (not $1::boolean or recipient like '%@example.invalid') order by next_at for update skip locked limit 1) returning *`,
			[syntheticOnly],
		);
		if (!row) return false;
		try {
			const visible = row.event_key.startsWith("v1:notification:")
				? await this.notificationAllowed?.(row.event_key, row.recipient)
				: 1;
			if (
				!visible ||
				(
					await pool.query("select 1 from email_suppressions where email=$1", [
						row.recipient,
					])
				).rowCount
			) {
				await pool.query(
					"update email_outbox set status='suppressed',sealed=null where id=$1",
					[row.id],
				);
				return true;
			}
			// Freeze the digest for provider retries with the same delivery key.
			if (row.kind === "digest" && row.digest_count == null) {
				row.digest_count = (
					await pool.query(
						"update email_outbox set digest_count=coalesce(digest_count,$2) where id=$1 returning digest_count",
						[row.id, visible],
					)
				).rows[0].digest_count;
			}
			const provider = await this.deliver(
				row.recipient,
				row.kind,
				row.locale,
				openLink(row.sealed),
				row.id,
				row.digest_count ?? undefined,
			);
			await pool.query(
				"update email_outbox set status='sent',provider_id=$2,sealed=null where id=$1",
				[row.id, provider],
			);
		} catch {
			await pool.query(
				"update email_outbox set status=case when attempts>=8 then 'failed' else 'pending' end,next_at=now()+$2*interval '1 second' where id=$1 and status='pending'",
				[
					row.id,
					Math.min(3600, 30 * 2 ** row.attempts) +
						Math.floor(Math.random() * 15),
				],
			);
		}
		return true;
	}
	async webhook(
		payload: string,
		headers: { id: string; timestamp: string; signature: string },
	) {
		const webhookSecret = process.env.RESEND_WEBHOOK_SECRET;
		if (!webhookSecret) throw new ServiceUnavailableException();
		let event: ReturnType<Resend["webhooks"]["verify"]>;
		try {
			event = this.client.webhooks.verify({ payload, headers, webhookSecret });
		} catch {
			throw new UnauthorizedException();
		}
		if (
			event.type !== "email.bounced" &&
			event.type !== "email.complained" &&
			event.type !== "email.failed" &&
			event.type !== "email.delivered" &&
			event.type !== "email.suppressed"
		)
			return;
		const providerId = event.data.email_id;
		if (
			!providerId ||
			typeof providerId !== "string" ||
			providerId.length > 200
		)
			throw new UnauthorizedException();
		await this.storage.db.transaction(async (tx) => {
			const added = await tx.query(
				"insert into email_deliveries(event_id,provider_id,kind) values($1,$2,$3) on conflict do nothing",
				[headers.id, providerId, event.type],
			);
			if (added.rowCount && event.type === "email.failed")
				await tx.query(
					"update email_outbox set status='failed' where provider_id=$1 and status='sent'",
					[providerId],
				);
			if (
				added.rowCount &&
				["email.bounced", "email.complained", "email.suppressed"].includes(
					event.type,
				)
			)
				await tx.query(
					"insert into email_suppressions(email) select lower(recipient) from email_outbox where provider_id=$1 on conflict do nothing",
					[providerId],
				);
		});
	}
}
@ApiExcludeController()
@Controller("api/webhooks")
class DeliveryController {
	constructor(@Inject(MailService) private readonly mail: MailService) {}
	@Post("resend")
	@HttpCode(204)
	receive(@Req() req: RawBodyRequest<Request>) {
		if (!req.rawBody) throw new UnauthorizedException();
		return this.mail.webhook(req.rawBody.toString(), {
			id: req.get("svix-id") ?? "",
			timestamp: req.get("svix-timestamp") ?? "",
			signature: req.get("svix-signature") ?? "",
		});
	}
}
@Module({
	controllers: [DeliveryController],
	providers: [MailService],
	exports: [MailService],
})
export class MailModule {}
