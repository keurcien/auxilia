"use client";

import { useEffect, useState } from "react";
import { Trigger } from "@/types/triggers";
import { useTriggersStore } from "@/stores/triggers-store";
import { useAgentsStore } from "@/stores/agents-store";
import TriggerEditor from "@/app/(protected)/triggers/components/trigger-editor";

interface TriggerDetailProps {
	trigger: Trigger;
}

/**
 * The trigger page: the editor in read mode, with an Edit action that
 * flips it into the editable draft. Save and Cancel return to read mode.
 */
export default function TriggerDetail({ trigger }: TriggerDetailProps) {
	const upsertTrigger = useTriggersStore((state) => state.upsertTrigger);
	const liveTrigger = useTriggersStore(
		(state) => state.triggers.find((t) => t.id === trigger.id) ?? trigger,
	);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);

	const [mode, setMode] = useState<"read" | "edit">("read");
	// The editor remounts on every mode switch (a fresh draft snapshot); the
	// page is already on screen then, so the entrance fade is not replayed.
	const [switched, setSwitched] = useState(false);
	const switchTo = (next: "read" | "edit") => {
		setSwitched(true);
		setMode(next);
	};

	// The server-rendered copy is fresher than whatever the store loaded.
	useEffect(() => {
		upsertTrigger(trigger);
	}, [trigger, upsertTrigger]);

	// The summary names the trigger's agent.
	useEffect(() => {
		fetchAgents().catch(() => {});
	}, [fetchAgents]);

	return (
		<TriggerEditor
			// Keyed so entering edit mode snapshots the freshest trigger.
			key={`${trigger.id}:${mode}`}
			trigger={liveTrigger}
			readOnly={mode === "read"}
			animateIn={!switched}
			onEdit={() => {
				switchTo("edit");
			}}
			onSaved={() => {
				switchTo("read");
			}}
			onCancel={() => {
				switchTo("read");
			}}
		/>
	);
}
