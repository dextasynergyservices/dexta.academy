import {
	type CohortAction,
	type CohortDetail,
	cohortDetail,
	cohortPage,
	cohortState,
} from "@dexta/pkg-contracts";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CalendarDays, ChevronRight, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { FilterSheet, usePhoneFilters } from "../filter-sheet";
import {
	ActiveFilters,
	NameOrder,
	useChoice,
	useDirectory,
	useRestoreList,
} from "../list-tools";
import { CursorPager, usePageSize } from "../pagination";
import { Loading, Problem } from "../shell/states";
import Migration from "./migration";
import { Schedule } from "./schedule";
import Wizard from "./wizard";
import "../programs/catalogue.css";
import "./cohorts.css";

import { Management } from "../identity/dashboard";
export default function Cohorts({ lead }: { lead?: string }) {
	const hash = useLocation({ select: (l) => l.hash });
	const id = new URLSearchParams(hash).get("cohort");
	const navigate = useNavigate();
	const show = (id: string) => void navigate({ to: ".", hash: `cohort=${id}` });
	if (id === "new") return <Wizard onSave={(item) => show(item.id)} />;
	return id ? (
		<Detail key={id} id={id} lead={!!lead} />
	) : (
		<div className="flow">
			<List lead={!!lead} />
			{lead && <Management self={lead} admin={false} />}
		</div>
	);
}
function List({ lead }: { lead: boolean }) {
	const { t } = useTranslation("cohorts");
	const {
		search,
		set,
		history: pages,
		move,
		snapshot,
	} = useDirectory("cohorts");
	const mobileFilters = usePhoneFilters();
	const [status, filter] = useChoice(
		"status",
		["", ...cohortState.options] as const,
		"",
	);
	const state = status || undefined;
	const [sort, order] = useChoice("sort", ["name", "-name"] as const, "name");
	const [size, resize] = usePageSize();
	const [results, load] = useState<ReturnType<
		typeof cohortPage.parse
	> | null>();
	useRestoreList(snapshot, !!results);
	const after = pages.at(-1);
	useEffect(() => {
		const ctrl = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const result = await api.GET("/api/v1/cohorts", {
					params: {
						query: {
							q: search,
							state,
							size,
							after,
							sort,
							workspace: lead ? "lead" : "admin",
						},
					},
					signal: ctrl.signal,
				});
				if (!ctrl.signal.aborted) load(cohortPage.parse(result.data));
			} catch {
				if (!ctrl.signal.aborted) load(null);
			}
		}, 200);
		return () => {
			clearTimeout(timer);
			ctrl.abort();
		};
	}, [search, state, size, after, sort, lead]);
	return (
		<section className="flow catalogue">
			<div className="cat-head">
				<div className="cat-title">
					<span className="meta">{t("time")}</span>
					<h1>{t("cohorts")}</h1>
					<p>{t("plan")}</p>
				</div>
				<Link
					className="jump-link"
					to="/admin/$role/$page"
					params={{ role: lead ? "lead" : "admin", page: "learners" }}
				>
					{t("enrolledLink")}
					<ChevronRight size={16} />
				</Link>
				<Link className="action" to="." hash="cohort=new">
					<Plus size={18} />
					{t("newCohort")}
				</Link>
			</div>
			<div className="cat-filter list-toolbar">
				<input
					type="search"
					maxLength={100}
					aria-label={t("search")}
					placeholder={t("search")}
					value={search}
					onChange={(e) => {
						set(e.target.value);
						move([]);
					}}
				/>
				{mobileFilters ? (
					<FilterSheet
						apply={() => move([])}
						groups={[
							{
								label: t("all"),
								value: status,
								options: (["", ...cohortState.options] as const).map(
									(value) => ({ value, label: t(value || "all") }),
								),
								change: (value) =>
									filter(cohortState.safeParse(value).data ?? ""),
							},
						]}
					/>
				) : (
					<select
						aria-label={t("all")}
						value={state ?? ""}
						onChange={(e) => {
							filter(cohortState.safeParse(e.target.value).data ?? "");
							move([]);
						}}
					>
						<option value="">{t("all")}</option>
						{cohortState.options.map((key) => (
							<option key={key} value={key}>
								{t(key)}
							</option>
						))}
					</select>
				)}
			</div>
			<ActiveFilters
				items={[
					search && {
						id: "query",
						label: search,
						remove: () => {
							set("");
							move([]);
						},
					},
					state && {
						label: t(state),
						remove: () => {
							filter("");
							move([]);
						},
					},
				]}
			>
				<NameOrder
					value={sort}
					change={(v) => {
						order(v);
						move([]);
					}}
				/>
			</ActiveFilters>
			{results === undefined ? (
				<Loading />
			) : results === null ? (
				<Problem state="error" retry={() => location.reload()} />
			) : (
				<>
					<div className="catalogue-cards">
						{results.items.map((row) => (
							<Link
								to="."
								hash={`cohort=${row.id}`}
								className="cat-row"
								key={row.id}
							>
								<span className="cat-icon">
									<CalendarDays />
								</span>
								<div>
									<small>{t("summary", { count: row.capacity })}</small>
									<h3>{row.name}</h3>
								</div>
								<p>
									{row.start} – {row.end}
								</p>
								<span className="cat-tag">{t(row.state)}</span>
								<span className="card-jump">
									{t("openCohort")}
									<ChevronRight size={18} />
								</span>
							</Link>
						))}
						{!results.items.length && <p className="cat-empty">{t("empty")}</p>}
					</div>
					<CursorPager
						history={pages}
						move={move}
						size={size}
						resize={resize}
						next={results.next}
					/>
				</>
			)}
		</section>
	);
}
const actions: Record<CohortDetail["state"], CohortAction[]> = {
	draft: ["schedule", "cancel"],
	scheduled: ["activate", "cancel"],
	active: ["complete", "cancel"],
	completed: ["archive"],
	cancelled: [],
	archived: [],
};
function Detail({ id, lead }: { id: string; lead: boolean }) {
	const { t } = useTranslation("cohorts");
	const [item, set] = useState<CohortDetail>();
	const [error, fail] = useState(false);
	const [pending, busy] = useState(false);
	const [edit, editing] = useState(false);
	const [action, open] = useState<CohortAction>();
	const [tab, select] = useState<"overview" | "offerings" | "events">(
		"overview",
	);
	useEffect(() => {
		const ctrl = new AbortController();
		api
			.GET("/api/v1/cohorts/{id}", {
				params: { path: { id } },
				signal: ctrl.signal,
			})
			.then((r) => set(cohortDetail.parse(r.data)))
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [id]);
	if (!item)
		return error ? (
			<Problem state="error" retry={() => location.reload()} />
		) : (
			<Loading />
		);
	if (edit)
		return (
			<Wizard
				item={item}
				onClose={() => editing(false)}
				onSave={(updated) => {
					set(updated);
					editing(false);
				}}
			/>
		);
	const canEdit = item.state === "draft" || item.state === "scheduled";
	const revision = item.revision;
	async function change(key: CohortAction, reason: string) {
		busy(true);
		fail(false);
		try {
			const result = await api.POST(`/api/v1/cohorts/{id}/${key}`, {
				params: { path: { id } },
				body: { reason, revision },
			});
			set(cohortDetail.parse(result.data));
			open(undefined);
		} catch {
			fail(true);
		} finally {
			busy(false);
		}
	}
	return (
		<section className="flow catalogue">
			<Link to="." hash="" className="cat-back">
				<ArrowLeft size={16} />
				{t("cohorts")}
			</Link>
			<div className="cat-head">
				<div className="cat-title">
					<span className="meta">
						{t(item.state)} · {t("time")}
					</span>
					<h1>{item.name}</h1>
					<p>
						{item.start} – {item.end} · {t("summary", { count: item.capacity })}
					</p>
				</div>
				<div className="cat-actions">
					{canEdit && (
						<button type="button" onClick={() => editing(true)}>
							{t("edit")}
						</button>
					)}
					{actions[item.state].map((key) => (
						<button
							key={key}
							type="button"
							className={key === "cancel" ? "" : "action"}
							disabled={key === "activate" && !!item.blockers.length}
							onClick={() => {
								fail(false);
								open(key);
							}}
						>
							{t(key)}
						</button>
					))}
				</div>
			</div>
			<div className="cat-actions">
				{(["overview", "offerings", "events"] as const).map((k) => (
					<button
						type="button"
						key={k}
						aria-pressed={tab === k}
						className={tab === k ? "action" : ""}
						onClick={() => select(k)}
					>
						{t(k)}
					</button>
				))}
			</div>
			{tab === "overview" && (
				<section className="panel flow">
					<h2>
						{canEdit
							? t(item.blockers.length ? "missing" : "ready")
							: t(item.state)}
					</h2>
					{canEdit &&
						item.blockers.map((blocker) => <p key={blocker}>{t(blocker)}</p>)}
					<p>
						{t("tracks")} · {item.offerings.map((o) => o.name).join(", ")}
					</p>
				</section>
			)}
			{tab === "offerings" &&
				item.offerings.map((o) => (
					<section key={o.scope} className="panel flow">
						<h2>{o.name}</h2>
						<p>
							{t("summary", { count: o.capacity })} · {t("mentor")} ·{" "}
							{o.mentors.length}
						</p>
						<p>
							{t("curriculum")} ·{" "}
							{o.curriculumVersion ? `v${o.curriculumVersion}` : t("none")}
						</p>
						<p>
							{t("policy")} ·{" "}
							{o.policyVersion ? `v${o.policyVersion}` : t("none")}
						</p>
						{lead &&
							o.curriculumId &&
							["active", "scheduled"].includes(item.state) && (
								<Migration
									item={item}
									offer={o}
									source={o.curriculumId}
									onSave={set}
								/>
							)}
					</section>
				))}
			{tab === "events" && <Schedule data={item} />}
			{action && (
				<Dialog
					open
					onOpenChange={(v) => {
						if (!v && !pending) open(undefined);
					}}
				>
					<DialogContent>
						<DialogTitle>
							{t(action)} · {item.name}
						</DialogTitle>
						<form
							className="flow"
							onSubmit={(e) => {
								e.preventDefault();
								void change(
									action,
									String(new FormData(e.currentTarget).get("reason")),
								);
							}}
						>
							<label>
								{t("reason")}
								<textarea
									minLength={3}
									required
									name="reason"
									maxLength={500}
								/>
							</label>
							{error && <p role="alert">{t("error")}</p>}
							<button type="submit" disabled={pending} className="action">
								{t(pending ? "loading" : action)}
							</button>
						</form>
					</DialogContent>
				</Dialog>
			)}
		</section>
	);
}
