import { reviewQueue } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import {
	ArrowUpRight,
	CircleCheck,
	ClipboardList,
	ListChecks,
	Presentation,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { Scope } from "../assessments/common";
import { useWorkCount } from "../shell/groups";
import { useRead } from "../teams/data";
import { DefenceTime, useSchedule } from "../teams/defence-schedule";
import { address } from "./navigation";

export default function EvaluatorOverview() {
	return <Scope>{(s) => <Workload scope={s.scope} />}</Scope>;
}
function Workload({ scope }: { scope: string }) {
	const { t } = useTranslation("shell");
	const { t: a } = useTranslation("assessments");
	const { t: team } = useTranslation("teams");
	const queue = useRead(
		scope,
		(signal) =>
			api.POST("/api/v1/reviews/queue", {
				signal,
				cache: "no-store",
				body: { scope, filter: "pending", page: 0 },
			}),
		reviewQueue,
	);
	const defences = useSchedule();
	const assigned = defences.data?.filter((x) => x.scopes.includes(scope));
	const data = queue.data;
	useWorkCount(data?.pending);
	const hash = `scope=${scope}`;
	const reviews = address("evaluator", "reviews");
	const defence = address("evaluator", "defence");
	return (
		<>
			<div className="overview-metrics evaluator-metrics">
				{(
					[
						[
							ClipboardList,
							t("pendingTasks"),
							data?.pending,
							reviews,
							`${hash}&filter=pending`,
						],
						[
							CircleCheck,
							t("doneTasks"),
							data?.assigned === undefined || data.pending === undefined
								? undefined
								: data.assigned - data.pending,
							reviews,
							`${hash}&filter=reviewed`,
						],
						[Presentation, t("defences"), assigned?.length, defence, hash],
						[
							ListChecks,
							t("evidenceTasks"),
							data?.unverified,
							address("evaluator", "competencies"),
							hash,
						],
					] as const
				).map(([Icon, label, value, to, params]) => (
					<Link key={label} className="panel" to={to} hash={params}>
						<Icon size={19} aria-hidden="true" />
						<small>{label}</small>
						<b>{value ?? "—"}</b>
					</Link>
				))}
			</div>
			<div className="dashboard-panes">
				<section className="flow">
					<div className="between">
						<h2>{t("priority")}</h2>
						<Link className="jump-link" to={reviews} hash={hash}>
							{t("viewAll")} <ArrowUpRight size={16} />
						</Link>
					</div>
					{queue.state}
					{data && (
						<div className="dashboard-list">
							{!data.rows.length && <p>{a("clear")}</p>}
							{data.rows.slice(0, 4).map((x) => (
								<Link
									key={x.id}
									className="dashboard-item submission-row"
									to={reviews}
									hash={`${hash}&attempt=${x.id}`}
								>
									<span className="item-copy">
										<strong>{x.name}</strong>
										<small>{x.title}</small>
									</span>
									<span className="list-pill warning">{t("pendingCheck")}</span>
								</Link>
							))}
						</div>
					)}
				</section>
				<section className="flow">
					<div className="between">
						<h2>{t("defenceList")}</h2>
						<Link className="jump-link" to={defence} hash={hash}>
							{t("viewAll")} <ArrowUpRight size={16} />
						</Link>
					</div>
					{defences.state}
					{assigned && (
						<div className="dashboard-list">
							{!assigned.length && <p>{team("noSessions")}</p>}
							{assigned.slice(0, 3).map((x) => (
								<Link
									key={x.team}
									className="dashboard-item"
									to={defence}
									hash={`${hash}&team=${x.team}`}
								>
									<span className="item-copy">
										<strong>
											{x.name} · {x.project}
										</strong>
										<small>
											<DefenceTime at={x.starts} />
										</small>
									</span>
									<span className="list-pill">{team("scheduled")}</span>
								</Link>
							))}
						</div>
					)}
				</section>
			</div>
		</>
	);
}
