import type { Pathway } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { BriefcaseBusiness, CodeXml, Diamond, Pencil } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TestPage, useTests } from "../assessments/learner";
import { PracticeForm } from "./lesson";
import "./projects.css";

export default function Challenges({
	practice,
	data,
	account,
	focus,
	picker,
}: {
	practice: Pick<
		React.ComponentProps<typeof PracticeForm>,
		"write" | "changes" | "disabled"
	>;
	data: Pathway;
	account: string;
	focus: string;
	picker: ReactNode;
}) {
	const { t, i18n } = useTranslation("learning");
	const { t: a } = useTranslation("assessments");
	const [view, filter] = useState<"allProjects" | "individual" | "team">(
		"allProjects",
	);
	const [selected, open] = useState("");
	const [exercise, choose] = useState("");
	const current = data.lessons.find((l) => l.id === exercise && !l.locked);
	const tests = useTests(data.enrollment);
	const pinned = new URLSearchParams(focus).get("assignment");
	const practical = (
		tests.items?.filter((v) => v.kind === "practical") ?? []
	).sort((a, b) => Number(b.id === pinned) - Number(a.id === pinned));
	const card = practical.find((v) => v.id === selected);
	const Icon = /engineer/i.test(data.track)
		? CodeXml
		: /graphic/i.test(data.track)
			? Pencil
			: Diamond;
	const format = new Intl.DateTimeFormat(i18n.language, {
		day: "numeric",
		month: "short",
		hour: "numeric",
		minute: "2-digit",
		timeZone: "Africa/Lagos",
	});
	const individual: ReactNode[] = [];
	const when = (due: string) =>
		t("by", { date: `${format.format(new Date(due))} WAT` });
	for (const test of practical) {
		const last = test.history.at(-1);
		individual.push(
			<ProjectCard
				key={test.id}
				icon={<Icon />}
				title={test.title}
				description={test.instructions}
				status={last?.submitted ? a("submitted") : a(test.status)}
				active={!last?.submitted && test.status === "open"}
				detail={when(test.due)}
			>
				<button type="button" onClick={() => open(test.id)}>
					{last?.submitted ? t("viewSubmission") : t("openChallenge")}
				</button>
			</ProjectCard>,
		);
	}
	const releases = new Map(data.activities.map((r) => [r.lesson, r]));
	for (const lesson of data.lessons) {
		const release = releases.get(lesson.id);
		if (
			!release ||
			lesson.locked ||
			!lesson.practice ||
			release.status === "draft"
		)
			continue;
		const entry = (
			<ProjectCard
				key={lesson.id}
				icon={<Icon />}
				title={lesson.practice}
				description={lesson.evidence || lesson.title}
				status={lesson.complete ? t("complete") : t(release.status)}
				active={!lesson.complete && release.status === "open"}
				detail={when(release.due)}
			>
				<button type="button" onClick={() => choose(lesson.id)}>
					{t("openChallenge")}
				</button>
			</ProjectCard>
		);
		if (lesson.id === focus) individual.unshift(entry);
		else individual.push(entry);
	}
	const team = (
		<ProjectCard
			team
			icon={<BriefcaseBusiness />}
			title={t("teamProject")}
			description={t("teamEmpty")}
			status={t("notAssigned")}
		>
			<Link to="/app/$page" params={{ page: "home" }} hash="team">
				{t("openSpace")}
			</Link>
		</ProjectCard>
	);
	return (
		<section className="projects flow">
			<div className="project-intro">
				<div>
					<h1>{t("projectsTitle")}</h1>
					<p>{t("projectsIntro")}</p>
				</div>
				{picker}
			</div>
			<div className="project-filters">
				{(["allProjects", "individual", "team"] as const).map((key) => (
					<button
						type="button"
						key={key}
						aria-pressed={view === key}
						onClick={() => filter(key)}
					>
						{t(key)}
					</button>
				))}
			</div>
			{view !== "team" && tests.error && (
				<div className="between">
					<p role="alert">{t("assignmentError")}</p>
					<button className="quiet" type="button" onClick={tests.reload}>
						{a("retry")}
					</button>
				</div>
			)}
			<div className="project-grid">
				{view !== "team" && individual[0]}
				{view !== "individual" && team}
				{view !== "team" && individual.slice(1)}
				{view === "individual" && !individual.length && !tests.error && (
					<p role="status" className="panel">
						{tests.items ? t("noChallenges") : a("loading")}
					</p>
				)}
			</div>
			{current && (
				<Dialog
					open
					onOpenChange={(v) => {
						if (!v) choose("");
					}}
				>
					<DialogContent className="flow project-evidence">
						<DialogTitle>{t("practiceTitle")}</DialogTitle>
						<PracticeForm
							{...practice}
							data={data}
							lesson={current}
							close={() => choose("")}
							disabled={
								practice.disabled || releases.get(current.id)?.status !== "open"
							}
						/>
						<Link
							className="home-link"
							to="/app/$page"
							params={{ page: "learn" }}
							hash={current.id}
						>
							{t("go")}
						</Link>
					</DialogContent>
				</Dialog>
			)}
			{card && (
				<Dialog
					open
					onOpenChange={(v) => {
						if (!v) {
							open("");
							tests.reload();
						}
					}}
				>
					<DialogContent className="project-evidence flow">
						<DialogTitle>{t("projectEvidence")}</DialogTitle>
						<TestPage
							project
							key={card.id}
							card={card}
							curriculum={data.version}
							account={account}
							enrollment={data.enrollment}
							back={() => open("")}
							refresh={tests.reload}
						/>
					</DialogContent>
				</Dialog>
			)}
		</section>
	);
}

function ProjectCard({
	team = false,
	active = false,
	icon,
	status,
	title,
	description,
	detail,
	children,
}: {
	team?: boolean;
	active?: boolean;
	icon: ReactNode;
	status: string;
	title: string;
	description: string;
	detail?: string;
	children: ReactNode;
}) {
	const { t } = useTranslation("learning");
	return (
		<article className="project-card" data-team={team}>
			<div className="project-art" aria-hidden="true">
				{icon}
			</div>
			<div className="project-tags">
				<span>{t(team ? "team" : "individual")}</span>
				<span data-active={active}>{status}</span>
			</div>
			<h2>{title}</h2>
			<p>{description}</p>
			<small>{detail}</small>
			{children}
		</article>
	);
}
