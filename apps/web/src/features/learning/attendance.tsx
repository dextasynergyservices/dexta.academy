import {
	attendancePage,
	attendanceRow,
	attendanceStatus,
	type WorkshopList,
	workshopFollowup,
} from "@dexta/pkg-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { CursorPager, usePageSize } from "../pagination";

export { AttendanceHistory } from "./learner-attendance";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { Loading } from "../shell/states";

type Page = ReturnType<typeof attendancePage.parse>;
type Row = Page["items"][number];
type Session = WorkshopList["sessions"][number];
const route = "/api/v1/attendance/{id}";
const labels = {
	pending: "attPending",
	present: "attPresent",
	absent: "attAbsent",
	excused: "attExcused",
	proposed: "attProposed",
	equivalent: "attEquivalent",
} as const;

export function Attendance({
	session,
	scope,
}: {
	session: Session;
	scope: string;
}) {
	const { t } = useTranslation("learning");
	const [panel, toggle] = useState<"attendance" | "followup">();
	return (
		<>
			<button
				type="button"
				className="staff-action"
				onClick={() => toggle("attendance")}
			>
				{t("attendance")}
			</button>
			<button
				type="button"
				className="staff-action"
				onClick={() => toggle("followup")}
			>
				{t("followTitle")}
			</button>
			{panel && (
				<Dialog
					open
					onOpenChange={(v) => {
						if (!v) toggle(undefined);
					}}
				>
					<DialogContent className="flow">
						<DialogTitle>
							{t(panel === "attendance" ? "attendanceTitle" : "followTitle")}
						</DialogTitle>
						<strong>{session.title}</strong>
						<Roster
							session={session}
							scope={scope}
							followup={panel === "followup"}
						/>
					</DialogContent>
				</Dialog>
			)}
		</>
	);
}

function Roster({
	session,
	scope,
	followup,
}: {
	session: Session;
	scope: string;
	followup: boolean;
}) {
	const { t } = useTranslation("learning");
	const [data, set] = useState<Page>();
	const [size, resize] = usePageSize();
	const [cursor, page] = useState<string[]>([]);
	const [attempt, retry] = useState(0);
	const [error, fail] = useState(false);
	const [filter, search] = useState("");
	const after = cursor.at(-1);
	const id = session.id;
	useEffect(() => {
		const ctrl = new AbortController();
		if (!filter) set(undefined);
		fail(false);
		api
			.GET(route, {
				cache: attempt ? "reload" : "no-store",
				signal: ctrl.signal,
				params: { path: { id }, query: { scope, size, q: filter, after } },
			})
			.then((r) => {
				if (!ctrl.signal.aborted) set(attendancePage.parse(r.data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [id, scope, size, filter, after, attempt]);
	if (error)
		return (
			<p role="alert">
				{t("attError")}{" "}
				<button type="button" onClick={() => retry(attempt + 1)}>
					{t("retry")}
				</button>
			</p>
		);
	if (!data) return <Loading />;
	if (followup)
		return (
			<div className="session-form flow">
				{data.open ? (
					<Followup data={data} session={session} scope={scope} expanded />
				) : (
					<p>{t("attEarly")}</p>
				)}
			</div>
		);
	const items = data.items;
	return (
		<div className="session-form flow">
			{!data.open && <p>{t("attEarly")}</p>}
			{data.open && <Followup data={data} session={session} scope={scope} />}
			<p>{t("attRosterHelp")}</p>
			<label>
				{t("attFind")}
				<input
					type="search"
					value={filter}
					maxLength={100}
					onChange={(e) => {
						page([]);
						search(e.target.value);
					}}
				/>
			</label>
			{!items.length && <p>{t("attEmpty")}</p>}
			{items.map((item) => (
				<Entry
					key={item.id}
					{...{ item, scope, session }}
					canApprove={data.canApprove && !item.ownProposal}
					active={data.open}
					saved={(value) =>
						set(
							(prev) =>
								prev && {
									...prev,
									items: prev.items.map((x) => (x.id === value.id ? value : x)),
								},
						)
					}
				/>
			))}
			<CursorPager
				history={cursor}
				move={page}
				size={size}
				resize={resize}
				next={data.next}
			/>
		</div>
	);
}

function Followup({
	expanded = false,
	data,
	session,
	scope,
}: {
	data: Page;
	expanded?: boolean;
	session: Session;
	scope: string;
}) {
	const { t } = useTranslation("learning");
	const [current, set] = useState(data.followup);
	const [busy, wait] = useState(false);
	const [status, notify] = useState("");
	return (
		<details className="att-entry" open={expanded || undefined}>
			<summary>{t("followTitle")}</summary>
			<form
				className="flow"
				onSubmit={async (e) => {
					e.preventDefault();
					if (busy) return;
					const values = new FormData(e.currentTarget);
					notify("");
					wait(true);
					try {
						const response = await api.POST(
							"/api/v1/attendance/{id}/follow-up",
							{
								params: { path: { id: session.id } },
								body: {
									scope,
									revision: current.revision,
									sessionRevision: session.revision,
									summary: String(values.get("summary")).trim(),
									assignment: String(values.get("assignment")) || null,
									reason: String(values.get("reason")),
								},
							},
						);
						if (!response.response.ok)
							return notify(
								t(
									response.response.status === 409 ? "attConflict" : "attError",
								),
							);
						set(workshopFollowup.parse(response.data));
						notify(t("followPublished"));
					} catch {
						notify(t("attError"));
					} finally {
						wait(false);
					}
				}}
			>
				<label>
					{t("followShare")}
					<textarea
						name="summary"
						maxLength={2000}
						required
						defaultValue={current.summary}
					/>
				</label>
				<ChoiceField
					label={t("followTask")}
					name="assignment"
					defaultValue={current.assignment ?? ""}
				>
					<option value="">{t("followNone")}</option>
					{current.assignment &&
						!data.assignments.some((x) => x.id === current.assignment) && (
							<option value={current.assignment}>{t("previousTask")}</option>
						)}
					{data.assignments.map((x) => (
						<option value={x.id} key={x.id}>
							{x.title}
						</option>
					))}
				</ChoiceField>
				{!data.assignments.length && !current.assignment && (
					<small>{t("noAvailableWork")}</small>
				)}
				<label>
					{t("followReason")}
					<input required name="reason" maxLength={500} />
				</label>
				<button type="submit" className="action" disabled={busy}>
					{t("followSave")}
				</button>
				{status && <p role="status">{status}</p>}
			</form>
		</details>
	);
}
function Entry({
	item,
	canApprove,
	active,
	scope,
	session,
	saved,
}: {
	item: Row;
	canApprove: boolean;
	active: boolean;
	scope: string;
	session: Session;
	saved: (r: Row) => void;
}) {
	const { t, i18n } = useTranslation("learning");
	const [busy, wait] = useState(false);
	const [status, choose] = useState(item.status);
	const [message, notify] = useState("");
	return (
		<details className="att-entry">
			<summary>
				<strong>{item.name}</strong>
				<span>{t(labels[item.status])}</span>
			</summary>
			{item.ownProposal && <p>{t("proposalWaiting")}</p>}
			{item.checkedIn && (
				<p>
					{t("attTime")} ·{" "}
					{new Date(item.checkedIn).toLocaleString(i18n.language, {
						timeZone: "Africa/Lagos",
						dateStyle: "medium",
						timeStyle: "short",
					})}{" "}
					WAT
				</p>
			)}
			{item.reflection && (
				<div className="workshop-feedback">
					<strong>{t("learnerReflection")}</strong>
					<p>{item.reflection.body}</p>
				</div>
			)}
			{!active || (item.status === "equivalent" && !canApprove)
				? item.retrospective && (
						<div className="workshop-feedback">
							<strong>{t("attNote")}</strong>
							<p>{item.retrospective}</p>
						</div>
					)
				: null}
			{active && (item.status !== "equivalent" || canApprove) && (
				<form
					className="flow"
					onSubmit={async (event) => {
						event.preventDefault();
						if (busy) return;
						const form = event.currentTarget;
						const values = new FormData(form);
						wait(true);
						notify("");
						try {
							const response = await api.POST(route, {
								params: { path: { id: session.id } },
								body: {
									scope,
									enrollment: item.id,
									sessionRevision: session.revision,
									revision: item.revision,
									status,
									reason: String(values.get("reason")),
									evidence: String(values.get("evidence")),
									retrospective: String(values.get("retrospective")),
								},
							});
							if (!response.response.ok)
								return notify(
									t(
										response.response.status === 409
											? "attConflict"
											: "attError",
									),
								);
							saved(attendanceRow.parse(response.data));
							notify(t("saved"));
							const reason = form.elements.namedItem("reason");
							if (reason instanceof HTMLInputElement) reason.value = "";
						} catch {
							notify(t("attError"));
						} finally {
							wait(false);
						}
					}}
				>
					<label>
						{t("attStatus")}
						<select
							value={status}
							onChange={(e) => {
								choose(attendanceStatus.parse(e.target.value));
								notify("");
							}}
						>
							{attendanceStatus.options
								.filter((s) => s !== "equivalent" || canApprove)
								.map((s) => (
									<option key={s} value={s}>
										{t(labels[s])}
									</option>
								))}
						</select>
					</label>
					<label>
						{t("attNote")}
						<textarea
							name="retrospective"
							defaultValue={item.retrospective}
							maxLength={1000}
						/>
					</label>
					<label>
						{t("attEvidence")}
						<input
							name="evidence"
							maxLength={500}
							required={status === "equivalent" || status === "proposed"}
							defaultValue={item.evidence}
						/>
					</label>
					<label>
						{t("reason")}
						<input name="reason" maxLength={500} required />
					</label>
					<button type="submit" className="action" disabled={busy}>
						{t("attSave")}
					</button>
				</form>
			)}
			{message && <p role="status">{message}</p>}
		</details>
	);
}
