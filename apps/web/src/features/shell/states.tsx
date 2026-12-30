import type { Issue } from "@/lib/feedback";
import "./feedback.css";
import { Link } from "@tanstack/react-router";
import {
	AlertCircle,
	CircleCheck,
	Clock,
	Inbox,
	LockKeyhole,
	WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
export function Success({ children }: { children: React.ReactNode }) {
	return (
		<output className="saved-notice">
			<CircleCheck size={18} aria-hidden />
			{children}
		</output>
	);
}
export type ProblemState =
	| "offline"
	| "error"
	| "empty"
	| "restricted"
	| "closed"
	| "notFound"
	| "timeout";
export function Loading({ layout = "dashboard" }: { layout?: Layout } = {}) {
	const [expired, setExpired] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setExpired(true), 10000);
		return () => clearTimeout(timer);
	}, []);
	if (expired)
		return <Problem state="timeout" retry={() => location.reload()} />;
	return <Placeholder layout={layout} />;
}
type Layout = "dashboard" | "rows" | "table" | "profile" | "lesson" | "form";
export function Placeholder({ layout }: { layout: Layout }) {
	const { t } = useTranslation();
	const row = layout === "table" || layout === "rows";
	return (
		<div
			className="loading-shape"
			data-layout={layout}
			role="status"
			aria-busy="true"
			aria-label={t("loading")}
		>
			{layout !== "rows" && <Skeleton className="shape-title" />}
			{layout === "dashboard" && (
				<div className="shape-metrics">
					{[1, 2, 3].map((n) => (
						<Skeleton key={n} />
					))}
				</div>
			)}
			{layout === "profile" && <Skeleton className="shape-portrait" />}
			{layout === "form" && <Skeleton className="shape-title" />}
			{layout === "table" && <Skeleton className="shape-bar" />}
			{(row ? [1, 2, 3, 4] : [1, 2, 3]).map((n) => (
				<div className="shape-row" key={n}>
					{row && <Skeleton className="shape-avatar" />}
					<div>
						<Skeleton />
						<Skeleton />
					</div>
					{layout === "table" && (
						<>
							<Skeleton />
							<Skeleton />
						</>
					)}
				</div>
			))}
		</div>
	);
}
export function Feedback({
	error,
	retry,
}: {
	error: Issue;
	retry?: () => void;
}) {
	const { t } = useTranslation();
	return (
		<div className="issue-panel" role="alert">
			<AlertCircle size={18} aria-hidden />
			<span>{t(error)}</span>
			{retry && error !== "denied" && error !== "sessionExpired" && (
				<button className="under" type="button" onClick={retry}>
					{t("retry")}
				</button>
			)}
		</div>
	);
}
export function Problem({
	state,
	retry,
}: {
	state: ProblemState;
	retry?: () => void;
}) {
	const { t } = useTranslation();
	const Icon =
		state === "offline"
			? WifiOff
			: state === "empty"
				? Inbox
				: state === "restricted"
					? LockKeyhole
					: state === "closed"
						? Clock
						: AlertCircle;
	return (
		<section className="panel center" aria-live="polite" aria-atomic="true">
			<Icon size={32} />
			<h2>{t(state)}</h2>
			<p>
				{t(
					state === "offline"
						? "offlineHint"
						: state === "empty"
							? "hint"
							: state === "closed"
								? "closedHint"
								: state === "restricted"
									? "denied"
									: state === "timeout"
										? "readTimeout"
										: "readFailed",
				)}
			</p>
			{retry ? (
				<Button onClick={retry}>{t("retry")}</Button>
			) : (
				<Link to="/" className="action">
					{t("back")}
				</Link>
			)}
		</section>
	);
}
