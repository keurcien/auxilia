"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Agent, AgentPermission } from "@/types/agents";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import ArchivedAgentDialog from "@/app/(protected)/agents/components/archived-agent-dialog";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { ChevronRight } from "lucide-react";

const MAX_INLINE_AVATARS = 3;
const MAX_INLINE_CHIPS = 3;

// Agents with no tag are collected under this trailing pseudo-group
// (mirrors the card grid's tag sections).
const NO_TAG_ID = "__none__";

const ROLE_LABELS: Record<AgentPermission, string> = {
	owner: "Owner",
	admin: "Admin",
	editor: "Editor",
	member: "Member",
};

interface AgentTableProps {
	agents: Agent[];
	archived?: boolean;
	onRemoved?: (agentId: string) => void;
}

/** Glass agents list on the shared DataTable: one white card per agent
 * (avatar, name, description), the servers it is connected to as chips,
 * overlapping subagent avatars, owner and access; tag-grouped headings. The
 * body caps at the page height and scrolls internally. */
export default function AgentTable({
	agents,
	archived = false,
	onRemoved,
}: AgentTableProps) {
	const router = useRouter();
	const mcpServers = useMcpServersStore((state) => state.mcpServers);
	const [archivedAgent, setArchivedAgent] = useState<Agent | null>(null);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);

	// Group by tag like the card grid: tags alphabetically, untagged agents
	// under a trailing "Others" group. Rows are flattened in group order so
	// the table's subheaders line up with pagination slices.
	const { orderedAgents, groupMeta } = useMemo(() => {
		const byTag = new Map<string, { label: string; items: Agent[] }>();
		const untagged: Agent[] = [];
		for (const agent of agents) {
			if (!agent.tag) {
				untagged.push(agent);
				continue;
			}
			const existing = byTag.get(agent.tag.id);
			if (existing) existing.items.push(agent);
			else byTag.set(agent.tag.id, { label: agent.tag.name, items: [agent] });
		}
		const ordered = [...byTag.entries()].sort(([, a], [, b]) =>
			a.label.localeCompare(b.label),
		);
		if (untagged.length > 0) {
			ordered.push([NO_TAG_ID, { label: "Others", items: untagged }]);
		}
		return {
			orderedAgents: ordered.flatMap(([, group]) => group.items),
			groupMeta: new Map(
				ordered.map(([id, group]) => [
					id,
					{ label: group.label, count: group.items.length },
				]),
			),
		};
	}, [agents]);

	// A lone "Others" group means tags aren't in use — headers would be noise.
	const showGroups = !(groupMeta.size === 1 && groupMeta.has(NO_TAG_ID));

	const serverName = (serverId: string) =>
		mcpServers.find((m) => m.id === serverId)?.name ?? serverId;

	const handleRowClick = (agent: Agent) => {
		const canManage =
			agent.currentUserPermission === "owner" ||
			agent.currentUserPermission === "admin";
		const hasAccess = archived ? canManage : !!agent.currentUserPermission;
		if (!hasAccess) {
			setForbiddenOpen(true);
			return;
		}
		if (archived) {
			setArchivedAgent(agent);
			return;
		}
		router.push(`/agents/${agent.id}`);
	};

	const columns: DataTableColumn<Agent>[] = [
		{
			key: "agent",
			header: "Agent",
			width: "minmax(0, 2.6fr)",
			cell: (agent) => (
				<span className="flex min-w-0 items-center gap-3.5">
					<AgentAvatar color={agent.color} emoji={agent.emoji} size="lg" />
					<span className="flex min-w-0 flex-col">
						<span className="truncate text-base font-semibold leading-[22px] tracking-[-0.01em] text-foreground">
							{agent.name}
						</span>
						<span className="truncate text-sm text-muted-foreground">
							{agent.description || "No description provided."}
						</span>
					</span>
				</span>
			),
		},
		{
			key: "mcpServers",
			header: "Connected to",
			width: "minmax(0, 1.5fr)",
			hideBelowMd: true,
			cell: (agent) => {
				const names = (agent.mcpServers ?? []).map((s) =>
					serverName(s.mcpServerId),
				);
				return (
					<span className="flex flex-wrap gap-1">
						{names.slice(0, MAX_INLINE_CHIPS).map((name, i) => (
							<span
								key={`${name}-${i}`}
								className="max-w-full truncate rounded-full bg-track px-2.5 py-[3px] text-[12.5px] font-medium text-foreground"
							>
								{name}
							</span>
						))}
						{names.length > MAX_INLINE_CHIPS && (
							<span
								title={names.slice(MAX_INLINE_CHIPS).join(", ")}
								className="rounded-full bg-track px-2.5 py-[3px] tabular-nums text-xs text-muted-foreground"
							>
								+{names.length - MAX_INLINE_CHIPS}
							</span>
						)}
					</span>
				);
			},
		},
		{
			key: "subagents",
			header: "Subagents",
			width: "110px",
			hideBelowMd: true,
			cell: (agent) => {
				const subagents = agent.subagents ?? [];
				if (subagents.length === 0) return null;
				return (
					<span
						role="img"
						aria-label={`Subagents: ${subagents.map((s) => s.name).join(", ")}`}
						title={subagents.map((s) => s.name).join(", ")}
						className="flex items-center"
					>
						{subagents.slice(0, MAX_INLINE_AVATARS).map((sub, i) => (
							<span key={sub.id} className={i > 0 ? "-ml-[9px] flex" : "flex"}>
								<AgentAvatar color={sub.color} emoji={sub.emoji} size="xs" />
							</span>
						))}
						{subagents.length > MAX_INLINE_AVATARS && (
							<span className="ml-1.5 tabular-nums text-xs text-muted-foreground">
								+{subagents.length - MAX_INLINE_AVATARS}
							</span>
						)}
					</span>
				);
			},
		},
		{
			key: "owner",
			header: "Owner",
			width: "minmax(0, 1fr)",
			hideBelowMd: true,
			cell: (agent) => (
				<span className="block truncate text-[13.5px] text-foreground">
					{agent.owner?.name || agent.owner?.email || "Unknown"}
				</span>
			),
		},
		{
			key: "access",
			header: "Access",
			width: "70px",
			mobileWidth: "auto",
			cell: (agent) => (
				<span className="whitespace-nowrap text-[13px] text-muted-foreground">
					{agent.currentUserPermission
						? ROLE_LABELS[agent.currentUserPermission]
						: "No access"}
				</span>
			),
		},
		{
			key: "chevron",
			header: "",
			width: "16px",
			mobileWidth: "auto",
			align: "right",
			cell: () => (
				<ChevronRight className="size-[15px] text-muted-foreground" />
			),
		},
	];

	return (
		<>
			<DataTable
				columns={columns}
				rows={orderedAgents}
				rowKey={(agent) => agent.id}
				onRowClick={handleRowClick}
				emptyMessage="No agents here."
				scrollBody
				groupBy={
					showGroups
						? {
								key: (agent) => agent.tag?.id ?? NO_TAG_ID,
								header: (key) => {
									const group = groupMeta.get(key);
									return (
										<>
											<h2 className="text-lg font-semibold leading-6 tracking-[-0.01em] text-foreground">
												{group?.label}
											</h2>
											<span className="rounded-full bg-ink/80 px-[9px] py-[3px] text-xs font-medium text-white dark:bg-white/15">
												{group?.count}
											</span>
										</>
									);
								},
							}
						: undefined
				}
			/>

			{archivedAgent && archived && (
				<ArchivedAgentDialog
					agent={archivedAgent}
					onClose={() => {
						setArchivedAgent(null);
					}}
					onRemoved={(id) => onRemoved?.(id)}
				/>
			)}

			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title="No access"
				message="You don't have permission to view this agent. Ask the agent's owner or a workspace admin to grant you access."
			/>
		</>
	);
}
