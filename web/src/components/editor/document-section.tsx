import type { ReactNode } from "react";
import { Plus } from "lucide-react";

/** The small petrol pill a section heading carries on its right (Add tool,
 * Versions…). Exported for headings whose action is more than a label. */
export const SECTION_ACTION =
	"-mr-2 flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-petrol transition-colors hover:bg-petrol-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 dark:text-panel-terminal dark:hover:bg-white/10";

/**
 * One section of a document page's central column (Instructions, Tools,
 * Files…): a heading with an optional add action or aside, then the content.
 * No card around it.
 */
export function DocumentSection({
	id,
	title,
	count,
	action,
	aside,
	as: Tag = "section",
	children,
}: {
	/** Anchor for the page's section nav. */
	id?: string;
	title: string;
	/** Shown muted after the title (Files 3, Used by 2). */
	count?: number;
	action?: { label: string; onClick: () => void };
	/** Anything else on the heading's right, when `action` is not enough. */
	aside?: ReactNode;
	/** `main` for the page's primary section (its instructions). */
	as?: "section" | "main";
	children: ReactNode;
}) {
	return (
		<Tag id={id} className="flex min-w-0 scroll-mt-20 flex-col gap-2.5">
			<div className="flex min-h-8 items-center justify-between gap-4">
				<h2 className="text-sm font-semibold text-foreground">
					{title}
					{count !== undefined && (
						<span className="ml-1.5 font-normal tabular-nums text-muted-foreground">
							{count}
						</span>
					)}
				</h2>
				{action && (
					<button type="button" onClick={action.onClick} className={SECTION_ACTION}>
						<Plus className="size-3" />
						{action.label}
					</button>
				)}
				{aside}
			</div>
			{children}
		</Tag>
	);
}

/** What a section says when it has nothing: one quiet line, no box. */
export function SectionEmpty({ children }: { children: ReactNode }) {
	return <p className="text-[13px] text-muted-foreground">{children}</p>;
}

/** The rows of a section: straight on the page, flush with the heading,
 * split by hairlines. No card, no row borders. */
export const SECTION_LIST =
	"flex flex-col divide-y divide-hover border-y border-hover dark:divide-white/5 dark:border-white/5";
