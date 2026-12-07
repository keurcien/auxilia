"use client";

import { ToolStatus } from "@/types/agents";
import { ThreeStateToggle } from "@/components/ui/three-state-toggle";
import { humanizeToolName } from "@/components/ai-elements/chain-of-thought";
import { ToolLine } from "./tool-source";

interface AgentMCPToolProps {
	toolName: string;
	toolDescription?: string;
	status: ToolStatus;
	readOnly?: boolean;
	onStatusChange?: (status: ToolStatus) => void;
}

/** How a tool's rule reads when nobody can change it here. */
const STATUS_LABEL: Record<ToolStatus, string> = {
	always_allow: "Always allow",
	needs_approval: "Needs approval",
	disabled: "Disabled",
};

export default function AgentMCPTool({
	toolName,
	toolDescription,
	status,
	readOnly,
	onStatusChange,
}: AgentMCPToolProps) {
	return (
		<ToolLine
			name={humanizeToolName(toolName)}
			description={toolDescription}
			muted={status === "disabled"}
			highlight={!readOnly && status !== "disabled"}
			faded={!readOnly && status === "disabled"}
			trailing={
				readOnly ? (
					// Reading: the rule as a word, not a control nobody can use.
					<span className="text-[12.5px] text-muted-foreground">
						{STATUS_LABEL[status]}
					</span>
				) : (
					<ThreeStateToggle
						value={status}
						onChange={(value) => {
							onStatusChange?.(value);
						}}
					/>
				)
			}
		/>
	);
}
