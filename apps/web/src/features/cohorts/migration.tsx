import {
	type CohortDetail,
	cohortDetail,
	migrationPreview,
} from "@dexta/pkg-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
export default function Migration({
	item,
	offer,
	source,
	onSave,
}: {
	item: CohortDetail;
	offer: CohortDetail["offerings"][number];
	source: string;
	onSave: (next: CohortDetail) => void;
}) {
	const { t } = useTranslation("cohorts");
	const [versions, list] = useState<{ id: string; version: number }[]>();
	const [preview, show] = useState<ReturnType<typeof migrationPreview.parse>>();
	const [target, choose] = useState("");
	const [matches, mapLessons] = useState<Record<string, string>>({});
	const assigned = new Set(Object.values(matches).filter(Boolean));
	const historical = preview?.source.filter((l) => !matches[l.id]) ?? [];
	const uncredited = preview?.target.filter((l) => !assigned.has(l.id)) ?? [];
	const [saving, busy] = useState(false);
	const [error, fail] = useState(false);
	const [key, renew] = useState(() => crypto.randomUUID());
	const payload = {
		scope: offer.scope,
		source,
		target,
		revision: item.revision,
	};
	async function run(step: "open" | "preview" | "commit", form?: FormData) {
		busy(true);
		fail(false);
		try {
			if (step === "open") {
				const { data } = await api.GET("/api/v1/programs/{id}/offerings", {
					params: { path: { id: item.programId } },
				});
				if (!data) throw Error();
				list(
					data.tracks
						.find((track) => track.id === offer.trackId)
						?.versions.filter(
							(v) => v.kind === "curriculum" && v.id !== source,
						) ?? [],
				);
			} else if (step === "preview") {
				const r = await api.POST("/api/v1/migrations/preview", {
					body: payload,
				});
				show(migrationPreview.parse(r.data));
				mapLessons({});
				renew(crypto.randomUUID());
			} else if (preview && form) {
				const mapping = preview.source.flatMap((l) =>
					form.get(l.id) ? [{ from: l.id, to: String(form.get(l.id)) }] : [],
				);
				const r = await api.POST("/api/v1/migrations/commit", {
					body: {
						...payload,
						mapping,
						idempotencyKey: key,
						digest: preview.digest,
						reason: String(form.get("reason")),
					},
				});
				if (!r.data) throw Error();
				const updated = await api.GET("/api/v1/cohorts/{id}", {
					params: { path: { id: item.id } },
				});
				onSave(cohortDetail.parse(updated.data));
				list(undefined);
				show(undefined);
				choose("");
			}
		} catch {
			fail(true);
		} finally {
			busy(false);
		}
	}
	return (
		<>
			<button
				type="button"
				className="action"
				disabled={saving}
				onClick={() => void run("open")}
			>
				{t("migrate")}
			</button>
			{error && !versions && <p role="alert">{t("error")}</p>}
			{versions && (
				<Dialog
					open
					onOpenChange={(v) => {
						if (!v && !saving) {
							list(undefined);
							show(undefined);
							choose("");
							fail(false);
						}
					}}
				>
					<DialogContent mobileEditor className="version-migration">
						<DialogTitle>
							{t("migrate")} · {offer.name}
						</DialogTitle>
						<p>
							{item.name} · {t("curriculum")} v{offer.curriculumVersion}
						</p>
						<div className="flow">
							<ChoiceField
								label={t("target")}
								value={target}
								disabled={saving}
								onChange={(e) => {
									choose(e.target.value);
									show(undefined);
								}}
							>
								<option value="">
									{t(versions.length ? "select" : "none")}
								</option>
								{versions.map((v) => (
									<option key={v.id} value={v.id}>
										v{v.version}
									</option>
								))}
							</ChoiceField>
							{!preview ? (
								<button
									className="action"
									type="button"
									disabled={!target || saving}
									onClick={() => void run("preview")}
								>
									{t("preview")}
								</button>
							) : (
								<form
									className="flow"
									onSubmit={(e) => {
										e.preventDefault();
										void run("commit", new FormData(e.currentTarget));
									}}
								>
									<p>
										{t("impact", {
											learners: preview.learners,
											progress: preview.progress,
											attempts: preview.attempts,
											releases: preview.releases,
										})}
									</p>
									<p>
										{t("target")} ·{" "}
										{preview.target.map((l) => l.title).join(", ")}
									</p>
									<p>{t("mapping")}</p>
									{preview.source.map((l) => (
										<ChoiceField
											key={l.id}
											label={l.title}
											name={l.id}
											value={matches[l.id] ?? ""}
											onChange={(e) =>
												mapLessons({ ...matches, [l.id]: e.target.value })
											}
										>
											<option value="">{t("skip")}</option>
											{preview.target.map((v) => (
												<option
													key={v.id}
													value={v.id}
													disabled={
														assigned.has(v.id) && matches[l.id] !== v.id
													}
												>
													{v.title}
												</option>
											))}
										</ChoiceField>
									))}
									<div className="migration-summary" aria-live="polite">
										{(
											[
												{ key: "historical", lessons: historical },
												{ key: "uncredited", lessons: uncredited },
											] as const
										).map(({ key, lessons }) => (
											<section key={key}>
												<strong>
													{t(key)} · {lessons.length}
												</strong>
												{lessons.length > 0 && (
													<ul>
														{lessons.map((l) => (
															<li key={l.id}>{l.title}</li>
														))}
													</ul>
												)}
											</section>
										))}
									</div>
									<label>
										{t("reason")}
										<textarea
											required
											name="reason"
											minLength={3}
											maxLength={500}
										/>
									</label>
									<button type="submit" disabled={saving} className="action">
										{t("confirm")}
									</button>
								</form>
							)}
							{error && <p role="alert">{t("error")}</p>}
						</div>
					</DialogContent>
				</Dialog>
			)}
		</>
	);
}
