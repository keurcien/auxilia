"use client";

import {
	useEffect,
	useRef,
	useState,
	type ComponentProps,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
} from "react";
import { Pencil } from "lucide-react";
import { cn } from "@/lib/utils";

// Edit mode keeps the read view's type and place: the name and description
// stay where they read, tint on hover with a pencil, and take a soft field
// on focus. Negative margins cancel the padding the tint needs, so the text
// itself never moves.
const INLINE_FIELD =
	"group/field relative -mx-4 -my-1 inline-flex max-w-[calc(100%+2rem)] cursor-text items-center self-start rounded-md px-4 py-1 transition-colors hover:bg-foreground/[0.04] focus-within:bg-foreground/[0.04] dark:hover:bg-white/[0.05] dark:focus-within:bg-white/[0.05]";
// Hugs its text so the pencil sits beside the words; full width where the
// browser can't size a field to its content.
const INLINE_INPUT =
	"field-sizing-content min-w-[8ch] max-w-full bg-transparent p-0 outline-none placeholder:text-muted-foreground/70 supports-[not_(field-sizing:content)]:w-full";
// Outside the field, so the tint keeps equal room on both sides of the text.
const INLINE_PENCIL =
	"pointer-events-none absolute left-full top-1/2 ml-2 size-3.5 -translate-y-1/2 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/field:opacity-100 group-focus-within/field:opacity-0!";

const blurOnEnterOrEscape = (
	e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
) => {
	if (e.key === "Enter" || e.key === "Escape") {
		e.preventDefault();
		e.currentTarget.blur();
	}
};

/** A text input that reads as the text it edits: a tint and a pencil on
 * hover, a soft field on focus. Enter and Escape leave it. */
export function InlineInput({
	className,
	pencilClassName,
	...props
}: ComponentProps<"input"> & { pencilClassName?: string }) {
	return (
		<label className={INLINE_FIELD}>
			<input
				type="text"
				onKeyDown={blurOnEnterOrEscape}
				className={cn(INLINE_INPUT, className)}
				{...props}
			/>
			<Pencil aria-hidden="true" className={cn(INLINE_PENCIL, pencilClassName)} />
		</label>
	);
}

/** InlineInput for text that may run past one line (a description): wraps
 * and grows instead of scrolling sideways. Still one paragraph: Enter leaves
 * it rather than adding a line. */
export function InlineTextarea({
	className,
	pencilClassName,
	...props
}: ComponentProps<"textarea"> & { pencilClassName?: string }) {
	return (
		<label className={INLINE_FIELD}>
			<textarea
				rows={1}
				onKeyDown={blurOnEnterOrEscape}
				className={cn(INLINE_INPUT, "resize-none", className)}
				{...props}
			/>
			<Pencil aria-hidden="true" className={cn(INLINE_PENCIL, pencilClassName)} />
		</label>
	);
}

/**
 * How far a glyph's ink starts to the right of its box, in px. Large type
 * carries a visible side bearing (a 44px "D" starts ~4px in, an 18px "A"
 * ~0px), so a title and the line above it look misaligned at the same x.
 */
function inkInset(char: string, el: HTMLElement): number {
	if (!char) return 0;
	const ctx = document.createElement("canvas").getContext("2d");
	if (!ctx) return 0;
	const cs = getComputedStyle(el);
	ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
	return -ctx.measureText(char).actualBoundingBoxLeft;
}

const DESCRIPTION_TEXT = "text-lg leading-6 text-muted-foreground";
const TITLE_TEXT =
	"font-display text-[44px] font-medium leading-[48px] tracking-[-0.035em] text-foreground";

interface DocumentIdentityProps {
	/** The hero figure on the left (an agent's avatar); none for a page
	 * whose every item would wear the same one. */
	figure?: ReactNode;
	name: string;
	description: string;
	/** Read by the page's rail to know when the title has scrolled away. */
	titleRef: RefObject<HTMLElement | null>;
	/** Given in edit mode: the name becomes an inline input. */
	onNameChange?: (name: string) => void;
	/** Given in edit mode: the description becomes an inline field. Left
	 * out, it reads as text in both modes (a derived summary). */
	onDescriptionChange?: (description: string) => void;
	/** Shown in read mode when there is no name. */
	fallbackName?: string;
	nameLabel: string;
	namePlaceholder: string;
	descriptionPlaceholder?: string;
	/** Extra attributes for the name input (maxLength, spellCheck…). */
	nameInputProps?: ComponentProps<"input">;
	descriptionInputProps?: ComponentProps<"textarea">;
	/** Under the title: a tag, validation messages… */
	children?: ReactNode;
}

/**
 * The top of a document page: its figure beside the description and the
 * name. Read mode is plain text, no input chrome — most viewers never
 * edit; edit mode keeps the same type, size and place.
 */
export function DocumentIdentity({
	figure,
	name,
	description,
	titleRef,
	onNameChange,
	onDescriptionChange,
	fallbackName = "",
	nameLabel,
	namePlaceholder,
	descriptionPlaceholder,
	nameInputProps,
	descriptionInputProps,
	children,
}: DocumentIdentityProps) {
	const editable = Boolean(onNameChange);
	const descriptionRef = useRef<HTMLElement | null>(null);
	// Optical alignment: the title's first letter is pulled left by the
	// difference between its side bearing and the description's, so their
	// ink lines up. Measured per letter (an "A" title needs none).
	// Applied as a translate, not a margin: a margin would take the width
	// from the name field and clip its last letter.
	const [titleNudge, setTitleNudge] = useState(0);
	const titleChar = (name || fallbackName).trim().charAt(0);
	const descriptionChar = description.trim().charAt(0);
	useEffect(() => {
		let cancelled = false;
		// Measure once the web font is in, or the fallback's metrics leak in.
		void document.fonts.ready.then(() => {
			const title = titleRef.current;
			if (cancelled || !title) return;
			const desc = descriptionRef.current;
			const nudge =
				inkInset(titleChar, title) - (desc ? inkInset(descriptionChar, desc) : 0);
			setTitleNudge(Math.max(0, Math.round(nudge * 10) / 10));
		});
		return () => {
			cancelled = true;
		};
	}, [titleChar, descriptionChar, editable, titleRef]);

	const setTitle = (el: HTMLElement | null) => {
		titleRef.current = el;
	};
	const setDescription = (el: HTMLElement | null) => {
		descriptionRef.current = el;
	};
	const nudge = { translate: `${-titleNudge}px 0` };

	return (
		<div className="flex w-full shrink-0 flex-wrap items-center gap-6">
			{figure && <div className="relative shrink-0">{figure}</div>}
			<div className="flex min-w-0 flex-[1_1_280px] flex-col gap-2.5">
				{onDescriptionChange ? (
					<InlineTextarea
						value={description}
						onChange={(e) => {
							onDescriptionChange(e.target.value.replace(/\s*\n\s*/g, " "));
						}}
						aria-label="Description"
						ref={setDescription}
						placeholder={descriptionPlaceholder}
						className={cn("min-h-6", DESCRIPTION_TEXT)}
						{...descriptionInputProps}
					/>
				) : (
					description && (
						<p ref={setDescription} className={cn(DESCRIPTION_TEXT, "text-pretty")}>
							{description}
						</p>
					)
				)}
				{onNameChange ? (
					// The title's tint gets room in proportion to its size.
					<InlineInput
						value={name}
						onChange={(e) => {
							onNameChange(e.target.value);
						}}
						aria-label={nameLabel}
						ref={setTitle}
						style={nudge}
						placeholder={namePlaceholder}
						className={cn("h-12", TITLE_TEXT)}
						pencilClassName="size-4"
						{...nameInputProps}
					/>
				) : (
					<h1 ref={setTitle} style={nudge} className={cn(TITLE_TEXT, "text-balance")}>
						{name || fallbackName}
					</h1>
				)}
				{children}
			</div>
		</div>
	);
}
