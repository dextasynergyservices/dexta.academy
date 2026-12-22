import { type CohortDetail, watDay } from "@dexta/pkg-contracts";
import { useTranslation } from "react-i18next";
export function Schedule({
	data,
}: {
	data: Pick<CohortDetail, "start" | "end"> & {
		calendar: { day: number; label: string }[];
	};
}) {
	const { t } = useTranslation("cohorts");
	const calendar = [...data.calendar].sort((a, b) => a.day - b.day);
	return (
		<section className="panel flow">
			<h2>{t("events")}</h2>
			<p>
				{data.start} – {data.end} · {t("time")}
			</p>
			{!calendar.length && <p>{t("noEvents")}</p>}
			{calendar.map((event, i) => (
				<div className="co-event" key={event.day + event.label}>
					<strong>{t("day", { number: event.day })}</strong>
					<div>
						{event.label}
						<p>{watDay(data.start, event.day)}</p>
						{event.day === calendar[i - 1]?.day && (
							<small>{t("conflict")}</small>
						)}
					</div>
				</div>
			))}
		</section>
	);
}
