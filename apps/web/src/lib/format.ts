export function cohortTime(date: Date, locale: string) {
	const display = new Intl.DateTimeFormat(locale, {
		timeZone: "Africa/Lagos",
		weekday: "long",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).format(date);
	return `${display} WAT`;
}
