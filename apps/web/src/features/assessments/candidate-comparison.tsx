import { releasedPair } from "@dexta/pkg-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
export function CandidateComparison({
	left,
	right,
	close,
}: {
	left: string;
	right: string;
	close: () => void;
}) {
	const { t } = useTranslation("assessments");
	const [data, set] = useState<ReturnType<typeof releasedPair.parse> | null>();
	const [tick, bump] = useState(0);
	useEffect(() => {
		const hide = () => {
			if (document.hidden) close();
		};
		document.addEventListener("visibilitychange", hide);
		return () => document.removeEventListener("visibilitychange", hide);
	}, [close]);
	useEffect(() => {
		const controller = new AbortController();
		const { signal } = controller;
		api
			.GET("/api/v1/talent-cases/comparison", {
				params: { query: { left, right } },
				cache: "no-store",
				signal: AbortSignal.any([
					signal,
					AbortSignal.timeout(tick ? 30000 : 20000),
				]),
			})
			.then((r) => {
				const result = releasedPair.parse(r.data);
				if (!signal.aborted) set(result);
			})
			.catch(() => {
				if (!signal.aborted) set(null);
			});
		return () => controller.abort();
	}, [left, right, tick]);
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open) close();
			}}
		>
			<DialogContent className="modal flow graduate-pair">
				<DialogTitle>{t("compareTwo")}</DialogTitle>
				<p>{t("compareHelp")}</p>
				{data === undefined ? (
					<p role="status">{t("loading")}</p>
				) : data === null ? (
					<p role="alert">
						{t("compareError")}{" "}
						<button
							type="button"
							onClick={() => {
								set(undefined);
								bump(tick + 1);
							}}
						>
							{t("retry")}
						</button>
					</p>
				) : (
					<div className="pair-grid">
						{data.map((x) => (
							<section key={x.id}>
								<h3>{x.name}</h3>
								<small>{x.track}</small>
								<div>
									<small>{t("overall")}</small>
									<strong>{x.overall.toFixed(2)}%</strong>
									<small>{t("defence")}</small>
									<strong>{x.defence}%</strong>
								</div>
								{!x.skills.length && <p>{t("none")}</p>}
								{x.skills.map((v) => (
									<div key={v.skill}>
										<b>{v.skill}</b>
										<small>
											{v.baseline === null
												? t("missingEntry")
												: t("entryLevel", { level: v.baseline })}
										</small>
										<strong>{t("verifiedLevel", { level: v.current })}</strong>
										<progress max={4} aria-label={v.skill} value={v.current} />
									</div>
								))}
								<h4>{t("publishedProjects")}</h4>
								{!x.projects.length && <small>{t("noScore")}</small>}
								{x.projects.map((p) => (
									<div key={p.id}>
										{p.title}
										<strong>{p.score}%</strong>
									</div>
								))}
							</section>
						))}
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
