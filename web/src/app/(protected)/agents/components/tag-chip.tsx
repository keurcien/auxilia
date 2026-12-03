import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The gallery tag's chip: a soft grey pill, no icon. Shared by the agent
 * page (and its picker, which adds a chevron) and the agents list. */
export const TAG_CHIP =
	"inline-flex min-w-0 items-center gap-1.5 rounded-full bg-track font-medium text-foreground dark:bg-white/10";
export const TAG_CHIP_SIZE = {
	md: "h-8 px-3 text-[13px]",
	sm: "h-6 px-2.5 text-[12.5px]",
} as const;

export function TagChip({
	size = "sm",
	className,
	children,
}: {
	size?: keyof typeof TAG_CHIP_SIZE;
	className?: string;
	children: ReactNode;
}) {
	return (
		<span className={cn(TAG_CHIP, TAG_CHIP_SIZE[size], className)}>
			<span className="truncate">{children}</span>
		</span>
	);
}
