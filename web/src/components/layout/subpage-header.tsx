import { Lock } from "lucide-react";
import { BackButton } from "@/components/layout/back-button";

/**
 * 68px top bar for workspace subpages (MCP servers add/custom/detail, skill
 * sources): a back button on the left, an optional status badge (e.g.
 * UNSAVED), action buttons on the right.
 */
export function SubpageHeader({
	back,
	badge,
	children,
}: {
	/** The list the page belongs to: where Back goes when there is no
	 * previous page to return to. Left out on a top-level page. */
	back?: { href: string; label: string };
	badge?: React.ReactNode;
	children?: React.ReactNode;
}) {
	return (
		<header className="flex min-h-[68px] shrink-0 flex-wrap items-center gap-3 py-3 pl-16 pr-4 md:px-7">
			{back && <BackButton fallbackHref={back.href} label={back.label} />}
			{badge}
			<div className="ml-auto flex shrink-0 items-center gap-2.5">{children}</div>
		</header>
	);
}

/** Amber UNSAVED chip for explicit-save editors (matches the agent editor). */
export function UnsavedBadge() {
	return (
		<span className="rounded-full bg-warning-bg px-2.5 py-[3px] text-xs font-medium text-warning">
			Unsaved
		</span>
	);
}

/**
 * Inert "Read-only" marker, sized like a header button so it sits in the
 * slot the Edit button would occupy. Muted and cursor-default: it holds the
 * place of an action rather than offering one.
 */
export function HeaderReadOnly({ title }: { title?: string }) {
	return (
		<span
			title={title}
			className="flex min-h-11 cursor-default items-center gap-1.5 rounded-full bg-track px-4 text-sm font-medium text-muted-foreground"
		>
			<Lock className="size-3.5" />
			Read-only
		</span>
	);
}

/** Outline header button (Cancel, Edit server…). Teal text via `accent`. */
export function HeaderButton({
	accent = false,
	className,
	children,
	...props
}: React.ComponentProps<"button"> & { accent?: boolean }) {
	return (
		<button
			type="button"
			className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-raised px-5 text-sm font-medium shadow-pill transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${
				accent ? "text-petrol dark:text-panel-terminal" : "text-foreground"
			} ${className ?? ""}`}
			{...props}
		>
			{children}
		</button>
	);
}

/** Filled petrol primary header button (Save changes, Add server…). */
export function HeaderPrimaryButton({
	className,
	children,
	...props
}: React.ComponentProps<"button">) {
	return (
		<button
			type="button"
			className={`accent-gloss inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-5 text-sm font-medium transition-[filter,transform] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${className ?? ""}`}
			{...props}
		>
			{children}
		</button>
	);
}
