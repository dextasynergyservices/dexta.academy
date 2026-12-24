import {
	moderate,
	type ReportItem,
	type ReportTarget,
	reportQueue,
	reportReason,
} from "@dexta/pkg-contracts";
import { Flag, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useListWindow } from "../pagination";
import { useRead, useWrite } from "../teams/data";
import "./discussions.css";

export function Report({
	target,
	refresh,
}: {
	target: ReportTarget;
	refresh: () => void;
}) {
	const { t } = useTranslation("discussions");
	const [open, show] = useState(false);
	const write = useWrite(() => {
		show(false);
		refresh();
	});
	return (
		<>
			<button
				type="button"
				title={t("report")}
				aria-label={t("report")}
				onClick={() => show(true)}
			>
				<Flag size={15} />
			</button>
			<Dialog open={open} onOpenChange={show}>
				<DialogContent>
					<DialogTitle>{t("reportTitle")}</DialogTitle>
					<form
						className="qa-form"
						onSubmit={(e) => {
							e.preventDefault();
							const f = new FormData(e.currentTarget);
							void write.send(() =>
								api.POST("/api/v1/reports", {
									body: {
										...target,
										category: reportReason.parse(f.get("category")),
										reason: String(f.get("reason")),
									},
									signal: AbortSignal.timeout(12000),
								}),
							);
						}}
					>
						<p>{t("reportHint")}</p>
						<label>
							{t("category")}
							<select name="category" required defaultValue="">
								<option value="" disabled>
									—
								</option>
								{reportReason.options.map((x) => (
									<option key={x} value={x}>
										{t(x)}
									</option>
								))}
							</select>
						</label>
						<Reason />
						{write.error}
						<button type="submit" className="action" disabled={write.busy}>
							{t("report")}
						</button>
					</form>
				</DialogContent>
			</Dialog>
		</>
	);
}
function Reason() {
	const { t } = useTranslation("discussions");
	return (
		<label>
			{t("reason")}
			<textarea required name="reason" rows={4} minLength={3} maxLength={500} />
		</label>
	);
}
export function Reports() {
	const { t, i18n } = useTranslation("discussions");
	const [visible, open] = useState(false);
	const [selected, pick] = useState<ReportItem>();
	const [saved, notify] = useState(false);
	const pager = useListWindow();
	const list = useRead(
		visible ? `reports${pager.key}` : "",
		(signal) =>
			api.GET("/api/v1/reports", { signal, params: { query: pager.query } }),
		reportQueue,
	);
	const write = useWrite(() => {
		pick(undefined);
		notify(true);
		list.reload();
	});
	const statuses = {
		pending: "pending",
		hide: "hidden",
		remove: "removed",
		dismiss: "restored",
	} as const;
	return (
		<>
			<button
				type="button"
				className="qa-queue"
				onClick={() => {
					notify(false);
					list.reload();
					open(true);
				}}
			>
				<ShieldCheck size={18} />
				{t("reports")}
			</button>
			<Dialog
				open={visible}
				onOpenChange={(v) => {
					open(v);
					pick(undefined);
				}}
			>
				<DialogContent>
					<DialogTitle>{t("reports")}</DialogTitle>
					{selected ? (
						<form
							className="qa-form"
							onSubmit={(e) => {
								e.preventDefault();
								const f = new FormData(e.currentTarget);
								void write.send(() =>
									api.POST("/api/v1/reports/{id}/actions", {
										params: { path: { id: selected.id } },
										body: {
											action: moderate.shape.action.parse(f.get("action")),
											revision: selected.revision,
											reason: String(f.get("reason")),
										},
										signal: AbortSignal.timeout(12000),
									}),
								);
							}}
						>
							<strong>
								{selected.room} · {t(selected.category)}
							</strong>
							<blockquote>{selected.content}</blockquote>
							<p>{selected.reason}</p>
							<label>
								{t("decision")}
								<select required name="action" defaultValue="">
									<option value="" disabled>
										—
									</option>
									{selected.status === "pending" && (
										<option value="hide">{t("hide")}</option>
									)}
									{(selected.status === "pending" ||
										selected.status === "hide") && (
										<>
											<option value="dismiss">{t("dismiss")}</option>
											<option value="remove">{t("remove")}</option>
										</>
									)}
									<option value={selected.muted ? "unmute" : "mute"}>
										{t(selected.muted ? "unmute" : "mute")}
									</option>
								</select>
							</label>
							<Reason />
							{write.error}
							<div className="qa-actions">
								<button
									type="button"
									onClick={() => {
										pick(undefined);
										list.reload();
									}}
								>
									{t("cancel")}
								</button>
								<button className="action" type="submit" disabled={write.busy}>
									{t("confirm")}
								</button>
							</div>
						</form>
					) : (
						<div className="qa-form">
							{saved && <p role="status">{t("saved")}</p>}
							{list.state}
							{list.data?.length === 0 && <p>{t("none")}</p>}
							{pager.rows(list.data)?.map((x) => (
								<button
									type="button"
									className="qa-item"
									key={x.id}
									onClick={() => {
										notify(false);
										pick(x);
									}}
								>
									<strong>
										{x.room} · {t(x.category)}
									</strong>
									<span>
										{t(x.kind)} ·{" "}
										{new Date(x.at).toLocaleString(i18n.language, {
											timeZone: "Africa/Lagos",
										})}{" "}
										WAT
									</span>
									<small>
										{t(statuses[x.status])} {x.muted && t("restricted")}
									</small>
								</button>
							))}
							{pager.controls(list.data)}
						</div>
					)}
				</DialogContent>
			</Dialog>
		</>
	);
}
