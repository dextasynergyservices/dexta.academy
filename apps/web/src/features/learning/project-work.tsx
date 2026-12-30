import {
	type Evidence,
	fileList,
	type ProjectWork,
	scopedSpecs,
	submission,
	validEvidence,
	workList,
} from "@dexta/pkg-contracts";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { askDiscard } from "@/components/ui/discard";
import { api } from "@/lib/api";
import { useListWindow } from "../pagination";

export function useAssignments(enrollment: string) {
	const [data, set] = useState<{ enrollment: string; items: ProjectWork[] }>();
	const [error, fail] = useState(false);
	const [request, reload] = useState({ cache: "no-store" as const });
	const refresh = useCallback(() => reload({ cache: "no-store" }), []);
	useEffect(() => {
		const ctrl = new AbortController();
		fail(false);
		api
			.GET("/api/v1/learning/{id}/projects", {
				params: { path: { id: enrollment } },
				signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(12000)]),
				...request,
			})
			.then((r) => {
				if (!ctrl.signal.aborted)
					set({ enrollment, items: workList.parse(r.data) });
			})
			.catch(() => {
				if (!ctrl.signal.aborted) {
					set(undefined);
					fail(true);
				}
			});
		return () => ctrl.abort();
	}, [enrollment, request]);
	return {
		items: data?.enrollment === enrollment ? data.items : undefined,
		error,
		refresh,
	};
}

import { Comparison } from "../assessments/project-decision";

type Receipt = ProjectWork["history"][number];
export function ProjectEvidence({
	work,
	scope,
	close,
}: {
	work: ProjectWork;
	scope: string;
	close: () => void;
}) {
	const { t } = useTranslation("content");
	const { t: l } = useTranslation("learning");
	const { t: verdict } = useTranslation("decisions");
	const specs = scopedSpecs(work.brief, work.track);
	const last = work.history.at(-1);
	const [draft, save] = useState<Receipt | undefined>(
		last?.submitted ? undefined : last,
	);
	const [id] = useState(() => draft?.id ?? crypto.randomUUID());
	const [evidence, update] = useState<Evidence>(() => ({
		reflection: last?.reflection ?? "",
		disclosure: last?.disclosure ?? "",
		items: specs.map(
			(s) =>
				last?.items.find((i) => i.position === s.position) ?? {
					position: s.position,
					value: "",
					sha: "",
				},
		),
	}));
	const [dirty, mark] = useState(false);
	const [confirm, ask] = useState(false);
	const [error, fail] = useState<
		| "briefError"
		| "briefConflict"
		| "briefDenied"
		| "briefOffline"
		| "workClosed"
		| "workInvalid"
	>();
	const [busy, wait] = useState(false);
	const [checked, check] = useState(false);
	const pager = useListWindow(scope);
	const { after, take } = pager.query;
	const [files, list] = useState<ReturnType<typeof fileList.parse>["files"]>();
	const [fileError, fileFail] = useState(false);
	const needFiles = specs.some((s) => s.type === "pdf" || s.type === "image");
	const editable =
		work.status === "open" &&
		!draft?.submitted &&
		(!last?.submitted || (!!last.feedback && last.attempt < work.attempts));
	useEffect(() => {
		if (!needFiles || !editable) return;
		const ctrl = new AbortController();
		api
			.GET("/api/v1/files", {
				params: { query: { scope, view: "ready", after, take } },
				cache: "no-store",
				signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)]),
			})
			.then((r) => {
				if (!ctrl.signal.aborted)
					list(
						fileList
							.parse(r.data)
							.files.filter(
								(f) => f.scope === scope && f.state === "ready" && !f.reviewKey,
							),
					);
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fileFail(true);
			});
		return () => ctrl.abort();
	}, [scope, needFiles, editable, after, take]);
	function change(next: Evidence) {
		update(next);
		mark(true);
		fail(undefined);
	}
	function patch(position: number, values: { value?: string; sha?: string }) {
		change({
			...evidence,
			items: evidence.items.map((i) =>
				i.position === position ? { ...i, ...values } : i,
			),
		});
	}
	const valid = specs.map((s, index) => {
		const field = evidence.items[index];
		return (
			(!s.required && !field.value && !field.sha) ||
			validEvidence(s.type, field)
		);
	});
	const required = specs.filter((x) => x.required).length;
	const ready = specs.filter((s, k) => s.required && valid[k]).length;
	function reject(code?: string) {
		fail(
			!navigator.onLine
				? "briefOffline"
				: code === "ACTIVITY_CLOSED"
					? "workClosed"
					: code === "CONFLICT"
						? "briefConflict"
						: code === "FORBIDDEN"
							? "briefDenied"
							: code === "INVALID_INPUT"
								? "workInvalid"
								: "briefError",
		);
	}
	async function persist(review = false) {
		if (busy || !editable) return;
		wait(true);
		fail(undefined);
		try {
			const result = await api.POST("/api/v1/assignments/{id}/submissions", {
				params: { path: { id: work.id } },
				body: { ...evidence, id, revision: draft?.revision ?? 0 },
				signal: AbortSignal.timeout(15000),
			});
			if (!result.data) return reject(result.error?.code);
			save(submission.parse(result.data));
			mark(false);
			if (review) ask(true);
		} catch {
			reject();
		} finally {
			wait(false);
		}
	}
	async function submit() {
		if (!draft || dirty || busy || !editable) return;
		wait(true);
		fail(undefined);
		try {
			const result = await api.POST("/api/v1/submissions/{id}/submit", {
				params: { path: { id } },
				body: { revision: draft.revision },
				signal: AbortSignal.timeout(15000),
			});
			if (!result.data) return reject(result.error?.code);
			save(submission.parse(result.data));
			ask(false);
		} catch {
			reject();
		} finally {
			wait(false);
		}
	}
	async function dismiss() {
		if (!busy && (!dirty || (await askDiscard()))) close();
	}
	return (
		<Dialog
			open
			onOpenChange={(v) => {
				if (!v) dismiss();
			}}
		>
			<DialogContent mobileEditor className="project-evidence flow">
				<ol className="stage-track">
					{(
						[
							"stagePrepare",
							"stageSubmit",
							"stageReview",
							"stageResult",
						] as const
					).map((stage, i) => {
						const at = last?.result
							? 3
							: last?.underReview || (last?.submitted && !last.feedback)
								? 2
								: draft
									? 1
									: 0;
						return (
							<li
								key={stage}
								aria-current={at === i ? "step" : undefined}
								data-reached={i <= at}
							>
								{l(stage)}
							</li>
						);
					})}
				</ol>
				<div className="brief-intro flow">
					<div className="brief-meta">
						<span>
							{l("projectEvidence")} · v{work.version}
						</span>
						<span className="list-pill">{l(work.status)}</span>
					</div>
					<DialogTitle>{work.brief.title}</DialogTitle>
					<p>{work.brief.scenario}</p>
					<dl className="work-facts">
						<div>
							<dt>{l("due")}</dt>
							<dd>
								{new Date(work.due).toLocaleString(undefined, {
									timeZone: "Africa/Lagos",
									month: "short",
									day: "numeric",
									hour: "numeric",
									minute: "2-digit",
								})}{" "}
								WAT
							</dd>
						</div>
						<div>
							<dt>{l("attemptLimit")}</dt>
							<dd>{work.attempts}</dd>
						</div>
					</dl>
					<small>{t(`brief_${work.brief.ai}`)}</small>
				</div>
				<details className="brief-steps">
					<summary>{t("brief_objectives")}</summary>
					<p>{work.brief.objectives}</p>
					<strong>{t("brief_criteria")}</strong>
					<p>{work.brief.criteria}</p>
					{work.brief.milestones.length > 0 && (
						<ol>
							{work.brief.milestones.map((step) => (
								<li key={step}>{step}</li>
							))}
						</ol>
					)}
				</details>

				<Comparison history={work.history} specs={specs} access="learner" />
				{last?.underReview && <p role="status">{verdict("reviewing")}</p>}
				{last?.result && (
					<section className="panel flow">
						<strong>
							{verdict(last.result.decision)} ·{" "}
							{last.result.score.toLocaleString(undefined, {
								maximumFractionDigits: 2,
							})}
							%
						</strong>
						<p>{last.result.feedback}</p>
					</section>
				)}
				{last?.feedback && <p role="status">{last.feedback}</p>}
				{work.history
					.filter((r) => r.submitted)
					.map((r) => (
						<details className="attempt-line" key={r.id}>
							<summary>
								{t("workAttempt", { number: r.attempt })} ·{" "}
								{new Date(r.submitted ?? "").toLocaleString(undefined, {
									timeZone: "Africa/Lagos",
								})}{" "}
								WAT
							</summary>
							{r.items.map((i) => (
								<p key={i.position}>
									{i.value} {i.sha}
								</p>
							))}
							<p>{r.reflection}</p>
							<p>{r.disclosure}</p>
							<p>{r.feedback}</p>
							{r.result && (
								<p>
									<strong>
										{verdict(r.result.decision)} · {r.result.score}%
									</strong>{" "}
									{r.result.feedback}
								</p>
							)}
						</details>
					))}
				{draft?.submitted ? (
					<p role="status">{t("workReceived", { number: draft.attempt })}</p>
				) : (
					<>
						{editable && required > 0 && (
							<div className="work-progress">
								<strong>{l("requirements")}</strong>
								<span>
									{ready} / {required}
								</span>
								<progress
									aria-label={l("requirements")}
									value={ready}
									max={required}
								/>
							</div>
						)}
						<fieldset className="flow" disabled={!editable || busy || confirm}>
							{specs.map((s, k) => {
								const field = evidence.items[k];
								const choices = pager
									.rows(files)
									?.filter((f) =>
										s.type === "pdf"
											? f.mime === "application/pdf"
											: f.mime.startsWith("image/"),
									);
								return (
									<div
										className="flow work-item"
										data-ready={valid[k] && !!field.value}
										key={s.position}
									>
										<strong>
											{valid[k] && field.value ? "✓ " : ""}
											{t(`evidence_${s.type}`)} ·{" "}
											{s.required ? t("briefRequired") : l("other")}
										</strong>
										<p>{s.instructions}</p>
										<small>{s.dueRule}</small>
										<div>
											{choices ? (
												<>
													<select
														aria-label={t(`evidence_${s.type}`)}
														value={field.value}
														onChange={(e) =>
															patch(s.position, { value: e.target.value })
														}
													>
														<option value="">{t("select")}</option>
														{choices.map((f) => (
															<option key={f.id} value={f.id}>
																{f.mime} · {f.bytes} B · {f.id.slice(0, 8)}
															</option>
														))}
													</select>
													{pager.controls(files)}
													{!choices.length && <small>{t("readyHint")}</small>}
												</>
											) : ["pdf", "image"].includes(s.type) ? (
												<span>
													{fileError
														? t("briefError")
														: editable
															? t("briefLoading")
															: field.value}
												</span>
											) : (
												<textarea
													aria-label={t(`evidence_${s.type}`)}
													maxLength={4000}
													value={field.value}
													onChange={(e) =>
														patch(s.position, { value: e.target.value })
													}
												/>
											)}
										</div>
										{s.type === "repository" && (
											<label>
												{t("workSha")}
												<input
													maxLength={40}
													value={field.sha}
													onChange={(e) =>
														patch(s.position, { sha: e.target.value })
													}
												/>
											</label>
										)}
										{checked && !valid[k] && (
											<small role="alert">
												{t(
													s.type === "repository"
														? "badRepository"
														: s.type === "design" || s.type === "source"
															? "badDesign"
															: s.type === "deployment"
																? "badDeployment"
																: "missingItem",
												)}
											</small>
										)}
									</div>
								);
							})}
							<label>
								{l("reflect")}
								<textarea
									value={evidence.reflection}
									maxLength={3000}
									onChange={(e) =>
										change({ ...evidence, reflection: e.target.value })
									}
								/>
							</label>
							<label>
								{t("workDisclosure")}
								<textarea
									value={evidence.disclosure}
									maxLength={3000}
									onChange={(e) =>
										change({ ...evidence, disclosure: e.target.value })
									}
								/>
							</label>
						</fieldset>
						{editable && !confirm && (
							<div className="work-controls">
								<button type="button" disabled={busy} onClick={() => persist()}>
									{t("save")}
								</button>
								{draft && !dirty && <p role="status">{t("saved")}</p>}
								<button
									className="action"
									type="button"
									disabled={busy}
									onClick={async () => {
										check(true);
										if (
											!valid.every(Boolean) ||
											!evidence.reflection.trim() ||
											!evidence.disclosure.trim()
										)
											return fail("workInvalid");
										if (!draft || dirty) {
											await persist(true);
											return;
										}
										ask(true);
									}}
								>
									{t("sendWork")}
								</button>
							</div>
						)}
						{confirm && (
							<>
								<p>{t("freezeWork")}</p>
								<button
									className="action"
									type="button"
									disabled={busy}
									onClick={submit}
								>
									{t("confirm")}
								</button>
								<button
									type="button"
									disabled={busy}
									onClick={() => ask(false)}
								>
									{t("cancel")}
								</button>
							</>
						)}
						{error && <p role="alert">{t(error)}</p>}
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
