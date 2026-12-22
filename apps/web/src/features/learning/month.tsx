import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
	ChevronLeft,
	ChevronRight,
	CalendarDays,
	Clock3,
	UsersRound,
} from "lucide-react";
import type { Activity, Pathway } from "@dexta/pkg-contracts";

export const dateKey = (stamp: string | number) =>
	new Date((typeof stamp === "number" ? stamp : Date.parse(stamp)) + 3600000)
		.toISOString()
		.slice(0, 10);
export const plusDays = (date: string, n: number) =>
	new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const displayDate = (
	date: string,
	language: string,
	options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" },
) =>
	new Intl.DateTimeFormat(language, {
		timeZone: "Africa/Lagos",
		...options,
	}).format(new Date(date));
export function CalendarPanel({
	start,
	activities,
	events = [],
	focus,
	onDate,
	select,
	lessons,
}: {
	start: string;
	activities: Activity[];
	events?: Pathway["events"];
	focus: string;
	onDate: (date: string) => void;
	select?: (lesson: string) => void;
	lessons?: Pathway["lessons"];
}) {
	const { t, i18n } = useTranslation("learning");
	const today = dateKey(Date.now());
	const [first, month] = useState(() => `${(focus || start).slice(0, 7)}-01`);
	const fmt = (date: string, opt: Intl.DateTimeFormatOptions) =>
		displayDate(date, i18n.language, opt);
	const items = [
		...events.map((e) => ({
			day: plusDays(start, e.day - 1),
			title: e.label,
			activity: undefined,
			kind: e.workshop ? ("workshop" as const) : ("event" as const),
		})),
		...activities.flatMap((a) => [
			...(dateKey(a.opens) !== dateKey(a.due)
				? [
						{
							day: dateKey(a.opens),
							title: a.title,
							activity: a,
							kind: "starts" as const,
						},
					]
				: []),
			{
				day: dateKey(a.due),
				title: a.title,
				activity: a,
				kind: "due" as const,
			},
		]),
	].sort(
		(a, b) =>
			a.day.localeCompare(b.day) ||
			(a.activity?.[a.kind === "starts" ? "opens" : "due"] ?? "").localeCompare(
				b.activity?.[b.kind === "starts" ? "opens" : "due"] ?? "",
			),
	);
	const offset = (new Date(first).getUTCDay() + 6) % 7;
	const following = `${plusDays(first, 31).slice(0, 7)}-01`;
	const count = (Date.parse(following) - Date.parse(first)) / 86400000;
	const cells = Array.from(
		{ length: Math.ceil((count + offset) / 7) * 7 },
		(_, i) => plusDays(first, i - offset),
	);
	function jump(date: string) {
		month(`${date.slice(0, 7)}-01`);
		onDate(date);
	}
	const current = items.filter((e) => e.day === focus);
	return (
		<div className="month-panel panel">
			<div className="between">
				<h2>{t("calendar")}</h2>
				<button type="button" className="quiet" onClick={() => jump(today)}>
					{t("today")}
				</button>
			</div>
			<div className="month-layout">
				<div>
					<div className="month-controls">
						<button
							type="button"
							aria-label={t("prevMonth")}
							onClick={() => jump(`${plusDays(first, -1).slice(0, 7)}-01`)}
						>
							<ChevronLeft />
						</button>
						<strong aria-live="polite">
							{fmt(first, { month: "long", year: "numeric" })}
						</strong>
						<button
							type="button"
							aria-label={t("nextMonth")}
							onClick={() => jump(following)}
						>
							<ChevronRight />
						</button>
					</div>
					<div className="month-grid" key={first}>
						{cells.slice(0, 7).map((day) => (
							<small key={day}>{fmt(day, { weekday: "short" })}</small>
						))}
						{cells.map((day) => {
							const n = items.filter((e) => e.day === day).length;
							return (
								<button
									type="button"
									key={day}
									aria-label={
										fmt(day, { dateStyle: "full" }) +
										(n ? ` · ${t("events", { n })}` : "")
									}
									aria-current={day === today ? "date" : undefined}
									aria-pressed={focus === day}
									data-outside={day.slice(0, 7) !== first.slice(0, 7)}
									onClick={() => jump(day)}
								>
									<span>{Number(day.slice(-2))}</span>
									{!!n && <i aria-hidden="true" data-many={n > 1} />}
								</button>
							);
						})}
					</div>
				</div>
				<div className="day-agenda" key={focus}>
					<div className="between">
						<strong>
							{focus
								? fmt(focus, {
										weekday: "short",
										month: "short",
										day: "numeric",
									})
								: t("allDates")}
						</strong>
						<small>WAT</small>
					</div>
					{!select && (
						<button type="button" className="quiet" onClick={() => onDate("")}>
							{t("allDates")}
						</button>
					)}
					{focus && !current.length && <p>{t("noDate")}</p>}
					{(focus ? current : items.slice(0, 4)).map(
						({ activity: a, kind, title, day }, i) => {
							const lesson = lessons?.find((l) => l.id === a?.lesson);
							const Icon = !a
								? UsersRound
								: kind === "starts"
									? CalendarDays
									: Clock3;
							return (
								<div
									className="day-item"
									key={(a?.id ?? title + day + i) + kind}
								>
									<Icon size={18} />
									<div>
										<h3>{title}</h3>
										<small>
											{!focus && `${displayDate(day, i18n.language)} · `}
											{t(kind)}{" "}
											{a &&
												fmt(kind === "starts" ? a.opens : a.due, {
													hour: "numeric",
													minute: "2-digit",
												})}
											{a && ` · ${t(lesson?.complete ? "complete" : a.status)}`}
										</small>
										{a?.overridden && <p>{a.reason}</p>}
										{select && lesson && !lesson.locked && (
											<button
												className="quiet"
												type="button"
												onClick={() => select(lesson.id)}
											>
												{t("go")} <ChevronRight size={14} />
											</button>
										)}
									</div>
								</div>
							);
						},
					)}
				</div>
			</div>
		</div>
	);
}
