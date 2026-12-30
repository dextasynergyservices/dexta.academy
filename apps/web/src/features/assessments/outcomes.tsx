import { graduationStatus, talentOptions } from "@dexta/pkg-contracts";
import { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { api } from "@/lib/api";
import { WorkspaceFeatures } from "../identity/features";
import { GraduationReview } from "./graduation-review";
import "./outcomes.css";

export function Rating({
	name,
	label,
	value,
}: {
	name: string;
	label: string;
	value?: number;
}) {
	const { t } = useTranslation("assessments");
	return (
		<label>
			{label}
			<select name={name} required defaultValue={value ?? ""}>
				<option value="">—</option>
				{(
					[
						"absentLevel",
						"limitedLevel",
						"partialLevel",
						"competentLevel",
						"advancedLevel",
					] as const
				).map((key, i) => (
					<option key={key} value={i}>
						{i} · {t(key)}
					</option>
				))}
			</select>
		</label>
	);
}
export function Confirm({ reason = true }: { reason?: boolean }) {
	const { t } = useTranslation("assessments");
	return (
		<>
			{reason && (
				<label>
					{t("caseReason")}
					<textarea name="reason" required minLength={3} maxLength={800} />
				</label>
			)}
			<label className="outcome-confirm">
				<input type="checkbox" required />
				{t("humanCheck")}
			</label>
		</>
	);
}
export function Outcome({
	id,
	onApproved,
}: {
	id: string;
	onApproved?: (id: string) => void;
}) {
	const { t, i18n } = useTranslation("assessments");
	const [data, set] = useState<ReturnType<typeof graduationStatus.parse>>();
	const { talent, certificates } = useContext(WorkspaceFeatures);
	const [reviewers, options] = useState<ReturnType<typeof talentOptions.parse>>(
		[],
	);
	const [busy, run] = useState(false);
	const [error, fail] = useState(false);
	const [tick, bump] = useState(0);
	const [saved, ack] = useState(false);
	useEffect(() => {
		let live = true;
		set(undefined);
		fail(false);
		api
			.GET("/api/v1/graduation-decisions/{id}", {
				params: { path: { id } },
				cache: tick ? "reload" : "no-store",
				signal: AbortSignal.timeout(20000),
			})
			.then(async (r) => {
				const status = graduationStatus.parse(r.data);
				if (!live) return;
				set(status);
				if (status.decision) onApproved?.(id);
				if (talent && status.lead && status.decision) {
					const all: ReturnType<typeof talentOptions.parse> = [];
					let after: string | undefined;
					do {
						const result = await api.GET(
							"/api/v1/talent-cases/{id}/reviewers",
							{
								params: { path: { id }, query: { after, size: "50" } },
								cache: "no-store",
								signal: AbortSignal.timeout(20000),
							},
						);
						if (!live) return;
						const batch = talentOptions.parse(result.data);
						all.push(...batch);
						after = batch.length === 50 ? batch.at(-1)?.id : undefined;
					} while (after);
					options(all.sort((a, b) => a.name.localeCompare(b.name)));
				}
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [id, tick, onApproved, talent]);
	async function send(
		action: "publish" | "evaluate" | "certificate" | "assign" | "download",
		form?: FormData,
	) {
		if (!data || busy) return;
		run(true);
		fail(false);
		ack(false);
		const params = { path: { id } },
			reason = String(form?.get("reason"));
		try {
			const { decision, certificate, revoked, review } = data;
			if (action === "download" && certificate) {
				const r = await api.GET("/api/v1/certificates/{id}/download", {
					params: { ...params, query: { ref: certificate } },
					cache: "no-store",
				});
				if (!r.data) throw Error();
				const a = document.createElement("a");
				if ("url" in r.data) {
					const url = new URL(r.data.url);
					if (
						url.protocol !== "https:" ||
						!url.hostname.endsWith(".r2.cloudflarestorage.com")
					)
						throw Error();
					a.href = url.href;
					a.rel = "noreferrer";
					a.click();
					return;
				}
				a.href = URL.createObjectURL(
					new Blob(
						[Uint8Array.from(atob(r.data.pdf), (c) => c.charCodeAt(0))],
						{ type: "application/pdf" },
					),
				);
				a.download = `DEXTA-${certificate}.pdf`;
				a.click();
				setTimeout(() => URL.revokeObjectURL(a.href), 1500);
				return;
			}
			const result =
				action === "evaluate"
					? await api.POST("/api/v1/graduation-decisions/{id}/reviews", {
							params,
							body: {
								revision: data.revision,
								marks: {
									daily: data.daily.map((x) => ({
										activity: x.id,
										level: Number(form?.get(x.id)),
									})),
									professionalism: Number(form?.get("professionalism")),
									evidence: reason,
								},
							},
						})
					: action === "publish" && review
						? await api.POST("/api/v1/graduation-decisions/{id}", {
								params,
								body: {
									reason,
									review,
									revision: data.decisionRevision,
									snapshot: data.snapshot,
									confirm: true,
								},
							})
						: action === "certificate" && decision
							? await api.POST("/api/v1/certificates/{id}", {
									params,
									body: {
										decision,
										previous: certificate,
										action: !certificate
											? "issue"
											: revoked
												? "reissue"
												: "revoke",
										reason,
										confirm: true,
									},
								})
							: action === "assign" && decision
								? await api.POST("/api/v1/talent-cases/{id}/assign", {
										params,
										body: {
											decision,
											reviewer: String(form?.get("reviewer")),
											confirm: true,
										},
									})
								: undefined;
			if (!result?.data) throw Error();
			ack(true);
			bump((x) => x + 1);
		} catch {
			fail(true);
		} finally {
			run(false);
		}
	}
	const submit =
		(action: "publish" | "evaluate" | "certificate" | "assign") =>
		(e: React.FormEvent<HTMLFormElement>) => {
			e.preventDefault();
			void send(action, new FormData(e.currentTarget));
		};
	return (
		<section className="outcome flow">
			<h2>{t("graduationRecord")}</h2>
			{saved && <p role="status">{t("saved")}</p>}
			{error && (
				<p role="alert">
					{t("error")}{" "}
					<button type="button" onClick={() => bump((x) => x + 1)}>
						{t("retry")}
					</button>
				</p>
			)}
			{!data && !error && <p role="status">{t("loading")}</p>}
			{data && (
				<>
					{import.meta.env.DEV && <small>{t("demoOnly")}</small>}
					{data.decision && data.date ? (
						<article>
							<strong>
								{t("graduated")} · {data.published?.toFixed(2)}%
							</strong>
							<p>
								{new Date(data.date).toLocaleDateString(i18n.language, {
									timeZone: "Africa/Lagos",
								})}{" "}
								· {t("noOffer")}
							</p>
						</article>
					) : (
						<p>{t("pendingResult")}</p>
					)}
					{(data.lead || data.evaluator) && (
						<article>
							<h3>{t("dailyMarks")}</h3>
							{!data.daily.length && <p>{t("missingDaily")}</p>}
							{data.evaluator && data.daily.length ? (
								<form onSubmit={submit("evaluate")}>
									{data.daily.map((x) => (
										<Rating
											key={x.id}
											name={x.id}
											label={x.title}
											value={
												data.marks?.daily.find((y) => y.activity === x.id)
													?.level
											}
										/>
									))}
									<Rating
										name="professionalism"
										label={t("professionalLevel")}
										value={data.marks?.professionalism}
									/>
									<label>
										{t("evidenceNote")}
										<textarea
											required
											minLength={3}
											maxLength={800}
											name="reason"
											defaultValue={data.marks?.evidence}
										/>
									</label>
									<button type="submit" disabled={busy}>
										{t("saveRubric")}
									</button>
								</form>
							) : (
								<>
									{data.daily.map((x) => (
										<p key={x.id}>
											{x.title} ·{" "}
											{data.marks?.daily.find((y) => y.activity === x.id)
												?.level ?? "—"}
											/4
										</p>
									))}
									<p>
										{t("professionalLevel")} ·{" "}
										{data.marks?.professionalism ?? "—"}/4
									</p>
									<p>{data.marks?.evidence}</p>
								</>
							)}
						</article>
					)}
					{data.lead && data.grade && (
						<article>
							<h3>
								{t("readinessTitle")} ·{" "}
								{data.grade.overall === null
									? "—"
									: `${data.grade.overall.toFixed(2)}%`}
							</h3>
							<GraduationReview data={data} />
							{data.details?.canPublish && (
								<form onSubmit={submit("publish")}>
									<Confirm />
									<button type="submit" disabled={busy}>
										{t(data.decision ? "correctDecision" : "confirmGraduation")}
									</button>
								</form>
							)}
						</article>
					)}
					{certificates && data.decision && (
						<article>
							<h3>{t("certificateTitle")}</h3>
							{data.certificate && <small>{data.certificate}</small>}
							{data.revoked ? (
								<p>{t("revokedCertificate")}</p>
							) : data.certificate ? (
								<button
									type="button"
									disabled={busy}
									onClick={() => send("download")}
								>
									{t("downloadPDF")}
								</button>
							) : (
								<p>{t("pendingResult")}</p>
							)}
							{data.lead && (
								<form onSubmit={submit("certificate")}>
									<Confirm />
									<button type="submit" disabled={busy}>
										{t(
											!data.certificate
												? "issueCertificate"
												: data.revoked
													? "replaceCertificate"
													: "revokeCertificate",
										)}
									</button>
								</form>
							)}
						</article>
					)}
					{talent && data.decision && data.lead && (
						<article>
							<h3>{t("sharePacket")}</h3>
							{reviewers
								.filter((x) => x.assigned)
								.map((x) => (
									<p key={x.id}>{t("assignedTalent", { name: x.name })}</p>
								))}
							{reviewers.some((x) => !x.assigned) ? (
								<form onSubmit={submit("assign")}>
									<ChoiceField
										label={t("panelMember")}
										required
										name="reviewer"
									>
										<option value="">—</option>
										{reviewers
											.filter((x) => !x.assigned)
											.map((x) => (
												<option key={x.id} value={x.id}>
													{x.name}
												</option>
											))}
									</ChoiceField>
									<Confirm reason={false} />
									<button type="submit" disabled={busy}>
										{t("sharePacket")}
									</button>
								</form>
							) : (
								!reviewers.length && <p>{t("noReviewer")}</p>
							)}
						</article>
					)}
				</>
			)}
		</section>
	);
}
