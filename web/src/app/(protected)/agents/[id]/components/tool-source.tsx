import Image from "next/image";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A tool source in the agent's Tools list (an MCP server or the code
 * sandbox): its icon, its name and a one-line summary of what it gives the
 * agent. The whole row opens it; its tools then list under the name, in
 * the same text column.
 */
export function ToolSourceHeader({
	iconUrl,
	name,
	summary,
	alert = false,
	expanded,
	onToggle,
	trailing,
}: {
	iconUrl: string;
	name: string;
	summary: ReactNode;
	/** Summary reads as a problem (e.g. not connected). */
	alert?: boolean;
	expanded: boolean;
	onToggle: () => void;
	/** An action beside the row, outside the toggle (e.g. Connect). */
	trailing?: ReactNode;
}) {
	return (
		<div className="flex items-center gap-2">
			<button
				type="button"
				onClick={onToggle}
				aria-expanded={expanded}
				className="group flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 py-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-petrol/40"
			>
				<span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white shadow-[0_1px_2px_rgba(14,15,43,0.06)] ring-1 ring-black/[0.06] dark:bg-white/90">
					<Image
						unoptimized
						width={18}
						height={18}
						src={iconUrl}
						alt=""
						className="object-contain"
					/>
				</span>
				<span className="min-w-0 flex-1">
					<span className="block truncate text-sm font-semibold text-foreground">
						{name}
					</span>
					<span
						className={cn(
							"mt-0.5 block truncate tabular-nums text-[12.5px]",
							alert ? "text-[#B04A3A] dark:text-[#E8907F]" : "text-muted-foreground",
						)}
					>
						{summary}
					</span>
				</span>
				{!trailing && (
					<ChevronRight
						aria-hidden
						className={cn(
							"size-4 shrink-0 text-meta transition-transform duration-200 group-hover:text-foreground dark:text-panel-dim",
							expanded && "rotate-90",
						)}
					/>
				)}
			</button>
			{trailing}
		</div>
	);
}

/** Where a source's tools sit when open: indented to the name's text column
 * (icon 36 + gap 14), each tool split by a hairline that
 * starts there too. */
export function ToolSourceBody({ children }: { children: ReactNode }) {
	return <div className="pb-2 pl-[50px]">{children}</div>;
}

/** One tool inside an open source: name, a one-line description, and on the
 * right its rule (a toggle when editing, a word when reading). */
export function ToolLine({
	name,
	description,
	muted = false,
	highlight = false,
	faded = false,
	trailing,
}: {
	name: string;
	description?: string;
	muted?: boolean;
	/** Picked out among its siblings (an enabled tool in a list being edited). */
	highlight?: boolean;
	/** Set back from its siblings (a disabled tool in a list being edited). */
	faded?: boolean;
	trailing?: ReactNode;
}) {
	return (
		<div className="flex items-center gap-4 border-t border-hover py-2.5 dark:border-white/5">
			<span className={cn("min-w-0 flex-1", faded && "opacity-70")}>
				<span
					className={cn(
						"block truncate text-[13.5px]",
						highlight ? "font-semibold" : "font-medium",
						muted ? "text-muted-foreground" : "text-foreground",
					)}
				>
					{name}
				</span>
				{description && (
					<span className="mt-px block truncate text-[12.5px] text-muted-foreground">
						{description}
					</span>
				)}
			</span>
			{trailing && <span className="shrink-0">{trailing}</span>}
		</div>
	);
}

/** Text actions under an open source's tools (details, remove). */
export function ToolSourceActions({ children }: { children: ReactNode }) {
	return (
		<div className="border-t border-hover pt-2 dark:border-white/5">
			{/* Pulled left by the links' own padding, so their text lines up
			    with the tool names while the hairline above does too. */}
			<div className="-ml-2.5 flex flex-wrap items-center gap-1">{children}</div>
		</div>
	);
}

export const TOOL_SOURCE_LINK =
	"cursor-pointer rounded-full px-2.5 py-1.5 text-[12.5px] font-semibold text-petrol transition-colors hover:bg-petrol-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 dark:text-panel-terminal dark:hover:bg-white/10";
export const TOOL_SOURCE_DANGER =
	"cursor-pointer rounded-full px-2.5 py-1.5 text-[12.5px] font-semibold text-[#B04A3A] transition-colors hover:bg-[#FBEFED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B04A3A]/40 dark:hover:bg-[#B04A3A]/10";
