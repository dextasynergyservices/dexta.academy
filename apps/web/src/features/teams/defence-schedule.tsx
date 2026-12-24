import { defenceSessions, type TeamSummary } from "@dexta/pkg-contracts";
import { CalendarClock } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useRead, useWrite } from "./data";

export function useSchedule(query?: {
	after?: string;
	take?: number;
	scope?: string;
}) {
	return useRead(
		`defence-sessions${JSON.stringify(query)}`,
		(signal) =>
			api.GET("/api/v1/defence-sessions", {
				params: { query },
				signal,
				cache: "no-store",
			}),
		defenceSessions,
	);
}
function watInput(at: string) {
	return new Date(Date.parse(at) + 3600000).toISOString().slice(0, 16);
}
export function DefenceTime({ at }: { at: string }) {
	const { i18n } = useTranslation("teams");
	return (
		<time dateTime={at}>
			{new Intl.DateTimeFormat(i18n.language, {
				dateStyle: "medium",
				timeStyle: "short",
				timeZone: "Africa/Lagos",
			}).format(new Date(at))}{" "}
			WAT
		</time>
	);
}
export function TeamAppointment({
	team,
	edit,
}: {
	team: TeamSummary;
	edit?: () => void;
}) {
	const { t } = useTranslation("teams");
	const at = team.defenceAt;
	if (!at && !edit) return null;
	return (
		<div className="appointment">
			<CalendarClock size={20} aria-hidden="true" />
			<div>
				<strong>{t("defence")}</strong>
				<small>{at ? <DefenceTime at={at} /> : t("unscheduled")}</small>
			</div>
			{edit && (!at || Date.parse(at) > Date.now()) && (
				<button className="tm-link" type="button" onClick={edit}>
					{t(at ? "editSession" : "bookSession")}
				</button>
			)}
		</div>
	);
}
export function ScheduleDialog({
	team,
	close,
	saved,
}: {
	team: TeamSummary;
	close: () => void;
	saved: () => void;
}) {
	const { t } = useTranslation("teams");
	const writer = useWrite(saved);
	const [cancel, choose] = useState(false);
	const [starts, set] = useState(
		team.defenceAt ? watInput(team.defenceAt) : "",
	);
	const [reason, explain] = useState("");
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !writer.busy) close();
			}}
		>
			<DialogContent className="tm flow">
				<DialogTitle>
					{t(
						cancel
							? "cancelSession"
							: team.defenceAt
								? "editSession"
								: "bookSession",
					)}
				</DialogTitle>
				<strong>
					{team.name} · {team.cohortName}
				</strong>
				<p>{team.title}</p>
				{team.defenceAt && <DefenceTime at={team.defenceAt} />}
				<form
					className="flow"
					onSubmit={(e) => {
						e.preventDefault();
						void writer.send(() =>
							api.PATCH("/api/v1/teams/{id}/defence", {
								params: { path: { id: team.id } },
								body: {
									revision: team.defenceRevision ?? 0,
									starts: cancel
										? null
										: new Date(`${starts}+01:00`).toISOString(),
									reason: reason.trim(),
								},
							}),
						);
					}}
				>
					{!cancel && (
						<label>
							{t("sessionTime")}
							<input
								type="datetime-local"
								required
								min={watInput(new Date(Date.now() + 60000).toISOString())}
								value={starts}
								onChange={(e) => set(e.target.value)}
							/>
						</label>
					)}
					<label>
						{t("sessionReason")}
						<textarea
							required
							minLength={3}
							maxLength={500}
							value={reason}
							onChange={(e) => explain(e.target.value)}
						/>
					</label>
					{writer.error}
					<div className="tm-bar">
						{team.defenceAt && (
							<button
								className="tm-link"
								type="button"
								disabled={writer.busy}
								onClick={() => choose(!cancel)}
							>
								{t(cancel ? "keepSession" : "cancelSession")}
							</button>
						)}
						<button
							className="action"
							type="submit"
							disabled={
								writer.busy ||
								reason.trim().length < 3 ||
								(!cancel &&
									(!starts ||
										(team.defenceAt != null &&
											starts === watInput(team.defenceAt))))
							}
						>
							{t(cancel ? "confirmCancellation" : "saveSession")}
						</button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
