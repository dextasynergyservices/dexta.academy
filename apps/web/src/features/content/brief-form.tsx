import {
	evidenceTypes,
	type ProjectPage,
	type ProjectVersion,
} from "@dexta/pkg-contracts";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
export type Editing = {
	id: string;
	original?: ProjectVersion;
	clone?: boolean;
};
export function BriefForm({
	page,
	editing,
	busy,
	onEdit,
	save,
}: {
	page: ProjectPage;
	editing: Editing;
	busy: boolean;
	onEdit: () => void;
	save: (value: unknown) => void;
}) {
	const { t } = useTranslation("content");
	const b = editing.original?.body;
	const locked = !!b && !editing.clone && editing.original?.state !== "draft";
	const [items, setItems] = useState(
		() => b?.deliverables.map((_, i) => String(i)) ?? ["0"],
	);
	return (
		<form
			className="flow"
			onChange={onEdit}
			onSubmit={(event) => {
				event.preventDefault();
				if (locked) return;
				const data = new FormData(event.currentTarget);
				const get = (key: string) => String(data.get(key) ?? "");
				save({
					title: get("title"),
					scenario: get("scenario"),
					objectives: get("objectives"),
					criteria: get("criteria"),
					tracks: data.getAll("tracks"),
					rubric: get("rubric"),
					ai: get("ai"),
					milestones: get("milestones")
						.split("\n")
						.map((v) => v.trim())
						.filter(Boolean),
					deliverables: items.map((key) => ({
						type: get(`${key}type`),
						owner: get(`${key}owner`),
						track: get(`${key}track`) || null,
						required: data.has(`${key}required`),
						instructions: get(`${key}instructions`),
						dueRule: get(`${key}due`),
					})),
				});
			}}
		>
			<fieldset className="flow" disabled={locked || busy}>
				<label>
					{t("name")}
					<input
						name="title"
						required
						maxLength={160}
						defaultValue={b?.title}
					/>
				</label>
				<div className="author-grid">
					{(["scenario", "objectives", "criteria"] as const).map((field) => (
						<label key={field}>
							{t(`brief_${field}`)}
							<textarea
								name={field}
								required
								maxLength={3000}
								defaultValue={b?.[field]}
							/>
						</label>
					))}
				</div>
				<fieldset>
					<legend>{t("briefTracks")}</legend>
					<div className="cat-actions">
						{page.tracks.map((track) => (
							<label className="author-check" key={track.id}>
								<input
									type="checkbox"
									name="tracks"
									value={track.id}
									defaultChecked={b?.tracks.includes(track.id)}
								/>
								{track.title}
							</label>
						))}
					</div>
				</fieldset>
				<div className="author-grid">
					<ChoiceField
						label={t("briefRubric")}
						name="rubric"
						required
						defaultValue={b?.rubric ?? ""}
					>
						<option value="">{t("select")}</option>
						{page.rubrics.map((r) => (
							<option key={r.id} value={r.id}>
								{r.title} · {r.cohort} ·{" "}
								{page.tracks.find((track) => track.id === r.track)?.title}
							</option>
						))}
					</ChoiceField>
					<label>
						{t("briefAI")}
						<select name="ai" required defaultValue={b?.ai ?? ""}>
							<option value="">{t("select")}</option>
							{(["assisted", "guided", "independent"] as const).map((v) => (
								<option key={v} value={v}>
									{t(`brief_${v}`)}
								</option>
							))}
						</select>
					</label>
				</div>
				<label>
					{t("briefSteps")}
					<textarea name="milestones" defaultValue={b?.milestones.join("\n")} />
				</label>
				<h2>{t("briefItems")}</h2>
				{items.map((key, i) => {
					const d = b?.deliverables[Number(key)];
					return (
						<div className="author-item flow" key={key}>
							<div className="cat-head">
								<strong>
									{t("briefItem")} {i + 1}
								</strong>
								{!locked && items.length > 1 && (
									<button
										type="button"
										aria-label={`${t("briefRemove")} ${i + 1}`}
										onClick={() => {
											setItems(items.filter((k) => k !== key));
											onEdit();
										}}
									>
										<Trash2 size={17} />
									</button>
								)}
							</div>
							<div className="author-grid">
								<label>
									{t("briefType")}
									<select
										name={`${key}type`}
										required
										defaultValue={d?.type ?? ""}
									>
										<option value="">{t("select")}</option>
										{evidenceTypes.map((type) => (
											<option key={type} value={type}>
												{t(`evidence_${type}`)}
											</option>
										))}
									</select>
								</label>
								<label>
									{t("briefOwner")}
									<select name={`${key}owner`} defaultValue={d?.owner}>
										<option value="individual">{t("briefIndividual")}</option>
										<option value="team">{t("briefTeam")}</option>
									</select>
								</label>
								<ChoiceField
									label={t("track")}
									name={`${key}track`}
									defaultValue={d?.track ?? ""}
								>
									<option value="">{t("briefAll")}</option>
									{page.tracks.map((track) => (
										<option key={track.id} value={track.id}>
											{track.title}
										</option>
									))}
								</ChoiceField>
							</div>
							<label>
								{t("briefInstructions")}
								<textarea
									name={`${key}instructions`}
									required
									maxLength={3000}
									defaultValue={d?.instructions}
								/>
							</label>
							<label>
								{t("briefDue")}
								<input
									name={`${key}due`}
									required
									maxLength={160}
									defaultValue={d?.dueRule}
								/>
							</label>
							<label className="author-check">
								<input
									type="checkbox"
									name={`${key}required`}
									defaultChecked={d?.required ?? true}
								/>
								{t("briefRequired")}
							</label>
						</div>
					);
				})}
				{!locked && (
					<div className="cat-actions">
						{items.length < 40 && (
							<button
								type="button"
								onClick={() => {
									setItems([...items, crypto.randomUUID()]);
									onEdit();
								}}
							>
								<Plus size={16} />
								{t("briefAdd")}
							</button>
						)}
						<button className="action" type="submit">
							{t("save")}
						</button>
					</div>
				)}
			</fieldset>
		</form>
	);
}
