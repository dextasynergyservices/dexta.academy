import {
	type RosterRow,
	schedule,
	staffList,
	unansweredPreview,
} from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import {
	ArrowUpRight,
	CalendarDays,
	ClipboardCheck,
	CodeXml,
	LockKeyhole,
	MessagesSquare,
	PenTool,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { Agenda } from "../learning/agenda";
import { displayDate } from "../learning/month";
import { Workshops } from "../learning/workshops";
import { ScopePicker } from "../shell/track-picker";
import { useRead } from "../teams/data";
import { address, type Role } from "./navigation";
import { Loading, Problem } from "./states";

type Staff = ReturnType<typeof staffList.parse>;

export function Delivery({
	role,
	full = false,
}: {
	role: Role;
	full?: boolean;
}) {
	const { t, i18n } = useTranslation("shell");
	const [staff, show] = useState<Staff>();
	const [retry, refresh] = useState(0);
	const [failed, fail] = useState(false);
	const [scope, select] = useState("");
	useEffect(() => {
		const ctrl = new AbortController();
		api
			.GET("/api/v1/staff", {
				signal: ctrl.signal,
				cache: retry ? "reload" : "no-store",
			})
			.then((r) => {
				if (ctrl.signal.aborted) return;
				const data = staffList.parse(r.data);
				show(data);
				select(data.scopes.find((s) => s.canManage)?.id ?? "");
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [retry]);
	if (failed)
		return (
			<Problem
				state="error"
				retry={() => {
					fail(false);
					refresh(retry + 1);
				}}
			/>
		);
	if (!staff) return <Loading />;
	if (role === "mentor") {
		const workshops = staff.workshops ?? [];
		const next = workshops[0];
		const date = (value: string) =>
			displayDate(value, i18n.language, { dateStyle: "full" });
		if (full) return <WorkshopAgenda staff={staff} />;
		return (
			<section className="hero session-promo">
				<div>
					<span className="eyebrow">{t("nextSession")}</span>
					<h2>{next?.label ?? t("sessions")}</h2>
					<p>{next ? `${date(next.date)} · ${next.cohort}` : t("noSession")}</p>
				</div>
				<Link className="action" to={address(role, "workshops")}>
					<CalendarDays size={17} />
					{t(next ? "openWorkshop" : "workshops")}
				</Link>
			</section>
		);
	}
	const options = staff.scopes.filter((s) => s.canManage);
	return (
		<>
			<section className="dashboard-block">
				<div className="between">
					<ScopePicker
						label={t("chooseGroup")}
						options={options}
						value={scope}
						choose={select}
						caption={t(role === "admin" ? "upcomingList" : "releasesList")}
					/>
					<h2>{t(role === "admin" ? "upcomingList" : "releasesList")}</h2>
					{role === "admin" && (
						<Link
							className="jump-link"
							to={address(role, "calendar")}
							hash={scope ? `scope=${scope}` : ""}
						>
							{t("manageVersion")}
						</Link>
					)}
				</div>
				<div className="dashboard-list">
					{scope ? (
						<Releases key={scope} scope={scope} role={role} />
					) : (
						<p>{t("releaseNone")}</p>
					)}
				</div>
			</section>
			{role === "admin" && (
				<section className="dashboard-block">
					<div className="between">
						<h2>{t("workshops")}</h2>
						<Link to={address("admin", "calendar")}>{t("calendar")}</Link>
					</div>
					<div className="dashboard-list">
						{!staff.workshops?.length && <p>{t("noSession")}</p>}
						{staff.workshops?.slice(0, 3).map((w) => (
							<Link
								className="dashboard-item"
								key={w.id}
								hash={w.scope ? `scope=${w.scope}` : ""}
								to={address("admin", "calendar")}
							>
								<span className="item-symbol">
									<CalendarDays size={18} />
								</span>
								<span className="item-copy">
									<strong>{w.label}</strong>
									<small>
										{w.cohort} ·{" "}
										{displayDate(w.date, i18n.language, {
											dateStyle: "medium",
										})}
									</small>
								</span>
								<ArrowUpRight size={16} />
							</Link>
						))}
					</div>
				</section>
			)}
		</>
	);
}
function Releases({ scope, role }: { scope: string; role: Role }) {
	const { t, i18n } = useTranslation("shell");
	const { t: l } = useTranslation("learning");
	const [data, show] = useState<ReturnType<typeof schedule.parse>>();
	const [failed, fail] = useState(false);
	const [retry, refresh] = useState(0);
	useEffect(() => {
		const ctrl = new AbortController();
		api
			.GET("/api/v1/activities", {
				params: { query: { scope } },
				signal: ctrl.signal,
				cache: retry ? "reload" : "no-store",
			})
			.then((r) => {
				if (!ctrl.signal.aborted) show(schedule.parse(r.data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [scope, retry]);
	if (failed)
		return (
			<Problem
				state="error"
				retry={() => {
					fail(false);
					refresh(retry + 1);
				}}
			/>
		);
	if (!data) return <Loading />;
	const rows = data.activities
		.filter((a) => a.status !== "draft")
		.sort((a, b) => {
			const rank = { open: 0, scheduled: 1, closed: 2, draft: 3 };
			return (
				rank[a.status] - rank[b.status] ||
				(a.status === "closed"
					? b.closes.localeCompare(a.closes)
					: a.due.localeCompare(b.due))
			);
		})
		.slice(0, 3);
	return rows.length ? (
		rows.map((a) => {
			const date =
				a.status === "scheduled"
					? a.opens
					: a.status === "closed"
						? a.closes
						: a.due;
			const Icon =
				a.category === "task"
					? CodeXml
					: a.category === "lesson"
						? CalendarDays
						: ClipboardCheck;
			return (
				<Link
					className="dashboard-item release-step"
					data-release={a.status}
					key={a.id}
					to={address(role, "calendar")}
					hash={`scope=${scope}&activity=${a.id}`}
				>
					<span className="item-symbol">
						<Icon size={18} />
					</span>
					<span className="item-copy">
						<strong>{a.title}</strong>
						<small>
							<time dateTime={date}>
								{displayDate(date, i18n.language, {
									month: "short",
									day: "numeric",
									hour: "numeric",
									minute: "2-digit",
								})}{" "}
								WAT
							</time>
						</small>
					</span>
					<span
						className={
							role === "admin" && a.status === "open"
								? "list-pill live"
								: "list-pill"
						}
					>
						{l(a.status)}
					</span>
				</Link>
			);
		})
	) : (
		<p>{t("releaseNone")}</p>
	);
}

function WorkshopAgenda({ staff }: { staff: Staff }) {
	const { t } = useTranslation("shell");
	const { t: l } = useTranslation("learning");
	const [trackId, select] = useState(staff.scopes[0]?.id);
	const selected = staff.scopes.find((x) => x.id === trackId);
	const [restricted, restrict] = useState(false);
	if (restricted)
		return (
			<section className="panel center">
				<LockKeyhole />
				<h1>{t("restricted")}</h1>
				<p>{t("denied")}</p>
				<Link className="staff-action" to={address("mentor", "overview")}>
					{t("returnWorkspace")}
				</Link>
			</section>
		);
	return (
		<>
			<ScopePicker
				label={l("attTrack")}
				options={staff.scopes}
				value={trackId ?? ""}
				choose={select}
			/>
			{selected && (
				<section className="flow desk">
					<h1>{t("workshops")}</h1>
					<Workshops
						key={selected.id}
						track={{ ...selected, canManage: false }}
						tracks={staff.scopes}
					/>
				</section>
			)}
			<Agenda
				entries={[
					...(staff.workshops ?? []).map((w) => ({
						id: w.id,
						title: w.label,
						date: w.date,
						context: w.cohort,
						type: "inPerson" as const,
					})),
					...(staff.deadlines ?? []).map((d) => ({
						id: d.id,
						title: d.title,
						date: d.due,
						context: d.track,
						type: d.task ? ("task" as const) : ("assessment" as const),
						open: () => restrict(true),
					})),
				]}
			/>
		</>
	);
}
export function MentorPanels() {
	const { t, i18n } = useTranslation("shell");
	const list = useRead(
		"unanswered",
		(signal) =>
			api.GET("/api/v1/mentor/questions", { signal, cache: "no-store" }),
		unansweredPreview,
	);
	return (
		<section className="panel flow">
			<div className="between">
				<h2>{t("mentorQuestions")}</h2>
				<MessagesSquare size={20} />
			</div>
			{list.state}
			{list.data?.length === 0 && <p>{t("questionsClear")}</p>}
			{list.data?.map((x) => (
				<Link
					className="dashboard-item"
					to={address("mentor", "community")}
					hash={`channel=${x.room}&questions=open`}
					key={x.room}
				>
					<span className="item-copy">
						<strong>{x.title}</strong>
						<small>
							{t("openQuestions", {
								count: x.count,
								date: displayDate(x.oldest, i18n.language),
							})}
						</small>
					</span>
					<ArrowUpRight size={16} />
				</Link>
			))}
			<Link className="jump-link" to={address("mentor", "community")}>
				{t("community")}
				<ArrowUpRight size={16} />
			</Link>
		</section>
	);
}
export function ActivitySummary({
	rows,
	role,
}: {
	rows: RosterRow[];
	role: Role;
}) {
	const { t } = useTranslation("shell");
	const { t: c } = useTranslation("cohorts");
	const tracks = new Map<
		string,
		{
			name: string;
			total: number;
			done: number;
			count: number;
			support: number;
			pending: number;
			cohort: string;
		}
	>();
	for (const row of rows) {
		const item = tracks.get(row.scope) ?? {
			name: row.track,
			cohort: row.cohort,
			support: 0,
			pending: 0,
			count: 0,
			total: 0,
			done: 0,
		};
		item.count++;
		if (row.summary?.overdue || row.summary?.blockers) item.support++;
		item.pending += row.summary?.pendingReview ?? 0;
		item.total += row.summary?.total ?? 0;
		item.done += row.summary?.completed ?? 0;
		tracks.set(row.scope, item);
	}
	return (
		<section className="dashboard-block">
			<div className="between">
				<h2>{t(role === "lead" ? "programHealth" : "activitySummary")}</h2>
				<Link className="jump-link" to={address(role, "learners")}>
					{t("viewAll")}
					<ArrowUpRight size={16} />
				</Link>
			</div>
			<div className="dashboard-list">
				{!rows.length && <p>{t("noneActive")}</p>}
				{[...tracks].map(([key, item]) => {
					const Icon = /engineer|software/i.test(item.name) ? CodeXml : PenTool;
					return (
						<Link
							key={key}
							className="dashboard-item track-activity"
							to={address(role, "learners")}
							hash={`scope=${key}`}
						>
							<span className="item-symbol">
								<Icon size={18} />
							</span>
							<span className="item-copy">
								<strong>{item.name}</strong>
								<small>{item.cohort}</small>
								{item.total > 0 && (
									<progress
										aria-label={item.name}
										max={item.total}
										value={item.done}
									/>
								)}
								<small>
									{t("scopeStats", {
										count: item.support,
										pending: item.pending,
									})}
								</small>
								<small>
									{t("membersCount", { n: item.count })} ·{" "}
									{item.total
										? c("completeRate", {
												value: Math.round((100 * item.done) / item.total),
											})
										: t("notLive")}
								</small>
							</span>
							<span className="list-pill">{t("programActive")}</span>
						</Link>
					);
				})}
			</div>
		</section>
	);
}
