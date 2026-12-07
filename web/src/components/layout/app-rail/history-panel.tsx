"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, Loader2, MoreVertical, Pencil, Search, Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useThreadsStore } from "@/stores/threads-store";
import { useRailStore } from "@/stores/rail-store";
import { useActiveRunThreadIds } from "@/hooks/use-active-runs";
import * as threadsApi from "@/lib/api/resources/threads";
import type { Thread } from "@/types/threads";
import { RAIL_MENU_LEFT } from "./rail-geometry";
import { RenameThreadDialog } from "./rename-thread-dialog";
import { ThreadRow, shortTimeAgo, threadHref, threadLabels } from "./thread-row";

type Group = { label: string; threads: Thread[] };

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfToday(): number {
	const now = new Date();
	return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

/** Today / Yesterday / Last 7 days / Earlier, newest first (the store's order). */
function groupThreads(threads: Thread[]): Group[] {
	const today = startOfToday();
	const groups: Group[] = [
		{ label: "Today", threads: [] },
		{ label: "Yesterday", threads: [] },
		{ label: "Last 7 days", threads: [] },
		{ label: "Earlier", threads: [] },
	];
	for (const thread of threads) {
		const at = new Date(thread.createdAt).getTime();
		const index =
			at >= today ? 0 : at >= today - DAY_MS ? 1 : at >= today - 6 * DAY_MS ? 2 : 3;
		groups[index].threads.push(thread);
	}
	return groups.filter((group) => group.threads.length > 0);
}

/** The row's time label, matched to its group: 24m, 18:05, Tue, 12 Nov. */
function whenLabel(dateStr: string): string {
	const date = new Date(dateStr);
	const today = startOfToday();
	if (date.getTime() >= today) return shortTimeAgo(dateStr);
	if (date.getTime() >= today - DAY_MS) {
		return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
	}
	if (date.getTime() >= today - 6 * DAY_MS) {
		return date.toLocaleDateString("en-GB", { weekday: "short" });
	}
	return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** The glass History panel that opens beside the rail. */
export function HistoryPanel() {
	const pathname = usePathname();
	const open = useRailStore((state) => state.open === "history");
	const pinned = useRailStore((state) => state.open === "history" && state.pinned);
	const setRailOpen = useRailStore((state) => state.setOpen);
	const hover = useRailStore((state) => state.hover);
	const leave = useRailStore((state) => state.leave);
	const { threads, total, isLoadingMore, loadMoreThreads, removeThread } = useThreadsStore();
	const activeRunThreadIds = useActiveRunThreadIds(threads);
	const [query, setQuery] = useState("");
	const [renaming, setRenaming] = useState<Thread | null>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (!open) return;
		// Only a deliberate open takes focus: a hover must not steal it from the composer.
		if (pinned) searchRef.current?.focus();
		// While a thread's menu is open, a click anywhere (its ⋯ button
		// included: the open menu makes the page unclickable, so the click
		// lands on the body) closes that menu only, not the panel.
		const menuOpen = () => document.querySelector("[role=menu][data-state=open]") !== null;
		const onKey = (event: KeyboardEvent) => {
			// An Escape a menu or dialog already handled (Radix prevents its
			// default) closes that layer only.
			if (event.key === "Escape" && !event.defaultPrevented) setRailOpen(null);
		};
		// Outside clicks close it, except on the rail (its History button toggles)
		// and on menus/dialogs portalled out of the panel.
		const onPointer = (event: PointerEvent) => {
			if (menuOpen()) return;
			const target = event.target as HTMLElement;
			if (panelRef.current?.contains(target)) return;
			if (target.closest("[data-app-rail], [role=menu], [role=dialog]")) return;
			setRailOpen(null);
		};
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPointer);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPointer);
		};
	}, [open, pinned, setRailOpen]);

	const groups = useMemo(() => {
		const q = query.trim().toLowerCase();
		const visible = q
			? threads.filter((thread) => {
					const { title, subtitle } = threadLabels(thread);
					return (
						title.toLowerCase().includes(q) ||
						(subtitle ?? "").toLowerCase().includes(q)
					);
				})
			: threads;
		return groupThreads(visible);
	}, [threads, query]);

	const handleDelete = (threadId: string) => {
		threadsApi
			.deleteThread(threadId)
			.then(() => {
				removeThread(threadId);
			})
			.catch((error: unknown) => {
				console.error("Error deleting thread: ", error);
			});
	};

	return (
		<>
			<div
				ref={panelRef}
				onPointerEnter={() => {
					hover("history");
				}}
				onPointerLeave={() => {
					leave("history");
				}}
				role="dialog"
				aria-label="History"
				aria-hidden={!open}
				inert={!open}
				className={cn(
					"glass-panel fixed top-3 bottom-3 z-40 flex w-[320px] flex-col rounded-[20px] p-3",
					RAIL_MENU_LEFT,
					"transition-[opacity,transform] duration-150 ease-out",
					open ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-2 opacity-0",
				)}
			>
				{/* No box: an underline, like the Agents page search. */}
				<label className="group/search mx-1 flex h-11 shrink-0 cursor-text items-center gap-2.5 border-b-[1.5px] border-foreground/15 text-meta transition-colors focus-within:border-petrol focus-within:text-petrol dark:border-white/20 dark:focus-within:border-panel-terminal dark:focus-within:text-panel-terminal">
					<Search className="size-4 shrink-0" />
					<input
						ref={searchRef}
						type="search"
						aria-label="Search threads"
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
						}}
						placeholder="Search threads"
						className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-meta [&::-webkit-search-cancel-button]:hidden"
					/>
				</label>

				<div className="-mx-1 mt-1 min-h-0 flex-1 overflow-y-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					{groups.length === 0 && (
						<p className="px-2.5 py-8 text-center text-[13.5px] text-meta">
							{query ? "No threads match." : "No conversations yet."}
						</p>
					)}
					{groups.map((group) => (
						<section key={group.label}>
							<h2 className="px-2.5 pt-3 pb-1 text-[12.5px] font-normal text-meta">
								{group.label}
							</h2>
							{group.threads.map((thread) => (
								<div key={thread.id} className="group/row relative">
									<ThreadRow
										thread={thread}
										when={whenLabel(thread.createdAt)}
										active={pathname === threadHref(thread)}
										running={activeRunThreadIds.has(thread.id)}
										// The row stays lit while the pointer is on its ⋯ button
										// (a sibling, not a child of the link) or its menu is open.
										className="pr-9 group-hover/row:bg-hover group-has-data-[state=open]/row:bg-hover dark:group-hover/row:bg-white/5 dark:group-has-data-[state=open]/row:bg-white/5"
									/>
									<DropdownMenu
										side="bottom"
										align="end"
										compact
										trigger={
											<button
												type="button"
												aria-label="Thread options"
												className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-meta opacity-0 transition-opacity group-hover/row:opacity-100 hover:bg-track hover:text-foreground focus-visible:opacity-100 data-[state=open]:bg-track data-[state=open]:text-foreground data-[state=open]:opacity-100"
											>
												<MoreVertical className="size-4" />
											</button>
										}
										items={[
											{
												label: "Rename",
												icon: <Pencil />,
												onClick: () => {
													setRenaming(thread);
												},
											},
											{
												label: "Delete",
												icon: <Trash2 />,
												destructive: true,
												onClick: () => {
													handleDelete(thread.id);
												},
											},
										]}
									/>
								</div>
							))}
						</section>
					))}
					{threads.length < total && !query && (
						<button
							type="button"
							disabled={isLoadingMore}
							onClick={() => {
								void loadMoreThreads();
							}}
							className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-[13.5px] text-subtle transition-colors hover:bg-hover disabled:cursor-default disabled:opacity-60 dark:hover:bg-white/5"
						>
							{isLoadingMore ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : (
								<ChevronDown className="size-3.5" />
							)}
							{isLoadingMore ? "Loading…" : "Show more"}
						</button>
					)}
				</div>
			</div>
			<RenameThreadDialog
				thread={renaming}
				onOpenChange={(isOpen) => {
					if (!isOpen) setRenaming(null);
				}}
			/>
		</>
	);
}
