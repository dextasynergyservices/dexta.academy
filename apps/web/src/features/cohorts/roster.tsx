import {
	type enrollmentAction,
	enrollmentState,
	matrix,
	projectTotals,
	type RosterRow,
	roster,
	rosterSort,
	staffList,
	transferPreview,
} from "@dexta/pkg-contracts";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
	Award,
	BriefcaseBusiness,
	CalendarCheck,
	ChartNoAxesColumn,
	ChevronRight,
	ClipboardCheck,
	Ellipsis,
	NotebookPen,
	UserPlus,
	UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { askDiscard } from "@/components/ui/discard";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { ensureOk, type Issue, issue } from "@/lib/feedback";
import { LearnerSupport } from "../assessments/track-report";
import { FilterSheet } from "../filter-sheet";
import { Directory } from "../identity/directory";
import {
	ActiveFilters,
	Columns,
	SortLabel,
	useChoice,
	useReturnScroll,
} from "../list-tools";
import { CursorPager, usePageSize } from "../pagination";
import { address, type Role } from "../shell/navigation";
import { Feedback, Loading, Problem, Success } from "../shell/states";
import { ScopePicker } from "../shell/track-picker";
import { EnrollmentPicker } from "./enrollment-picker";
import { Evidence, useEvidence } from "./progress-evidence";
import "../programs/catalogue.css";

type Scopes = ReturnType<typeof staffList.parse>["scopes"];
type Mode = ReturnType<typeof enrollmentAction.parse> | "enroll";
export default function Roster({
	self,
	mentor,
	role,
}: {
	self: string;
	mentor: boolean;
	role: Role;
}) {
	const { t } = useTranslation(["cohorts", "identity"]);
	const [scopes, assign] = useState<Scopes>([]);
	const hash = useLocation({ select: (l) => l.hash });
	const [targetScope, setTargetScope] = useState("");
	const [enrollmentNotice, notifyEnrollment] = useState("");

	const [scope, choose] = useState(
		() => new URLSearchParams(hash).get("scope") ?? "",
	);
	const profileHash = (id: string) =>
		new URLSearchParams({
			learner: id,
			...(scope ? { scope } : {}),
		}).toString();
	const groups = ["allRows", "delayed", "blocked", "awaiting"] as const;
	const [quick, refine] = useChoice("attention", groups, "allRows");
	const [sort, order] = useChoice("rosterSort", rosterSort.options, "name");
	const [progressColumn, progressChoice] = useChoice(
		"progress",
		["show", "hide"] as const,
		"show",
	);
	const [reviewColumn, reviewChoice] = useChoice(
		"reviews",
		["show", "hide"] as const,
		"show",
	);
	const [marked, mark] = useState<string[]>([]);
	const [loading, markLoading] = useState(true);
	const [q, search] = useState("");
	const [status, filter] = useChoice(
		"status",
		["", ...enrollmentState.options] as const,
		"",
	);
	const state = status || undefined;
	const [size, resize] = usePageSize();
	const [pages, move] = useState<string[]>([]);
	const [data, show] = useState<ReturnType<typeof roster.parse>>();
	const [error, fail] = useState<Issue>();
	const [detailError, failDetail] = useState<Issue>();
	const { t: s } = useTranslation("shell");

	const follow = new URLSearchParams(hash).get("learner");
	const detailed = new URLSearchParams(hash).get("view") === "progress";
	useReturnScroll(!!follow);
	const evidence = useEvidence(follow);
	const [profile, inspect] = useState<RosterRow>();
	const [counts, setCounts] = useState<{
		id: string;
		total: number;
		reviewed: number;
	}>();
	useEffect(() => {
		setCounts(undefined);
		if (!profile) return;
		const controller = new AbortController();
		const id = profile.id;
		api
			.GET("/api/v1/enrollments/{id}/project-totals", {
				params: { path: { id } },
				signal: controller.signal,
				cache: "no-store",
			})
			.then((r) => {
				if (!controller.signal.aborted)
					setCounts({ id, ...projectTotals.parse(r.data) });
			})
			.catch(() => {
				if (!controller.signal.aborted) setCounts(undefined);
			});
		return () => controller.abort();
	}, [profile]);
	const [average, setAverage] = useState<{ id: string; score: number }>();
	useEffect(() => {
		if (!profile || role !== "lead") return;
		const ctrl = new AbortController();
		api
			.GET("/api/v1/academic-tracks/{id}/competencies", {
				params: { path: { id: profile.scope } },
				cache: "no-store",
				signal: ctrl.signal,
			})
			.then((r) => {
				if (ctrl.signal.aborted) return;
				const score = matrix.parse(r.data).find((p) => p.id === profile.id)
					?.grade?.assessments;
				setAverage(score == null ? undefined : { id: profile.id, score });
			})
			.catch(() => {
				if (!ctrl.signal.aborted) setAverage(undefined);
			});
		return () => ctrl.abort();
	}, [profile, role]);
	const [actions, menu] = useState<RosterRow>();
	const [support, openSupport] = useState<RosterRow>();
	const supportScope = scopes.find((x) => x.id === support?.scope);
	const navigate = useNavigate();

	const [filters, toggleFilters] = useState(false);
	const [phone, setPhone] = useState(
		() => matchMedia("(max-width: 767px)").matches,
	);
	useEffect(() => {
		const media = matchMedia("(max-width: 767px)");
		const resize = () => {
			menu(undefined);
			setPhone(media.matches);
			toggleFilters(false);
		};
		media.addEventListener("change", resize);
		return () => media.removeEventListener("change", resize);
	}, []);
	function choices(row: RosterRow) {
		const profile = (): void =>
			void navigate({ to: ".", hash: profileHash(row.id) });
		const items = [
			{
				label: phone ? t("learnerProfile") : t("viewProfile"),
				Icon: UserRound,
				run: profile,
			},
			{
				label: t("viewProgress"),
				Icon: ChartNoAxesColumn,
				run: () =>
					void navigate({
						to: ".",
						hash: `${profileHash(row.id)}&view=progress`,
					}),
			},
		];
		if (row.state === "active")
			items.push({
				label: t("supportPlan"),
				Icon: NotebookPen,
				run: () => openSupport(row),
			});
		items.push({
			label: t("reviewSkills"),
			Icon: Award,
			run: () =>
				void navigate({
					to: address(role, "competencies"),
					hash: `learner=${row.id}&scope=${row.scope}`,
				}),
		});
		if (!mentor)
			items.push({
				label: s("assignTeam"),
				Icon: UserPlus,
				run: () =>
					void navigate({
						to: address(role, "teams"),
						hash: `learner=${row.id}`,
					}),
			});
		return items.map(({ label, Icon, run }) =>
			phone ? (
				<button
					key={label}
					type="button"
					onClick={() => {
						menu(undefined);
						run();
					}}
				>
					<Icon size={17} />
					{label}
					<ChevronRight size={15} />
				</button>
			) : (
				<DropdownMenuItem key={label} onClick={run}>
					<Icon size={16} />
					{label}
				</DropdownMenuItem>
			),
		);
	}
	const [invite, showInvite] = useState(false);
	const [selected, select] = useState<RosterRow>();
	const [dirtyEnrollment, dirty] = useState(false);
	const [mode, open] = useState<Mode>();
	const [version, bump] = useState(0);
	const [saving, busy] = useState(false);
	const [problem, warn] = useState(false);
	const after = pages.at(-1);
	const [downloadError, report] = useState(false);
	async function exportRoster() {
		busy(true);
		report(false);
		try {
			const result = await api.POST("/api/v1/enrollments/export", {
				body: {
					scope,
					q,
					state,
					ids: marked.length ? marked : undefined,
					attention: quick === "allRows" ? undefined : quick,
				},
			});
			if (!result.data) throw Error();
			const link = document.createElement("a");
			link.href = URL.createObjectURL(
				new Blob(["\ufeff", result.data.csv], {
					type: "text/csv;charset=utf-8",
				}),
			);
			link.download = "roster.csv";
			link.click();
			setTimeout(() => URL.revokeObjectURL(link.href), 1000);
		} catch {
			report(true);
		} finally {
			busy(false);
		}
	}
	useEffect(() => {
		const ctrl = new AbortController();
		markLoading(true);
		fail(undefined);
		const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(15000)]);
		const timer = setTimeout(async () => {
			try {
				const [members, assignments] = await Promise.all([
					api.GET("/api/v1/enrollments", {
						params: {
							query: {
								sort,
								workspace:
									role === "admin" || role === "lead" || role === "mentor"
										? role
										: undefined,
								q,
								state,
								attention: quick === "allRows" ? undefined : quick,
								scope: scope || undefined,
								size,
								after,
							},
						},
						signal,
						cache: version ? "reload" : "no-store",
					}),
					api.GET("/api/v1/staff", { signal }),
				]);
				if (ctrl.signal.aborted) return;
				ensureOk(members.response);
				ensureOk(assignments.response);
				assign(staffList.parse(assignments.data).scopes);
				show(roster.parse(members.data));
				markLoading(false);
				fail(undefined);
			} catch (e) {
				if (!ctrl.signal.aborted) {
					markLoading(false);
					fail(issue(e));
				}
			}
		}, 200);
		return () => {
			clearTimeout(timer);
			ctrl.abort();
		};
	}, [q, scope, state, quick, size, after, version, role, sort]);
	useEffect(() => {
		menu(undefined);
		inspect(undefined);
		failDetail(undefined);
		if (!follow) return;
		const ctrl = new AbortController();
		api
			.GET("/api/v1/enrollments/{id}", {
				params: { path: { id: follow } },
				signal: ctrl.signal,
				cache: version ? "reload" : "no-store",
			})
			.then((r) => {
				if (!ctrl.signal.aborted) {
					ensureOk(r.response);
					const row = roster.parse(r.data).items[0];
					if (!row) throw Error();
					inspect(row);
				}
			})
			.catch((e) => {
				if (!ctrl.signal.aborted) failDetail(issue(e));
			});
		return () => ctrl.abort();
	}, [follow, version]);
	const [plan, preview] = useState<ReturnType<typeof transferPreview.parse>>();
	const [mapping, match] = useState<Record<string, string>>({});
	async function review(destination: string) {
		preview(undefined);
		match({});
		warn(false);
		if (!selected || !destination) return;
		busy(true);
		try {
			const result = await api.POST(
				"/api/v1/enrollments/{id}/transfer-preview",
				{ params: { path: { id: selected.id } }, body: { destination } },
			);
			preview(transferPreview.parse(result.data));
		} catch {
			warn(true);
		} finally {
			busy(false);
		}
	}
	function close() {
		preview(undefined);
		match({});
		warn(false);
		open(undefined);
		select(undefined);
	}
	async function submit(form: FormData) {
		if (mode === "enroll" || !mode || saving || (mode === "transfer" && !plan))
			return;
		const reason = String(form.get("reason"));
		const destination = form.get("destination")?.toString();
		busy(true);
		warn(false);
		try {
			const result =
				selected &&
				(await api.PATCH("/api/v1/enrollments/{id}", {
					params: { path: { id: selected.id } },
					body: {
						reason,
						action: mode,
						revision: selected.revision,
						credit:
							mode === "transfer" && plan?.source && plan.target
								? {
										source: plan.source,
										target: plan.target,
										matches: Object.entries(mapping)
											.filter(([, to]) => to)
											.map(([from, to]) => ({ from, to })),
									}
								: undefined,
						destination,
					},
				}));
			if (!result?.data) throw Error();
			close();
			move([]);
			bump((v) => v + 1);
		} catch {
			warn(true);
		} finally {
			busy(false);
		}
	}
	const available = scopes.filter((s) => s.canManage);
	const owner = available.find((s) => s.id === selected?.scope);
	const destinations = available.filter(
		(s) => s.id !== selected?.scope && s.cohortId === owner?.cohortId,
	);
	const failure = detailError ?? error;
	if (failure)
		return <Feedback error={failure} retry={() => bump((v) => v + 1)} />;
	if (!data) return <Loading layout="table" />;
	if (follow && profile?.id !== follow) return <Loading />;
	const visible = data.items;
	const selectable = !mentor && available.some((x) => x.id === scope);
	const checked = visible.filter((row) => marked.includes(row.id)).length;
	const remaining = visible.filter((row) => !marked.includes(row.id));
	const resetPage = () => {
		move([]);
		mark([]);
	};
	const filtersApplied = Boolean(q || scope || state || quick !== "allRows");
	const sortLabel = (field: "name" | "track" | "state", label: string) => (
		<SortLabel
			label={label}
			direction={
				sort === field ? "asc" : sort === `-${field}` ? "desc" : undefined
			}
			change={() => {
				order(sort === field ? `-${field}` : field);
				move([]);
			}}
		/>
	);
	const selectPage = (
		<label className="mark-page">
			<input
				type="checkbox"
				disabled={
					loading ||
					!visible.length ||
					(checked !== visible.length && marked.length + remaining.length > 500)
				}
				ref={(node) => {
					if (node)
						node.indeterminate = checked > 0 && checked < visible.length;
				}}
				checked={!!visible.length && checked === visible.length}
				onChange={(e) =>
					mark(
						e.target.checked
							? [...marked, ...remaining.map((row) => row.id)]
							: marked.filter((id) => !visible.some((row) => row.id === id)),
					)
				}
			/>
			{s("selectPage")}
		</label>
	);
	const progress = profile?.summary;
	const attention = !!(
		progress?.blockers ||
		progress?.overdue ||
		evidence.data?.support.length
	);
	const sessions = evidence.data?.sessions;
	const work = evidence.data?.work.filter((item) => item.kind !== "project");
	const active = profile?.state === "active" && progress?.total;
	return (
		<section
			className={
				mentor ? "flow catalogue mentor-list" : "flow catalogue staff-roster"
			}
		>
			{support && (
				<Dialog
					open
					onOpenChange={(v) => {
						if (!v) openSupport(undefined);
					}}
				>
					<DialogContent>
						<DialogTitle>
							{t("supportPlan")} · {support.name}
						</DialogTitle>
						<p>
							{support.track} · {support.cohort}
						</p>
						{supportScope ? (
							<LearnerSupport
								key={support.id}
								scope={support.scope}
								cohort={supportScope.cohortId}
								id={support.id}
								mentor={mentor}
								onSaved={evidence.retry}
							/>
						) : (
							<Problem state="restricted" />
						)}
					</DialogContent>
				</Dialog>
			)}
			{follow && profile ? (
				<>
					<Link
						className="jump-link"
						to="."
						hash={scope ? `scope=${scope}` : ""}
					>
						&larr; {s(mentor ? "myLearners" : "cohortRoster")}
					</Link>
					<div className="profile-heading record-head">
						<div className="cat-title">
							<span className="staff-caption">
								{profile.cohort} · {s(role)}
							</span>
							<h1>{profile.name}</h1>
							<p>
								{profile.track} · {profile.cohort}
							</p>
						</div>
						<span
							className={
								active
									? attention
										? "list-pill warning"
										: "list-pill profile-good"
									: "list-pill"
							}
						>
							{active
								? t(attention ? "supportNeeded" : "onTrack")
								: t(profile.state)}
						</span>
					</div>
					<div className="cat-actions">
						{[false, true].map((detail) => (
							<Link
								key={String(detail)}
								to="."
								hash={
									profileHash(profile.id) + (detail ? "&view=progress" : "")
								}
								aria-current={detail === detailed ? "page" : undefined}
								className={detail === detailed ? "action" : "staff-action"}
							>
								{t(detail ? "viewProgress" : "viewProfile")}
							</Link>
						))}
					</div>
					<div className="overview-metrics profile-metrics record-metrics">
						{(
							[
								[
									ChartNoAxesColumn,
									"progressMetric",
									progress?.total
										? Math.round((100 * progress.completed) / progress.total) +
											"%"
										: "—",
									profile.day &&
									profile.days &&
									profile.day > 0 &&
									profile.day <= profile.days
										? t("profileDay", { day: profile.day, total: profile.days })
										: t("requiredLessons"),
								],
								[
									ClipboardCheck,
									role === "lead" ? "assessmentMetric" : "assignedChecks",
									average?.id === profile.id
										? `${average.score.toFixed(1)}%`
										: role !== "lead" && work?.length
											? `${work.filter((x) => x.submitted).length}/${work.length}`
											: "—",
									t(role === "lead" ? "publishedAverage" : "submittedWork"),
								],
								[
									CalendarCheck,
									"attendanceMetric",
									sessions?.length
										? `${sessions.filter((x) => x.credited).length}/${sessions.length}`
										: "—",
									t("workshopCredit"),
								],
								[
									BriefcaseBusiness,
									"projectMetric",
									counts?.id === profile.id
										? `${counts.reviewed}/${counts.total}`
										: "—",
									t("reviewedProjects"),
								],
							] as const
						).map(([Icon, key, value, caption]) => (
							<section className="panel" key={key}>
								<span className="item-symbol">
									<Icon size={18} />
								</span>
								<small>{t(key)}</small>
								<b>
									{value === "—" ? (
										<>
											<span aria-hidden="true">—</span>
											<span className="sr-only">{s("notLive")}</span>
										</>
									) : (
										value
									)}
								</b>
								<small>{caption}</small>
							</section>
						))}
					</div>
					{detailed && (
						<Evidence result={evidence} profile={profile} role={role} />
					)}
					{!detailed && evidence.failed && (
						<Problem state="error" retry={evidence.retry} />
					)}
					<div className="dashboard-panes profile-columns record-grid">
						<section className="dashboard-block">
							<h2>{t("learningRecord")}</h2>
							<div className="dashboard-list">
								{(
									[
										[
											ChartNoAxesColumn,
											"curriculumRecord",
											progress?.total
												? t("lessonRatio", {
														done: progress.completed,
														total: progress.total,
													})
												: s("notLive"),
											progress?.overdue ? t("overdue") : t(profile.state),
										],
										[
											ClipboardCheck,
											"checkRecord",
											t("pendingReview"),
											progress?.pendingReview ?? "—",
										],
										[
											NotebookPen,
											"mentorFeedback",
											t("blockers"),
											progress?.blockers ?? "—",
										],
									] as const
								).map(([Icon, key, subtitle, status]) => (
									<div className="dashboard-item" key={key}>
										<span className="item-symbol">
											<Icon size={18} />
										</span>
										<div className="item-copy">
											<strong>{t(key)}</strong>
											<small>{subtitle}</small>
										</div>
										<span className="list-pill">{status}</span>
										{key === "curriculumRecord" && !!progress?.total && (
											<progress
												aria-label={t("curriculumRecord")}
												value={progress.completed}
												max={progress.total}
											/>
										)}
									</div>
								))}
							</div>
						</section>
						<section className="dashboard-block">
							<h2>{t("supportActions")}</h2>
							<div className="panel flow profile-actions">
								{!detailed && (
									<Link
										className="staff-action"
										to="."
										hash={`${profileHash(profile.id)}&view=progress`}
									>
										{s("academicEvidence")}
									</Link>
								)}
								{profile.state === "active" && (
									<button
										type="button"
										className="action"
										onClick={() => openSupport(profile)}
									>
										{t("supportPlan")}
									</button>
								)}
								<Link
									className="staff-action"
									to={address(role, "competencies")}
									hash={`learner=${profile.id}&scope=${profile.scope}`}
								>
									{t("reviewSkills")}
								</Link>
								{!mentor && profile.canManage && (
									<button
										type="button"
										className="staff-action"
										onClick={() => select(profile)}
									>
										{t("manageEnrollment")}
									</button>
								)}
							</div>
						</section>
					</div>
				</>
			) : (
				<>
					<ScopePicker
						label={t("scope")}
						options={scopes}
						all={t("scopes")}
						value={scope}
						choose={(id) => {
							choose(id);
							resetPage();
						}}
					/>
					<div className="cat-head roster-toolbar">
						<div className="cat-title">
							{!mentor && <span className="meta">{t("roster")}</span>}
							<h1>{s(mentor ? "myLearners" : "cohortRoster")}</h1>
							<p>{t(mentor ? "assignedIntro" : "manageIntro")}</p>
						</div>

						{!mentor && (
							<button
								className="action"
								type="button"
								onClick={() => showInvite(true)}
							>
								<UserPlus size={16} />
								{t("inviteLearner")}
							</button>
						)}

						{!mentor && (
							<Link className="jump-link" to={address(role, "cohorts")}>
								{t("cohortsLink")}
								<ChevronRight size={16} />
							</Link>
						)}
						{!mentor && available.length > 0 && (
							<button
								type="button"
								className="roster-enroll"
								onClick={() => {
									notifyEnrollment("");
									setTargetScope(
										available.find((x) => x.id === scope)?.id ??
											(available.length === 1 ? available[0].id : ""),
									);

									open("enroll");
								}}
							>
								<UserPlus size={16} />
								{t("enroll")}
							</button>
						)}
					</div>
					{!mentor && !loading && available.length === 0 && (
						<p className="panel">{t("needsCohort")}</p>
					)}
					{enrollmentNotice && <Success>{enrollmentNotice}</Success>}
					<div id="mentor-filters" className="list-toolbar">
						<div className="flow">
							<div className="cat-head">
								<input
									type="search"
									aria-label={t("find")}
									placeholder={t("find")}
									maxLength={100}
									value={q}
									onChange={(e) => {
										search(e.target.value);
										resetPage();
									}}
								/>
								{!phone && (
									<select
										aria-label={t("all")}
										value={state ?? ""}
										onChange={(e) => {
											filter(
												enrollmentState.safeParse(e.target.value).data ?? "",
											);
											resetPage();
										}}
									>
										<option value="">{t("all")}</option>
										{enrollmentState.options.map((s) => (
											<option key={s} value={s}>
												{t(s)}
											</option>
										))}
									</select>
								)}
							</div>
							{mentor && !phone && (
								<button
									type="button"
									className="list-option"
									aria-expanded={filters}
									aria-controls="attention-tabs"
									onClick={() => toggleFilters(!filters)}
								>
									{t("filters")}
								</button>
							)}
							{phone ? (
								<FilterSheet
									apply={resetPage}
									groups={[
										{
											label: t("filterByState"),
											value: status,
											options: (["", ...enrollmentState.options] as const).map(
												(value) => ({ value, label: t(value || "all") }),
											),
											change: (value) =>
												filter(enrollmentState.safeParse(value).data ?? ""),
										},
										{
											label: t("filterByProgress"),
											value: quick,
											options: groups.map((value) => ({
												value,
												label: t(value),
											})),
											change: (value) =>
												refine(
													groups.find((key) => key === value) ?? "allRows",
												),
										},
									]}
								/>
							) : (
								<div hidden={mentor && !filters} id="attention-tabs">
									<div className="roster-groups">
										{groups.map((key) => (
											<button
												type="button"
												key={key}
												aria-pressed={quick === key}
												onClick={() => {
													resetPage();
													refine(key);
												}}
											>
												{t(key)}
											</button>
										))}
									</div>
								</div>
							)}
						</div>
					</div>
					<ActiveFilters
						items={[
							q && {
								id: "query",
								label: q,
								remove: () => {
									search("");
									resetPage();
								},
							},
							state && {
								label: t(state),
								remove: () => {
									filter("");
									resetPage();
								},
							},
							scope && {
								label: scopes.find((x) => x.id === scope)?.name ?? t("scope"),
								remove: () => {
									choose("");
									resetPage();
								},
							},
							quick !== "allRows" && {
								label: t(quick),
								remove: () => {
									refine("allRows");
									resetPage();
								},
							},
						]}
					>
						<select
							className="sort-mobile"
							aria-label={s("sortRecords")}
							value={sort}
							onChange={(e) => {
								order(rosterSort.parse(e.target.value));
								move([]);
							}}
						>
							{rosterSort.options.map((key, i) => (
								<option key={key} value={key}>
									{s(
										(
											[
												"nameUp",
												"nameDown",
												"trackUp",
												"trackDown",
												"stateUp",
												"stateDown",
											] as const
										)[i],
									)}
								</option>
							))}
						</select>
						<Columns
							options={[
								{
									label: t("completionRate"),
									visible: progressColumn === "show",
									toggle: () =>
										progressChoice(progressColumn === "show" ? "hide" : "show"),
								},
								...(mentor
									? []
									: [
											{
												label: t("checksDue"),
												visible: reviewColumn === "show",
												toggle: () =>
													reviewChoice(
														reviewColumn === "show" ? "hide" : "show",
													),
											},
										]),
							]}
						/>
					</ActiveFilters>
					{selectable && (
						<div className="list-selection">
							{selectPage}
							{marked.length > 0 && (
								<>
									<strong aria-live="polite">
										{s("selectedRows", { count: marked.length })}
									</strong>
									<button type="button" onClick={() => mark([])}>
										{s("clearSelection")}
									</button>
								</>
							)}
							{marked.length + remaining.length > 500 && (
								<small>{s("selectionMax")}</small>
							)}
							<button
								className="staff-action"
								type="button"
								disabled={saving || loading || !visible.length}
								onClick={() => void exportRoster()}
							>
								{marked.length ? s("exportSelected") : t("export")}
							</button>
							<small>{t("exportFields")}</small>
							{downloadError && <p role="alert">{t("error")}</p>}
						</div>
					)}
					{!!version && <p role="status">{t("changeSaved")}</p>}
					{loading && <p role="status">{t("refreshing")}</p>}
					<div
						className="cat-list roster-sheet"
						data-pick={selectable}
						data-progress={progressColumn}
						data-reviews={reviewColumn}
						aria-busy={loading}
					>
						<div className="roster-line roster-labels">
							{sortLabel("name", t("student"))}
							{sortLabel("track", s("track"))}
							<span className="roster-meter">{t("completionRate")}</span>
							{!mentor && (
								<span className="roster-score">{t("checksDue")}</span>
							)}
							{sortLabel("state", t("standing"))}
						</div>
						{visible.map((row) => {
							const summary = row.summary;
							const percent = summary?.total
								? Math.round((100 * summary.completed) / summary.total)
								: null;
							return (
								<div
									key={row.id}
									className="roster-wrap"
									data-checked={marked.includes(row.id)}
								>
									{selectable && (
										<label className="mark-row">
											<input
												type="checkbox"
												aria-label={s("selectRow", { name: row.name })}
												checked={marked.includes(row.id)}
												disabled={
													loading ||
													(!marked.includes(row.id) && marked.length >= 500)
												}
												onChange={(e) =>
													mark(
														e.target.checked
															? [...marked, row.id]
															: marked.filter((id) => id !== row.id),
													)
												}
											/>
										</label>
									)}
									<button
										type="button"
										className="roster-line"
										disabled={loading}
										onClick={() =>
											mentor
												? void navigate({
														to: ".",
														hash: profileHash(row.id),
													})
												: select(row)
										}
									>
										<span className="roster-person">
											<span className="desk-avatar">
												{row.name
													.split(/\s+/)
													.slice(0, 2)
													.map((n) => n.charAt(0))
													.join("")}
											</span>
											<strong>{row.name}</strong>
										</span>
										<span className="roster-track">
											{row.track}
											<small>{row.cohort}</small>
										</span>
										<span className="roster-meter">
											{percent === null ? (
												t("na")
											) : (
												<>
													<progress
														aria-label={t("requiredLessons")}
														value={summary?.completed}
														max={summary?.total}
													/>
													<strong>{percent}%</strong>
												</>
											)}
										</span>
										{!mentor && (
											<span className="roster-score" title={t("pendingReview")}>
												{summary?.pendingReview ?? t("na")}
											</span>
										)}
										<span
											className="roster-status"
											data-state={
												row.state === "active" &&
												(summary?.overdue || summary?.blockers)
													? "attention"
													: row.state
											}
										>
											<span className="cat-tag">
												{row.state === "active" &&
												(summary?.overdue || summary?.blockers)
													? s("needsHelp")
													: t(row.state)}
											</span>
											{!!summary?.blockers && (
												<small>
													{t("blocked")} · {summary.blockers}
												</small>
											)}
											{!!summary?.overdue && (
												<small>
													{t("overdue")} · {summary.overdue}
												</small>
											)}
										</span>
									</button>
									{phone ? (
										<button
											type="button"
											className="row-options"
											aria-label={t("actionsFor", { name: row.name })}
											disabled={loading}
											onClick={() => menu(row)}
										>
											<Ellipsis size={18} />
										</button>
									) : (
										<DropdownMenu>
											<DropdownMenuTrigger
												className="row-options"
												aria-label={t("actionsFor", { name: row.name })}
												disabled={loading}
											>
												<Ellipsis size={18} />
											</DropdownMenuTrigger>
											<DropdownMenuContent align="end" className="learner-menu">
												<small>{row.name}</small>
												{choices(row)}
											</DropdownMenuContent>
										</DropdownMenu>
									)}
								</div>
							);
						})}
					</div>
					{!visible.length && !loading && (
						<p className="cat-empty">
							{filtersApplied ? s("noFiltered") : t("noStudents")}
						</p>
					)}
					<CursorPager
						busy={loading}
						history={pages}
						move={move}
						size={size}
						resize={resize}
						next={data.next}
					/>
					{actions && (
						<Dialog
							open
							onOpenChange={(v) => {
								if (!v) menu(undefined);
							}}
						>
							<DialogContent>
								<DialogTitle>{actions.name}</DialogTitle>
								<small>{t("learnerActions")}</small>
								<div className="learner-sheet">{choices(actions)}</div>
							</DialogContent>
						</Dialog>
					)}
					{!mentor && invite && (
						<Dialog open onOpenChange={showInvite}>
							<DialogContent>
								<DialogTitle>{t("inviteLearner")}</DialogTitle>
								<Directory
									inviteOnly
									admin={role === "admin"}
									self={self}
									version={version}
									refresh={() => showInvite(false)}
								/>
							</DialogContent>
						</Dialog>
					)}
				</>
			)}
			{(selected || mode) && (
				<Dialog
					open
					onOpenChange={async (v) => {
						if (!v && !saving && (!dirtyEnrollment || (await askDiscard())))
							close();
					}}
				>
					<DialogContent mobileEditor={mode === "enroll"}>
						<DialogTitle>{mode ? t(mode) : selected?.name}</DialogTitle>
						{selected && (
							<p>
								{selected.name} · {selected.cohort} · {selected.track} ·{" "}
								{t(selected.state)}
							</p>
						)}
						{!mode && selected && (
							<>
								{selected.summary && <EnrollmentProgress selected={selected} />}
								{!mentor && selected.canManage && (
									<div className="cat-actions">
										{selected.canTransfer && destinations.length > 0 && (
											<button type="button" onClick={() => open("transfer")}>
												{t("transfer")}
											</button>
										)}
										{selected.state === "active" && (
											<>
												<button type="button" onClick={() => open("suspend")}>
													{t("suspend")}
												</button>
												<button type="button" onClick={() => open("complete")}>
													{t("complete")}
												</button>
											</>
										)}
										{selected.state === "suspended" && (
											<button type="button" onClick={() => open("reinstate")}>
												{t("reinstate")}
											</button>
										)}
										{["active", "suspended"].includes(selected.state) && (
											<button type="button" onClick={() => open("withdraw")}>
												{t("withdraw")}
											</button>
										)}
									</div>
								)}
							</>
						)}
						{mode === "enroll" && (
							<EnrollmentPicker
								dirty={dirty}
								scopes={available}
								initial={targetScope}
								admin={role === "admin"}
								busy={busy}
								saving={saving}
								onSaved={(id, notice) => {
									notifyEnrollment(notice);
									choose(id);
									move([]);
									close();
									bump((v) => v + 1);
								}}
							/>
						)}
						{mode && mode !== "enroll" && (
							<form
								className="flow"
								onSubmit={(e) => {
									e.preventDefault();
									void submit(new FormData(e.currentTarget));
								}}
							>
								{mode === "transfer" && (
									<ChoiceField
										label={t("destination")}
										required
										name="destination"
										disabled={saving}
										onChange={(e) => void review(e.target.value)}
									>
										<option value="">{t("select")}</option>
										{destinations.map((s) => (
											<option value={s.id} key={s.id}>
												{s.name}
											</option>
										))}
									</ChoiceField>
								)}
								{mode === "transfer" && plan?.required && (
									<fieldset className="flow">
										<legend>{t("credits")}</legend>
										<p>{t("creditPolicy")}</p>
										{plan.completed.map((l) => (
											<div key={l.id} className="panel flow">
												<strong>{l.title}</strong>
												<small>{l.objectives}</small>
												<ChoiceField
													label={t("equivalent")}
													value={mapping[l.id] ?? "pending"}
													onChange={(e) =>
														match({ ...mapping, [l.id]: e.target.value })
													}
												>
													<option disabled value="pending">
														{t("select")}
													</option>
													<option value="">{t("unmatched")}</option>
													{plan.lessons.map((dest) => (
														<option
															value={dest.id}
															key={dest.id}
															disabled={
																dest.id !== mapping[l.id] &&
																Object.values(mapping).includes(dest.id)
															}
														>
															{dest.title}
														</option>
													))}
												</ChoiceField>
												<small>
													{
														plan.lessons.find((d) => d.id === mapping[l.id])
															?.objectives
													}
												</small>
											</div>
										))}
										<label>
											<input type="checkbox" required /> {t("approveCredit")}
										</label>
									</fieldset>
								)}
								<label>
									{t("reason")}
									<textarea
										name="reason"
										minLength={3}
										maxLength={500}
										required
									/>
								</label>
								{problem && <p role="alert">{t("error")}</p>}
								<button
									type="submit"
									className="action"
									disabled={
										saving ||
										(mode === "transfer" &&
											(!plan || plan.completed.some((l) => !(l.id in mapping))))
									}
								>
									{t("confirm")}
								</button>
							</form>
						)}
					</DialogContent>
				</Dialog>
			)}
		</section>
	);
}

function EnrollmentProgress({ selected }: { selected: RosterRow }) {
	const { t } = useTranslation("cohorts");
	if (!selected.summary) return null;
	return (
		<section className="panel flow learner-detail">
			<h3>{t("requiredLessons")}</h3>
			{selected.summary.total ? (
				<>
					<strong>
						{selected.summary.completed} / {selected.summary.total}
					</strong>
					<progress
						aria-label={t("requiredLessons")}
						value={selected.summary.completed}
						max={selected.summary.total}
					/>
					<p>
						{t("overdue")} · {selected.summary.overdue}
					</p>
					<p>
						{t("blockers")} · {selected.summary.blockers}
					</p>
					<p>
						{t("pendingReview")} · {selected.summary.pendingReview ?? 0}
					</p>
				</>
			) : (
				<p>{t("na")}</p>
			)}
		</section>
	);
}
