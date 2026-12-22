import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarPanel, dateKey, displayDate } from "./month";
import "./study.css";
import {
	type Activity,
	type RosterRow,
	roster,
	schedule,
	staffList,
	watDay,
} from "@dexta/pkg-contracts";
import {
	BookOpen,
	CalendarDays,
	ClipboardCheck,
	CodeXml,
	Plus,
	SlidersHorizontal,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { Loading } from "../shell/states";
import "../programs/catalogue.css";
import "./learning.css";

type Schedule = ReturnType<typeof schedule.parse>;
type Mode = "new" | "open" | "close" | "overrides";
type Operation =
	{ mode: "new" } | { mode: Exclude<Mode, "new">; row: Activity };
export const local = (stamp: string) =>
	new Date(Date.parse(stamp) + 3600000).toISOString().slice(0, 16);
export const wat = (stamp: string) => local(stamp).replace("T", " ");
const iso = (value: string) => new Date(`${value}:00+01:00`).toISOString();
export default function Calendar({ admin }: { admin: boolean }) {
	const { t: s } = useTranslation("shell");
	const [detailId, selectDetail] = useState("");
	const [filters, setFilters] = useState(false);
	const [workshop, setWorkshop] = useState<string>();
	const { t, i18n } = useTranslation("learning");
	const [scopes, list] =
		useState<ReturnType<typeof staffList.parse>["scopes"]>();
	const [workshops, loadWorkshops] = useState<
		ReturnType<typeof staffList.parse>["workshops"]
	>([]);
	const [scope, select] = useState("");
	const [showAll, setShowAll] = useState(false);
	const [status, filter] = useState("");
	const [query, search] = useState("");
	const [date, focusDate] = useState("");
	const [data, show] = useState<Schedule>();
	const [error, fail] = useState(false);
	const [action, edit] = useState<Operation>();
	const [refresh, reload] = useState(0);
	useEffect(() => {
		const ctrl = new AbortController();
		api
			.GET("/api/v1/staff", { signal: ctrl.signal })
			.then((r) => {
				if (ctrl.signal.aborted) return;
				const { scopes: available, workshops } = staffList.parse(r.data);
				loadWorkshops(workshops);
				list(available);
				const initial = new URLSearchParams(location.hash.slice(1)).get(
					"scope",
				);
				select(
					available.find((s) => s.canManage && s.id === initial)?.id ??
						available.find((s) => s.canManage)?.id ??
						"",
				);
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, []);
	useEffect(() => {
		if (!scope) return;
		const ctrl = new AbortController();
		api
			.GET("/api/v1/activities", {
				params: { query: { scope } },
				cache: refresh ? "reload" : "no-store",
				signal: ctrl.signal,
			})
			.then((r) => {
				if (!ctrl.signal.aborted) show(schedule.parse(r.data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [scope, refresh]);
	useEffect(() => {
		const id = new URLSearchParams(location.hash.slice(1)).get("activity");
		if (id && data?.activities.some((a) => a.id === id)) {
			const entry = document.getElementById(`release-${id}`);
			entry?.focus({ preventScroll: true });
			entry?.scrollIntoView({ block: "nearest" });
		}
	}, [data]);
	const selected = scopes?.find((x) => x.id === scope);
	const session = workshops?.find((x) => x.id === workshop);
	const target = new URLSearchParams(location.hash.slice(1)).get("activity");
	const matches =
		data?.activities.filter(
			(a) =>
				(!date || dateKey(a.opens) === date || dateKey(a.due) === date) &&
				(!status || a.status === status) &&
				a.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
		) ?? [];
	const rank = (a: Activity) =>
		a.id === target
			? -1
			: a.status === "draft"
				? 0
				: (a.category === "assessment" || a.category === "task" ? 1 : 5) +
					{ open: 0, scheduled: 1, closed: 2 }[a.status];
	matches.sort(
		(a, b) =>
			rank(a) - rank(b) ||
			(a.status === "closed"
				? b.closes.localeCompare(a.closes)
				: a.due.localeCompare(b.due)),
	);
	const detail = matches.find((a) => a.id === detailId);
	const limited = !showAll && !query && !date && !status;
	return (
		<section className="catalogue flow release-page desk">
			<div className="cat-head release-title">
				<div className="cat-title">
					<span className="meta staff-caption">
						{selected && `${selected.name.split(" · ")[0]} · `}
						{s(admin ? "admin" : "lead")}
					</span>
					<h1>{t("plan")}</h1>
					<p>{t("manageReleases")}</p>
				</div>
				{data && (
					<button type="button" onClick={() => edit({ mode: "new" })}>
						<Plus size={16} />
						{t("agenda")}
					</button>
				)}
			</div>
			<section className="panel flow release-controls">
				<div className="cat-head">
					<h2>{t("releaseControls")}</h2>
					<div className="release-tools">
						<button
							type="button"
							aria-label={t("filter")}
							aria-expanded={filters}
							onClick={() => setFilters(!filters)}
						>
							<SlidersHorizontal size={16} />
						</button>
						<select
							className="scope-chip"
							aria-label={t("scope")}
							title={selected?.name}
							value={scope}
							onChange={(e) => {
								if (scope === e.target.value) return;
								select(e.target.value);
								setShowAll(false);
								selectDetail("");
								focusDate("");
								filter("");
								search("");
								fail(false);
								show(undefined);
							}}
						>
							<option value="">{t("select")}</option>
							{scopes
								?.filter((s) => s.canManage)
								.map((s) => (
									<option key={s.id} value={s.id}>
										{s.name}
									</option>
								))}
						</select>
					</div>
				</div>
				{error ? (
					<p role="alert">{t("setup")}</p>
				) : !scope ? (
					<p>{t("setup")}</p>
				) : !data ? (
					<Loading />
				) : (
					<>
						{(filters || date || status || query) && (
							<div className="cat-head">
								<input
									type="search"
									placeholder={t("findActivity")}
									aria-label={t("findActivity")}
									value={query}
									onChange={(e) => search(e.target.value)}
								/>
								<select
									value={status}
									aria-label={t("allStates")}
									onChange={(e) => filter(e.target.value)}
								>
									<option value="">{t("allStates")}</option>
									{(["draft", "scheduled", "open", "closed"] as const).map(
										(s) => (
											<option key={s} value={s}>
												{t(s)}
											</option>
										),
									)}
								</select>
								{(date || status || query) && (
									<button
										type="button"
										onClick={() => {
											focusDate("");
											filter("");
											search("");
										}}
									>
										{t("clear")}
									</button>
								)}
							</div>
						)}
						{filters && matches.length > 0 && (
							<div className="flow">
								<select
									aria-label={t("releaseOptions")}
									value={detail?.id ?? ""}
									onChange={(e) => selectDetail(e.target.value)}
								>
									<option value="">{t("releaseOptions")}</option>
									{matches.map((a) => (
										<option key={a.id} value={a.id}>
											{a.title}
										</option>
									))}
								</select>
								{detail && (
									<>
										<Times activity={detail} />
										<small>{t("wat")}</small>
										{data.activities.some(
											(other) =>
												other.id !== detail.id &&
												Date.parse(other.opens) < Date.parse(detail.closes) &&
												Date.parse(other.closes) > Date.parse(detail.opens),
										) && <p>{t("conflicts")}</p>}
										{detail.status !== "draft" && (
											<button
												type="button"
												className="staff-action"
												onClick={() => edit({ row: detail, mode: "overrides" })}
											>
												{t("overrides")}
											</button>
										)}
									</>
								)}
							</div>
						)}
						{!matches.length && (
							<p className="panel">
								{t(data.activities.length ? "noActivity" : "empty")}
							</p>
						)}
						<div>
							{(limited ? matches.slice(0, 3) : matches).map((a) => {
								const kind =
									a.category ?? (a.lesson === a.id ? "assessment" : "lesson");
								const Icon =
									kind === "lesson"
										? BookOpen
										: kind === "task"
											? CodeXml
											: ClipboardCheck;
								const opening = a.status === "draft" || a.status === "closed";

								return (
									<article
										id={`release-${a.id}`}
										tabIndex={-1}
										key={a.id}
										className="release-line"
									>
										<div className="dashboard-item">
											<span className="item-symbol">
												<Icon size={18} />
											</span>
											<div className="item-copy release-summary">
												<strong>{a.title}</strong>
												<small>
													{kind === "lesson" ? t("lesson") : s(kind)} ·{" "}
													<time dateTime={a.due}>
														{displayDate(a.due, i18n.language, {
															day: "numeric",
															month: "short",
															hour: "numeric",
															minute: "2-digit",
														})}{" "}
														WAT
													</time>
												</small>
												<span
													className={
														a.status === "open" ? "list-pill live" : "list-pill"
													}
												>
													{t(a.status)}
												</span>
											</div>
											<button
												type="button"
												className={opening ? "action" : "staff-action"}
												aria-label={t(
													opening
														? a.status === "draft"
															? "publish"
															: "reopen"
														: "close",
												)}
												onClick={() =>
													edit({ row: a, mode: opening ? "open" : "close" })
												}
											>
												{t(opening ? "launch" : "closeShort")}
											</button>
										</div>
									</article>
								);
							})}
						</div>
						{matches.length > 3 && !query && !date && !status && (
							<button
								type="button"
								className="staff-action"
								aria-expanded={showAll}
								onClick={() => setShowAll(!showAll)}
							>
								{showAll
									? t("lessReleases")
									: t("allReleases", { count: matches.length })}
							</button>
						)}
						{action && (
							<WindowForm
								data={data}
								scope={scope}
								operation={action}
								close={() => edit(undefined)}
								done={() => {
									edit(undefined);
									reload((n) => n + 1);
								}}
							/>
						)}
					</>
				)}
			</section>
			{workshops && (
				<section className="dashboard-block">
					<h2>{t("workshopCalendar")}</h2>
					<div className="dashboard-list">
						{workshops.length ? (
							workshops.map((w) => (
								<div key={w.id} className="dashboard-item">
									<span className="item-symbol">
										<CalendarDays size={18} />
									</span>
									<span className="item-copy">
										<strong>{w.label}</strong>
										<small>
											{displayDate(w.date, i18n.language, {
												weekday: "long",
												day: "numeric",
												month: "short",
											})}{" "}
											· {w.cohort}
										</small>
									</span>
									<button
										type="button"
										className="staff-action"
										onClick={() => setWorkshop(w.id)}
									>
										{t("attendance")}
									</button>
								</div>
							))
						) : (
							<p>{t("noPhysical")}</p>
						)}
					</div>
					{session && (
						<Dialog
							open
							onOpenChange={(open) => {
								if (!open) setWorkshop(undefined);
							}}
						>
							<DialogContent className="flow">
								<DialogTitle>{t("attendanceTitle")}</DialogTitle>
								<strong>{session.label}</strong>
								<p>
									{session.cohort} ·{" "}
									{displayDate(session.date, i18n.language, {
										dateStyle: "full",
									})}
								</p>
								<p>{t("attendanceUnavailable")}</p>
							</DialogContent>
						</Dialog>
					)}
				</section>
			)}
			{data && !error && (
				<details>
					<summary>{t("monthView")}</summary>
					<CalendarPanel
						key={scope}
						focus={date}
						onDate={focusDate}
						start={data.start}
						activities={data.activities}
					/>
				</details>
			)}
		</section>
	);
}
export function Times({ activity: a }: { activity: Activity }) {
	const { t } = useTranslation("learning");
	return (
		<div className="time-grid">
			{(["opens", "due", "closes"] as const).map((k) => (
				<div key={k}>
					<small>{t(k === "opens" ? "starts" : k)}</small>
					<strong>{wat(a[k])}</strong>
				</div>
			))}
		</div>
	);
}
function WindowForm({
	operation,
	data,
	scope,
	close,
	done,
}: {
	operation: Operation;
	data: Schedule;
	scope: string;
	close: () => void;
	done: () => void;
}) {
	const { t } = useTranslation("learning");
	const [error, fail] = useState<"invalid" | "fail" | "refreshRelease">();
	const [saving, busy] = useState(false);
	const [learners, show] = useState<RosterRow[]>([]);
	const [cursor, move] = useState<string>();
	const [next, more] = useState<string | null>();
	const { mode } = operation;
	const teams =
		operation.mode === "overrides"
			? data.teams?.filter((t) => t.release === operation.row.id)
			: undefined;
	const existing = operation.mode === "overrides" ? operation.row : undefined;
	const [customWindow, customize] = useState(false);
	const [day, setDay] = useState(() =>
		existing
			? 1 +
				(Date.parse(local(existing.opens).slice(0, 10)) -
					Date.parse(data.start)) /
					86400000
			: 1,
	);
	const [opens, start] = useState(() =>
		existing ? local(existing.opens) : `${data.start}T09:00`,
	);
	const [due, finish] = useState(() =>
		existing ? local(existing.due) : `${data.start}T17:00`,
	);
	const [closes, end] = useState(() =>
		existing ? local(existing.closes) : `${data.start}T18:00`,
	);
	useEffect(() => {
		if (mode !== "overrides") return;
		const ctrl = new AbortController();
		api
			.GET("/api/v1/enrollments", {
				params: { query: { scope, state: "active", after: cursor } },
				signal: ctrl.signal,
			})
			.then((r) => {
				if (ctrl.signal.aborted) return;
				const page = roster.parse(r.data);
				show((old) => (cursor ? [...old, ...page.items] : page.items));
				more(page.next);
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail("fail");
			});
		return () => ctrl.abort();
	}, [scope, mode, cursor]);
	async function save(form: FormData) {
		const get = (key: string) => String(form.get(key) ?? "");
		if (
			(mode === "new" || mode === "overrides") &&
			(opens > due || due > closes || opens >= closes)
		)
			return fail("invalid");
		busy(true);
		try {
			const timing = {
				opens: iso(opens),
				due: iso(due),
				closes: iso(closes),
				attempts: Number(get("attempts")),
			};
			async function send() {
				if (operation.mode === "new")
					return api.POST("/api/v1/releases", {
						body: {
							...timing,
							scope,
							lesson: get("lesson"),
							version: data.version,
							required: form.has("required"),
							upcoming: form.has("upcoming"),
							minutes: Number(get("minutes")) || null,
							ai: get("ai") as Activity["ai"],
							visibility: get("visibility") as Activity["visibility"],
							late: get("late") as Activity["late"],
						},
					});
				const params = { path: { id: operation.row.id } };
				const body = {
					reason: get("reason"),
					revision: operation.row.revision,
				};
				return operation.mode === "overrides"
					? api.POST("/api/v1/releases/{id}/overrides", {
							params,
							body: {
								...body,
								...timing,
								...(get("enrollment").startsWith("team:")
									? { team: get("enrollment").slice(5) }
									: { enrollment: get("enrollment") }),
							},
						})
					: api.POST(`/api/v1/releases/{id}/${operation.mode}`, {
							params,
							body,
						});
			}
			const result = await send();
			if (result.response.status === 409) return fail("refreshRelease");
			if (!result.data) throw Error();
			done();
		} catch {
			fail("fail");
		} finally {
			busy(false);
		}
	}
	return (
		<Dialog
			open
			onOpenChange={(v) => {
				if (!v && !saving) close();
			}}
		>
			<DialogContent>
				<DialogTitle>
					{mode === "new"
						? t("scheduleActivity")
						: t(operation.mode === "open" ? "openActivity" : mode)}
				</DialogTitle>
				{operation.mode !== "new" && (
					<div className="flow release-context">
						<strong>{operation.row.title}</strong>
						{mode === "overrides" ? (
							<Times activity={operation.row} />
						) : (
							<p className="release-impact">
								{t(mode === "close" ? "closeImpact" : "openImpact")}
							</p>
						)}
					</div>
				)}
				{mode === "new" &&
				!data.lessons.some(
					(l) => !data.activities.some((a) => a.lesson === l.id),
				) ? (
					<p>{t("nothingToSchedule")}</p>
				) : (
					<form
						className="flow release-form"
						onSubmit={(e) => {
							e.preventDefault();
							void save(new FormData(e.currentTarget));
						}}
					>
						{mode === "new" && (
							<label>
								{t("activityName")}
								<select required name="lesson">
									<option value="">{t("select")}</option>
									{data.lessons
										.filter(
											(l) => !data.activities.some((a) => a.lesson === l.id),
										)
										.map((l) => (
											<option key={l.id} value={l.id}>
												{l.title}
											</option>
										))}
								</select>
							</label>
						)}
						{mode === "overrides" && (
							<>
								<label>
									{t(teams?.length ? "audience" : "student")}
									<select required name="enrollment">
										<option value="">{t("select")}</option>
										{teams?.map((team) => (
											<option key={team.id} value={`team:${team.id}`}>
												{t("team")} · {team.title}
											</option>
										))}
										{learners.map((l) => (
											<option key={l.id} value={l.id}>
												{l.name}
											</option>
										))}
									</select>
								</label>
								{next && (
									<button type="button" onClick={() => move(next)}>
										{t("more")}
									</button>
								)}
							</>
						)}
						{(mode === "new" || mode === "overrides") && (
							<>
								<label>
									{t("dueDate")} · WAT
									<input
										required
										type="datetime-local"
										value={due}
										onChange={(e) => {
											const value = e.target.value;
											if (mode === "new" && value && !customWindow) {
												const date = value.slice(0, 10);
												setDay(
													1 +
														(Date.parse(date) - Date.parse(data.start)) /
															86400000,
												);
												start(
													`${date}T${value.slice(11) < "09:00" ? "00:00" : "09:00"}`,
												);
												end(
													`${date}T${value.slice(11) > "18:00" ? "23:59" : "18:00"}`,
												);
											}
											finish(value);
										}}
									/>
								</label>
								<details open={mode === "overrides"}>
									<summary>{t("releaseOptions")}</summary>
									<div className="flow">
										<p>{t("wat")}</p>
										<label>
											{t("calendarDay")}
											<input
												type="number"
												min={1}
												max={
													1 +
													(Date.parse(data.end) - Date.parse(data.start)) /
														86400000
												}
												value={day || ""}
												onChange={(e) => {
													const value = Number(e.target.value);
													customize(false);
													setDay(value);
													if (value > 0 && value <= 10000) {
														const date = watDay(data.start, value);
														start(`${date}T09:00`);
														finish(`${date}T17:00`);
														end(`${date}T18:00`);
													}
												}}
											/>
										</label>
										<label>
											{t("starts")}
											<input
												required
												type="datetime-local"
												value={opens}
												onChange={(e) => {
													customize(true);
													start(e.target.value);
												}}
											/>
										</label>

										<label>
											{t("closes")}
											<input
												required
												type="datetime-local"
												value={closes}
												onChange={(e) => {
													customize(true);
													end(e.target.value);
												}}
											/>
										</label>
										<label>
											{t("attempts")}
											<input
												required
												type="number"
												min={1}
												max={100}
												name="attempts"
												defaultValue={1}
											/>
										</label>
										{mode === "new" && (
											<>
												<label>
													{t("minutes")}
													<input
														type="number"
														min={1}
														max={1440}
														name="minutes"
													/>
												</label>
												<label>
													{t("ai")}
													<select name="ai">
														{(
															["independent", "guided", "assisted"] as const
														).map((k) => (
															<option key={k} value={k}>
																{t(k)}
															</option>
														))}
													</select>
												</label>
												<label>
													{t("late")}
													<select name="late">
														<option value="deny">{t("deny")}</option>
														<option value="allow">{t("allow")}</option>
													</select>
												</label>
												<label>
													{t("visibility")}
													<select name="visibility">
														<option value="on-review">{t("on-review")}</option>
														<option value="after-close">
															{t("after-close")}
														</option>
													</select>
												</label>
												{(["required", "upcoming"] as const).map((key) => (
													<label key={key} className="release-toggle">
														<input type="checkbox" name={key} defaultChecked />
														{t(key)}
													</label>
												))}
											</>
										)}
									</div>
								</details>
							</>
						)}
						{mode !== "new" && (
							<label>
								{t("reason")}
								<textarea
									required
									minLength={3}
									maxLength={500}
									name="reason"
								/>
							</label>
						)}
						{mode === "new" && <small>{t("draftImpact")}</small>}
						{error && <p role="alert">{t(error)}</p>}
						{error === "refreshRelease" && (
							<button type="button" className="staff-action" onClick={done}>
								{t("reloadSchedule")}
							</button>
						)}
						<button
							type="submit"
							className="action"
							disabled={saving || error === "refreshRelease"}
						>
							{t(
								mode === "new"
									? "saveSchedule"
									: mode === "close"
										? "confirmClose"
										: mode === "open"
											? "confirmOpen"
											: "apply",
							)}
						</button>
					</form>
				)}
			</DialogContent>
		</Dialog>
	);
}
