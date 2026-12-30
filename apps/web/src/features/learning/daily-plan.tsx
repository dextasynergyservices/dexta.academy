import type { Pathway } from "@dexta/pkg-contracts";
import { useNavigate } from "@tanstack/react-router";
import {
	BookOpen,
	BriefcaseBusiness,
	CalendarDays,
	ChevronRight,
	CircleCheck,
	ClipboardCheck,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { useTests } from "../assessments/learner";
import { completion } from "./completion";
import { dateKey, displayDate, plusDays } from "./month";
import { useAssignments } from "./project-work";

export function DailyPlan({
	data,
	today,
	select,
	tests,
	openActivity,
}: {
	data: Pathway;
	today: string;
	select: (id: string) => void;
	tests: ReturnType<typeof useTests>;
	openActivity: (key: string) => void;
}) {
	const { t, i18n } = useTranslation("learning");
	const { t: exam } = useTranslation("assessments");
	const projects = useAssignments(data.enrollment);
	const { releases, done, required, percent } = completion(data);
	const [expanded, expand] = useState(false);
	const navigate = useNavigate();
	const rows: {
		id: string;
		title: string;
		kind: string;
		date: string;
		done: boolean;
		icon: typeof BookOpen;
		open: () => void;
	}[] = [];
	for (const l of data.lessons) {
		const release = releases.get(l.id);
		if (
			!release ||
			l.locked ||
			release.status !== "open" ||
			l.checkState === "review"
		)
			continue;
		const due = dateKey(release.due);
		if (l.complete && due !== today) continue;
		if (
			due > today &&
			dateKey(release.opens) !== today &&
			!data.progress.some((p) => l.resources.some((r) => r.id === p.resource))
		)
			continue;
		const reflect =
			!l.complete &&
			l.resources
				.filter((r) => r.required)
				.every((r) =>
					data.progress.some((p) => p.resource === r.id && p.confirmed),
				) &&
			!data.reflections.some((r) => r.lesson === l.id && r.reflection.trim());
		rows.push({
			id: l.id,
			title: l.title,
			kind: reflect ? t("planReflection") : l.course,
			date: release.due,
			done: l.complete,
			icon: BookOpen,
			open: () => select(reflect ? `practice=${l.id}` : l.id),
		});
	}
	for (const x of tests.items ?? []) {
		if (x.status !== "open") continue;
		const submitted = !!x.history.at(-1)?.submitted;
		if (submitted && dateKey(x.due) !== today) continue;
		rows.push({
			id: x.id,
			title: x.title,
			kind: exam(x.kind),
			date: x.due,
			done: submitted,
			icon: ClipboardCheck,
			open: () => openActivity(`test=${x.id}`),
		});
	}
	for (const x of projects.items ?? []) {
		if (x.status !== "open") continue;
		const last = x.history.at(-1);
		const submitted =
			!!last?.submitted &&
			(!!last.result ||
				!!last.underReview ||
				!last.feedback ||
				last.attempt >= x.attempts);
		if (submitted && dateKey(x.due) !== today) continue;
		rows.push({
			id: x.id,
			title: x.brief.title,
			kind: t("projectsTitle"),
			date: x.due,
			done: submitted,
			icon: BriefcaseBusiness,
			open: () =>
				void navigate({
					to: "/app/$page",
					params: { page: "projects" },
					hash: `project=${x.id}`,
				}),
		});
	}
	for (const [i, event] of data.events.entries()) {
		if (plusDays(data.start, event.day - 1) === today)
			rows.push({
				id: `event${i}`,
				title: event.label,
				kind: t("calendar"),
				date: today,
				done: false,
				icon: CalendarDays,
				open: () => select("calendar"),
			});
	}
	rows.sort(
		(a, b) =>
			Number(a.done) - Number(b.done) ||
			Date.parse(a.date) - Date.parse(b.date),
	);
	return (
		<section className="panel daily-plan">
			<div className="between">
				<h2>{t("planTitle")}</h2>
				{percent !== null && <strong>{percent}%</strong>}
			</div>
			{required.length > 0 && (
				<>
					<progress
						value={done}
						max={required.length}
						aria-label={t("progress")}
					/>
					<small>{t("planProgress", { done, count: required.length })}</small>
				</>
			)}
			{(expanded ? rows : rows.slice(0, 4)).map((row) => {
				const Icon = row.done ? CircleCheck : row.icon;
				const date = displayDate(row.date, i18n.language, {
					day: "numeric",
					month: "short",
					hour: "numeric",
					minute: "2-digit",
					timeZoneName: "short",
				});
				return (
					<button
						className="plan-line"
						type="button"
						key={row.id}
						data-done={row.done}
						onClick={row.open}
					>
						<span className="tile-icon">
							<Icon size={18} />
						</span>
						<span>
							<strong>{row.title}</strong>
							<small>
								{row.kind} ·{" "}
								{row.done
									? t("complete")
									: row.date === today
										? t("today")
										: t(
												Date.parse(row.date) < Date.now()
													? "planOverdue"
													: "planDue",
												{ date },
											)}
							</small>
						</span>
						<ChevronRight size={16} />
					</button>
				);
			})}
			{tests.error ? (
				<button className="quiet" type="button" onClick={tests.reload}>
					{exam("retry")}
				</button>
			) : null}
			{projects.error ? (
				<button className="quiet" type="button" onClick={projects.refresh}>
					{t("planProjectRetry")}
				</button>
			) : null}
			{!rows.length && !tests.error && !projects.error && (
				<p role="status">
					{tests.items && projects.items ? t("noWork") : exam("loading")}
				</p>
			)}
			<div className="between">
				{rows.length > 4 && (
					<button
						type="button"
						className="quiet"
						aria-expanded={expanded}
						onClick={() => expand(!expanded)}
					>
						{expanded ? t("planLess") : t("planMore", { count: rows.length })}
					</button>
				)}
				<button
					type="button"
					className="quiet"
					onClick={() => select("activities")}
				>
					{t("full")} <ChevronRight size={15} />
				</button>
			</div>
		</section>
	);
}
