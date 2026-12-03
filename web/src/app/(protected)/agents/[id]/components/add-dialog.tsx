"use client";

import type { ReactNode } from "react";
import { Plus, Search } from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/* The agent page's "Add …" dialogs (skill, subagent, people): one shape,
 * the workspace lists' shape in small — the title, an underline search
 * right under it, and hairline rows with no card. A row adds on click. */

interface AddDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** e.g. "Add skill". */
	title: string;
	/** One quiet line under the title, only when the choice needs it. */
	description?: ReactNode;
	/** e.g. "Search skills" — also the field's accessible name. */
	searchPlaceholder: string;
	search: string;
	onSearchChange: (value: string) => void;
	/** No row to show: the list says `empty` instead. */
	isEmpty: boolean;
	empty: ReactNode;
	/** AddDialogRow elements. */
	children?: ReactNode;
}

export function AddDialog({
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
}: AddDialogProps) {
	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				// A fresh search each time it opens.
				if (!next) onSearchChange("");
				onOpenChange(next);
			}}
		>
			{/* Fits its rows up to a cap; the list keeps a floor so a narrow
			    search doesn't collapse the dialog under the cursor. */}
			<DialogContent className="flex max-h-[min(640px,85vh)] flex-col gap-0 sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					{description && <DialogDescription>{description}</DialogDescription>}
				</DialogHeader>
				<label className="group/search mt-4 flex h-11 shrink-0 cursor-text items-center gap-2.5 border-b-[1.5px] border-foreground/15 text-muted-foreground transition-colors focus-within:border-petrol focus-within:text-petrol dark:border-white/20 dark:focus-within:border-panel-terminal dark:focus-within:text-panel-terminal">
					<Search className="size-4 shrink-0" />
					<input
						type="search"
						autoFocus
						aria-label={searchPlaceholder}
						placeholder={searchPlaceholder}
						value={search}
						onChange={(event) => {
							onSearchChange(event.target.value);
						}}
						className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
					/>
				</label>
				<div className="-mx-1 mt-2 min-h-[220px] flex-1 overflow-y-auto px-1 [scrollbar-width:thin]">
					{!isEmpty ? (
						<ul className="flex flex-col divide-y divide-hover dark:divide-white/5">
							{children}
						</ul>
					) : (
						<p className="py-10 text-center text-sm text-muted-foreground">{empty}</p>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}

/** One candidate: figure, name, a line under it; the whole row adds it. */
export function AddDialogRow({
	figure,
	title,
	meta,
	subtitle,
	note,
	onAdd,
	disabledReason,
}: {
	figure: ReactNode;
	title: string;
	/** Quiet words after the name, e.g. a requirement chip. */
	meta?: ReactNode;
	subtitle?: ReactNode;
	/** A warning line under the subtitle. */
	note?: ReactNode;
	onAdd: () => void;
	/** Set when it can't be added: shown instead of the subtitle, row greyed. */
	disabledReason?: string;
}) {
	const disabled = Boolean(disabledReason);
	return (
		<li>
			<button
				type="button"
				disabled={disabled}
				onClick={onAdd}
				aria-label={`Add ${title}`}
				className="group flex w-full cursor-pointer items-center gap-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-petrol/40 disabled:cursor-default"
			>
				<span className={cn("flex shrink-0", disabled && "opacity-50")}>{figure}</span>
				<span className="min-w-0 flex-1">
					<span className="flex min-w-0 items-center gap-2">
						<span
							className={cn(
								"truncate text-[15px] font-semibold tracking-[-0.01em] transition-colors",
								disabled
									? "text-muted-foreground"
									: "text-foreground group-hover:text-petrol dark:group-hover:text-panel-terminal",
							)}
						>
							{title}
						</span>
						{meta}
					</span>
					{(disabledReason ?? subtitle) && (
						<span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
							{disabledReason ?? subtitle}
						</span>
					)}
					{note && !disabled && (
						<span className="mt-0.5 block text-[12.5px] text-warning">{note}</span>
					)}
				</span>
				{!disabled && (
					<Plus
						aria-hidden="true"
						className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-petrol dark:group-hover:text-panel-terminal"
					/>
				)}
			</button>
		</li>
	);
}
