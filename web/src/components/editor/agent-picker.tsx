"use client";

import { useEffect, useState } from "react";
import { CheckIcon, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { SearchBar } from "@/components/ui/search-bar";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";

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
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogTrigger asChild>
				<button
					type="button"
					className="-mx-2 max-w-full rounded-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40"
				>
					{row}
				</button>
			</DialogTrigger>
			<DialogContent className="gap-0 p-0">
				{/* Header */}
				<div className="px-6 pt-6">
					<DialogTitle>Select an agent</DialogTitle>
					<DialogDescription className="mt-1.5">
						Runs execute with this agent&apos;s tools
					</DialogDescription>
				</div>

				{/* Search */}
				<div className="px-6 pt-4 pb-1">
					<SearchBar
						placeholder="Search for an agent..."
						value={search}
						onChange={setSearch}
					/>
				</div>

				{/* Agent list */}
				<div className="px-3 pt-2 pb-4 max-h-[340px] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					{selectableAgents.map((agent) => {
						const isActive = agent.id === value;
						return (
							<div
								key={agent.id}
								className={cn(
									"flex items-center gap-3.5 px-3 py-2.5 rounded-[18px] cursor-pointer transition-all duration-200 group",
									isActive
										? "bg-petrol-tint dark:bg-white/5"
										: "hover:bg-hover dark:hover:bg-white/5",
								)}
								onClick={() => {
									onChange(agent.id);
									handleOpenChange(false);
								}}
							>
								<AgentAvatar
									color={agent.color}
									emoji={agent.emoji}
									size="md"
									className="transition-transform duration-300 group-hover:scale-105"
								/>
								<span className="flex-1 text-[13.5px] font-semibold text-foreground truncate">
									{agent.name}
								</span>
								{isActive && (
									<CheckIcon
										className="ml-auto size-4 shrink-0 text-petrol dark:text-panel-terminal"
										strokeWidth={3}
									/>
								)}
							</div>
						);
					})}
					{selectableAgents.length === 0 && (
						<p className="text-center text-[13px] text-meta dark:text-panel-dim font-medium py-8">
							No agents found.
						</p>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
