import { attendanceHistory, workshopReflection } from "@dexta/pkg-contracts";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, ChevronDown, NotebookPen } from "lucide-react";
import { api } from "@/lib/api";
import { Loading } from "../shell/states";
import "./workshops.css";

type Sessions = ReturnType<typeof attendanceHistory.parse>;
type Session = Sessions[number];
const labels = {
	pending: "attPending",
	present: "attPresent",
	absent: "attAbsent",
	excused: "attExcused",
	proposed: "attProposed",
	equivalent: "attEquivalent",
} as const;

export function useAttendance(enrollment: string) {
	const [items, set] = useState<Sessions>();
	const [attempt, retry] = useState(0);
	const [error, fail] = useState(false);
	useEffect(() => {
		const ctrl = new AbortController();
		if (attempt > 0) fail(false);
		set(undefined);
		api
			.GET("/api/v1/attendance/{id}/history", {
				params: { path: { id: enrollment } },
				signal: ctrl.signal,
				cache: "no-store",
			})
			.then((r) => {
				if (!ctrl.signal.aborted) set(attendanceHistory.parse(r.data));
			})
			.catch(() => {
				if (!ctrl.signal.aborted) fail(true);
			});
		return () => ctrl.abort();
	}, [enrollment, attempt]);
	return { items, error, reload: () => retry((n) => n + 1) };
}

export function AttendanceProgress({
	history,
}: {
	history: ReturnType<typeof useAttendance>;
}) {
	const { t } = useTranslation("learning");
	const { items, error, reload } = history;
	if (error)
		return (
			<p role="alert">
				{t("attError")}{" "}
				<button className="under" type="button" onClick={reload}>
					{t("retry")}
				</button>
			</p>
		);
	if (!items) return <Loading />;
	if (!items.length) return <p>{t("attHistoryEmpty")}</p>;
	const credit = items.filter((x) => x.credited).length;
	const required = items[0].required;
	return (
		<div className="workshop-progress">
			<strong>{t("attCredit", { credit, held: items.length })}</strong>
			{required != null && required > 0 && (
				<>
					<progress
						aria-label={t("attendanceTitle")}
						value={Math.min(credit, required)}
						max={required}
					/>
					<span>
						{t(credit >= required ? "attMet" : "attNeed", { required })}
					</span>
				</>
			)}
			<small>{t("attRule")}</small>
		</div>
	);
}
export function AttendanceStatus({ item }: { item: Session }) {
	const { t } = useTranslation("learning");
	return (
		<span className="workshop-status">
			{item.credited && <CheckCircle2 size={16} aria-hidden />}
			{t(labels[item.status])}
			<ChevronDown size={16} aria-hidden />
		</span>
	);
}
export function Reflection({
	item,
	enrollment,
}: {
	item: Session;
	enrollment: string;
}) {
	const { t } = useTranslation("learning");
	const [saved, setSaved] = useState(item.reflection);
	const [body, write] = useState(saved?.body ?? "");
	const [state, setState] = useState<
		"idle" | "saving" | "failed" | "saved" | "conflict"
	>("idle");
	const busy = state === "saving";
	return (
		<div className="workshop-reflection">
			{item.retrospective && (
				<div className="workshop-feedback">
					<strong>{t("staffFeedback")}</strong>
					<p>{item.retrospective}</p>
				</div>
			)}
			{item.canReflect ? (
				<form
					onSubmit={async (event) => {
						event.preventDefault();
						if (busy || !body.trim()) return;
						setState("saving");
						try {
							const response = await api.POST(
								"/api/v1/attendance/{id}/reflection",
								{
									params: { path: { id: enrollment } },
									body: {
										workshop: item.id,
										body,
										revision: saved?.revision ?? 0,
									},
								},
							);
							if (!response.response.ok) {
								setState(
									response.response.status === 409 ? "conflict" : "failed",
								);
								return;
							}
							const result = workshopReflection.parse(response.data);
							setSaved(result);
							write(result.body);
							setState("saved");
						} catch {
							setState("failed");
						}
					}}
				>
					<label>
						<strong>
							<NotebookPen size={16} aria-hidden />
							{t("myReflection")}
						</strong>
						<small>{t("reflectionPrivacy")}</small>
						<textarea
							rows={4}
							required
							maxLength={1000}
							disabled={busy}
							value={body}
							onChange={(e) => {
								write(e.target.value);
								setState("idle");
							}}
							placeholder={t("reflectionPrompt")}
						/>
					</label>
					<div className="workshop-save">
						<small>{body.length} / 1000</small>
						<button
							className="action"
							type="submit"
							disabled={busy || !body.trim() || body.trim() === saved?.body}
						>
							{t(
								busy
									? "savingReflection"
									: saved
										? "editReflection"
										: "saveReflection",
							)}
						</button>
					</div>
					{state === "failed" || state === "conflict" ? (
						<p role="alert">
							{t(
								state === "conflict"
									? "reflectionConflict"
									: "reflectionFailed",
							)}
						</p>
					) : (
						<span role="status">{state === "saved" ? t("saved") : ""}</span>
					)}
				</form>
			) : (
				<small>{t("reflectionLater")}</small>
			)}
		</div>
	);
}
export function AttendanceHistory({ enrollment }: { enrollment: string }) {
	const { t, i18n } = useTranslation("learning");
	const history = useAttendance(enrollment);
	return (
		<section className="pf-block">
			<h2>{t("attendanceTitle")}</h2>
			<div className="pf-card workshop-history">
				<AttendanceProgress history={history} />
				{history.items?.map((item) => (
					<details key={item.id} className="att-entry">
						<summary>
							<span className="workshop-when">
								<strong>{item.title}</strong>
								<small>
									{new Date(item.starts).toLocaleDateString(i18n.language, {
										dateStyle: "medium",
										timeZone: "Africa/Lagos",
									})}
								</small>
							</span>
							<AttendanceStatus item={item} />
						</summary>
						<Reflection item={item} enrollment={enrollment} />
					</details>
				))}
			</div>
		</section>
	);
}
