import { useTranslation } from "react-i18next";
import { Link } from "@tanstack/react-router";
import { Preferences } from "./preferences";
export function Entry({ title }: { title: "login" | "invite" | "reset" }) {
	const { t } = useTranslation();
	return (
		<main className="entry">
			<div className="panel flow">
				<div className="brand">
					<img src="/favicon.svg" width="36" alt="" />
					{t("brand")}
				</div>
				<h1>{t(title)}</h1>
				<p>{t("auth")}</p>
				<Preferences />
				{import.meta.env.DEV && (
					<Link className="action" to="/app/$page" params={{ page: "home" }}>
						{t("preview")}
					</Link>
				)}
			</div>
		</main>
	);
}
