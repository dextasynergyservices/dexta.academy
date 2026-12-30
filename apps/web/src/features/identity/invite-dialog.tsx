import { preview, roleName } from "@dexta/pkg-contracts";
import {
	ArrowLeft,
	Download,
	FileUp,
	History,
	MailPlus,
	UsersRound,
} from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePrompt } from "@/components/ui/prompt";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { issue } from "@/lib/feedback";
import { checked } from "./client";
import { Directory, type Scope, ScopePicker } from "./directory";
import "./invite-dialog.css";

export function InviteDialog({
	self,
	scopes,
	close,
}: {
	self: string;
	scopes: Scope[];
	close: () => void;
}) {
	const { t } = useTranslation("identity");
	const { t: s } = useTranslation("shell");
	const [busy, work] = useState(false);
	const [version, bump] = useState(0);
	const refresh = () => bump((n) => n + 1);
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !busy) close();
			}}
		>
			<DialogContent
				mobileEditor
				className="invite-dialog"
				showCloseButton={!busy}
			>
				<DialogTitle>{s("inviteUser")}</DialogTitle>
				<Tabs defaultValue="individual">
					<TabsList inert={busy} aria-label={s("inviteUser")}>
						{(
							[
								["individual", MailPlus],
								["bulkInvite", UsersRound],
								["inviteHistory", History],
							] as const
						).map(([key, Icon]) => (
							<TabsTrigger key={key} value={key}>
								<Icon aria-hidden />
								{t(key)}
							</TabsTrigger>
						))}
					</TabsList>
					<TabsContent value="individual" keepMounted>
						<p className="invite-hint">{t("inviteIntro")}</p>
						<Directory
							self={self}
							admin
							inviteOnly="staff"
							version={0}
							refresh={refresh}
							onBusy={work}
						/>
					</TabsContent>
					<TabsContent value="bulkInvite" keepMounted>
						<BulkInvite scopes={scopes} refresh={refresh} onBusy={work} />
					</TabsContent>
					<TabsContent value="inviteHistory">
						<Directory
							self={self}
							admin
							historyOnly
							version={version}
							refresh={refresh}
							onBusy={work}
						/>
					</TabsContent>
				</Tabs>
			</DialogContent>
		</Dialog>
	);
}

type Row = ReturnType<typeof preview.parse>["rows"][number] & {
	key: string;
	queued?: boolean;
};
const header = "email,role,scope";
export function BulkInvite({
	scopes,
	refresh,
	onBusy,
}: {
	scopes: Scope[];
	refresh: () => void;
	onBusy?: (value: boolean) => void;
}) {
	const { t } = useTranslation("identity");
	const { t: s } = useTranslation("shell");
	const { ask, prompt } = usePrompt();
	const inFlight = useRef(false);
	const [text, edit] = useState("");
	const input = useRef<HTMLTextAreaElement>(null);
	const summary = useRef<HTMLOutputElement>(null);
	const [rows, show] = useState<Row[]>([]);
	const [busy, work] = useState(false);
	const [error, fail] = useState("");
	const lines = text.trim().split(/\r?\n/);
	const mixed = lines[0] === header;
	const hasHeader = lines[0]?.toLowerCase() === "email" || mixed;
	const ready = rows.filter((r) => r.valid && !r.queued);
	const queued = rows.filter((r) => r.queued).length;
	function reset() {
		show([]);
		fail("");
	}
	function lock(value: boolean) {
		inFlight.current = value;
		work(value);
		onBusy?.(value);
	}
	async function upload(file: File) {
		reset();
		if (!file.name.toLowerCase().endsWith(".csv") || file.size > 50000)
			return fail(t("invalidCsvFile"));
		lock(true);
		try {
			const csv = await file.text();
			if (!csv.trim() || csv.includes("\0")) return fail(t("invalidCsvFile"));
			edit(csv.trim());
		} catch {
			fail(t("invalidCsvFile"));
		} finally {
			lock(false);
		}
	}
	async function validate(form: FormData) {
		if (inFlight.current) return;
		const addresses = lines.slice(hasHeader ? 1 : 0);
		if (
			!text.trim() ||
			(!mixed && addresses.some((line) => line.includes(",")))
		)
			return fail(t("csvHelp"));
		const csv = mixed
			? text.trim()
			: [
					header,
					...addresses.map((email) =>
						[email.trim(), form.get("role"), form.get("scope")].join(","),
					),
				].join("\n");
		if (csv.length > 50000 || csv.split("\n").length > 101 || csv === header)
			return fail(t("csvHelp"));
		reset();
		lock(true);
		try {
			const data = checked(
				await api.POST("/api/v1/invitations/preview", {
					body: { csv },
					signal: AbortSignal.timeout(20000),
				}),
			);
			show(
				preview
					.parse(data)
					.rows.map((row) => ({ ...row, key: crypto.randomUUID() })),
			);
			requestAnimationFrame(() => summary.current?.focus());
		} catch (e) {
			fail(s(issue(e)));
		} finally {
			lock(false);
		}
	}
	async function send() {
		if (
			busy ||
			!ready.length ||
			!(await ask(t("confirmGroup", { total: ready.length })))
		)
			return;
		if (inFlight.current) return;
		lock(true);
		fail("");
		try {
			for (const row of ready) {
				checked(
					await api.POST("/api/v1/invitations", {
						body: {
							email: row.email,
							scope: row.scope,
							role: roleName.parse(row.role),
							idempotencyKey: row.key,
						},
						signal: AbortSignal.timeout(15000),
					}),
				);
				show((current) =>
					current.map((item) =>
						item.key === row.key ? { ...item, queued: true } : item,
					),
				);
			}
		} catch {
			fail(t("sendInterrupted"));
		} finally {
			refresh();
			lock(false);
		}
	}
	return (
		<div className="invite-bulk flow">
			{prompt}
			<form
				hidden={rows.length > 0}
				className="flow"
				onSubmit={(e) => {
					e.preventDefault();
					void validate(new FormData(e.currentTarget));
				}}
			>
				<fieldset
					disabled={busy}
					onChange={(e) => {
						if (
							!(
								e.target instanceof HTMLInputElement && e.target.type === "file"
							)
						)
							reset();
					}}
					className="flow"
				>
					<div className="invite-files">
						<label>
							<FileUp size={18} />
							{t("uploadCsv")}
							<input
								type="file"
								accept=".csv,text/csv"
								onChange={(e) => {
									const file = e.target.files?.[0];
									e.target.value = "";
									if (file) void upload(file);
								}}
							/>
						</label>
						<a
							download="dexta-invitations.csv"
							href="data:text/csv;charset=utf-8,email%0D%0A"
						>
							<Download size={16} />
							{t("template")}
						</a>
					</div>
					<label>
						{t("inviteAddresses")}
						<textarea
							ref={input}
							required
							rows={4}
							maxLength={50000}
							value={text}
							onChange={(e) => edit(e.target.value)}
							placeholder={"name@example.com\ncolleague@example.com"}
						/>
					</label>
					<p className="invite-hint">{t("csvHelp")}</p>
					{!mixed && <ScopePicker scopes={scopes} />}
				</fieldset>
				{!rows.length && (
					<button
						className="action"
						type="submit"
						disabled={busy || !text.trim()}
					>
						{busy ? t("checkingCsv") : t("preview")}
					</button>
				)}
			</form>
			{error && <p role="alert">{error}</p>}
			{rows.length > 0 && (
				<>
					<button
						type="button"
						className="invite-edit"
						disabled={busy}
						onClick={() => {
							if (queued) {
								const remaining = rows
									.filter((row) => !row.queued)
									.map((row) => lines[row.line - (hasHeader ? 1 : 2)]);
								if (mixed && remaining.length) remaining.unshift(header);
								edit(remaining.join("\n"));
							}
							reset();
							requestAnimationFrame(() => input.current?.focus());
						}}
					>
						<ArrowLeft size={16} />
						{t(queued === rows.length ? "newBatch" : "editBatch")}
					</button>
					<output ref={summary} tabIndex={-1}>
						{t("previewTotals", {
							ready: ready.length,
							invalid: rows.length - ready.length - queued,
							queued,
						})}
					</output>
					{(busy || queued > 0) && (
						<progress
							aria-label={t("pendingMail")}
							max={queued + ready.length || 1}
							value={queued}
						/>
					)}
					<ol className="invite-preview">
						{rows.map((row) => {
							const role = roleName.safeParse(row.role);
							return (
								<li key={row.key} data-valid={row.valid}>
									<span>
										<strong>{row.email || "—"}</strong>
										<small>
											{t("csvRow", { line: row.line - (hasHeader ? 0 : 1) })} ·{" "}
											{role.success ? s(role.data) : row.role} ·{" "}
											{scopes.find((scope) => scope.id === row.scope)?.label ??
												row.scope}
										</small>
									</span>
									<b>
										{t(
											row.queued ? "pendingMail" : row.valid ? "ready" : "bad",
										)}
									</b>
								</li>
							);
						})}
					</ol>
					{ready.length > 0 && (
						<div className="dialog-actions">
							<button
								aria-busy={busy}
								className="action"
								type="button"
								disabled={busy}
								onClick={send}
							>
								{t("sendGroup", { total: ready.length })}
							</button>
						</div>
					)}
				</>
			)}
		</div>
	);
}
