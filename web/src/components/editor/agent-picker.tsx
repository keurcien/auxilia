"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { ModalRow, SearchModal } from "@/components/ui/modal";

interface AgentPickerProps {
	value: string | null;
	onChange: (agentId: string) => void;
	/** Read-only row: no dialog, no chevron. */
	disabled?: boolean;
}

/**
 * Picks among the agents the current user can use — same searchable
 * dialog as the chat's agent selector.
 */
export function AgentPicker({ value, onChange, disabled }: AgentPickerProps) {
	const agents = useAgentsStore((state) => state.agents);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");

	useEffect(() => {
		fetchAgents().catch(() => {
			// surfaced by the store; the picker just shows an empty list
		});
	}, [fetchAgents]);

	const selectableAgents = agents
		.filter((agent) => agent.currentUserPermission != null && !agent.isArchived)
		.filter((agent) =>
			agent.name.toLowerCase().includes(search.trim().toLowerCase()),
		);
	const selected = agents.find((agent) => agent.id === value);

	const handleOpenChange = (nextOpen: boolean) => {
		setOpen(nextOpen);
		if (!nextOpen) setSearch("");
	};

	// Inline, like the page's other fields: text that tints on hover when it
	// can be changed, not a card.
	const row = (
		<div
			className={cn(
				"inline-flex h-9 max-w-full items-center gap-2 rounded-full px-2 transition-colors",
				!disabled && "cursor-pointer hover:bg-foreground/[0.04] dark:hover:bg-white/[0.05]",
			)}
		>
			{selected ? (
				<div className="flex items-center gap-2.5 min-w-0">
					<AgentAvatar
						color={selected.color}
						emoji={selected.emoji}
						size="xs"
					/>
					<span className="text-sm font-semibold text-foreground truncate">
						{selected.name}
					</span>
				</div>
			) : (
				<span className="px-1 text-[14px] font-medium text-meta dark:text-panel-dim">
					Select an agent
				</span>
			)}
			{!disabled && (
				<ChevronDown className="size-[15px] shrink-0 text-faint" />
			)}
		</div>
	);

	// The negative margin on the outermost box: inside a shrink-to-fit
	// button it would take its width from the name and truncate it.
	if (disabled) {
		return <div className="-mx-2 max-w-full">{row}</div>;
	}

	return (
		<>
			<button
				type="button"
				onClick={() => {
					setOpen(true);
				}}
				className="-mx-2 max-w-full rounded-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40"
			>
				{row}
			</button>
			<SearchModal
				open={open}
				onOpenChange={handleOpenChange}
				title="Select an agent"
				description="Runs execute with this agent's tools."
				searchPlaceholder="Search agents"
				search={search}
				onSearchChange={setSearch}
				isEmpty={selectableAgents.length === 0}
				empty="No agent by that name."
			>
				{selectableAgents.map((agent) => (
					<ModalRow
						key={agent.id}
						figure={<AgentAvatar color={agent.color} emoji={agent.emoji} size="sm" />}
						title={agent.name}
						subtitle={agent.description}
						selected={agent.id === value}
						onClick={() => {
							onChange(agent.id);
							handleOpenChange(false);
						}}
					/>
				))}
			</SearchModal>
		</>
	);
}
