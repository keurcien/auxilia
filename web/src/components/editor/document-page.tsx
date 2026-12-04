"use client";

import {
	useEffect,
	useState,
	type ComponentProps,
	type ReactNode,
	type RefObject,
} from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

// Rail actions are text, not buttons: no fill, no border, an underline on
// hover — the same treatment as the pages' "New …" actions. The primary one
// (Test in chat, Save) is told apart by colour alone.
const RAIL_ACTION =
	"inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md text-sm underline-offset-[5px] transition-opacity hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 active:opacity-70 disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline";

/** One action in a document page's rail (Edit, Save, Archive…). */
export function RailAction({
	primary = false,
	className,
	...props
}: ComponentProps<"button"> & { primary?: boolean }) {
	return (
		<button
			type="button"
			className={cn(
				RAIL_ACTION,
				primary
					? "font-semibold text-petrol dark:text-panel-terminal"
					: "font-medium text-foreground",
				className,
			)}
			{...props}
		/>
	);
}

/** A statement in the rail rather than an action (Read-only, synced…). */
export function RailNote({ className, ...props }: ComponentProps<"span">) {
	return (
		<span
			className={cn(
				"inline-flex min-h-9 cursor-default items-center gap-1.5 text-sm font-medium text-muted-foreground",
				className,
			)}
			{...props}
		/>
	);
}

export function RailUnsaved() {
	return <span className="text-[13px] font-medium text-warning">Unsaved</span>;
}

/** The page's central column: identity and every section read top to bottom. */
export const DOCUMENT_COLUMN = "mx-auto w-full max-w-3xl";

interface DocumentPageProps {
	/** The page's scroll container — owners read it for section navs and
	 * scroll restoration. */
	scrollRef: RefObject<HTMLDivElement | null>;
	/** The page title: once it has scrolled under the rail, `identity`
	 * slides into the rail. */
	titleRef: RefObject<HTMLElement | null>;
	/** A small figure and the name, shown in the docked rail. */
	identity: ReactNode;
	/** The rail's actions, right-aligned on the breadcrumb's line. */
	actions: ReactNode;
	/** The breadcrumb: the list this page belongs to, then the page itself. */
	parent: { label: string; href: string };
	current: string;
	/** Play the page's fade-in. Off when the page remounts for a mode switch:
	 * it is already on screen, a fade would read as a reload. */
	animateIn?: boolean;
	children: ReactNode;
}

/**
 * The agent and skill pages' frame: one scrolling page with a breadcrumb,
 * an action rail and a centred column below it.
 *
 * The rail is a zero-height sticky row, so at rest the actions sit on the
 * breadcrumb's line exactly where a header would put them. Once the page
 * scrolls they dock into a glass pill pinned to the panel's top edge; when
 * the title passes beneath, `identity` slides in ahead of them.
 */
export function DocumentPage({
	scrollRef,
	titleRef,
	identity,
	actions,
	parent,
	current,
	animateIn = true,
	children,
}: DocumentPageProps) {
	const [railEl, setRailEl] = useState<HTMLDivElement | null>(null);
	const [railDocked, setRailDocked] = useState(false);
	const [railShowsName, setRailShowsName] = useState(false);

	useEffect(() => {
		const root = scrollRef.current;
		if (!root || !railEl) return;
		const update = () => {
			setRailDocked(root.scrollTop > 4);
			const title = titleRef.current;
			// Once the title has all but left the page, not while it still
			// shares the rail's line: the name hands over, never repeats.
			setRailShowsName(
				Boolean(
					title &&
						title.getBoundingClientRect().bottom <
							railEl.getBoundingClientRect().top,
				),
			);
		};
		update();
		root.addEventListener("scroll", update, { passive: true });
		return () => {
			root.removeEventListener("scroll", update);
		};
	}, [scrollRef, titleRef, railEl]);

	const backToTop = () => {
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		scrollRef.current?.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
	};

	return (
		<div
			ref={scrollRef}
			className={cn(
				"@container flex h-full min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pt-5 pb-9 sm:px-7 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
				animateIn && "animate-in fade-in duration-300",
			)}
		>
			<div className="pointer-events-none sticky top-0 z-20 -mb-6 flex h-0 shrink-0 justify-end">
				<div
					ref={setRailEl}
					data-docked={railDocked}
					className="pointer-events-auto -mt-2 -mr-6 flex h-[52px] items-center rounded-[20px] border border-transparent px-6 transition-[background,border-color,box-shadow,backdrop-filter] duration-300 ease-out data-[docked=true]:glass-rail"
				>
					<div
						aria-hidden={!railShowsName}
						data-show={railShowsName}
						className="grid grid-cols-[0fr] opacity-0 transition-[grid-template-columns,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] data-[show=true]:grid-cols-[1fr] data-[show=true]:opacity-100"
					>
						<div className="min-w-0 overflow-hidden">
							<button
								type="button"
								tabIndex={railShowsName ? 0 : -1}
								title="Back to top"
								onClick={backToTop}
								className="mr-5 flex max-w-[280px] cursor-pointer items-center gap-2 whitespace-nowrap border-r border-hover pr-5 text-sm font-medium text-foreground dark:border-white/10 [&>span]:truncate"
							>
								{identity}
							</button>
						</div>
					</div>
					<div className="flex shrink-0 items-center gap-x-6">{actions}</div>
				</div>
			</div>

			{/* Breadcrumb: stays in the page and scrolls away with it. */}
			<header className="flex min-h-9 shrink-0 items-center pl-12 md:pl-0">
				<span className="min-w-0 truncate tabular-nums text-[13px] text-muted-foreground">
					<Link href={parent.href} className="transition-colors hover:text-petrol">
						{parent.label}
					</Link>{" "}
					/ <span className="font-medium text-foreground">{current}</span>
				</span>
			</header>

			{children}
		</div>
	);
}
