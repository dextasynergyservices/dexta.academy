import { type RosterRow, roster, staffTotals } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import {
	ArrowUpRight,
	ChevronRight,
	Clock3,
	Flag,
	GraduationCap,
	UsersRound,
} from "lucide-react";
import { lazy, useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import Reviews from "../assessments/reviews";
import { TalentPool } from "../assessments/talent";
import { WorkspaceFeatures } from "../identity/features";
import { CursorPager, usePageSize } from "../pagination";
import { useWorkCount } from "../shell/groups";
import { ActivitySummary, Delivery, MentorPanels } from "./delivery";
import { address, icons, type Page, type Role } from "./navigation";
import { Loading, Problem } from "./states";
import { OverviewHeader } from "./track-picker";

const EvaluatorOverview = lazy(() => import("./evaluator-overview"));

function ReviewOverview({ talent }: { talent: boolean }) {
	const { t } = useTranslation("shell");
	const { t: identity } = useTranslation("identity");
	const role = talent ? "talent" : "evaluator";
	if (!talent) return <EvaluatorOverview />;
	return (
		<section className="flow">
			<div className="review-notice">{t("separation")}</div>
			<div className="between">
				<h2>{t("assignedPool")}</h2>
				<Link className="jump-link" to={address(role, "candidates")}>
					{t("allCandidates")} <ArrowUpRight size={16} />
				</Link>
			</div>
			<p>{identity("unavailable")}</p>
		</section>
	);
}
type PreviewRow = Pick<
	RosterRow,
	"id" | "scope" | "name" | "track" | "summary"
>;
function SupportList({ rows, role }: { rows: PreviewRow[]; role: Role }) {
	const { t } = useTranslation("shell");
	const mentor = role === "mentor";
	return (
		<section className="dashboard-block">
			<div className="between">
				<h2>{t("support")}</h2>
				<Link to={address(role, "learners")}>
					{t(mentor ? "viewAll" : "allStudents")}
				</Link>
			</div>
			<div className="dashboard-list">
				{!rows.length && <p>{t("noSupport")}</p>}
				{rows
					.slice(0, mentor ? 3 : 2)
					.map(({ id, scope, name, track, summary }) => (
						<div key={id}>
							<Link
								className="dashboard-item support-entry"
								to={address(role, "learners")}
								hash={`learner=${id}&scope=${scope}`}
							>
								<span className="desk-avatar">
									{name
										.trim()
										.split(/\s+/)
										.slice(0, 2)
										.map((n) => n[0])
										.join("")}
								</span>
								<span className="item-copy">
									<strong>{name}</strong>
									<small>
										{track}
										{summary?.total
											? ` · ${t("completePercent", { percent: Math.round((100 * summary.completed) / summary.total) })}`
											: ""}
									</small>
								</span>
								<span className="list-pill warning">
									{t(mentor ? "follow" : "needsHelp")}
								</span>
							</Link>
							{summary && (
								<details className="quick-attention">
									<summary>
										{t("quickLook")} ·{" "}
										{t("supportDetails", {
											blocked: summary.blockers,
											late: summary.overdue,
											pending: summary.pendingReview ?? 0,
										})}
									</summary>
									{summary.total > 0 && (
										<progress
											aria-label={name}
											max={summary.total}
											value={summary.completed}
										/>
									)}
									<Link
										className="jump-link"
										to={address(role, "learners")}
										hash={`learner=${id}&scope=${scope}&view=progress`}
									>
										{t("progressNav")} <ChevronRight size={15} />
									</Link>
								</details>
							)}
						</div>
					))}
			</div>
		</section>
	);
}
function ReviewPanel({
	rows,
	full = false,
}: {
	rows: PreviewRow[];
	full?: boolean;
}) {
	const { t } = useTranslation("shell");
	const pending = rows.filter((r) => r.summary?.pendingReview);
	return (
		<section className="dashboard-block">
			<div className="between">
				<h2>{t(full ? "pendingTasks" : "reviewList")}</h2>
				{!full && (
					<Link to={address("admin", "reviews")}>{t("reviewQueue")}</Link>
				)}
			</div>
			<div className="dashboard-list">
				{pending.length === 0 && <p>{t("queueClear")}</p>}
				{pending.slice(0, full ? pending.length : 3).map((row) => (
					<Link
						className="dashboard-item"
						key={row.id}
						to={address("admin", "learners")}
						hash={`learner=${row.id}&scope=${row.scope}&view=progress`}
					>
						<span className="item-symbol">
							<icons.reviews size={18} />
						</span>
						<span className="item-copy">
							<strong>{row.name}</strong>
							<small>
								{row.track} ·{" "}
								{t("checksWaiting", { count: row.summary?.pendingReview })}
							</small>
						</span>
						<span className="list-pill">{t("pendingCheck")}</span>
					</Link>
				))}
			</div>
		</section>
	);
}
function ActivityChart({
	admin = false,
	days,
}: {
	admin?: boolean;
	days?: Array<{ date: string; confirmed: number }>;
}) {
	const { t, i18n } = useTranslation("shell");
	const max = Math.max(1, ...(days ?? []).map((d) => d.confirmed));
	return (
		<section className="dashboard-block">
			<div className="between">
				<h2>{t("activitySummary")}</h2>
				{admin && <Link to={address("admin", "reports")}>{t("reports")}</Link>}
			</div>
			<div className="panel flow weekly-activity">
				<div className={admin ? "between" : "sr-only"}>
					<div>
						<b>{days?.reduce((n, d) => n + d.confirmed, 0) ?? "—"}</b>
						<small>{t("confirmedThisWeek")}</small>
					</div>
					<span className="list-pill">{t("lastWeek")}</span>
				</div>
				{days ? (
					<div className="daily-bars">
						{days.map(({ date, confirmed }) => (
							<div key={date} title={`${date} · ${confirmed}`}>
								<strong className={admin ? undefined : "sr-only"}>
									{confirmed}
								</strong>
								<i style={{ height: Math.max(2, (confirmed * 92) / max) }} />
								<time dateTime={date}>
									{new Intl.DateTimeFormat(i18n.language, {
										weekday: "narrow",
										timeZone: "UTC",
									}).format(new Date(date))}
								</time>
							</div>
						))}
					</div>
				) : (
					<small>{t("notLive")}</small>
				)}
			</div>
		</section>
	);
}
export function AdminQueue() {
	return <Snapshot workspace="admin" queue />;
}
function Snapshot({
	workspace: role,
	queue = false,
}: {
	workspace: Role;
	queue?: boolean;
}) {
	const { t: cohort } = useTranslation("cohorts");
	const [size, resize] = usePageSize();
	const [history, move] = useState<string[]>([]);
	const after = history.at(-1);
	const { t } = useTranslation("shell");
	const [data, show] = useState<
		ReturnType<typeof roster.parse> &
			Partial<ReturnType<typeof staffTotals.parse>>
	>();
	const [failed, fail] = useState(false);
	const [revision, retry] = useState(0);
	useEffect(() => {
		const ctrl = new AbortController();
		api
			.GET("/api/v1/enrollments", {
				params: {
					query: {
						state: "active",
						attention: queue ? "awaiting" : undefined,
						size,
						after,
						workspace:
							role === "mentor" || role === "lead" || role === "admin"
								? role
								: undefined,
					},
				},
				cache: revision ? "reload" : "no-store",
				signal: ctrl.signal,
			})
			.then(async ({ data }) => {
				const result = roster.parse(data);
				const totals =
					!queue && (result.next || role === "admin")
						? staffTotals.parse(
								(
									await api.GET("/api/v1/staff/totals", {
										cache: "no-store",
										signal: ctrl.signal,
									})
								).data,
							)
						: {};
				if (!ctrl.signal.aborted) show({ ...result, ...totals });
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [revision, size, after, queue, role]);
	useWorkCount(
		failed || queue || !data
			? undefined
			: (data.academy?.pending ??
					(data.next
						? data.measured === data.total
							? data.checks
							: undefined
						: data.items.reduce(
								(n, row) => n + (row.summary?.pendingReview ?? 0),
								0,
							))),
	);
	if (failed)
		return (
			<Problem
				state="error"
				retry={() => {
					fail(false);
					retry(revision + 1);
				}}
			/>
		);
	if (!data) return <Loading />;
	if (queue)
		return (
			<>
				<ReviewPanel rows={data.items} full />
				<CursorPager
					history={history}
					move={move}
					size={size}
					resize={resize}
					next={data.next}
				/>
			</>
		);
	const cohortName =
		data.items.length &&
		!data.next &&
		data.items.every((r) => r.cohort === data.items[0].cohort)
			? data.items[0].cohort
			: undefined;
	const summaries = data.items.flatMap((r) => (r.summary ? [r.summary] : []));

	const { length: contributors } = summaries.filter((x) => x.total > 0);
	const average =
		contributors && !data.next
			? Math.round(
					summaries.reduce(
						(v, x) => v + (x.total ? (100 * x.completed) / x.total : 0),
						0,
					) / contributors,
				)
			: null;
	const academy = role === "admin" ? data.academy : undefined;
	const complete = (!academy && !data.next) || data.measured === data.total;
	const progress =
		academy || data.next
			? data.average == null
				? null
				: Math.round(data.average)
			: average;
	const metrics = [
		[
			UsersRound,
			role === "mentor" ? "assignedLearners" : "activeCount",
			data.total ?? data.items.length,
		],
		[
			GraduationCap,
			academy ? "releasedCompletion" : "avgProgress",
			!complete || progress === null ? "—" : `${progress}%`,
		],
		[
			Clock3,
			academy ? "pendingSubmissions" : "checkReviews",
			academy?.pending ??
				(!complete
					? "—"
					: (data.checks ??
						summaries.reduce((n, v) => n + (v.pendingReview ?? 0), 0))),
		],
		[
			Flag,
			"attentionCount",
			!complete
				? "—"
				: (data.attention ??
					summaries.filter((x) => x.blockers || x.overdue).length),
		],
	] as const;
	const rows = data.items
		.filter(
			(r) =>
				r.summary?.blockers || r.summary?.overdue || r.summary?.pendingReview,
		)
		.sort(
			(a, b) =>
				(b.summary?.blockers ?? 0) - (a.summary?.blockers ?? 0) ||
				(b.summary?.overdue ?? 0) - (a.summary?.overdue ?? 0),
		);
	return (
		<>
			{role === "lead" && (
				<div className="profile-heading">
					<div className="cat-title">
						<span className="staff-caption">
							{cohortName && `${cohortName} · `}
							{t("lead")}
						</span>
						<h1>{t("leadTitle")}</h1>
						<p>{t("leadIntro")}</p>
					</div>
					{cohortName && (
						<span className="list-pill">
							{cohortName} · {t("programActive")}
						</span>
					)}
				</div>
			)}

			{!complete && (
				<Link className="jump-link" to={address(role, "reports")}>
					{t("partialMetrics", {
						measured: data.measured ?? 0,
						total: data.total ?? 0,
					})}
				</Link>
			)}
			{!academy && data.next && <p>{t("partial", { n: data.items.length })}</p>}
			{academy && (
				<div className="academy-links">
					<Link to={address("admin", "cohorts")}>
						{t("activeCohortCount", { count: academy.cohorts })}
						<ChevronRight size={16} />
					</Link>
					<Link to={address("admin", "learners")}>
						{t("uniqueLearners", { count: academy.learners })}
						<ChevronRight size={16} />
					</Link>
					<Link to={address("admin", "reports")}>
						{t("reports")}
						<ChevronRight size={16} />
					</Link>
				</div>
			)}
			<div className="overview-metrics">
				{metrics.map(([Icon, key, value], index) => (
					<div key={key} className="panel">
						{role === "lead" ? (
							<span className="item-symbol">
								<Icon size={19} />
							</span>
						) : (
							<Icon size={19} />
						)}
						<small>{t(key)}</small>
						<b>{value}</b>
						{role === "lead" && (
							<small>
								{index === 0
									? t("totalTracks", {
											count:
												data.tracks ??
												new Set(data.items.map((r) => r.track)).size,
										})
									: index === 1
										? cohortName &&
											data.items[0]?.day &&
											data.items[0].day > 0 &&
											data.items[0].day <= (data.items[0].days ?? 0)
											? cohort("profileDay", {
													day: data.items[0].day,
													total: data.items[0].days,
												})
											: t("growth")
										: index === 2
											? t("trackRange")
											: t("growth")}
							</small>
						)}
						{role === "admin" && (
							<small>
								{index === 0
									? t("trackGroups", {
											count:
												data.tracks ??
												new Set(data.items.map((r) => r.scope)).size,
										})
									: t(
											index === 1
												? "releasedBasis"
												: index === 2
													? "reviewBasis"
													: "trackRange",
										)}
							</small>
						)}
					</div>
				))}
			</div>
			<div className="dashboard-panes">
				<div className="flow">
					{role === "lead" && <ActivitySummary role={role} rows={data.items} />}
					{role === "mentor" && <ActivityChart days={data.activity} />}
					{role === "admin" && <ActivityChart admin days={data.activity} />}
					{role === "lead" ? (
						<>
							<Delivery role={role} />
							<SupportList
								role={role}
								rows={rows.filter(
									(r) => r.summary?.blockers || r.summary?.overdue,
								)}
							/>
						</>
					) : (
						<SupportList
							rows={
								academy?.support ??
								rows.filter((r) => r.summary?.blockers || r.summary?.overdue)
							}
							role={role}
						/>
					)}
				</div>
				<div className="flow">
					{role === "mentor" ? (
						<>
							<Reviews compact />
							<MentorPanels />
							<Delivery role={role} />
						</>
					) : (
						<>
							{role === "lead" && <ActivityChart days={data.activity} />}
							{role === "admin" ? (
								<ReviewPanel rows={academy?.reviews ?? rows} />
							) : (
								<section className="dashboard-block">
									<h2>{t("reviewDecisions")}</h2>
									<div className="dashboard-list">
										<Link
											className="dashboard-item decision"
											to={address(role, "graduation")}
										>
											<span className="item-symbol">
												<GraduationCap size={18} />
											</span>
											<span className="item-copy">
												<strong>{t("graduationCheck")}</strong>
												<small>{t("reviewMissing")}</small>
											</span>
											<ChevronRight size={16} />
										</Link>
										<Link
											className="dashboard-item decision"
											to={address(role, "content")}
										>
											<span className="item-symbol">
												<icons.content size={18} />
											</span>
											<span className="item-copy">
												<strong>{t("curriculumVersion")}</strong>
												<small>{t("reviewHistory")}</small>
											</span>
											<ChevronRight size={16} />
										</Link>
									</div>
								</section>
							)}
							{role === "admin" && (
								<>
									<Delivery role={role} />
									{academy?.integrationSetup && (
										<PlatformChecks setup={academy.integrationSetup} />
									)}
								</>
							)}
						</>
					)}
				</div>
			</div>
		</>
	);
}
const topics = {
	community: "channels",
	reviews: "assignedWork",
	teams: "cohortTeams",
	workshops: "scheduledSessions",
	competencies: "skills",
	defence: "defenceList",
	reports: "performance",
	graduation: "eligibility",
	audit: "history",
	candidates: "pool",
} as const;
export function Pending({ page }: { page: Page }) {
	const { t } = useTranslation("shell");
	const { t: identity } = useTranslation("identity");
	const Icon = icons[page];
	return (
		<section className="panel pending-space">
			<span className="desk-avatar">
				<Icon size={24} />
			</span>
			<h2>{t(topics[page as keyof typeof topics] ?? page)}</h2>
			<p>{identity("unavailable")}</p>
		</section>
	);
}
export function Overview(props: { role: Role; name: string }) {
	return (
		<OverviewHeader>
			<OverviewBody {...props} />
		</OverviewHeader>
	);
}
function OverviewBody({ role, name }: { role: Role; name: string }) {
	const { talent } = useContext(WorkspaceFeatures);
	const { t } = useTranslation("shell");
	const { t: l } = useTranslation("learning");
	if (role === "learner") return null;
	if (role === "lead")
		return (
			<div className="flow desk lead-home">
				<Snapshot workspace={role} />
			</div>
		);
	const hour = (new Date().getUTCHours() + 1) % 24;
	return (
		<div className="flow desk">
			<div className="flow desk-heading">
				<span className="meta">
					{t(role)}
					{role === "talent" ? (
						<span className="cat-tag talent-label">{t("restrictedArea")}</span>
					) : (
						` · ${t("workspace")}`
					)}
				</span>
				<h1>
					{role === "mentor"
						? l(hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening", {
								name: name.split(" ")[0],
							})
						: t(`${role}Title` as const)}
				</h1>
				<p>{t(`${role}Intro` as const)}</p>
			</div>
			{role === "talent" || role === "evaluator" ? (
				role === "talent" && talent ? (
					<TalentPool page="overview" />
				) : (
					<ReviewOverview talent={role === "talent"} />
				)
			) : (
				<Snapshot workspace={role} />
			)}
		</div>
	);
}
function PlatformChecks({
	setup,
}: {
	setup: Record<"github" | "monitoring" | "storage" | "mail", boolean>;
}) {
	const { t } = useTranslation("shell");
	const [result, set] = useState<"busy" | "healthReady" | "healthFailed">();
	async function check() {
		set("busy");
		try {
			const r = await api.GET("/health/ready", {
				cache: "no-store",
				signal: AbortSignal.timeout(8000),
			});
			set(r.data?.status === "ready" ? "healthReady" : "healthFailed");
		} catch {
			set("healthFailed");
		}
	}
	return (
		<section className="panel flow">
			<h2>{t("checksTitle")}</h2>
			<p>{t("setupOnly")}</p>
			{(["storage", "mail", "github", "monitoring"] as const).map((k) => (
				<div className="between" key={k}>
					<strong>{t(k)}</strong>
					<span className={setup[k] ? "list-pill" : "list-pill warning"}>
						{t(setup[k] ? "configured" : "missingConfig")}
					</span>
				</div>
			))}
			<button
				className="staff-action"
				type="button"
				disabled={result === "busy"}
				aria-busy={result === "busy"}
				onClick={check}
			>
				{t("healthRetry")}
			</button>
			{result && result !== "busy" && <output>{t(result)}</output>}
		</section>
	);
}
