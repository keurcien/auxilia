import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/* The Settings tabs' shared pieces, on the workspace lists' look: a quiet
 * line saying what the tab is for with its action riding on the right, rows
 * straight on the page, and sentence-case words instead of chips. */

/** What the tab is for, with its one action (a text action) on the right. */
export function SettingsIntro({
	children,
	action,
}: {
	children: ReactNode;
	action?: ReactNode;
}) {
	return (
		<div className="mb-12 flex flex-wrap items-start gap-x-10 gap-y-3">
			<p className="max-w-[600px] flex-[1_1_360px] text-[15px] leading-6 text-muted-foreground text-pretty">
				{children}
			</p>
			{action && <span className="ml-auto shrink-0">{action}</span>}
		</div>
	);
}

/** A section's action: ink words, an icon, underline on hover — no container. */
export function SettingsAction({
	className,
	children,
	...props
}: React.ComponentProps<"button">) {
	return (
		<button
			type="button"
			className={cn(
				"inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-0.5 text-[15px] font-medium text-foreground underline-offset-[5px] transition-opacity hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 active:opacity-70 disabled:cursor-default disabled:opacity-50 disabled:no-underline [&_svg]:size-4",
				className,
			)}
			{...props}
		>
			{children}
		</button>
	);
}

/** A group of rows under the intro (a provider's models): a title and a
 * quiet count. */
export function SettingsGroupHeading({
	title,
	count,
	first = false,
}: {
	title: string;
	count?: ReactNode;
	first?: boolean;
}) {
	return (
		<div className={cn("mb-3 flex items-baseline gap-2.5", !first && "mt-12")}>
			<h2 className="text-lg font-semibold tracking-[-0.01em] text-foreground">
				{title}
			</h2>
			{count !== undefined && (
				<span className="tabular-nums text-[13px] text-muted-foreground">
					{count}
				</span>
			)}
		</div>
	);
}

/** A round figure for rows that have no picture of their own. */
export function RoundFigure({
	children,
	muted = false,
}: {
	children: ReactNode;
	muted?: boolean;
}) {
	return (
		<span
			className={cn(
				"flex size-10 shrink-0 items-center justify-center rounded-full bg-raised text-muted-foreground shadow-pill transition-opacity",
				muted && "opacity-50",
			)}
		>
			{children}
		</span>
	);
}

/** One line of feedback under the intro: a sync summary, a failed write. */
export function SettingsStatus({
	status,
}: {
	status: { kind: "info" | "error"; text: string } | null;
}) {
	if (!status) return null;
	return (
		<p
			role={status.kind === "error" ? "alert" : "status"}
			className={cn(
				"-mt-8 mb-8 text-[13.5px] font-medium",
				status.kind === "error" ? "text-destructive" : "text-muted-foreground",
			)}
		>
			{status.text}
		</p>
	);
}
