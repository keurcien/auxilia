"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { cn } from "@/lib/utils";

/* The workspace lists' rows (Agents, MCP servers, Skills, Triggers, Users):
 * rows straight on the page, split by hairlines, no card, under quiet column
 * labels on the rows' own grid. Each list owns its grid template — pass the
 * same string to ListHeader and ListRow. */

export interface ListColumn {
	label?: string;
	/** Shown from md up only, like the cells under it. */
	wide?: boolean;
}

/** The column labels. Kept outside the rows so they stay put while a search
 * or a filter leaves none. `indent` lines the first label up with the names,
 * past the row's figure and its gap. */
export function ListHeader({
	grid,
	columns,
	indent,
}: {
	grid: string;
	columns: ListColumn[];
	indent: number;
}) {
	return (
		<div
			aria-hidden
			className={cn(grid, "pb-2.5 text-[12.5px] text-muted-foreground")}
		>
			{columns.map((column, i) => (
				<span
					key={i}
					style={i === 0 ? { paddingLeft: indent } : undefined}
					className={column.wide ? "hidden md:block" : undefined}
				>
					{column.label}
				</span>
			))}
		</div>
	);
}

/** The hairline-split list. Children are `<li>`s, usually one ListRow each. */
export function ListRows({ children }: { children: ReactNode }) {
	return (
		<ul className="mb-4 flex w-full flex-col divide-y divide-hover border-y border-hover animate-in fade-in duration-300 dark:divide-white/5 dark:border-white/5">
			{children}
		</ul>
	);
}

/** One row on the list's grid. The whole row opens the item — a stretched
 * link (or button, when opening needs a check first) under the cells, since
 * buttons can't nest in an <a>. Put the row's own controls in
 * ListRowActions, which sits above it. */
export function ListRow({
	grid,
	label,
	href,
	onOpen,
	children,
}: {
	grid: string;
	/** The accessible name of the stretched link: the item's name. */
	label: string;
	href?: string;
	onOpen?: () => void;
	children: ReactNode;
}) {
	const stretched =
		"absolute inset-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-petrol/40";
	return (
		// Only a row that opens something reacts to hover.
		<div
			className={cn(
				grid,
				"relative min-h-[64px] py-3",
				(href || onOpen) && "group",
			)}
		>
			{href ? (
				<Link href={href} aria-label={label} className={stretched} />
			) : onOpen ? (
				<button
					type="button"
					aria-label={label}
					onClick={onOpen}
					className={stretched}
				/>
			) : null}
			{children}
		</div>
	);
}

/** The row's controls, at its end, above the stretched link. */
export function ListRowActions({ children }: { children: ReactNode }) {
	return (
		<span className="relative flex items-center justify-end gap-1">
			{children}
		</span>
	);
}

/** Who the row is: a figure, the name (petrol on row hover), a line under it. */
export function ListRowLead({
	figure,
	title,
	meta,
	subtitle,
	muted = false,
}: {
	figure: ReactNode;
	title: ReactNode;
	/** Quiet words after the name, e.g. "Archived" or "You". */
	meta?: ReactNode;
	subtitle?: ReactNode;
	/** Grey the name: the row can't be opened, or is set aside. */
	muted?: boolean;
}) {
	return (
		<span className="flex min-w-0 items-center gap-3.5">
			{figure}
			<span className="min-w-0">
				<span
					className={cn(
						"block truncate text-[15px] font-semibold tracking-[-0.01em] transition-colors",
						muted
							? "text-muted-foreground"
							: "text-foreground group-hover:text-petrol dark:group-hover:text-panel-terminal",
					)}
				>
					{title}
					{meta && (
						<span className="ml-2 text-[12.5px] font-normal tracking-normal text-muted-foreground">
							{meta}
						</span>
					)}
				</span>
				{subtitle && (
					<span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
						{subtitle}
					</span>
				)}
			</span>
		</span>
	);
}

/** A quiet text cell, shown from md up. */
export function ListCell({
	children,
	title,
	className,
}: {
	children?: ReactNode;
	title?: string;
	className?: string;
}) {
	return (
		<span
			title={title}
			className={cn(
				"hidden truncate text-[13.5px] text-muted-foreground md:block",
				className,
			)}
		>
			{children}
		</span>
	);
}

/** Agents as overlapping figures, the rest as a count; named on hover. */
export function AgentStack({
	agents,
	label,
	max = 3,
}: {
	agents: { id: string; name: string; color?: string | null; emoji?: string | null }[];
	/** Prefix of the accessible name, e.g. "Subagents". */
	label: string;
	max?: number;
}) {
	if (agents.length === 0) return null;
	const names = agents.map((a) => a.name).join(", ");
	return (
		<span
			role="img"
			aria-label={`${label}: ${names}`}
			title={names}
			className="flex items-center"
		>
			{agents.slice(0, max).map((agent, i) => (
				<span key={agent.id} className={i > 0 ? "-ml-2 flex" : "flex"}>
					<AgentAvatar color={agent.color} emoji={agent.emoji} size="xs" />
				</span>
			))}
			{agents.length > max && (
				<span className="ml-1 tabular-nums text-[12.5px] text-muted-foreground">
					+{agents.length - max}
				</span>
			)}
		</span>
	);
}
