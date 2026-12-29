import { gradingList } from "@dexta/pkg-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";

type Lead = ReturnType<typeof gradingList.parse>["items"][number];
export function GradingAccess({ track }: { track: string }) {
	const { t } = useTranslation("content");
	const [leads, set] = useState<Lead[]>([]);
	const [cursor, more] = useState<string>();
	const [next, move] = useState<string | null>();
	const [picked, pick] = useState<Lead>();
	const [reason, note] = useState("");
	const [status, show] = useState<
		"failedGrant" | "loadingGrant" | "savedGrant" | ""
	>("loadingGrant");
	const [tick, retry] = useState(0);
	useEffect(() => {
		let active = true;
		show("loadingGrant");
		api
			.GET("/api/v1/grading-assignments/{id}", {
				cache: tick ? "reload" : "no-store",
				params: { path: { id: track }, query: { after: cursor } },
				signal: AbortSignal.timeout(12000),
			})
			.then((r) => {
				if (!active) return;
				const p = gradingList.parse(r.data);
				set((old) => (cursor ? [...old, ...p.items] : p.items));
				move(p.next);
				show("");
			})
			.catch(() => {
				if (active) show("failedGrant");
			});
		return () => {
			active = false;
		};
	}, [track, cursor, tick]);
	return (
		<details className="panel flow">
			<summary>{t("gradingRights")}</summary>
			{leads.map((l) => (
				<p key={l.grant}>
					{l.name} ·{" "}
					<button
						disabled={!!picked || status === "loadingGrant"}
						type="button"
						onClick={() => pick(l)}
					>
						{t(l.enabled ? "removeGrant" : "giveGrant")}
					</button>
				</p>
			))}
			{next && (
				<button type="button" onClick={() => more(next)}>
					{t("moreGrants")}
				</button>
			)}
			{!leads.length && !status && <p>{t("noGrants")}</p>}
			{picked && (
				<form
					onSubmit={async (e) => {
						e.preventDefault();
						show("loadingGrant");
						try {
							const { grant, revision, enabled } = picked;
							const r = await api.POST("/api/v1/grading-assignments/{id}", {
								body: { grant, revision, enabled: !enabled, reason },
								params: { path: { id: track } },
								signal: AbortSignal.timeout(12000),
							});
							gradingList.parse(r.data);
							set((old) =>
								old.map((l) =>
									l.grant === grant
										? { ...l, revision: revision + 1, enabled: !enabled }
										: l,
								),
							);
							pick(undefined);
							note("");
							show("savedGrant");
						} catch {
							show("failedGrant");
						}
					}}
				>
					<label>
						{picked.name} · {t("grantReason")}
						<input
							required
							minLength={5}
							maxLength={500}
							value={reason}
							onChange={(e) => note(e.target.value)}
						/>
					</label>
					<button type="submit" disabled={status === "loadingGrant"}>
						{t(picked.enabled ? "removeGrant" : "giveGrant")}
					</button>
					<button
						type="button"
						disabled={status === "loadingGrant"}
						onClick={() => {
							pick(undefined);
							note("");
						}}
					>
						{t("cancelGrant")}
					</button>
				</form>
			)}
			{status && <output>{t(status)}</output>}
			{status === "failedGrant" && (
				<button
					type="button"
					onClick={() => {
						pick(undefined);
						more(undefined);
						retry(tick + 1);
					}}
				>
					{t("retryGrant")}
				</button>
			)}
		</details>
	);
}
