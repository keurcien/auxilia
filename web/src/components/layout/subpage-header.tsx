import Link from "next/link";
import { Lock } from "lucide-react";
import { Fragment } from "react";

export interface BreadcrumbSegment {
	label: string;
	href?: string;
}

/**
 * 52px top bar for workspace subpages (MCP servers add/custom/detail,
 * trigger editor/detail): mono breadcrumb trail on the left, an optional
 * status badge (e.g. UNSAVED), action buttons on the right. Mirrors the
 * agent editor's header bar.
 */
export function SubpageHeader({
	trail,
	badge,
	children,
}: {
	trail: BreadcrumbSegment[];
	badge?: React.ReactNode;
	children?: React.ReactNode;
}) {
	return (
		<header className="flex min-h-[68px] shrink-0 flex-wrap items-center gap-3 py-3 pl-16 pr-4 md:px-7">
			<span className="min-w-0 truncate tabular-nums text-[13px] text-muted-foreground">
				{trail.map((segment, i) => {
					const isLast = i === trail.length - 1;
					return (
						<Fragment key={`${segment.label}-${i}`}>
							{i > 0 && (
								<span className="text-ghost dark:text-panel-dim"> / </span>
							)}
							{segment.href ? (
								<Link
									href={segment.href}
									className="transition-colors hover:text-foreground"
								>
									{segment.label}
								</Link>
							) : (
								<span
									className={
										isLast ? "font-medium text-foreground" : undefined
									}
								>
									{segment.label}
								</span>
							)}
						</Fragment>
					);
				})}
			</span>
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
