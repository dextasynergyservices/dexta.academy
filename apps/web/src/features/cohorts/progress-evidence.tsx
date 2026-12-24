import { progressEvidence, type RosterRow } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { address, type Role } from "../shell/navigation";
import { Loading, Problem } from "../shell/states";

type RecordData = ReturnType<typeof progressEvidence.parse>;
export function useEvidence(id: string | null) {
	const [result, set] = useState<{ id: string; data?: RecordData }>();
	const [attempt, reload] = useState(0);
	useEffect(() => {
		if (!id) {
			set(undefined);
			return;
		}
		const ctrl = new AbortController();
		if (attempt > 0) set(undefined);
		api
			.GET("/api/v1/enrollments/{id}/progress-evidence", {
				params: { path: { id } },
				cache: "no-store",
				signal: ctrl.signal,
			})
			.then((r) => {
				if (!ctrl.signal.aborted)
					set({ id, data: progressEvidence.parse(r.data) });
			})
			.catch(() => {
				if (!ctrl.signal.aborted) set({ id });
			});
		return () => ctrl.abort();
	}, [id, attempt]);
	const current = id && result?.id === id ? result : undefined;
	return {
		data: current?.data,
		failed: !!current && !current.data,
		retry: () => reload((i) => i + 1),
	};
}

const statuses = {
	pending: "attPending",
	present: "attPresent",
	absent: "attAbsent",
	excused: "attExcused",
	proposed: "attProposed",
	equivalent: "attEquivalent",
} as const;
export function Evidence({
	result,
	role,
	profile,
}: {
	result: ReturnType<typeof useEvidence>;
	role: Role;
	profile: RosterRow;
}) {
	const { t, i18n } = useTranslation("cohorts");
	const { t: s } = useTranslation("shell");
	const { t: l } = useTranslation("learning");
	const { data, failed, retry } = result;
	if (failed)
		return (
			<Problem state={navigator.onLine ? "error" : "offline"} retry={retry} />
		);
	if (!data) return <Loading />;
	const date = new Intl.DateTimeFormat(i18n.language, {
		dateStyle: "medium",
		timeZone: "Africa/Lagos",
	});
	return (
		<section className="flow">
			<div className="cat-title">
				<h2>{s("academicEvidence")}</h2>
				{(data.sessions.length === 100 || data.work.length === 100) && (
					<small>{t("recentEvidence")}</small>
				)}
			</div>
			<div className="dashboard-panes record-grid">
				<section className="dashboard-block">
					<h3>{t("workList")}</h3>
					<div className="dashboard-list">
						{!data.work.length && <p>{t("workEmpty")}</p>}
						{data.work.map((x) => (
							<div key={x.id} className="dashboard-item">
								<div className="item-copy">
									<strong>{x.title}</strong>
									<small>
										{t(x.kind)} ·{" "}
										{t(x.submitted ? "submittedWork" : "noSubmission")}
									</small>
								</div>
							</div>
						))}
					</div>
					<Link
						className="staff-action"
						to={address(role, "competencies")}
						hash={`learner=${profile.id}&scope=${profile.scope}`}
					>
						{t("skillHistory")} →
					</Link>
				</section>
				<section className="dashboard-block">
					<h3>{l("attendanceTitle")}</h3>
					<div className="dashboard-list">
						{!data.sessions.length && <p>{l("attHistoryEmpty")}</p>}
						{data.sessions.map((x) => (
							<div key={x.id} className="dashboard-item">
								<div className="item-copy">
									<strong>{x.title}</strong>
									<small>
										{date.format(new Date(x.starts))} ·{" "}
										{x.status ? l(statuses[x.status]) : t("notRecorded")}
									</small>
								</div>
							</div>
						))}
					</div>
					<small>{l("attRule")}</small>
					<h3>{t("supportNeeds")}</h3>
					<div className="panel flow profile-actions">
						<p>
							{profile.summary
								? t("supportCounts", {
										blockers: profile.summary.blockers,
										overdue: profile.summary.overdue,
									})
								: s("notLive")}
						</p>
						{data.support.map((k) => (
							<strong key={k}>{t(k)}</strong>
						))}
					</div>
				</section>
			</div>
		</section>
	);
}
