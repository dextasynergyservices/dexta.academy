import { type RosterRow, roster } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import {
	ArrowUpRight,
	ChevronRight,
	Clock3,
	Flag,
	GraduationCap,
	UsersRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import Reviews from "../assessments/reviews";
import { ActivitySummary, Delivery, MentorPanels } from "./delivery";
import { address, icons, type Page, type Role } from "./navigation";
import { Loading, Problem } from "./states";

function ReviewOverview({ talent }: { talent: boolean }) {
	const { t } = useTranslation("shell");
	const { t: identity } = useTranslation("identity");
	const role = talent ? "talent" : "evaluator";
	const metrics = talent
		? (["assignedCandidates", "packets", "panelReviews", "shortlist"] as const)
		: (["pendingTasks", "doneTasks", "defences", "evidenceTasks"] as const);
	const sections = talent
		? (["candidates"] as const)
		: (["reviews", "defence"] as const);
	return (
		<>
			<div className="overview-metrics">
				{metrics.map((key, index) => {
					const Icon = [
						UsersRound,
						icons.evidence,
						icons.reviews,
						icons.competencies,
					][index];
					return (
						<div className="panel" key={key}>
							<Icon size={18} />
							<small>{t(talent && index === 0 ? "pool" : key)}</small>
							<b>
								<span aria-hidden="true">—</span>
								<span className="sr-only">{t("notLive")}</span>
							</b>
							{talent && (
								<small>
									{t(
										(
											[
												"assignedCandidates",
												"approvedReview",
												"awaitingDecision",
												"humanReview",
											] as const
										)[index],
									)}
								</small>
							)}
						</div>
					);
				})}
			</div>
			{talent && <div className="review-notice">{t("separation")}</div>}
			<div className={talent ? "review-columns" : "dashboard-panes"}>
				{sections.map((page) => {
					const Icon = icons[page];
					return (
						<section className="flow" key={page}>
							<div className="between">
								<h2>
									{t(
										page === "candidates"
											? "assignedPool"
											: page === "reviews"
												? "priority"
												: "defenceList",
									)}
								</h2>
								{page !== "defence" && (
									<Link className="jump-link" to={address(role, page)}>
										{page === "reviews" ? t("viewAll") : t("allCandidates")}
										<ArrowUpRight size={16} />
									</Link>
								)}
							</div>
							{page === "reviews" ? (
								<Reviews evaluator compact />
							) : (
								<div className="panel review-placeholder">
									<Icon size={26} />
									<p>{identity("unavailable")}</p>
								</div>
							)}
						</section>
					);
				})}
			</div>
		</>
	);
}
function SupportList({ rows, role }: { rows: RosterRow[]; role: Role }) {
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
				{rows.slice(0, mentor ? 3 : 2).map(({ id, name, track, summary }) => (
					<Link
						className="dashboard-item support-entry"
						key={id}
						to={address(role, "learners")}
						hash={`learner=${id}`}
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
				))}
			</div>
		</section>
	);
}
function ReviewPanel({
	rows,
	full = false,
}: {
	rows: RosterRow[];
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
						hash={`learner=${row.id}`}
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
	const [history, move] = useState<string[]>([]);
	const after = history.at(-1);
	const { t } = useTranslation("shell");
	const [data, show] = useState<ReturnType<typeof roster.parse>>();
	const [failed, fail] = useState(false);
	const [revision, retry] = useState(0);
	useEffect(() => {
		const ctrl = new AbortController();
		api
			.GET("/api/v1/enrollments", {
				params: { query: { state: "active", after } },
				cache: revision ? "reload" : "no-store",
				signal: ctrl.signal,
			})
			.then(({ data }) => {
				if (!ctrl.signal.aborted) show(roster.parse(data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [revision, after]);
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
				{(after || data.next) && (
					<div className="between">
						<button
							type="button"
							disabled={!after}
							onClick={() => {
								show(undefined);
								move(history.slice(0, -1));
							}}
						>
							{cohort("previous")}
						</button>
						<small>{cohort("pageOnly")}</small>
						<button
							type="button"
							disabled={!data.next}
							onClick={() => {
								if (data.next) {
									show(undefined);
									move([...history, data.next]);
								}
							}}
						>
							{cohort("next")}
						</button>
					</div>
				)}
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
	const average = contributors
		? Math.round(
				summaries.reduce(
					(v, x) => v + (x.total ? (100 * x.completed) / x.total : 0),
					0,
				) / contributors,
			)
		: null;
	const metrics =
		role === "mentor"
			? ([
					[UsersRound, "assignedLearners", data.items.length],
					[icons.reviews, "assignedReview", "—"],
					[icons.competencies, "evidenceTasks", "—"],
					[icons.community, "questionsCount", "—"],
				] as const)
			: ([
					[UsersRound, "activeCount", data.items.length],
					[
						GraduationCap,
						"avgProgress",
						average === null ? "—" : `${average}%`,
					],
					[
						Clock3,
						"pendingTasks",
						summaries.reduce((n, v) => n + (v.pendingReview ?? 0), 0),
					],
					[Flag, role === "lead" ? "gradReady" : "avgScore", "—"],
				] as const);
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
			{role === "mentor" && <Delivery role={role} />}
			{data.next && <p>{t("partial", { n: data.items.length })}</p>}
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
											count: new Set(data.items.map((r) => r.track)).size,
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
											: t("notLive")}
							</small>
						)}
						{role === "admin" && (
							<small>
								{index === 0
									? t("totalTracks", {
											count: new Set(data.items.map((r) => r.track)).size,
										})
									: t(
											index === 1
												? "growth"
												: index === 2
													? "trackRange"
													: "publishedResults",
										)}
							</small>
						)}
					</div>
				))}
			</div>
			<div className="dashboard-panes">
				<div className="flow">
					{role === "lead" && <ActivitySummary role={role} rows={data.items} />}
					{role === "admin" && <ActivityChart admin days={data.activity} />}
					{role === "lead" ? (
						<Delivery role={role} />
					) : (
						<SupportList rows={rows} role={role} />
					)}
				</div>
				<div className="flow">
					{role === "mentor" ? (
						<>
							<MentorPanels />
							<Reviews compact />
						</>
					) : (
						<>
							{role === "lead" && <ActivityChart days={data.activity} />}
							{role === "admin" ? (
								<ReviewPanel rows={rows} />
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
							{role === "admin" && <Delivery role={role} />}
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
export function Overview({ role, name }: { role: Role; name: string }) {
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
				<ReviewOverview talent={role === "talent"} />
			) : (
				<Snapshot workspace={role} />
			)}
		</div>
	);
}
