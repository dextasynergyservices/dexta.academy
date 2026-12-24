import * as c from "@dexta/pkg-contracts";
import { afterCommit, type Transaction } from "@dexta/pkg-db";
import {
	Body,
	ConflictException,
	Controller,
	Get,
	Inject,
	Module,
	NotFoundException,
	Param,
	ParseUUIDPipe,
	Post,
	Query,
	Req,
} from "@nestjs/common";
import { ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { input, operation } from "../../operation.js";
import { Channels, CommunityModule } from "../community/community.module.js";
import { type Actor, IdentityModule } from "../identity/identity.module.js";
import { MailModule } from "../mail/mail.module.js";
import { Delivery } from "./delivery.js";
import { eligible, signals } from "./index.js";
import { NotificationGateway } from "./live.js";

const scope = "authenticated recipient with current active grants";
const allowed = `n.recipient=$1 and ($2::boolean or n.role='learner') and ${eligible}`;
const args = (user: Actor) => [user.id, !!user.staffAuthorized];
const fields = "revision,mention,reply,team,feedback,digest";
async function unread(tx: Transaction, user: Actor) {
	return c.alertCount.parse(
		(
			await tx.query(
				`select count(*)::int unread from notifications n where ${allowed} and n.read_at is null`,
				args(user),
			)
		).rows[0],
	);
}
function changed(tx: Transaction, id: string) {
	afterCommit(tx, () => signals.emit("notification.updated", id));
}
@ApiTags("Notifications")
@Controller("notifications")
class Notifications {
	constructor(@Inject(Channels) private readonly access: Channels) {}
	@Get("count")
	@operation(
		"notificationCount",
		"Reconcile the current unread badge after connection or change",
		scope,
		c.alertCount,
		undefined,
		false,
		true,
	)
	count(@Req() req: Request) {
		return this.access.run(req, unread);
	}
	@Get()
	@ApiQuery({
		name: "size",
		enum: ["10", "20", "50"],
		required: false,
		description: "Rows per page. Omit for the default batch.",
	})
	@ApiQuery({ name: "before", required: false, format: "uuid", type: String })
	@ApiQuery({ name: "filter", required: false, enum: ["all", "unread"] })
	@operation(
		"notificationInbox",
		"Newest summaries and preferences, exclusive recipient cursor",
		scope,
		c.inboxPage,
		undefined,
		false,
		true,
	)
	list(@Req() req: Request, @Query() query: unknown) {
		const q = input(c.inboxQuery, query);
		return this.access.run(req, async (tx, user) => {
			const size = Number(q.size ?? 20);
			const { rows } = await tx.query(
				`select n.id,n.kind,n.created_at,n.read_at is not null as read from notifications n where ${allowed}
and (not $3::boolean or n.read_at is null) and ($4::uuid is null or (n.created_at,n.id)<(select created_at,id from notifications where recipient=$1 and id=$4))
order by n.created_at desc,n.id desc limit $5`,
				[...args(user), q.filter === "unread", q.before ?? null, size + 1],
			);
			const preferences = (
				await tx.query(
					"select " +
						fields +
						" from notification_preferences where recipient=$1",
					[user.id],
				)
			).rows[0] ?? {
				revision: 0,
				mention: true,
				reply: true,
				team: true,
				feedback: true,
				digest: false,
			};
			const deliveryFailed =
				user.staffAuthorized && user.grants.some((g) => g.role === "admin")
					? !!(
							await tx.query(
								"select 1 from email_outbox where status='failed' limit 1",
							)
						).rowCount
					: undefined;
			return c.inboxPage.parse({
				deliveryFailed,
				...(await unread(tx, user)),
				items: rows.slice(0, size).map((x) => ({
					id: x.id,
					kind: x.kind,
					created: x.created_at.toISOString(),
					read: x.read,
				})),
				next: rows.length > size ? rows[size - 1].id : null,
				preferences,
			});
		});
	}
	@Post("read")
	@operation(
		"readNotifications",
		"Mark one alert or all through a displayed cursor read, safe to replay",
		scope,
		c.alertCount,
		c.readAlerts,
	)
	read(@Req() req: Request, @Body() body: unknown) {
		const d = input(c.readAlerts, body);
		return this.access.run(req, async (tx, user) => {
			const result = await tx.query(
				`update notifications n set read_at=now() where ${allowed} and n.read_at is null and ${"id" in d ? "n.id=$3" : "(n.created_at,n.id)<=(select created_at,id from notifications where recipient=$1 and id=$3)"}`,
				[...args(user), "id" in d ? d.id : d.through],
			);
			if (result.rowCount) changed(tx, user.id);
			return unread(tx, user);
		});
	}
	@Post("preferences")
	@operation(
		"saveNotificationPreferences",
		"Save optional channels with expected revision. Critical alerts remain enabled",
		scope,
		c.alertPreferences,
		c.alertPreferences,
	)
	save(@Req() req: Request, @Body() body: unknown) {
		const d = input(c.alertPreferences, body);
		return this.access.run(req, async (tx, user) => {
			const sql =
				d.revision === 0
					? "insert into notification_preferences(recipient,mention,reply,team,feedback,digest) values($1,$2,$3,$4,$5,$6) on conflict do nothing"
					: "update notification_preferences set revision=revision+1,mention=$2,reply=$3,team=$4,feedback=$5,digest=$6 where recipient=$1 and revision=$7";
			const { rows } = await tx.query(`${sql} returning ${fields}`, [
				user.id,
				d.mention,
				d.reply,
				d.team,
				d.feedback,
				d.digest,
				...(d.revision ? [d.revision] : []),
			]);
			if (!rows.length) throw new ConflictException();
			changed(tx, user.id);
			return c.alertPreferences.parse(rows[0]);
		});
	}
	@Get(":id/destination")
	@operation(
		"notificationDestination",
		"Recheck membership before returning an allowlisted workspace destination",
		scope,
		c.alertLink,
		undefined,
		true,
		true,
	)
	open(@Req() req: Request, @Param("id", ParseUUIDPipe) id: string) {
		return this.access.run(req, async (tx, user) => {
			const [n] = (
				await tx.query(
					`select n.kind,n.role,n.room,n.event_key from notifications n where ${allowed} and n.id=$3`,
					[...args(user), id],
				)
			).rows;
			if (!n) throw new NotFoundException();
			if (n.room && n.kind !== "team")
				await this.access.authorize(tx, user, n.room);
			const page = n.event_key.startsWith("v1:project:")
				? "projects"
				: n.kind === "team"
					? n.role === "learner"
						? "projects"
						: "teams"
					: n.room
						? "community"
						: n.kind === "feedback" || n.kind === "result"
							? "profile"
							: "learn";
			return c.alertLink.parse({
				role: n.role,
				page,
				room: page === "community" ? n.room : null,
			});
		});
	}
}
@Module({
	imports: [CommunityModule, IdentityModule, MailModule],
	controllers: [Notifications],
	providers: [Delivery, NotificationGateway],
})
export class NotificationsModule {}
