import { accessSort, directory, roleName } from "@dexta/pkg-contracts";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { ChoiceField } from "@/components/ui/choice-field";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePrompt } from "@/components/ui/prompt";
import { StatusLabel } from "@/components/ui/status-label";
import { api } from "@/lib/api";
import { type Issue, issue } from "@/lib/feedback";
import { FilterSheet, usePhoneFilters } from "../filter-sheet";
import { ActiveFilters, SortLabel, useChoice } from "../list-tools";
import { CursorPager, usePageSize } from "../pagination";
import { Feedback, Loading } from "../shell/states";
import { checked } from "./client";

type Data = z.infer<typeof directory>;
export type Scope = Data["scopes"][number];
export function ScopePicker({ scopes }: { scopes: Scope[] }) {
	const { t } = useTranslation("identity"),
		{ t: s } = useTranslation("shell");
	const [scope, pick] = useState("");
	const current = scopes.find((v) => v.id === scope);
	return (
		<>
			<ChoiceField
				label={t("scope")}
				name="scope"
				required
				value={current?.id ?? ""}
				onChange={(e) => pick(e.target.value)}
			>
				<option value="">{t("chooseScope")}</option>
				{scopes.map((v) => (
					<option value={v.id} key={v.id}>
						{v.label}
					</option>
				))}
			</ChoiceField>
			<ChoiceField
				label={t("role")}
				name="role"
				key={scope}
				required
				disabled={!current}
			>
				<option value="">{t("chooseRole")}</option>
				{current?.roles.map((r) => (
					<option key={r} value={r}>
						{s(r)}
					</option>
				))}
			</ChoiceField>
		</>
	);
}
export function Directory({
	member,
	inviteOnly = false,
	historyOnly = false,
	onBusy,
	admin,
	self,
	version,
	onScopes,
	refresh,
}: {
	member?: string;
	inviteOnly?: boolean | "staff";
	historyOnly?: boolean;
	onBusy?: (value: boolean) => void;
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
		admin && !inviteOnly && !historyOnly ? "grants" : "invitations",
	);
	const [size, resize] = usePageSize();
	const [q, search] = useState("");
	const mobileFilters = usePhoneFilters();
	const allowedRoles = roleName.options.filter(
		(r) =>
			admin ||
			(kind === "invitations"
				? r === "learner"
				: r !== "admin" && r !== "talent"),
	);
	const sortLabels = [
		t("emailUp"),
		t("emailDown"),
		s("stateUp"),
		s("stateDown"),
	];
	const [role, choose] = useState<"" | (typeof roleName.options)[number]>("");
	const [sort, order] = useChoice("accessSort", accessSort.options, "email");
	const header = (field: "email" | "state", label: string) => (
		<SortLabel
			label={label}
			direction={
				sort === field ? "asc" : sort === `-${field}` ? "desc" : undefined
			}
			change={() => {
				order(sort === field ? `-${field}` : field);
				move([]);
			}}
		/>
	);
	const [history, move] = useState<string[]>([]);
	const pending = useRef(false);
	const [failure, fail] = useState<Issue>();
	const [data, set] = useState<Data | null>();
	const [busy, work] = useState(false),
		[notice, say] = useState("");
	const [retry, again] = useState(0);
	const [key, rotate] = useState(() => crypto.randomUUID());
	// biome-ignore lint/correctness/useExhaustiveDependencies: version and retry explicitly invalidate the current server page.
	useEffect(() => {
		const controller = new AbortController();
		set(undefined);
		const query = {
			q: q || undefined,
			role: role || undefined,
			sort,
			kind,
			member: kind === "grants" ? member : undefined,
			size,
			after: history.at(-1),
		};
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
			} catch (e) {
				if (!controller.signal.aborted) {
					fail(issue(e));
					set(null);
					onScopes?.([]);
				}
			}
		}
		const timer = setTimeout(() => void load(), q ? 220 : 0);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [member, kind, size, history, version, onScopes, retry, q, role, sort]);
	async function run(fn: () => Promise<void>) {
		if (pending.current) return;
		pending.current = true;
		work(true);
		onBusy?.(true);
		say("");
		try {
			await fn();
			say(t(inviteOnly ? "pendingMail" : "success"));
			move([]);
			refresh();
		} catch (e) {
			say(s(issue(e, true)));
		} finally {
			pending.current = false;
			work(false);
			onBusy?.(false);
		}
	}
	return (
		<section className="flow">
			{prompt}
			{admin && kind === "grants" && <h3>{t("grants")}</h3>}
			{!admin && !member && !inviteOnly && (
				<div className="controls">
					{(["invitations", "grants"] as const).map((k) => (
						<button
							type="button"
							aria-pressed={kind === k}
							disabled={busy}
							key={k}
							onClick={() => {
								setKind(k);
								search("");
								choose("");
								move([]);
								say("");
							}}
						>
							{t(k)}
						</button>
					))}
				</div>
			)}
			{!member && !inviteOnly && (
				<>
					<div className="list-toolbar access-filters">
						<input
							type="search"
							value={q}
							placeholder={t("findAccess")}
							aria-label={t("findAccess")}
							maxLength={100}
							onChange={(e) => {
								search(e.target.value);
								move([]);
							}}
						/>
						{mobileFilters ? (
							<FilterSheet
								apply={() => move([])}
								groups={[
									{
										label: t("allRoles"),
										value: role,
										options: [
											{ value: "", label: t("allRoles") },
											...allowedRoles.map((value) => ({
												value,
												label: s(value),
											})),
										],
										change: (value) =>
											choose(roleName.safeParse(value).data ?? ""),
									},
									{
										label: s("sortRecords"),
										value: sort,
										options: accessSort.options.map((value, i) => ({
											value,
											label: sortLabels[i],
										})),
										change: (value) => order(accessSort.parse(value)),
									},
								]}
							/>
						) : (
							<>
								<select
									value={role}
									aria-label={t("allRoles")}
									onChange={(e) => {
										choose(roleName.safeParse(e.target.value).data ?? "");
										move([]);
									}}
								>
									<option value="">{t("allRoles")}</option>
									{allowedRoles.map((r) => (
										<option key={r} value={r}>
											{s(r)}
										</option>
									))}
								</select>
								<select
									value={sort}
									aria-label={s("sortRecords")}
									onChange={(e) => {
										order(accessSort.parse(e.target.value));
										move([]);
									}}
								>
									{accessSort.options.map((x, i) => (
										<option value={x} key={x}>
											{sortLabels[i]}
										</option>
									))}
								</select>
							</>
						)}
					</div>
					<ActiveFilters
						items={[
							q && {
								id: "query",
								label: q,
								remove: () => {
									search("");
									move([]);
								},
							},
							role && {
								label: s(role),
								remove: () => {
									choose("");
									move([]);
								},
							},
						]}
					/>
				</>
			)}
			{notice && <output>{notice}</output>}
			{data === undefined ? (
				<Loading layout="table" />
			) : !data ? (
				<Feedback
					error={failure ?? "readFailed"}
					retry={() => again((n) => n + 1)}
				/>
			) : (
				<>
					{kind === "invitations" && !historyOnly && (
						<form
							className={inviteOnly ? "flow" : "panel flow"}
							onChange={() => rotate(crypto.randomUUID())}
							onSubmit={async (e) => {
								e.preventDefault();
								const form = e.currentTarget;
								const f = new FormData(form);
								const email = String(f.get("email"));
								if (!(await ask(t("confirmSend", { email })))) return;
								void run(async () => {
									checked(
										await api.POST("/api/v1/invitations", {
											signal: AbortSignal.timeout(15000),
											body: {
												email,
												scope: String(f.get("scope")),
												role: roleName.parse(f.get("role")),
												idempotencyKey: key,
											},
										}),
									);
									form.reset();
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
							<div className="dialog-actions">
								<button
									className="action"
									type="submit"
									disabled={busy}
									aria-busy={busy}
								>
									{t("inviteOne")}
								</button>
							</div>
						</form>
					)}
					{!inviteOnly && (
						<>
							{!data.rows.length && (
								<p>
									{q || role
										? s("noFiltered")
										: historyOnly
											? t("emptyHistory")
											: member
												? t("noGrants")
												: s("hint")}
								</p>
							)}
							{admin && kind === "grants" && data.rows.length > 0 && (
								<div className="grant-head">
									{header("email", t("email"))}
									<span>{t("role")}</span>
									<span>{t("scope")}</span>
									{header("state", s("grantStatus"))}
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
									<StatusLabel
										tone={
											row.state === "active" || row.state === "accepted"
												? "success"
												: row.state === "pending"
													? "warning"
													: row.state === "suspended" ||
															row.state === "scopeSuspended"
														? "error"
														: "neutral"
										}
									>
										{row.state === "pending"
											? t("pendingMailStatus")
											: t(row.state)}
									</StatusLabel>
									{kind === "invitations" &&
										["pending", "expired"].includes(row.state) && (
											<div className="controls">
												{(["resend", "cancel"] as const).map((action) => (
													<button
														key={action}
														data-intent={
															action === "cancel" ? "danger" : undefined
														}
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
																	<button
																		type="submit"
																		data-intent="danger"
																		aria-busy={busy}
																		disabled={busy}
																	>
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
							{(history.length > 0 || data.next || data.rows.length > 10) && (
								<CursorPager
									history={history}
									move={move}
									size={size}
									resize={resize}
									next={data.next}
									busy={busy}
								/>
							)}
						</>
					)}
				</>
			)}
		</section>
	);
}
