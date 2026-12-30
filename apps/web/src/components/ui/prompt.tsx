import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "./dialog";

export function usePrompt() {
	const { t } = useTranslation("shell");
	const resolve = useRef<((accepted: boolean) => void) | null>(null);
	const [question, setQuestion] = useState("");
	const [open, setOpen] = useState(false);
	useEffect(
		() => () => {
			resolve.current?.(false);
			resolve.current = null;
		},
		[],
	);
	function ask(message: string) {
		if (resolve.current) return Promise.resolve(false);
		return new Promise<boolean>((done) => {
			resolve.current = done;
			setQuestion(message);
			setOpen(true);
		});
	}
	function finish(accepted: boolean) {
		resolve.current?.(accepted);
		resolve.current = null;
		setOpen(false);
	}
	const prompt = (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) finish(false);
			}}
		>
			<DialogContent showCloseButton={false}>
				<DialogTitle>{question}</DialogTitle>
				<div className="dialog-actions">
					<DialogClose>{t("cancel")}</DialogClose>
					<button type="button" className="action" onClick={() => finish(true)}>
						{t("approveAction")}
					</button>
				</div>
			</DialogContent>
		</Dialog>
	);
	return { ask, prompt };
}
