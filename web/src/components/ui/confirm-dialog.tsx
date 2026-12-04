"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { getApiErrorMessage } from "@/lib/api/errors";
import { Modal, ModalAction, ModalText } from "@/components/ui/modal";

interface ConfirmDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	/** A string sits under the title; richer content becomes the body. */
	description?: ReactNode;
	/** The confirming action's label, e.g. "Delete skill". */
	confirmLabel: string;
	cancelLabel?: string;
	/** Irreversible actions: the confirm reads in red. */
	destructive?: boolean;
	/** Resolves when done; a rejection keeps the dialog open with the error. */
	onConfirm: () => Promise<void> | void;
	/** Shown when `onConfirm` rejects without a message from the API. */
	errorMessage?: string;
	/** Extra body content under the description. */
	children?: ReactNode;
}

/**
 * A question before an action — the app's `window.confirm`. Cancel and the
 * confirm action sit bottom right; while `onConfirm` runs the dialog can't be
 * dismissed, and a failure stays in the dialog as a line of text.
 */
export default function ConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmLabel,
	cancelLabel = "Cancel",
	destructive = false,
	onConfirm,
	errorMessage = "Something went wrong. Please try again.",
	children,
}: ConfirmDialogProps) {
	const [isBusy, setIsBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// A failure from a previous confirm must not greet the next open.
	useEffect(() => {
		if (open) {
			setError(null);
			setIsBusy(false);
		}
	}, [open]);

	const handleConfirm = async () => {
		setIsBusy(true);
		setError(null);
		try {
			await onConfirm();
			onOpenChange(false);
		} catch (err) {
			setError(getApiErrorMessage(err, errorMessage));
		} finally {
			setIsBusy(false);
		}
	};

	const inlineDescription = typeof description === "string" ? description : undefined;
	const bodyDescription = typeof description === "string" ? null : description;

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			size="sm"
			title={title}
			description={inlineDescription}
			error={error}
			busy={isBusy}
			onSubmit={() => {
				void handleConfirm();
			}}
			actions={
				<>
					<ModalAction
						variant="cancel"
						disabled={isBusy}
						onClick={() => {
							onOpenChange(false);
						}}
					>
						{cancelLabel}
					</ModalAction>
					<ModalAction
						type="submit"
						variant={destructive ? "destructive" : "primary"}
						disabled={isBusy}
					>
						{isBusy ? "Working…" : confirmLabel}
					</ModalAction>
				</>
			}
		>
			{bodyDescription || children ? (
				<>
					{bodyDescription && <div className="text-[14px] leading-[1.55] text-body dark:text-panel-body">{bodyDescription}</div>}
					{children}
				</>
			) : null}
		</Modal>
	);
}

/** A notice with one way out — the app's `window.alert`. */
export function MessageDialog({
	open,
	onOpenChange,
	title,
	description,
	closeLabel = "OK",
	children,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description?: ReactNode;
	closeLabel?: string;
	children?: ReactNode;
}) {
	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			size="sm"
			title={title}
			description={typeof description === "string" ? description : undefined}
			actions={
				<ModalAction
					variant="primary"
					onClick={() => {
						onOpenChange(false);
					}}
				>
					{closeLabel}
				</ModalAction>
			}
		>
			{typeof description !== "string" && description ? (
				<ModalText>{description}</ModalText>
			) : null}
			{children}
		</Modal>
	);
}

/* ── Imperative API ───────────────────────────────────────────────────
 * For call sites that used `if (!confirm(…)) return;` — mount <DialogHost />
 * once (root layout) and `await confirmDialog({...})` anywhere. */

export interface ConfirmOptions {
	title: string;
	description?: ReactNode;
	confirmLabel?: string;
	cancelLabel?: string;
	destructive?: boolean;
	/** Run inside the dialog: it waits, and shows a failure instead of closing. */
	onConfirm?: () => Promise<void> | void;
	errorMessage?: string;
}

export interface MessageOptions {
	title: string;
	description?: ReactNode;
	closeLabel?: string;
}

type Request =
	| { kind: "confirm"; options: ConfirmOptions; resolve: (ok: boolean) => void }
	| { kind: "message"; options: MessageOptions; resolve: () => void };

const useDialogQueue = create<{ current: Request | null; open: boolean }>(() => ({
	current: null,
	open: false,
}));

/** Resolves true once confirmed (and `onConfirm` succeeded), false if dismissed. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
	return new Promise((resolve) => {
		const previous = useDialogQueue.getState().current;
		// One question at a time: a new one answers the previous with "no".
		if (previous?.kind === "confirm") previous.resolve(false);
		else previous?.resolve();
		useDialogQueue.setState({ current: { kind: "confirm", options, resolve }, open: true });
	});
}

/** Resolves when the notice is closed. */
export function messageDialog(options: MessageOptions): Promise<void> {
	return new Promise((resolve) => {
		const previous = useDialogQueue.getState().current;
		if (previous?.kind === "confirm") previous.resolve(false);
		else previous?.resolve();
		useDialogQueue.setState({ current: { kind: "message", options, resolve }, open: true });
	});
}

/** Renders whatever `confirmDialog` / `messageDialog` asked for. Mount once. */
export function DialogHost() {
	const { current, open } = useDialogQueue();
	// Set by a successful confirm, read by the close that follows it.
	const confirmed = useRef(false);
	if (!current) return null;

	// Close first (the exit animation keeps the content), then settle.
	const settle = (ok: boolean) => {
		confirmed.current = false;
		useDialogQueue.setState({ open: false });
		if (current.kind === "confirm") current.resolve(ok);
		else current.resolve();
	};

	if (current.kind === "message") {
		const { title, description, closeLabel } = current.options;
		return (
			<MessageDialog
				open={open}
				onOpenChange={(next) => {
					if (!next) settle(true);
				}}
				title={title}
				description={description}
				closeLabel={closeLabel}
			/>
		);
	}

	const { options } = current;
	return (
		<ConfirmDialog
			open={open}
			onOpenChange={(next) => {
				if (!next) settle(confirmed.current);
			}}
			title={options.title}
			description={options.description}
			confirmLabel={options.confirmLabel ?? "Confirm"}
			cancelLabel={options.cancelLabel}
			destructive={options.destructive}
			errorMessage={options.errorMessage}
			onConfirm={async () => {
				await options.onConfirm?.();
				confirmed.current = true;
			}}
		/>
	);
}

/** The editors' "leave with unsaved changes?" question. */
export function confirmDiscard(): Promise<boolean> {
	return confirmDialog({
		title: "Discard unsaved changes?",
		description: "Your edits since the last save will be lost.",
		confirmLabel: "Discard",
		cancelLabel: "Keep editing",
		destructive: true,
	});
}
