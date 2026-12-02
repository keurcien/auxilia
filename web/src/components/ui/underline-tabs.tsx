"use client";

import { cn } from "@/lib/utils";

export interface UnderlineTab<K extends string> {
	key: K;
	label: string;
	count?: number;
	/** Shows a warning dot after the label, with this text as its tooltip. */
	alert?: string;
}

interface UnderlineTabsProps<K extends string> {
	tabs: readonly UnderlineTab<K>[];
	value: K;
	onChange: (key: K) => void;
	className?: string;
}

/**
 * Glass segmented tabs: a pill track with the active segment raised on
 * white. (Named for its previous underline look; the API is unchanged.)
 * Used for page sections and view filters in workspace page headers.
 */
export function UnderlineTabs<K extends string>({
	tabs,
	value,
	onChange,
	className,
}: UnderlineTabsProps<K>) {
	return (
		<div
			className={cn(
				"inline-flex max-w-full gap-0.5 overflow-x-auto rounded-full bg-track p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
				className,
			)}
		>
			{tabs.map((tab) => {
				const active = tab.key === value;
				return (
					<button
						key={tab.key}
						type="button"
						aria-pressed={active}
						onClick={() => {
							onChange(tab.key);
						}}
						className={cn(
							"h-[38px] shrink-0 cursor-pointer whitespace-nowrap rounded-full px-4 text-[13.5px] font-medium transition-colors",
							active
								? "bg-raised text-foreground shadow-thumb"
								: "text-muted-foreground hover:text-foreground",
						)}
					>
						{tab.label}
						{tab.alert && (
							<span
								title={tab.alert}
								role="img"
								aria-label={tab.alert}
								className="ml-1.5 inline-block size-1.5 rounded-full bg-warning align-middle"
							/>
						)}
						{tab.count !== undefined && (
							<span
								className={cn(
									"ml-1.5 tabular-nums text-[12.5px]",
									active ? "text-foreground" : "text-muted-foreground",
								)}
							>
								{tab.count}
							</span>
						)}
					</button>
				);
			})}
		</div>
	);
}
