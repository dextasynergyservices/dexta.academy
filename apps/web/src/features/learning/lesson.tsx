import type { Activity, Pathway, SyncEntry } from "@dexta/pkg-contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	Check,
	ChevronRight,
	CirclePlay,
	ExternalLink,
	FileText,
	LockKeyhole,
	MessagesSquare,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { Tests, useTests } from "../assessments/learner";
import { TrackIcon } from "../shell/track-picker";
import "./lesson.css";

type Lesson = Pathway["lessons"][number];
export function LessonSession({
	startPractice,
	lesson,
	data,
	release,
	select,
	back,
	online,
	disabled,
	changes,
	write,
	failed,
}: {
	startPractice: boolean;
	lesson: Lesson;
	data: Pathway;
	release: Activity;
	select: (id: string) => void;
	back: () => void;
	online: boolean;
	disabled: boolean;
	changes: SyncEntry[];
	write: (
		lesson: Lesson,
		action: SyncEntry["action"],
		resource?: string | string[],
		form?: FormData,
	) => Promise<boolean>;
	failed: () => void;
}) {
	const { t } = useTranslation("learning");
	const { t: copy } = useTranslation("content");
	const { t: cohort } = useTranslation("cohorts");
	const tests = useTests(data.enrollment);
	const linked = tests.items?.filter((x) => x.lesson === lesson.id);
	const [focus, focusReader] = useState(false);
	const [outline, toggleOutline] = useState(true);
	const [modal, show] = useState(startPractice ? "practice" : "");
	const [downloading, load] = useState(false);
	const siblings = data.lessons.filter((l) => l.courseId === lesson.courseId);
	const index = siblings.findIndex((l) => l.id === lesson.id);
	const prev = siblings[index - 1],
		next = siblings[index + 1];
	const notes = lesson.resources.find((r) => r.id === modal);
	const remaining = lesson.resources.filter(
		(r) => !data.progress.some((p) => p.resource === r.id && p.confirmed),
	);
	const pending = changes.some(
		(m) => m.lesson === lesson.id && m.action === "confirm",
	);
	const studied = !remaining.length;

	const navigate = useNavigate();
	const practice = () => show("practice");
	async function download(id: string, visited: boolean) {
		load(true);
		try {
			const r = await api.POST("/api/v1/learning/{id}/material", {
				params: { path: { id: data.enrollment } },
				body: { version: data.version, resource: id },
			});
			if (!r.data) throw Error();
			if (!visited) await write(lesson, "visit", id);
			location.assign(r.data.url);
		} catch {
			failed();
		} finally {
			load(false);
		}
	}
	return (
		<article className="flow study-reader" data-focus={focus}>
			<button type="button" className="cat-back" onClick={back}>
				<ArrowLeft size={16} />
				{t("myLearn")}
			</button>
			<div className="between lesson-heading">
				<div className="cat-title">
					<h1>{lesson.title}</h1>
					<p>
						{lesson.course} ·{" "}
						{t("lessonIndex", { n: index + 1, total: siblings.length })}
					</p>
				</div>
				<span className="version-pill" title={t("versionLabel")}>
					v{data.revision}
				</span>
			</div>
			<div className="between reader-strip">
				{!!lesson.resources.length && (
					<div>
						<small>
							{t("readerMeter", {
								done: lesson.resources.length - remaining.length,
								count: lesson.resources.length,
							})}
						</small>
						<progress
							aria-label={t("materials")}
							value={lesson.resources.length - remaining.length}
							max={lesson.resources.length}
						/>
					</div>
				)}
				<button
					type="button"
					className="staff-action"
					aria-pressed={focus}
					onClick={() => focusReader(!focus)}
				>
					{t(focus ? "readerExit" : "readerFocus")}
				</button>
			</div>
			<div className="reader-layout">
				<div className="flow reader-body">
					<div className="hero session-banner">
						<TrackIcon track={data.track} size={70} />
						<span className="eyebrow">{t("session")}</span>
						<div className="session-name">{lesson.title}</div>
						<small>
							{lesson.duration} min · {t("selfPaced")}
						</small>
					</div>
					<section className="lesson-block">
						<h2>{t("outcomes")}</h2>
						<div className="panel flow">
							<p className="reading">{lesson.objectives}</p>
							{!!lesson.prerequisites.length && (
								<p>
									{t("prereq")} ·{" "}
									{lesson.prerequisites
										.map(
											(key) =>
												data.lessons.find((l) => l.id === key)?.title ??
												t("notReleased"),
										)
										.join(", ")}
								</p>
							)}
							{!!linked?.length && (
								<Tests
									tests={{ ...tests, items: linked }}
									select={(id) =>
										void navigate({
											to: "/app/$page",
											params: { page: "home" },
											hash: id,
										})
									}
								/>
							)}
							{lesson.checkState && (
								<p role="status">
									{cohort(
										lesson.checkState === "review"
											? "pendingReview"
											: "checkRequired",
									)}
								</p>
							)}
							{!lesson.locked && (
								<div className="reader-guidance">
									<strong>{t("studyAdvice")}</strong>
									<p>
										{t(
											release.ai === "independent"
												? "independentRule"
												: release.ai === "guided"
													? "guidedRule"
													: "assistedRule",
										)}
									</p>
								</div>
							)}
						</div>
					</section>
					{lesson.locked ? (
						<p className="panel">
							{t(
								release.status === "closed"
									? "later"
									: release.status === "scheduled"
										? "notReleased"
										: "locked",
							)}
						</p>
					) : (
						<>
							<section className="lesson-block">
								<h2>{t("materials")}</h2>
								<div className="panel flow">
									<p>{t("materialsHelp")}</p>
									{lesson.resources.map((r) => {
										const visited = !!data.progress.find(
											(p) => p.resource === r.id,
										)?.visited;
										return (
											<div className="material-item" key={r.id}>
												<span className="tile-icon">
													{r.url ? (
														<CirclePlay size={19} />
													) : (
														<FileText size={19} />
													)}
												</span>
												<div>
													<strong>{r.title}</strong>
													<small>
														{r.url
															? t("externalType")
															: r.file
																? t("fileType")
																: t("readingType")}{" "}
														· {r.duration} min{visited && ` · ${t("visited")}`}
													</small>
													<small>
														{r.creator} ·{" "}
														{r.required ? t("required") : t("other")} ·{" "}
														{r.reviewed}
													</small>
												</div>
												{r.file ? (
													<button
														type="button"
														disabled={!online || disabled || downloading}
														onClick={() => void download(r.id, visited)}
													>
														{copy("download")}
													</button>
												) : r.url ? (
													<a
														href={r.url}
														target="_blank"
														rel="noopener noreferrer"
														onClick={() => {
															if (!visited) void write(lesson, "visit", r.id);
														}}
													>
														{t("launch")}
														<ExternalLink size={15} />
													</a>
												) : (
													<button type="button" onClick={() => show(r.id)}>
														{t("notesOpen")}
													</button>
												)}
											</div>
										);
									})}
									<label className="material-check">
										<input
											type="checkbox"
											checked={studied}
											disabled={
												disabled || pending || studied || changes.length >= 25
											}
											onChange={() =>
												void write(
													lesson,
													"confirm",
													remaining
														.slice(0, 25 - changes.length)
														.map((r) => r.id),
												)
											}
										/>
										{remaining.length > 25 - changes.length
											? t("confirmBatch", { count: 25 - changes.length })
											: t("studiedAll")}
									</label>
								</div>
							</section>
							<section className="lesson-block">
								<h2>{t("practiceTitle")}</h2>
								<div className="panel flow">
									<strong>{lesson.practice}</strong>
									<p>{lesson.evidence}</p>
									<button
										className="home-link"
										type="button"
										onClick={() =>
											online
												? void navigate({
														to: "/app/$page",
														params: { page: "projects" },
														hash: lesson.id,
													})
												: practice()
										}
									>
										{t("practiceOpen")}
									</button>
								</div>
							</section>
						</>
					)}
				</div>
				<div className="flow reader-side">
					<section className="lesson-block">
						<h2>
							<button
								className="between outline-toggle"
								type="button"
								aria-expanded={outline}
								aria-controls="lesson-map"
								onClick={() => toggleOutline(!outline)}
							>
								{t("lessonOutline")}
								<ChevronRight size={17} />
							</button>
						</h2>
						<div id="lesson-map" hidden={!outline}>
							<div className="panel lesson-outline">
								{siblings.map((item) => (
									<button
										key={item.id}
										type="button"
										aria-current={item.id === lesson.id ? "step" : undefined}
										disabled={item.locked || item.id === lesson.id}
										onClick={() => select(item.id)}
									>
										<span className="tile-icon">
											{item.id === lesson.id ? (
												<CirclePlay size={18} />
											) : item.locked ? (
												<LockKeyhole size={16} />
											) : item.complete ? (
												<Check size={16} />
											) : (
												<FileText size={18} />
											)}
										</span>
										<span>
											{item.title}
											<small>
												{item.duration} min · {item.module}
											</small>
										</span>
										{item.id === lesson.id ? (
											<span className="version-pill">{t("currentLesson")}</span>
										) : (
											<ChevronRight size={16} />
										)}
									</button>
								))}
							</div>
						</div>
					</section>
					<section className="lesson-block">
						<h2>{copy("discussion")}</h2>
						<div className="panel flow">
							<p>{(!lesson.locked && lesson.discussion) || t("ask")}</p>
							{!lesson.locked && (
								<Link
									className="lesson-qa"
									to="/app/$page"
									params={{ page: "community" }}
									hash={`channel=lesson:${data.scope}:${data.version}:${lesson.id}`}
								>
									<MessagesSquare size={17} />
									{t("qaLabel")}
									<ChevronRight size={16} />
								</Link>
							)}
						</div>
					</section>
					{!lesson.locked && (
						<section className="panel flow finish-lesson">
							<h2>{t("readyNext")}</h2>
							<p>{t("moveOn")}</p>
							<button
								type="button"
								className="action"
								disabled={disabled || lesson.complete}
								onClick={practice}
							>
								<Check size={17} />
								{t(lesson.complete ? "complete" : "markLesson")}
							</button>
						</section>
					)}
				</div>
			</div>
			<nav className="between step-links" aria-label={t("outline")}>
				<button
					type="button"
					disabled={!prev || prev.locked}
					onClick={() => select(prev.id)}
				>
					<ArrowLeft size={16} />
					{t("previousStep")}
				</button>
				<button
					className="action"
					type="button"
					disabled={!next || next.locked}
					onClick={() => select(next.id)}
				>
					{t("nextLesson")} →
				</button>
			</nav>
			{!lesson.locked && (
				<Dialog
					open={!!modal}
					onOpenChange={(open) => {
						if (!open) show("");
					}}
				>
					<DialogContent>
						<DialogTitle>
							{t(notes ? "notesTitle" : "practiceTitle")}
						</DialogTitle>
						{notes ? (
							<div className="flow">
								<h3>{notes.title}</h3>
								<p className="reading lesson-copy">{notes.text}</p>
								<button
									type="button"
									className="home-link"
									onClick={() => show("")}
								>
									{t("finishedReading")}
								</button>
							</div>
						) : (
							<PracticeForm
								data={data}
								changes={changes}
								lesson={lesson}
								disabled={disabled || release.status !== "open"}
								write={write}
								close={() => show("")}
							/>
						)}
					</DialogContent>
				</Dialog>
			)}
		</article>
	);
}
export function PracticeForm({
	data,
	lesson,
	changes,
	disabled,
	write,
	close,
}: Pick<
	React.ComponentProps<typeof LessonSession>,
	"lesson" | "data" | "changes" | "disabled" | "write"
> & { close: () => void }) {
	const { t } = useTranslation("learning");
	const record = data.reflections.find((r) => r.lesson === lesson.id);
	const draft = changes.findLast(
		(m) => m.lesson === lesson.id && m.action === "reflect",
	);

	const ready =
		!lesson.checkState &&
		lesson.resources.every(
			(r) =>
				!r.required ||
				data.progress.some((p) => p.resource === r.id && p.confirmed),
		);
	return (
		<form
			className="flow"
			onSubmit={async (e) => {
				e.preventDefault();
				if (
					await write(
						lesson,
						"reflect",
						undefined,
						new FormData(e.currentTarget),
					)
				)
					close();
			}}
		>
			<p className="lesson-copy">{lesson.instructions}</p>
			<strong>{lesson.practice}</strong>
			<p>{lesson.evidence}</p>
			<p>{t("requiredInfo")}</p>
			<label>
				{t("reflect")}
				<textarea
					required
					name="reflection"
					maxLength={2000}
					defaultValue={draft?.reflection ?? record?.reflection}
				/>
			</label>
			<label>
				{t("blocker")}
				<textarea
					name="blocker"
					maxLength={1000}
					defaultValue={draft?.blocker ?? record?.blocker}
				/>
			</label>
			<button type="submit" className="action" disabled={disabled}>
				{t(!lesson.complete && ready ? "markLesson" : "save")}
			</button>
		</form>
	);
}
