"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { XIcon } from "lucide-react";

import { cn } from "@/lib/utils";

function Dialog({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
	return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
	return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
	return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogOverlay({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
	return (
		<DialogPrimitive.Overlay
			data-slot="dialog-overlay"
			className={cn(
				"data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-[rgba(25,23,27,0.28)] backdrop-blur-[6px]",
				className
			)}
			{...props}
		/>
	);
}

function DialogContent({
	className,
	children,
	showCloseButton = true,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
	showCloseButton?: boolean;
}) {
	return (
		<DialogPortal data-slot="dialog-portal">
			<DialogOverlay />
			<DialogPrimitive.Content
				data-slot="dialog-content"
				className={cn(
					"bg-canvas dark:bg-card data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-2 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-5 rounded-3xl border border-(--glass-border) p-6 shadow-[0_1px_2px_rgba(14,15,43,0.08),0_40px_80px_-30px_rgba(20,70,64,0.4)] duration-200 sm:max-w-[480px]",
					className
				)}
				{...props}
			>
				{children}
				{showCloseButton && (
					<DialogPrimitive.Close
						data-slot="dialog-close"
						className="absolute top-4 right-4 flex size-8 cursor-pointer items-center justify-center rounded-full text-meta transition-colors hover:bg-hover hover:text-ink focus:outline-hidden dark:hover:bg-white/10 dark:hover:text-panel-button [&_svg]:pointer-events-none [&_svg]:shrink-0"
					>
						<XIcon className="size-4" />
						<span className="sr-only">Close</span>
					</DialogPrimitive.Close>
				)}
			</DialogPrimitive.Content>
		</DialogPortal>
	);
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="dialog-header"
			// `min-w-0`: a grid item's automatic minimum width is its content's
			// min-content, so one unbreakable line in a description widened the
			// whole dialog instead of truncating.
			className={cn("flex min-w-0 flex-col gap-1.5 text-left", className)}
			{...props}
		/>
	);
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="dialog-footer"
			className={cn("flex flex-row justify-end gap-2", className)}
			{...props}
		/>
	);
}

function DialogTitle({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
	return (
		<DialogPrimitive.Title
			data-slot="dialog-title"
			className={cn(
				"text-[18px] leading-6 font-semibold tracking-[-0.01em] text-ink dark:text-panel-button",
				className
			)}
			{...props}
		/>
	);
}

function DialogDescription({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
	return (
		<DialogPrimitive.Description
			data-slot="dialog-description"
			className={cn(
				"text-[13.5px] leading-[1.5] text-label dark:text-panel-dim",
				className
			)}
			{...props}
		/>
	);
}

const dialogButtonVariants = cva(
	"inline-flex cursor-pointer items-center justify-center gap-2 rounded-full min-h-10 px-5 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
	{
		variants: {
			variant: {
				primary:
					"accent-gloss transition-[filter] hover:brightness-110",
				outline:
					"bg-track text-ink transition-colors hover:bg-track/70 dark:text-panel-button",
				destructive:
					"bg-[#B04A3A] text-white transition-opacity hover:opacity-90",
			},
		},
		defaultVariants: {
			variant: "primary",
		},
	},
);

/** Footer action for dialogs: outline Cancel + petrol primary; destructive
 * confirms are a #B04A3A fill (spec: never a bare red text button). */
function DialogButton({
	className,
	variant,
	type = "button",
	...props
}: React.ComponentProps<"button"> & VariantProps<typeof dialogButtonVariants>) {
	return (
		<button
			data-slot="dialog-button"
			type={type}
			className={cn(dialogButtonVariants({ variant }), className)}
			{...props}
		/>
	);
}

export {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
};
