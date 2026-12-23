import { type DefenceCase, defenceQueue } from "@dexta/pkg-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useRead, useWrite } from "./data";
import { Evidence } from "./submission";
import "./teams.css";
export default function Defence() {
	const { t, i18n } = useTranslation("teams");
	const queue = useRead(
		"defences",
		(signal) => api.GET("/api/v1/defences", { signal }),
		defenceQueue,
	);
	const [item, select] = useState<DefenceCase>();
	const [saved, notify] = useState(false);
	const format = new Intl.NumberFormat(i18n.language, {
		maximumFractionDigits: 2,
	});
	return (
		<section className="flow tm">
			<div>
				<h1>{t("defence")}</h1>
				<p>{t("description")}</p>
			</div>
			<section className="panel flow">
				<div className="tm-bar">
					<h2>{t("sessions")}</h2>
					<button type="button" className="tm-link" onClick={queue.reload}>
						{t("refresh")}
					</button>
				</div>
				{saved && <p role="status">{t("saved")}</p>}
				{queue.state}
				{queue.data?.length === 0 && <p>{t("none")}</p>}
				{queue.data?.map((x) => (
					<article className="tm-bar" key={x.id}>
						<div>
							<strong>{x.title}</strong>
							<small>
								{x.team} · {x.name}
							</small>
						</div>
						{x.capstone === null ? (
							<button
								type="button"
								className="action"
								onClick={() => {
									notify(false);
									select(x);
								}}
							>
								{t("review")}
							</button>
						) : (
							<dl>
								{(
									[
										["shared", x.teamScore],
										["individual", x.individualScore],
										["result", x.capstone],
										["defence", x.defenceScore],
									] as const
								).map(([key, value]) => (
									<div key={key}>
										<dt>{t(key)}</dt>
										<dd>{value === null ? "—" : format.format(value)}</dd>
									</div>
								))}
							</dl>
						)}
					</article>
				))}
			</section>
			{item && (
				<Evaluation
					item={item}
					close={() => {
						select(undefined);
						queue.reload();
					}}
					save={() => {
						notify(true);
						select(undefined);
						queue.reload();
					}}
				/>
			)}
		</section>
	);
}
function Evaluation({
	item,
	close,
	save,
}: {
	item: DefenceCase;
	close: () => void;
	save: () => void;
}) {
	const { t } = useTranslation("teams");
	const write = useWrite(save);
	const rubric = item.rubric;
	function levels(group: "shared" | "individual" | "understanding") {
		return (
			<fieldset>
				<legend>{t(group)}</legend>
				{rubric.criteria.map((c) => (
					<label key={c.id}>
						{c.title} · {c.weight}
						<select defaultValue="" name={group} required>
							<option value="" disabled>
								{t("choose")}
							</option>
							{[0, 1, 2, 3, 4].map((level) => (
								<option key={level} value={level}>
									{level} · {c.anchors[level]}
								</option>
							))}
						</select>
					</label>
				))}
			</fieldset>
		);
	}
	return (
		<Dialog
			open
			onOpenChange={(o) => {
				if (!o) close();
			}}
		>
			<DialogContent>
				<DialogTitle>{t("evaluate")}</DialogTitle>
				<form
					className="flow tm"
					onSubmit={(e) => {
						e.preventDefault();
						const data = new FormData(e.currentTarget);
						const scores = (key: string) => data.getAll(key).map(Number);
						void write.send(() =>
							api.POST("/api/v1/defences/{id}", {
								params: { path: { id: item.id } },
								body: {
									...(item.teamScore === null
										? { team: scores("shared") }
										: {}),
									individual: scores("individual"),
									defence: scores("understanding"),
									rationale: String(data.get("reason")),
								},
								signal: AbortSignal.timeout(12000),
							}),
						);
					}}
				>
					<h3>
						{item.title} · {item.team} · {item.name}
					</h3>
					<small>{rubric.title}</small>
					<Evidence value={item.shared} />
					{item.teamScore === null ? (
						levels("shared")
					) : (
						<strong>
							{t("shared")} · {item.teamScore}
						</strong>
					)}
					<h3>{t("individual")}</h3>
					<Evidence value={item.personal} />
					{levels("individual")}
					{levels("understanding")}
					<label>
						{t("rationale")}
						<textarea name="reason" required minLength={3} maxLength={3000} />
					</label>
					<label className="tm-check">
						<input type="checkbox" required />
						{t("approval")}
					</label>
					<small>{t("reviewHint")}</small>
					{write.error}
					<button type="submit" disabled={write.busy} className="action">
						{t(write.busy ? "saving" : "record")}
					</button>
				</form>
			</DialogContent>
		</Dialog>
	);
}
