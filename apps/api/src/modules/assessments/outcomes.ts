import { randomUUID } from "node:crypto";
import * as c from "@dexta/pkg-contracts";
import type { Transaction } from "@dexta/pkg-db";
import {
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import { record } from "../../database.js";
import {
	csvField,
	hosted,
	reportUsers,
	requireFeature,
} from "../../local-operations.js";
import { requestId } from "../../operation.js";
import { source } from "../../report-source.js";
import { R2 } from "../files/files.module.js";
import { graduationEvent } from "../notifications/index.js";
import { renderCertificate } from "./certificate.js";
import { leadEvidence } from "./lead-evidence.js";
import { outcomeEvidence, verifiedSkills } from "./outcome-evidence.js";
import { Profiles } from "./Profiles.js";
import { certificatePdf } from "./unicode.js";

type Student = {
	name: string;
	title: string;
	scope: string;
	version: string;
	lead: boolean;
	evaluator: boolean;
	own: boolean;
	actor: string;
};
export const latestDecision = `select d.id,d.created_at,d.revision,d.snapshot,k.id certificate,k.revoked_at from graduation_decisions d
left join lateral(select id,revoked_at from certificates where decision_id=d.id order by created_at desc limit 1) k on true
where d.enrollment_id=$1 order by d.revision desc limit 1`;
@Injectable()
export class Outcomes {
	constructor(
		@Inject(R2) private readonly r2: R2,
		@Inject(Profiles) readonly profiles: Profiles,
	) {}
	run<T>(
		req: Request,
		id: string,
		work: (tx: Transaction, s: Student) => Promise<T>,
	) {
		requireFeature("GRADUATION");
		const auth = this.profiles.auth;
		return auth.storage.db.transaction(async (tx) => {
			await tx.query("set transaction isolation level repeatable read");
			const actor = await auth.sessions.current(req, tx);
			const {
				rows: [student],
			} = await tx.query(
				`select e.scope_id scope,o.curriculum_id version,h.name||' · '||t.name title,u.name,e.user_id=$2 own,
 exists(select 1 from staff_assignments where role='evaluator' and user_id=$2 and scope_id=e.scope_id) assigned,h.program_id
 from enrollments e join cohort_tracks o on o.id=e.scope_id join cohorts h on h.id=o.cohort_id join tracks t on t.id=o.track_id join "user" u on u.id=e.user_id
 where e.id=$1 and ${reportUsers()} and e.state in ('active','completed') and h.state in ('active','completed') for update of e`,
				[id, actor.id],
			);
			if (!student) throw new NotFoundException();
			const has = (role: string) =>
				actor.grants.some(
					(g) =>
						g.role === role &&
						(g.scope === student.scope ||
							(role === "lead" && g.scope === student.program_id)),
				);
			const lead = !student.own && actor.staffAuthorized && has("lead");
			const evaluator =
				!student.own &&
				actor.staffAuthorized &&
				student.assigned &&
				has("evaluator");
			if (!lead && !evaluator && !(student.own && has("learner")))
				throw new ForbiddenException();
			return work(tx, { ...student, lead, evaluator, actor: actor.id });
		});
	}
	status(req: Request, id: string) {
		return this.run(req, id, async (tx, s) => {
			const d = (await tx.query(latestDecision, [id])).rows[0];
			const packet = s.own
				? null
				: await outcomeEvidence(tx, this.profiles, id, s.scope, s.version);
			const visible = s.lead || s.own;
			return c.graduationStatus.parse({
				...(s.lead && packet
					? {
							details: await leadEvidence(
								tx,
								id,
								s.scope,
								s.actor,
								packet,
								d?.snapshot.token,
							),
						}
					: {}),
				lead: s.lead,
				evaluator: s.evaluator,
				requiredProjects: packet?.snapshot.requiredProjects ?? 3,
				daily: packet?.snapshot.daily ?? [],
				projects: packet?.snapshot.projects ?? [],
				capstone: packet?.snapshot.capstone ?? null,
				revision: packet?.review?.revision ?? 0,
				marks: packet?.marks ?? null,
				review: packet?.review?.id ?? null,
				snapshot: packet?.token ?? "",
				grade: s.lead ? packet?.snapshot.grade : null,
				decision: visible ? (d?.id ?? null) : null,
				decisionRevision: visible ? (d?.revision ?? 0) : 0,
				date: visible ? (d?.created_at.toISOString() ?? null) : null,
				published: visible ? (d?.snapshot.grade.overall ?? null) : null,
				certificate: visible ? (d?.certificate ?? null) : null,
				revoked: visible && !!d?.revoked_at,
			});
		});
	}
	review(req: Request, id: string, d: ReturnType<typeof c.submitMarks.parse>) {
		return this.run(req, id, async (tx, s) => {
			if (!s.evaluator) throw new ForbiddenException();
			const p = await outcomeEvidence(
				tx,
				this.profiles,
				id,
				s.scope,
				s.version,
			);
			if (
				(p.review?.revision ?? 0) !== d.revision ||
				p.snapshot.submissions.length !== p.snapshot.daily.length ||
				p.snapshot.daily.length !== d.marks.daily.length ||
				!p.snapshot.daily.every((x) =>
					d.marks.daily.some((y) => x.id === y.activity),
				)
			)
				throw new ConflictException();
			const r = await tx.query(
				"insert into outcome_reviews(enrollment_id,version_id,actor,marks,revision) values($1,$2,$3,$4,$5) on conflict do nothing returning id",
				[id, s.version, s.actor, d.marks, d.revision + 1],
			);
			if (!r.rowCount) throw new ConflictException();
			await record(
				tx,
				s.actor,
				s.scope,
				requestId(req),
				"graduation.review",
				id,
				"Evaluator rubric recorded",
				{ revision: d.revision + 1 },
			);
			return r.rows[0];
		});
	}
	decide(
		req: Request,
		id: string,
		d: ReturnType<typeof c.decideGraduation.parse>,
	) {
		return this.run(req, id, async (tx, s) => {
			if (!s.lead) throw new ForbiddenException();
			const previous = (await tx.query(latestDecision, [id])).rows[0];
			const p = await outcomeEvidence(
				tx,
				this.profiles,
				id,
				s.scope,
				s.version,
			);
			if (
				p.review?.actor === s.actor ||
				p.token !== d.snapshot ||
				d.review !== p.review?.id ||
				!p.valid ||
				p.snapshot.grade.gates.length ||
				(previous?.revision ?? 0) !== d.revision ||
				previous?.snapshot.token === p.token
			)
				throw new ConflictException();
			const result = await tx.query(
				"insert into graduation_decisions(enrollment_id,review_id,actor,snapshot,reason,revision) values($1,$2,$3,$4,$5,$6) on conflict do nothing returning id",
				[
					id,
					d.review,
					s.actor,
					{ ...p.snapshot, token: p.token, name: s.name, title: s.title },
					d.reason,
					d.revision + 1,
				],
			);
			if (!result.rowCount) throw new ConflictException();
			if (previous?.certificate && !previous.revoked_at)
				await tx.query(
					"update certificates set revoked_at=now(),revoked_by=$2,reason=$3 where id=$1",
					[previous.certificate, s.actor, d.reason],
				);
			await record(
				tx,
				s.actor,
				s.scope,
				requestId(req),
				"graduation.publish",
				id,
				d.reason,
				{
					revision: d.revision + 1,
					previous: previous?.id,
					decision: result.rows[0].id,
				},
			);
			await graduationEvent(tx, result.rows[0].id);
			return result.rows[0];
		});
	}
	async certificate(
		req: Request,
		id: string,
		d: ReturnType<typeof c.certificateChange.parse>,
	) {
		const reference = randomUUID();
		let stored: string | undefined;
		if (d.action !== "revoke" && hosted("CERTIFICATES")) {
			const approved = await this.run(req, id, async (tx, s) => {
				if (!s.lead) throw new ForbiddenException();
				const last = (await tx.query(latestDecision, [id])).rows[0];
				if (
					!last ||
					last.id !== d.decision ||
					last.certificate !== d.previous ||
					d.action !==
						(last.certificate ? (last.revoked_at ? "reissue" : null) : "issue")
				)
					throw new ConflictException();
				return last;
			});
			const pdf = await certificatePdf(
				approved.snapshot.name,
				approved.snapshot.title,
				approved.created_at.toISOString().slice(0, 10),
				reference,
			);
			stored = `certificates/${reference}.pdf`;
			await this.r2.certificate(stored, pdf);
		}

		return this.run(req, id, async (tx, s) => {
			if (!s.lead) throw new ForbiddenException();
			const last = (await tx.query(latestDecision, [id])).rows[0];
			if (
				last?.id !== d.decision ||
				last.certificate !== d.previous ||
				d.action !==
					(last.certificate
						? last.revoked_at
							? "reissue"
							: "revoke"
						: "issue")
			)
				throw new ConflictException();
			if (d.action !== "revoke") requireFeature("CERTIFICATES");
			const ref = d.action === "revoke" ? last.certificate : reference;
			if (d.action === "revoke")
				await tx.query(
					"update certificates set revoked_at=now(),revoked_by=$2,reason=$3 where id=$1",
					[ref, s.actor, d.reason],
				);
			else
				await tx.query(
					"insert into certificates(id,decision_id,actor,document) values($1,$2,$3,$4)",
					[
						ref,
						last.id,
						s.actor,
						stored
							? `r2:${stored}`
							: renderCertificate(
									last.snapshot.name,
									last.snapshot.title,
									last.created_at.toISOString().slice(0, 10),
									ref,
								),
					],
				);
			await record(
				tx,
				s.actor,
				s.scope,
				requestId(req),
				`certificate.${d.action}`,
				ref,
				d.reason,
				{ decision: last.id, previous: d.previous },
			);
			return { id: ref };
		});
	}
	async download(req: Request, id: string, ref: string, legacy = false) {
		const document = await this.run(req, id, async (tx, s) => {
			if (!s.lead && !s.own) throw new ForbiddenException();
			const last = (await tx.query(latestDecision, [id])).rows[0];
			if (last?.certificate !== ref || last.revoked_at)
				throw new NotFoundException();
			return (
				await tx.query(
					"select document from certificates where id=$1 and revoked_at is null",
					[ref],
				)
			).rows[0]?.document;
		});
		if (legacy && hosted("GRADUATION")) throw new NotFoundException();
		if (document === `r2:certificates/${ref}.pdf`) {
			requireFeature("CERTIFICATES");
			return c.certificateFile.parse({
				url: await this.r2.get(document.slice(3)),
			});
		}
		if (hosted("GRADUATION")) throw new NotFoundException();
		return c.certificateFile.parse({ pdf: document });
	}
	export(req: Request, d: ReturnType<typeof c.exportAcademics.parse>) {
		requireFeature("GRADUATION");
		const auth = this.profiles.auth;
		return auth.storage.db.transaction(async (tx) => {
			const actor = await auth.sessions.current(req, tx);
			const track = (
				await tx.query(
					"select o.curriculum_id,h.program_id from cohort_tracks o join cohorts h on h.id=o.cohort_id where o.id=$1",
					[d.scope],
				)
			).rows[0];
			if (
				!track ||
				!actor.staffAuthorized ||
				!actor.grants.some(
					(g) =>
						g.role === "admin" ||
						(g.role === "lead" &&
							[d.scope, track.program_id].includes(g.scope)),
				)
			)
				throw new ForbiddenException();
			const rows = (
				await tx.query(
					`${source} select e.id,e.present,e.held,e.total,e.completed,e.pending,e.fresh,s.score::float8 assessment,d.snapshot->'grade'->>'overall' overall
from report e join enrollments en on en.id=e.id join "user" u on u.id=en.user_id left join scores s on s.enrollment_id=e.id
left join lateral(select snapshot from graduation_decisions where enrollment_id=e.id order by revision desc limit 1)d on true
where ${reportUsers()} order by e.id limit 501`,
					[d.scope, d.q, null, d.support ?? null],
				)
			).rows;
			if (rows.length > 500) throw new ConflictException();
			const people = await this.profiles.profiles(
				tx,
				d.scope,
				track.curriculum_id,
				true,
			);
			const lines = rows.map((row) => {
				const p = people.find((x) => x.id === row.id);
				if (!p) throw new ConflictException();
				return [
					p.name,
					String(row.assessment ?? ""),
					row.overall ?? "",
					String(row.present),
					String(row.held),
					String(row.completed),
					String(row.total),
					String(row.pending),
					verifiedSkills(p)
						.filter((x) => x.current)
						.map((x) => `${x.skill} ${x.current}/4`)
						.join(" | "),
				]
					.map(csvField)
					.join(",");
			});
			await record(
				tx,
				actor.id,
				d.scope,
				requestId(req),
				"export-academic",
				d.scope,
				"Academic reporting CSV",
				{ count: lines.length },
			);
			return {
				csv: [
					"Name,Published assessments,Published overall,Confirmed attendance,Workshops held,Completed,Required,Pending reviews,Verified competencies",
					...lines,
					"",
				].join("\r\n"),
			};
		});
	}
}
