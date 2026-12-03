"use client";

import { TagChip } from "./tag-chip";
import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ChevronRight, Lock } from "lucide-react";
import { Agent } from "@/types/agents";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useUserStore } from "@/stores/user-store";
import ArchivedAgentDialog from "@/app/(protected)/agents/components/archived-agent-dialog";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import {
	AgentStack,
	ListCell,
	ListHeader,
	ListRow,
	ListRowLead,
	ListRows,
	type ListColumn,
} from "@/components/layout/list-rows";

const MAX_SERVER_ICONS = 3;

const DEFAULT_MCP_ICON =
	"https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/mcp.png";

// Shared with the agent editor's lists: rows straight on the page, split by
// hairlines, no card.
const GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_104px_104px_80px_128px_16px]";

const COLUMNS: ListColumn[] = [
	{ label: "Agent" },
	{ label: "Tag", wide: true },
	{ label: "MCP servers", wide: true },
	{ label: "Subagents", wide: true },
	{ label: "Owner", wide: true },
	{},
];

/** The column labels, indented past the avatar (40) and its gap (14). */
export function AgentTableHeader() {
	return <ListHeader grid={GRID} columns={COLUMNS} indent={54} />;
}

interface AgentTableProps {
	agents: Agent[];
	onRemoved?: (agentId: string) => void;
}

/** The agents list, in the agent editor's language: each agent a hairline
 * row (figure, name, description), what it connects to as server icons and
 * subagent figures, then whose it is. */
export default function AgentTable({ agents, onRemoved }: AgentTableProps) {
	const router = useRouter();
	const mcpServers = useMcpServersStore((state) => state.mcpServers);
	const currentUserId = useUserStore((state) => state.user?.id);
	const [archivedAgent, setArchivedAgent] = useState<Agent | null>(null);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);

	const servers = (agent: Agent) =>
		(agent.mcpServers ?? []).map((binding) => {
			const server = mcpServers.find((m) => m.id === binding.mcpServerId);
			return {
				id: binding.mcpServerId,
				name: server?.name ?? binding.mcpServerId,
				iconUrl: server?.iconUrl || DEFAULT_MCP_ICON,
			};
		});

	const canOpen = (agent: Agent) => {
		if (!agent.isArchived) return !!agent.currentUserPermission;
		return (
			agent.currentUserPermission === "owner" ||
			agent.currentUserPermission === "admin"
		);
	};

	const handleOpen = (agent: Agent) => {
		if (!canOpen(agent)) {
			setForbiddenOpen(true);
			return;
		}
		if (agent.isArchived) {
			setArchivedAgent(agent);
			return;
		}
		router.push(`/agents/${agent.id}`);
	};

	return (
		<>
			<ListRows>
				{agents.map((agent) => (
					<li key={agent.id}>
						<AgentRow
							agent={agent}
							servers={servers(agent)}
							locked={!canOpen(agent)}
							isMine={agent.ownerId === currentUserId}
							onOpen={() => {
								handleOpen(agent);
							}}
						/>
					</li>
				))}
			</ListRows>

			{archivedAgent && (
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

function AgentRow({
	agent,
	servers,
	locked,
	isMine,
	onOpen,
}: {
	agent: Agent;
	servers: { id: string; name: string; iconUrl: string }[];
	locked: boolean;
	isMine: boolean;
	onOpen: () => void;
}) {
	const ownerName = isMine
		? "You"
		: agent.owner?.name || agent.owner?.email || "Unknown";

	return (
		<ListRow grid={GRID} label={agent.name} onOpen={onOpen}>
			<ListRowLead
				figure={<AgentAvatar color={agent.color} emoji={agent.emoji} size={40} />}
				title={agent.name}
				meta={agent.isArchived ? "Archived" : undefined}
				subtitle={agent.description}
				muted={locked || agent.isArchived}
			/>

			{/* Its gallery section */}
			<span className="hidden min-w-0 items-center md:flex">
				{agent.tag && <TagChip>{agent.tag.name}</TagChip>}
			</span>

			{/* The MCP servers it connects to */}
			<span className="hidden min-w-0 items-center md:flex">
				{servers.length > 0 && (
					<span
						role="img"
						aria-label={`MCP servers: ${servers.map((s) => s.name).join(", ")}`}
						title={servers.map((s) => s.name).join(", ")}
						className="flex items-center gap-2.5"
					>
						{servers.slice(0, MAX_SERVER_ICONS).map((server) => (
							<Image
								key={server.id}
								unoptimized
								width={18}
								height={18}
								src={server.iconUrl}
								alt=""
								className="size-[18px] shrink-0 object-contain"
							/>
						))}
						{servers.length > MAX_SERVER_ICONS && (
							<span className="tabular-nums text-[12.5px] text-muted-foreground">
								+{servers.length - MAX_SERVER_ICONS}
							</span>
						)}
					</span>
				)}
			</span>

			{/* The agents it hands work to */}
			<span className="hidden min-w-0 items-center md:flex">
				<AgentStack agents={agent.subagents ?? []} label="Subagents" />
			</span>

			{/* Whose it is (a lock at the end says when you can't open it) */}
			<ListCell>{ownerName}</ListCell>

			{locked ? (
				<Lock
					aria-label="No access"
					className="size-3.5 justify-self-end text-meta dark:text-panel-dim"
				/>
			) : (
				<ChevronRight
					aria-hidden
					className="size-4 justify-self-end text-meta transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:text-foreground dark:text-panel-dim"
				/>
			)}
		</ListRow>
	);
}
