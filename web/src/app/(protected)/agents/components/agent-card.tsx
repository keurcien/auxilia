"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Agent, AgentPermission } from "@/types/agents";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import ArchivedAgentDialog from "@/app/(protected)/agents/components/archived-agent-dialog";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";

interface AgentCardProps {
	agent: Agent;
	// In the Archived view the card opens a restore/delete dialog instead of
	// navigating to the agent page, and only manage-capable users can open it.
	archived?: boolean;
	onRemoved?: (agentId: string) => void;
}

const ROLE_LABELS: Record<AgentPermission, string> = {
	owner: "Owner",
	admin: "Admin",
	editor: "Editor",
	member: "Member",
};

const MAX_CHIPS = 3;
const MAX_SUBAGENTS = 4;

export default function AgentCard({
	agent,
	archived = false,
	onRemoved,
}: AgentCardProps) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);
	const mcpServers = useMcpServersStore((state) => state.mcpServers);
	// Only the agent owner/admin (or workspace admin, which resolves to "admin")
	// may manage an archived agent.
	const canManage =
		agent.currentUserPermission === "owner" ||
		agent.currentUserPermission === "admin";
	const hasAccess = archived ? canManage : !!agent.currentUserPermission;

	const resolvedServers = useMemo(() => {
		if (!agent.mcpServers) return [];
		return agent.mcpServers.map((s) => {
			const full = mcpServers.find((m) => m.id === s.mcpServerId);
			return {
				id: s.mcpServerId,
				name: full?.name ?? s.mcpServerId,
				iconUrl: full?.iconUrl,
			};
		});
	}, [agent.mcpServers, mcpServers]);

	// Clicking a live card goes straight to the agent's detail page (read-only
	// for members; editing is gated there). Archived cards open the
	// restore/delete dialog instead. No access → explain via a dialog rather
	// than silently doing nothing.
	const handleClick = () => {
		if (!hasAccess) {
			setForbiddenOpen(true);
			return;
		}
		if (archived) {
			setOpen(true);
			return;
		}
		router.push(`/agents/${agent.id}`);
	};

	const ownerName = agent.owner?.name || agent.owner?.email;
	const subagents = agent.subagents ?? [];

	return (
		<>
			<div
				role="button"
				tabIndex={0}
				className="group flex h-full cursor-pointer flex-col gap-3 rounded-3xl bg-card p-[18px] shadow-card transition-[transform,box-shadow] duration-150 hover:-translate-y-px hover:shadow-[0_1px_2px_rgba(14,15,43,0.08),0_22px_40px_-22px_rgba(20,70,64,0.3)] focus-visible:outline-2 focus-visible:outline-ring dark:bg-white/[0.06]"
				onClick={handleClick}
				onKeyDown={(event) => {
					if (event.target !== event.currentTarget) return;
					if (event.key === "Enter" || event.key === " ") {
						event.preventDefault();
						handleClick();
					}
				}}
			>
				{/* Head: figure · name · access (and whose it is, when not yours) */}
				<div className="flex min-w-0 items-center gap-3">
					<AgentAvatar color={agent.color} emoji={agent.emoji} size="lg" />
					<div className="min-w-0 flex-1">
						<div className="truncate text-base font-semibold leading-[22px] tracking-[-0.01em] text-foreground">
							{agent.name}
						</div>
						<div className="truncate text-[13px] text-muted-foreground">
							{agent.currentUserPermission
								? ROLE_LABELS[agent.currentUserPermission]
								: "No access"}
							{ownerName &&
								agent.currentUserPermission !== "owner" &&
								` · ${ownerName}`}
						</div>
					</div>
				</div>

				{/* Description — 2-line clamp, reserves height so rows align */}
				<p className="min-h-10 flex-1 text-sm leading-5 text-muted-foreground line-clamp-2">
					{agent.description || "No description provided."}
				</p>

				{/* Meta — connected servers (left) · subagents (right) */}
				{(resolvedServers.length > 0 || subagents.length > 0) && (
					<div className="flex items-center justify-between gap-3">
						<div className="flex min-w-0 flex-wrap gap-1">
							{resolvedServers.slice(0, MAX_CHIPS).map((server) => (
								<span
									key={server.id}
									className="max-w-full truncate rounded-full bg-track px-2.5 py-[3px] text-[12.5px] font-medium text-foreground"
								>
									{server.name}
								</span>
							))}
							{resolvedServers.length > MAX_CHIPS && (
								<span
									title={resolvedServers
										.slice(MAX_CHIPS)
										.map((s) => s.name)
										.join(", ")}
									className="rounded-full bg-track px-2.5 py-[3px] tabular-nums text-xs text-muted-foreground"
								>
									+{resolvedServers.length - MAX_CHIPS}
								</span>
							)}
						</div>
						{subagents.length > 0 && (
							<div
								role="img"
								aria-label={`Subagents: ${subagents.map((s) => s.name).join(", ")}`}
								title={subagents.map((s) => s.name).join(", ")}
								className="flex shrink-0 items-center"
							>
								{subagents.slice(0, MAX_SUBAGENTS).map((sub, i) => (
									<span
										key={sub.id}
										className={i > 0 ? "-ml-[9px] flex" : "flex"}
									>
										<AgentAvatar color={sub.color} emoji={sub.emoji} size="xs" />
									</span>
								))}
								{subagents.length > MAX_SUBAGENTS && (
									<span className="ml-1.5 tabular-nums text-xs text-muted-foreground">
										+{subagents.length - MAX_SUBAGENTS}
									</span>
								)}
							</div>
						)}
					</div>
				)}
			</div>

			{open && archived && (
				<ArchivedAgentDialog
					agent={agent}
					onClose={() => {
						setOpen(false);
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
