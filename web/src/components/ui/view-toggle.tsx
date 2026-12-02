"use client";

import { LayoutGrid, List } from "lucide-react";
import { cn } from "@/lib/utils";

export type ViewMode = "table" | "cards";

interface ViewToggleProps {
	value: ViewMode;
	onChange: (mode: ViewMode) => void;
	className?: string;
}

/** Glass view toggle: round thumbs on a pill track, active one raised white. */
export function ViewToggle({ value, onChange, className }: ViewToggleProps) {
	const segments: { mode: ViewMode; icon: React.ReactNode; label: string }[] = [
		{ mode: "table", icon: <List className="size-4" />, label: "Table view" },
		{ mode: "cards", icon: <LayoutGrid className="size-4" />, label: "Card view" },
	];

	return (
		<span
			className={cn(
				"inline-flex shrink-0 gap-0.5 rounded-full bg-track p-1",
				className,
			)}
		>
			{segments.map(({ mode, icon, label }) => (
				<button
					key={mode}
					type="button"
					title={label}
					aria-label={label}
					aria-pressed={value === mode}
					onClick={() => {
						onChange(mode);
					}}
					className={cn(
						"flex size-[38px] cursor-pointer items-center justify-center rounded-full transition-colors",
						value === mode
							? "bg-raised text-foreground shadow-thumb"
							: "text-muted-foreground hover:text-foreground",
					)}
				>
					{icon}
				</button>
			))}
		</span>
	);
}
