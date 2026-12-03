"use client";

import { useState, useMemo } from "react";
import { useAgentsStore } from "@/stores/agents-store";
import { AddDialog, AddDialogRow } from "./add-dialog";
import { AgentAvatar } from "@/components/ui/agent-avatar";

interface AddAgentSubagentDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	supervisorId: string;
	/** Subagents already attached in the draft. */
	currentSubagentIds: string[];
	/** Draft update: attach a subagent. */
	onAdd: (subagentId: string) => void;
}

export default function AddAgentSubagentDialog({
	open,
	onOpenChange,
	supervisorId,
	currentSubagentIds,
	onAdd,
}: AddAgentSubagentDialogProps) {
	const allAgents = useAgentsStore((state) => state.agents);
	const [search, setSearch] = useState("");

	const alreadyBoundIds = useMemo(
		() => new Set(currentSubagentIds),
		[currentSubagentIds],
	);

	// All addable candidates: every agent except self and already-bound.
	// Not search-filtered, so eligibility counts reflect the full set.
	const allCandidates = useMemo(() => {
		return allAgents
			.filter((a) => a.id !== supervisorId && !alreadyBoundIds.has(a.id))
			.map((a) => {
				// One nesting level max: an agent with its own subagents can't be
				// a subagent. Being a subagent of ANOTHER supervisor is fine —
				// subagents are shared, not exclusive.
				const disabled = Boolean(a.subagents && a.subagents.length > 0);
				return {
					agent: a,
					disabled,
					disabledReason: disabled ? "Has subagents of its own" : undefined,
				};
			})
			.sort((a, b) => {
				// Eligible agents first
				if (a.disabled !== b.disabled) return a.disabled ? 1 : -1;
				return a.agent.name.localeCompare(b.agent.name);
			});
	}, [allAgents, supervisorId, alreadyBoundIds]);

	// Display list, narrowed by the search term (display only).
	const candidates = useMemo(() => {
		const term = search.trim().toLowerCase();
		if (!term) return allCandidates;
		return allCandidates.filter(
			(c) =>
				c.agent.name.toLowerCase().includes(term) ||
				c.agent.description?.toLowerCase().includes(term),
		);
	}, [allCandidates, search]);

	const handleSubagentAdded = (subagentId: string) => {
		onAdd(subagentId);
		// Close if no more eligible candidates (across the full set, not the
		// search-filtered view — otherwise a narrow search closes prematurely).
		const eligibleCount = allCandidates.filter((c) => !c.disabled).length;
		if (eligibleCount <= 1) {
			onOpenChange(false);
		}
	};

	return (
		<AddDialog
			open={open}
			onOpenChange={onOpenChange}
			title="Add subagent"
			searchPlaceholder="Search agents"
			search={search}
			onSearchChange={setSearch}
			isEmpty={candidates.length === 0}
			empty={
				allCandidates.length === 0
					? "No other agent can be added as a subagent."
					: "No agent by that name."
			}
		>
			{candidates.map(({ agent, disabledReason }) => (
				<AddDialogRow
					key={agent.id}
					figure={<AgentAvatar color={agent.color} emoji={agent.emoji} size="sm" />}
					title={agent.name}
					subtitle={agent.description}
					disabledReason={disabledReason}
					onAdd={() => {
						handleSubagentAdded(agent.id);
					}}
				/>
			))}
		</AddDialog>
	);
}
