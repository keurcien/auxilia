import { FileText } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A skill's figure: the round petrol document mark it wears in lists
 * beside agents (an agent's skills, the add dialog).
 * `className` sets the size; `iconClassName` the glyph's.
 */
export function SkillMark({
	className,
	iconClassName = "size-3.5",
}: {
	className: string;
	iconClassName?: string;
}) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"flex shrink-0 items-center justify-center rounded-full border border-input bg-petrol-tint text-petrol dark:border-white/10 dark:bg-white/10 dark:text-panel-terminal",
				className,
			)}
		>
			<FileText className={iconClassName} />
		</span>
	);
}
