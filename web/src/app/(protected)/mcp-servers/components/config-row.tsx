import type { ReactNode } from "react";
import { MODAL_CONTROL } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

// The server pages' values are read like the agent page's rows; editing
// swaps them for the glass design's underline field, in place.
export const MONO_CONTROL = cn(MODAL_CONTROL, "font-mono text-[13px]");

/** One label/value row of a section's list, like the trigger page's
 * "Runs with" rows. */
export function ConfigRow({
	label,
	htmlFor,
	error,
	children,
}: {
	label: ReactNode;
	htmlFor?: string;
	error?: string;
	children: ReactNode;
}) {
	return (
		<div className="flex min-h-[52px] flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
			<label
				htmlFor={htmlFor}
				className="w-36 shrink-0 text-[13px] text-muted-foreground"
			>
				{label}
			</label>
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				{children}
				{error && <span className="text-[12.5px] text-destructive">{error}</span>}
			</div>
		</div>
	);
}
