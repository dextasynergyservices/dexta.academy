import { Inject, Injectable } from "@nestjs/common";
import { DatabaseService } from "../../database.js";
import { enqueue, MailService } from "../mail/mail.module.js";
import { eligible, signals } from "./index.js";

@Injectable()
export class Delivery {
	private running = false;
	private stopped = false;
	private again = false;
	private timer?: NodeJS.Timeout;
	private failures = 0;
	constructor(
		@Inject(DatabaseService) private readonly storage: DatabaseService,
		@Inject(MailService) private readonly mail: MailService,
	) {}
	onModuleInit() {
		this.mail.notificationAllowed = async (key, email) => {
			const [, , , id] = key.split(":");
			const digest = key.startsWith("v1:notification:digest:");
			const result = await this.storage.db.pool.query(
				`select count(*)::int as total from notifications n join "user" u on u.id=n.recipient left join notification_preferences f on f.recipient=n.recipient where lower(u.email)=$2 and ${digest ? "n.recipient=$1 and f.digest and (n.created_at at time zone 'Africa/Lagos')::date=$3::date and n.read_at is null" : "n.id=$1 and (n.kind<>'feedback' or coalesce(f.feedback,true))"} and ${eligible}`,
				digest ? [id, email, key.split(":")[4]] : [id, email],
			);
			return Number(result.rows[0].total);
		};
		if (process.env.NODE_ENV !== "test") {
			signals.on("pending", this.wake);
			if (process.env.DATABASE_URL) this.wake();
		}
	}
	onModuleDestroy() {
		this.stopped = true;
		clearTimeout(this.timer);
		signals.off("pending", this.wake);
	}
	private wake = () => {
		if (this.stopped) return;
		if (this.running) {
			this.again = true;
			return;
		}
		clearTimeout(this.timer);
		this.running = true;
		void this.drain()
			.then((more) => {
				this.failures = 0;
				if (more) this.again = true;
			})
			.catch(() => {
				console.error("Notification dispatch unavailable");
				if (!this.stopped && this.failures++ < 8)
					this.timer = setTimeout(
						this.wake,
						Math.min(300000, 1000 * 2 ** this.failures) + Math.random() * 500,
					).unref();
			})
			.finally(() => {
				this.running = false;
				if (this.again) {
					this.again = false;
					this.wake();
				}
			});
	};
	async drain() {
		const rows = await this.storage.db.transaction(async (tx) => {
			const batch =
				await tx.query(`select n.id,n.recipient,n.kind,n.role,u.email,p.preferred_locale locale,coalesce(f.feedback,true) feedback,f.digest,${eligible} allowed,
to_char(n.created_at at time zone 'Africa/Lagos','YYYY-MM-DD') as digest_day,
(date_trunc('day',n.created_at at time zone 'Africa/Lagos')+interval '1 day') at time zone 'Africa/Lagos' daily
from notifications n join "user" u on u.id=n.recipient join profiles p on p.user_id=u.id left join notification_preferences f on f.recipient=u.id where n.dispatched_at is null order by n.created_at,n.id limit 40 for update of n skip locked`);
			for (const n of batch.rows) {
				if (!n.allowed) continue;
				const path =
					n.role === "learner" ? "/app/home" : `/admin/${n.role}/overview`;
				const link =
					(process.env.WEB_ORIGIN || "http://localhost:5173") +
					path +
					"#notifications";
				const kind =
					n.kind === "release" || n.kind === "workshop"
						? "critical"
						: n.kind === "due"
							? "deadline"
							: n.kind === "feedback" && n.feedback
								? "feedback"
								: null;
				if (kind)
					await enqueue(
						tx,
						kind,
						n.email,
						link,
						`notification:item:${n.id}`,
						n.locale ?? "en",
					);
				if (n.digest)
					await enqueue(
						tx,
						"digest",
						n.email,
						link,
						`notification:digest:${n.recipient}:${n.digest_day}`,
						n.locale ?? "en",
						n.daily,
					);
			}
			if (batch.rows.length)
				await tx.query(
					"update notifications set dispatched_at=now() where id=any($1::uuid[])",
					[batch.rows.map((x) => x.id)],
				);
			return batch.rows;
		});
		for (const recipient of new Set(
			rows.filter((x) => x.allowed).map((x) => x.recipient),
		))
			signals.emit("notification.created", recipient);
		if (rows.length) this.mail.wake();
		return rows.length === 40;
	}
}
