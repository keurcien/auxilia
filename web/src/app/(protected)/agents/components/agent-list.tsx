"use client";

import { useState, useEffect, useMemo } from "react";
import { Archive, ArrowRight, Plus, Search, Users, Zap } from "lucide-react";
import { Agent } from "@/types/agents";
import AgentCard from "@/app/(protected)/agents/components/agent-card";
import AgentTable from "@/app/(protected)/agents/components/agent-table";
import type { ViewMode } from "@/components/ui/view-toggle";
import * as agentsApi from "@/lib/api/resources/agents";
import { useAgentsStore } from "@/stores/agents-store";

type View = "available" | "all" | "archived";

// Agents with no tag are collected under this trailing pseudo-group.
const NO_TAG_ID = "__none__";

// How many cards a section shows before "See all" reveals the rest. The 8th
// grid cell holds an inline "See all" tile, so a collapsed section fills two
// clean rows on the 4-column grid.
const SECTION_CAP = 7;

interface AgentGroup {
	id: string;
	label: string;
	items: Agent[];
}

function EmptyState({
	icon,
	title,
	subtitle,
	action,
}: {
	icon: React.ReactNode;
	title: string;
	subtitle: string;
	action?: { label: string; icon: React.ReactNode; onClick: () => void };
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
				<button
					onClick={action.onClick}
					className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-raised px-5 text-sm font-medium text-foreground shadow-pill transition-transform active:scale-[0.98] [&_svg]:size-[15px] [&_svg]:text-current"
				>
					{action.icon}
					{action.label}
				</button>
			)}
		</div>
	);
}

function AgentSection({
	label,
	agents,
	archived,
	onRemoved,
	storageKey,
}: {
	label: string;
	agents: Agent[];
	archived?: boolean;
	onRemoved?: (agentId: string) => void;
	storageKey: string;
}) {
	// Sections only mount client-side, after AgentList's fetch resolves (it
	// renders null while loading), so reading localStorage in the initializer is
	// safe — there's no server render to mismatch against.
	const [expanded, setExpanded] = useState(() => {
		try {
			return localStorage.getItem(storageKey) === "1";
		} catch {
			// localStorage unavailable (e.g. private mode) — default to collapsed.
			return false;
		}
	});

	const toggle = () => {
		setExpanded((v) => {
			const next = !v;
			try {
				localStorage.setItem(storageKey, next ? "1" : "0");
			} catch {
				// Ignore persistence failures; the toggle still works in-session.
			}
			return next;
		});
	};

	const hasMore = agents.length > SECTION_CAP;
	const shown = expanded ? agents : agents.slice(0, SECTION_CAP);

	return (
		<section className="mb-8 last:mb-0 animate-in fade-in duration-300">
			<div className="mb-3 flex items-center gap-2.5 px-1">
				<h2 className="whitespace-nowrap text-lg font-semibold leading-6 tracking-[-0.01em] text-foreground">
					{label}
				</h2>
				<span className="rounded-full bg-ink/80 px-[9px] py-[3px] text-xs font-medium text-white dark:bg-white/15">
					{agents.length}
				</span>
				{hasMore && expanded && (
					<button
						onClick={toggle}
						className="ml-auto flex cursor-pointer items-center gap-1 whitespace-nowrap text-sm font-medium text-petrol transition-opacity hover:opacity-80 dark:text-panel-terminal"
					>
						Show less
						<ArrowRight className="size-3.5 -rotate-90" />
					</button>
				)}
			</div>

			<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
				{shown.map((agent, i) => (
					<div
						key={agent.id}
						className="h-full animate-in fade-in slide-in-from-bottom-3 duration-400"
						style={{ animationDelay: `${i * 40}ms`, animationFillMode: "both" }}
					>
						<AgentCard agent={agent} archived={archived} onRemoved={onRemoved} />
					</div>
				))}
				{hasMore && !expanded && (
					<button
						onClick={toggle}
						className="group flex h-full min-h-[120px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-3xl border border-dashed border-foreground/25 bg-white/35 text-foreground transition-colors duration-150 hover:bg-white/60 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
					>
						<span className="flex items-center gap-1 text-[15px] font-semibold">
							See all
							<ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
						</span>
						<span className="text-[13px] text-muted-foreground">
							+{agents.length - SECTION_CAP} more
						</span>
					</button>
				)}
			</div>
		</section>
	);
}

interface AgentListProps {
	view: View;
	/** Table (design 7a) or the tag-grouped card grid. */
	mode: ViewMode;
	search: string;
	onClearSearch?: () => void;
	onCreateAgent?: () => void;
}

export default function AgentList({
	view,
	mode,
	search,
	onClearSearch,
	onCreateAgent,
}: AgentListProps) {
	const archived = view === "archived";
	// Live views read the shared store (already fetched by the sidebar), so
	// visiting the page never re-requests the list. Archived agents aren't in
	// the store; that view keeps its own fetch.
	const storeAgents = useAgentsStore((state) => state.agents);
	const storeReady = useAgentsStore((state) => state.isInitialized);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);
	const removeAgent = useAgentsStore((state) => state.removeAgent);
	const [archivedAgents, setArchivedAgents] = useState<Agent[]>([]);
	// The parent keys AgentList by active/archived, so entering the Archived
	// view mounts a fresh instance: this starts true and flips false once the
	// fetch resolves (the pre-store behavior, unchanged).
	const [archivedLoading, setArchivedLoading] = useState(true);

	useEffect(() => {
		if (!archived) {
			fetchAgents().catch(console.error);
			return;
		}
		agentsApi
			.listArchivedAgents()
			.then((agents) => {
				setArchivedAgents(agents);
			})
			.catch(console.error)
			.finally(() => {
				setArchivedLoading(false);
			});
	}, [archived, fetchAgents]);

	const agents = archived ? archivedAgents : storeAgents;
	const isLoading = archived ? archivedLoading : !storeReady;

	const handleRemoved = (agentId: string) => {
		if (archived) {
			// The store action (restore / permanent delete) already reconciled the
			// live list; only this page-local archived list needs the row gone.
			setArchivedAgents((prev) => prev.filter((a) => a.id !== agentId));
			return;
		}
		removeAgent(agentId);
	};

	const matches = useMemo(() => {
		if (!search) return agents;
		const query = search.toLowerCase();
		return agents.filter((agent) => agent.name.toLowerCase().includes(query));
	}, [agents, search]);

	// "Available to you" narrows to agents the user can actually use; "All" and
	// "Archived" show everything the fetch returned.
	const visible = useMemo(
		() =>
			view === "available"
				? matches.filter((a) => a.currentUserPermission)
				: matches,
		[matches, view],
	);

	// Group by tag (each agent has at most one, so every agent appears exactly
	// once). Untagged agents fall into the trailing "Others" group. Tags are
	// sorted alphabetically to match the backend ordering.
	const groups = useMemo<AgentGroup[]>(() => {
		const byTag = new Map<string, AgentGroup>();
		const untagged: Agent[] = [];
		for (const agent of visible) {
			const tag = agent.tag;
			if (!tag) {
				untagged.push(agent);
				continue;
			}
			const existing = byTag.get(tag.id);
			if (existing) {
				existing.items.push(agent);
			} else {
				byTag.set(tag.id, {
					id: tag.id,
					label: tag.name,
					items: [agent],
				});
			}
		}
		const ordered = [...byTag.values()].sort((a, b) =>
			a.label.localeCompare(b.label),
		);
		if (untagged.length > 0) {
			ordered.push({
				id: NO_TAG_ID,
				label: "Others",
				items: untagged,
			});
		}
		return ordered;
	}, [visible]);

	if (isLoading) return null;

	// Empty archived view.
	if (archived && agents.length === 0) {
		return (
			<EmptyState
				icon={<Archive className="size-[22px] text-[#4CA882]" />}
				title="No archived agents"
				subtitle="Agents you archive show up here, where they can be restored or deleted permanently."
			/>
		);
	}

	// Empty workspace — no agents at all.
	if (agents.length === 0) {
		return (
			<EmptyState
				icon={<Zap className="size-[22px] text-[#4CA882]" />}
				title="Create your first agent"
				subtitle="Agents help your team automate tasks and access your data tools."
				action={
					onCreateAgent
						? {
								label: "Create an agent",
								icon: <Plus className="size-[15px] text-[#4CA882]" />,
								onClick: onCreateAgent,
							}
						: undefined
				}
			/>
		);
	}

	// Search returned nothing the current view can show.
	if (search && visible.length === 0) {
		return (
			<EmptyState
				icon={<Search className="size-[22px] text-[#4CA882]" />}
				title="No agents found"
				subtitle="Try adjusting your search to find what you're looking for."
				action={
					onClearSearch
						? {
								label: "Clear search",
								icon: <Search className="size-[15px] text-[#4CA882]" />,
								onClick: onClearSearch,
							}
						: undefined
				}
			/>
		);
	}

	// "Available to you" is empty even though the workspace has agents.
	if (view === "available" && visible.length === 0) {
		return (
			<EmptyState
				icon={<Users className="size-[22px] text-[#4CA882]" />}
				title="Nothing shared with you yet"
				subtitle="Ask a workspace admin or an agent's owner to give you access — or switch to All to browse everything in your workspace."
			/>
		);
	}

	if (mode === "table") {
		// min-h-0 flex chain: lets the table body cap at the remaining page
		// height (WorkspacePage fillHeight) and scroll internally.
		return (
			<div className="flex min-h-0 w-full flex-1 flex-col animate-in fade-in duration-300">
				<AgentTable
					agents={visible}
					archived={archived}
					onRemoved={handleRemoved}
				/>
			</div>
		);
	}

	return (
		<div className="w-full animate-in fade-in duration-300">
			{groups.map((group) => (
				<AgentSection
					// Key by view too: the expanded state is read from localStorage in
					// a useState initializer, so the section must remount when the
					// view (and thus its storage key) changes.
					key={`${view}:${group.id}`}
					label={group.label}
					agents={group.items}
					archived={archived}
					onRemoved={handleRemoved}
					storageKey={`agents:section:${view}:${group.id}:expanded`}
				/>
			))}
		</div>
	);
}
