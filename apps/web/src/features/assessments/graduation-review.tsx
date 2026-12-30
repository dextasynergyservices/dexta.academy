import type { graduationStatus } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { CircleCheck, Clock3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { address } from "../shell/navigation";

type Status = ReturnType<typeof graduationStatus.parse>;
export function GraduationReview({ data }: { data: Status }) {
	const { t, i18n } = useTranslation("assessments");
	const { details: d, grade, capstone, decision } = data;
	if (!grade || !d) return null;
	const fmt = new Intl.NumberFormat(i18n.language, {
		maximumFractionDigits: 2,
	});
	const percent = (n?: number | null) =>
		n == null ? t("noScore") : `${fmt.format(n)}%`;
	const minimum = (n: number) => t("atLeast", { value: percent(n) });
	const below = d.skills.filter(
		(x) => !x.current || x.current < d.minimumCompetency,
	);
	const gates = [
		[
			t("overall"),
			!grade.gates.includes("overall"),
			`${percent(grade.overall)} · ${minimum(d.pass)}`,
		],
		[
			t("weekly"),
			!grade.gates.includes("projects"),
			t("approvedCount", {
				count: data.projects.length,
				total: data.requiredProjects ?? 3,
			}),
		],
		[
			t("capstone"),
			!grade.gates.includes("capstone"),
			capstone
				? t("capstoneParts", {
						team: percent(capstone.team),
						individual: percent(capstone.individual),
					})
				: t("missingFinal"),
		],
		[
			t("defence"),
			!grade.gates.includes("defence"),
			`${percent(capstone?.defence)} · ${minimum(d.defenceMinimum)}`,
		],
		[
			t("profile"),
			!grade.gates.includes("skills"),
			t("skillsRequired", { level: d.minimumCompetency }) +
				(below.length
					? ` · ${below.map((s) => `${s.skill} ${s.current}/4`).join(", ")}`
					: ""),
		],
		[
			t("attendance"),
			!grade.gates.includes("attendance"),
			t("creditCount", { credits: d.credits, required: d.workshops }),
		],
		[
			t("evaluatorReview"),
			d.reviewValid,
			d.reviewValid ? t("reviewRecorded") : t("reviewMissing"),
		],
		[
			t("leadDecision"),
			!!decision,
			decision ? t("graduated") : t("confirmationNeeded"),
		],
	] as const;
	return (
		<>
			<div className="score-guide">
				<strong>
					{t("requirementsMet", {
						count: gates.filter((g) => g[1]).length,
						total: gates.length,
					})}
				</strong>
				<progress
					max={gates.length}
					value={gates.filter((g) => g[1]).length}
					aria-label={t("readinessTitle")}
				/>
			</div>
			<ul className="outcome-gates">
				{gates.map(([label, met, detail], i) => {
					const Icon = met ? CircleCheck : Clock3;
					return (
						<li key={label} data-met={met}>
							<Icon size={18} aria-hidden="true" />
							<span>
								<strong>{label}</strong>
								<small>{detail}</small>
							</span>
							<small>
								{t(met ? "gateMet" : i === 7 ? "pendingResult" : "blockedGate")}
							</small>
						</li>
					);
				})}
			</ul>
			<details>
				<summary>
					{t("assessmentMark")} · {percent(grade.assessments)}
				</summary>
				{!d.assessments.length && <p>{t("noScore")}</p>}
				{d.assessments.map((x) => (
					<div className="gate-evidence" key={x.id}>
						<Link
							to={address("lead", "reviews")}
							hash={`scope=${d.scope}&attempt=${x.id}`}
						>
							{x.title} · {percent(x.score)}
						</Link>
						{x.feedback && <p>{x.feedback}</p>}
					</div>
				))}
			</details>
			<details>
				<summary>
					{t("weekly")} · {data.projects.length}/{data.requiredProjects ?? 3}
				</summary>
				{!data.projects.length && <p>{t("noApprovedWork")}</p>}
				{data.projects.map((x) => {
					const work = d.work.find((w) => w.id === x.id);
					return (
						<div key={x.id} className="gate-evidence">
							<strong>
								{x.title} · {percent(x.score)}
							</strong>
							{work?.items.map((item) => (
								<p key={item.position}>
									{URL.canParse(item.value) &&
									new URL(item.value).protocol === "https:" &&
									!new URL(item.value).username &&
									!new URL(item.value).password ? (
										<a
											href={item.value}
											target="_blank"
											rel="noopener noreferrer"
										>
											{item.value}
										</a>
									) : (
										item.value
									)}
									{item.sha && <code> {item.sha}</code>}
								</p>
							))}
							{work?.reflection && <p>{work.reflection}</p>}
							{work?.feedback && <p>{work.feedback}</p>}
						</div>
					);
				})}
			</details>
			<details>
				<summary>
					{t("attendance")} · {d.credits}/{d.workshops}
				</summary>
				<p>{t("creditRule")}</p>
				{d.sessions.map((x) => (
					<p key={x.id}>
						{x.title} ·{" "}
						{x.status === "absent"
							? t("absentGate")
							: x.status === "excused"
								? t("excusedGate")
								: x.credited
									? t(
											x.status === "equivalent"
												? "equivalentGate"
												: "presentGate",
										)
									: t("notConfirmed")}
					</p>
				))}
			</details>
			{d.decisions.length > 0 && (
				<details>
					<summary>
						{t("decisionHistory")} · {d.decisions.length}
					</summary>
					{d.decisions.map((x) => (
						<div className="gate-evidence" key={x.revision}>
							<strong>
								v{x.revision} · {percent(x.score)} ·{" "}
								{new Intl.DateTimeFormat(i18n.language, {
									dateStyle: "medium",
									timeStyle: "short",
									timeZone: "Africa/Lagos",
								}).format(new Date(x.date))}{" "}
								WAT
							</strong>
							<p>{x.reason}</p>
						</div>
					))}
				</details>
			)}
		</>
	);
}
