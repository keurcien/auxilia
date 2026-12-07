"use client";

import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { FilterMenu, type FilterFacet } from "@/components/ui/filter-menu";
import { WorkspaceTopBarButton } from "@/components/layout/workspace-page";
import type { ActiveFilter } from "@/hooks/use-faceted-filter";

interface ListToolbarProps {
	/** e.g. "Search agents" — also the field's accessible name. */
	placeholder: string;
	search: string;
	onSearchChange: (value: string) => void;
	/** The Filter menu; omit to hide it (an empty workspace). */
	facets?: FilterFacet[];
	/** The filters in use; omit for a list with search only. */
	active?: ActiveFilter[];
	/** Shown at the right of the filter line while the list is narrowed,
	 * e.g. "3 of 12 agents". */
	summary?: ReactNode;
	/** A quiet action riding on the underline's right end, after Filter
	 * (e.g. "Add a custom server"). */
	trailing?: ReactNode;
}

/** The workspace lists' toolbar: one underline across the column — the
 * search, with Filter riding on its right end — and under it a single line
 * of what the filters keep. */
export function ListToolbar({
	placeholder,
	search,
	onSearchChange,
	facets,
	active = [],
	summary,
	trailing,
}: ListToolbarProps) {
	const narrowed = active.length > 0 || !!search;
	return (
		<div className="mb-16 flex flex-col gap-3">
			<div className="group/search flex items-center gap-5 border-b-[1.5px] border-foreground/15 transition-colors dark:border-white/20 focus-within:border-petrol dark:focus-within:border-panel-terminal">
				<label className="flex h-12 min-w-0 flex-1 cursor-text items-center gap-3 text-muted-foreground group-focus-within/search:text-petrol dark:group-focus-within/search:text-panel-terminal">
					<Search className="size-[18px] shrink-0" />
					<input
						type="search"
						aria-label={placeholder}
						placeholder={placeholder}
						value={search}
						onChange={(event) => {
							onSearchChange(event.target.value);
						}}
						className="h-full min-w-0 flex-1 bg-transparent text-lg text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
					/>
				</label>
				{facets && <FilterMenu facets={facets} />}
				{trailing}
			</div>
			{/* Always laid out at one line's height, empty when nothing narrows
			    the list, so a filter never moves the table. */}
			<div className="flex h-[22px] items-center gap-6 text-[13.5px]">
				{narrowed && (
					<>
						<span className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
							{active.map((filter, i) => (
								<span key={filter.id} className="flex min-w-0 items-center gap-3">
									{i > 0 && (
										<span aria-hidden className="text-ring">
											·
										</span>
									)}
									<span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-muted-foreground">
										{filter.label}
										<span
											title={filter.title}
											className="flex min-w-0 items-center truncate font-semibold text-petrol dark:text-panel-terminal"
										>
											{filter.value}
										</span>
										<button
											type="button"
											aria-label={`Clear ${filter.label} filter`}
											onClick={filter.remove}
											className="flex size-[22px] shrink-0 cursor-pointer items-center justify-center rounded-full text-petrol transition-colors hover:bg-petrol-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 dark:text-panel-terminal dark:hover:bg-white/10"
										>
											<X className="size-3.5" />
										</button>
									</span>
								</span>
							))}
						</span>
						{summary && (
							<span
								aria-live="polite"
								className="shrink-0 tabular-nums text-[13px] text-muted-foreground"
							>
								{summary}
							</span>
						)}
					</>
				)}
			</div>
		</div>
	);
}

/** A workspace list's empty state: a round figure, a title, a line, and an
 * optional action. */
export function ListEmptyState({
	icon,
	title,
	subtitle,
	action,
}: {
	icon: ReactNode;
	title: string;
	subtitle: string;
	action?: { label: string; icon: ReactNode; onClick: () => void };
}) {
	return (
		<div className="flex flex-col items-center justify-center px-8 py-16 animate-in fade-in slide-in-from-bottom-2 duration-400">
			<div className="mb-5 flex size-14 items-center justify-center rounded-full bg-raised text-foreground shadow-pill [&_svg]:size-5 [&_svg]:text-current">
				{icon}
			</div>

			<div className="mb-1.5 text-lg font-semibold tracking-[-0.01em] text-foreground">
				{title}
			</div>

			<div className="mb-6 max-w-[340px] text-center text-sm leading-relaxed text-muted-foreground text-pretty">
				{subtitle}
			</div>

			{action && (
				// The page header's own "New …" action: words, no container.
				<WorkspaceTopBarButton
					onClick={action.onClick}
					className="text-base [&_svg]:size-4 [&_svg]:text-current"
				>
					{action.icon}
					{action.label}
				</WorkspaceTopBarButton>
			)}
		</div>
	);
}
