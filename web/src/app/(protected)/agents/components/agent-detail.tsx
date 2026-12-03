"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Agent } from "@/types/agents";
import AgentEditor, { type ScrollAnchor } from "./agent-editor";
import { useAgentsStore } from "@/stores/agents-store";

interface AgentDetailProps {
	agent: Agent;
}

/**
 * The agent page: the 12a two-panel layout in read mode (markdown
 * instructions, disabled inputs) with an explicit Edit button that flips
 * into the editable draft. Save/Discard return to read mode.
 */
export default function AgentDetail({ agent }: AgentDetailProps) {
	const updateAgent = useAgentsStore((state) => state.updateAgent);

	const storeAgent = useAgentsStore((state) =>
		state.agents.find((a) => a.id === agent.id),
	);

	// The list fetch stores slim rows (no instructions / tool maps), and the
	// editor snapshots its form from the first agent it renders with — so a
	// slim copy must never reach it (a save would wipe the missing fields).
	// Use the store copy only once it's full (merged below or written back by
	// a save); otherwise fall back to the server-rendered full prop.
	const liveAgent = useMemo(() => {
		if (!storeAgent || storeAgent.instructions === undefined) {
			return agent;
		}
		return storeAgent;
	}, [storeAgent, agent]);

	const [mode, setMode] = useState<"read" | "edit">("read");
	// The editor remounts on every mode switch (fresh draft snapshot); these
	// keep the switch seamless: same scroll place, no entrance fade replay.
	const scrollAnchor = useRef<ScrollAnchor | null>(null);
	const [switched, setSwitched] = useState(false);
	const switchTo = (next: "read" | "edit") => {
		setSwitched(true);
		setMode(next);
	};

	// The server-rendered copy is fresher than whatever the store loaded on
	// layout mount — sync it in so read mode and the edit snapshot match it.
	useEffect(() => {
		updateAgent(agent.id, agent);
	}, [agent, updateAgent]);

	const canEditAgent =
		liveAgent.currentUserPermission === "owner" ||
		liveAgent.currentUserPermission === "admin" ||
		liveAgent.currentUserPermission === "editor";

	return (
		<AgentEditor
			// Keyed so navigating between agents never carries draft state over,
			// and entering edit mode snapshots the freshest agent.
			key={`${agent.id}:${mode}`}
			agent={liveAgent}
			readOnly={mode === "read"}
			scrollAnchor={scrollAnchor}
			animateIn={!switched}
			onEdit={
				canEditAgent
					? () => {
							switchTo("edit");
						}
					: undefined
			}
			onSaved={() => {
				switchTo("read");
			}}
			onCancel={() => {
				switchTo("read");
			}}
		/>
	);
}
