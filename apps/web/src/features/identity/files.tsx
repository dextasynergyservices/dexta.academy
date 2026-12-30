import { fileList, upload } from "@dexta/pkg-contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { api } from "@/lib/api";
import { issue, RequestFailure } from "@/lib/feedback";
import { useListWindow } from "../pagination";
import { Placeholder, Success } from "../shell/states";
import { checked } from "./client";
export function PrivateFiles({
	scope,
	curriculum = false,
	admin,
}: {
	scope: string;
	admin: boolean;
	curriculum?: boolean;
}) {
	const { t } = useTranslation("identity");
	const lock = useRef(false);
	const { t: s } = useTranslation("shell");
	const [success, confirm] = useState("");
	const pager = useListWindow(scope);
	const { after, take } = pager.query;
	const [files, setFiles] = useState<z.infer<typeof fileList>["files"]>([]);
	const [loading, load] = useState(true);
	const [message, set] = useState("");
	const [busy, working] = useState(false);
	const [progress, update] = useState(0);
	const transfer = useRef<AbortController | null>(null);
	const [uploading, mark] = useState(false);
	const active = useRef<XMLHttpRequest | null>(null);
	const refresh = useCallback(async () => {
		const result = checked(
			await api.GET("/api/v1/files", {
				params: {
					query: {
						curriculum: curriculum || undefined,
						scope: admin ? undefined : scope,
						view: admin ? "review" : "own",
						after,
						take,
					},
				},
			}),
		);
		setFiles(
			fileList
				.parse(result)
				.files.filter((f) =>
					admin ? Boolean(f.reviewKey) : f.scope === scope && !f.reviewKey,
				),
		);
	}, [scope, admin, curriculum, after, take]);
	useEffect(() => {
		void refresh()
			.catch((e) => set(s(issue(e))))
			.finally(() => load(false));
		return () => {
			transfer.current?.abort();
			active.current?.abort();
		};
	}, [refresh, s]);
	async function run(work: () => Promise<void>, uploadingFile = false) {
		if (lock.current) return;
		lock.current = true;
		confirm("");
		set("");
		working(true);
		try {
			await work();
			if (uploadingFile) confirm(t("fileSaved"));
			try {
				await refresh();
			} catch (e) {
				set(s(issue(e)));
			}
		} catch (e) {
			set(
				transfer.current?.signal.aborted
					? t("cancelled")
					: e instanceof RequestFailure
						? s(issue(e, true))
						: uploadingFile
							? t("uploadFailed")
							: s(issue(e, true)),
			);
		} finally {
			lock.current = false;
			working(false);
			active.current = null;
			transfer.current = null;
			mark(false);
		}
	}
	async function send(file: File) {
		if (!file || file.size > 25000000 || !file.size) throw Error();
		const controller = new AbortController();
		transfer.current = controller;
		mark(true);
		update(0);
		const digest = await crypto.subtle.digest(
			"SHA-256",
			await file.arrayBuffer(),
		);
		const checksum = Array.from(new Uint8Array(digest), (v) =>
			v.toString(16).padStart(2, "0"),
		).join("");
		const body = upload.parse({
			scope,
			bytes: file.size,
			curriculum: curriculum || undefined,
			mime: file.type,
			checksum,
		});
		controller.signal.throwIfAborted();
		const { url, id } = checked(
			await api.POST("/api/v1/files/initiate", {
				body,
				signal: controller.signal,
			}),
		);
		controller.signal.throwIfAborted();
		await new Promise<void>((resolve, reject) => {
			const xhr = new XMLHttpRequest();
			active.current = xhr;
			xhr.open("PUT", url);
			xhr.timeout = 240000;
			xhr.setRequestHeader("Content-Type", file.type);
			xhr.setRequestHeader("If-None-Match", "*");
			xhr.setRequestHeader("x-amz-meta-sha256", checksum);
			xhr.upload.onprogress = (e) =>
				update(Math.round((100 * e.loaded) / file.size));
			xhr.onload = () =>
				xhr.status >= 200 && xhr.status < 300 ? resolve() : reject();
			xhr.onerror = xhr.onabort = xhr.ontimeout = () => reject();
			xhr.send(file);
		});
		mark(false);
		checked(
			await api.POST("/api/v1/files/{id}/complete", {
				params: { path: { id } },
			}),
		);
	}
	return (
		<section className="panel flow identity">
			<h2>{t("files")}</h2>
			{!admin && (
				<form
					className="flow"
					onSubmit={(e) => {
						e.preventDefault();
						const file = new FormData(e.currentTarget).get("file") as File;
						if (
							!file?.size ||
							file.size > 25000000 ||
							!upload.shape.mime.safeParse(file.type).success
						) {
							set(t("invalidFile"));
							return;
						}
						void run(() => send(file), true);
					}}
				>
					<p>{t("formats")}</p>
					<input
						aria-label={t("files")}
						required
						type="file"
						name="file"
						accept=".pdf,.png,.jpg,.jpeg,.webp"
					/>
					<button
						type="submit"
						className="action"
						aria-busy={busy}
						disabled={busy}
					>
						{t("upload")}
					</button>
					{uploading && (
						<>
							<progress aria-label={t("upload")} max={100} value={progress} />
							<button
								type="button"
								onClick={() => {
									transfer.current?.abort();
									active.current?.abort();
								}}
							>
								{t("stop")}
							</button>
						</>
					)}
				</form>
			)}
			{success && <Success>{success}</Success>}
			{message && <p role="alert">{message}</p>}{" "}
			{loading && <Placeholder layout="rows" />}
			{message && (
				<button
					type="button"
					disabled={busy}
					onClick={() => run(async () => {})}
				>
					{t("refresh")}
				</button>
			)}
			{!loading && !message && !files.length && <p>{t("noFiles")}</p>}
			{pager.rows(files)?.map((f) => {
				const params = { path: { id: f.id } };
				const state =
					(
						["pending", "quarantine", "ready", "rejected", "deleting"] as const
					).find((x) => x === f.state) ?? "pending";
				return (
					<article key={f.id} className="panel flow">
						<strong>
							{f.mime} · {f.bytes.toLocaleString()} B · {t(state)}
						</strong>
						<code>{admin ? f.reviewKey : f.id}</code>
						{admin ? (
							<form
								className="flow"
								onSubmit={(e) => {
									e.preventDefault();
									const values = Object.fromEntries(
										new FormData(e.currentTarget),
									);
									void run(async () => {
										checked(
											await api.POST("/api/v1/files/{id}/review", {
												params,
												body: {
													verifiedMime: upload.shape.mime.parse(values.mime),
													checksum: String(values.digest),
													reason: String(values.reason),
													approved: values.approve === "on",
												},
											}),
										);
										confirm(t("reviewSaved"));
									});
								}}
							>
								<p>{t("inspect")}</p>
								<label>
									{t("digest")}
									<input name="digest" pattern="[0-9a-f]{64}" required />
								</label>
								<select name="mime" required aria-label={t("formats")}>
									<option value="">{t("formats")}</option>
									{upload.shape.mime.options.map((m) => (
										<option key={m}>{m}</option>
									))}
								</select>
								<label>
									{t("reason")}
									<input name="reason" minLength={3} required />
								</label>
								<label>
									<input type="radio" required name="approve" value="on" />
									{t("verified")} · {t("approve")}
								</label>
								<label>
									<input type="radio" required name="approve" value="off" />
									{t("reject")}
								</label>
								<button type="submit" disabled={busy} className="action">
									{t("review")}
								</button>
							</form>
						) : (
							<div className="controls">
								{state === "pending" && (
									<button
										type="button"
										disabled={busy}
										onClick={() =>
											run(async () => {
												checked(
													await api.POST("/api/v1/files/{id}/complete", {
														params,
													}),
												);
											})
										}
									>
										{t("resume")}
									</button>
								)}
								{state === "ready" && (
									<>
										<button
											type="button"
											disabled={busy || f.attached}
											onClick={() =>
												run(async () => {
													checked(
														await api.POST("/api/v1/files/{id}/attach", {
															params,
														}),
													);
												})
											}
										>
											{t(f.attached ? "attached" : "attach")}
										</button>
										<button
											type="button"
											disabled={busy}
											onClick={() =>
												run(async () => {
													const { url } = checked(
														await api.POST("/api/v1/files/{id}/download-url", {
															params,
														}),
													);
													location.assign(url);
												})
											}
										>
											{t("download")}
										</button>
									</>
								)}
							</div>
						)}
					</article>
				);
			})}
			{pager.controls(files, busy)}
		</section>
	);
}
