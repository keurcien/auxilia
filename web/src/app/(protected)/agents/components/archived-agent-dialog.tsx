"use client";

import { useState } from "react";
import { Agent } from "@/types/agents";
import { useAgentsStore } from "@/stores/agents-store";
import { getApiErrorMessage } from "@/lib/api/errors";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { Modal, ModalAction, ModalText } from "@/components/ui/modal";

interface ArchivedAgentDialogProps {
	agent: Agent;
	onClose: () => void;
	// Called after the agent leaves the archived list (restored or deleted).
	onRemoved: (agentId: string) => void;
}

/** An archived agent: restore it, or (after a second step) delete it for good. */
export default function ArchivedAgentDialog({
	agent,
	onClose,
	onRemoved,
}: ArchivedAgentDialogProps) {
	const [confirmingDelete, setConfirmingDelete] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const restoreAgent = useAgentsStore((state) => state.restoreAgent);
	const permanentlyDeleteAgent = useAgentsStore(
		(state) => state.permanentlyDeleteAgent,
	);

	const run = async (action: () => Promise<void>, failure: string) => {
		setBusy(true);
		setError(null);
		try {
			await action();
			onRemoved(agent.id);
			onClose();
		} catch (err) {
			console.error(failure, err);
			setError(getApiErrorMessage(err, failure));
			setBusy(false);
		}
	};

	return (
		<Modal
			open
			onOpenChange={(next) => {
				if (!next) onClose();
			}}
			size="sm"
			busy={busy}
			figure={<AgentAvatar color={agent.color} emoji={agent.emoji} size="md" />}
			title={agent.name}
			description="Archived"
			error={error}
			actions={
				confirmingDelete ? (
					<>
						<ModalAction
							variant="cancel"
							disabled={busy}
							onClick={() => {
								setConfirmingDelete(false);
								setError(null);
							}}
						>
							Back
						</ModalAction>
						<ModalAction
							variant="destructive"
							disabled={busy}
							onClick={() => {
								void run(
									() => permanentlyDeleteAgent(agent.id),
									"Could not delete the agent. Please try again.",
								);
							}}
						>
							{busy ? "Deleting…" : "Delete permanently"}
						</ModalAction>
					</>
				) : (
					<>
						<ModalAction
							variant="destructive"
							disabled={busy}
							className="mr-auto"
							onClick={() => {
								setConfirmingDelete(true);
								setError(null);
							}}
						>
							Delete permanently…
						</ModalAction>
						<ModalAction
							variant="primary"
							disabled={busy}
							onClick={() => {
								void run(
									() => restoreAgent(agent.id),
									"Could not restore the agent. Please try again.",
								);
							}}
						>
							{busy ? "Restoring…" : "Restore"}
						</ModalAction>
					</>
				)
			}
		>
			<ModalText>
				{confirmingDelete
					? "This deletes the agent, its tool connections and every chat thread that used it. It can't be undone."
					: "Restore it to make it available again, or delete it with all of its chat history."}
			</ModalText>
		</Modal>
	);
}
