"use client";

import { useState, useEffect, useMemo, type ReactNode } from "react";
import Image from "next/image";
import { ListFilter, Plus, Search, X, Zap } from "lucide-react";
import { Agent, AgentPermission } from "@/types/agents";
import AgentTable, {
	AgentTableHeader,
} from "@/app/(protected)/agents/components/agent-table";
import {
	AgentFilterMenu,
	type FilterFacet,
	type FilterOption,
} from "@/app/(protected)/agents/components/agent-filter-menu";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import * as agentsApi from "@/lib/api/resources/agents";
import { useAgentsStore } from "@/stores/agents-store";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useUserStore } from "@/stores/user-store";

// The filter menus, in toolbar order. Each reads one or more values off an
// agent; a menu keeps the agents carrying any of its selected values.
type FacetKey = "tools" | "tag" | "owner" | "access" | "archived";
const FACETS: { key: FacetKey; label: string }[] = [
	{ key: "tools", label: "MCP server" },
	{ key: "tag", label: "Tag" },
	{ key: "owner", label: "Owner" },
	{ key: "access", label: "Access" },
	{ key: "archived", label: "Archived" },
];

// Archived agents stay out of the list until the Archived filter asks for
// them: with nothing picked, that filter behaves as if "No" were.
const ARCHIVED_DEFAULT = ["no"];

// Stands for "no tag" / "no access" in the URL and the menus.
const NONE = "none";

const ACCESS_ORDER: (AgentPermission | typeof NONE)[] = [
	"owner",
	"admin",
	"editor",
	"member",
	NONE,
];
const ACCESS_LABELS: Record<AgentPermission | typeof NONE, string> = {
	owner: "Owner",
	admin: "Admin",
	editor: "Can edit",
	member: "Can use",
	none: "No access",
};

const DEFAULT_MCP_ICON =
	"https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/mcp.png";

function facetValues(agent: Agent, facet: FacetKey): string[] {
	switch (facet) {
		case "tools":
			return (agent.mcpServers ?? []).map((s) => s.mcpServerId);
		case "tag":
			return [agent.tag?.id ?? NONE];
		case "owner":
			return [agent.ownerId];
		case "access":
			return [agent.currentUserPermission ?? NONE];
		case "archived":
			return [agent.isArchived ? "yes" : "no"];
	}
}

/** Comma-separated values in one query param, so a filtered list can be
 * shared as a link. */
function useListParam(key: string): [string[], (values: string[]) => void] {
	const [raw, setRaw] = useQueryParamState(key);
	const values = useMemo(() => (raw ? raw.split(",") : []), [raw]);
	return [
		values,
		(next) => {
			setRaw(next.join(","));
		},
	];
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

interface AgentListProps {
	search: string;
	onSearchChange: (value: string) => void;
	onClearSearch?: () => void;
	onCreateAgent?: () => void;
}

export default function AgentList({
	search,
	onSearchChange,
	onClearSearch,
	onCreateAgent,
}: AgentListProps) {
	// Live agents come from the shared store (already fetched by the
	// sidebar); archived ones aren't in it, so the page fetches them once,
	// for the Archived filter to bring in.
	const storeAgents = useAgentsStore((state) => state.agents);
	const storeReady = useAgentsStore((state) => state.isInitialized);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);
	const removeAgent = useAgentsStore((state) => state.removeAgent);
	const [archivedAgents, setArchivedAgents] = useState<Agent[]>([]);
	const [archivedLoading, setArchivedLoading] = useState(true);

	useEffect(() => {
		fetchAgents().catch(console.error);
		agentsApi
			.listArchivedAgents()
			.then((agents) => {
				setArchivedAgents(agents);
			})
			.catch(console.error)
			.finally(() => {
				setArchivedLoading(false);
			});
	}, [fetchAgents]);

	const agents = useMemo(
		() => [...storeAgents, ...archivedAgents],
		[storeAgents, archivedAgents],
	);
	const isLoading = !storeReady || archivedLoading;

	const handleRemoved = (agentId: string) => {
		if (archivedAgents.some((a) => a.id === agentId)) {
			// Restore / permanent delete already reconciled the store's live
			// list; only the page-local archived list needs the row gone.
			setArchivedAgents((prev) => prev.filter((a) => a.id !== agentId));
			return;
		}
		removeAgent(agentId);
	};

	const mcpServers = useMcpServersStore((state) => state.mcpServers);
	const currentUserId = useUserStore((state) => state.user?.id);
	const [tools, setTools] = useListParam("tools");
	const [tags, setTags] = useListParam("tag");
	const [owners, setOwners] = useListParam("owner");
	const [access, setAccess] = useListParam("access");
	const [archived, setArchived] = useListParam("archived");
	const filters: Record<FacetKey, [string[], (values: string[]) => void]> = {
		tools: [tools, setTools],
		tag: [tags, setTags],
		owner: [owners, setOwners],
		access: [access, setAccess],
		archived: [archived, setArchived],
	};
	const filtering = FACETS.some(({ key }) => filters[key][0].length > 0);
	const clearFilters = () => {
		for (const { key } of FACETS) filters[key][1]([]);
	};

	// What the search allows, before the filter menus.
	const scope = useMemo(() => {
		const query = search.toLowerCase();
		if (!query) return agents;
		return agents.filter((agent) => agent.name.toLowerCase().includes(query));
	}, [agents, search]);

	const selected: Record<FacetKey, string[]> = {
		tools,
		tag: tags,
		owner: owners,
		access,
		archived: archived.length > 0 ? archived : ARCHIVED_DEFAULT,
	};
	const passes = (agent: Agent, except?: FacetKey) =>
		FACETS.every(({ key }) => {
			if (key === except || selected[key].length === 0) return true;
			return facetValues(agent, key).some((v) => selected[key].includes(v));
		});

	const visible = scope.filter((agent) => passes(agent));
	// The denominator: the agents the Archived filter lets in.
	const inView = agents.filter((agent) =>
		selected.archived.includes(facetValues(agent, "archived")[0]),
	).length;

	// Each menu lists the values found in scope, counted with the other menus
	// applied, so a count says what picking it would show.
	const optionsFor = (facet: FacetKey): FilterOption[] => {
		const counts = new Map<string, number>();
		for (const agent of scope) {
			for (const value of facetValues(agent, facet)) {
				if (!counts.has(value)) counts.set(value, 0);
			}
		}
		const always = facet === "archived" ? ["yes", "no"] : [];
		for (const value of [...always, ...filters[facet][0]]) {
			if (!counts.has(value)) counts.set(value, 0);
		}
		for (const agent of scope) {
			if (!passes(agent, facet)) continue;
			for (const value of new Set(facetValues(agent, facet))) {
				counts.set(value, (counts.get(value) ?? 0) + 1);
			}
		}
		const options = [...counts].map(([value, count]) => ({
			value,
			count,
			...describe(facet, value),
		}));
		if (facet === "archived") {
			return options.sort((a) => (a.value === "yes" ? -1 : 1));
		}
		if (facet === "access") {
			return options.sort(
				(a, b) =>
					ACCESS_ORDER.indexOf(a.value as AgentPermission) -
					ACCESS_ORDER.indexOf(b.value as AgentPermission),
			);
		}
		// "You" and "No tag" lead; the rest alphabetically.
		const lead =
			facet === "owner" ? currentUserId : facet === "tag" ? NONE : null;
		return options.sort((a, b) =>
			a.value === lead
				? -1
				: b.value === lead
					? 1
					: a.label.localeCompare(b.label),
		);
	};

	const describe = (
		facet: FacetKey,
		value: string,
	): { label: string; icon?: ReactNode } => {
		switch (facet) {
			case "tools": {
				const server = mcpServers.find((m) => m.id === value);
				return {
					label: server?.name ?? "Unknown server",
					icon: (
						<span className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-white ring-1 ring-black/[0.06] dark:bg-white/90">
							<Image
								unoptimized
								width={13}
								height={13}
								src={server?.iconUrl || DEFAULT_MCP_ICON}
								alt=""
								className="object-contain"
							/>
						</span>
					),
				};
			}
			case "tag":
				return {
					label:
						value === NONE
							? "No tag"
							: (agents.find((a) => a.tag?.id === value)?.tag?.name ??
								"Unknown tag"),
				};
			case "owner": {
				if (value === currentUserId) return { label: "You" };
				const owner = agents.find((a) => a.ownerId === value)?.owner;
				return { label: owner?.name || owner?.email || "Unknown" };
			}
			case "access":
				return {
					label: ACCESS_LABELS[value as AgentPermission | typeof NONE] ?? value,
				};
			case "archived":
				return { label: value === "yes" ? "Yes" : "No" };
		}
	};

	if (isLoading) return null;

	const facet = (key: FacetKey): FilterFacet => ({
		key,
		label: FACETS.find((f) => f.key === key)?.label ?? key,
		options: optionsFor(key),
		selected: filters[key][0],
		onChange: filters[key][1],
	});

	// What a filter in use reads as under the search: MCP servers as their
	// icons (quicker to scan than names), the rest as names joined.
	const filterValue = (key: FacetKey): ReactNode => {
		const values = filters[key][0];
		if (key !== "tools") {
			return values.map((value) => describe(key, value).label).join(", ");
		}
		return (
			<span className="flex items-center gap-2">
				{values.map((value) => {
					const server = mcpServers.find((m) => m.id === value);
					return (
						<Image
							key={value}
							unoptimized
							width={16}
							height={16}
							src={server?.iconUrl || DEFAULT_MCP_ICON}
							alt={server?.name ?? "Unknown server"}
							title={server?.name}
							className="size-4 shrink-0 object-contain"
						/>
					);
				})}
			</span>
		);
	};

	// One entry per filter in use; the x clears that filter.
	const activeFilters = FACETS.filter(
		({ key }) => filters[key][0].length > 0,
	).map(({ key, label }) => ({
		id: key,
		label,
		value: filterValue(key),
		title: filters[key][0]
			.map((value) => describe(key, value).label)
			.join(", "),
		remove: () => {
			filters[key][1]([]);
		},
	}));

	// No live agents, and nothing asked for archived ones.
	const workspaceEmpty = inView === 0 && !filtering && !search;

	const body = () => {
		if (workspaceEmpty) {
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

		// The filter menus leave nothing.
		if (filtering && visible.length === 0) {
			return (
				<EmptyState
					icon={<ListFilter className="size-[22px] text-[#4CA882]" />}
					title="No agents match these filters"
					subtitle="Remove a filter, or clear them all to see every agent again."
					action={{
						label: "Clear filters",
						icon: <ListFilter className="size-[15px] text-[#4CA882]" />,
						onClick: clearFilters,
					}}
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

		return (
			<div className="w-full animate-in fade-in duration-300">
				<AgentTable agents={visible} onRemoved={handleRemoved} />
			</div>
		);
	};

	// One underline across the column: the search, with Filter riding on its
	// right end. Under it, a single line of what the filters keep.
	const toolbar = (
		<div className="mb-16 flex flex-col gap-3">
			<div className="group/search flex items-center gap-5 border-b-[1.5px] border-foreground/15 transition-colors dark:border-white/20 focus-within:border-petrol dark:focus-within:border-panel-terminal">
				<label className="flex h-12 min-w-0 flex-1 cursor-text items-center gap-3 text-muted-foreground group-focus-within/search:text-petrol dark:group-focus-within/search:text-panel-terminal">
					<Search className="size-[18px] shrink-0" />
					<input
						type="search"
						aria-label="Search agents"
						placeholder="Search agents"
						value={search}
						onChange={(event) => {
							onSearchChange(event.target.value);
						}}
						className="h-full min-w-0 flex-1 bg-transparent text-lg text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
					/>
				</label>
				{!workspaceEmpty && (
					<AgentFilterMenu facets={FACETS.map(({ key }) => facet(key))} />
				)}
			</div>
			{/* Always laid out at one line's height, empty when nothing narrows
			    the list, so a filter never moves the table. */}
			<div className="flex h-[22px] items-center gap-6 text-[13.5px]">
				{(filtering || search) && (
					<>
						<span className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
							{activeFilters.map((filter, i) => (
								<span
									key={filter.id}
									className="flex min-w-0 items-center gap-3"
								>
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
						<span
							aria-live="polite"
							className="shrink-0 tabular-nums text-[13px] text-muted-foreground"
						>
							{visible.length} of {inView} agents
						</span>
					</>
				)}
			</div>
		</div>
	);

	return (
		<div className="w-full">
			{toolbar}
			{!workspaceEmpty && <AgentTableHeader />}
			{body()}
		</div>
	);
}
