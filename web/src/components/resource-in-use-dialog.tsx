"use client";

import { useEffect, useState } from "react";
import { getApiErrorMessage } from "@/lib/api/errors";
import { Modal, ModalAction, ModalList, ModalRow, ModalText } from "@/components/ui/modal";
import type { BoundAgent } from "@/types/agents";
import { AgentAvatar } from "@/components/ui/agent-avatar";

interface ResourceInUseDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** e.g. "Sandbox" / "MCP server" — used in the title and body copy. */
	resourceLabel: string;
	resourceName: string | null;
	/** Agents still bound to the resource — the reason plain delete is refused. */
	agents: BoundAgent[];
	/** What the listed agents lose, e.g. "they lose code execution". */
	consequence: string;
	/** Detach the resource from all listed agents, then delete it. */
	onConfirm: () => Promise<void>;
}

/** "Sandbox" → "sandbox", but "MCP server" stays as written. */
function inSentence(label: string): string {
	return /^[A-Z][a-z]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label;
}

export default function ResourceInUseDialog({
	open,
	onOpenChange,
	resourceLabel,
	resourceName,
	agents,
	consequence,
	onConfirm,
}: ResourceInUseDialogProps) {
	const [isDeleting, setIsDeleting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// A failure from a previous confirm must not greet the next open.
	useEffect(() => {
		if (open) {
			setError(null);
			setIsDeleting(false);
		}
	}, [open]);

	const handleConfirm = async () => {
		setIsDeleting(true);
		setError(null);
		try {
			await onConfirm();
			onOpenChange(false);
		} catch (err) {
			setError(
				getApiErrorMessage(
					err,
					`Could not delete the ${inSentence(resourceLabel)}. Please try again.`,
				),
			);
		} finally {
			setIsDeleting(false);
		}
	};

	if (!resourceName) return null;

	const count = agents.length;
	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			size="sm"
			busy={isDeleting}
			title={`${resourceLabel} in use`}
			description={
				<>
					&ldquo;{resourceName}&rdquo; is still enabled on{" "}
					{count === 1 ? "this agent" : `these ${count} agents`}.
				</>
			}
			error={error}
			actions={
				<>
					<ModalAction
						variant="cancel"
						disabled={isDeleting}
						onClick={() => {
							onOpenChange(false);
						}}
					>
						Cancel
					</ModalAction>
					<ModalAction
						variant="destructive"
						disabled={isDeleting}
						onClick={() => {
							void handleConfirm();
						}}
					>
						{isDeleting
							? "Removing…"
							: `Detach from ${count === 1 ? "1 agent" : `${count} agents`} and delete`}
					</ModalAction>
				</>
			}
		>
			<ModalList>
				{agents.map((agent) => (
					<ModalRow
						key={agent.id}
						figure={<AgentAvatar color={agent.color} emoji={agent.emoji} size="sm" />}
						title={agent.name}
					/>
				))}
			</ModalList>
			<ModalText>
				Deleting it detaches the {inSentence(resourceLabel)} from{" "}
				{count === 1 ? "this agent" : `these ${count} agents`} — {consequence}.
				Threads are unaffected.
			</ModalText>
		</Modal>
	);
}
