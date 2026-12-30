import { learnerWorkshops } from "@dexta/pkg-contracts";
import { Link, useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { Loading } from "../shell/states";
import {
	AttendanceProgress,
	AttendanceStatus,
	Reflection,
	useAttendance,
} from "./learner-attendance";
import { calendarFile } from "./workshop-calendar";

type Sessions = ReturnType<typeof learnerWorkshops.parse>;

export function Itinerary({ enrollment }: { enrollment: string }) {
	const { t, i18n } = useTranslation("learning");
	const focus = useLocation({
		select: (l) => new URLSearchParams(l.hash).get("workshop"),
	});
	const [sessions, set] = useState<Sessions>();
	const history = useAttendance(enrollment);
	useEffect(() => {
		if (!sessions || !focus) return;
		const session = document.getElementById(`workshop-${focus}`);
		if (session instanceof HTMLDetailsElement) {
			session.open = true;
			session.scrollIntoView({ block: "center" });
		}
	}, [focus, sessions]);
	const [retry, refresh] = useState(0);
	const [failed, fail] = useState(false);
	useEffect(() => {
		const ctrl = new AbortController();
		fail(false);
		api
			.GET("/api/v1/workshops/{id}/itinerary", {
				signal: ctrl.signal,
				cache: retry ? "reload" : "no-store",
				params: { path: { id: enrollment } },
			})
			.then((r) => {
				if (!ctrl.signal.aborted) set(learnerWorkshops.parse(r.data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [enrollment, retry]);
	if (failed)
		return (
			<p role="alert">
				{t("sessionLoad")}{" "}
				<button type="button" onClick={() => refresh(retry + 1)}>
					{t("retry")}
				</button>
			</p>
		);
	if (!sessions) return <Loading />;
	if (!sessions.length) return <p>{t("attHistoryEmpty")}</p>;
	const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const stamp = (utc: string, timeZone: string) =>
		new Date(utc).toLocaleString(i18n.language, {
			timeZone,
			dateStyle: "medium",
			timeStyle: "short",
		});
	return (
		<section className="dashboard-block workshop-list">
			<h2>{t("workshopCalendar")}</h2>
			<AttendanceProgress history={history} />
			{sessions.map((w) => {
				const item = history.items?.find((x) => x.id === w.id);
				return (
					<details key={w.id} id={`workshop-${w.id}`} className="att-entry">
						<summary>
							<span className="workshop-when">
								<strong>{w.title}</strong>
								<small>{stamp(w.starts, "Africa/Lagos")} WAT</small>
							</span>
							{item && <AttendanceStatus item={item} />}
						</summary>
						<div className="flow">
							{item && <Reflection enrollment={enrollment} item={item} />}
							<p>
								{t("sessionEnd")} · {stamp(w.ends, "Africa/Lagos")}
							</p>
							{localZone !== "Africa/Lagos" && (
								<p>
									{localZone} · {stamp(w.starts, localZone)} –{" "}
									{stamp(w.ends, localZone)}
								</p>
							)}
							<strong>
								{w.remote ? t("remoteSession") : t("physicalSession")} ·{" "}
								{w.location}
							</strong>
							<p>
								{t("facilitator")} · {w.facilitator}
							</p>
							<h3>{t("sessionAgenda")}</h3>
							<p>{w.agenda}</p>
							{w.summary && (
								<>
									<h3>{t("followTitle")}</h3>
									<p>{w.summary}</p>
								</>
							)}
							{w.assignment && (
								<Link
									className="staff-action"
									to="/app/$page"
									params={{ page: "projects" }}
									hash={`assignment=${w.assignment}`}
								>
									{t("followOpen")}
								</Link>
							)}
							<button
								type="button"
								className="staff-action"
								onClick={() => {
									const url = URL.createObjectURL(
										new Blob([calendarFile(w)], {
											type: "text/calendar;charset=utf-8",
										}),
									);
									const anchor = document.createElement("a");
									anchor.href = url;
									anchor.download = "dexta-workshop.ics";
									anchor.click();
									setTimeout(() => URL.revokeObjectURL(url), 1000);
								}}
							>
								{t("addReminder")}
							</button>
						</div>
					</details>
				);
			})}
		</section>
	);
}
