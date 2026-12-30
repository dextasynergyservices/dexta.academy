import { type DefenceCase, defenceQueue } from "@dexta/pkg-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useListWindow } from "../pagination";
import { useRead, useWrite } from "./data";
import { DefenceTime, useSchedule } from "./defence-schedule";
import { Evidence } from "./submission";
import "./teams.css";

export function useDefences(query: {
	after?: string;
	take: number;
	scope?: string;
}) {
	return useRead(
		`defences${JSON.stringify(query)}`,
		(signal) =>
			api.GET("/api/v1/defences", {
				params: { query },
				signal,
				cache: "no-store",
			}),
		defenceQueue,
	);
}
export default function Defence() {
	const { t, i18n } = useTranslation("teams");

	const params = new URLSearchParams(location.hash.slice(1));
	const [scope, filter] = useState(params.get("scope"));
	const pager = useListWindow(scope ?? "");
	const dates = useListWindow(scope ?? "");
	const queue = useDefences({ ...pager.query, scope: scope ?? undefined });
	const schedule = useSchedule({ ...dates.query, scope: scope ?? undefined });
	const target = params.get("case");
	const selected = params.get("team");
	const sessions = dates
		.rows(schedule.data)
		?.filter((x) => !scope || x.scopes.includes(scope));
	const rows = pager
		.rows(queue.data)
		?.filter((x) => !scope || x.scope === scope);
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
					<h2>{t("upcomingSessions")}</h2>
					<button
						type="button"
						className="tm-link"
						onClick={() => {
							queue.reload();
							schedule.reload();
						}}
					>
						{t("refresh")}
					</button>
				</div>
				{schedule.state}
				{sessions?.length === 0 && <p>{t("noSessions")}</p>}
				{sessions?.map((session) => {
					const matching = rows?.filter((x) => x.teamId === session.team);
					return (
						<article
							className="tm-bar defence-entry"
							data-selected={selected === session.team}
							key={session.team}
						>
							<div>
								<strong>
									{session.name} · {session.project}
								</strong>
								<small>{session.cohort}</small>
								<DefenceTime at={session.starts} />
							</div>
							{matching?.length ? (
								<button
									type="button"
									className="staff-action"
									onClick={() =>
										document
											.getElementById(`contribution-${matching[0]?.id}`)
											?.focus()
									}
								>
									{t("openEvidence")}
								</button>
							) : (
								rows && <small>{t("noSubmission")}</small>
							)}
						</article>
					);
				})}
				{dates.controls(schedule.data?.map((x) => ({ id: x.team })))}
			</section>
			<section className="panel flow">
				<div className="tm-bar">
					<h2>{t("sessions")}</h2>
					{scope && (
						<button
							className="tm-link"
							type="button"
							onClick={() => filter(null)}
						>
							{t("allDefences")}
						</button>
					)}
				</div>
				{saved && <p role="status">{t("saved")}</p>}
				{queue.state}
				{rows?.length === 0 && <p>{t("none")}</p>}
				{rows?.map((x) => (
					<article
						className="tm-bar defence-entry"
						tabIndex={-1}
						id={`contribution-${x.id}`}
						key={x.id}
						data-selected={target === x.id}
						ref={(node) => {
							if (node && target === x.id && !item)
								node.scrollIntoView({ block: "nearest" });
						}}
					>
						<div>
							<strong>{x.title}</strong>
							<small>
								{x.team} · {x.name}
							</small>
							{x.submitted && (
								<small>
									{t("submittedAt", {
										date: new Intl.DateTimeFormat(i18n.language, {
											dateStyle: "medium",
											timeStyle: "short",
											timeZone: "Africa/Lagos",
										}).format(new Date(x.submitted)),
									})}
								</small>
							)}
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
							<div className="flow">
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
								<button
									type="button"
									className="staff-action"
									onClick={() => select(x)}
								>
									{t("viewDefence")}
								</button>
							</div>
						)}
					</article>
				))}
				{pager.controls(queue.data)}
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
	const weighting =
		item.teamWeight === undefined ? null : (
			<p>
				{t("weighting", {
					team: item.teamWeight,
					individual: 100 - item.teamWeight,
				})}
			</p>
		);
	if (item.capstone !== null)
		return (
			<Dialog
				open
				onOpenChange={(open) => {
					if (!open) close();
				}}
			>
				<DialogContent className="flow tm">
					<DialogTitle>{t("viewDefence")}</DialogTitle>
					<strong>
						{item.name} · {item.team}
					</strong>
					<p>{item.title}</p>
					{weighting}
					<h3>
						{t("shared")} · {item.teamScore}%
					</h3>
					<Evidence value={item.shared} />
					<h3>
						{t("individual")} · {item.individualScore}%
					</h3>
					<Evidence value={item.personal} />
					<strong>
						{t("result")} · {item.capstone}%
					</strong>
					<strong>
						{t("defence")} · {item.defenceScore}%
					</strong>
				</DialogContent>
			</Dialog>
		);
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
					{weighting}
					<section className="panel flow shared-score">
						<h3>{t("teamEvidence")}</h3>
						<Evidence value={item.shared} />
						{item.teamScore === null ? (
							levels("shared")
						) : (
							<strong>
								{t("shared")} · {item.teamScore}
							</strong>
						)}
					</section>
					<section className="panel flow personal-score">
						<h3>{t("individual")}</h3>
						<Evidence value={item.personal} />
						{levels("individual")}
						{levels("understanding")}
					</section>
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
