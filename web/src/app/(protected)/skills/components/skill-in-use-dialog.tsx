"use client";

import { ChevronRight } from "lucide-react";
import { Modal, ModalAction, ModalList, ModalRow } from "@/components/ui/modal";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import type { BoundAgent } from "@/types/agents";

interface SkillInUseDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	skillName: string | null;
	agents: BoundAgent[];
}

/**
 * The delete guard for a skill that agents still use. A delete never
 * propagates (design 23d): the dialog names every agent, links to each
 * one's editor, and offers nothing else — the fix is a setting there.
 */
export default function SkillInUseDialog({
	open,
	onOpenChange,
	skillName,
	agents,
}: SkillInUseDialogProps) {
	if (!skillName) return null;
	const count = agents.length;

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			size="sm"
			title="Skill in use"
			description={
				<>
					&ldquo;{skillName}&rdquo; is enabled on{" "}
					{count === 1 ? "this agent" : `these ${count} agents`}. Disable it there
					first, then delete it.
				</>
			}
			actions={
				<ModalAction
					variant="primary"
					onClick={() => {
						onOpenChange(false);
					}}
				>
					Close
				</ModalAction>
			}
		>
			<ModalList>
				{agents.map((agent) => (
					<ModalRow
						key={agent.id}
						href={`/agents/${agent.id}`}
						figure={<AgentAvatar color={agent.color} emoji={agent.emoji} size="sm" />}
						title={agent.name}
						trailing={<ChevronRight />}
					/>
				))}
			</ModalList>
		</Modal>
	);
}
