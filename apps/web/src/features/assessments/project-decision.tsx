import type { ProjectWork, reviewWork } from "@dexta/pkg-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { api } from "@/lib/api";
import { useWrite } from "../teams/data";
import "./project-decision.css";

type Review = ReturnType<typeof reviewWork.parse>[number];
export function Decision({
	item,
	lead,
	done,
}: {
	item: Review;
	lead: boolean;
	done: () => void;
}) {
	const { t } = useTranslation("decisions");
	const write = useWrite(done);
	const [confirm, ask] = useState(false);
	const rec = item.recommendation;
	const params = { path: { id: item.id } };
	return (
		<form
			className="decision-form"
			onChange={() => ask(false)}
			onSubmit={(e) => {
				e.preventDefault();
				if (!confirm) {
					ask(true);
					return;
				}
				const data = new FormData(e.currentTarget);
				const revision = rec?.revision ?? 0;
				const signal = AbortSignal.timeout(12000);
				void write.send(() =>
					lead
						? api.POST("/api/v1/submissions/{id}/publish", {
								params,
								signal,
								body: { revision, reason: String(data.get("reason")) },
							})
						: api.POST("/api/v1/submissions/{id}/recommend", {
								params,
								signal,
								body: {
									revision,
									decision:
										data.get("decision") === "approved"
											? "approved"
											: "rejected",
									levels: data.getAll("level").map(Number),
									feedback: String(data.get("feedback")),
								},
							}),
				);
			}}
		>
			<h3>{t("verdict")}</h3>
			<p>{t(lead ? "publishHint" : "reviewHint")}</p>
			{item.rubric.criteria.map((c, i) => (
				<label key={c.id}>
					{c.title} · {c.weight}%
					<select
						required
						name="level"
						disabled={lead}
						defaultValue={rec?.levels[i] ?? ""}
					>
						<option value="" disabled>
							{t("start")}
						</option>
						{c.anchors.map((a, j) => (
							<option key={c.id + String(j)} value={j}>
								{j} · {a}
							</option>
						))}
					</select>
				</label>
			))}
			{lead && rec ? (
				<>
					<strong>
						{t(rec.decision)} · {t("score")}{" "}
						{rec.score.toLocaleString(undefined, { maximumFractionDigits: 2 })}%
					</strong>
					<p>{rec.feedback}</p>
					<label>
						{t("audit")}
						<textarea name="reason" required minLength={3} maxLength={500} />
					</label>
				</>
			) : (
				<>
					<label>
						{t("verdict")}
						<select name="decision" required defaultValue={rec?.decision ?? ""}>
							<option value="" disabled>
								—
							</option>
							<option value="approved">{t("approved")}</option>
							<option value="rejected">{t("rejected")}</option>
						</select>
					</label>
					<label>
						{t("notes")}
						<textarea
							name="feedback"
							defaultValue={rec?.feedback}
							required
							minLength={3}
							maxLength={3000}
						/>
					</label>
				</>
			)}
			{write.error}
			<button type="submit" className="action" disabled={write.busy}>
				{confirm ? t("confirmReview") : t(lead ? "publication" : "recommend")}
			</button>
			{confirm && (
				<button type="button" disabled={write.busy} onClick={() => ask(false)}>
					{t("back")}
				</button>
			)}
		</form>
	);
}
type Receipt = ProjectWork["history"][number];
export function Comparison({
	history,
	specs,
	access,
}: {
	history: Receipt[];
	specs: Review["specs"];
	access: "mentor" | "lead" | "learner";
}) {
	const { t } = useTranslation("decisions");
	const { t: copy } = useTranslation("content");
	const items = history.filter((x) => x.submitted);
	const [left, set] = useState("");
	const [open, show] = useState(false);
	if (items.length < 2) return null;
	const previous = items.find((x) => x.id === left) ?? items[items.length - 2];
	return (
		<details
			className="decision-form"
			onToggle={(e) => show(e.currentTarget.open)}
		>
			<summary>{t("compare")}</summary>
			{open && (
				<>
					<ChoiceField
						label={t("previous")}
						value={previous.id}
						onChange={(e) => set(e.target.value)}
					>
						{items.slice(0, -1).map((x) => (
							<option key={x.id} value={x.id}>
								{copy("workAttempt", { number: x.attempt })}
							</option>
						))}
					</ChoiceField>
					<div className="decision-grid">
						{[previous, items[items.length - 1]].map((x) => (
							<article key={x.id}>
								<strong>{copy("workAttempt", { number: x.attempt })}</strong>
								{specs.map((spec) => {
									const value = x.items.find(
										(y) => y.position === spec.position,
									);
									if (!value?.value) return null;
									return (
										<div key={spec.position}>
											<small>{copy(`evidence_${spec.type}`)}</small>
											{spec.type === "image" || spec.type === "pdf" ? (
												<Asset
													file={value.value}
													id={x.id}
													image={spec.type === "image"}
													access={access}
												/>
											) : (
												<p>
													{value.value} {value.sha}
												</p>
											)}
										</div>
									);
								})}
								<p>{x.reflection}</p>
								<p>{x.disclosure}</p>
							</article>
						))}
					</div>
				</>
			)}
		</details>
	);
}
function Asset({
	file,
	id,
	image,
	access,
}: {
	file: string;
	id: string;
	image: boolean;
	access: "mentor" | "lead" | "learner";
}) {
	const { t } = useTranslation("decisions");
	const { t: copy } = useTranslation("content");
	const [url, set] = useState("");
	const [error, fail] = useState(false);
	const [busy, wait] = useState(false);
	async function load() {
		wait(true);
		fail(false);
		try {
			const signal = AbortSignal.timeout(10000),
				args = { params: { path: { id } }, body: { file }, signal };
			const r =
				access === "learner"
					? await api.POST("/api/v1/files/{id}/download-url", {
							params: { path: { id: file } },
							signal,
						})
					: access === "mentor"
						? await api.POST("/api/v1/submissions/{id}/file", args)
						: await api.POST("/api/v1/project-publications/{id}/file", args);
			if (!r.data?.url.startsWith("https://")) throw new Error();
			if (image) set(r.data.url);
			else window.location.assign(r.data.url);
		} catch {
			fail(true);
		} finally {
			wait(false);
		}
	}
	return (
		<>
			{url ? (
				<img
					src={url}
					alt={copy("evidence_image")}
					referrerPolicy="no-referrer"
					onError={() => {
						set("");
						fail(true);
					}}
				/>
			) : (
				<button type="button" disabled={busy} onClick={load}>
					{image ? t("preview") : copy("download")}
				</button>
			)}
			{error && <p role="alert">{t("failed")}</p>}
		</>
	);
}
