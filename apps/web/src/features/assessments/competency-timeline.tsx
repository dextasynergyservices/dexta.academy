import { type candidateList, competencyTimeline } from "@dexta/pkg-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";

type Packet = ReturnType<typeof candidateList.parse>[number];
type Timeline = ReturnType<typeof competencyTimeline.parse>;
export function CompetencyTimeline({ person }: { person: Packet }) {
	const { t, i18n } = useTranslation("assessments");
	const [timeline, set] = useState<Timeline>();
	const [error, fail] = useState(false);
	const [attempt, retry] = useState(0);
	useEffect(() => {
		let live = true;
		fail(false);
		api
			.GET("/api/v1/talent-cases/{id}/timeline", {
				params: { path: { id: person.id } },
				cache: attempt ? "reload" : "no-store",
				signal: AbortSignal.timeout(20000),
			})
			.then((r) => {
				if (live) set(competencyTimeline.parse(r.data));
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [person.id, attempt]);
	const date = new Intl.DateTimeFormat(i18n.language, {
		dateStyle: "medium",
		timeZone: "Africa/Lagos",
	});
	return (
		<section className="skill-timeline">
			<h3>{t("progressTimeline")}</h3>
			{!timeline &&
				(error ? (
					<p role="alert">
						{t("error")}{" "}
						<button type="button" onClick={() => retry((n) => n + 1)}>
							{t("retry")}
						</button>
					</p>
				) : (
					<p role="status">{t("loading")}</p>
				))}
			{timeline && (
				<small>
					{timeline.capturedAt
						? t("timelineDate", {
								date: date.format(new Date(timeline.capturedAt)),
							})
						: t("timelineMissing")}
				</small>
			)}
			{timeline && timeline.priorRevision > 0 && (
				<p className="review-notice">
					{t("earlierReviews", { revision: timeline.priorRevision })}
				</p>
			)}
			{!person.skills.length && <small>{t("none")}</small>}
			{person.skills.map((skill) => {
				const entries =
					timeline?.entries.filter((e) => e.skill === skill.skill) ?? [];
				const summary = (
					<span className="talent-line">
						<span>
							{skill.skill}
							<small>
								{skill.baseline === null
									? t("noBaseline")
									: t("entryLevel", { level: skill.baseline })}
							</small>
						</span>
						<strong>
							{skill.current
								? t("verifiedLevel", { level: skill.current })
								: t("unverifiedSkill")}
							{skill.current > 0 && (
								<progress
									style={{
										display: "block",
										width: "100%",
										accentColor: "var(--foreground)",
										height: 7,
									}}
									aria-label={skill.skill}
									value={skill.current}
									max={4}
								/>
							)}
						</strong>
					</span>
				);
				if (!entries.length)
					return (
						<div className="timeline-empty" key={skill.skill}>
							{summary}
							{timeline?.capturedAt && <small>{t("noCheckpoints")}</small>}
						</div>
					);
				return (
					<details key={skill.skill}>
						<summary>{summary}</summary>
						<ol>
							{entries.map((item) => (
								<li
									key={[
										item.verifiedAt,
										item.title,
										item.level,
										item.entry,
									].join("-")}
								>
									<div className="between">
										<strong>
											{item.entry
												? t("entryCheck")
												: item.week
													? t("timelineWeek", { week: item.week })
													: t("verifiedCheck")}
										</strong>
										<b>{item.level}/4</b>
									</div>
									<time dateTime={item.verifiedAt}>
										{date.format(new Date(item.verifiedAt))}
									</time>
									<p>{item.title}</p>
									{item.feedback && (
										<blockquote>
											<strong>{t("releasedFeedback")}</strong>
											<p>{item.feedback}</p>
										</blockquote>
									)}
								</li>
							))}
						</ol>
					</details>
				);
			})}
		</section>
	);
}
