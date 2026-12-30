import {
	type CatalogueItem,
	type ContentBody,
	catalogueItem,
	cataloguePage,
	contentBody,
	type Version,
	versionDetail,
	versionPage,
} from "@dexta/pkg-contracts";
import { Link, useBlocker, useLocation } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, ChevronRight, CodeXml, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { askDiscard } from "@/components/ui/discard";
import { api } from "@/lib/api";
import { PrivateFiles } from "../identity/files";
import { ActiveFilters, NameOrder, useChoice } from "../list-tools";
import { useLocalPage } from "../pagination";
import { ScopePicker } from "../shell/track-picker";
import { Briefs } from "./briefs";
import { Editor, empty, Preview } from "./editor";
import { GradingAccess } from "./grading-access";
import "../programs/catalogue.css";
import "./library.css";

function OutlineCounts({ body }: { body: ContentBody }) {
	const { t } = useTranslation("content");
	if (body.kind === "policy") return null;
	const modules = body.courses.flatMap((c) => c.modules),
		lessons = modules.flatMap((m) => m.lessons);
	return (
		<dl className="outline-counts">
			{(
				[
					["course", body.courses.length],
					["module", modules.length],
					["lesson", lessons.length],
					[
						"resource",
						lessons.reduce((sum, item) => sum + item.resources.length, 0),
					],
				] as const
			).map(([label, value]) => (
				<div key={label}>
					<dt>{t(label)}</dt>
					<dd>{value}</dd>
				</div>
			))}
		</dl>
	);
}
function Picker({
	selected,
	parent,
	choose,
}: {
	selected: string;
	parent?: string;
	choose: (id: string) => void;
}) {
	const { t } = useTranslation("content");
	const initial = useRef({ selected, choose });
	const [items, show] = useState<CatalogueItem[]>([]);
	const [after, move] = useState<string>();
	const [next, more] = useState<string | null>();
	const [error, fail] = useState(false);
	useEffect(() => {
		const ctrl = new AbortController();
		async function fetchPage() {
			try {
				const result = parent
					? await api.GET("/api/v1/tracks", {
							params: { query: { programId: parent, after } },
							signal: ctrl.signal,
						})
					: await api.GET("/api/v1/programs", {
							params: { query: { after } },
							signal: ctrl.signal,
						});
				if (ctrl.signal.aborted) return;
				const p = cataloguePage.parse(result.data);
				const pinned = initial.current.selected;
				if (!after && pinned && !p.items.some((i) => i.id === pinned)) {
					const params = { path: { id: pinned } };
					const record = parent
						? await api.GET("/api/v1/tracks/{id}", {
								params,
								signal: ctrl.signal,
							})
						: await api.GET("/api/v1/programs/{id}", {
								params,
								signal: ctrl.signal,
							});
					if (ctrl.signal.aborted) return;
					const item = catalogueItem.parse(record.data);
					if (!parent || item.programId === parent) p.items.unshift(item);
				}
				show((old) =>
					after
						? [
								...old,
								...p.items.filter((i) => !old.some((row) => row.id === i.id)),
							]
						: p.items,
				);
				more(p.next);
				if (!after && !initial.current.selected && p.items.length) {
					initial.current.selected = p.items[0].id;
					initial.current.choose(p.items[0].id);
				}
			} catch {
				if (!ctrl.signal.aborted) fail(true);
			}
		}
		void fetchPage();
		return () => ctrl.abort();
	}, [parent, after]);
	return (
		<div>
			<ScopePicker
				label={t(parent ? "track" : "program")}
				options={items}
				choose={choose}
				value={selected}
				inline
			/>
			{next && (
				<button type="button" onClick={() => move(next)}>
					{t("more")}
				</button>
			)}
			{error && <p role="alert">{t("fail")}</p>}
		</div>
	);
}
export default function Library({ lead = false }: { lead?: boolean }) {
	const hash = useLocation({ select: (l) => l.hash });
	return <LibraryPage key={hash} lead={lead} hash={hash} />;
}
function LibraryPage({ lead, hash }: { lead: boolean; hash: string }) {
	const [courseId, manage] = useState("");
	const { t } = useTranslation("content");
	const { t: s } = useTranslation("shell");

	const params = new URLSearchParams(hash);
	const [program, parent] = useState(() => params.get("program") ?? "");
	const [track, choose] = useState(() =>
		program ? (params.get("track") ?? "") : "",
	);
	const [kind, switchKind] = useState<ContentBody["kind"]>(() =>
		params.get("kind") === "policy" ? "policy" : "curriculum",
	);
	const [adding, add] = useState(false);
	const [mode, open] = useState(false);
	const [error, fail] = useState<"invalid" | "fail">();
	const [current, select] = useState<Version>();
	const [comparison, compare] = useState<Version>();
	const [source, clone] = useState<string>();
	const [draft, update] = useState<ContentBody>();
	const [preview, view] = useState(false);
	const [action, confirm] = useState<"publish" | "retire" | "discard">();
	const [saving, busy] = useState(false);
	const [dirty, mark] = useState(false);
	const [query, search] = useState("");
	const [page, list] = useState<ReturnType<typeof versionPage.parse>>();

	useBlocker({
		disabled: !dirty,
		enableBeforeUnload: dirty,
		shouldBlockFn: async () => !(await askDiscard()),
	});
	useEffect(() => {
		if (!track || mode) return;
		const ctrl = new AbortController();
		// Version comparison and the course editor need the full set of lightweight headings.
		async function loadVersions() {
			let after: string | undefined;
			const items: ReturnType<typeof versionPage.parse>["items"] = [];
			do {
				const r = await api.GET("/api/v1/versions", {
					params: { query: { trackId: track, kind, after, size: "50" } },
					signal: ctrl.signal,
				});
				if (ctrl.signal.aborted) return;
				const batch = versionPage.parse(r.data);
				items.push(...batch.items);
				after = batch.next ?? undefined;
			} while (after);
			list({ items, next: null });
		}
		void loadVersions().catch(() => {
			if (!ctrl.signal.aborted) fail("fail");
		});
		return () => ctrl.abort();
	}, [track, kind, mode]);
	function reset() {
		setEdition(undefined);
		list(undefined);

		fail(undefined);
		search("");
	}
	async function close() {
		if (saving || (dirty && !(await askDiscard()))) return;
		select(undefined);
		clone(undefined);
		update(undefined);
		compare(undefined);
		view(false);
		mark(false);
		open(false);
		reset();
	}
	async function read(id: string, compareOnly = false) {
		busy(true);
		fail(undefined);
		try {
			const r = await api.GET("/api/v1/versions/{id}", {
				params: { path: { id } },
			});
			const value = versionDetail.parse(r.data);
			if (compareOnly) {
				compare(value);
				return;
			}
			select(value);
			update(value.body);
			open(true);
			view(value.state !== "draft");
		} catch {
			fail("fail");
		} finally {
			busy(false);
		}
	}
	async function save(reason?: string) {
		if (action === "discard" && current) {
			busy(true);
			fail(undefined);
			try {
				const r = await api.POST("/api/v1/versions/{id}/discard", {
					params: { path: { id: current.id } },
					body: { revision: current.revision, reason: reason ?? "" },
					signal: AbortSignal.timeout(15000),
				});
				if (!r.data) return fail("fail");
				confirm(undefined);
				select(undefined);
				update(undefined);
				mark(false);
				open(false);
				reset();
			} catch {
				fail("fail");
			} finally {
				busy(false);
			}
			return;
		}
		const valid = contentBody.safeParse(draft);
		if (!valid.success) return fail("invalid");
		const body = valid.data;
		busy(true);
		fail(undefined);
		try {
			const params = { path: { id: current?.id ?? "" } };
			const response =
				action === "publish" && current
					? await api.POST("/api/v1/versions/{id}/publish", {
							params,
							body: { changelog: reason ?? "", revision: current.revision },
						})
					: action === "retire" && current
						? await api.POST("/api/v1/versions/{id}/retire", {
								params,
								body: { reason: reason ?? "" },
							})
						: current
							? await api.PATCH("/api/v1/versions/{id}", {
									params,
									body: { body, revision: current.revision },
								})
							: await api.POST("/api/v1/versions", {
									body: { body, trackId: track, source },
								});
			const value = versionDetail.parse(response.data);
			select(value);
			update(value.body);
			mark(false);
			clone(undefined);
			view(value.state !== "draft");
			confirm(undefined);
		} catch {
			fail("fail");
		} finally {
			busy(false);
		}
	}
	const base =
		kind === "curriculum" && !page?.next
			? (page?.items.find((v) => v.state === "draft") ??
				page?.items
					.filter((v) => v.state === "published")
					.sort((a, b) => b.revision - a.revision)[0])
			: undefined;
	const [edition, setEdition] = useState<Version>();
	const [target, focus] = useState("");
	const version = params.get("version"),
		anchor = params.get("course") ?? params.get("lesson");
	useEffect(() => {
		if (!version || !anchor || !track) return;
		const ctrl = new AbortController();
		api
			.GET("/api/v1/versions/{id}", {
				params: { path: { id: version } },
				signal: ctrl.signal,
				cache: "no-store",
			})
			.then((r) => {
				if (ctrl.signal.aborted) return;
				const value = versionDetail.parse(r.data);
				if (
					value.trackId !== track ||
					value.state !== "published" ||
					value.body.kind !== "curriculum" ||
					!value.body.courses.some(
						(c) =>
							c.id === anchor ||
							c.modules.some((m) => m.lessons.some((l) => l.id === anchor)),
					)
				)
					throw Error();
				select(value);
				update(value.body);
				view(true);
				focus(anchor);
				open(true);
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail("fail");
			});
		return () => ctrl.abort();
	}, [track, version, anchor]);
	useEffect(() => {
		if (mode || !base) return;
		const ctrl = new AbortController();
		api
			.GET("/api/v1/versions/{id}", {
				params: { path: { id: base.id } },
				signal: ctrl.signal,
			})
			.then((r) => {
				if (ctrl.signal.aborted) return;
				const record = versionDetail.parse(r.data);
				if (
					record.trackId !== track ||
					record.id !== base.id ||
					record.body.kind !== "curriculum"
				)
					throw Error();
				setEdition(record);
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail("fail");
			});
		return () => ctrl.abort();
	}, [base, track, mode]);
	useEffect(() => {
		if (!target || !mode) return;
		const node = document.getElementById(`edit-${target}`);
		node?.scrollIntoView({ block: "center" });
		(node?.querySelector("input") ?? node)?.focus({ preventScroll: true });
		focus("");
	}, [target, mode]);
	const active =
		edition &&
		edition.id === base?.id &&
		edition.trackId === track &&
		edition.body.kind === "curriculum"
			? edition
			: undefined;
	const course =
		active?.body.kind === "curriculum"
			? active.body.courses.find((c) => c.id === courseId)
			: undefined;
	const editable = !current || current.state === "draft";
	const [sort, order] = useChoice(
		"versionSort",
		["name", "-name"] as const,
		"name",
	);
	const filtered = page?.items.filter((entry) =>
		entry.title.toLowerCase().includes(query.toLowerCase()),
	);
	filtered?.sort(
		(a, b) =>
			(sort === "name" ? 1 : -1) * a.title.localeCompare(b.title) ||
			b.revision - a.revision,
	);
	const versions = useLocalPage(
		filtered,
		JSON.stringify([track, kind, query, sort]),
	);
	const briefProgram = params.get("briefs");
	if (briefProgram)
		return (
			<Briefs
				key={briefProgram}
				program={briefProgram}
				version={version ?? undefined}
			/>
		);
	return (
		<section className="flow catalogue author">
			<div hidden={mode}>
				<div className="author-picks content-pickers">
					<Picker
						selected={program}
						choose={(id) => {
							parent(id);
							choose("");
							reset();
						}}
					/>
					{program && (
						<Picker
							selected={track}
							key={program}
							parent={program}
							choose={(id) => {
								choose(id);
								reset();
							}}
						/>
					)}
					{active && (
						<span className="list-pill">
							{t(active.state)} v{active.revision}
						</span>
					)}
				</div>
				{!lead && track && kind === "policy" && (
					<GradingAccess track={track} key={track} />
				)}
				<div className="cat-head content-title">
					<div className="cat-title">
						<span className="staff-caption">{s(lead ? "lead" : "admin")}</span>
						<h1>{t("title")}</h1>
						<p>{t("intro")}</p>
					</div>
					{program && (
						<Link to="." className="cat-back" hash={`briefs=${program}`}>
							<BookOpen size={17} />
							{t("briefs")}
						</Link>
					)}
					{track &&
						page &&
						kind === "curriculum" &&
						!page.next &&
						(!base || active) && (
							<button
								type="button"
								className="action"
								onClick={() => add(true)}
							>
								<Plus size={16} />
								{t("newLesson")}
							</button>
						)}
				</div>
				{course && active && (
					<Dialog
						open
						onOpenChange={(v) => {
							if (!v) manage("");
						}}
					>
						<DialogContent>
							<DialogTitle>{t("manageEdition")}</DialogTitle>
							<strong>{course.title}</strong>
							<p className="version-info">
								{t(active.state)} v{active.revision} ·{" "}
								{t("courseCount", {
									count: course.modules.reduce(
										(n, m) => n + m.lessons.length,
										0,
									),
								})}
							</p>
							{active.state !== "draft" && <p>{t("publishedHint")}</p>}
							{active.changelog && (
								<div>
									<strong>{t("versionNotes")}</strong>
									<p>{active.changelog}</p>
								</div>
							)}
							<button
								type="button"
								className="action"
								onClick={() => {
									select(active);
									update(active.body);
									view(active.state !== "draft");
									focus(course.id);
									manage("");
									open(true);
								}}
							>
								{t("openEdition")}
							</button>
							{active.state === "published" && (
								<button
									type="button"
									className="staff-action"
									onClick={() => {
										clone(active.id);
										update(structuredClone(active.body));
										focus(course.id);
										manage("");
										mark(true);
										open(true);
									}}
								>
									{t("editVersion")}
								</button>
							)}
						</DialogContent>
					</Dialog>
				)}
				<Dialog open={adding} onOpenChange={add}>
					<DialogContent>
						<DialogTitle>{t("lessonDraft")}</DialogTitle>
						<form
							className="flow"
							onSubmit={(event) => {
								event.preventDefault();
								const form = new FormData(event.currentTarget);
								const draft = empty("curriculum");
								if (draft.kind !== "curriculum") return;
								const lesson = draft.courses[0].modules[0].lessons[0];
								lesson.title = String(form.get("title"));
								lesson.objectives = String(form.get("objectives"));
								lesson.resources[0].url = String(form.get("url"));
								if (active?.body.kind === "curriculum") {
									const body = structuredClone(active.body);
									const module = body.courses
										.flatMap((c) => c.modules)
										.find((m) => m.id === form.get("module"));
									if (!module) return;
									module.lessons.push(lesson);
									if (active.state === "draft") select(active);
									else clone(active.id);
									update(body);
								} else update(draft);
								focus(lesson.id);
								mark(true);
								add(false);
								open(true);
							}}
						>
							{active?.body.kind === "curriculum" && (
								<ChoiceField label={t("module")} name="module" required>
									{active.body.courses.flatMap((c) =>
										c.modules.map((m) => (
											<option key={m.id} value={m.id}>
												{c.title} · {m.title}
											</option>
										)),
									)}
								</ChoiceField>
							)}
							<label>
								{t("lessonTitle")}
								<input required name="title" />
							</label>
							<label>
								{t("lessonURL")}
								<input type="url" name="url" />
							</label>
							<label>
								{t("lessonOutcomes")}
								<textarea name="objectives" required />
							</label>
							<button className="action" type="submit">
								{t("continueDraft")}
							</button>
						</form>
					</DialogContent>
				</Dialog>
			</div>
			{!mode && track && (
				<>
					<div className="cat-head">
						<h2>{t(kind === "curriculum" ? "courseVersions" : "history")}</h2>
					</div>
					{active?.body.kind === "curriculum" && (
						<div className="dashboard-list course-list">
							{active.body.courses
								.filter((course) =>
									course.title
										.toLocaleLowerCase()
										.includes(query.toLocaleLowerCase()),
								)
								.map((course) => (
									<button
										type="button"
										className="dashboard-item course-management"
										key={course.id}
										onClick={() => manage(course.id)}
									>
										<span className="item-symbol">
											<CodeXml size={18} />
										</span>
										<span className="item-copy">
											<strong>{course.title}</strong>
											<small>
												{t("courseCount", {
													count: course.modules.reduce(
														(n, m) => n + m.lessons.length,
														0,
													),
												})}{" "}
												· {t(active.state)} v{active.revision}
											</small>
										</span>
										<span className="staff-action">{s("manageVersion")}</span>
									</button>
								))}
						</div>
					)}
					<details
						className="content-versions"
						open={kind === "policy" || !active}
					>
						<summary>
							{t("history")} · {t("policy")}
						</summary>
						<div className="flow">
							<div className="cat-head">
								<div className="cat-actions">
									{(["curriculum", "policy"] as const).map((k) => (
										<button
											key={k}
											type="button"
											className={k === kind ? "action" : ""}
											onClick={() => {
												if (k !== kind) {
													switchKind(k);
													reset();
												}
											}}
										>
											{t(k)}
										</button>
									))}
								</div>
								{page && !page.items.some((v) => v.state === "draft") && (
									<button
										className="action"
										type="button"
										disabled={saving}
										onClick={() => {
											open(true);
											update(empty(kind));
										}}
									>
										<Plus size={16} />
										{t("new")}
									</button>
								)}
							</div>

							<input
								type="search"
								placeholder={t("search")}
								aria-label={t("search")}
								value={query}
								onChange={(e) => search(e.target.value)}
							/>
							<ActiveFilters
								items={[query && { label: query, remove: () => search("") }]}
							>
								<NameOrder value={sort} change={order} />
							</ActiveFilters>
							<div className="cat-list">
								{versions.rows?.map((row) => (
									<button
										className="cat-row w-full text-left"
										type="button"
										key={row.id}
										disabled={saving}
										onClick={() => void read(row.id)}
									>
										<span className="cat-icon">
											<BookOpen />
										</span>
										<strong>{row.title}</strong>
										<span className="cat-subtitle">
											{t(kind)} · v{row.revision}
										</span>
										<span className="cat-tag">{t(row.state)}</span>
										<span className="card-jump">
											{s("manageVersion")}
											<ChevronRight size={18} />
										</span>
									</button>
								))}
								{filtered?.length === 0 && (
									<p className="cat-empty">{t("empty")}</p>
								)}
							</div>
							{versions.controls}
						</div>
					</details>
				</>
			)}
			{!mode && program && kind === "curriculum" && (
				<details className="content-versions">
					<summary>{t("materials")}</summary>
					<p>{t("review")}</p>
					<PrivateFiles
						key={program}
						scope={program}
						admin={false}
						curriculum
					/>
				</details>
			)}
			{mode && draft && (
				<>
					<button type="button" className="cat-back" onClick={close}>
						<ArrowLeft size={16} />
						{t("back")}
					</button>
					<div className="cat-head">
						<div className="cat-title">
							<span className="meta">
								{t(kind)} · {current ? t(current.state) : t("new")}
							</span>
							<h1>{draft.title || t("new")}</h1>
							{current?.changelog && <p>{current.changelog}</p>}
						</div>
						<div className="cat-actions">
							{editable && (
								<>
									<button type="button" onClick={() => view(!preview)}>
										{t(preview ? "editor" : "preview")}
									</button>
									<button
										className="action"
										disabled={saving}
										type="button"
										onClick={() => void save()}
									>
										{t("save")}
									</button>
									{current && (
										<button
											type="button"
											className="draft-delete"
											disabled={saving}
											onClick={() => confirm("discard")}
										>
											{t("discard")}
										</button>
									)}
									{current && !dirty && (
										<button type="button" onClick={() => confirm("publish")}>
											{t("publish")}
										</button>
									)}
								</>
							)}
							{!editable && current && (
								<>
									<button
										type="button"
										onClick={() => {
											clone(current.id);
											select(undefined);
											compare(undefined);
											view(false);
											mark(true);
										}}
									>
										{t("editVersion")}
									</button>
									{current.state === "published" && (
										<button type="button" onClick={() => confirm("retire")}>
											{t("archiveVersion")}
										</button>
									)}
								</>
							)}
						</div>
					</div>
					{!editable && (
						<ChoiceField
							label={t("compare")}
							onChange={(e) =>
								e.target.value
									? void read(e.target.value, true)
									: compare(undefined)
							}
						>
							<option value="">{t("select")}</option>
							{page?.items
								.filter((v) => v.id !== current?.id)
								.map((v) => (
									<option key={v.id} value={v.id}>
										{v.title} · v{v.revision} · {t(v.state)}
									</option>
								))}
						</ChoiceField>
					)}
					{preview ? (
						<div className="author-grid">
							<div className="flow">
								<strong>{current && `v${current.revision}`}</strong>
								<OutlineCounts body={draft} />
								<Preview body={draft} />
							</div>
							{comparison && (
								<div className="flow">
									<strong>v{comparison.revision}</strong>
									<OutlineCounts body={comparison.body} />
									<Preview body={comparison.body} />
								</div>
							)}
						</div>
					) : (
						<Editor
							body={draft}
							set={(next) => {
								mark(true);
								update(next);
								fail(undefined);
							}}
						/>
					)}
					{action && (
						<Dialog
							open
							onOpenChange={(v) => {
								if (!v && !saving) confirm(undefined);
							}}
						>
							<DialogContent>
								<DialogTitle>
									{t(action === "retire" ? "archiveVersion" : action)}
								</DialogTitle>
								<form
									className="flow"
									onSubmit={(e) => {
										e.preventDefault();
										void save(
											String(new FormData(e.currentTarget).get("reason")),
										);
									}}
								>
									<p>
										{t(
											action === "discard"
												? "discardHint"
												: action === "publish"
													? "immutable"
													: "archiveHint",
										)}
									</p>
									<label>
										{t(action === "publish" ? "change" : "reason")}
										<textarea
											required
											minLength={3}
											maxLength={500}
											name="reason"
										/>
									</label>
									{error && <p role="alert">{t(error)}</p>}
									<button className="action" disabled={saving} type="submit">
										{t("confirm")}
									</button>
								</form>
							</DialogContent>
						</Dialog>
					)}
				</>
			)}
			{error && !action && <p role="alert">{t(error)}</p>}
		</section>
	);
}
