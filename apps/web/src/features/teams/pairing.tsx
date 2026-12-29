import {
	type TeamCandidates,
	type TeamRoster,
	type TeamSummary,
	teamCandidates,
	teamPlan,
} from "@dexta/pkg-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useLocalPage } from "../pagination";
import { useRead, useWrite } from "./data";

export function Pairing({
	team,
	close,
	save,
}: {
	team?: TeamSummary;
	close: () => void;
	save: () => void;
}) {
	const { t } = useTranslation("teams");
	const [id] = useState(() => team?.id ?? crypto.randomUUID());
	const [cohort, pick] = useState(team?.cohort ?? "");
	const [version, choose] = useState(team?.version ?? "");
	const [name, set] = useState(team?.name ?? "");
	const plan = useRead(
		team ? "" : "plan",
		(signal) => api.GET("/api/v1/teams/plan", { signal }),
		teamPlan,
	);
	const options = useRead(
		version && cohort + version,
		async (signal) => {
			const learners: TeamCandidates["learners"] = [];
			let after: string | undefined;
			for (;;) {
				const result = await api.GET("/api/v1/teams/options", {
					params: { query: { cohort, version, after, take: 50 } },
					signal,
				});
				if (!result.data) return result;
				const batch = teamCandidates.parse(result.data);
				learners.push(...batch.learners);
				if (batch.learners.length < 50)
					return {
						response: result.response,
						data: {
							...batch,
							learners: learners.sort(
								(a, b) =>
									a.track.localeCompare(b.track) ||
									a.name.localeCompare(b.name),
							),
						},
					};
				const next = batch.learners.at(-1)?.id;
				if (next === after) throw Error();
				after = next;
			}
		},
		teamCandidates,
	);
	const program = plan.data?.cohorts.find((c) => c.id === cohort)?.program;
	return (
		<Dialog
			open
			onOpenChange={(v) => {
				if (!v) close();
			}}
		>
			<DialogContent>
				<DialogTitle>{t(team ? "manage" : "dialog")}</DialogTitle>
				<div className="tm flow">
					{team ? (
						<strong>
							{team.name} · {team.title} · {team.cohortName}
						</strong>
					) : (
						(plan.state ?? (
							<>
								<label>
									{t("name")}
									<input
										maxLength={160}
										value={name}
										onChange={(e) => set(e.target.value)}
									/>
								</label>
								<div className="tm-pair">
									<label>
										{t("cohort")}
										<select
											value={cohort}
											onChange={(e) => {
												pick(e.target.value);
												choose("");
											}}
										>
											<option value="">{t("choose")}</option>
											{plan.data?.cohorts.map((c) => (
												<option key={c.id} value={c.id}>
													{c.name}
												</option>
											))}
										</select>
									</label>
									<label>
										{t("project")}
										<select
											disabled={!cohort}
											value={version}
											onChange={(e) => choose(e.target.value)}
										>
											<option value="">{t("choose")}</option>
											{plan.data?.versions
												.filter((v) => v.program === program)
												.map((v) => (
													<option key={v.id} value={v.id}>
														{v.title} · v{v.version}
													</option>
												))}
										</select>
									</label>
								</div>
							</>
						))
					)}
					{options.state}
					{options.data && (
						<Members
							key={version}
							options={options.data}
							team={team}
							details={{ id, cohort, version, name }}
							save={save}
						/>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
function Members({
	team,
	details,
	options,
	save,
}: {
	team?: TeamSummary;
	details: { id: string; name: string; cohort: string; version: string };
	options: TeamCandidates;
	save: () => void;
}) {
	const { t } = useTranslation("teams");
	const selected = new URLSearchParams(location.hash.slice(1)).get("learner");
	const { learners, mentors } = options;
	const [members, change] = useState<TeamRoster["members"]>(() =>
		team
			? team.members
					.filter(
						(m) => m.active && learners.some((x) => x.id === m.enrollment),
					)
					.map(({ enrollment, role, responsibility }) => ({
						enrollment,
						role,
						responsibility,
					}))
			: learners
					.filter((x) => x.id === selected && !x.assigned)
					.map((x) => ({
						enrollment: x.id,
						role: x.track,
						responsibility: "",
					})),
	);
	const [mentor, assign] = useState(team?.mentor.id ?? "");
	const [reason, set] = useState("");
	const [recipient, give] = useState("");
	const removed = team?.members.filter(
		(m) => !members.some((x) => x.enrollment === m.enrollment),
	);
	const tracks = [...new Set(learners.map((x) => x.track))];
	const [term, search] = useState("");
	const candidates = useLocalPage(
		learners.filter((x) =>
			`${x.name} ${x.track}`.toLowerCase().includes(term.trim().toLowerCase()),
		),
		term,
	);
	const { t: shared } = useTranslation("shell");
	const write = useWrite(save);
	const limits = options.limits ?? { min: 3, max: 5, exceptions: true };
	const exception = members.length < limits.min || members.length > limits.max;
	const blocked = exception && !limits.exceptions;
	return (
		<form
			className="flow"
			onSubmit={(e) => {
				e.preventDefault();
				if (blocked) return;
				const roster = {
					mentor,
					reason,
					members,
				};
				const signal = AbortSignal.timeout(12000);
				void write.send(() =>
					team
						? api.PATCH("/api/v1/teams/{id}/members", {
								params: { path: { id: team.id } },
								body: {
									...roster,
									revision: team.revision,
									...(removed?.length ? { handoff: recipient } : {}),
								},
								signal,
							})
						: api.POST("/api/v1/teams", {
								body: { ...details, ...roster },
								signal,
							}),
				);
			}}
		>
			<label>
				{t("mentor")}
				<select
					required
					value={mentor}
					onChange={(e) => assign(e.target.value)}
				>
					<option value="">{t("choose")}</option>
					{mentors.map((m) => (
						<option key={m.id} value={m.id}>
							{m.name}
						</option>
					))}
				</select>
			</label>
			<div role="status" className="tm-info">
				<strong>
					{t("balance")} · {members.length}
				</strong>
				<p>
					{tracks
						.map(
							(track) =>
								track +
								" " +
								members.filter((m) =>
									learners.some(
										(x) => x.id === m.enrollment && x.track === track,
									),
								).length,
						)
						.join(" · ")}
				</p>
				{t(limits.exceptions ? "size" : "strictSize", {
					min: limits.min,
					max: limits.max,
				})}
			</div>
			<input
				type="search"
				value={term}
				aria-label={shared("candidateSearch")}
				placeholder={shared("candidateSearch")}
				onChange={(e) => search(e.target.value)}
			/>
			{tracks
				.filter((track) => candidates.rows?.some((x) => x.track === track))
				.map((track) => (
					<fieldset key={track}>
						<legend>{track}</legend>
						{candidates.rows
							?.filter((x) => x.track === track)
							.map((x) => {
								const item = members.find((m) => m.enrollment === x.id);
								const taken = !!x.assigned && x.assigned !== team?.id;
								return (
									<div key={x.id}>
										<label className="tm-check">
											<input
												type="checkbox"
												checked={!!item}
												disabled={taken}
												onChange={() =>
													change(
														item
															? members.filter((m) => m !== item)
															: [
																	...members,
																	{
																		enrollment: x.id,
																		role: x.track,
																		responsibility: "",
																	},
																],
													)
												}
											/>
											{x.name}
											{taken && ` · ${t("taken")}`}
										</label>
										{item && (
											<div className="tm-pair">
												{(["role", "responsibility"] as const).map((k) => (
													<label key={k}>
														{t(k)}
														<input
															required
															maxLength={160}
															value={item[k]}
															onChange={(e) =>
																change(
																	members.map((m) =>
																		m === item
																			? { ...m, [k]: e.target.value }
																			: m,
																	),
																)
															}
														/>
													</label>
												))}
											</div>
										)}
									</div>
								);
							})}
					</fieldset>
				))}
			{candidates.controls}
			{!!removed?.length && (
				<label>
					{removed.map((x) => x.name).join(", ")} · {t("handoff")}
					<select
						required
						value={recipient}
						onChange={(e) => give(e.target.value)}
					>
						<option value="">{t("choose")}</option>
						{members.map((m) => (
							<option key={m.enrollment} value={m.enrollment}>
								{learners.find((x) => x.id === m.enrollment)?.name}
							</option>
						))}
					</select>
				</label>
			)}
			<label>
				{t(exception && !blocked ? "exception" : "reason")}
				<textarea
					required
					minLength={3}
					maxLength={500}
					value={reason}
					onChange={(e) => set(e.target.value)}
				/>
			</label>
			{write.error}
			<button
				className="action"
				type="submit"
				disabled={
					blocked || write.busy || !members.length || !details.name.trim()
				}
			>
				{t(write.busy ? "saving" : "save")}
			</button>
		</form>
	);
}
