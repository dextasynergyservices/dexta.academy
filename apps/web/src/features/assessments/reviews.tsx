import {
	type AcademicScope,
	type Evaluation,
	evidence,
	objective,
	type Review,
	reviewQueue,
} from "@dexta/pkg-contracts";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { ensureOk, type Issue, issue } from "@/lib/feedback";
import { useReturnScroll } from "../list-tools";
import { CursorPager, usePageSize } from "../pagination";
import { useWorkCount } from "../shell/groups";
import { Feedback, Placeholder } from "../shell/states";

import { Catalogue } from "./builder";
import { Scope } from "./common";
import { ProjectReviews } from "./project-reviews";
import { QueueHeader, ReviewRow, useQueueView } from "./queue";
export default function Reviews({
	lead = false,
	evaluator = false,
	compact = false,
}: {
	lead?: boolean;
	evaluator?: boolean;
	compact?: boolean;
}) {
	return (
		<Scope
			initialScope={
				new URLSearchParams(location.hash.slice(1)).get("scope") ?? ""
			}
			compact={compact}
			queueRole={
				compact ? undefined : lead ? "lead" : evaluator ? "evaluator" : "mentor"
			}
		>
			{(s) => (
				<Queue
					s={s}
					evaluator={evaluator}
					compact={compact}
					mentor={!lead && !evaluator && !compact}
				/>
			)}
		</Scope>
	);
}
function Queue({
	mentor,
	s,
	evaluator,
	compact,
}: {
	mentor: boolean;
	s: AcademicScope;
	evaluator: boolean;
	compact: boolean;
}) {
	const { t } = useTranslation("assessments");
	const params = new URLSearchParams(location.hash.slice(1));
	const navigate = useNavigate();
	const deepLink =
		(evaluator || (!mentor && !compact && s.lead)) &&
		params.get("scope") === s.scope;
	const [filter, set] = useState<"all" | "pending" | "reviewed">(
		compact || (deepLink && params.get("filter") === "pending")
			? "pending"
			: deepLink && params.get("filter") === "reviewed"
				? "reviewed"
				: "all",
	);
	const [size, resize] = usePageSize();
	const [history, move] = useState<string[]>([]);
	const page = history.length,
		after = history.at(-1);
	const [data, list] = useState<ReturnType<typeof reviewQueue.parse>>();
	const [item, open] = useState<Review>();
	const [savedDraft, saved] = useState(false);
	useReturnScroll(!!item);
	const view = useQueueView(data?.rows ?? [], () => move([]));
	const { q, order } = view;
	const [tick, bump] = useState(0);
	const [error, fail] = useState<Issue>();
	useWorkCount(error || compact || q ? undefined : data?.pending);
	useEffect(() => {
		let live = true;
		if (!q) list(undefined);
		fail(undefined);
		api
			.POST("/api/v1/reviews/queue", {
				body: { scope: s.scope, filter, page, after, size, q, order },
				signal: AbortSignal.timeout(15000),
				cache: tick ? "reload" : "no-store",
			})
			.then((r) => {
				ensureOk(r.response);
				if (live) list(reviewQueue.parse(r.data));
			})
			.catch((e) => {
				if (live) fail(issue(e));
			});
		return () => {
			live = false;
		};
	}, [s.scope, page, after, size, q, order, filter, tick]);
	const [loadError, report] = useState<Issue>();
	const [retryCount, retryEvidence] = useState(0);
	const requested = deepLink ? params.get("attempt") : null;
	const [target, select] = useState<string | null>(
		requested && /^[a-f0-9-]{36}$/i.test(requested) ? requested : null,
	);
	useEffect(() => {
		report(undefined);
		if (!target) return;
		let live = true;
		async function inspect(id: string) {
			try {
				const r = await api.POST("/api/v1/reviews/{id}/evidence", {
					params: { path: { id } },
					body: { id: s.scope },
					signal: AbortSignal.timeout(15000),
					cache: retryCount ? "reload" : "no-store",
				});
				if (!live) return;
				ensureOk(r.response);
				open(evidence.parse(r.data));
				fail(undefined);
				window.scrollTo({ top: 0 });
			} catch (e) {
				if (live) report(issue(e));
			}
		}
		void inspect(target);
		return () => {
			live = false;
		};
	}, [target, s.scope, retryCount]);
	const refresh = () => {
		if (deepLink && params.has("attempt"))
			void navigate({ hash: `scope=${s.scope}`, replace: true });
		select(null);
		open(undefined);
		bump((n) => n + 1);
	};
	if (target && !item)
		return loadError ? (
			<div className="flow">
				<button type="button" className="quiet" onClick={refresh}>
					<ArrowLeft size={16} />
					{t("queue")}
				</button>
				<Feedback error={loadError} retry={() => retryEvidence((n) => n + 1)} />
			</div>
		) : (
			<Placeholder layout="form" />
		);
	if (item) {
		const candidates =
			data?.rows.filter((r) => !r.reviewed && r.id !== item.id) ?? [];
		const next =
			candidates.find(
				(r) =>
					data &&
					data.rows.indexOf(r) >
						data.rows.findIndex((row) => row.id === item.id),
			) ?? candidates[0];
		return (
			<Editor
				key={item.id}
				item={item}
				s={s}
				back={refresh}
				onSaved={() => {
					saved(true);
					refresh();
				}}
				next={
					next
						? () => {
								open(undefined);
								select(next.id);
								if (deepLink)
									void navigate({
										hash: `scope=${s.scope}&attempt=${next.id}`,
										replace: true,
									});
							}
						: undefined
				}
			/>
		);
	}

	return (
		<>
			{savedDraft && <p role="status">{t("draftConfirmed")}</p>}
			{compact && !evaluator && <h2>{t("queue")}</h2>}
			{!compact && (
				<QueueHeader
					filter={filter}
					change={(f) => {
						move([]);
						view.reset();
						set(f);
					}}
				/>
			)}
			{error && <Feedback error={error} retry={refresh} />}
			{!data && !error && <Placeholder layout="table" />}
			{data && (
				<>
					{evaluator &&
						data.assigned !== undefined &&
						data.pending !== undefined && (
							<div className="evaluation-summary">
								{(
									[
										["assignedCount", data.assigned],
										["pendingResult", data.pending],
										["published", data.assigned - data.pending],
									] as const
								).map(([key, count]) => (
									<div key={key}>
										<strong>{count}</strong>
										<small>{t(key)}</small>
									</div>
								))}
							</div>
						)}
					{!compact && view.controls}
					<div
						className={
							evaluator
								? "dashboard-list review-rows evaluator-rows"
								: "dashboard-list review-rows"
						}
					>
						{!evaluator &&
						!compact &&
						(mentor || s.grader) &&
						filter !== "reviewed" ? (
							<ProjectReviews
								lead={!mentor}
								key={s.scope}
								scope={s.scope}
								empty={!data.rows.length}
							/>
						) : null}
						{!data.rows.length &&
							(evaluator ||
								compact ||
								(!mentor && !s.grader) ||
								filter === "reviewed") && <p>{t("clear")}</p>}
						{view.visible.slice(0, compact ? 3 : Number(size)).map((x) => (
							<div key={x.id}>
								<ReviewRow
									item={x}
									overview={evaluator}
									inspect={() => select(x.id)}
								/>
								{!compact && !x.assignee && !!data.staff.length && (
									<details className="assign-review">
										<summary>{t("assign")}</summary>
										<ChoiceField
											label={t("assign")}
											value=""
											onChange={async (e) => {
												try {
													const r = await api.POST(
														"/api/v1/reviews/{id}/assign",
														{
															params: { path: { id: x.id } },
															body: {
																scope: s.scope,
																revision: x.revision,
																assignee: e.target.value,
															},
														},
													);
													ensureOk(r.response);
													refresh();
												} catch (e) {
													fail(issue(e, true));
												}
											}}
										>
											<option value="">—</option>
											{data.staff.map((u) => (
												<option key={u.id} value={u.id}>
													{u.name}
												</option>
											))}
										</ChoiceField>
									</details>
								)}
							</div>
						))}
					</div>
					{!compact && (
						<CursorPager
							history={history}
							move={move}
							size={size}
							resize={resize}
							next={
								(page + 1) * Number(size) < data.total
									? data.rows.at(-1)?.id
									: null
							}
						/>
					)}
				</>
			)}
			{evaluator && s.author && !compact && (
				<details>
					<summary>{t("catalogue")}</summary>
					<Catalogue s={s} />
				</details>
			)}
		</>
	);
}
function EvidenceValue({ type, value }: { type: string; value: string }) {
	if (["design", "coding", "external"].includes(type) && URL.canParse(value)) {
		const url = new URL(value);
		if (url.protocol === "https:" && !url.username && !url.password)
			return (
				<a
					href={url.href}
					target="_blank"
					rel="noopener noreferrer"
					className="under"
				>
					{url.href}
				</a>
			);
	}
	return value;
}
function Editor({
	item: x,
	s,
	back,
	next,
	onSaved,
}: {
	item: Review;
	next: (() => void) | undefined;
	onSaved: () => void;
	s: AcademicScope;
	back: () => void;
}) {
	const { t } = useTranslation("assessments");
	const [panel, setPanel] = useState<"proof" | "scoring">("proof");
	const [dirty, change] = useState(false);
	const manual = x.questions.filter((q) => !objective(q));
	const [marks, mark] = useState(
		x.draft?.marks.length
			? x.draft.marks
			: x.recommendation?.marks.length
				? x.recommendation.marks
				: manual.map((q) => ({
						id: q.id,
						levels: x.rubric?.body.criteria.map(() => -1) ?? [],
					})),
	);
	const [feedback, write] = useState(
		x.draft?.feedback ?? x.recommendation?.feedback ?? "",
	);
	const [reason, set] = useState(
		x.draft?.reason ?? x.recommendation?.reason ?? "",
	);
	const [error, fail] = useState<Issue>();
	const lock = useRef(false);
	const [busy, wait] = useState(false);
	const [dialog, show] = useState<"publish" | "proof">();
	const levels = marks.flatMap((m) => m.levels);
	const marked = levels.filter((n) => n >= 0).length;
	const proof = (
		<div className="flow">
			{x.questions.map((q) => (
				<div key={q.id}>
					<strong>{q.prompt}</strong>
					<p className="submission-answer">
						{objective(q) ? (
							x.answers[q.id]
								.split(",")
								.map((i) => q.choices[Number(i)])
								.join(", ")
						) : (
							<EvidenceValue type={q.type} value={x.answers[q.id]} />
						)}
					</p>
				</div>
			))}
			<p>
				{t("ai")} · {x.disclosure}
			</p>
		</div>
	);
	async function save(action: Evaluation["action"]) {
		if (lock.current) return;
		lock.current = true;
		fail(undefined);
		wait(true);
		show(undefined);
		try {
			const r = await api.POST("/api/v1/reviews/{id}/evaluate", {
				params: { path: { id: x.id } },
				body: {
					scope: s.scope,
					revision: x.revision,
					action,
					feedback,
					reason,
					marks,
				},
			});
			ensureOk(r.response);
			if (!r.data) throw Error();
			if (action === "save") onSaved();
			else back();
		} catch (e) {
			fail(issue(e, true));
		} finally {
			lock.current = false;
			wait(false);
		}
	}
	return (
		<>
			<div className="tools">
				<button type="button" disabled={busy} className="quiet" onClick={back}>
					<ArrowLeft size={16} />
					{t("queue")}
				</button>
				{next && (
					<button
						className="staff-action"
						disabled={busy || dirty}
						type="button"
						onClick={next}
					>
						{t("nextReview")} →
					</button>
				)}
			</div>
			<div className="between">
				<h1>{t("evaluate")}</h1>
				<span className="list-pill">
					{t(x.reviewed ? "published" : "waiting")}
				</span>
			</div>
			<p>
				{x.name} · {x.title}
			</p>
			<div className="review-switch">
				{(["proof", "scoring"] as const).map((k) => (
					<button
						type="button"
						aria-pressed={panel === k}
						onClick={() => setPanel(k)}
						key={k}
					>
						{t(k)}
					</button>
				))}
			</div>
			<div className="columns evaluation-columns" data-panel={panel}>
				<section className="flow">
					<h2>{t("proof")}</h2>
					<article className="panel flow">
						<div className="evidence-icon">
							<FileText size={32} />
						</div>
						{proof}
						<button type="button" onClick={() => show("proof")}>
							{t("view")}
						</button>
					</article>
					<h3>{t("history")}</h3>
					{!!x.previousAttempts?.length && <small>{t("historyNote")}</small>}
					{x.previousAttempts?.map((h) => (
						<article className="panel flow" key={h.sequence}>
							<strong>
								{t("pastAttempt", { number: h.sequence })} ·{" "}
								{h.score === null
									? t("pendingResult")
									: `${h.score.toFixed(2)}%`}
							</strong>
							<small>
								{new Date(h.submitted).toLocaleString(undefined, {
									timeZone: "Africa/Lagos",
								})}{" "}
								WAT
							</small>
							<p>{h.feedback}</p>
						</article>
					))}
					{!x.history.length && !x.previousAttempts?.length && (
						<p>{t("noScore")}</p>
					)}
					{!!x.history.length && <strong>{t("resultRevisions")}</strong>}
					{x.history.map((h) => (
						<p key={h.revision}>
							v{h.revision} · {h.score.toFixed(2)}% · {h.feedback} · {h.reason}
						</p>
					))}
				</section>
				<section className="flow" onChangeCapture={() => change(true)}>
					<h2>{t("scoring")}</h2>
					<div className="panel score-guide">
						<div className="between">
							<strong>{t("scoreGuide")}</strong>
							<small role="status">
								{busy
									? t("saveProgress")
									: dirty
										? t("draftChanged")
										: x.draft
											? t("draftConfirmed")
											: ""}
							</small>
						</div>
						{levels.length > 0 && (
							<>
								<small>
									{t("markedCount", { count: marked, total: levels.length })}
								</small>
								<progress
									max={levels.length}
									value={marked}
									aria-label={t("scoring")}
								/>
							</>
						)}
						<small>
							{feedback.trim() ? "✓" : "○"} {t("feedbackReady")}
							{x.reviewed &&
								` · ${reason.trim() ? "✓ " : "○ "}${t("reviewReason")}`}
						</small>
					</div>
					{x.retest && (
						<p>
							{t("requested")} · {x.recommendation?.reason}
						</p>
					)}
					<fieldset className="panel flow" disabled={busy}>
						<p>
							{t("auto")} · {x.earned}
						</p>
						{manual.map((q) => (
							<fieldset className="flow" key={q.id}>
								<legend>{q.prompt}</legend>
								{x.rubric?.body.criteria.map((k, i) => (
									<label key={k.id}>
										{k.title} · {k.weight}%
										<select
											value={marks.find((m) => m.id === q.id)?.levels[i] ?? -1}
											onChange={(e) =>
												mark(
													marks.map((m) =>
														m.id !== q.id
															? m
															: {
																	...m,
																	levels: m.levels.map((v, j) =>
																		i === j ? Number(e.target.value) : v,
																	),
																},
													),
												)
											}
										>
											<option value={-1}>—</option>
											{k.anchors.map((v, j) => (
												<option
													value={j}
													key={["zero", "one", "two", "three", "four"][j]}
												>
													{j} · {v}
												</option>
											))}
										</select>
									</label>
								))}
							</fieldset>
						))}
						<label>
							{t("feedback")}
							<textarea
								rows={4}
								value={feedback}
								onChange={(e) => write(e.target.value)}
							/>
						</label>
						<label>
							{t("reason")}
							<textarea value={reason} onChange={(e) => set(e.target.value)} />
						</label>
						{error && <Feedback error={error} />}
						<div className="tools">
							<button
								type="button"
								className="action"
								disabled={busy}
								onClick={() => save("save")}
							>
								{t("saveEval")}
							</button>
							<button
								type="button"
								disabled={!reason.trim() || busy}
								onClick={() => save("retest")}
							>
								{t("request")}
							</button>
							{!s.grader && (
								<button
									type="button"
									onClick={() => save("recommend")}
									disabled={
										busy ||
										!feedback.trim() ||
										marks.some((m) => m.levels.includes(-1))
									}
								>
									{t("recommend")}
								</button>
							)}
							{s.grader && (
								<button
									type="button"
									disabled={
										busy ||
										!feedback.trim() ||
										(x.reviewed && !reason.trim()) ||
										marks.some((m) => m.levels.includes(-1))
									}
									onClick={() => show("publish")}
								>
									{t(x.reviewed ? "correct" : "publish")}
								</button>
							)}
						</div>
					</fieldset>
				</section>
			</div>
			<Dialog
				open={dialog === "proof"}
				onOpenChange={(v) => {
					if (!v) show(undefined);
				}}
			>
				<DialogContent className="modal flow">
					<DialogTitle>{t("proof")}</DialogTitle>
					{proof}
				</DialogContent>
			</Dialog>
			{s.grader && (
				<Dialog
					open={dialog === "publish"}
					onOpenChange={(open) => {
						if (!open) show(undefined);
					}}
				>
					<DialogContent className="modal flow">
						<DialogTitle>{t("publishConfirm")}</DialogTitle>
						<p>{feedback}</p>
						<button
							type="button"
							className="action"
							disabled={busy || dialog !== "publish"}
							onClick={() => save("publish")}
						>
							{t("publish")}
						</button>
					</DialogContent>
				</Dialog>
			)}
		</>
	);
}
