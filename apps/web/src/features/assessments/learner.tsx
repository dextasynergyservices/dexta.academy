import {
	answerWrite,
	type TestCard,
	type TestSession,
	testList,
	testSession,
} from "@dexta/pkg-contracts";
import { ArrowLeft, ClipboardCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { reflections } from "@/lib/drafts";
import { AcademicTime } from "./academic-time";
import { Question } from "./common";
export function useTests(enrollment: string) {
	const [items, set] = useState<TestCard[]>();
	const [error, fail] = useState(false);
	const [tick, refresh] = useState(0);
	useEffect(() => {
		const ctrl = new AbortController();
		api
			.GET("/api/v1/learning/{id}/assessments", {
				params: { path: { id: enrollment } },
				cache: tick ? "reload" : "no-store",
				signal: ctrl.signal,
			})
			.then((r) => {
				if (!ctrl.signal.aborted) {
					set(testList.parse(r.data));
					fail(false);
				}
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [tick, enrollment]);
	return { items, error, reload: () => refresh((n) => n + 1) };
}
export function Tests({
	tests,
	select,
	compact = false,
}: {
	tests: ReturnType<typeof useTests>;
	select: (id: string) => void;
	compact?: boolean;
}) {
	const { t } = useTranslation("assessments");
	if (tests.error)
		return compact ? null : (
			<button type="button" onClick={tests.reload}>
				{t("retry")}
			</button>
		);
	if (!tests.items) return compact ? null : <p role="status">{t("loading")}</p>;
	const list = compact
		? tests.items.filter((x) => x.status === "open").slice(0, 2)
		: tests.items;
	return list.length ? (
		<div className="academic">
			<div className="dashboard-list">
				{list.map((x) => (
					<button
						type="button"
						key={x.id}
						className="dashboard-item"
						onClick={() => select(`test=${x.id}`)}
					>
						<span className="item-symbol">
							<ClipboardCheck size={18} />
						</span>
						<span>
							<strong>{x.title}</strong>
							<small>
								{t(x.kind)} · <AcademicTime stamp={x.due} />
							</small>
						</span>
						<span className="list-pill">
							{t(x.history.at(-1)?.submitted ? "submitted" : x.status)}
						</span>
					</button>
				))}
			</div>
		</div>
	) : compact ? null : (
		<p>{t("empty")}</p>
	);
}
export function TestPage({
	project = false,
	card,
	curriculum,
	account,
	enrollment,
	back,
	refresh,
}: {
	project?: boolean;
	card: TestCard;
	curriculum: string;
	account: string;
	enrollment: string;
	back: () => void;
	refresh: () => void;
}) {
	const { t } = useTranslation("assessments");
	const [session, set] = useState<TestSession>();
	const [request, renew] = useState(() => crypto.randomUUID());
	const [failed, fail] = useState(false);
	const [busy, wait] = useState(false);
	const last = card.history.at(-1);
	const resume =
		last && !last.submitted && Date.parse(last.deadline) > Date.now();
	async function begin() {
		wait(true);
		fail(false);
		try {
			const r = await api.POST("/api/v1/assessments/{id}/attempts", {
				params: { path: { id: card.id } },
				body: { enrollment, request },
			});
			const x = testSession.parse(r.data);
			if (x.submitted) {
				renew(crypto.randomUUID());
				refresh();
			} else set(x);
		} catch {
			fail(true);
		} finally {
			wait(false);
		}
	}
	return (
		<section className="academic flow">
			{!project && (
				<div className="tools">
					<button type="button" className="quiet" onClick={back}>
						<ArrowLeft size={16} />
						{t("activities")}
					</button>
				</div>
			)}
			<div className="between">
				{project ? <strong>{card.title}</strong> : <h1>{card.title}</h1>}
				<span className="list-pill">{t(card.status)}</span>
			</div>
			<small>
				v{card.revision} · {card.count} {t("questions")} · {t(card.kind)} ·{" "}
				{t(card.ai)}
			</small>
			{session ? (
				<Paper
					project={project}
					initial={session}
					account={account}
					enrollment={enrollment}
					version={`${curriculum}:${card.id}`}
					finish={() => {
						set(undefined);
						renew(crypto.randomUUID());
						refresh();
					}}
				/>
			) : (
				<>
					{[...card.history].reverse().map(
						(x) =>
							x.submitted && (
								<article key={x.id} className="panel flow">
									<small>
										{t("submitted")} · #{x.number} ·{" "}
										<AcademicTime stamp={x.submitted} />
									</small>
									<h2>{t("result")}</h2>
									{x.score === null ? (
										<p>{t(card.manual ? "pending" : "awaiting")}</p>
									) : (
										<>
											<strong className="score">
												{Number(x.score.toFixed(2))}%
											</strong>
											<p>{x.feedback}</p>
										</>
									)}
									<a href="/app/profile#skills">{t("skills")}</a>
								</article>
							),
					)}
					<article className="panel flow">
						<p>{card.instructions}</p>
						<p>
							{t("attempts")} · {card.history.length}/{card.attempts}{" "}
							{card.minutes && ` · ${card.minutes} min`}
						</p>
						<p>
							{t("opens")} · <AcademicTime stamp={card.opens} />
							<br />
							{t("closes")} · <AcademicTime stamp={card.closes} />
						</p>
						{failed && <p role="alert">{t("error")}</p>}
						{card.status === "open" &&
							(resume || card.history.length < card.attempts) && (
								<button
									type="button"
									className="action"
									disabled={busy}
									onClick={begin}
								>
									{t(resume ? "resume" : last ? "retest" : "begin")}
								</button>
							)}
					</article>
				</>
			)}
		</section>
	);
}
function Paper({
	project,
	initial,
	account,
	enrollment,
	version,
	finish,
}: {
	project: boolean;
	initial: TestSession;
	account: string;
	enrollment: string;
	version: string;
	finish: () => void;
}) {
	const { t } = useTranslation("assessments");
	const [clock] = useState(() => Date.parse(initial.now) - performance.now());
	const [seconds, tick] = useState(0);
	const [draft, edit] = useState({
		answers: initial.answers,
		disclosure: initial.disclosure,
	});
	const [rev, setRev] = useState(initial.revision);
	const [saved, ack] = useState(draft);
	const [status, state] = useState<
		| "loading"
		| "saved"
		| "syncing"
		| "error"
		| "conflict"
		| "invalidAnswer"
		| "offline"
	>("loading");
	const [confirm, ask] = useState(false);
	const sending = useRef(false);
	const local = useMemo(
		() =>
			reflections({
				account,
				enrollment,
				version: `attempt:${version}:${initial.id}`,
			}),
		[account, enrollment, version, initial.id],
	);
	useEffect(() => {
		let live = true;
		local
			.get()
			.then((v) => {
				if (!live) return;
				if (v) {
					const d = answerWrite.parse(JSON.parse(v.text));
					if (d.enrollment === enrollment && d.revision === initial.revision)
						edit({ answers: d.answers, disclosure: d.disclosure });
					else if (d.revision !== initial.revision) {
						state("conflict");
						return;
					}
				}
				state("saved");
			})
			.catch(() => {
				if (live) state("saved");
			});
		const update = () =>
			tick(
				Math.max(
					0,
					Math.ceil(
						(Date.parse(initial.deadline) - clock - performance.now()) / 1000,
					),
				),
			);
		update();
		const interval = setInterval(update, 1000);
		const connect = () => state((s) => (s === "offline" ? "saved" : s));
		window.addEventListener("online", connect);
		return () => {
			live = false;
			clearInterval(interval);
			window.removeEventListener("online", connect);
		};
	}, [clock, local, initial, enrollment]);
	const dirty = draft !== saved;
	const body = useMemo(
		() => ({ ...draft, enrollment, revision: rev }),
		[draft, enrollment, rev],
	);
	useEffect(() => {
		if (dirty) void local.put(JSON.stringify(body)).catch(() => {});
	}, [dirty, body, local]);
	const sync = async (submit: boolean, payload = body) => {
		if (sending.current) return;
		if (!navigator.onLine) {
			state("offline");
			return;
		}
		sending.current = true;
		state("syncing");
		try {
			const params = { path: { id: initial.id } };
			const r = submit
				? await api.POST("/api/v1/attempts/{id}/submit", {
						params,
						body: payload,
					})
				: await api.POST("/api/v1/attempts/{id}/answers", {
						params,
						body: payload,
					});
			if (!r.data) {
				state(
					r.response.status === 409
						? "conflict"
						: r.response.status === 422
							? "invalidAnswer"
							: "error",
				);
				return;
			}
			const x = testSession.parse(r.data);
			if (x.submitted) {
				await local.clear().catch(() => {});
				finish();
				return;
			}
			setRev(x.revision);
			ack(draft);
			state("saved");
		} catch {
			state(navigator.onLine ? "error" : "offline");
		} finally {
			sending.current = false;
		}
	};
	const save = useRef(sync);
	useEffect(() => {
		save.current = sync;
	});
	useEffect(() => {
		if (!dirty || status !== "saved") return;
		const timer = setTimeout(() => void save.current(false, body), 650);
		return () => clearTimeout(timer);
	}, [dirty, status, body]);
	useEffect(() => {
		if (!dirty && status === "saved") void local.clear().catch(() => {});
	}, [dirty, status, local]);
	const count = Object.values(draft.answers).filter((a) => a.trim()).length;
	if (status === "loading") return <p>{t("loading")}</p>;
	return (
		<>
			<div className="between">
				<strong role="timer">
					{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
				</strong>
				<small role="status">
					{t(
						!seconds
							? "closed"
							: dirty && status === "saved"
								? "saving"
								: status,
					)}
				</small>
			</div>
			{status === "error" && (
				<button type="button" onClick={() => sync(false)}>
					{t("retry")}
				</button>
			)}
			{status === "conflict" && (
				<button
					type="button"
					onClick={() => {
						void local.clear().then(() => location.reload());
					}}
				>
					{t("restore")}
				</button>
			)}
			<fieldset
				disabled={!seconds || status === "conflict"}
				className="panel flow"
			>
				{initial.questions.map((q, i) => (
					<Question
						project={project}
						key={q.id}
						q={q}
						index={i}
						value={draft.answers[q.id] ?? ""}
						change={(value) => {
							edit({ ...draft, answers: { ...draft.answers, [q.id]: value } });
							if (status === "invalidAnswer") state("saved");
						}}
					/>
				))}
				<label>
					{project ? t("aiDisclosure") : t("disclosure")}
					<textarea
						placeholder={project ? t("disclosure") : undefined}
						maxLength={2000}
						value={draft.disclosure}
						onChange={(e) => edit({ ...draft, disclosure: e.target.value })}
					/>
				</label>
				<button
					type="button"
					className="action"
					disabled={
						status === "syncing" ||
						!draft.disclosure.trim() ||
						count !== initial.questions.length
					}
					onClick={() => ask(true)}
				>
					{t(project ? "submitEvidence" : "submit")}
				</button>
			</fieldset>
			<Dialog open={confirm} onOpenChange={ask}>
				<DialogContent className="modal flow">
					<DialogTitle>{t("confirm")}</DialogTitle>
					<p>
						{count}/{initial.questions.length} · {t("frozen")}
					</p>
					<button
						type="button"
						className="action"
						disabled={!seconds || status === "syncing" || status === "conflict"}
						onClick={() => {
							ask(false);
							void sync(true);
						}}
					>
						{t(project ? "submitEvidence" : "submit")}
					</button>
				</DialogContent>
			</Dialog>
		</>
	);
}
