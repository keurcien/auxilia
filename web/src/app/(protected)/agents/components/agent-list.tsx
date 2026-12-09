"use client";

import { useState, useEffect, useMemo } from "react";
import Image from "next/image";
import { ListFilter, Plus, Search } from "lucide-react";
import { AgentGlyph } from "@/components/ui/agent-glyph";
import { Agent, AgentPermission } from "@/types/agents";
import AgentTable, {
	AgentTableHeader,
} from "@/app/(protected)/agents/components/agent-table";
import { ListEmptyState, ListToolbar } from "@/components/layout/list-toolbar";
import { useFacetedFilter, type Facet } from "@/hooks/use-faceted-filter";
import * as agentsApi from "@/lib/api/resources/agents";
import { useAgentsStore } from "@/stores/agents-store";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useUserStore } from "@/stores/user-store";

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

const archivedValue = (agent: Agent) => (agent.isArchived ? "yes" : "no");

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

	const serverIcon = (value: string, size: number, className?: string) => {
		const server = mcpServers.find((m) => m.id === value);
		return (
			<Image
				key={value}
				unoptimized
				width={size}
				height={size}
				src={server?.iconUrl || DEFAULT_MCP_ICON}
				alt={className ? (server?.name ?? "Unknown server") : ""}
				title={className ? server?.name : undefined}
				className={className ?? "object-contain"}
			/>
		);
	};

	// The filter menus, in toolbar order.
	const facets: Facet<Agent>[] = [
		{
			key: "tools",
			label: "MCP server",
			values: (agent) => (agent.mcpServers ?? []).map((s) => s.mcpServerId),
			describe: (value) => ({
				label: mcpServers.find((m) => m.id === value)?.name ?? "Unknown server",
				icon: (
					<span className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-white ring-1 ring-black/[0.06] dark:bg-white/90">
						{serverIcon(value, 13)}
					</span>
				),
			}),
			// MCP servers read as their icons: quicker to scan than names.
			renderActive: (values) => (
				<span className="flex items-center gap-2">
					{values.map((value) =>
						serverIcon(value, 16, "size-4 shrink-0 object-contain"),
					)}
				</span>
			),
		},
		{
			key: "tag",
			label: "Tag",
			values: (agent) => [agent.tag?.id ?? NONE],
			describe: (value) => ({
				label:
					value === NONE
						? "No tag"
						: (agents.find((a) => a.tag?.id === value)?.tag?.name ??
							"Unknown tag"),
			}),
			order: [NONE],
		},
		{
			key: "owner",
			label: "Owner",
			values: (agent) => [agent.ownerId],
			describe: (value) => {
				if (value === currentUserId) return { label: "You" };
				const owner = agents.find((a) => a.ownerId === value)?.owner;
				return { label: owner?.name || owner?.email || "Unknown" };
			},
			order: currentUserId ? [currentUserId] : [],
		},
		{
			key: "access",
			label: "Access",
			values: (agent) => [agent.currentUserPermission ?? NONE],
			describe: (value) => ({
				label: ACCESS_LABELS[value as AgentPermission | typeof NONE] ?? value,
			}),
			order: ACCESS_ORDER,
		},
		{
			key: "archived",
			label: "Archived",
			values: (agent) => [archivedValue(agent)],
			describe: (value) => ({ label: value === "yes" ? "Yes" : "No" }),
			always: ["yes", "no"],
			// Archived agents stay out of the list until this filter asks for
			// them: with nothing picked, it behaves as if "No" were.
			fallback: ["no"],
			order: ["yes", "no"],
		},
	];

	// What the search allows, before the filter menus.
	const scope = useMemo(() => {
		const query = search.toLowerCase();
		if (!query) return agents;
		return agents.filter((agent) => agent.name.toLowerCase().includes(query));
	}, [agents, search]);

	const { visible, menu, active, filtering, clear, applied } =
		useFacetedFilter(facets, scope);

	if (isLoading) return null;

	// The denominator: the agents the Archived filter lets in.
	const archivedApplied = applied(facets[facets.length - 1]);
	const inView = agents.filter((agent) =>
		archivedApplied.includes(archivedValue(agent)),
	).length;

	// No live agents, and nothing asked for archived ones.
	const workspaceEmpty = inView === 0 && !filtering && !search;

	const body = () => {
		if (workspaceEmpty) {
			return (
				<ListEmptyState
					icon={<AgentGlyph />}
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
				<ListEmptyState
					icon={<ListFilter className="size-[22px] text-[#4CA882]" />}
					title="No agents match these filters"
					subtitle="Remove a filter, or clear them all to see every agent again."
					action={{
						label: "Clear filters",
						icon: <ListFilter className="size-[15px] text-[#4CA882]" />,
						onClick: clear,
					}}
				/>
			);
		}

		// Search returned nothing the current view can show.
		if (search && visible.length === 0) {
			return (
				<ListEmptyState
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

	return (
		<div className="w-full">
			<ListToolbar
				placeholder="Search agents"
				search={search}
				onSearchChange={onSearchChange}
				facets={workspaceEmpty ? undefined : menu}
				active={active}
				summary={`${visible.length} of ${inView} agents`}
			/>
			{!workspaceEmpty && <AgentTableHeader />}
			{body()}
		</div>
	);
}
