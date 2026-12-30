import { reportPage, type staffList } from "@dexta/pkg-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { api } from "@/lib/api";
import { useRead } from "../teams/data";

type Track = ReturnType<typeof staffList.parse>["scopes"][number];
export function CohortComparison({
	tracks,
	scope,
	choose,
}: {
	tracks: Track[];
	scope: string;
	choose: (id: string) => void;
}) {
	const { t } = useTranslation("assessments");
	const [id, set] = useState("");
	const selected = tracks.find((x) => x.id === scope);
	const other = tracks.find((x) => x.id === id && x.id !== scope);
	if (!selected || tracks.length < 2) return null;
	return (
		<details
			className="panel scope-comparison"
			onToggle={(e) => {
				if (!e.currentTarget.open) set("");
			}}
		>
			<summary>{t("compareCohorts")}</summary>
			<p>{t("fullScope")}</p>
			<ChoiceField
				label={t("comparisonTrack")}
				value={id}
				onChange={(e) => set(e.target.value)}
			>
				<option value="">{t("comparisonTrack")}</option>
				{tracks
					.filter((x) => x.id !== scope)
					.map((x) => (
						<option key={x.id} value={x.id}>
							{x.name}
						</option>
					))}
			</ChoiceField>
			{other && (
				<div className="pair-grid">
					{[selected, other].map((track) => (
						<Totals
							key={track.id}
							track={track}
							jump={track === other ? () => choose(track.id) : undefined}
						/>
					))}
				</div>
			)}
		</details>
	);
}
function Totals({ track, jump }: { track: Track; jump?: () => void }) {
	const { t, i18n } = useTranslation("assessments");
	const { data: d, state } = useRead(
		track.id,
		(signal) =>
			api.GET("/api/v1/cohorts/{id}/dashboard", {
				params: {
					path: { id: track.cohortId },
					query: { scope: track.id, size: "10" },
				},
				cache: "no-store",
				signal,
			}),
		reportPage,
	);
	const percent = (n: number, of: number) =>
		of
			? new Intl.NumberFormat(i18n.language, {
					style: "percent",
					maximumFractionDigits: 1,
				}).format(n / of)
			: "—";
	return (
		<section>
			<h3>{track.name}</h3>
			{state}
			{d && (
				<>
					{[
						[t("activeStudents"), d.active],
						[
							t("releasedProgress"),
							d.measured === d.active ? percent(d.completed, d.required) : "—",
						],
						[t("recordedAttendance"), percent(d.present, d.held)],
						[
							t("assessmentMark"),
							d.assessment === null ? "—" : percent(d.assessment, 100),
						],
						[t("pendingItems"), d.pending],
						...(d.localSupport ? [[t("supportTitle"), d.support]] : []),
					].map(([label, value]) => (
						<div key={label}>
							<small>{label}</small>
							<strong>{value}</strong>
						</div>
					))}
					{jump && (
						<button type="button" className="jump-link" onClick={jump}>
							{t("openReport")} →
						</button>
					)}
				</>
			)}
		</section>
	);
}
