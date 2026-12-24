import { announcements, type Channel, chatFiles } from "@dexta/pkg-contracts";
import { Link } from "@tanstack/react-router";
import { Download as Arrow, ArrowLeft, Ban, Paperclip } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useListWindow } from "../pagination";
import { useRead, useWrite } from "../teams/data";

export function DirectBlock({
	room,
	refresh,
}: {
	room: Channel;
	refresh: () => void;
}) {
	const { t } = useTranslation("discussions");
	const [open, show] = useState(false);
	const write = useWrite(() => {
		show(false);
		refresh();
	});
	const label = t(room.blocked ? "unblock" : "block");
	return (
		<>
			<button
				type="button"
				aria-label={label}
				title={label}
				onClick={() => show(true)}
			>
				<Ban size={17} />
				{room.blocked && label}
			</button>
			<Dialog open={open} onOpenChange={show}>
				<DialogContent>
					<DialogTitle>{label}</DialogTitle>
					<p>{room.title}</p>
					{!room.blocked && <p>{t("blockHint")}</p>}
					{write.error}
					<div className="qa-actions">
						<button type="button" onClick={() => show(false)}>
							{t("cancel")}
						</button>
						<button
							type="button"
							className="action"
							disabled={write.busy}
							onClick={() =>
								void write.send(() =>
									api.POST("/api/v1/channels/{id}/block", {
										params: { path: { id: room.id } },
										body: { blocked: !room.blocked },
										signal: AbortSignal.timeout(12000),
									}),
								)
							}
						>
							{t("confirm")}
						</button>
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
}

export function AttachmentPicker({
	id,
	choose,
}: {
	id: string;
	choose: (file: string) => void;
}) {
	const { t, i18n } = useTranslation("discussions");
	const [open, show] = useState(false);
	const pager = useListWindow(id);
	const files = useRead(
		open ? pager.key : "",
		(signal) =>
			api.GET("/api/v1/channels/{id}/files", {
				params: { query: pager.query, path: { id } },
				signal,
			}),
		chatFiles,
	);
	return (
		<>
			<button
				type="button"
				aria-label={t("files")}
				title={t("files")}
				onClick={() => {
					files.reload();
					show(true);
				}}
			>
				<Paperclip size={18} />
			</button>
			<Dialog open={open} onOpenChange={show}>
				<DialogContent>
					<DialogTitle>{t("files")}</DialogTitle>
					<div className="qa-form">
						{files.state}
						{files.data?.length === 0 && <p>{t("noFiles")}</p>}
						{pager.rows(files.data)?.map((x) => (
							<button
								type="button"
								className="qa-item"
								key={x.id}
								onClick={() => {
									choose(x.id);
									show(false);
								}}
							>
								<strong>
									{x.mime} · {Math.ceil(x.bytes / 1024)} KiB
								</strong>
								<small>
									{new Date(x.at).toLocaleString(i18n.language, {
										timeZone: "Africa/Lagos",
									})}{" "}
									WAT · {x.id.slice(0, 8)}
								</small>
							</button>
						))}
						{pager.controls(files.data)}
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
}

export function Download({ id }: { id: string }) {
	const { t } = useTranslation("discussions");
	const write = useWrite(() => {});
	return (
		<>
			<button
				type="button"
				disabled={write.busy}
				onClick={() =>
					void write.send(async () => {
						const r = await api.POST("/api/v1/messages/{id}/download", {
							params: { path: { id } },
							signal: AbortSignal.timeout(12000),
						});
						if (!r.data?.url.startsWith("https://")) throw new Error();
						window.location.assign(r.data.url);
						return r;
					})
				}
			>
				<Arrow size={15} />
				{t("download")}
			</button>
			{write.error}
		</>
	);
}

export function Notices({ room }: { room: Channel }) {
	const { t, i18n } = useTranslation("discussions");
	const { t: chat } = useTranslation("community");
	const pager = useListWindow(room.id);
	const list = useRead(
		pager.key,
		(signal) =>
			api.GET("/api/v1/channels/{id}/announcements", {
				params: { query: pager.query, path: { id: room.id } },
				signal,
			}),
		announcements,
	);
	return (
		<section className="qa-panel">
			<header className="chat-row">
				<Link className="chat-back" to="." hash="" aria-label={chat("back")}>
					<ArrowLeft size={18} />
				</Link>
				<div>
					<h2>{t("announcements")}</h2>
					<small>
						{room.title} · {room.context}
					</small>
				</div>
			</header>
			{list.state}
			{list.data?.length === 0 && <p>{t("noNotices")}</p>}
			{pager.rows(list.data)?.map((x) => (
				<article key={x.id} className="qa-post">
					<small>
						{new Date(x.at).toLocaleString(i18n.language, {
							timeZone: "Africa/Lagos",
						})}{" "}
						WAT
					</small>
					<p>{t(x.kind === "migration" ? "migration" : "notice")}</p>
				</article>
			))}
			{pager.controls(list.data)}
		</section>
	);
}
