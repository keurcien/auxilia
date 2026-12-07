"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

export interface PaginationProps {
	total: number;
	limit: number;
	offset: number;
	onOffsetChange: (offset: number) => void;
	/** Noun appended to the count, already pluralized (e.g. "agents"). */
	itemLabel?: string;
}

const PAGER_BUTTON_CLASS =
	"flex size-9 items-center justify-center rounded-full tabular-nums text-xs font-medium text-muted-foreground cursor-pointer transition-colors hover:bg-track hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";

/** Page indices to render as numbered squares: all of them when few, else
 * first/last/current±1 with `null` gaps for the ellipses. */
function pageItems(pageCount: number, current: number): (number | null)[] {
	if (pageCount <= 7) {
		return Array.from({ length: pageCount }, (_, i) => i);
	}
	const wanted = new Set(
		[0, pageCount - 1, current - 1, current, current + 1].filter(
			(page) => page >= 0 && page < pageCount,
		),
	);
	const items: (number | null)[] = [];
	for (const page of [...wanted].sort((a, b) => a - b)) {
		const prev = items[items.length - 1];
		if (typeof prev === "number" && page - prev > 1) items.push(null);
		items.push(page);
	}
	return items;
}

/** Footer under the rows: range count left, numbered pager right (the
 * active page is a raised white thumb on the track). */
export function PaginationFooter({
	total,
	limit,
	offset,
	onOffsetChange,
	itemLabel,
}: PaginationProps) {
	const pageCount = Math.max(1, Math.ceil(total / limit));
	const currentPage = Math.min(Math.floor(offset / limit), pageCount - 1);
	const start = offset + 1;
	const end = Math.min(offset + limit, total);

	return (
		<div className="flex shrink-0 items-center justify-between px-1 pt-3">
			<span className="text-[13px] text-muted-foreground">
				{start}–{end} of {total}
				{itemLabel ? ` ${itemLabel}` : ""}
			</span>
			{pageCount > 1 && (
				<span className="flex items-center gap-0.5 rounded-full bg-track p-1">
					<button
						type="button"
						aria-label="Previous page"
						disabled={currentPage === 0}
						className={PAGER_BUTTON_CLASS}
						onClick={() => {
							onOffsetChange(Math.max(0, offset - limit));
						}}
					>
						<ChevronLeft className="size-3.5" />
					</button>
					{pageItems(pageCount, currentPage).map((page, i) =>
						page === null ? (
							<span
								key={`gap-${i}`}
								className="px-1 tabular-nums text-xs text-muted-foreground"
							>
								…
							</span>
						) : (
							<button
								key={page}
								type="button"
								aria-label={`Page ${page + 1}`}
								aria-current={page === currentPage ? "page" : undefined}
								onClick={() => {
									onOffsetChange(page * limit);
								}}
								className={
									page === currentPage
										? "flex size-9 cursor-pointer items-center justify-center rounded-full bg-raised tabular-nums text-xs font-semibold text-foreground shadow-thumb"
										: PAGER_BUTTON_CLASS
								}
							>
								{page + 1}
							</button>
						),
					)}
					<button
						type="button"
						aria-label="Next page"
						disabled={currentPage >= pageCount - 1}
						className={PAGER_BUTTON_CLASS}
						onClick={() => {
							onOffsetChange(offset + limit);
						}}
					>
						<ChevronRight className="size-3.5" />
					</button>
				</span>
			)}
		</div>
	);
}
