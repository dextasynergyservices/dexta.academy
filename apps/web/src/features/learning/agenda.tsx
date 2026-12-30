import { CalendarDays, ClipboardCheck, CodeXml } from "lucide-react";
import { useTranslation } from "react-i18next";
import { dateKey, displayDate, plusDays } from "./month";

type Entry = {
	id: string;
	title: string;
	date: string;
	context: string;
	type: "inPerson" | "task" | "assessment" | "event";
	open?: (() => void) | undefined;
};

export function Agenda({ entries }: { entries: Entry[] }) {
	const { t, i18n } = useTranslation("shell");
	const { t: learning } = useTranslation("learning");
	const today = dateKey(Date.now());
	const end = plusDays(today, 7);
	const sorted = entries
		.filter((e) => dateKey(e.date) >= today)
		.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
	return (
		<div className="desk flow staff-agenda">
			<div className="desk-heading flow">
				<h1>{t("calendar")}</h1>
				<p>{t("agendaIntro")}</p>
				<strong>
					{learning("weekSummary", {
						count: sorted.filter((e) => dateKey(e.date) < end).length,
					})}
				</strong>
			</div>
			{[true, false].map((week) => {
				const rows = sorted.filter((e) => dateKey(e.date) < end === week);
				if (!week && !rows.length) return null;
				return (
					<section key={String(week)} className="dashboard-block">
						<h2>{t(week ? "thisWeek" : "laterDates")}</h2>
						<div className="dashboard-list">
							{!rows.length && <p>{t("quietWeek")}</p>}
							{rows.map((e) => {
								const Icon =
									e.type === "task"
										? CodeXml
										: e.type === "assessment"
											? ClipboardCheck
											: CalendarDays;
								const stamp = displayDate(
									e.date,
									i18n.language,
									e.date.length === 10
										? { weekday: "long", day: "numeric", month: "short" }
										: {
												day: "numeric",
												month: "short",
												hour: "numeric",
												minute: "2-digit",
												timeZoneName: "short",
											},
								);
								const content = (
									<>
										<span className="item-symbol" data-event={e.type}>
											<Icon size={18} />
										</span>
										<span className="item-copy">
											<strong>{e.title}</strong>
											<small>
												<time dateTime={e.date}>{stamp}</time> · {e.context}
											</small>
										</span>
										<span className="list-pill">
											{e.type === "event" ? learning("event") : t(e.type)}
										</span>
									</>
								);
								return e.open ? (
									<button
										type="button"
										className="dashboard-item"
										key={e.id}
										onClick={e.open}
									>
										{content}
									</button>
								) : (
									<div className="dashboard-item agenda-static" key={e.id}>
										{content}
									</div>
								);
							})}
						</div>
					</section>
				);
			})}
		</div>
	);
}
