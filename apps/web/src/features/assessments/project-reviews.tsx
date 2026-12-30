import {
	repositoryStatus,
	reviewWork,
	validEvidence,
} from "@dexta/pkg-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useListWindow } from "../pagination";
import { Comparison, Decision } from "./project-decision";
import { ReviewRow } from "./queue";

function RepositoryCheck({
	id,
	position,
	lead,
}: {
	id: string;
	position: number;
	lead: boolean;
}) {
	const { t } = useTranslation("assessments");
	const [status, set] = useState<
		"loading" | "observedCommit" | "missingCommit" | "error"
	>();
	return (
		<>
			<button
				type="button"
				disabled={status === "loading"}
				onClick={async () => {
					set("loading");
					try {
						const r = await api.GET("/api/v1/submissions/{id}/repository", {
							params: {
								path: { id },
								query: { role: lead ? "lead" : "mentor" },
							},
							cache: "no-store",
							signal: AbortSignal.timeout(15000),
						});
						if (!r.data) throw Error();
						set(
							repositoryStatus
								.parse(r.data)
								.some((x) => x.position === position && x.observed)
								? "observedCommit"
								: "missingCommit",
						);
					} catch {
						set("error");
					}
				}}
			>
				{t("checkCommit")}
			</button>
			{status && (
				<small role="status">
					{t(status === "error" ? "metadataError" : status)}
				</small>
			)}
		</>
	);
}
type Review = ReturnType<typeof reviewWork.parse>[number];
export function ProjectReviews({
	scope,
	lead,
	empty,
}: {
	scope: string;
	lead: boolean;
	empty: boolean;
}) {
	// The decision form uses the teams write states. Load them before opening the drawer.
	const { t: decision } = useTranslation(["decisions", "teams"]);
	const { t } = useTranslation("content");
	const { t: a } = useTranslation("assessments");
	const pager = useListWindow(scope);
	const { after, take } = pager.query;
	const [items, set] = useState<Review[]>();
	const [item, inspect] = useState<Review>();
	const [error, fail] = useState(false);
	const [busy, wait] = useState(false);
	const [attempt, retry] = useState(0);
	const [feedback, write] = useState("");
	const [confirm, ask] = useState(false);
	const [reviewed, record] = useState(false);
	const [sent, ack] = useState(false);
	useEffect(() => {
		const ctrl = new AbortController();
		fail(false);
		api
			.GET(
				lead
					? "/api/v1/project-publications/{id}"
					: "/api/v1/project-reviews/{id}",
				{
					params: { path: { id: scope }, query: { after, take } },
					signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(12000)]),
					cache: attempt ? "reload" : "no-store",
				},
			)
			.then((r) => {
				if (!ctrl.signal.aborted) set(reviewWork.parse(r.data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [scope, attempt, lead, after, take]);
	async function action(file?: string) {
		if (!item || busy) return;
		fail(false);
		wait(true);
		try {
			const params = { path: { id: item.id } },
				signal = AbortSignal.timeout(12000);
			if (file) {
				const result = await api.POST(
					lead
						? "/api/v1/project-publications/{id}/file"
						: "/api/v1/submissions/{id}/file",
					{
						params,
						signal,
						body: { file },
					},
				);
				if (!result.data || new URL(result.data.url).protocol !== "https:")
					return fail(true);
				const a = document.createElement("a");
				a.href = result.data.url;
				a.rel = "noopener noreferrer";
				a.target = "_blank";
				a.click();
			} else {
				const result = await api.POST("/api/v1/submissions/{id}/changes", {
					params,
					signal,
					body: { feedback },
				});
				if (!result.data) return fail(true);
				inspect(undefined);
				set(undefined);
				retry((n) => n + 1);
				ack(true);
			}
		} catch {
			fail(true);
		} finally {
			wait(false);
		}
	}
	return (
		<>
			{!items && !error && <p role="status">{t("briefLoading")}</p>}
			{reviewed && <p role="status">{decision("savedDecision")}</p>}
			{sent && <p role="status">{t("changesSent")}</p>}
			{empty && items?.length === 0 && <p>{a("clear")}</p>}
			{error && !item && (
				<button type="button" onClick={() => retry((n) => n + 1)}>
					{t("briefRetry")}
				</button>
			)}
			{pager.rows(items)?.map((row) => (
				<ReviewRow
					key={row.id}
					item={{
						name: row.learner,
						title: row.title,
						submitted: row.evidence.submitted ?? row.due,
						reviewed: false,
					}}
					inspect={() => {
						record(false);
						inspect(row);
						write("");
						ask(false);
						ack(false);
					}}
				/>
			))}
			{pager.controls(items, busy)}
			{item && (
				<Dialog
					open
					onOpenChange={(v) => {
						if (!v && !busy) {
							inspect(undefined);
							fail(false);
						}
					}}
				>
					<DialogContent mobileEditor className="flow project-evidence">
						<DialogTitle>{item.title}</DialogTitle>
						<strong>{item.learner}</strong>
						<p>
							{t("workAttempt", { number: item.evidence.attempt })} ·{" "}
							{new Date(item.evidence.submitted ?? item.due).toLocaleString(
								undefined,
								{ timeZone: "Africa/Lagos" },
							)}{" "}
							WAT
						</p>
						<Comparison
							history={[...(item.previous ?? []), item.evidence]}
							specs={item.specs}
							access={lead ? "lead" : "mentor"}
						/>
						{item.specs.map((spec) => {
							const value = item.evidence.items.find(
								(field) => field.position === spec.position,
							);
							return value?.value ? (
								<div className="flow work-item" key={spec.position}>
									<strong>{t(`evidence_${spec.type}`)}</strong>
									<p>{spec.instructions}</p>
									{["pdf", "image"].includes(spec.type) ? (
										<button
											type="button"
											disabled={busy}
											onClick={() => action(value.value)}
										>
											{t("download")}
										</button>
									) : spec.type === "repository" &&
										validEvidence(spec.type, value) ? (
										<div className="flow repository-record">
											<a
												href={value.value}
												target="_blank"
												rel="noopener noreferrer"
											>
												{value.value} ↗
											</a>
											<small>{a("submittedSha")}</small>
											<code>{value.sha}</code>
											{import.meta.env.DEV &&
												new URL(value.value).hostname === "github.com" && (
													<RepositoryCheck
														id={item.id}
														lead={lead}
														position={value.position}
													/>
												)}
										</div>
									) : (
										<p>
											{value.value} {value.sha}
										</p>
									)}
								</div>
							) : null;
						})}
						<p>{item.evidence.reflection}</p>
						<strong>{t("workDisclosure")}</strong>
						<p>{item.evidence.disclosure}</p>
						<details>
							<summary>{item.rubric.title}</summary>
							{item.rubric.criteria.map((c) => (
								<div key={c.id}>
									<strong>
										{c.title} · {c.weight}%
									</strong>
									<ol start={0}>
										{c.anchors.map((a, i) => (
											<li key={c.id + String(i)}>{a}</li>
										))}
									</ol>
								</div>
							))}
						</details>
						<Decision
							lead={lead}
							item={item}
							done={() => {
								record(true);
								inspect(undefined);
								set(undefined);
								retry((n) => n + 1);
							}}
						/>
						{error && <p role="alert">{t("briefError")}</p>}
						{!lead && !item.recommendation && (
							<>
								<label>
									{t("requestChanges")}
									<textarea
										maxLength={3000}
										value={feedback}
										disabled={busy || confirm}
										onChange={(e) => write(e.target.value)}
									/>
								</label>
								{confirm && <p>{t("changesNotice")}</p>}
								<button
									type="button"
									className="action"
									disabled={busy || feedback.trim().length < 3}
									onClick={() => (confirm ? action() : ask(true))}
								>
									{t(confirm ? "confirm" : "requestChanges")}
								</button>
								{confirm && (
									<button
										type="button"
										disabled={busy}
										onClick={() => ask(false)}
									>
										{t("cancel")}
									</button>
								)}
							</>
						)}
					</DialogContent>
				</Dialog>
			)}
		</>
	);
}
