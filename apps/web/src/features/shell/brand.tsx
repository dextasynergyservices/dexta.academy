import { useTranslation } from "react-i18next";

export function Brand({
	compact,
	mobile,
	inline,
}: {
	compact?: boolean;
	mobile?: boolean;
	inline?: boolean;
}) {
	const { t } = useTranslation("shell");
	return (
		<div
			className={`brand${mobile ? " mobile" : ""}${inline ? " brand-inline" : ""}`}
		>
			<span className="brand-mark" aria-hidden="true">
				D
			</span>
			{compact ? (
				<span className="sr-only">{t("brand")}</span>
			) : inline ? (
				t("brand")
			) : (
				<span className="brand-word">
					DEXTA <span>Academy</span>
				</span>
			)}
		</div>
	);
}
