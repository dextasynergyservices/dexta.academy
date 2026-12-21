import { LogOut } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogClose,
} from "@/components/ui/dialog";
import { logout } from "./client";
export function SignOut() {
	const { t } = useTranslation("shell");
	const [failed, setFailed] = useState(false);
	return (
		<>
			<button
				className="sign-out"
				title={t("signOut")}
				aria-label={t("signOut")}
				type="button"
				onClick={() => logout().catch(() => setFailed(true))}
			>
				<LogOut size={18} aria-hidden="true" />
				<span>{t("signOut")}</span>
			</button>
			<Dialog open={failed} onOpenChange={setFailed}>
				<DialogContent showCloseButton={false}>
					<DialogTitle>{t("failed")}</DialogTitle>
					<DialogClose>{t("close")}</DialogClose>
				</DialogContent>
			</Dialog>
		</>
	);
}
