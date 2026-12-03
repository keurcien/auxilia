"use client";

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
import { cn } from "@/lib/utils";

const MAX_SERVER_ICONS = 3;
const MAX_SUBAGENTS = 3;

const DEFAULT_MCP_ICON =
	"https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/mcp.png";

// Shared with the agent editor's lists: rows straight on the page, split by
// hairlines, no card.
const GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_104px_104px_80px_128px_16px]";

/** The column labels: quiet, no box, on the rows' own grid. Kept outside
 * the table so they stay put while the filters leave no rows. */
export function AgentTableHeader() {
	return (
		<div
			aria-hidden
			className={cn(GRID, "pb-2.5 text-[12.5px] text-muted-foreground")}
		>
			{/* Indented past the avatar (40) and its gap (14), over the names. */}
			<span className="pl-[54px]">Agent</span>
			<span className="hidden md:block">Tag</span>
			<span className="hidden md:block">MCP servers</span>
			<span className="hidden md:block">Subagents</span>
			<span className="hidden md:block">Owner</span>
			<span />
		</div>
	);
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
			<ul className="mb-4 flex flex-col divide-y divide-hover border-y border-hover dark:divide-white/5 dark:border-white/5">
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
			</ul>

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
	const subagents = agent.subagents ?? [];
	const ownerName = isMine
		? "You"
		: agent.owner?.name || agent.owner?.email || "Unknown";

	return (
		<button
			type="button"
			onClick={onOpen}
			className={cn(
				GRID,
				"group w-full cursor-pointer py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-petrol/40",
			)}
		>
			{/* Who it is */}
			<span className="flex min-w-0 items-center gap-3.5">
				<AgentAvatar color={agent.color} emoji={agent.emoji} size={40} />
				<span className="min-w-0">
					<span
						className={cn(
							"block truncate text-[15px] font-semibold tracking-[-0.01em] transition-colors",
							locked || agent.isArchived
								? "text-muted-foreground"
								: "text-foreground group-hover:text-petrol dark:group-hover:text-panel-terminal",
						)}
					>
						{agent.name}
						{agent.isArchived && (
							<span className="ml-2 text-[12.5px] font-normal tracking-normal text-muted-foreground">
								Archived
							</span>
						)}
					</span>
					{agent.description && (
						<span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
							{agent.description}
						</span>
					)}
				</span>
			</span>

			{/* Its gallery section */}
			<span className="hidden truncate text-[13.5px] text-muted-foreground md:block">
				{agent.tag?.name}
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
				{subagents.length > 0 && (
					<span
						role="img"
						aria-label={`Subagents: ${subagents.map((s) => s.name).join(", ")}`}
						title={subagents.map((s) => s.name).join(", ")}
						className="flex items-center"
					>
						{subagents.slice(0, MAX_SUBAGENTS).map((sub, i) => (
							<span key={sub.id} className={i > 0 ? "-ml-2 flex" : "flex"}>
								<AgentAvatar color={sub.color} emoji={sub.emoji} size="xs" />
							</span>
						))}
						{subagents.length > MAX_SUBAGENTS && (
							<span className="ml-1 tabular-nums text-[12.5px] text-muted-foreground">
								+{subagents.length - MAX_SUBAGENTS}
							</span>
						)}
					</span>
				)}
			</span>

			{/* Whose it is (a lock at the end says when you can't open it) */}
			<span className="hidden truncate text-[13.5px] text-muted-foreground md:block">
				{ownerName}
			</span>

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
		</button>
	);
}
