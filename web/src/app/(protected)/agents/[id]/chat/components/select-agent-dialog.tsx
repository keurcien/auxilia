import { useState } from "react";
import { useRouter } from "next/navigation";

import { ModalRow, SearchModal } from "@/components/ui/modal";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { AGENT_SWITCH, AvatarSourceTransition } from "@/components/ui/shared-transitions";
import type { Agent } from "@/types/agents";
import { useAgentsStore } from "@/stores/agents-store";

interface SelectAgentDialogProps {
	/** The agent whose hero avatar is on screen: its row can't share the name. */
	currentAgentId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onAgentSelect?: (agent: Agent) => void;
}

export function SelectAgentDialog({
	currentAgentId,
	open,
	onOpenChange,
	onAgentSelect,
}: SelectAgentDialogProps) {
	const router = useRouter();
	const [searchQuery, setSearchQuery] = useState("");
	const agents = useAgentsStore((state) => state.agents);

	const handleSelectAgent = (agent: Agent) => {
		onAgentSelect?.(agent);
		if (agent.id === currentAgentId) {
			onOpenChange(false);
			return;
		}
		// Left open: the navigation unmounts it with the page, in the same
		// commit that mounts the new hero, so the row's avatar can fly into
		// it. Closing first would remove the row before the transition starts.
		router.push(`/agents/${agent.id}/chat`, { transitionTypes: [AGENT_SWITCH] });
	};

	const filteredAgents = agents
		.filter((agent) => agent.currentUserPermission !== null)
		.filter((agent) =>
			agent.name.toLowerCase().includes(searchQuery.toLowerCase()),
		);

	return (
		<SearchModal
			open={open}
			onOpenChange={onOpenChange}
			title="Chat with an agent"
			description="Select an agent to start a conversation."
			searchPlaceholder="Search agents"
			search={searchQuery}
			onSearchChange={setSearchQuery}
			isEmpty={filteredAgents.length === 0}
			empty="No agent by that name."
		>
			{filteredAgents.map((agent) => (
				<ModalRow
					key={agent.id}
					figure={
						<AvatarSourceTransition
							agentId={agent.id}
							active={open && agent.id !== currentAgentId}
						>
							<AgentAvatar color={agent.color} emoji={agent.emoji} size="sm" />
						</AvatarSourceTransition>
					}
					title={agent.name}
					subtitle={agent.description}
					selected={agent.id === currentAgentId}
					onClick={() => {
						handleSelectAgent(agent);
					}}
					onPointerEnter={() => {
						router.prefetch(`/agents/${agent.id}/chat`);
					}}
				/>
			))}
		</SearchModal>
	);
}
