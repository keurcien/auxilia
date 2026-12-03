"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight, ListFilter, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FilterOption {
	value: string;
	label: string;
	/** Agents this option would show, with the other filters applied. */
	count: number;
	icon?: ReactNode;
}

export interface FilterFacet {
	key: string;
	label: string;
	options: FilterOption[];
	selected: string[];
	onChange: (values: string[]) => void;
}

// Past this many options a list gets a search field (owners and MCP
// servers run long in a large workspace).
const SEARCH_THRESHOLD = 8;

const MENU_SURFACE =
	"z-50 rounded-[18px] border border-(--glass-border) bg-canvas p-1.5 shadow-[0_1px_2px_rgba(14,15,43,0.08),0_24px_48px_-20px_rgba(20,70,64,0.32)] dark:bg-card data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0";

const MENU_ROW =
	"flex min-h-9 cursor-pointer select-none items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] text-foreground outline-none transition-colors focus:bg-hover data-[state=open]:bg-hover dark:focus:bg-white/5 dark:data-[state=open]:bg-white/5";

const LIST_SURFACE =
	"flex max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] w-[272px] flex-col";

/** The toolbar's one Filter button: a menu of filter kinds (MCP server, Tag,
 * Owner, Access, Archived), each opening a submenu of checkboxes with
 * counts. Values inside one kind widen the result (any of them); kinds
 * narrow each other. */
export function AgentFilterMenu({ facets }: { facets: FilterFacet[] }) {
	return (
		<DropdownMenuPrimitive.Root>
			<DropdownMenuPrimitive.Trigger asChild>
				<button
					type="button"
					aria-label="Filter"
					title="Filter"
					className="-mr-2 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 data-[state=open]:bg-hover data-[state=open]:text-petrol dark:hover:bg-white/5 dark:hover:text-white dark:data-[state=open]:bg-white/5 dark:data-[state=open]:text-panel-terminal"
				>
					{/* Same size as the search field's magnifier. */}
					<ListFilter className="size-[18px]" />
				</button>
			</DropdownMenuPrimitive.Trigger>

			<DropdownMenuPrimitive.Portal>
				<DropdownMenuPrimitive.Content
					align="end"
					sideOffset={10}
					className={cn(MENU_SURFACE, "w-[220px]")}
				>
					<p className="px-2.5 pt-1.5 pb-1 text-[12.5px] text-muted-foreground">
						Filter by
					</p>
					{facets.map((facet) => (
						<FacetSubmenu key={facet.key} facet={facet} />
					))}
				</DropdownMenuPrimitive.Content>
			</DropdownMenuPrimitive.Portal>
		</DropdownMenuPrimitive.Root>
	);
}

function FacetSubmenu({ facet }: { facet: FilterFacet }) {
	const { label, selected } = facet;
	return (
		<DropdownMenuPrimitive.Sub>
			<DropdownMenuPrimitive.SubTrigger className={MENU_ROW}>
				<span className="flex-1">{label}</span>
				{selected.length > 0 && (
					<span className="tabular-nums text-[12.5px] font-semibold text-petrol dark:text-panel-terminal">
						{selected.length}
					</span>
				)}
				<ChevronRight className="size-3.5 text-muted-foreground" />
			</DropdownMenuPrimitive.SubTrigger>

			<DropdownMenuPrimitive.Portal>
				<DropdownMenuPrimitive.SubContent
					sideOffset={6}
					alignOffset={-6}
					className={cn(MENU_SURFACE, LIST_SURFACE)}
				>
					<FacetOptions facet={facet} />
				</DropdownMenuPrimitive.SubContent>
			</DropdownMenuPrimitive.Portal>
		</DropdownMenuPrimitive.Sub>
	);
}

/** One facet's values as checkboxes with counts, and a search field once the
 * list runs long. Mounted only while its menu is open, so the query resets
 * on close. */
function FacetOptions({ facet }: { facet: FilterFacet }) {
	const { label, options, selected, onChange } = facet;
	const [query, setQuery] = useState("");
	const inputRef = useRef<HTMLInputElement>(null);
	const searchable = options.length > SEARCH_THRESHOLD;

	// A long list opens ready to type into: the search field takes focus
	// once the menu has mounted (Radix would focus its first item).
	useEffect(() => {
		if (!searchable) return;
		const frame = requestAnimationFrame(() => {
			inputRef.current?.focus();
		});
		return () => {
			cancelAnimationFrame(frame);
		};
	}, [searchable]);

	const needle = query.trim().toLowerCase();
	const shown = needle
		? options.filter((option) => option.label.toLowerCase().includes(needle))
		: options;

	const toggle = (value: string, checked: boolean) => {
		onChange(
			checked ? [...selected, value] : selected.filter((v) => v !== value),
		);
	};

	return (
		<>
			{searchable && (
				<label className="mx-2.5 mb-1 flex h-9 shrink-0 items-center gap-2 border-b-[1.5px] border-foreground/15 text-muted-foreground focus-within:border-petrol">
					<Search className="size-3.5 shrink-0" />
					<input
						ref={inputRef}
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
						}}
						// Keep typing (and the caret keys) out of the menu's own
						// key handling; Up/Down, Tab and Escape still reach it.
						onKeyDown={(event) => {
							if (
								!["ArrowDown", "ArrowUp", "Escape", "Tab"].includes(event.key)
							) {
								event.stopPropagation();
							}
						}}
						aria-label={`Search ${label.toLowerCase()}`}
						placeholder={`Search ${label.toLowerCase()}`}
						className="min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground"
					/>
				</label>
			)}

			<div className="min-h-0 overflow-y-auto [scrollbar-width:thin]">
				{shown.map((option) => {
					const checked = selected.includes(option.value);
					return (
						<DropdownMenuPrimitive.CheckboxItem
							key={option.value}
							checked={checked}
							onCheckedChange={(next) => {
								toggle(option.value, next);
							}}
							// Stay open: several values are often picked in a row.
							onSelect={(event) => {
								event.preventDefault();
							}}
							className={cn(
								MENU_ROW,
								option.count === 0 && !checked && "text-muted-foreground",
							)}
						>
							<span
								className={cn(
									"flex size-4 shrink-0 items-center justify-center rounded-[5px] border-[1.5px] transition-colors",
									checked
										? "border-petrol bg-petrol text-white dark:border-panel-terminal dark:bg-panel-terminal dark:text-ink"
										: "border-ring",
								)}
							>
								{checked && <Check className="size-3" strokeWidth={3} />}
							</span>
							{option.icon}
							<span className="min-w-0 flex-1 truncate">{option.label}</span>
							<span className="tabular-nums text-[12.5px] text-muted-foreground">
								{option.count}
							</span>
						</DropdownMenuPrimitive.CheckboxItem>
					);
				})}
				{shown.length === 0 && (
					<p className="px-2.5 py-2 text-[13px] text-muted-foreground">
						No match
					</p>
				)}
			</div>
		</>
	);
}
