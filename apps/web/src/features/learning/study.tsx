import type { learningHome, Pathway } from "@dexta/pkg-contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	ArrowUpRight,
	BookOpen,
	BriefcaseBusiness,
	CalendarDays,
	ChartNoAxesColumn,
	Check,
	ChevronRight,
	ChevronsUpDown,
	CirclePlay,
	Clock3,
	CodeXml,
	GraduationCap,
	Layers3,
	LayoutGrid,
	LockKeyhole,
	PenTool,
	Search,
	SlidersHorizontal,
	Trophy,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TestPage, Tests, useTests } from "../assessments/learner";
import { Ranking } from "../assessments/ranking";
import { TeamTeaser } from "../teams/data";
import Teams from "../teams/workspace";
import { Agenda } from "./agenda";
import { completion } from "./completion";
import { CalendarPanel, dateKey, displayDate, plusDays } from "./month";
import "./study.css";
import "./lesson.css";
import "./courses.css";
import { resumeLesson } from "./resume";

type Paths = ReturnType<typeof learningHome.parse>["paths"];
type Lesson = Pathway["lessons"][number];
type Tab = "overview" | "learn" | "calendar" | "progress";
export function TrackIcon({
	track,
	size = 20,
}: {
	track: string;
	size?: number;
}) {
	const Icon = /engineer/i.test(track)
		? CodeXml
		: /graphic/i.test(track)
			? PenTool
			: Layers3;
	return <Icon aria-hidden="true" size={size} strokeWidth={1.7} />;
}
export function TrackPicker({
	paths,
	current,
	choose,
	online,
}: {
	paths: Paths;
	current: Paths[number];
	choose: (id: string) => void;
	online: boolean;
}) {
	const { t } = useTranslation("learning");
	const [open, set] = useState(false);
	return (
		<>
			<button
				type="button"
				className="path-picker"
				aria-label={`${t("chooseTrack")} · ${current.track}`}
				aria-haspopup="dialog"
				disabled={!online || paths.length === 1}
				onClick={() => set(true)}
			>
				<TrackIcon track={current.track} />
				<span>{current.track}</span>
				{paths.length > 1 && <ChevronsUpDown size={16} />}
			</button>
			<Dialog open={open} onOpenChange={set}>
				<DialogContent>
					<DialogTitle>{t("chooseTrack")}</DialogTitle>
					<div className="path-options">
						{paths.map((p) => (
							<button
								key={p.id}
								type="button"
								aria-pressed={current.id === p.id}
								onClick={() => {
									set(false);
									if (current.id !== p.id) choose(p.id);
								}}
							>
								<span className="tile-icon">
									<TrackIcon track={p.track} />
								</span>
								<span>
									<strong>{p.track}</strong>
									<small>{p.cohort}</small>
								</span>
								{current.id === p.id && <Check size={18} />}
							</button>
						))}
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
}
export function Study({
	account,
	refresh,
	subpage,
	data,
	home,
	name,
	select,
	tab,
	switchTab,
	picker,
}: {
	account: string;
	refresh: () => void;
	subpage: string;
	data: Pathway;
	home: boolean;
	name: string;
	select: (id: string) => void;
	tab: Tab;
	switchTab: (k: Tab) => void;
	picker: React.ReactNode;
}) {
	const { t, i18n } = useTranslation("learning");
	const { t: cohort } = useTranslation("cohorts");
	const counts = (done: number, total: number) =>
		t(total === 1 ? "oneLesson" : "doneCount", { done, total });
	const today = dateKey(Date.now());
	const total =
		Math.round((Date.parse(data.end) - Date.parse(data.start)) / 86400000) + 1;
	const day =
		Math.round((Date.parse(today) - Date.parse(data.start)) / 86400000) + 1;
	const hour = (new Date().getUTCHours() + 1) % 24;
	const { releases, required, done, percent } = completion(data);
	const active = data.lessons
		.filter((l) => !l.locked && !l.complete)
		.sort((a, b) =>
			(releases.get(a.id)?.due ?? "").localeCompare(
				releases.get(b.id)?.due ?? "",
			),
		);
	const next = resumeLesson(data, data.lessons);
	const [date, pickDate] = useState(
		today >= data.start && today <= data.end ? today : data.start,
	);
	const [search, query] = useState("");
	const [course, filterCourse] = useState("");
	const [status, filterStatus] = useState("all");
	const [filter, showFilter] = useState(false);
	const courses = [...new Map(data.lessons.map((l) => [l.courseId, l.course]))];
	const state = (l: Lesson) =>
		l.complete
			? "complete"
			: l.checkState === "review"
				? "reviewing"
				: l.locked && releases.get(l.id)?.status === "open"
					? "locked"
					: (releases.get(l.id)?.status ?? "scheduled");
	const filtered = data.lessons.filter(
		(l) =>
			(!course || l.courseId === course) &&
			(status === "all" || state(l) === status) &&
			`${l.title} ${l.module} ${l.course}`
				.toLocaleLowerCase()
				.includes(search.trim().toLocaleLowerCase()),
	);
	const reset = () => {
		query("");
		filterCourse("");
		filterStatus("all");
	};
	const format = (d: string) => displayDate(d, i18n.language);
	function row(l: Lesson) {
		const a = releases.get(l.id);
		const Icon = l.complete ? Check : l.locked ? LockKeyhole : CirclePlay;
		return (
			<button
				type="button"
				className="lesson-line"
				key={l.id}
				disabled={l.locked}
				onClick={() => select(l.id)}
			>
				<span className="tile-icon">
					<Icon size={19} />
				</span>
				<span>
					<strong>{l.title}</strong>
					<small>
						{a && (
							<>
								{t("day", {
									number:
										Math.floor(
											(Date.parse(dateKey(a.opens)) - Date.parse(data.start)) /
												86400000,
										) + 1,
								})}{" "}
								·{" "}
							</>
						)}
						{l.duration} min{a && ` · ${t("by", { date: format(a.due) })}`}
						{a && !a.required && ` · ${t("other")}`}
					</small>
					{!!l.prerequisites.length && (
						<small>
							{t("prereq")} ·{" "}
							{l.prerequisites
								.map(
									(key) =>
										data.lessons.find((x) => x.id === key)?.title ??
										t("notReleased"),
								)
								.join(", ")}
						</small>
					)}
					{l.checkState && l.checkState !== "review" && (
						<small>{cohort("checkRequired")}</small>
					)}
				</span>
				<span className="state-chip" data-status={state(l)}>
					{t(state(l))}
				</span>
				{!l.locked && <ChevronRight size={16} />}
			</button>
		);
	}
	const tabs = home
		? (["overview", "learn", "calendar", "progress"] as const)
		: (["learn", "calendar", "progress"] as const);
	const upcoming = data.events
		.filter((e) => e.workshop && e.day >= day)
		.sort((a, b) => a.day - b.day)[0];
	const week = plusDays(today, -((new Date(today).getUTCDay() + 6) % 7));
	const checkpoints = Array.from({ length: 7 }, (_, i) => plusDays(week, i));
	const progress = (
		<section className="panel study-progress">
			{!home && <h2>{t("progressLabel")}</h2>}
			<div className="progress-value">
				<b>{percent === null ? cohort("na") : `${percent}%`}</b>
				<span>
					{home ? t("currentProgress") : counts(done, required.length)}
				</span>
				<ChartNoAxesColumn size={20} />
			</div>
			{!!required.length && (
				<progress
					value={done}
					max={required.length}
					aria-label={cohort("requiredLessons")}
				/>
			)}
			{required.length > 0 && done === required.length && <p>{t("ready")}</p>}
			<div className="study-week">
				{checkpoints.map((d) => {
					const completed = data.activities.some(
						(a) =>
							dateKey(a.opens) === d &&
							data.lessons.some((l) => l.id === a.lesson && l.complete),
					);
					return (
						<button
							key={d}
							type="button"
							aria-current={d === today ? "date" : undefined}
							aria-label={displayDate(d, i18n.language, { dateStyle: "full" })}
							onClick={() => {
								pickDate(d);
								switchTab("calendar");
							}}
						>
							<small>
								{displayDate(d, i18n.language, { weekday: "narrow" })}
							</small>
							<span>
								{completed ? <Check size={14} /> : Number(d.slice(-2))}
							</span>
						</button>
					);
				})}
			</div>
			<small>
				{day >= 1 && day <= total
					? t("remaining", { days: total - day })
					: `${format(data.start)} – ${format(data.end)}`}
			</small>
		</section>
	);
	const navigate = useNavigate();
	const tests = useTests(data.enrollment);
	function openActivity(key: string) {
		const activity = tests.items?.find((item) => `test=${item.id}` === key);
		if (activity?.kind === "practical") {
			void navigate({
				to: "/app/$page",
				params: { page: "projects" },
				hash: `assignment=${activity.id}`,
			});
		} else select(key);
	}
	const { t: exam } = useTranslation("assessments");
	const [activityType, pickActivity] = useState<
		"all" | "assessments" | "lessons"
	>("all");
	const test = tests.items?.find((x) => `test=${x.id}` === subpage);
	if (test)
		return (
			<TestPage
				key={test.id}
				card={test}
				curriculum={data.version}
				account={account}
				enrollment={data.enrollment}
				back={() => select("activities")}
				refresh={() => {
					tests.reload();
					refresh();
				}}
			/>
		);
	if (subpage === "calendar")
		return (
			<section className="study flow">
				<button
					className="cat-back"
					type="button"
					onClick={() => select("home")}
				>
					<ArrowLeft size={16} />
					{t("backHome")}
				</button>
				<Agenda
					entries={[
						...data.events.map((e, i) => ({
							id: `event-${i}`,
							title: e.label,
							date: plusDays(data.start, e.day - 1),
							context: data.cohort,
							type: e.workshop ? ("inPerson" as const) : ("event" as const),
						})),
						...(tests.items ?? [])
							.filter((x) => x.status !== "closed")
							.map((x) => ({
								id: x.id,
								title: x.title,
								date: x.due,
								context: data.track,
								type:
									x.kind === "practical"
										? ("task" as const)
										: ("assessment" as const),
								open:
									x.status === "open"
										? () => openActivity(`test=${x.id}`)
										: undefined,
							})),
					]}
				/>
				{tests.error ? (
					<button type="button" onClick={tests.reload}>
						{exam("retry")}
					</button>
				) : (
					!tests.items && <p role="status">{exam("loading")}</p>
				)}
			</section>
		);
	if (subpage === "team" || subpage.startsWith("team="))
		return (
			<section className="study flow">
				<Link
					to="/app/$page"
					params={{ page: "projects" }}
					className="cat-back"
				>
					<ArrowLeft size={16} />
					{t("toProjects")}
				</Link>
				<button
					type="button"
					className="cat-back"
					onClick={() => select("home")}
				>
					{t("backHome")}
				</button>
				<Teams
					key={data.enrollment + subpage}
					initial={subpage.split("=")[1]}
					enrollment={data.enrollment}
				/>
			</section>
		);
	if (subpage)
		return (
			<section className="study flow">
				<button
					className="cat-back"
					type="button"
					onClick={() => select("home")}
				>
					<ArrowLeft size={16} />
					{t("backHome")}
				</button>
				<h1>{t(subpage === "ranking" ? "rankings" : "activityList")}</h1>
				<p>
					{data.cohort} · {data.track}
				</p>
				{subpage === "ranking" ? (
					<>
						<p>{t("rankHelp")}</p>
						<h2>{t("rankList")}</h2>
						<Ranking id={data.enrollment} />
					</>
				) : (
					<>
						<h2>{t("scheduledList")}</h2>
						<div className="academic">
							<div className="tools">
								{(["all", "assessments", "lessons"] as const).map((k) => (
									<button
										key={k}
										type="button"
										aria-pressed={activityType === k}
										onClick={() => pickActivity(k)}
									>
										{exam(k)}
									</button>
								))}
							</div>
						</div>
						{activityType !== "lessons" && (
							<Tests tests={tests} select={openActivity} />
						)}
						<div className="study-list" hidden={activityType === "assessments"}>
							{activityType === "assessments" ? null : data.lessons.length ? (
								data.lessons.map(row)
							) : tests.items?.length ? null : (
								<p className="panel">{t("noWork")}</p>
							)}
						</div>
					</>
				)}
			</section>
		);
	return (
		<div className="study flow">
			<div className="study-top">
				<div className="study-kicker">
					<i />
					{data.cohort}{" "}
				</div>
				{picker}
			</div>
			<div className="study-heading">
				<div>
					<h1>
						{home
							? t(hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening", {
									name: name.split(" ")[0],
								})
							: t("myLearn")}
					</h1>
					<p>{home ? t("dayHeading") : t("pace", { days: total })}</p>
				</div>
				<span className={home ? "state-chip" : "revision-badge"}>
					{home ? (
						day >= 1 && day <= total ? (
							t("dayCount", { day, total })
						) : (
							`${format(data.start)} – ${format(data.end)}`
						)
					) : (
						<span className="version-pill" title={t("versionLabel")}>
							v{data.revision}
						</span>
					)}
				</span>
			</div>
			{!home && (
				<div className="study-banner panel track-cover">
					<span className="tile-icon">
						<TrackIcon track={data.track} />
					</span>
					<div>
						<h2>{data.track}</h2>
						<small>
							{data.title} · {counts(done, required.length)}
						</small>
					</div>
					<strong>{percent === null ? cohort("na") : `${percent}%`}</strong>
					{!!required.length && (
						<progress
							max={required.length}
							value={done}
							aria-label={t("progress")}
						/>
					)}
					{next && tab === "learn" && (
						<button
							type="button"
							className="action"
							onClick={() => select(next.id)}
						>
							<CirclePlay size={17} />
							{t("continueStudy")}
						</button>
					)}
				</div>
			)}
			{(!home || tab !== "overview") && (
				<nav className="study-tabs" aria-label={t("home")}>
					{tabs.map((k) => {
						const Icon =
							k === "overview"
								? LayoutGrid
								: k === "learn"
									? BookOpen
									: k === "calendar"
										? CalendarDays
										: ChartNoAxesColumn;
						return (
							<button
								type="button"
								key={k}
								aria-pressed={tab === k}
								onClick={() => switchTab(k)}
							>
								<Icon size={16} />
								{t(k)}
							</button>
						);
					})}
				</nav>
			)}
			<div className="study-view" key={tab}>
				{tab === "overview" && (
					<div className="study-home">
						<div className="study-main flow">
							{next && (
								<article className="hero study-hero">
									<span className="study-art">
										<TrackIcon track={data.track} size={82} />
									</span>
									<div className="eyebrow">{t("resume")}</div>
									<h2>{next.title}</h2>
									<div className="tag">
										{next.course} ·{" "}
										{t("lessonIndex", {
											n:
												data.lessons
													.filter((l) => l.courseId === next.courseId)
													.findIndex((l) => l.id === next.id) + 1,
											total: data.lessons.filter(
												(l) => l.courseId === next.courseId,
											).length,
										})}
									</div>
									<div className="between">
										<button
											className="action"
											type="button"
											onClick={() => select(next.id)}
										>
											<CirclePlay size={18} />
											{t("resumeAction")}
										</button>
										<span className="study-duration">
											<Clock3 size={15} />
											{next.duration} min
										</span>
									</div>
								</article>
							)}
							<section>
								<div className="between study-section">
									<h2>{t("todayWork")}</h2>
									<button
										type="button"
										className="quiet"
										onClick={() => select("activities")}
									>
										{t("full")} <ArrowUpRight size={15} />
									</button>
								</div>
								<div className="study-list">
									<Tests compact tests={tests} select={openActivity} />
									{active.length ? (
										active.map(row)
									) : tests.items?.some((x) => x.status === "open") ? null : (
										<p className="panel">{t("noWork")}</p>
									)}
								</div>
							</section>
							<section className="home-block">
								<h2>{t("teamProject")}</h2>
								<div className="panel flow">
									<div className="home-summary">
										<span className="tile-icon">
											<BriefcaseBusiness size={18} />
										</span>
										<TeamTeaser enrollment={data.enrollment} />
									</div>
									<button
										className="home-link"
										type="button"
										onClick={() => select("team")}
									>
										{t("openSpace")}
									</button>
								</div>
							</section>
						</div>
						<div className="flow home-side">
							<section className="home-block">
								<div className="between">
									<h2>{t("progressLabel")}</h2>
									<button
										className="quiet"
										type="button"
										onClick={() => select("")}
									>
										{t("learn")}
									</button>
								</div>
								{progress}
							</section>
							<section className="home-block">
								<div className="between">
									<h2>{t("rankings")}</h2>
									<button
										type="button"
										className="quiet"
										onClick={() => select("ranking")}
									>
										{t("rankFull")}
									</button>
								</div>
								<div className="panel home-summary">
									<span className="tile-icon">
										<Trophy size={19} />
									</span>
									<div>
										<strong>{data.track}</strong>
										<Ranking compact id={data.enrollment} />
									</div>
								</div>
							</section>
							<section className="home-block">
								<h2>{t("physical")}</h2>
								<div className="panel next-event">
									{!upcoming && <p>{t("noPhysical")}</p>}
									{upcoming && (
										<div className="event-row">
											<time>
												<small>
													{displayDate(
														plusDays(data.start, upcoming.day - 1),
														i18n.language,
														{ month: "short" },
													)}
												</small>
												{Number(
													plusDays(data.start, upcoming.day - 1).slice(-2),
												)}
											</time>
											<div>
												<strong>{upcoming.label}</strong>
												<small>
													{displayDate(
														plusDays(data.start, upcoming.day - 1),
														i18n.language,
														{ weekday: "long" },
													)}{" "}
													· {t("day", { number: upcoming.day })}
												</small>
											</div>
										</div>
									)}
									<button
										className="home-link"
										type="button"
										onClick={() => {
											pickDate(
												upcoming
													? plusDays(data.start, upcoming.day - 1)
													: today,
											);
											select("calendar");
										}}
									>
										{t("viewCalendar")}
									</button>
								</div>
							</section>
							{data.notices.length > 0 && (
								<small>
									{t(data.notices[0] === "migration" ? "notice" : "window")}
								</small>
							)}
						</div>
					</div>
				)}
				{tab === "calendar" && (
					<CalendarPanel
						start={data.start}
						activities={data.activities}
						events={data.events}
						focus={date}
						onDate={pickDate}
						select={select}
						lessons={data.lessons}
					/>
				)}
				{tab === "progress" && (
					<div className="study-home">
						<div className="flow">
							<h2>{cohort("requiredLessons")}</h2>
							<div className="study-list">
								{required.length ? (
									required.map(row)
								) : (
									<p className="panel">{cohort("na")}</p>
								)}
							</div>
						</div>
						{progress}
					</div>
				)}
				{tab === "learn" && (
					<section className="flow">
						<div className="lesson-filter">
							<label>
								<Search size={18} />
								<input
									type="search"
									aria-label={t("searchLessons")}
									placeholder={t("searchLessons")}
									value={search}
									onChange={(e) => {
										query(e.target.value);
									}}
								/>
							</label>
							<button
								type="button"
								className="filter-trigger"
								onClick={() => showFilter(true)}
							>
								<SlidersHorizontal size={17} />
								{t("filter")}
								{!!(course || status !== "all") && (
									<span>{Number(!!course) + Number(status !== "all")}</span>
								)}
							</button>
						</div>
						<Dialog open={filter} onOpenChange={showFilter}>
							<DialogContent>
								<DialogTitle>{t("filter")}</DialogTitle>
								<form
									className="flow"
									onSubmit={(e) => {
										e.preventDefault();
										const form = new FormData(e.currentTarget);
										filterStatus(String(form.get("status")));
										filterCourse(String(form.get("course")));
										showFilter(false);
									}}
								>
									<label>
										{t("course")}
										<select name="course" defaultValue={course}>
											<option value="">{t("allCourses")}</option>
											{courses.map(([id, c]) => (
												<option key={id} value={id}>
													{c}
												</option>
											))}
										</select>
									</label>
									<label>
										{t("statusFilter")}
										<select name="status" defaultValue={status}>
											{(
												[
													"all",
													"open",
													"scheduled",
													"complete",
													"closed",
													"locked",
													"reviewing",
												] as const
											).map((s) => (
												<option key={s} value={s}>
													{t(s)}
												</option>
											))}
										</select>
									</label>
									<div className="between">
										<button
											type="button"
											onClick={() => {
												reset();
												showFilter(false);
											}}
										>
											{t("reset")}
										</button>
										<button className="action" type="submit">
											{t("showResults")}
										</button>
									</div>
								</form>
							</DialogContent>
						</Dialog>
						<div className="between">
							<h2>
								{t("learn")}{" "}
								<small
									className="lesson-count"
									aria-live="polite"
									title={t("matches", { n: filtered.length })}
								>
									({filtered.length})
								</small>
							</h2>
							{(course || search || status !== "all") && (
								<button type="button" className="quiet" onClick={reset}>
									{t("clear")}
								</button>
							)}
						</div>
						{!filtered.length && (
							<p className="panel">
								{t(data.lessons.length ? "noMatches" : "empty")}
							</p>
						)}
						<div className="weekly-cards">
							{courses.map(([id, title], i) => {
								const list = filtered.filter((l) => l.courseId === id);
								if (!list.length) return null;
								const all = data.lessons.filter((l) => l.courseId === id);
								const finished = all.filter((l) => l.complete).length;
								const first = all
									.map((l) => releases.get(l.id)?.opens)
									.filter((x): x is string => !!x)
									.sort()[0];
								const week = first
									? Math.floor(
											(Date.parse(dateKey(first)) - Date.parse(data.start)) /
												604800000,
										) + 1
									: 0;
								const target = resumeLesson(data, list, true);
								const locked = !target;
								const courseState =
									finished === all.length
										? "complete"
										: finished
											? "inProgress"
											: all.every((l) => state(l) === "closed")
												? "closed"
												: locked
													? "courseLocked"
													: "open";
								const Icon =
									courseState === "complete"
										? Check
										: locked
											? LockKeyhole
											: GraduationCap;
								return (
									<article className="panel week-card" key={id}>
										<div
											className="course-art"
											data-current={next?.courseId === id}
										>
											{next?.courseId === id ? (
												<TrackIcon track={data.track} size={44} />
											) : (
												<Icon size={42} />
											)}
										</div>
										<div className="week-meta">
											<small className="week-caption">
												{week > 0
													? t("week", { n: week })
													: `${t("course")} ${i + 1}`}
											</small>
											<span className="state-chip" data-status={courseState}>
												{t(courseState)}
											</span>
										</div>
										<h3>{title}</h3>
										<div className="week-meter">
											<progress
												value={finished}
												max={all.length}
												aria-label={title}
											/>
											<small>{counts(finished, all.length)}</small>
										</div>
										{(search || status !== "all") && (
											<div className="study-list">{list.map(row)}</div>
										)}
										<button
											type="button"
											className="course-link"
											disabled={!target}
											onClick={() => target && select(target.id)}
										>
											{!target
												? t(
														list.every((l) => state(l) === "scheduled")
															? "notReleased"
															: list.some((l) => state(l) === "locked")
																? "locked"
																: "closed",
													)
												: t(
														courseState === "inProgress"
															? "continueCourse"
															: "openCourse",
													)}
											<ChevronRight size={16} />
										</button>
									</article>
								);
							})}
						</div>
					</section>
				)}
			</div>
		</div>
	);
}
