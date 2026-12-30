import { type TeamSummary, teamList, teamSpace } from "@dexta/pkg-contracts";
import {
	CalendarDays,
	MessagesSquare,
	Plus,
	RefreshCw,
	UsersRound,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { api } from "@/lib/api";
import { ActiveFilters } from "../list-tools";
import { useListWindow } from "../pagination";
import { People, useRead } from "./data";
import { ScheduleDialog, TeamAppointment } from "./defence-schedule";
import { Observations } from "./observations";
import { Pairing } from "./pairing";
import { Tasks } from "./tasks";
import "./teams.css";
import { Link, useLocation } from "@tanstack/react-router";
import { Submission } from "./submission";

export default function Teams({
	initial,
	mentor = false,
	enrollment,
}: {
	initial?: string;
	mentor?: boolean;
	enrollment?: string;
}) {
	const { t } = useTranslation("teams");
	const hash = useLocation({ select: (l) => l.hash });
	const team = new URLSearchParams(hash).get("team") ?? undefined;
	const { t: copy } = useTranslation("shell");
	const [term, search] = useState("");
	const pager = useListWindow(JSON.stringify([enrollment, mentor, term, team]));
	const list = useRead(
		pager.key,
		(signal) =>
			enrollment
				? api.GET("/api/v1/learning/{id}/teams", {
						params: {
							path: { id: enrollment },
							query: { ...pager.query, team },
						},
						signal,
					})
				: mentor
					? api.GET("/api/v1/teams/assigned", {
							signal,
							params: { query: { ...pager.query, team } },
						})
					: api.GET("/api/v1/teams", {
							signal,
							params: {
								query: { ...pager.query, team, q: team ? undefined : term },
							},
						}),
		teamList,
	);
	const [editing, set] = useState<TeamSummary | "new" | undefined>(() =>
		location.hash.startsWith("#learner=") ? "new" : undefined,
	);
	const [appointment, book] = useState<TeamSummary>();
	const [selected, pick] = useState(initial ?? "");
	const { t: learning } = useTranslation("learning");
	const [saved, notify] = useState(false);
	const current = team
		? list.data?.find((x) => x.id === team)
		: (pager.rows(list.data)?.find((x) => x.id === selected) ?? list.data?.[0]);
	const manage = !mentor && !enrollment;
	const matches = team
		? list.data?.filter((x) => x.id === team)
		: pager.rows(list.data);
	return (
		<section className="tm flow">
			{!enrollment && (
				<div className="tm-bar">
					<div>
						<h1>{t(mentor ? "mine" : "heading")}</h1>
						<p>{t(mentor ? "support" : "intro")}</p>
					</div>
					{manage && (
						<button
							className="action"
							type="button"
							onClick={() => {
								notify(false);
								set("new");
							}}
						>
							<Plus size={16} />
							{t("assign")}
						</button>
					)}
				</div>
			)}
			{saved && <p role="status">{t("saved")}</p>}
			{enrollment && !current && <h1>{learning("teamSpace")}</h1>}
			{team && (
				<Link className="cat-back" to="." hash="">
					{copy("allTeamsNav")}
				</Link>
			)}
			{list.state}
			{list.data && !current && <p className="panel">{t("empty")}</p>}
			{manage ? (
				<>
					<div className="team-find">
						{!team && (term || !!list.data?.length) && (
							<input
								type="search"
								maxLength={100}
								value={term}
								onChange={(e) => search(e.target.value)}
								aria-label={t("findTeam")}
								placeholder={t("findTeam")}
							/>
						)}
						{term && matches?.length === 0 && (
							<p role="status">{t("noTeam")}</p>
						)}
					</div>
					{!team && (
						<ActiveFilters
							items={[
								term && {
									label: term,
									remove: () => {
										search("");
										pager.reset();
									},
								},
							]}
						/>
					)}
					<div className="tm-cards">
						{matches?.map((x) => (
							<article key={x.id} className="panel flow">
								<div>
									<div className="tm-bar">
										<h2>{x.name}</h2>
										<span className="list-pill">{t(x.status)}</span>
									</div>
									<p>
										{x.title} · {x.cohortName}
									</p>
								</div>
								<People team={x} />
								<TeamAppointment
									team={x}
									edit={() => {
										notify(false);
										book(x);
									}}
								/>
								<small>
									{t("mentor")} · {x.mentor.name}
								</small>
								<button
									type="button"
									className="action"
									disabled={x.status === "closed"}
									onClick={() => {
										notify(false);
										set(x);
									}}
								>
									{t("manage")}
								</button>
							</article>
						))}
					</div>
				</>
			) : (
				current && (
					<>
						{matches && matches.length > 1 && (
							<ChoiceField
								label={t("team")}
								value={current.id}
								onChange={(e) => pick(e.target.value)}
							>
								{matches.map((x) => (
									<option key={x.id} value={x.id}>
										{x.name} · {x.title}
									</option>
								))}
							</ChoiceField>
						)}
						<Space id={current.id} key={current.id} />
					</>
				)
			)}
			{!team && pager.controls(list.data)}
			{manage && appointment && (
				<ScheduleDialog
					team={appointment}
					close={() => {
						book(undefined);
						list.reload();
					}}
					saved={() => {
						book(undefined);
						notify(true);
						list.reload();
					}}
				/>
			)}
			{manage && editing && (
				<Pairing
					team={editing === "new" ? undefined : editing}
					close={() => {
						set(undefined);
						list.reload();
					}}
					save={() => {
						set(undefined);
						notify(true);
						list.reload();
					}}
				/>
			)}
		</section>
	);
}
function Space({ id }: { id: string }) {
	const { t: chat } = useTranslation("community");
	const { t, i18n } = useTranslation("teams");
	const history = useListWindow(id);
	const {
		data: x,
		state,
		reload,
	} = useRead(
		history.key,
		async (signal) => {
			const tasks: ReturnType<typeof teamSpace.parse>["tasks"] = [];
			let taskAfter: string | undefined;
			for (;;) {
				const result = await api.GET("/api/v1/teams/{id}", {
					params: { path: { id }, query: { ...history.query, taskAfter } },
					signal,
				});
				if (!result.data) return result;
				const part = teamSpace.parse(result.data);
				tasks.push(...part.tasks);
				if (part.tasks.length < 50)
					return { response: result.response, data: { ...part, tasks } };
				const next = part.tasks.at(-1)?.id;
				if (next === taskAfter) throw Error();
				taskAfter = next;
			}
		},
		teamSpace,
	);
	const [saved, notify] = useState(false);
	if (!x) return state;
	const formatter = new Intl.DateTimeFormat(i18n.language, {
		timeZone: "Africa/Lagos",
		dateStyle: "medium",
		timeStyle: "short",
	});
	const date = (value: string) => formatter.format(new Date(value));
	const mentor = x.viewer === "mentor";
	const Heading = mentor || location.pathname === "/app/teams" ? "h2" : "h1";
	const done = x.tasks.filter((task) => task.status === "done").length;
	const blocked = x.tasks.filter((task) => task.status === "blocked").length;
	return (
		<>
			<div className="team-intro">
				<div className="tm-bar">
					<div>
						<Heading>{x.title}</Heading>
						<p>
							{x.name} · {x.cohortName}
						</p>
					</div>
					<span className="list-pill">{t(x.status)}</span>
					<button
						className="tm-link"
						type="button"
						onClick={() => {
							notify(false);
							reload();
						}}
					>
						<RefreshCw size={15} />
						{t("refresh")}
					</button>
				</div>
				<TeamAppointment team={x} />
				<div className="team-summary">
					<div>
						<strong>
							{t("progress", { count: done, total: x.tasks.length })}
						</strong>
						<progress
							aria-label={t("tasks")}
							max={x.tasks.length || 1}
							value={done}
						/>
					</div>
					<span>
						<UsersRound size={17} />
						{t("memberCount", { count: x.members.length })}
					</span>
					<span>
						<CalendarDays size={17} />
						{t("due")} · {date(x.due)} WAT
					</span>
					{blocked > 0 && (
						<span>
							{blocked} · {t("blocked")}
						</span>
					)}
				</div>
			</div>
			{saved && <p role="status">{t("saved")}</p>}
			<nav aria-label={t("sections")} className="team-jumps">
				{(["overviewTeam", "tasks", "submission", "history"] as const).map(
					(section) => (
						<button
							key={section}
							type="button"
							onClick={() => {
								const target = document.getElementById(id + section);
								target?.focus({ preventScroll: true });
								target?.scrollIntoView({
									block: "start",
									behavior: matchMedia("(prefers-reduced-motion: reduce)")
										.matches
										? "instant"
										: "smooth",
								});
							}}
						>
							{t(section)}
						</button>
					),
				)}
			</nav>
			<div tabIndex={-1} id={`${id}overviewTeam`} className="tm-grid">
				<section className="panel flow">
					<h2>{t("project")}</h2>
					<p>{x.scenario}</p>
					<details>
						<summary>{t("objectives")}</summary>
						<p>{x.objectives}</p>
						<strong>{t("criteria")}</strong>
						<p>{x.criteria}</p>
					</details>
					<dl>
						{(
							[
								["start", x.opens],
								["due", x.due],
								// The release closes exclusively at midnight. Show the last available minute.
								["end", new Date(Date.parse(x.closes) - 1).toISOString()],
							] as const
						).map(([k, v]) => (
							<div key={k}>
								<dt>{t(k)}</dt>
								<dd>{date(v)} WAT</dd>
							</div>
						))}
					</dl>
				</section>
				<section className="panel flow">
					<h2>{t(mentor ? "mine" : "members")}</h2>
					<People team={x} tasks={x.tasks} />
					<p>
						{t("mentor")} · {x.mentor.name}
					</p>
					<small>{t(mentor ? "hint" : "lead")}</small>
				</section>
			</div>
			{x.status !== "scheduled" && (
				<Link
					className="tm-link team-chat-link"
					to={mentor ? "/admin/$role/$page" : "/app/$page"}
					params={{ role: "mentor", page: "community" }}
					hash={`channel=team:${x.id}`}
				>
					<MessagesSquare size={18} />
					{chat("open")}
				</Link>
			)}
			<div className="team-section flow" tabIndex={-1} id={`${id}submission`}>
				<Submission space={x} />
				<Observations space={x} />
			</div>
			<div className="team-section flow" tabIndex={-1} id={`${id}tasks`}>
				<Tasks
					space={x}
					reload={() => {
						notify(true);
						reload();
					}}
					date={date}
				/>
			</div>
			<section tabIndex={-1} id={`${id}history`} className="panel flow">
				<h2>{t("history")}</h2>
				{!x.events.length && <p>{t("noActivity")}</p>}
				{history.rows(x.events)?.map((e) => (
					<div className="tm-bar" key={e.id}>
						<span>
							<strong>{e.actor}</strong> · {eventText(e.action, t)} · {e.title}
						</span>
						<small>{date(e.at)} WAT</small>
					</div>
				))}
				{history.controls(x.events)}
			</section>
		</>
	);
}
function eventText(
	action: string,
	t: (
		s: "created" | "roster" | "task" | "doing" | "blocked" | "done",
	) => string,
) {
	switch (action) {
		case "created":
		case "roster":
		case "task":
		case "doing":
		case "blocked":
		case "done":
			return t(action);
		default:
			return "";
	}
}
