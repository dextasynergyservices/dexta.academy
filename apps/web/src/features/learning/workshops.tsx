import {
	type staffList,
	type WorkshopChange,
	type WorkshopList,
	watDay,
	workshopList,
} from "@dexta/pkg-contracts";
import { CalendarDays, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { Loading } from "../shell/states";
import { displayDate } from "./month";
import "./workshops.css";
import { Attendance } from "./attendance";

type Track = ReturnType<typeof staffList.parse>["scopes"][number];
type Session = WorkshopList["sessions"][number];
type Draft = {
	day: number | null;
	label: string;
	current?: Session;
	cancel?: boolean;
};
const local = (s: string) =>
	new Date(Date.parse(s) + 3600000).toISOString().slice(0, 16);
const utc = (s: string) => new Date(`${s}:00+01:00`).toISOString();
const route = "/api/v1/workshops/{id}";

export function Workshops({
	track,
	tracks,
}: {
	track: Track;
	tracks: Track[];
}) {
	const { t, i18n } = useTranslation("learning");
	const [data, set] = useState<WorkshopList>();
	const [failed, fail] = useState(false);
	const [revision, retry] = useState(0);
	const [draft, edit] = useState<Draft>();
	const [saved, success] = useState(false);
	const id = track.id;
	useEffect(() => {
		const controller = new AbortController();
		fail(false);
		api
			.GET(route, {
				params: { path: { id } },
				cache: revision ? "reload" : "no-store",
				signal: controller.signal,
			})
			.then((r) => {
				if (!controller.signal.aborted) set(workshopList.parse(r.data));
			})
			.catch(() => {
				if (!controller.signal.aborted) fail(true);
			});
		return () => controller.abort();
	}, [id, revision]);
	const date = (v: string) =>
		displayDate(v, i18n.language, {
			weekday: "short",
			day: "numeric",
			month: "short",
			year: "numeric",
		});
	return (
		<section className="dashboard-block workshop-list">
			<div className="cat-head">
				<h2>{t("workshopCalendar")}</h2>
				{data && track.canManage && (
					<button
						className="staff-action"
						type="button"
						onClick={() => edit({ label: "", day: null })}
					>
						<Plus size={16} />
						{t("addSession")}
					</button>
				)}
			</div>
			{failed ? (
				<p role="alert">
					{t("sessionError")}{" "}
					<button type="button" onClick={() => retry(revision + 1)}>
						{t("retry")}
					</button>
				</p>
			) : !data ? (
				<Loading />
			) : (
				<div className="dashboard-list">
					{saved && <p role="status">{t("saved")}</p>}
					{!data.sessions.length && !data.planned.length && (
						<p>{t("noPhysical")}</p>
					)}
					{data.sessions.map((w) => (
						<article className="dashboard-item" key={w.id}>
							<span className="item-symbol">
								<CalendarDays size={18} />
							</span>
							<div className="item-copy">
								<strong>{w.title}</strong>
								<small>
									{date(local(w.starts).slice(0, 10))} ·{" "}
									{local(w.starts).slice(11)} –{" "}
									{local(w.ends).slice(0, 10) !== local(w.starts).slice(0, 10)
										? date(local(w.ends).slice(0, 10))
										: ""}{" "}
									{local(w.ends).slice(11)} WAT
								</small>
								<small>
									{w.remote ? t("remoteSession") : t("physicalSession")} ·{" "}
									{w.location} · {w.facilitator}
								</small>
								<small>
									{t("sessionTracks")} ·{" "}
									{(
										w.trackNames ??
										tracks
											.filter((x) => w.scopes.includes(x.id))
											.map((x) => x.name)
									).join(", ")}
								</small>
								<details>
									<summary>{t("sessionAgenda")}</summary>
									<p>{w.agenda}</p>
								</details>
							</div>
							<div className="session-actions">
								{!w.cancelled && <Attendance session={w} scope={id} />}
								{w.cancelled ? (
									<strong>{t("cancelledSession")}</strong>
								) : (
									track.canManage &&
									w.editable && (
										<>
											<button
												className="staff-action"
												type="button"
												onClick={() =>
													edit({
														label: w.title,
														day: w.plannedDay,
														current: w,
													})
												}
											>
												{t("editSession")}
											</button>
											<button
												className="staff-action"
												type="button"
												onClick={() =>
													edit({
														label: w.title,
														day: w.plannedDay,
														current: w,
														cancel: true,
													})
												}
											>
												{t("cancelSession")}
											</button>
										</>
									)
								)}
							</div>
						</article>
					))}
					{data.planned.map((p) => (
						<div className="dashboard-item" key={`${p.day}-${p.label}`}>
							<span className="item-symbol">
								<CalendarDays size={18} />
							</span>
							<div className="item-copy">
								<strong>{p.label}</strong>
								<small>
									{date(watDay(data.start, p.day))} · {t("plannedSession")}
								</small>
							</div>
							{track.canManage && (
								<button
									type="button"
									className="staff-action"
									onClick={() => edit(p)}
								>
									{t("planSession")}
								</button>
							)}
						</div>
					))}
				</div>
			)}
			{draft && data && (
				<Editor
					{...{ draft, data, track }}
					tracks={tracks.filter(
						(x) => x.canManage && x.cohortId === track.cohortId,
					)}
					close={() => edit(undefined)}
					done={(v) => {
						set(v);
						success(true);
						edit(undefined);
					}}
				/>
			)}
		</section>
	);
}

function Editor({
	draft,
	data,
	track,
	tracks,
	close,
	done,
}: {
	draft: Draft;
	data: WorkshopList;
	track: Track;
	tracks: Track[];
	close: () => void;
	done: (v: WorkshopList) => void;
}) {
	const { t } = useTranslation("learning");
	const [busy, wait] = useState(false);
	const [error, fail] = useState("");
	const [id] = useState(() => draft.current?.id ?? crypto.randomUUID());
	const current = draft.current;
	const [agenda, updateAgenda] = useState(current?.agenda ?? "");
	const topics = data.topics;
	const initial = draft.day ? watDay(data.start, draft.day) : data.start;
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !busy) close();
			}}
		>
			<DialogContent>
				<DialogTitle>
					{t(
						draft.cancel
							? "cancelSession"
							: current
								? "editSession"
								: "planSession",
					)}
				</DialogTitle>
				<form
					className="session-form flow"
					onSubmit={async (e) => {
						e.preventDefault();
						if (busy) return;
						const form = new FormData(e.currentTarget);
						const field = (key: string) => String(form.get(key) ?? "").trim();
						const session = draft.cancel
							? null
							: {
									title: field("title"),
									starts: utc(`${field("startsDate")}T${field("starts")}`),
									ends: utc(`${field("endsDate")}T${field("ends")}`),
									facilitator: field("facilitator"),
									location: field("location"),
									remote: form.has("remote"),
									agenda: field("agenda"),
								};
						if (session && session.starts >= session.ends)
							return fail(t("sessionTimeError"));
						const body: WorkshopChange = {
							id,
							revision: current?.revision ?? 0,
							scopes: current?.scopes ?? [
								track.id,
								...form.getAll("extra").map(String),
							],
							plannedDay: draft.day,
							reason: field("reason"),
							session,
						};
						wait(true);
						fail("");
						try {
							const r = await api.POST(route, {
								params: { path: { id: track.id } },
								body,
							});
							if (!r.response.ok)
								return fail(
									t(
										r.response.status === 409
											? "sessionConflict"
											: "sessionError",
									),
								);
							done(workshopList.parse(r.data));
						} catch {
							fail(t("sessionError"));
						} finally {
							wait(false);
						}
					}}
				>
					{draft.cancel ? (
						<strong>
							{draft.label} ·{" "}
							{current && local(current.starts).replace("T", " ")} WAT
						</strong>
					) : (
						<>
							<label>
								{t("sessionTitle")}
								<input
									required
									maxLength={120}
									name="title"
									defaultValue={draft.label}
								/>
							</label>
							<div className="session-pair">
								{(["starts", "ends"] as const).map((k) => (
									<fieldset key={k}>
										<legend>
											{t(k === "starts" ? "sessionStart" : "sessionEnd")}
										</legend>
										<input
											type="date"
											aria-label={t(
												k === "starts" ? "startDateLabel" : "endDateLabel",
											)}
											min={data.start}
											max={data.end}
											required
											name={`${k}Date`}
											defaultValue={
												current ? local(current[k]).slice(0, 10) : initial
											}
										/>
										<input
											type="time"
											aria-label={t(
												k === "starts" ? "sessionStart" : "sessionEnd",
											)}
											name={k}
											required
											defaultValue={
												current ? local(current[k]).slice(11) : undefined
											}
										/>
									</fieldset>
								))}
							</div>
							{draft.day && !current && (
								<small>
									{t("plannedSession")} · {initial}
								</small>
							)}
							<div className="session-pair">
								<label>
									{t("facilitator")}
									<input
										required
										name="facilitator"
										maxLength={120}
										defaultValue={current?.facilitator}
									/>
								</label>
								<label>
									{t("sessionPlace")}
									<input
										required
										name="location"
										maxLength={240}
										defaultValue={current?.location}
									/>
								</label>
							</div>
							<label className="session-check">
								<input
									type="checkbox"
									name="remote"
									defaultChecked={current?.remote}
								/>
								{t("remoteSession")}
							</label>
							<fieldset>
								<legend>{t("topicTitle")}</legend>
								<div className="session-actions">
									{!agenda && (
										<button
											className="staff-action"
											type="button"
											onClick={() => updateAgenda(t("topicDefault"))}
										>
											{t("topicTemplate")}
										</button>
									)}
									{(
										[
											"questions",
											"blockers",
											"incomplete",
											"reviews",
											"follow",
										] as const
									).map((key) => {
										const title = t(
											(
												{
													questions: "topicQuestions",
													blockers: "topicBlockers",
													incomplete: "topicIncomplete",
													reviews: "topicReviews",
													follow: "topicFollow",
												} as const
											)[key],
										);
										const count = key === "follow" ? undefined : topics?.[key];
										if (count === 0) return null;
										return (
											<button
												className="staff-action"
												type="button"
												key={key}
												disabled={
													agenda.includes(title) ||
													agenda.length + title.length + 1 > 2000
												}
												onClick={() =>
													updateAgenda(
														[agenda, title].filter(Boolean).join("\n"),
													)
												}
											>
												{title}
												{count ? ` · ${count}` : ""}
											</button>
										);
									})}
								</div>
								<p>{t("topicHint")}</p>
							</fieldset>
							<label>
								{t("sessionAgenda")}
								<textarea
									required
									name="agenda"
									maxLength={2000}
									value={agenda}
									onChange={(e) => updateAgenda(e.target.value)}
								/>
							</label>
						</>
					)}
					<fieldset>
						<legend>{t("sessionTracks")}</legend>
						{tracks
							.filter((x) => !current || current.scopes.includes(x.id))
							.map((x) => (
								<label key={x.id} className="session-check">
									<input
										type="checkbox"
										name="extra"
										value={x.id}
										disabled={!!current || x.id === track.id}
										defaultChecked={!!current || x.id === track.id}
									/>
									{x.name}
								</label>
							))}
					</fieldset>
					<label>
						{t("reason")}
						<input name="reason" required maxLength={500} />
					</label>
					<p>{t("sessionNotice")}</p>
					{error && <p role="alert">{error}</p>}
					<button className="action" type="submit" disabled={busy}>
						{t(draft.cancel ? "cancelSession" : "saveSchedule")}
					</button>
				</form>
			</DialogContent>
		</Dialog>
	);
}
