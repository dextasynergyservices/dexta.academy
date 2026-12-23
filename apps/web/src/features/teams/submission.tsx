import {
	type DefenceCase,
	type DeliveryAction,
	deliveryState,
	type TeamSpace,
} from "@dexta/pkg-contracts";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { useRead, useWrite } from "./data";
export function Evidence({
	value,
}: {
	value: DefenceCase["shared"] | DefenceCase["personal"];
}) {
	const { t } = useTranslation("teams");
	return (
		<div>
			<p>{value.work}</p>
			<a href={value.link} target="_blank" rel="noopener noreferrer">
				{value.link}
			</a>
			<small>
				{t("disclosure")} · {value.disclosure}
			</small>
			{"defence" in value && (
				<p>
					{t("defence")} · {value.defence}
				</p>
			)}
		</div>
	);
}
export function Submission({ space }: { space: TeamSpace }) {
	const { t, i18n } = useTranslation("teams");
	const params = { path: { id: space.id } };
	const { data, state, reload } = useRead(
		space.id,
		(signal) => api.GET("/api/v1/teams/{id}/submission", { params, signal }),
		deliveryState,
	);
	const write = useWrite(reload);
	const send = (body: DeliveryAction) =>
		write.send(() =>
			api.POST("/api/v1/teams/{id}/submission", {
				params,
				body,
				signal: AbortSignal.timeout(12000),
			}),
		);
	if (!data) return state;
	const active = data.canWrite;
	const compose = (proposal?: string) => (
		<form
			className="flow"
			onSubmit={(e) => {
				e.preventDefault();
				const values = new FormData(e.currentTarget);
				const get = (key: string) => String(values.get(key) ?? "");
				const evidence = {
					work: get("work"),
					link: get("link"),
					disclosure: get("disclosure"),
				};
				const id = crypto.randomUUID();
				void send(
					proposal
						? {
								action: "contribute",
								id,
								proposal,
								evidence: { ...evidence, defence: get("defence") },
							}
						: { action: "propose", id, revision: space.revision, evidence },
				);
			}}
		>
			<label>
				{t(proposal ? "personal" : "work")}
				<textarea name="work" required minLength={3} maxLength={3000} />
			</label>
			<label>
				{t("link")}
				<input
					type="url"
					pattern="https://.*"
					required
					name="link"
					maxLength={1500}
				/>
			</label>
			<label>
				{t("disclosure")}
				<textarea name="disclosure" required minLength={3} maxLength={3000} />
			</label>
			{proposal && (
				<>
					<label>
						{t("explain")}
						<textarea name="defence" required minLength={3} maxLength={3000} />
					</label>
					<small>{t("finalHint")}</small>
				</>
			)}
			<button type="submit" className="action" disabled={write.busy}>
				{t(proposal ? "contribute" : "propose")}
			</button>
		</form>
	);
	return (
		<section className="panel flow">
			<div className="tm-bar">
				<h2>{t("submission")}</h2>
				<button className="tm-link" type="button" onClick={reload}>
					{t("refresh")}
				</button>
			</div>
			{data.submitted ? (
				<strong>
					{t("submitted")} ·{" "}
					{new Date(data.submitted).toLocaleString(i18n.language, {
						timeZone: "Africa/Lagos",
					})}{" "}
					WAT
				</strong>
			) : (
				<p>{t("guide")}</p>
			)}
			{data.proposals.map((p) => (
				<article key={p.id} className="flow tm-info">
					<h3>
						{data.members.find((x) => x.enrollment === p.lead)?.name} ·{" "}
						{p.confirmed.length}/{data.members.length}
					</h3>
					<Evidence value={p.evidence} />
					{data.members.map((m) => (
						<div key={m.enrollment} className="tm-bar">
							<strong>
								{m.name} · {m.role}
							</strong>
							<span>
								{t(
									p.exceptions.includes(m.enrollment)
										? "waived"
										: p.confirmed.includes(m.enrollment)
											? "confirmed"
											: "waiting",
								)}
							</span>
							{active &&
								!data.submitted &&
								!p.confirmed.includes(m.enrollment) &&
								(data.me === m.enrollment ? (
									<button
										className="action"
										type="button"
										disabled={write.busy}
										onClick={() => send({ action: "confirm", proposal: p.id })}
									>
										{t("confirm")}
									</button>
								) : (
									!data.me && (
										<form
											onSubmit={(e) => {
												e.preventDefault();
												void send({
													action: "except",
													member: m.enrollment,
													proposal: p.id,
													reason: String(
														new FormData(e.currentTarget).get("reason"),
													),
												});
											}}
										>
											<label>
												{t("why")}
												<input
													name="reason"
													required
													minLength={3}
													maxLength={500}
												/>
											</label>
											<button
												type="submit"
												className="action"
												disabled={write.busy}
											>
												{t("except")}
											</button>
										</form>
									)
								))}
						</div>
					))}
					{active && !data.submitted && p.lead === data.me && (
						<>
							<small>{t("finalHint")}</small>
							<button
								className="action"
								type="button"
								disabled={
									write.busy || p.confirmed.length !== data.members.length
								}
								onClick={() => send({ action: "deliver", proposal: p.id })}
							>
								{t("deliver")}
							</button>
						</>
					)}
				</article>
			))}
			{active && data.me && !data.submitted && (
				<details>
					<summary>{t("propose")}</summary>
					{compose()}
				</details>
			)}
			{data.me && data.submitted && (
				<>
					<h3>{t("personal")}</h3>
					<small>{t("privateHint")}</small>
					{data.private ? (
						<>
							<strong>{t("submitted")}</strong>
							<Evidence value={data.private} />
						</>
					) : (
						active && compose(data.proposals[0]?.id)
					)}
				</>
			)}
			{write.error}
		</section>
	);
}
