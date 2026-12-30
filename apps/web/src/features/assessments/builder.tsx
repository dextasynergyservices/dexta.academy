import {
	type AcademicScope,
	assessmentList,
	assessmentWrite,
	type Definition,
	type Item,
	objective,
	question,
	validDefinition,
} from "@dexta/pkg-contracts";
import { ArrowUp, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { api } from "@/lib/api";
import { Question, Scope } from "./common";
import { Rubrics } from "./rubrics";

const blank = (): Item => ({
	id: crypto.randomUUID(),
	prompt: "",
	type: "single",
	choices: ["", ""],
	skill: "",
	points: 1,
});
function create(s: AcademicScope): Definition {
	const date = (days: number) =>
		new Date(Date.now() + days * 86400000).toISOString();
	return {
		scope: s.scope,
		version: s.version,
		id: crypto.randomUUID(),
		revision: 0,
		keys: [],
		publish: false,
		body: {
			title: "",
			kind: "knowledge",
			lesson: null,
			instructions: "",
			questions: [blank()],
			randomize: false,
			rubric: null,
			ai: "guided",
			visibility: "on-review",
			reveal: "never",
			minutes: null,
			attempts: 1,
			opens: date(0),
			due: date(1),
			closes: date(1),
		},
	};
}
export default function Builder({ children }: { children: React.ReactNode }) {
	const { t } = useTranslation("assessments");
	const [tests, switchTo] = useState(location.hash === "#assessments");
	const [visited, visit] = useState(tests);
	function choose(show: boolean) {
		switchTo(show);
		if (show) visit(true);
		history.replaceState(
			history.state,
			"",
			location.pathname + location.search + (show ? "#assessments" : ""),
		);
	}
	return (
		<div className="flow">
			<div hidden={tests}>{children}</div>
			<div className="academic">
				<div className="tools">
					<button
						type="button"
						aria-pressed={!tests}
						onClick={() => choose(false)}
					>
						{t("curriculum")}
					</button>
					<button
						type="button"
						aria-pressed={tests}
						onClick={() => choose(true)}
					>
						{t("catalogue")}
					</button>
				</div>
			</div>
			{visited && (
				<div hidden={!tests}>
					<Scope authors>{(s) => <Catalogue s={s} />}</Scope>
				</div>
			)}
		</div>
	);
}
export function Catalogue({ s }: { s: AcademicScope }) {
	const { t } = useTranslation("assessments");
	const [items, set] = useState<Definition[]>([]);
	const [v, edit] = useState<Definition>();
	const [mode, toggle] = useState<"edit" | "preview" | "keys">("edit");
	const [error, fail] = useState(false);
	const [saving, busy] = useState(false);
	const [answers, answer] = useState<Record<string, string>>({});
	useEffect(() => {
		let active = true;
		api
			.GET("/api/v1/academic-tracks/{id}/assessments", {
				params: { path: { id: s.scope } },
				cache: "no-store",
			})
			.then((r) => {
				if (active) set(assessmentList.parse(r.data));
			})
			.catch(() => {
				if (active) fail(true);
			});
		return () => {
			active = false;
		};
	}, [s.scope]);
	const open = (next?: Definition) => {
		edit(next);
		toggle(next?.publish ? "preview" : "edit");
		answer({});
		fail(false);
	};
	if (!v)
		return (
			<section className="flow">
				<Rubrics s={s} />
				<div className="between">
					<h2>{t("catalogue")}</h2>
					<button type="button" onClick={() => open(create(s))}>
						<Plus size={18} />
						{t("new")}
					</button>
				</div>
				{error && <p role="alert">{t("error")}</p>}
				<div className="dashboard-list">
					{items.map((x) => (
						<button
							type="button"
							key={x.id}
							className="dashboard-item"
							onClick={() => open(x)}
						>
							<span>v{x.revision}</span>
							<span>
								{x.body.title}
								<small>{t(x.publish ? "published" : "draft")}</small>
							</span>
							<ChevronRight size={16} />
						</button>
					))}
					{!items.length && <p>{t("empty")}</p>}
				</div>
			</section>
		);
	const b = v.body;
	const patch = (p: Partial<typeof b>) => edit({ ...v, body: { ...b, ...p } });
	const update = (q: Item, p: Partial<Item>) => {
		const next = { ...q, ...p };
		if (!objective(next)) next.choices = [];
		else if (!next.choices.length) next.choices = ["", ""];
		edit({
			...v,
			body: { ...b, questions: b.questions.map((x) => (x === q ? next : x)) },
			keys: p.choices || p.type ? v.keys.filter((x) => x.id !== q.id) : v.keys,
		});
	};
	const valid = assessmentWrite.safeParse(v).success && validDefinition(v);
	async function save(d: Definition) {
		busy(true);
		fail(false);
		try {
			const r = await api.POST("/api/v1/assessments", { body: d });
			if (!r.data) throw Error();
			set([
				{ ...d, revision: r.data.revision },
				...items.filter((x) => x.id !== d.id),
			]);
			open();
		} catch {
			fail(true);
		} finally {
			busy(false);
		}
	}
	return (
		<div className="flow">
			<div className="tools">
				<button type="button" className="quiet" onClick={() => open()}>
					{t("back")}
				</button>
				{(["edit", "preview", "keys"] as const).map((m) => (
					<button
						type="button"
						key={m}
						aria-pressed={mode === m}
						disabled={m === "edit" && v.publish}
						onClick={() => toggle(m)}
					>
						{t(m)}
					</button>
				))}
				{v.publish && (
					<button
						type="button"
						onClick={() =>
							open({
								...v,
								id: crypto.randomUUID(),
								revision: 0,
								publish: false,
							})
						}
					>
						{t("clone")}
					</button>
				)}
			</div>
			<p>
				{t("hidden")} · v{v.revision}
			</p>
			{mode === "preview" ? (
				<article className="panel flow">
					<h2>{b.title}</h2>
					<p>{b.instructions}</p>
					{b.questions.map((q, i) => (
						<Question
							key={q.id}
							q={q}
							index={i}
							value={answers[q.id] ?? ""}
							change={(a) => answer({ ...answers, [q.id]: a })}
						/>
					))}
				</article>
			) : mode === "keys" ? (
				<fieldset disabled={v.publish} className="panel flow">
					{b.questions.filter(objective).map((q) => (
						<fieldset key={q.id}>
							<legend>{q.prompt}</legend>
							{Array.from(q.choices.entries()).map(([i, choice]) => {
								const correct =
									v.keys.find((k) => k.id === q.id)?.correct ?? [];
								return (
									<label className="option" key={i}>
										<input
											type={q.type === "single" ? "radio" : "checkbox"}
											name={q.id}
											checked={correct.includes(i)}
											onChange={(e) =>
												edit({
													...v,
													keys: [
														...v.keys.filter((k) => k.id !== q.id),
														{
															id: q.id,
															correct:
																q.type === "single"
																	? [i]
																	: e.target.checked
																		? [...correct, i]
																		: correct.filter((j) => j !== i),
														},
													],
												})
											}
										/>
										{choice}
									</label>
								);
							})}
						</fieldset>
					))}
				</fieldset>
			) : (
				<>
					<section className="panel flow">
						<Rubrics
							s={s}
							selected={b.rubric}
							choose={(rubric) => patch({ rubric })}
						/>
						<label>
							{t("title")}
							<input
								value={b.title}
								onChange={(e) => patch({ title: e.target.value })}
							/>
						</label>
						<label>
							{t("instructions")}
							<textarea
								value={b.instructions}
								onChange={(e) => patch({ instructions: e.target.value })}
							/>
						</label>
						<div className="columns">
							<ChoiceField
								label={t("lesson")}
								value={b.lesson ?? ""}
								onChange={(e) => patch({ lesson: e.target.value || null })}
							>
								<option value="">{t("standalone")}</option>
								{s.lessons.map((l) => (
									<option value={l.id} key={l.id}>
										{l.title}
									</option>
								))}
							</ChoiceField>
							{(["kind", "ai", "visibility"] as const).map((k) => (
								<label key={k}>
									{t(k)}
									<select
										value={b[k]}
										onChange={(e) => patch({ [k]: e.target.value })}
									>
										{assessmentWrite.shape.body.shape[k].options.map((x) => (
											<option key={x} value={x}>
												{t(x)}
											</option>
										))}
									</select>
								</label>
							))}
							{(["opens", "due", "closes"] as const).map((k) => (
								<label key={k}>
									{t(k)} (UTC)
									<input
										type="datetime-local"
										value={b[k].slice(0, 16)}
										onChange={(e) => {
											if (e.target.value)
												patch({
													[k]: new Date(`${e.target.value}Z`).toISOString(),
												});
										}}
									/>
								</label>
							))}
							{(["attempts", "minutes"] as const).map((k) => (
								<label key={k}>
									{t(k)}
									<input
										type="number"
										min={1}
										value={b[k] ?? ""}
										onChange={(e) =>
											patch({ [k]: Number(e.target.value) || null })
										}
									/>
								</label>
							))}
							<label className="option">
								<input
									type="checkbox"
									checked={b.randomize}
									onChange={(e) => patch({ randomize: e.target.checked })}
								/>
								{t("randomize")}
							</label>
						</div>
					</section>
					{b.questions.map((q, i) => (
						<article className="panel flow" key={q.id}>
							<div className="tools">
								<strong>{i + 1}</strong>
								<select
									aria-label={t("type")}
									value={q.type}
									onChange={(e) =>
										update(q, {
											type: question.shape.type.parse(e.target.value),
										})
									}
								>
									{question.shape.type.options.map((x) => (
										<option key={x} value={x}>
											{t(x)}
										</option>
									))}
								</select>
								<button
									type="button"
									aria-label={t("up")}
									disabled={!i}
									onClick={() => {
										const a = [...b.questions];
										a.splice(i, 1);
										a.splice(i - 1, 0, q);
										patch({ questions: a });
									}}
								>
									<ArrowUp size={16} />
								</button>
								<button
									type="button"
									aria-label={t("remove")}
									onClick={() =>
										edit({
											...v,
											body: {
												...b,
												questions: b.questions.filter((x) => x !== q),
											},
											keys: v.keys.filter((k) => k.id !== q.id),
										})
									}
								>
									<Trash2 size={16} />
								</button>
							</div>
							<label>
								{t("prompt")}
								<textarea
									value={q.prompt}
									onChange={(e) => update(q, { prompt: e.target.value })}
								/>
							</label>
							<div className="columns">
								<label>
									{t("skill")}
									<input
										value={q.skill}
										onChange={(e) => update(q, { skill: e.target.value })}
									/>
								</label>
								<label>
									{t("points")}
									<input
										type="number"
										min={1}
										value={q.points}
										onChange={(e) =>
											update(q, { points: Number(e.target.value) })
										}
									/>
								</label>
							</div>
							{objective(q) && (
								<label>
									{t("choices")}
									<textarea
										value={q.choices.join("\n")}
										onChange={(e) =>
											update(q, { choices: e.target.value.split("\n") })
										}
									/>
								</label>
							)}
						</article>
					))}
					<div className="tools">
						<button
							type="button"
							onClick={() => patch({ questions: [...b.questions, blank()] })}
						>
							{t("add")}
						</button>
						<ChoiceField
							label={t("reuse")}
							hideLabel
							value=""
							onChange={(e) => {
								const q = items
									.flatMap((x) => x.body.questions)
									.find((x) => x.id === e.target.value);
								if (q)
									patch({
										questions: [
											...b.questions,
											{ ...q, id: crypto.randomUUID() },
										],
									});
							}}
						>
							<option value="">{t("reuse")}</option>
							{items.map((x) =>
								x.body.questions.map((q) => (
									<option key={x.id + q.id} value={q.id}>
										{q.prompt}
									</option>
								)),
							)}
						</ChoiceField>
					</div>
				</>
			)}
			{error && <p role="alert">{t("conflict")}</p>}
			{!v.publish && (
				<>
					<p role="status">{t(valid ? "ready" : "invalid")}</p>
					<div className="tools">
						<button
							type="button"
							disabled={!valid || saving}
							onClick={() => save(v)}
						>
							{t("save")}
						</button>
						<button
							type="button"
							disabled={!valid || saving || mode !== "preview"}
							onClick={() => save({ ...v, publish: true })}
						>
							{t("publish")}
						</button>
					</div>
				</>
			)}
		</div>
	);
}
