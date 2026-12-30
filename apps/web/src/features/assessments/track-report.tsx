import {
	auditPage,
	auditTopic,
	reportPage,
	type reportRow,
} from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { ActiveFilters, useChoice } from "../list-tools";
import { CursorPager, usePageSize } from "../pagination";
import { address } from "../shell/navigation";
import { Loading, Problem } from "../shell/states";
import "./track-report.css";

type Row = ReturnType<typeof reportRow.parse>;
function useDate() {
	const { i18n } = useTranslation("assessments");
	const fmt = new Intl.DateTimeFormat(i18n.language, {
		dateStyle: "medium",
		timeStyle: "short",
		timeZone: "Africa/Lagos",
	});
	return (date: string) => `${fmt.format(new Date(date))} WAT`;
}
function Intervention({
	scope,
	row,
	item,
	refresh,
}: {
	scope: string;
	row: Row;
	item?: Row["support"][number];
	refresh: () => void;
}) {
	const { t } = useTranslation("assessments");
	const date = useDate();
	const [state, set] = useState<"busy" | "failed">();
	const resume = !item && !!row.paused && Date.parse(row.paused) > Date.now();
	return (
		<details>
			<summary>
				{item
					? t(
							item.kind === "failed"
								? "repeatFailure"
								: item.kind === "inactive"
									? "inactivity"
									: "missedWork",
						)
					: t(resume ? "resumeCase" : "pauseCase")}
			</summary>
			<form
				className="flow"
				onSubmit={async (e) => {
					e.preventDefault();
					const form = new FormData(e.currentTarget);
					const reason = String(form.get("reason"));
					set("busy");
					try {
						const response = item
							? await api.POST("/api/v1/staff/support/{id}", {
									params: { path: { id: item.id } },
									body: {
										scope,
										reason,
										revision: item.revision,
										plan: String(form.get("plan")),
										state:
											form.get("state") === "resolved"
												? "resolved"
												: "acknowledged",
									},
								})
							: await api.POST("/api/v1/staff/pauses/{id}", {
									params: { path: { id: row.id } },
									body: {
										scope,
										reason,
										revision: row.pauseRevision,
										until: resume
											? null
											: new Date(
													`${String(form.get("until"))}:00+01:00`,
												).toISOString(),
									},
								});
						if (!response.data) throw Error();
						refresh();
					} catch {
						set("failed");
					}
				}}
			>
				{item ? (
					<>
						<p>
							{date(item.evidence)} ·{" "}
							{t(item.state === "acknowledged" ? "caseAck" : "caseOpen")}
						</p>
						<label>
							{t("casePlan")}
							<textarea
								name="plan"
								required
								maxLength={1200}
								defaultValue={item.plan}
							/>
						</label>
						<label>
							{t("caseAction")}
							<select name="state">
								<option value="acknowledged">{t("caseAck")}</option>
								<option value="resolved">{t("caseResolve")}</option>
							</select>
						</label>
					</>
				) : resume ? (
					<p>{t("resumeHint")}</p>
				) : (
					<label>
						{t("pauseUntil")}
						<input name="until" type="datetime-local" required />
					</label>
				)}
				<label>
					{t("caseReason")}
					<input name="reason" required maxLength={300} />
				</label>
				<button type="submit" disabled={state === "busy"}>
					{t(resume ? "resumeCase" : "saveCase")}
				</button>
				{state === "failed" && <p role="alert">{t("conflict")}</p>}
			</form>
		</details>
	);
}
export function LearnerSupport({
	scope,
	cohort,
	id,
	mentor,
	onSaved,
}: {
	scope: string;
	cohort: string;
	id: string;
	mentor: boolean;
	onSaved: () => void;
}) {
	const { t } = useTranslation("assessments");
	const date = useDate();
	const [data, set] = useState<ReturnType<typeof reportPage.parse>>();
	const [error, fail] = useState(false);
	const [revision, bump] = useState(0);
	const [saved, ack] = useState(false);
	useEffect(() => {
		const ctrl = new AbortController();
		set(undefined);
		fail(false);
		const timer = setTimeout(() => ctrl.abort(), revision ? 30000 : 20000);
		api
			.GET("/api/v1/cohorts/{id}/dashboard", {
				params: { path: { id: cohort }, query: { scope, enrollment: id } },
				cache: "no-store",
				signal: ctrl.signal,
			})
			.then((r) => {
				if (!ctrl.signal.aborted) set(reportPage.parse(r.data));
			})
			.catch(() => {
				if (ctrl.signal.reason !== "left") fail(true);
			})
			.finally(() => clearTimeout(timer));
		return () => {
			clearTimeout(timer);
			ctrl.abort("left");
		};
	}, [scope, cohort, id, revision]);
	const retry = () => bump((n) => n + 1);
	const refresh = () => {
		ack(true);
		onSaved();
		retry();
	};
	const row = data?.items.find((x) => x.id === id);
	if (error) return <Problem state="error" retry={retry} />;
	if (!data) return <Loading />;
	if (!row) return <Problem state="notFound" />;
	return (
		<div className="track-report flow">
			{saved && <p role="status">{t("saved")}</p>}
			<p>
				{t("profileProgress")} · {row.completed}/{row.total} ·{" "}
				{t("pendingItems")} · {row.pending}
			</p>
			{row.paused && Date.parse(row.paused) > Date.now() ? (
				<p>
					{t("pauseUntil")} {date(row.paused)}
				</p>
			) : (
				!row.support.length && <p>{t("noOpenPlan")}</p>
			)}
			{row.support.map((item) => (
				<Intervention
					key={item.id}
					row={row}
					item={item}
					scope={scope}
					refresh={refresh}
				/>
			))}
			{data.localSupport && data.canManage && !mentor && (
				<Intervention row={row} scope={scope} refresh={refresh} />
			)}
		</div>
	);
}
export function TrackReport({
	scope,
	cohort,
	role,
}: {
	scope: string;
	cohort: string;
	role: "lead" | "admin" | "mentor";
}) {
	const { t, i18n } = useTranslation("assessments");
	const date = useDate();
	const [q, query] = useState("");
	const [dirty, changed] = useState(false);
	const [support, filterSupport] = useState<"open" | "paused">();
	const [local, enable] = useState(false);
	const [size, resize] = usePageSize();
	const [cursors, page] = useState<string[]>([]);
	const after = cursors.at(-1);
	const [data, set] = useState<ReturnType<typeof reportPage.parse>>();
	const [revision, bump] = useState(0);
	const [error, fail] = useState(false);
	const [busy, run] = useState(false);
	const [saved, ack] = useState(false);
	const refresh = () => {
		ack(true);
		bump((x) => x + 1);
	};
	useEffect(() => {
		const ctrl = new AbortController();
		set(undefined);
		fail(false);
		const timer = setTimeout(() => ctrl.abort(), revision ? 30000 : 20000);
		api
			.GET("/api/v1/cohorts/{id}/dashboard", {
				params: {
					path: { id: cohort },
					query: { scope, q, size, after, support },
				},
				cache: "no-store",
				signal: ctrl.signal,
			})
			.then((r) => {
				if (!ctrl.signal.aborted) {
					const page = reportPage.parse(r.data);
					enable(page.localSupport);
					set(page);
				}
			})
			.catch(() => {
				if (ctrl.signal.reason !== "left") fail(true);
			})
			.finally(() => clearTimeout(timer));
		return () => {
			clearTimeout(timer);
			ctrl.abort("left");
		};
	}, [scope, cohort, q, size, after, revision, support]);
	async function execute(scan: boolean, academic = false) {
		run(true);
		fail(false);
		ack(false);
		try {
			if (scan) {
				const r = await api.POST("/api/v1/staff/support", { body: { scope } });
				if (!r.data) throw Error();
				page([]);
				refresh();
			} else {
				const r = academic
					? await api.POST("/api/v1/staff/academic-export", {
							body: { scope, q, support },
						})
					: await api.POST("/api/v1/enrollments/export", {
							body: { scope, q, support, state: "active" },
						});
				if (!r.data || r.data.csv.split("\r\n").length - 2 !== data?.active)
					throw Error();
				const link = document.createElement("a");
				link.href = URL.createObjectURL(
					new Blob(["\ufeff", r.data.csv], { type: "text/csv;charset=utf-8" }),
				);
				link.download = academic ? "academic-demo.csv" : "roster.csv";
				link.click();
				setTimeout(() => URL.revokeObjectURL(link.href), 1000);
			}
		} catch {
			fail(true);
		} finally {
			run(false);
		}
	}
	const number = new Intl.NumberFormat(i18n.language, {
		maximumFractionDigits: 1,
	});
	const percent = (n: number, d: number) =>
		d ? `${number.format((n * 100) / d)}%` : "—";
	return (
		<section className="track-report flow">
			<form
				key={JSON.stringify([q, support])}
				className="report-tools"
				onChange={() => changed(true)}
				onSubmit={(e) => {
					e.preventDefault();
					page([]);
					const fields = new FormData(e.currentTarget);
					query(String(fields.get("q")).trim());
					changed(false);
					const status = fields.get("support");
					filterSupport(
						status === "open" || status === "paused" ? status : undefined,
					);
					ack(false);
					bump((x) => x + 1);
				}}
			>
				<input
					aria-label={t("filterName")}
					placeholder={t("filterName")}
					name="q"
					defaultValue={q}
					maxLength={100}
				/>
				{local && (
					<select
						defaultValue={support ?? ""}
						name="support"
						aria-label={t("supportTitle")}
					>
						<option value="">{t("allActive")}</option>
						<option value="open">{t("openSupport")}</option>
						<option value="paused">{t("pausedSupport")}</option>
					</select>
				)}
				<button type="submit" disabled={busy}>
					{t("filterQueue")}
				</button>
				{data?.localSupport && (
					<button type="button" disabled={busy} onClick={() => execute(true)}>
						{t("scanCases")}
					</button>
				)}
				{data?.localSupport && data.canManage && role !== "mentor" && (
					<button
						type="button"
						disabled={busy || dirty}
						onClick={() => execute(false, true)}
					>
						{t("academicExport")}
					</button>
				)}
				{data?.canManage && role !== "mentor" && (
					<button
						type="button"
						disabled={busy || dirty}
						onClick={() => execute(false)}
					>
						{t("reportExport")}
					</button>
				)}
			</form>
			<ActiveFilters
				items={[
					q && {
						id: "query",
						label: q,
						remove: () => {
							query("");
							changed(false);
							page([]);
						},
					},
					support && {
						label: t(support === "open" ? "openSupport" : "pausedSupport"),
						remove: () => {
							filterSupport(undefined);
							changed(false);
							page([]);
						},
					},
				]}
			/>
			{dirty && <small role="status">{t("applyReport")}</small>}
			{error ? (
				<p role="alert">
					{t("error")}{" "}
					<button type="button" onClick={() => bump((x) => x + 1)}>
						{t("retry")}
					</button>
				</p>
			) : !data ? (
				<p role="status">{t("loading")}</p>
			) : (
				<>
					<small role="status">
						{saved && t("saved")} {t("measuredAt")} {date(data.asOf)} ·{" "}
						{data.measured}/{data.active} {t("freshRows")}
					</small>
					<div className="report-metrics">
						{[
							[t("activeStudents"), data.active, q],
							[
								t("releasedProgress"),
								data.measured === data.active
									? percent(data.completed, data.required)
									: "—",
								`${data.completed} / ${data.required}`,
							],
							[
								t("assessmentMark"),
								data.assessment === null
									? "—"
									: `${number.format(data.assessment)}%`,
								`${data.assessed} / ${data.active}`,
							],
							[
								t("recordedAttendance"),
								percent(data.present, data.held),
								`${data.present} / ${data.held}`,
							],
						].map(([label, value, detail]) => (
							<article key={label}>
								<span>{label}</span>
								<strong>{value}</strong>
								<small>{detail}</small>
							</article>
						))}
					</div>
					<div className="report-split">
						<article>
							<h3>{t("weeklyActivity")}</h3>
							<div className="report-bars">
								{data.activity.map((n, i) => {
									const day = new Date(
										Date.parse(data.asOf) - (6 - i) * 86400000,
									).toLocaleDateString(i18n.language, {
										weekday: "short",
										timeZone: "Africa/Lagos",
									});
									return (
										<div key={day}>
											<span>{n}</span>
											<i
												style={{
													height: (72 * n) / Math.max(...data.activity, 1),
												}}
											/>
											{day}
										</div>
									);
								})}
							</div>
						</article>
						<article>
							<h3>{t("pendingItems")}</h3>
							<strong>{data.pending}</strong>
							{data.oldest && (
								<small>
									{t("oldestItem")} {date(data.oldest)}
								</small>
							)}
							{data.localSupport && (
								<p>
									{t("supportTitle")} · {data.support}
								</p>
							)}
						</article>
					</div>
					{!data.items.length && <p>{t("none")}</p>}
					{data.items.map((row) => (
						<article className="report-row" key={row.id}>
							<Link
								to={address(role, "learners")}
								hash={`learner=${row.id}&scope=${scope}&view=progress`}
							>
								{row.name}
							</Link>
							<span>
								{t("profileProgress")} · {row.completed}/{row.total}
							</span>
							<span>
								{t("recordedAttendance")} · {percent(row.present, row.held)} (
								{row.present}/{row.held})
							</span>
							<span>
								{t("pendingItems")} · {row.pending}
							</span>
							<span>
								{t("assessmentMark")} ·{" "}
								{row.assessment == null
									? "—"
									: `${number.format(row.assessment)}%`}
							</span>
							{row.publishedOverall != null && role !== "mentor" && (
								<span>
									{t("graduated")} · {row.publishedOverall.toFixed(2)}%
								</span>
							)}
							{row.paused && Date.parse(row.paused) > Date.now() && (
								<small>
									{t("pauseUntil")} {date(row.paused)}
								</small>
							)}
							{row.support.map((item) => (
								<Intervention
									key={item.id}
									row={row}
									scope={scope}
									item={item}
									refresh={refresh}
								/>
							))}
							{data.localSupport && data.canManage && role !== "mentor" && (
								<Intervention row={row} scope={scope} refresh={refresh} />
							)}
						</article>
					))}
					<CursorPager
						history={cursors}
						move={page}
						size={size}
						resize={resize}
						next={data.next}
					/>
				</>
			)}
		</section>
	);
}
const actionLabels = {
	"workshop.create": "auditScheduled",
	"workshop.reschedule": "auditRescheduled",
	"workshop.cancel": "auditCancelled",
	"workshop.followup": "auditFollowup",
	"attendance.record": "auditAttendance",
	"graduation.review": "auditGraduationReview",
	"graduation.publish": "auditGraduationPublished",
	"certificate.issue": "auditCertificateIssued",
	"certificate.revoke": "auditCertificateRevoked",
	"certificate.reissue": "auditCertificateReissued",
	"export-academic": "auditAcademicExport",
	"export-roster": "auditRosterExport",
	"support.pause": "auditPaused",
	"support.resume": "auditResumed",
	"support.review": "auditSupportReview",
	"ranking.policy": "auditRanking",
} as const;
export function History({
	scope,
	reset,
}: {
	scope: string;
	reset: () => void;
}) {
	const { t } = useTranslation("assessments");
	const date = useDate();
	const [size, resize] = usePageSize();
	const [cursors, page] = useState<string[]>([]);
	const after = cursors.at(-1);
	const [topic, pick] = useChoice(
		"auditTopic",
		["", ...auditTopic.options] as const,
		"",
	);
	const [day, changeDate] = useState("");
	const [data, set] = useState<ReturnType<typeof auditPage.parse>>();
	const [error, fail] = useState(false);
	const [revision, bump] = useState(0);
	useEffect(() => {
		let live = true;
		set(undefined);
		fail(false);
		api
			.GET("/api/v1/staff/audit", {
				params: {
					query: {
						scope: scope || undefined,
						size,
						after,
						topic: topic ? auditTopic.parse(topic) : undefined,
						day: day || undefined,
					},
				},
				cache: "no-store",
				signal: AbortSignal.timeout(revision ? 30000 : 20000),
			})
			.then((r) => {
				if (live) set(auditPage.parse(r.data));
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [scope, size, after, topic, day, revision]);
	return (
		<div className="flow track-report">
			<div className="report-tools">
				<label>
					{t("auditCategory")}
					<select
						value={topic}
						onChange={(e) => {
							pick(auditTopic.safeParse(e.target.value).data ?? "");
							page([]);
						}}
					>
						<option value="">{t("allActions")}</option>
						{auditTopic.options.map((x) => (
							<option key={x} value={x}>
								{t(`auditTopic_${x}` as const)}
							</option>
						))}
					</select>
				</label>
				<label>
					{t("auditDay")}
					<input
						type="date"
						value={day}
						onChange={(e) => {
							changeDate(e.target.value);
							page([]);
						}}
					/>
				</label>
				<button
					type="button"
					onClick={() => {
						reset();
						pick("");
						changeDate("");
						page([]);
						bump((n) => n + 1);
					}}
				>
					{t("resetAudit")}
				</button>
				<Link to={address("admin", "settings")}>{t("accountLink")}</Link>
				<Link to={address("admin", "access")}>{t("accessLink")}</Link>
			</div>
			<ActiveFilters
				items={[
					topic && {
						label: t(`auditTopic_${topic}` as const),
						remove: () => {
							pick("");
							page([]);
						},
					},
					day && {
						label: day,
						remove: () => {
							changeDate("");
							page([]);
						},
					},
				]}
			/>
			{error ? (
				<p role="alert">
					{t("error")}{" "}
					<button type="button" onClick={() => bump((x) => x + 1)}>
						{t("retry")}
					</button>
				</p>
			) : !data ? (
				<p role="status">{t("loading")}</p>
			) : (
				<>
					{!data.items.length && <p>{t("none")}</p>}
					<div className="audit-list">
						{data.items.map((row) => (
							<details key={row.id}>
								<summary>
									<span>
										<strong>
											{Object.hasOwn(actionLabels, row.action)
												? t(
														actionLabels[
															row.action as keyof typeof actionLabels
														],
													)
												: row.action}
										</strong>
										<small>{row.scopeName}</small>
									</span>
									<span>
										{row.actor}
										<small>{date(row.at)}</small>
									</span>
								</summary>
								<dl>
									{(
										[
											[t("auditActor"), row.actor],
											[t("auditAction"), row.action],
											[t("track"), row.scopeName],
											[t("auditAt"), date(row.at)],
											[
												t("auditReason"),
												row.reason === "[redacted]"
													? t("withheld")
													: row.reason,
											],
										] as const
									).map(([k, v]) => (
										<div key={k}>
											<dt>{k}</dt>
											<dd>{v}</dd>
										</div>
									))}
								</dl>
							</details>
						))}
					</div>
					<CursorPager
						history={cursors}
						move={page}
						size={size}
						resize={resize}
						next={data.next}
					/>
				</>
			)}
		</div>
	);
}
