import type { ReactNode } from "react";
import { Plus } from "lucide-react";

/**
 * One capability section (Tools, Skills, Subagents) in the editor's side
 * column: a heading with its add action, then the rows. No card around it.
 */
export function CapabilitySection({
	id,
	title,
	action,
	children,
}: {
	/** Anchor for the editor's section nav. */
	id?: string;
	title: string;
	action?: { label: string; onClick: () => void };
	children: ReactNode;
}) {
	return (
		<section id={id} className="flex scroll-mt-20 flex-col gap-2.5">
			<div className="flex min-h-8 items-center justify-between gap-4">
				<h2 className="text-sm font-semibold text-foreground">{title}</h2>
				{action && (
					<button
						type="button"
						onClick={action.onClick}
						className="-mr-2 flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-petrol transition-colors hover:bg-petrol-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 dark:text-panel-terminal dark:hover:bg-white/10"
					>
						<Plus className="size-3" />
						{action.label}
					</button>
				)}
			</div>
			{children}
		</section>
	);
}

/** What a section says when it has nothing: one quiet line, no box. */
export function CapabilityEmpty({ children }: { children: ReactNode }) {
	return <p className="text-[13px] text-muted-foreground">{children}</p>;
}

/** The rows of a section: straight on the page, flush with the heading,
 * split by hairlines. No card, no row borders. */
export const CAPABILITY_LIST =
	"flex flex-col divide-y divide-hover border-y border-hover dark:divide-white/5 dark:border-white/5";
