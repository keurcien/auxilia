"use client";

import type { ComponentProps, FormEvent, ReactNode } from "react";
import Link from "next/link";
import { Check, ChevronDown, CircleAlert, Search } from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/* The app's one dialog, in the glass design's terms: as few borders and
 * containers as the pages it opens over. A title (with an optional figure)
 * and one quiet line; underline fields and hairline rows instead of boxes
 * and cards; an error as a line of text; and footer actions that are text,
 * like the document pages' rail (Cancel, ✓ Save), not filled buttons.
 *
 *   <Modal open onOpenChange title="Rename thread" onSubmit={save}
 *     actions={<>
 *       <ModalAction variant="cancel" onClick={close}>Cancel</ModalAction>
 *       <ModalAction variant="primary" type="submit">Save</ModalAction>
 *     </>}>
 *     <ModalField label="Title"><ModalInput … /></ModalField>
 *   </Modal>
 *
 * Confirmations go through `ConfirmDialog` / `confirmDialog()` (built on this),
 * never `window.confirm` or `window.alert`. */

const WIDTHS = {
	sm: "sm:max-w-[440px]",
	md: "sm:max-w-[560px]",
	lg: "sm:max-w-[760px]",
} as const;

interface ModalProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
	/** One quiet line under the title. */
	description?: ReactNode;
	/** An avatar or icon left of the title. */
	figure?: ReactNode;
	/** sm 440 · md 560 (default) · lg 760. */
	size?: keyof typeof WIDTHS;
	/** Shown as a line above the actions; the dialog stays open. */
	error?: ReactNode;
	/** Footer: ModalAction elements, right-aligned. */
	actions?: ReactNode;
	/** Makes body + actions a form: Enter submits, a `type="submit"` action too. */
	onSubmit?: () => void;
	/** While true, Escape, the overlay and × don't close (a request is in flight). */
	busy?: boolean;
	/** The body: fields, lists, prose. Scrolls when taller than the screen. */
	children?: ReactNode;
	className?: string;
	bodyClassName?: string;
}

export function Modal({
	open,
	onOpenChange,
	title,
	description,
	figure,
	size = "md",
	error,
	actions,
	onSubmit,
	busy = false,
	children,
	className,
	bodyClassName,
}: ModalProps) {
	const inner = (
		<>
			{children != null && (
				<div
					className={cn(
						// Inset so focus rings and underlines aren't clipped by the scroll box.
						"-mx-1 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-1 pb-0.5 [scrollbar-width:thin]",
						bodyClassName,
					)}
				>
					{children}
				</div>
			)}
			{error && <ModalError>{error}</ModalError>}
			{actions && (
				<div className="flex shrink-0 flex-wrap items-center justify-end -mb-2.5 gap-x-6 gap-y-2 pt-1">
					{actions}
				</div>
			)}
		</>
	);

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next && busy) return;
				onOpenChange(next);
			}}
		>
			<DialogContent
				className={cn("flex max-h-[min(85vh,760px)] flex-col outline-none", WIDTHS[size], className)}
				// Radix focuses the first tabbable element, so a confirm opened
				// with Cancel already focused (and underlined). Focus the first
				// text field instead, or the dialog itself.
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					const content = event.currentTarget as HTMLElement;
					const field = content.querySelector<HTMLElement>(
						"input:not([type=hidden]):not([readonly]):not(:disabled), textarea:not(:disabled)",
					);
					(field ?? content).focus();
				}}
			>
				<DialogHeader
					className={cn("pr-8", figure && "flex-row items-center gap-3.5")}
				>
					{figure && <span className="flex shrink-0">{figure}</span>}
					<div className="flex min-w-0 flex-col gap-2">
						<DialogTitle>{title}</DialogTitle>
						{description ? (
							<DialogDescription>{description}</DialogDescription>
						) : (
							// Radix warns without a description; an empty one keeps it quiet.
							<DialogDescription className="sr-only">{title}</DialogDescription>
						)}
					</div>
				</DialogHeader>
				{onSubmit ? (
					<form
						className="flex min-h-0 flex-1 flex-col gap-5"
						onSubmit={(event: FormEvent) => {
							event.preventDefault();
							onSubmit();
						}}
					>
						{inner}
					</form>
				) : (
					inner
				)}
			</DialogContent>
		</Dialog>
	);
}

/* ── Actions ─────────────────────────────────────────────────────────── */

const ACTION_VARIANTS = {
	/** Dismiss: quiet. */
	cancel: "font-medium text-muted-foreground hover:text-foreground",
	/** A secondary action that isn't a dismissal (Copy, Delete permanently…). */
	default: "font-medium text-foreground",
	/** The dialog's one main action. */
	primary: "font-semibold text-petrol dark:text-panel-terminal",
	/** Irreversible: delete, revoke, remove. */
	destructive: "font-semibold text-[#B04A3A] dark:text-[#E8907F]",
} as const;

export function ModalAction({
	variant = "default",
	type = "button",
	className,
	...props
}: ComponentProps<"button"> & { variant?: keyof typeof ACTION_VARIANTS }) {
	return (
		<button
			type={type}
			data-slot="modal-action"
			className={cn(
				"inline-flex min-h-9 cursor-pointer items-center gap-1.5 text-sm underline-offset-[5px] transition-[color,opacity] outline-none hover:underline focus-visible:underline active:opacity-70 disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline [&_svg]:size-[14px] [&_svg]:shrink-0",
				ACTION_VARIANTS[variant],
				className,
			)}
			{...props}
		/>
	);
}

/* ── Messages ────────────────────────────────────────────────────────── */

/** A failure, as a line of text — no pink box. */
export function ModalError({ children }: { children: ReactNode }) {
	return (
		<p
			role="alert"
			className="flex items-start gap-2 text-[13.5px] leading-[1.5] text-[#B04A3A] dark:text-[#E8907F]"
		>
			<CircleAlert className="mt-[3px] size-[14px] shrink-0" />
			<span className="min-w-0">{children}</span>
		</p>
	);
}

/** Body prose: consequences, explanations. */
export function ModalText({ className, ...props }: ComponentProps<"p">) {
	return (
		<p
			className={cn("text-[14px] leading-[1.55] text-body dark:text-panel-body", className)}
			{...props}
		/>
	);
}

/** A quiet heading over a group of rows, e.g. "MCP servers". */
export function ModalSectionLabel({ className, ...props }: ComponentProps<"h3">) {
	return (
		<h3
			className={cn("text-[13px] font-medium text-muted-foreground", className)}
			{...props}
		/>
	);
}

/* ── Fields ──────────────────────────────────────────────────────────── */

/** An underline: the glass design's field — no box, a line that turns petrol on focus. */
export const MODAL_CONTROL =
	"h-10 w-full min-w-0 border-b-[1.5px] border-foreground/15 bg-transparent text-[15px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-petrol disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/20 dark:focus:border-panel-terminal";

/** A label over a control, with an optional hint under it. */
export function ModalField({
	label,
	htmlFor,
	optional = false,
	hint,
	children,
	className,
}: {
	label: ReactNode;
	htmlFor?: string;
	optional?: boolean;
	hint?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<div className={cn("flex flex-col gap-1", className)}>
			<label htmlFor={htmlFor} className="text-[13px] font-medium text-muted-foreground">
				{label}
				{optional && <span className="font-normal text-faint dark:text-panel-dim"> · optional</span>}
			</label>
			{children}
			{hint && <p className="mt-1 text-[12.5px] leading-[1.5] text-muted-foreground">{hint}</p>}
		</div>
	);
}

export function ModalInput({ className, ...props }: ComponentProps<"input">) {
	return <input className={cn(MODAL_CONTROL, className)} {...props} />;
}

/** Long text (JSON, instructions): a soft fill instead of a box, like the
 * trigger page's instructions. */
export function ModalTextarea({ className, ...props }: ComponentProps<"textarea">) {
	return (
		<textarea
			className={cn(
				"min-h-32 w-full resize-y rounded-2xl bg-foreground/[0.04] px-4 py-3 text-[14px] leading-[1.55] text-foreground outline-none transition-[background-color,box-shadow] placeholder:text-muted-foreground focus:bg-foreground/[0.06] focus:ring-2 focus:ring-petrol/25 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/5",
				className,
			)}
			{...props}
		/>
	);
}

/** A choice among a few options: an underline control opening a menu. */
export function ModalSelect<T extends string>({
	value,
	options,
	onChange,
	disabled = false,
	id,
	"aria-label": ariaLabel,
}: {
	value: T;
	options: { value: T; label: ReactNode; icon?: ReactNode }[];
	onChange: (value: T) => void;
	disabled?: boolean;
	id?: string;
	"aria-label"?: string;
}) {
	const current = options.find((o) => o.value === value);
	return (
		<DropdownMenu
			align="start"
			className="w-[var(--radix-dropdown-menu-trigger-width)]"
			trigger={
				<button
					type="button"
					id={id}
					aria-label={ariaLabel}
					disabled={disabled}
					className={cn(MODAL_CONTROL, "flex cursor-pointer items-center gap-2 text-left")}
				>
					{current?.icon}
					<span className="min-w-0 flex-1 truncate">{current?.label ?? value}</span>
					<ChevronDown className="size-4 shrink-0 text-muted-foreground" />
				</button>
			}
			items={options.map((o) => ({
				label: o.label,
				icon: o.icon,
				active: o.value === value,
				onClick: () => {
					onChange(o.value);
				},
			}))}
		/>
	);
}

/** The underline search a picking dialog opens with. */
export function ModalSearch({
	placeholder,
	value,
	onChange,
	autoFocus = true,
}: {
	/** e.g. "Search skills" — also the field's accessible name. */
	placeholder: string;
	value: string;
	onChange: (value: string) => void;
	autoFocus?: boolean;
}) {
	return (
		<label className="flex h-11 shrink-0 cursor-text items-center gap-2.5 border-b-[1.5px] border-foreground/15 text-muted-foreground transition-colors focus-within:border-petrol focus-within:text-petrol dark:border-white/20 dark:focus-within:border-panel-terminal dark:focus-within:text-panel-terminal">
			<Search className="size-4 shrink-0" />
			<input
				type="search"
				autoFocus={autoFocus}
				aria-label={placeholder}
				placeholder={placeholder}
				value={value}
				onChange={(event) => {
					onChange(event.target.value);
				}}
				className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
			/>
		</label>
	);
}

/* ── Rows ────────────────────────────────────────────────────────────── */

/** Hairline-separated rows, no card around them. */
export function ModalList({ className, ...props }: ComponentProps<"ul">) {
	return (
		<ul
			className={cn("flex flex-col divide-y divide-hover dark:divide-white/5", className)}
			{...props}
		/>
	);
}

/** One row: figure, name, a line under it, something at the end. With
 * `onClick` or `href` the whole row is the control. */
export function ModalRow({
	figure,
	title,
	meta,
	subtitle,
	note,
	trailing,
	onClick,
	href,
	disabled = false,
	selected = false,
	onPointerEnter,
	"aria-label": ariaLabel,
	className,
}: {
	figure?: ReactNode;
	title: ReactNode;
	/** Quiet words after the name, e.g. a chip. */
	meta?: ReactNode;
	subtitle?: ReactNode;
	/** A warning line under the subtitle. */
	note?: ReactNode;
	/** End of the row: a Plus, a chevron, a status. */
	trailing?: ReactNode;
	onClick?: () => void;
	href?: string;
	disabled?: boolean;
	/** The current choice in a picker: petrol name and a check. */
	selected?: boolean;
	/** e.g. prefetch the page a row leads to. */
	onPointerEnter?: () => void;
	"aria-label"?: string;
	className?: string;
}) {
	const end =
		trailing ??
		(selected ? <Check className="text-petrol dark:text-panel-terminal" strokeWidth={2.5} /> : null);
	const interactive = Boolean(onClick ?? href) && !disabled;
	const body = (
		<>
			{figure && <span className={cn("flex shrink-0", disabled && "opacity-50")}>{figure}</span>}
			<span className="min-w-0 flex-1">
				<span className="flex min-w-0 items-center gap-2">
					<span
						className={cn(
							"truncate text-[15px] font-semibold tracking-[-0.01em] transition-colors",
							disabled
								? "text-muted-foreground"
								: selected
									? "text-petrol dark:text-panel-terminal"
									: "text-foreground",
							interactive && "group-hover/row:text-petrol dark:group-hover/row:text-panel-terminal",
						)}
					>
						{title}
					</span>
					{meta}
				</span>
				{subtitle && (
					<span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
						{subtitle}
					</span>
				)}
				{note && <span className="mt-0.5 block text-[12.5px] text-warning">{note}</span>}
			</span>
			{end && (
				<span
					className={cn(
						"flex shrink-0 items-center text-muted-foreground transition-colors [&_svg]:size-4",
						interactive && "group-hover/row:text-petrol dark:group-hover/row:text-panel-terminal",
					)}
				>
					{end}
				</span>
			)}
		</>
	);
	const rowClass = cn(
		"group/row flex w-full items-center gap-3.5 py-3 text-left",
		interactive &&
			"cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-petrol/40",
		className,
	);
	return (
		<li onPointerEnter={onPointerEnter}>
			{href && !disabled ? (
				<Link href={href} aria-label={ariaLabel} className={rowClass}>
					{body}
				</Link>
			) : onClick ? (
				<button
					type="button"
					disabled={disabled}
					aria-label={ariaLabel}
					aria-pressed={selected || undefined}
					onClick={onClick}
					className={cn(rowClass, "disabled:cursor-default")}
				>
					{body}
				</button>
			) : (
				<div className={rowClass}>{body}</div>
			)}
		</li>
	);
}

/* ── Search dialogs ──────────────────────────────────────────────────── */

/** A dialog for picking from a list: the title, an underline search right
 * under it, and hairline rows (ModalRow) where clicking a row picks it.
 * Fits its rows up to a cap; the list keeps a floor so a narrow search
 * doesn't collapse the dialog under the cursor. */
export function SearchModal({
	open,
	onOpenChange,
	title,
	description,
	searchPlaceholder,
	search,
	onSearchChange,
	isEmpty,
	empty,
	children,
	grouped = false,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
	description?: ReactNode;
	/** e.g. "Search skills" — also the field's accessible name. */
	searchPlaceholder: string;
	search: string;
	onSearchChange: (value: string) => void;
	/** No row to show: the list says `empty` instead. */
	isEmpty: boolean;
	empty: ReactNode;
	/** ModalRow elements — or, with `grouped`, sections holding their own ModalList. */
	children?: ReactNode;
	grouped?: boolean;
}) {
	return (
		<Modal
			open={open}
			onOpenChange={(next) => {
				// A fresh search each time it opens.
				if (!next) onSearchChange("");
				onOpenChange(next);
			}}
			title={title}
			description={description}
			className="max-h-[min(640px,85vh)]"
			bodyClassName="gap-2"
		>
			<ModalSearch placeholder={searchPlaceholder} value={search} onChange={onSearchChange} />
			<div className="min-h-[220px]">
				{isEmpty ? (
					<p className="py-10 text-center text-sm text-muted-foreground">{empty}</p>
				) : grouped ? (
					<div className="flex flex-col gap-5 pt-3">{children}</div>
				) : (
					<ModalList>{children}</ModalList>
				)}
			</div>
		</Modal>
	);
}
