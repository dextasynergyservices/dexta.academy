import { CircleAlert, CircleCheck, Clock3, Info, Minus } from "lucide-react";

const tones = {
	success: CircleCheck,
	warning: Clock3,
	error: CircleAlert,
	info: Info,
	neutral: Minus,
};
export function StatusLabel({
	tone,
	children,
}: {
	tone: keyof typeof tones;
	children: React.ReactNode;
}) {
	const Icon = tones[tone];
	return (
		<span className="status-label" data-tone={tone}>
			<Icon size={14} aria-hidden />
			{children}
		</span>
	);
}
