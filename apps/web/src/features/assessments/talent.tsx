import {
	candidateList,
	candidatePage,
	candidateQuery,
	panelReview,
	recommendationState,
} from "@dexta/pkg-contracts";
import { Link, useLocation } from "@tanstack/react-router";
import { ArrowUpRight, ChevronRight, LockKeyhole } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { CursorPager, usePageSize } from "../pagination";
import { address } from "../shell/navigation";
import { AcademicTime } from "./academic-time";
import { CompetencyTimeline } from "./competency-timeline";
import { Confirm, Rating } from "./outcomes";
import "./talent.css";

type Candidate = ReturnType<typeof candidateList.parse>[number];
type TalentPage = "overview" | "candidates" | "evidence";
function statusOf(person: Candidate) {
	return person.history[0]?.review.decision ?? "pendingResult";
}
export function TalentPool({ page }: { page: TalentPage }) {
	const { t } = useTranslation("assessments"),
		{ t: s } = useTranslation("shell");
	const [history, move] = useState<string[]>([]);
	const [size, resize] = usePageSize();
	const [q, search] = useState("");
	const [stats, counts] = useState<ReturnType<typeof candidatePage.parse>>();
	const after = history.at(-1);
	const [items, set] = useState<Candidate[]>();
	const selection = useLocation({ select: (l) => l.hash });
	const [initial, open] = useState("");
	const [filter, choose] = useState("");
	const [failed, fail] = useState(false),
		[tick, bump] = useState(0);
	useEffect(() => {
		let live = true;
		fail(false);
		api
			.GET("/api/v1/talent-cases/page", {
				params: {
					query: candidateQuery.parse({
						size,
						after,
						q: page === "candidates" ? q : "",
						status: page === "candidates" ? filter || undefined : undefined,
						selected:
							page === "evidence" &&
							candidateQuery.shape.selected.safeParse(selection).success
								? selection
								: undefined,
					}),
				},
				cache: tick ? "reload" : "no-store",
				signal: AbortSignal.timeout(20000),
			})
			.then((r) => {
				if (!live) return;
				const result = candidatePage.parse(r.data);
				counts(result);
				const records = result.items;
				set(records);
				open((records.find((x) => !x.history.length) ?? records[0])?.id ?? "");
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [tick, page, selection, q, size, filter, after]);

	if (failed)
		return (
			<p role="alert">
				{t("error")}{" "}
				<button type="button" onClick={() => bump((n) => n + 1)}>
					{t("retry")}
				</button>
			</p>
		);
	if (!items || !stats)
		return (
			<div className="panel" role="status">
				{t("loading")}
			</div>
		);
	const overview = page === "overview";
	const poolLink = (
		<Link className="jump-link" to={address("talent", "candidates")}>
			{s("allCandidates")} <ArrowUpRight size={16} />
		</Link>
	);
	if (page === "evidence") {
		const person = items.find((x) => x.id === (selection || initial));
		return (
			<section className="flow outcome talent-area">
				<div className="between">
					{poolLink}
					{import.meta.env.DEV && <small>{t("demoOnly")}</small>}
				</div>
				{person ? (
					<>
						<div className="between">
							<div>
								<h2>{person.name}</h2>
								<small>{person.track}</small>
							</div>
							<span className="list-pill">{t(statusOf(person))}</span>
						</div>
						<div className="review-columns">
							<AcademicPacket person={person} />
							<Recommendation
								key={person.id}
								person={person}
								onSaved={(updated) =>
									set((prev) =>
										prev?.map((x) => (x.id === updated.id ? updated : x)),
									)
								}
							/>
						</div>
					</>
				) : (
					<p role="status">
						{items.length ? s("restrictedReview") : t("none")}
					</p>
				)}
			</section>
		);
	}
	const pending = items.filter((x) => !x.history.length);
	const visible = overview
		? [...pending, ...items.filter((x) => x.history.length)].slice(0, 4)
		: items.filter((x) => !filter || statusOf(x) === filter);
	return (
		<section className="flow outcome talent-area">
			{overview && (
				<>
					<div className="overview-metrics">
						{(
							[
								[s("assignedCandidates"), stats.total],
								[t("awaitingPanel"), stats.pending],
								[t("reviewedCases"), stats.total - stats.pending],
								[s("shortlist"), stats.shortlist],
							] as const
						).map(([label, n]) => (
							<div className="panel" key={label}>
								<small>{label}</small>
								<b>{n}</b>
							</div>
						))}
					</div>
					<div className="review-notice">{s("separation")}</div>
				</>
			)}
			<div className="between">
				<h2>{s(overview ? "assignedPool" : "poolTitle")}</h2>
				{overview ? (
					poolLink
				) : (
					<label>
						{t("caseAction")}
						<select
							value={filter}
							onChange={(e) => {
								move([]);
								choose(e.target.value);
							}}
						>
							<option value="">{t("allDecisions")}</option>
							<option value="pendingResult">{t("awaitingPanel")}</option>
							{recommendationState.options.map((x) => (
								<option key={x} value={x}>
									{t(x)}
								</option>
							))}
						</select>
					</label>
				)}
			</div>
			{!overview && (
				<input
					type="search"
					aria-label={s("candidateSearch")}
					placeholder={s("candidateSearch")}
					maxLength={100}
					value={q}
					onChange={(e) => {
						move([]);
						search(e.target.value);
					}}
				/>
			)}
			<div className="dashboard-list">
				{!visible.length && <p role="status">{t("none")}</p>}
				{visible.map((x) => (
					<Link
						className="dashboard-item talent-row"
						key={x.id}
						to={address("talent", "evidence")}
						hash={x.id}
					>
						<span className="desk-avatar">
							{x.name
								.split(/\s+/)
								.slice(0, 2)
								.map((word) => word[0])
								.join("")}
						</span>
						<span className="item-copy">
							<strong>{x.name}</strong>
							<small>
								{x.track} ·{" "}
								{overview
									? s("approvedReview")
									: `${t("overall")} ${x.overall.toFixed(2)}%`}
							</small>
						</span>
						<span className="talent-state">
							{x.history.length ? t(statusOf(x)) : t("awaitingPanel")}
							<ChevronRight size={16} aria-hidden />
						</span>
					</Link>
				))}
			</div>
			{!overview && (
				<CursorPager
					history={history}
					move={move}
					size={size}
					resize={resize}
					next={stats.next}
				/>
			)}
			{import.meta.env.DEV && <small>{t("demoOnly")}</small>}
		</section>
	);
}
function AcademicPacket({ person }: { person: Candidate }) {
	const { t } = useTranslation("assessments"),
		{ t: s } = useTranslation("shell");
	return (
		<article>
			<div className="between">
				<h3>{s("academicEvidence")}</h3>
				<span className="list-pill">{t("graduated")}</span>
			</div>
			<div className="talent-grades">
				<div>
					<small>{t("overall")}</small>
					<b>{person.overall.toFixed(2)}%</b>
				</div>
				<div>
					<small>{t("defence")}</small>
					<b>{person.defence}%</b>
				</div>
			</div>
			<h3>{t("publishedProjects")}</h3>
			{!person.projects.length && <small>{t("noScore")}</small>}
			{person.projects.map((x) => (
				<div className="talent-line" key={x.id}>
					<span>{x.title}</span>
					<strong>{x.score}%</strong>
				</div>
			))}
			<CompetencyTimeline key={person.id} person={person} />
		</article>
	);
}
const criteria = [
	"discipline",
	"thinking",
	"learning",
	"collaboration",
	"initiative",
	"professionalism",
] as const;

function Recommendation({
	person,
	onSaved,
}: {
	person: Candidate;
	onSaved: (next: Candidate) => void;
}) {
	const { t } = useTranslation("assessments"),
		{ t: s } = useTranslation("shell");
	const [busy, run] = useState(false),
		[failed, fail] = useState(false),
		[success, saved] = useState(false);
	return (
		<article>
			<h3>
				<LockKeyhole size={16} aria-hidden /> {s("recommendation")}
			</h3>
			<form
				key={person.history.length}
				onSubmit={async (e) => {
					e.preventDefault();
					const f = new FormData(e.currentTarget);
					run(true);
					saved(false);
					fail(false);
					try {
						const review = panelReview.parse({
							decision: f.get("decision"),
							rationale: f.get("rationale"),
							...Object.fromEntries(criteria.map((k) => [k, Number(f.get(k))])),
						});
						const r = await api.POST("/api/v1/talent-cases/{id}", {
							params: { path: { id: person.id } },
							body: {
								review,
								revision: person.history[0]?.revision ?? 0,
								confirm: true,
							},
						});
						const updated = candidateList
							.parse(r.data)
							.find((x) => x.id === person.id);
						if (
							!updated ||
							updated.history[0]?.revision !==
								(person.history[0]?.revision ?? 0) + 1
						)
							throw Error();
						onSaved(updated);
						saved(true);
					} catch {
						fail(true);
					} finally {
						run(false);
					}
				}}
			>
				<div className="talent-ratings">
					{criteria.map((k) => (
						<Rating key={k} name={k} label={t(k)} />
					))}
				</div>
				<label>
					{s("recommendation")}
					<select required name="decision" defaultValue="">
						<option value="">—</option>
						{recommendationState.options.map((x) => (
							<option key={x} value={x}>
								{t(x)}
							</option>
						))}
					</select>
				</label>
				<label>
					{t("privateReason")}
					<textarea name="rationale" minLength={3} maxLength={800} required />
				</label>
				<Confirm reason={false} />
				{failed && <p role="alert">{t("reviewError")}</p>}
				<small>{t("recordOnly")}</small>
				<button type="submit" disabled={busy}>
					{t("recordPanel")}
				</button>
			</form>
			{success && <p role="status">{t("reviewSaved")}</p>}
			<h3>{t("panelHistory")}</h3>
			{!person.history.length && <small>{t("noReview")}</small>}
			{person.history.map((h) => (
				<details key={h.revision}>
					<summary>
						#{h.revision} · {t(h.review.decision)} ·{" "}
						<AcademicTime stamp={h.date} dateOnly />
					</summary>
					<p>{h.review.rationale}</p>
					{criteria.map((k) => (
						<p key={k}>
							{t(k)} · {h.review[k]}/4
						</p>
					))}
				</details>
			))}
		</article>
	);
}
