import { useLocation } from "@tanstack/react-router";
import { AccessForm } from "../identity/access";
export function Entry({ title }: { title: "login" | "invite" | "reset" }) {
	const hash = useLocation({ select: (loc) => loc.hash });
	return <AccessForm key={hash} hash={hash} title={title} />;
}
