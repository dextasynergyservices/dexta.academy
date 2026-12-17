import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Inbox, WifiOff, LockKeyhole, Clock, AlertCircle } from "lucide-react";
export type ProblemState =
	| "offline"
	| "error"
	| "empty"
	| "restricted"
	| "closed"
	| "notFound"
	| "timeout";
export function Loading() {
	const { t } = useTranslation();
	const [expired, setExpired] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setExpired(true), 10000);
		return () => clearTimeout(timer);
	}, []);
	if (expired)
		return <Problem state="timeout" retry={() => location.reload()} />;
	return (
		<section aria-busy="true" className="flow">
			<output className="sr-only">{t("loading")}</output>
			<Skeleton className="h-10 w-2/5" />
			<div className="columns">
				<Skeleton className="h-64" />
				<Skeleton className="h-64" />
			</div>
			<Skeleton className="h-44" />
		</section>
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
									: "timeout",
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
