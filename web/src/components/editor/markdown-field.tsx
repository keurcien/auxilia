"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { MessageResponse } from "@/components/ai-elements/message";

/**
 * Where a click on the rendered markdown lands in the raw source, so the
 * textarea opens with the caret under the pointer. Maps the clicked text
 * node back into the source (rendered text mostly appears verbatim there);
 * null when it can't, and the caller falls back to the start.
 */
function caretInSource(x: number, y: number, source: string): number | null {
	let node: Node | null = null;
	let offset = 0;
	if ("caretPositionFromPoint" in document) {
		const pos = document.caretPositionFromPoint(x, y);
		node = pos?.offsetNode ?? null;
		offset = pos?.offset ?? 0;
	} else if ("caretRangeFromPoint" in document) {
		const range = (document as Document).caretRangeFromPoint(x, y);
		node = range?.startContainer ?? null;
		offset = range?.startOffset ?? 0;
	}
	if (node?.nodeType !== Node.TEXT_NODE) return null;
	const text = node.textContent ?? "";
	const at = source.indexOf(text);
	if (at !== -1) return at + offset;
	// The node was reshaped (inline code, escapes): match the words before the caret.
	const before = text.slice(Math.max(0, offset - 40), offset);
	const near = before ? source.indexOf(before) : -1;
	return near === -1 ? null : near + before.length;
}

const PROSE = "text-[15px] leading-[1.65] text-foreground";

interface MarkdownFieldProps {
	value: string;
	/** Omitted in read mode: the markdown renders, nothing opens. */
	onChange?: (value: string) => void;
	/** Create mode: start (and stay) on the textarea — nothing to read yet. */
	startOpen?: boolean;
	ariaLabel: string;
	placeholder: string;
	/** Read mode, when there is nothing to render. */
	emptyText: string;
}

/**
 * Long markdown (an agent's instructions, a skill's procedure) that reads
 * the same in read and edit mode. In edit mode a hover tint says it is
 * editable; a click opens the textarea with the caret where the pointer was,
 * in the rendered text's metrics and place, and leaving it renders it again.
 */
export function MarkdownField({
	value,
	onChange,
	startOpen = false,
	ariaLabel,
	placeholder,
	emptyText,
}: MarkdownFieldProps) {
	const [editing, setEditing] = useState(startOpen);
	const textareaRef = useRef<HTMLTextAreaElement>(null);
	// Caret index for the textarea about to open; null = from the keyboard.
	const pendingCaret = useRef<number | null>(null);

	// Open the textarea where the reader clicked, without scrolling the page:
	// the text under the pointer stays under the pointer.
	useEffect(() => {
		if (!editing || startOpen) return;
		const el = textareaRef.current;
		if (!el) return;
		const caret = pendingCaret.current;
		pendingCaret.current = null;
		el.focus({ preventScroll: caret !== null });
		const at = caret ?? 0;
		el.setSelectionRange(at, at);
	}, [editing, startOpen]);

	if (!onChange) {
		return value ? (
			<MessageResponse className={PROSE}>{value}</MessageResponse>
		) : (
			<p className="text-[13px] text-muted-foreground">{emptyText}</p>
		);
	}

	if (editing || !value) {
		return (
			<textarea
				ref={textareaRef}
				value={value}
				onChange={(e) => {
					onChange(e.target.value);
				}}
				onBlur={() => {
					if (!startOpen && value.trim()) setEditing(false);
				}}
				onKeyDown={(e) => {
					if (e.key === "Escape") e.currentTarget.blur();
				}}
				aria-label={ariaLabel}
				placeholder={placeholder}
				// Grows with the text (no inner scroll).
				className={`-mx-4 -my-3 block field-sizing-content min-h-[200px] w-[calc(100%+2rem)] resize-none rounded-md bg-foreground/[0.035] px-4 py-3 outline-none placeholder:text-muted-foreground dark:bg-white/[0.04] [scrollbar-width:thin] ${PROSE}`}
			/>
		);
	}

	const openAt = (event: MouseEvent<HTMLDivElement>) => {
		// Links in the text stay links.
		if ((event.target as HTMLElement).closest("a")) return;
		pendingCaret.current = caretInSource(event.clientX, event.clientY, value);
		setEditing(true);
	};

	return (
		// Keyboard path: Tab to it, Enter opens the textarea.
		<div
			role="button"
			tabIndex={0}
			aria-label={`Edit ${ariaLabel.toLowerCase()}`}
			onClick={openAt}
			onKeyDown={(e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					setEditing(true);
				}
			}}
			className="-mx-4 -my-3 cursor-text rounded-md px-4 py-3 outline-none transition-colors hover:bg-foreground/[0.035] focus-visible:ring-2 focus-visible:ring-petrol/40 dark:hover:bg-white/[0.04]"
		>
			<MessageResponse className={PROSE}>{value}</MessageResponse>
		</div>
	);
}
