import { useTranslation } from "react-i18next";
import { displayDate } from "../learning/month";

export function AcademicTime({
	stamp,
	dateOnly = false,
}: {
	stamp: string;
	dateOnly?: boolean;
}) {
	const { i18n } = useTranslation("assessments");
	const text = displayDate(stamp, i18n.language, {
		dateStyle: "medium",
		timeStyle: dateOnly ? undefined : "medium",
	});
	return <time dateTime={stamp}>{dateOnly ? text : `${text} WAT`}</time>;
}
