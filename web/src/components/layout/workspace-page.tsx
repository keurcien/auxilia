"use client";

import { BackButton } from "@/components/layout/back-button";
import { PageContainer } from "@/components/layout/page-container";
import { SearchBar } from "@/components/ui/search-bar";
import { cn } from "@/lib/utils";

interface WorkspaceSearch {
	placeholder: string;
	value: string;
	onChange: (value: string) => void;
}

interface WorkspacePageProps {
	/** Page identifier. The glass header has no breadcrumb; kept so pages
	 * stay addressable by slug. */
	slug?: string;
	title: string;
	/** For a subpage: the list it belongs to. Puts a back button in the
	 * panel's top-left corner, as on the agent editor; Back goes there when
	 * there is no previous page. */
	back?: { href: string; label: string };
	/** Quiet line above the title; omit for none. */
	intro?: string;
	/** Quiet line under the title, saying what the page is for. */
	description?: string;
	search?: WorkspaceSearch;
	/** Primary action(s) beside the search — use WorkspaceTopBarButton */
	actions?: React.ReactNode;
	/** Toolbar row under the header (tabs, view toggles). Push an item to
	 * the right edge with `ml-auto`. */
	headerRight?: React.ReactNode;
	/** Pin the page (no page scroll) and give children the remaining height —
	 * for content that scrolls internally (e.g. a capped table body). */
	fillHeight?: boolean;
	/** Hold the page to one centred reading column, like the agent editor,
	 * instead of the full panel width. */
	column?: boolean;
	children: React.ReactNode;
}

/**
 * Shared chrome for workspace pages (Agents, MCP servers, Users, Triggers):
 * the glass page header — an optional quiet intro line over the large title, with
 * search and the primary action on the right — then a toolbar row (tabs,
 * view toggles) and the scrollable content.
 */
export function WorkspacePage({
	title,
	back,
	intro,
	description,
	search,
	actions,
	headerRight,
	fillHeight = false,
	column = false,
	children,
}: WorkspacePageProps) {
	return (
		<div
			className={cn(
				"flex h-full min-w-0 flex-1 flex-col",
				!fillHeight &&
					"overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
			)}
		>
			{back && (
				// Where the document pages (agent editor) put theirs: the panel's
				// top-left corner, scrolling away with the page.
				<div className="shrink-0 px-4 pt-5 sm:px-7">
					<header className="flex min-h-9 items-center pl-12 md:pl-0">
						<BackButton fallbackHref={back.href} label={back.label} />
					</header>
				</div>
			)}
			<PageContainer
				className={cn(
					"px-4 pt-7 pb-8 sm:px-7",
					column && "max-w-[960px] pt-12 @min-screen-xl/layout:max-w-[960px]",
					fillHeight && "flex min-h-0 flex-1 flex-col",
				)}
			>
				{/* pl-12 below md leaves room for the floating sidebar trigger */}
				<header className="flex shrink-0 flex-wrap items-end gap-4 pl-12 md:pl-0">
					<div className="flex min-w-0 flex-[1_1_380px] flex-col gap-2.5">
						{intro && (
							<p className="max-w-[640px] text-lg leading-6 text-muted-foreground text-pretty">
								{intro}
							</p>
						)}
						<h1 className="font-display text-[44px] font-medium leading-[48px] tracking-[-0.035em] text-foreground">
							{title}
						</h1>
						{description && (
							<p className="max-w-[640px] text-lg leading-6 text-muted-foreground text-pretty">
								{description}
							</p>
						)}
					</div>
					<div
						className={cn(
							"flex flex-wrap items-center gap-2.5",
							// Sit on the title's line, not between it and the description.
							description && "min-h-12 self-start",
						)}
					>
						{search && (
							<SearchBar
								placeholder={search.placeholder}
								value={search.value}
								onChange={search.onChange}
								hint="⌘K"
								className="w-[260px] max-w-full"
							/>
						)}
						{actions}
					</div>
				</header>
				{headerRight && (
					<div className="mt-[22px] flex shrink-0 flex-wrap items-center gap-2.5">
						{headerRight}
					</div>
				)}
				<div
					className={cn(
						// The reading column breathes more below its title.
						column ? "mt-12" : "mt-[22px]",
						fillHeight && "flex min-h-0 flex-1 flex-col",
					)}
				>
					{children}
				</div>
			</PageContainer>
		</div>
	);
}

/** Petrol primary-action pill for the workspace page header. */
export function WorkspaceTopBarButton({
	className,
	children,
	...props
}: React.ComponentProps<"button">) {
	return (
		<button
			type="button"
			className={cn(
				// Quiet text link: ink words on the title line, no container.
				"text-foreground flex min-h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-0.5 text-lg font-medium tracking-[-0.01em] underline-offset-[5px] transition-opacity hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 active:opacity-70 disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline [&_svg]:size-5",
				className,
			)}
			{...props}
		>
			{children}
		</button>
	);
}
