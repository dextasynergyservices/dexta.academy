import { peerQueue, type TeamSpace } from "@dexta/pkg-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceField } from "@/components/ui/choice-field";
import { api } from "@/lib/api";
import { useListWindow } from "../pagination";
import { useRead, useWrite } from "./data";
import "../assessments/project-decision.css";

export function Observations({ space }: { space: TeamSpace }) {
	const { t } = useTranslation("decisions");
	const [open, setOpen] = useState(false);
	const mentor = space.viewer === "mentor";
	if (!mentor && !space.peerTargets?.length) return null;
	return (
		<details
			className="panel flow"
			onToggle={(e) => setOpen(e.currentTarget.open)}
		>
			<summary>{t(mentor ? "moderate" : "peer")}</summary>
			{mentor ? open && <Moderate space={space} /> : <Observe space={space} />}
		</details>
	);
}

function Observe({ space }: { space: TeamSpace }) {
	const { t } = useTranslation("decisions");
	const [sent, setSent] = useState<string[]>([]);
	const [subject, select] = useState("");
	const [body, edit] = useState("");
	const write = useWrite(() => {
		setSent((ids) => [...ids, subject]);
		select("");
		edit("");
	});
	const peers = space.members.filter(
		(m) =>
			space.peerTargets?.includes(m.enrollment) && !sent.includes(m.enrollment),
	);
	return (
		<>
			{sent.length > 0 && !body && <p role="status">{t("sentPeer")}</p>}
			{peers.length ? (
				<form
					className="decision-form"
					onSubmit={(e) => {
						e.preventDefault();
						void write.send(() =>
							api.POST("/api/v1/teams/{id}/observations", {
								params: { path: { id: space.id } },
								body: { subject, body },
							}),
						);
					}}
				>
					<p>{t("peerHelp")}</p>
					<ChoiceField
						label={t("person")}
						disabled={write.busy}
						required
						value={subject}
						onChange={(e) => select(e.target.value)}
					>
						<option value="">—</option>
						{peers.map((m) => (
							<option key={m.enrollment} value={m.enrollment}>
								{m.name} · {m.role}
							</option>
						))}
					</ChoiceField>
					<label>
						{t("example")}
						<textarea
							disabled={write.busy}
							required
							minLength={3}
							maxLength={1500}
							value={body}
							onChange={(e) => edit(e.target.value)}
						/>
					</label>
					{write.error}
					<button
						className="action"
						disabled={write.busy || body.trim().length < 3 || !subject}
						type="submit"
					>
						{t("submitPeer")}
					</button>
				</form>
			) : (
				<p>{t("none")}</p>
			)}
		</>
	);
}

function Moderate({ space }: { space: TeamSpace }) {
	const { t } = useTranslation("decisions");
	const params = { path: { id: space.id } };
	const pager = useListWindow(space.id);
	const queue = useRead(
		pager.key,
		(signal) =>
			api.GET("/api/v1/teams/{id}/observations", {
				params: { ...params, query: pager.query },
				signal,
			}),
		peerQueue,
	);
	const write = useWrite(queue.reload);
	return (
		<>
			{queue.state}
			{write.error}
			{queue.data?.length === 0 && <p>{t("noPeers")}</p>}
			{pager.rows(queue.data)?.map((item) => (
				<article key={item.id} className="flow">
					<strong>
						{space.members.find((m) => m.enrollment === item.subject)?.name ??
							t("former")}
					</strong>
					<p>{item.body}</p>
					{item.decision ? (
						<p>{t(item.decision)}</p>
					) : (
						<form
							className="decision-form"
							onSubmit={(e) => {
								e.preventDefault();
								const values = new FormData(e.currentTarget);
								const decision = values.get("decision");
								if (decision !== "verified" && decision !== "dismissed") return;
								void write.send(() =>
									api.POST("/api/v1/teams/{id}/observations/decision", {
										params,
										body: {
											id: item.id,
											decision,
											reason: String(values.get("reason")),
										},
									}),
								);
							}}
						>
							<label>
								{t("moderate")}
								<select name="decision" required defaultValue="">
									<option value="">—</option>
									<option value="verified">{t("verified")}</option>
									<option value="dismissed">{t("dismissed")}</option>
								</select>
							</label>
							<label>
								{t("moderationReason")}
								<textarea
									name="reason"
									minLength={3}
									maxLength={500}
									required
								/>
							</label>
							<button className="action" disabled={write.busy} type="submit">
								{t("record")}
							</button>
						</form>
					)}
				</article>
			))}
			{pager.controls(queue.data, write.busy)}
		</>
	);
}
