import type { ContentBody, Curriculum, Lesson } from "@dexta/pkg-contracts";
import { ChevronDown, ChevronUp, Copy, Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

const identity = () => ({ id: crypto.randomUUID(), title: "" });
const resource = (): Lesson["resources"][number] => ({
	...identity(),
	duration: 0,
	section: "",
	creator: "",
	reviewed: "",
	required: true,
	url: "",
});
const lesson = (): Lesson => ({
	...identity(),
	objectives: "",
	practice: "",
	evidence: "",
	instructions: "",
	discussion: "",
	evaluatorNotes: "",
	prerequisites: [],
	duration: 20,
	resources: [resource()],
});
const unit = () => ({ ...identity(), lessons: [lesson()] });
const course = () => ({ ...identity(), modules: [unit()] });
export function empty(kind: ContentBody["kind"]): ContentBody {
	return kind === "policy"
		? {
				kind,
				title: "",
				weights: {
					daily: 15,
					assessments: 10,
					weekly: 25,
					capstone: 30,
					defence: 15,
					professionalism: 5,
				},
				teamPercent: 40,
				pass: 75,
				defenceMinimum: 60,
				minimumCompetency: 3,
				workshops: 3,
			}
		: { kind, title: "", locale: "en", competencies: [], courses: [course()] };
}
type Course = Curriculum["courses"][number];
function duplicate(course: Course) {
	const copy = structuredClone(course);
	copy.id = crypto.randomUUID();
	const ids = new Map<string, string>();
	for (const mod of copy.modules) {
		mod.id = crypto.randomUUID();
		for (const lesson of mod.lessons) {
			const id = crypto.randomUUID();
			ids.set(lesson.id, id);
			lesson.id = id;
			lesson.prerequisites = lesson.prerequisites.map(
				(key) => ids.get(key) ?? key,
			);
			for (const item of lesson.resources) item.id = crypto.randomUUID();
		}
	}
	return copy;
}
function Group<T extends { id: string; title: string }>({
	rows,
	kind,
	create,
	clone,
	update,
	children,
}: {
	rows: T[];
	kind: "module" | "course" | "lesson" | "resource";
	create: () => T;
	clone?: (row: T) => T;
	update: (items: T[]) => void;
	children: (value: T, set: (value: T) => void) => ReactNode;
}) {
	const { t } = useTranslation("content");
	return (
		<div className="flow author-group">
			{rows.map((row, index) => {
				const set = (item: T) =>
					update(rows.map((v) => (v.id === row.id ? item : v)));
				function move(offset: number) {
					const next = [...rows];
					next.splice(index, 1);
					next.splice(index + offset, 0, row);
					update(next);
				}
				return (
					<details
						className="author-item"
						id={`edit-${row.id}`}
						key={row.id}
						open
					>
						<summary>
							{t(kind)} {index + 1} · {row.title}
						</summary>
						<div className="flow">
							<div className="cat-actions">
								<button
									type="button"
									aria-label={t("up")}
									disabled={!index}
									onClick={() => move(-1)}
								>
									<ChevronUp size={18} />
								</button>
								<button
									type="button"
									aria-label={t("down")}
									disabled={index === rows.length - 1}
									onClick={() => move(1)}
								>
									<ChevronDown size={18} />
								</button>
								{clone && (
									<button
										type="button"
										aria-label={t("reusable")}
										onClick={() => update([...rows, clone(row)])}
									>
										<Copy size={16} />
									</button>
								)}
								<button
									type="button"
									aria-label={t("remove")}
									disabled={rows.length === 1}
									onClick={() => update(rows.filter((v) => v.id !== row.id))}
								>
									<Trash2 size={16} />
								</button>
							</div>
							<label>
								{t("name")}
								<input
									maxLength={160}
									value={row.title}
									onChange={(e) => set({ ...row, title: e.target.value })}
								/>
							</label>
							{children(row, set)}
						</div>
					</details>
				);
			})}
			<button
				className="author-add"
				type="button"
				onClick={() => update([...rows, create()])}
			>
				<Plus size={16} />
				{t("add", { item: t(kind) })}
			</button>
		</div>
	);
}
export function Editor({
	body,
	set,
}: {
	body: ContentBody;
	set: (body: ContentBody) => void;
}) {
	const { t } = useTranslation("content");
	const title = (
		<label>
			{t("name")}
			<input
				maxLength={160}
				value={body.title}
				onChange={(e) => set({ ...body, title: e.target.value })}
			/>
		</label>
	);
	if (body.kind === "policy")
		return (
			<div className="panel flow">
				{title}
				<p>{t("weights")}</p>
				<div className="author-grid">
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
						<label key={k}>
							{t(k)}
							<input
								type="number"
								min={0}
								max={100}
								value={body.weights[k]}
								onChange={(e) =>
									set({
										...body,
										weights: { ...body.weights, [k]: Number(e.target.value) },
									})
								}
							/>
						</label>
					))}
					{(
						[
							"teamPercent",
							"pass",
							"defenceMinimum",
							"minimumCompetency",
							"workshops",
						] as const
					).map((k) => (
						<label key={k}>
							{t(k)}
							<input
								type="number"
								min={0}
								value={body[k]}
								onChange={(e) => set({ ...body, [k]: Number(e.target.value) })}
							/>
						</label>
					))}
				</div>
			</div>
		);
	const all = body.courses.flatMap((c) => c.modules.flatMap((m) => m.lessons));
	return (
		<section className="panel flow">
			{title}
			<label>
				{t("competencies")}
				<input
					value={body.competencies.join(",")}
					onChange={(e) =>
						set({ ...body, competencies: e.target.value.split(",") })
					}
				/>
			</label>
			<Group
				kind="course"
				rows={body.courses}
				create={course}
				clone={duplicate}
				update={(courses) => set({ ...body, courses })}
			>
				{(course, setCourse) => (
					<Group
						kind="module"
						rows={course.modules}
						create={unit}
						update={(modules) => setCourse({ ...course, modules })}
					>
						{(module, setModule) => (
							<Group
								kind="lesson"
								rows={module.lessons}
								create={lesson}
								update={(lessons) => setModule({ ...module, lessons })}
							>
								{(l, setLesson) => (
									<>
										<label>
											{t("duration")}
											<input
												type="number"
												min={1}
												value={l.duration}
												onChange={(e) =>
													setLesson({ ...l, duration: Number(e.target.value) })
												}
											/>
										</label>
										{(
											[
												"objectives",
												"instructions",
												"practice",
												"evidence",
												"discussion",
												"evaluatorNotes",
											] as const
										).map((k) => (
											<label key={k}>
												{t(k)}
												<textarea
													maxLength={k === "objectives" ? 160 : 10000}
													value={l[k]}
													onChange={(e) =>
														setLesson({ ...l, [k]: e.target.value })
													}
												/>
											</label>
										))}
										{all.length > 1 && (
											<fieldset>
												<legend>{t("prerequisites")}</legend>
												{all
													.filter((v) => v.id !== l.id)
													.map((v) => (
														<label className="author-check" key={v.id}>
															<input
																type="checkbox"
																disabled={
																	all.indexOf(v) > all.indexOf(l) &&
																	!l.prerequisites.includes(v.id)
																}
																checked={l.prerequisites.includes(v.id)}
																onChange={(e) =>
																	setLesson({
																		...l,
																		prerequisites: e.target.checked
																			? [...l.prerequisites, v.id]
																			: l.prerequisites.filter(
																					(id) => id !== v.id,
																				),
																	})
																}
															/>
															{v.title}
														</label>
													))}
											</fieldset>
										)}
										<Group
											kind="resource"
											rows={l.resources}
											create={resource}
											update={(resources) => setLesson({ ...l, resources })}
										>
											{(r, save) => (
												<>
													<div className="author-grid">
														{(["creator", "reviewed", "section"] as const).map(
															(k) => (
																<label key={k}>
																	{t(k)}
																	<input
																		type={k === "reviewed" ? "date" : "text"}
																		value={r[k]}
																		onChange={(e) =>
																			save({ ...r, [k]: e.target.value })
																		}
																	/>
																</label>
															),
														)}
														<label>
															{t("duration")}
															<input
																type="number"
																min={0}
																value={r.duration}
																onChange={(e) =>
																	save({
																		...r,
																		duration: Number(e.target.value),
																	})
																}
															/>
														</label>
													</div>
													<label className="author-check">
														<input
															type="checkbox"
															checked={r.required}
															onChange={(e) =>
																save({ ...r, required: e.target.checked })
															}
														/>
														{t("required")}
													</label>
													<label>
														{t("file")}
														<input
															value={r.file ?? ""}
															disabled={!!r.url || !!r.text}
															onChange={(e) =>
																save({
																	...r,
																	file: e.target.value.trim() || undefined,
																	url: undefined,
																})
															}
														/>
													</label>
													<label>
														{t("url")}
														<input
															type="url"
															placeholder="https://"
															value={r.url ?? ""}
															disabled={!!r.text || !!r.file}
															onChange={(e) =>
																save({ ...r, url: e.target.value || undefined })
															}
														/>
													</label>
													<label>
														{t("text")}
														<textarea
															value={r.text ?? ""}
															disabled={!!r.url || !!r.file}
															onChange={(e) =>
																save({
																	...r,
																	text: e.target.value || undefined,
																	url: undefined,
																})
															}
														/>
													</label>
												</>
											)}
										</Group>
									</>
								)}
							</Group>
						)}
					</Group>
				)}
			</Group>
		</section>
	);
}
export function Preview({ body }: { body: ContentBody }) {
	const { t } = useTranslation("content");
	if (body.kind === "policy")
		return (
			<section className="panel flow">
				<h2>{body.title}</h2>
				{(Object.keys(body.weights) as Array<keyof typeof body.weights>).map(
					(k) => (
						<p key={k}>
							{t(k)} · {body.weights[k]}%
						</p>
					),
				)}
				{(
					[
						"teamPercent",
						"pass",
						"defenceMinimum",
						"minimumCompetency",
						"workshops",
					] as const
				).map((k) => (
					<p key={k}>
						{t(k)} · {body[k]}
					</p>
				))}
			</section>
		);
	return (
		<section className="panel flow author-preview">
			<h2>{body.title}</h2>
			{body.courses.map((c) => (
				<div className="flow" key={c.id} id={`edit-${c.id}`} tabIndex={-1}>
					<h3>{c.title}</h3>
					{c.modules.map((m) => (
						<div key={m.id} className="flow">
							<h4>{m.title}</h4>
							{m.lessons.map((l) => (
								<article
									key={l.id}
									id={`edit-${l.id}`}
									tabIndex={-1}
									className="flow"
								>
									<h2>{l.title}</h2>
									<p>{l.objectives}</p>
									<p>{l.instructions}</p>
									{l.resources.map((r) => (
										<div key={r.id}>
											{r.url?.startsWith("https://") ? (
												<a
													href={r.url}
													target="_blank"
													rel="noopener noreferrer"
												>
													{r.title}
												</a>
											) : (
												<p>{r.file ? t("download") : r.text}</p>
											)}
											<small>
												{r.creator} · {r.section}
											</small>
										</div>
									))}
									{(["practice", "evidence", "discussion"] as const).map(
										(k) => (
											<div key={k}>
												<strong>{t(k)}</strong>
												<p>{l[k]}</p>
											</div>
										),
									)}
								</article>
							))}
						</div>
					))}
				</div>
			))}
		</section>
	);
}
