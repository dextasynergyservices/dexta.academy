import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
	BadRequestException,
	Controller,
	HttpCode,
	Inject,
	Post,
	type RawBodyRequest,
	Req,
	ServiceUnavailableException,
	UnauthorizedException,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { DatabaseService } from "./database.js";
import {
	localOperations,
	reportUsers,
	requireFeature,
} from "./local-operations.js";
import { detectLocalSupport } from "./modules/enrollments/index.js";
import { FilesService } from "./modules/files/files.module.js";
import { MailService } from "./modules/mail/mail.module.js";
import { scheduleEvent, signals } from "./modules/notifications/index.js";

const jobs = {
	"outbox-recovery": ["CRON_OUTBOX_SECRET", 900],
	reminders: ["CRON_REMINDERS_SECRET", 3600],
	"risk-rollup": ["CRON_RISK_ROLLUP_SECRET", 86400],
	"orphan-cleanup": ["CRON_ORPHAN_CLEANUP_SECRET", 86400],
} as const;
const push = z.object({
	installation: z.object({ id: z.number().int().positive() }),
	repository: z.object({
		id: z.number().int().positive(),
		full_name: z
			.string()
			.max(220)
			.regex(/^[\w.-]+\/[\w.-]+$/),
	}),
	after: z.string().regex(/^[0-9a-f]{40}$/),
});
function verify(actual: string | undefined, expected: string) {
	if (
		!actual ||
		Buffer.byteLength(actual) !== Buffer.byteLength(expected) ||
		!timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
	)
		throw new UnauthorizedException();
}
function machine(req: Request) {
	if (req.originalUrl.includes("?") || req.headers.cookie || req.headers.origin)
		throw new BadRequestException();
}
// Machine-only routes follow the existing signed Resend callback convention.
@ApiExcludeController()
@Controller()
export class OperationsController {
	constructor(
		@Inject(DatabaseService) private readonly db: DatabaseService,
		@Inject(FilesService) private readonly files: FilesService,
		@Inject(MailService) private readonly mail: MailService,
	) {}
	@Post("webhooks/github")
	@HttpCode(204)
	async github(@Req() req: RawBodyRequest<Request>) {
		requireFeature("GITHUB");
		machine(req);
		const secret = process.env.GITHUB_WEBHOOK_SECRET;
		if (!secret || secret.length < 32) throw new ServiceUnavailableException();
		if (!req.rawBody) throw new UnauthorizedException();
		verify(
			req.get("x-hub-signature-256"),
			"sha256=" +
				createHmac("sha256", secret).update(req.rawBody).digest("hex"),
		);
		const id = z.uuid().safeParse(req.get("x-github-delivery"));
		if (!id.success) throw new BadRequestException();
		if (req.get("x-github-event") !== "push") return;
		const parsed = push.safeParse(req.body);
		if (!parsed.success) throw new BadRequestException();
		const { repository, installation, after } = parsed.data;
		if (/^0+$/.test(after)) return;
		await this.db.db.pool.query(
			`insert into webhook_deliveries(id,installation,repository,full_name,sha)
 select $1,$2,$3,$4,$5 where exists(select 1 from repository_bindings where installation=$2 and repository=$3 and full_name=$4) on conflict do nothing`,
			[
				id.data,
				String(installation.id),
				String(repository.id),
				repository.full_name.toLowerCase(),
				after,
			],
		);
	}
	@Post("internal/jobs/:job")
	@HttpCode(200)
	async job(@Req() req: Request) {
		requireFeature("JOBS");
		if (
			req.headers["transfer-encoding"] ||
			Number(req.headers["content-length"] ?? 0) !== 0
		)
			throw new BadRequestException();
		machine(req);
		const name = z
			.enum(["outbox-recovery", "reminders", "risk-rollup", "orphan-cleanup"])
			.safeParse(req.params.job);
		if (!name.success) throw new BadRequestException();
		const [key, seconds] = jobs[name.data];
		const secret = process.env[key];
		if (
			!secret ||
			secret.length < 32 ||
			Object.values(jobs).some(([k]) => k !== key && process.env[k] === secret)
		)
			throw new ServiceUnavailableException();
		verify(req.get("authorization"), `Bearer ${secret}`);
		const lease = randomUUID();
		const pool = this.db.db.pool;
		const result = await pool.query(
			`insert into job_runs(job,window_at,lease,expires_at,status) values($1,to_timestamp(floor((extract(epoch from now())+3600)/$2::int)*$2-3600),$3,now()+interval '90 seconds','running')
 on conflict(job,window_at) do update set lease=excluded.lease,expires_at=excluded.expires_at,status='running' where job_runs.status='failed' or (job_runs.status='running' and job_runs.expires_at<=now()) returning id`,
			[name.data, seconds, lease],
		);
		if (!result.rowCount) return { claimed: false, processed: 0 };
		const id = result.rows[0].id;
		try {
			const count = await this.batch(name.data);
			const completed = await pool.query(
				"update job_runs set status='done',processed=$3 where id=$1 and lease=$2 and expires_at>now()",
				[id, lease, count],
			);
			if (!completed.rowCount) throw new ServiceUnavailableException();
			return { claimed: true, processed: count };
		} catch {
			await pool.query(
				"update job_runs set status='failed' where id=$1 and lease=$2",
				[id, lease],
			);
			throw new ServiceUnavailableException();
		}
	}
	private async batch(job: keyof typeof jobs) {
		if (job === "outbox-recovery") {
			signals.emit("pending");
			let count = 0;
			const stop = Date.now() + 14000;
			while (
				count < 10 &&
				Date.now() < stop &&
				(await this.mail.dispatch(localOperations()))
			)
				count++;
			return count;
		}
		if (job === "orphan-cleanup" && !localOperations()) {
			requireFeature("ORPHAN_CLEANUP");
			return this.files.cleanup();
		}
		if (job === "risk-rollup") requireFeature("SUPPORT");
		return this.db.db.transaction(async (tx) => {
			await tx.query("set local statement_timeout='3s'");
			await tx.query("set local transaction_timeout='20s'");
			if (job === "orphan-cleanup")
				return (
					await tx.query(
						"select id from stored_objects where state='pending' and attached_at is null and created_at<now()-interval '24 hours' limit 20",
					)
				).rows.length;
			if (job === "risk-rollup") {
				const scopes = await tx.query(
					`select o.id from cohort_tracks o join cohorts h on h.id=o.cohort_id
 join enrollments e on e.scope_id=o.id join "user" u on u.id=e.user_id
 left join learner_metrics m on m.enrollment_id=e.id and m.scope_id=o.id
 where h.state='active' and e.state='active' and ${reportUsers()}
 and h.start_date<=(now() at time zone h.timezone)::date
 group by o.id order by min(coalesce(m.measured_at,'-infinity'::timestamptz)),o.id limit 5`,
				);
				for (const x of scopes.rows) await detectLocalSupport(tx, x.id);
				return scopes.rows.length;
			}
			const rows =
				await tx.query(`select e.id,e.scope_id,p.id release,coalesce(g.due_at,r.due_at) due from release_plans p join activity_releases r on r.id=p.id join cohort_tracks o on o.id=p.scope_id and o.curriculum_id=p.version_id join cohorts h on h.id=o.cohort_id join enrollments e on e.scope_id=o.id join "user" u on u.id=e.user_id
 left join lateral(select due_at,opens_at from activity_overrides where release_id=p.id and enrollment_id=e.id and revision>r.closed_revision and team_member_id is null order by revision desc limit 1)g on true
 where ${reportUsers()} and e.state='active' and h.state='active' and r.published and not r.manual_close and coalesce(g.opens_at,r.opens_at)<=now() and coalesce(g.due_at,r.due_at)>now() and coalesce(g.due_at,r.due_at)<=now()+make_interval(hours=>coalesce((select (body->>'reminderHours')::int from business_policies where revision=h.business_revision),24))
 and (exists(select 1 from assessment_versions where id=p.id and published) or exists(select 1 from project_assignments where id=p.id and enrollment_id=e.id))
 and not exists(select 1 from assessment_attempts where assessment_id=p.id and enrollment_id=e.id and submitted_at is not null)
 and not exists(select 1 from project_submissions where assignment_id=p.id and submitted_at is not null)
 and not exists(select 1 from notifications n where n.recipient=e.user_id and n.event_key='v1:due:'||p.id||':'||floor(extract(epoch from coalesce(g.due_at,r.due_at)))::bigint)
 order by due,p.id,e.id limit 25`);
			for (const x of rows.rows)
				await scheduleEvent(
					tx,
					"due",
					`${x.release}:${Math.floor(x.due.getTime() / 1000)}`,
					x.scope_id,
					x.id,
				);
			return rows.rows.length;
		});
	}
}
