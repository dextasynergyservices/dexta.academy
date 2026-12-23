import {
	type AcademicProfile,
	type AcademicScope,
	academicProfile,
	matrix,
	pathway,
} from "@dexta/pkg-contracts";
import {
	CalendarDays,
	ChevronRight,
	ClipboardList,
	GraduationCap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { initials } from "../identity/profile";
import { completion } from "../learning/completion";
import { Scope } from "./common";
import { Tests, useTests } from "./learner";

export function MyProfile({
	name,
	context,
	picker,
	preferences,
	enrollment,
	version,
}: {
	enrollment: string;
	name: string;
	context: string;
	picker: React.ReactNode;
	preferences: React.ReactNode;
	version: string;
}) {
	const [expanded, expand] = useState(false);
	const [percent, setPercent] = useState<number | null | "error">();
	const [attempt, retry] = useState(0);
	useEffect(() => {
		const ctrl = new AbortController();
		if (attempt > 0) setPercent(undefined);
		api
			.GET("/api/v1/learning/{id}", {
				params: { path: { id: enrollment } },
				cache: "no-store",
				signal: ctrl.signal,
			})
			.then((r) => {
				if (ctrl.signal.aborted) return;
				const data = pathway.parse(r.data);
				setPercent(
					data.version === version ? completion(data).percent : "error",
				);
			})
			.catch(() => {
				if (!ctrl.signal.aborted) setPercent("error");
			});
		return () => ctrl.abort();
	}, [enrollment, version, attempt]);
	const { t } = useTranslation("assessments");
	const [profile, set] = useState<AcademicProfile>();
	const [error, fail] = useState(false);
	const tests = useTests(enrollment);
	useEffect(() => {
		let live = true;
		api
			.GET("/api/v1/learning/{id}/academic-profile", {
				params: { path: { id: enrollment } },
				cache: "no-store",
			})
			.then((r) => {
				if (live) set(academicProfile.parse(r.data));
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [enrollment]);
	const score = profile?.snapshots
		.filter((s) => s.assessments !== null)
		.sort((a, b) => b.date.localeCompare(a.date))[0]?.assessments;
	return (
		<div className="pf-grid">
			<div className="pf-side">
				<section className="pf-card pf-bio account-summary">
					<div className="pf-row">
						<span className="pf-avatar">{initials(name)}</span>
						<div>
							<strong>{name}</strong>
							<small>{context}</small>
						</div>
					</div>
					<div className="pf-metrics">
						<div>
							{percent === "error" ? (
								<button
									type="button"
									className="under"
									onClick={() => retry((n) => n + 1)}
								>
									{t("retry")}
								</button>
							) : (
								<strong>
									{percent === undefined
										? t("loading")
										: percent === null
											? "—"
											: `${percent}%`}
								</strong>
							)}
							<small>{t("profileProgress")}</small>
						</div>
						<div>
							<strong>
								{score == null
									? "—"
									: `${score.toLocaleString(undefined, {
											maximumFractionDigits: 2,
										})}%`}
							</strong>
							<small>{t("assessmentMark")}</small>
						</div>
					</div>
				</section>
				<section className="pf-block" id="skills">
					<div className="between">
						<h2>{t("profile")}</h2>
						{!!profile?.skills.length && (
							<button
								type="button"
								className="under"
								aria-expanded={expanded}
								onClick={() => expand(!expanded)}
							>
								{t(expanded ? "hideSkills" : "showSkills")}
							</button>
						)}
					</div>
					{profile ? (
						<Detail p={profile} learner expanded={expanded} />
					) : (
						<p className="pf-card" role="status">
							{t(error ? "error" : "loading")}
						</p>
					)}
				</section>
			</div>
			<div className="pf-side">
				<section className="pf-block">
					<h2>{t("recordsTitle")}</h2>
					<div className="pf-card pf-records">
						<details>
							<summary className="pf-row">
								<span className="pf-icon">
									<ClipboardList size={18} />
								</span>
								<span>
									<strong>{t("history")}</strong>
									<small>
										{tests.items
											? t("submittedCount", {
													count: tests.items.filter((test) =>
														test.history.some((x) => x.submitted),
													).length,
												})
											: t(tests.error ? "error" : "loading")}
									</small>
								</span>
								<ChevronRight size={16} />
							</summary>
							<Tests
								tests={tests}
								select={(id) => location.assign(`/app/home#${id}`)}
							/>
						</details>
						<a className="pf-row" href="/app/home#calendar">
							<span className="pf-icon">
								<CalendarDays size={18} />
							</span>
							<span>
								<strong>{t("calendarRecord")}</strong>
								<small>{t("openSchedule")}</small>
							</span>
							<ChevronRight size={16} />
						</a>
						<div className="pf-row">
							<span className="pf-icon">
								<GraduationCap size={18} />
							</span>
							<span>
								<strong>{t("graduationRecord")}</strong>
								<small>{t("afterGraduation")}</small>
							</span>
						</div>
					</div>
				</section>
				{picker}
				{preferences}
			</div>
		</div>
	);
}
export default function Matrix({
	graduation = false,
}: {
	graduation?: boolean;
}) {
	const initialScope =
		new URLSearchParams(location.hash.slice(1)).get("scope") ?? "";
	return (
		<Scope initialScope={initialScope}>
			{(s) => <Records s={s} graduation={graduation} />}
		</Scope>
	);
}
function Records({ s, graduation }: { s: AcademicScope; graduation: boolean }) {
	const { t } = useTranslation("assessments");
	const [people, set] = useState<AcademicProfile[]>();
	const [query, search] = useState("");
	const [person, open] = useState<AcademicProfile>();
	const [tick, bump] = useState(0);
	const [error, fail] = useState(false);
	useEffect(() => {
		let live = true;
		fail(false);
		api
			.GET("/api/v1/academic-tracks/{id}/competencies", {
				params: { path: { id: s.scope } },
				cache: tick ? "reload" : "no-store",
			})
			.then((r) => {
				if (live) {
					const records = matrix.parse(r.data);
					set(records);
					const params = new URLSearchParams(location.hash.slice(1));
					if (!tick && !graduation && params.get("scope") === s.scope)
						open(records.find((x) => x.id === params.get("learner")));
				}
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [s.scope, tick, graduation]);
	const [verify, show] = useState(false);
	const rows = people?.filter((p) =>
		p.name.toLowerCase().includes(query.toLowerCase()),
	);
	if (person)
		return (
			<>
				<div className="tools">
					<button type="button" onClick={() => open(undefined)}>
						{t("back")}
					</button>
					<button
						type="button"
						disabled={!person.sources.length}
						onClick={() => show(true)}
					>
						{t("verify")}
					</button>
				</div>
				<h1>{person.name}</h1>
				<Detail p={person} />
				<Dialog open={verify} onOpenChange={show}>
					<DialogContent className="modal flow">
						<DialogTitle>{t("verify")}</DialogTitle>
						<Verify
							p={person}
							scope={s.scope}
							done={() => {
								show(false);
								open(undefined);
								bump((n) => n + 1);
							}}
						/>
					</DialogContent>
				</Dialog>
			</>
		);
	return (
		<>
			<h1>{t(graduation ? "graduation" : "matrix")}</h1>
			<input
				type="search"
				placeholder={t("search")}
				aria-label={t("search")}
				value={query}
				onChange={(e) => search(e.target.value)}
			/>
			{error ? (
				<button type="button" onClick={() => bump((n) => n + 1)}>
					{t("retry")}
				</button>
			) : (
				<div className="dashboard-list">
					{!rows?.length && <p>{t(rows ? "noPeople" : "loading")}</p>}
					{rows?.map((p) => (
						<button
							type="button"
							className="dashboard-item"
							key={p.id}
							onClick={() => {
								open(p);
								show(!graduation && !!p.sources.length);
							}}
						>
							<span className="desk-avatar">{p.name[0]}</span>
							<span>
								{p.name}
								<small>
									{graduation
										? t("incomplete")
										: `${p.sources.length} · ${t("proof")}`}
								</small>
							</span>
							<span className="list-pill">
								{t(graduation || !p.sources.length ? "inspect" : "verify")}
							</span>
						</button>
					))}
				</div>
			)}
		</>
	);
}
function Detail({
	p,
	learner = false,
	expanded = false,
}: {
	p: AcademicProfile;
	learner?: boolean;
	expanded?: boolean;
}) {
	const { t } = useTranslation("assessments");
	return (
		<>
			{!learner && <h2>{t("profile")}</h2>}
			<div className={learner ? "pf-card pf-skills" : "dashboard-list"}>
				{learner && !p.skills.length && <p>{t("empty")}</p>}
				{p.skills.map((skill) => {
					const history = p.history.filter((v) => v.skill === skill);
					const baseline = history.findLast((v) =>
						p.sources.some((s) => s.baseline && s.id === v.result),
					);
					const current = history.find((v) =>
						p.sources.some((x) => x.id === v.result),
					);
					return (
						<details key={skill} open={learner ? expanded : undefined}>
							<summary className="dashboard-item">
								<strong>
									{skill}
									{learner ? (
										<progress
											aria-label={skill}
											max={4}
											value={current?.level ?? 0}
										/>
									) : current?.level ? (
										<progress
											aria-label={skill}
											max={4}
											value={current.level}
										/>
									) : null}
								</strong>
								<span>
									{current?.level ? `${current.level} / 4` : t("unassessed")}
								</span>
								<ChevronRight size={16} />
							</summary>
							{baseline && (
								<p>
									{t("entry")} · {baseline.level}/4
								</p>
							)}
							{!learner && current && (
								<p>
									{t("nextStep")} · {current.next}
								</p>
							)}
							{history.map((v) => (
								<article className="panel flow" key={v.revision}>
									<strong>
										{p.sources.find((x) => x.id === v.result)?.title ??
											t("previous")}{" "}
										· {v.level}/4
									</strong>
									<small>
										{v.reviewer} · {new Date(v.date).toLocaleDateString()}
									</small>
									<p>{v.notes}</p>
									<p>
										{t("nextStep")} · {v.next}
									</p>
								</article>
							))}
						</details>
					);
				})}
			</div>
			{p.grade && p.policy && (
				<article className="panel flow">
					<h2>{t("graduation")}</h2>
					<strong>{p.grade.overall ?? t("incomplete")}</strong>
					{(
						[
							"daily",
							"assessments",
							"weekly",
							"capstone",
							"defence",
							"professionalism",
						] as const
					).map((k) => (
						<div className="between" key={k}>
							<span>
								{t(k)} · {p.policy?.weights[k]}%
							</span>
							<strong>
								{k === "assessments" && p.grade?.assessments != null
									? `${p.grade.assessments.toFixed(2)}%`
									: "—"}
							</strong>
						</div>
					))}
					{!!p.snapshots.length && (
						<details>
							<summary>{t("snapshots")}</summary>
							{p.snapshots.map((x) => (
								<p key={x.id}>
									{new Date(x.date).toLocaleString()} ·{" "}
									{x.assessments === null
										? t("incomplete")
										: `${x.assessments.toFixed(2)}%`}
								</p>
							))}
						</details>
					)}
					<h3>{t("gates")}</h3>
					<ul>
						{p.grade.gates.map((g) => (
							<li key={g}>{t(g === "skills" ? "profile" : g)}</li>
						))}
					</ul>
				</article>
			)}
		</>
	);
}
function Verify({
	p,
	scope,
	done,
}: {
	p: AcademicProfile;
	scope: string;
	done: () => void;
}) {
	const { t } = useTranslation("assessments");
	const [source, pick] = useState(p.sources[0]);
	const [skill, select] = useState(source.skills[0]);
	const [level, rate] = useState(0);
	const [notes, write] = useState("");
	const [next, plan] = useState("");
	const [reason, set] = useState("");
	const [error, fail] = useState(false);
	const revision = p.history.find((h) => h.skill === skill)?.revision ?? 0;
	async function save() {
		try {
			const r = await api.POST("/api/v1/competencies/{id}/verify", {
				params: { path: { id: p.id } },
				body: {
					scope,
					result: source.id,
					skill,
					revision,
					level,
					notes,
					next,
					reason,
				},
			});
			if (!r.data) throw Error();
			done();
		} catch {
			fail(true);
		}
	}
	return (
		<>
			<strong>{p.name}</strong>
			<label>
				{t("proof")}
				<select
					value={source.id}
					onChange={(e) => {
						const x = p.sources.find((x) => x.id === e.target.value);
						if (x) {
							pick(x);
							select(x.skills[0]);
						}
					}}
				>
					{p.sources.map((x) => (
						<option value={x.id} key={x.id}>
							{x.title}
						</option>
					))}
				</select>
			</label>
			<label>
				{t("skill")}
				<select value={skill} onChange={(e) => select(e.target.value)}>
					{source.skills.map((x) => (
						<option key={x}>{x}</option>
					))}
				</select>
			</label>
			<label>
				{t("level")}
				<select value={level} onChange={(e) => rate(Number(e.target.value))}>
					{[0, 1, 2, 3, 4].map((n) => (
						<option value={n} key={n}>
							{n || t("unassessed")}
						</option>
					))}
				</select>
			</label>
			<label>
				{t("notes")}
				<textarea value={notes} onChange={(e) => write(e.target.value)} />
			</label>
			<label>
				{t("nextStep")}
				<input value={next} onChange={(e) => plan(e.target.value)} />
			</label>
			{!!revision && (
				<label>
					{t("reason")}
					<input value={reason} onChange={(e) => set(e.target.value)} />
				</label>
			)}
			{error && <p role="alert">{t("conflict")}</p>}
			<button
				type="button"
				disabled={
					!next.trim() || !notes.trim() || (!!revision && !reason.trim())
				}
				className="action"
				onClick={save}
			>
				{t("record")}
			</button>
		</>
	);
}
