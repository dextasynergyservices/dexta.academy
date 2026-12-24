import type { learnerWorkshops } from "@dexta/pkg-contracts";

const stamp = (date: string) =>
	new Date(date)
		.toISOString()
		.replace(/[-:]/g, "")
		.replace(/\.\d{3}Z$/, "Z");
const escapeText = (value: string) =>
	value
		.replace(/\\/g, "\\\\")
		.replace(/\r\n?|\n/g, "\\n")
		.replace(/[,;]/g, "\\$&");
function fold(line: string) {
	const encoder = new TextEncoder();
	let size = 0;
	let output = "";
	for (const char of line) {
		const length = encoder.encode(char).length;
		if (size + length > 75) {
			output += "\r\n ";
			size = 1;
		}
		output += char;
		size += length;
	}
	return output;
}
export function calendarFile(
	item: ReturnType<typeof learnerWorkshops.parse>[number],
) {
	return [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//DEXTA Academy//Workshops//EN",
		"BEGIN:VEVENT",
		`UID:${item.id}@dexta.academy`,
		`SEQUENCE:${item.revision}`,
		`DTSTAMP:${stamp(new Date().toISOString())}`,
		`DTSTART:${stamp(item.starts)}`,
		`DTEND:${stamp(item.ends)}`,
		`SUMMARY:${escapeText(item.title)}`,
		`LOCATION:${escapeText(item.location)}`,
		"CLASS:PRIVATE",
		"BEGIN:VALARM",
		"TRIGGER:-PT15M",
		"ACTION:DISPLAY",
		"DESCRIPTION:DEXTA Academy",
		"END:VALARM",
		"END:VEVENT",
		"END:VCALENDAR",
		"",
	]
		.map(fold)
		.join("\r\n");
}
