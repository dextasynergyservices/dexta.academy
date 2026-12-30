import { Drawer as DialogPrimitive } from "@base-ui/react/drawer";
import * as React from "react";
import { useTranslation } from "react-i18next";
import "./dialog.css";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
	return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
	return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
	return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
	return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
	className,
	...props
}: DialogPrimitive.Backdrop.Props) {
	return (
		<DialogPrimitive.Backdrop
			data-slot="dialog-overlay"
			className={cn("dialog-shade", className)}
			{...props}
		/>
	);
}

const mobileQuery = "(max-width: 649px)";
function subscribeMobile(listener: () => void) {
	const query = window.matchMedia(mobileQuery);
	query.addEventListener("change", listener);
	return () => query.removeEventListener("change", listener);
}
function DialogContent({
	className,
	children,
	showCloseButton = true,
	mobileEditor = false,
	...props
}: DialogPrimitive.Popup.Props & {
	showCloseButton?: boolean;
	mobileEditor?: boolean;
}) {
	const { t } = useTranslation("shell");
	const mobile = React.useSyncExternalStore(
		subscribeMobile,
		() => window.matchMedia(mobileQuery).matches,
		() => false,
	);
	return (
		<DialogPortal>
			<DialogOverlay />
			<DialogPrimitive.Viewport className="dialog-viewport">
				<DialogPrimitive.Popup
					data-slot="dialog-content"
					data-mobile-editor={mobileEditor || undefined}
					data-base-ui-swipe-ignore={mobile ? undefined : ""}
					className={cn("dialog-surface", className)}
					{...props}
				>
					<div aria-hidden="true" className="sheet-grip" />
					<DialogPrimitive.Content className="dialog-body">
						{children}
						{showCloseButton && (
							<DialogPrimitive.Close
								data-slot="dialog-close"
								render={
									<Button
										variant="ghost"
										className="absolute top-2 right-2"
										size="icon-sm"
									/>
								}
							>
								<XIcon />
								<span className="sr-only">{t("close")}</span>
							</DialogPrimitive.Close>
						)}
					</DialogPrimitive.Content>
				</DialogPrimitive.Popup>
			</DialogPrimitive.Viewport>
		</DialogPortal>
	);
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="dialog-header"
			className={cn("flex flex-col gap-2", className)}
			{...props}
		/>
	);
}

function DialogFooter({
	className,
	showCloseButton = false,
	children,
	...props
}: React.ComponentProps<"div"> & {
	showCloseButton?: boolean;
}) {
	return (
		<div
			data-slot="dialog-footer"
			className={cn(
				"-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
				className,
			)}
			{...props}
		>
			{children}
			{showCloseButton && (
				<DialogPrimitive.Close render={<Button variant="outline" />}>
					Close
				</DialogPrimitive.Close>
			)}
		</div>
	);
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
	return (
		<DialogPrimitive.Title
			data-slot="dialog-title"
			className={cn(
				"font-heading text-base leading-none font-medium",
				className,
			)}
			{...props}
		/>
	);
}

function DialogDescription({
	className,
	...props
}: DialogPrimitive.Description.Props) {
	return (
		<DialogPrimitive.Description
			data-slot="dialog-description"
			className={cn(
				"text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
				className,
			)}
			{...props}
		/>
	);
}

export {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogOverlay,
	DialogPortal,
	DialogTitle,
	DialogTrigger,
};
