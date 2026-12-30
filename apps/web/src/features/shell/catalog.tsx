import { useTranslation } from "react-i18next";
import { Toaster, toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChoiceField } from "@/components/ui/choice-field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusLabel } from "@/components/ui/status-label";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { roles } from "./navigation";
import { Preferences } from "./preferences";
export default function Catalog() {
	const { t } = useTranslation();
	return (
		<main className="flow identity specimens">
			<p>{t("previewHint")}</p>
			<h1>{t("catalog")}</h1>
			<section className="panel flow">
				<h2 style={{ fontFamily: "Fraunces,Georgia,serif" }}>Fraunces</h2>
				<p>Plus Jakarta Sans · {t("brand")}</p>
				<p style={{ fontFamily: "var(--font-reading, Faustina, serif)" }}>
					Faustina · {t("offlineHint")}
				</p>
				<strong
					style={{
						fontFamily: "var(--font-metric, 'Exo 2', sans-serif)",
						fontSize: "2rem",
					}}
				>
					Exo 2 · 81.55%
				</strong>
				<div className="controls">
					{[4, 8, 12, 16, 24, 32].map((n) => (
						<span key={n}>
							<span
								style={{
									display: "block",
									background: "currentColor",
									height: 8,
									width: n,
								}}
							/>
							{n}px
						</span>
					))}
				</div>
				<div className="panel shadow-sm">{t("surface")}</div>
				<div className="controls">
					<StatusLabel tone="success">{t("programActive")}</StatusLabel>
					<StatusLabel tone="warning">{t("pendingCheck")}</StatusLabel>
					<StatusLabel tone="error">{t("needsHelp")}</StatusLabel>
				</div>
			</section>
			<Preferences />
			<form
				className="flow panel"
				onSubmit={(e) => {
					e.preventDefault();
					toast(t("valid"));
				}}
			>
				<label htmlFor="catalog-search">
					{t("search")}
					<Input id="catalog-search" required />
				</label>
				<label htmlFor="catalog-date">
					{t("date")}
					<Input id="catalog-date" type="date" required />
				</label>
				<ChoiceField label={t("role")} name="role" defaultValue="learner">
					{roles.map((role) => (
						<option key={role} value={role}>
							{t(role)}
						</option>
					))}
				</ChoiceField>
				<label>
					<input type="checkbox" required />
					{t("previewHint")}
				</label>
				<TooltipProvider>
					<Tooltip>
						<TooltipTrigger>{t("hintLabel")}</TooltipTrigger>
						<TooltipContent>{t("previewHint")}</TooltipContent>
					</Tooltip>
				</TooltipProvider>
				<Button type="submit">{t("validate")}</Button>
				<Button disabled aria-busy="true">
					{t("loading")}
				</Button>
				<Toaster />
			</form>
			<div className="columns">
				{(
					[
						"home",
						"learn",
						"profile",
						"reports",
						"overview",
						"projects",
					] as const
				).map((k, i) => (
					<section className="panel flow" aria-busy="true" key={k}>
						<h2>{t(k)}</h2>
						<Skeleton className="h-6 w-1/2" />
						{Array.from({ length: i + 1 }, (_, n) => (
							<Skeleton key={String(n + 1)} className="h-10 w-full" />
						))}
					</section>
				))}
			</div>
		</main>
	);
}
