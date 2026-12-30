import {
	type AcademicScope,
	type Rubric,
	rubricList,
	rubricVersion,
} from "@dexta/pkg-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { api } from "@/lib/api";

const levels = ["zero", "one", "two", "three", "four"];
const criterion = () => ({
	id: crypto.randomUUID(),
	title: "",
	weight: 100,
	anchors: ["", "", "", "", ""],
});
export function Rubrics({
	s,
	choose,
	selected,
}: {
	s: AcademicScope;
	choose?: (id: string | null) => void;
	selected?: string | null;
}) {
	const { t } = useTranslation("assessments");
	const [list, set] = useState<Rubric[]>([]);
	const [draft, edit] = useState<Rubric>();
	const [error, fail] = useState(false);
	useEffect(() => {
		let live = true;
		api
			.GET("/api/v1/academic-tracks/{id}/rubrics", {
				params: { path: { id: s.scope } },
				cache: "no-store",
			})
			.then((r) => {
				if (live) set(rubricList.parse(r.data));
			})
			.catch(() => {
				if (live) fail(true);
			});
		return () => {
			live = false;
		};
	}, [s.scope]);
	async function save(v: Rubric) {
		try {
			const r = await api.POST("/api/v1/rubrics", { body: v });
			if (!r.data) throw Error();
			set([
				{ ...v, revision: v.revision + 1 },
				...list.filter((x) => x.id !== v.id),
			]);
			edit(undefined);
			fail(false);
		} catch {
			fail(true);
		}
	}
	const b = draft?.body;
	const total = b?.criteria.reduce((n, x) => n + x.weight, 0);
	const patch = (p: Partial<Rubric["body"]>) => {
		if (draft) edit({ ...draft, body: { ...draft.body, ...p } });
	};
	return (
		<div className="flow">
			{error && <p role="alert">{t("conflict")}</p>}
			{choose && (
				<ChoiceField
					label={t("rubric")}
					value={selected ?? ""}
					onChange={(e) => choose(e.target.value || null)}
				>
					<option value="">—</option>
					{list
						.filter((x) => x.publish)
						.map((x) => (
							<option key={x.id} value={x.id}>
								{x.body.title} · v{x.revision}
							</option>
						))}
				</ChoiceField>
			)}
			<details>
				<summary>{t("rubrics")}</summary>
				<div className="flow panel">
					{draft && b ? (
						<>
							<fieldset disabled={draft.publish} className="flow">
								<label>
									{t("title")}
									<input
										value={b.title}
										onChange={(e) => patch({ title: e.target.value })}
									/>
								</label>
								{b.criteria.map((x, i) => {
									const update = (p: Partial<typeof x>) =>
										patch({
											criteria: b.criteria.map((y) =>
												y === x ? { ...y, ...p } : y,
											),
										});
									return (
										<fieldset key={x.id} className="flow">
											<legend>
												{t("criterion")} {i + 1}
											</legend>
											<div className="columns">
												<label>
													{t("criterion")}
													<input
														value={x.title}
														onChange={(e) => update({ title: e.target.value })}
													/>
												</label>
												<label>
													{t("weight")} %
													<input
														type="number"
														min={1}
														max={100}
														value={x.weight}
														onChange={(e) =>
															update({ weight: Number(e.target.value) })
														}
													/>
												</label>
											</div>
											{x.anchors.map((a, j) => (
												<label key={levels[j]}>
													{t("level")} {j}
													<input
														value={a}
														onChange={(e) =>
															update({
																anchors: x.anchors.map((v, k) =>
																	j === k ? e.target.value : v,
																),
															})
														}
													/>
												</label>
											))}
											<button
												type="button"
												onClick={() =>
													patch({ criteria: b.criteria.filter((y) => y !== x) })
												}
											>
												{t("remove")}
											</button>
										</fieldset>
									);
								})}
								<button
									type="button"
									onClick={() =>
										patch({ criteria: [...b.criteria, criterion()] })
									}
								>
									{t("addCriterion")}
								</button>
							</fieldset>
							<strong>{total} / 100%</strong>
							<div className="tools">
								<button type="button" onClick={() => edit(undefined)}>
									{t("back")}
								</button>
								{draft.publish ? (
									<button
										type="button"
										onClick={() =>
											edit({
												...draft,
												id: crypto.randomUUID(),
												revision: 0,
												publish: false,
											})
										}
									>
										{t("clone")}
									</button>
								) : (
									[false, true].map((publish) => (
										<button
											type="button"
											key={String(publish)}
											disabled={
												total !== 100 || !rubricVersion.safeParse(draft).success
											}
											onClick={() => save({ ...draft, publish })}
										>
											{t(publish ? "publish" : "save")}
										</button>
									))
								)}
							</div>
						</>
					) : (
						<>
							<button
								type="button"
								onClick={() =>
									edit({
										scope: s.scope,
										version: s.version,
										id: crypto.randomUUID(),
										publish: false,
										revision: 0,
										body: { title: "", criteria: [criterion()] },
									})
								}
							>
								{t("newRubric")}
							</button>
							{list.map((v) => (
								<button type="button" key={v.id} onClick={() => edit(v)}>
									{v.body.title} · v{v.revision} ·{" "}
									{t(v.publish ? "published" : "draft")}
								</button>
							))}
						</>
					)}
				</div>
			</details>
		</div>
	);
}
