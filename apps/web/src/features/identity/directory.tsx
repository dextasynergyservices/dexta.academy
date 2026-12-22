import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePrompt } from "@/components/ui/prompt";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { directory, roleName } from "@dexta/pkg-contracts";
import type { z } from "zod";
import { api } from "@/lib/api";
import { checked } from "./client";
import { Loading } from "../shell/states";
type Data = z.infer<typeof directory>;
export type Scope = Data["scopes"][number];
export function ScopePicker({ scopes }: { scopes: Scope[] }) {
	const { t } = useTranslation("identity"),
		{ t: s } = useTranslation("shell");
	const [scope, pick] = useState("");
	const current = scopes.find((v) => v.id === scope);
	return (
		<>
			<label>
				{t("scope")}
				<select
					name="scope"
					required
					value={current?.id ?? ""}
					onChange={(e) => pick(e.target.value)}
				>
					<option value="">—</option>
					{scopes.map((v) => (
						<option value={v.id} key={v.id}>
							{v.label}
						</option>
					))}
				</select>
			</label>
			<label>
				{t("role")}
				<select name="role" key={scope} required disabled={!current}>
					<option value="">—</option>
					{current?.roles.map((r) => (
						<option key={r} value={r}>
							{s(r)}
						</option>
					))}
				</select>
			</label>
		</>
	);
}
export function Directory({
	inviteOnly = false,
	admin,
	self,
	version,
	onScopes,
	refresh,
}: {
	inviteOnly?: boolean | "staff";
	admin: boolean;
	self: string;
	version: number;
	onScopes?: (v: Scope[]) => void;
	refresh: () => void;
}) {
	const { t } = useTranslation("identity"),
		{ t: s } = useTranslation("shell");
	const { ask, prompt } = usePrompt();
	const [inspect, inspectGrant] = useState<string>();
	const [kind, setKind] = useState<"invitations" | "grants">(
		admin && !inviteOnly ? "grants" : "invitations",
	);
	const [history, move] = useState<string[]>([]);
	const [data, set] = useState<Data | null>();
	const [busy, work] = useState(false),
		[notice, say] = useState("");
	const [retry, again] = useState(0);
	const [key, rotate] = useState(() => crypto.randomUUID());
	// biome-ignore lint/correctness/useExhaustiveDependencies: version and retry explicitly invalidate the current server page.
	useEffect(() => {
		const controller = new AbortController();
		set(undefined);
		const query = { kind, after: history.at(-1) };
		async function load() {
			try {
				const result = directory.parse(
					checked(
						await api.GET("/api/v1/access", {
							params: { query },
							signal: AbortSignal.any([
								controller.signal,
								AbortSignal.timeout(10000),
							]),
						}),
					),
				);
				if (!controller.signal.aborted) {
					set(result);
					onScopes?.(result.scopes);
				}
			} catch {
				if (!controller.signal.aborted) {
					set(null);
					onScopes?.([]);
				}
			}
		}
		void load();
		return () => controller.abort();
	}, [kind, history, version, onScopes, retry]);
	async function run(fn: () => Promise<void>) {
		work(true);
		say("");
		try {
			await fn();
			say(t("success"));
			move([]);
			refresh();
		} catch {
			say(t("failure"));
		} finally {
			work(false);
		}
	}
	return (
		<section className="flow">
			{prompt}
			{!inviteOnly && (
				<div className="controls">
					{(["invitations", "grants"] as const).map((k) => (
						<button
							type="button"
							aria-pressed={kind === k}
							disabled={busy}
							key={k}
							onClick={() => {
								setKind(k);
								move([]);
								say("");
							}}
						>
							{t(k)}
						</button>
					))}
				</div>
			)}
			<output>{notice}</output>
			{data === undefined ? (
				<Loading />
			) : !data ? (
				<>
					<p role="alert">{t("failure")}</p>
					<button type="button" onClick={() => again((n) => n + 1)}>
						{s("retry")}
					</button>
				</>
			) : (
				<>
					{kind === "invitations" && (
						<form
							className="panel flow"
							onChange={() => rotate(crypto.randomUUID())}
							onSubmit={async (e) => {
								e.preventDefault();
								const f = new FormData(e.currentTarget);
								const email = String(f.get("email"));
								if (!(await ask(t("confirmSend", { email })))) return;
								void run(async () => {
									checked(
										await api.POST("/api/v1/invitations", {
											body: {
												email,
												scope: String(f.get("scope")),
												role: roleName.parse(f.get("role")),
												idempotencyKey: key,
											},
										}),
									);
									rotate(crypto.randomUUID());
								});
							}}
						>
							<label>
								{t("email")}
								<input type="email" required name="email" />
							</label>
							<ScopePicker
								scopes={
									inviteOnly === true
										? data.scopes
												.filter((v) => v.roles.includes("learner"))
												.map((v) => ({ ...v, roles: ["learner"] }))
										: data.scopes
								}
							/>
							<button className="action" type="submit" disabled={busy}>
								{t("inviteOne")}
							</button>
						</form>
					)}
					{!inviteOnly && (
						<>
							{!data.rows.length && <p>{s("hint")}</p>}
							{admin && kind === "grants" && data.rows.length > 0 && (
								<div className="grant-head">
									<span>{t("email")}</span>
									<span>{t("role")}</span>
									<span>{t("scope")}</span>
									<span>{s("grantStatus")}</span>
								</div>
							)}
							{data.rows.map((row) => (
								<article
									key={row.id}
									className={
										admin && kind === "grants" ? "grant-row" : "panel flow"
									}
								>
									<strong>{row.email}</strong>
									{admin && kind === "grants" ? (
										<>
											<span>{s(row.role)}</span>
											<span>
												{data.scopes.find((v) => v.id === row.scope)?.label ??
													row.scope}
											</span>
										</>
									) : (
										<span>
											{s(row.role)} ·{" "}
											{data.scopes.find((v) => v.id === row.scope)?.label ??
												row.scope}
										</span>
									)}
									<span>
										{row.state === "pending"
											? t("pendingMailStatus")
											: t(row.state)}
									</span>
									{!admin && row.memberId && (
										<code>
											{t("target")} · {row.memberId}
										</code>
									)}
									{kind === "invitations" &&
										["pending", "expired"].includes(row.state) && (
											<div className="controls">
												{(["resend", "cancel"] as const).map((action) => (
													<button
														key={action}
														type="button"
														disabled={busy}
														onClick={async () => {
															if (
																!(await ask(
																	t(
																		action === "cancel"
																			? "confirmRevoke"
																			: "confirmResend",
																		{ email: row.email },
																	),
																))
															)
																return;
															const params = { path: { id: row.id } };
															void run(async () => {
																checked(
																	action === "cancel"
																		? await api.POST(
																				"/api/v1/invitations/{id}/revoke",
																				{ params },
																			)
																		: await api.POST(
																				"/api/v1/invitations/{id}/resend",
																				{ params },
																			),
																);
															});
														}}
													>
														{t(action)}
													</button>
												))}
											</div>
										)}
									{!admin &&
										kind === "grants" &&
										row.role === "learner" &&
										row.memberId &&
										row.memberId !== self &&
										row.state === "active" && (
											<form
												className="flow"
												onSubmit={async (event) => {
													event.preventDefault();
													const reason = String(
														new FormData(event.currentTarget).get("reason"),
													).trim();
													const scope =
														data.scopes.find((v) => v.id === row.scope)
															?.label ?? row.scope;
													if (reason.length < 3) {
														say(t("reasonRequired"));
														return;
													}
													if (
														!(await ask(
															t("confirmScopeSuspension", {
																email: row.email,
																scope,
															}),
														))
													)
														return;
													void run(async () => {
														checked(
															await api.POST(
																"/api/v1/roles/grants/{id}/suspend",
																{
																	params: { path: { id: row.id } },
																	body: { reason },
																},
															),
														);
													});
												}}
											>
												<label>
													{t("reason")}
													<input
														name="reason"
														required
														minLength={3}
														maxLength={200}
													/>
												</label>
												<button
													type="submit"
													className="action"
													disabled={busy}
												>
													{t("suspendScope")}
												</button>
											</form>
										)}
									{admin && kind === "grants" && (
										<>
											<button
												type="button"
												onClick={() => inspectGrant(row.id)}
											>
												{s("inspectGrant")}
											</button>
											{inspect === row.id && (
												<Dialog
													open
													onOpenChange={(v) => {
														if (!v) inspectGrant(undefined);
													}}
												>
													<DialogContent>
														<DialogTitle>{s("scopedGrant")}</DialogTitle>
														<strong>{row.email}</strong>
														<p>
															{s(row.role)} ·{" "}
															{data.scopes.find((v) => v.id === row.scope)
																?.label ?? row.scope}
														</p>
														<p>{t(row.state)}</p>
														{row.memberId &&
															row.memberId !== self &&
															row.state === "active" && (
																<form
																	className="flow"
																	onSubmit={async (e) => {
																		e.preventDefault();
																		const reason = String(
																			new FormData(e.currentTarget).get(
																				"reason",
																			),
																		);
																		if (
																			await ask(
																				t("confirmRemove", {
																					email: row.email,
																					role: s(row.role),
																				}),
																			)
																		)
																			void run(async () => {
																				checked(
																					await api.POST(
																						"/api/v1/roles/grants/{id}/revoke",
																						{
																							params: { path: { id: row.id } },
																							body: { reason },
																						},
																					),
																				);
																			});
																	}}
																>
																	<label>
																		{t("reason")}
																		<input
																			required
																			name="reason"
																			minLength={3}
																			maxLength={200}
																		/>
																	</label>
																	<button type="submit" disabled={busy}>
																		{t("remove")}
																	</button>
																</form>
															)}
													</DialogContent>
												</Dialog>
											)}
										</>
									)}
								</article>
							))}
							<div className="between">
								<button
									type="button"
									disabled={busy || !history.length}
									onClick={() => move(history.slice(0, -1))}
								>
									{t("previous")}
								</button>
								<button
									type="button"
									disabled={busy || !data.next}
									onClick={() => data.next && move([...history, data.next])}
								>
									{t("next")}
								</button>
							</div>
						</>
					)}
				</>
			)}
		</section>
	);
}
