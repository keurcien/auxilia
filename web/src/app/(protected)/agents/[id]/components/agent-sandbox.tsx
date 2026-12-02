"use client";

import { useState } from "react";
import { humanizeToolName } from "@/components/ai-elements/chain-of-thought";
import {
	SANDBOX_PROVIDER_ICONS,
	SANDBOX_PROVIDER_LABELS,
} from "@/lib/sandbox-providers";
import type { Sandbox } from "@/types/sandboxes";
import {
	TOOL_SOURCE_DANGER,
	ToolLine,
	ToolSourceActions,
	ToolSourceBody,
	ToolSourceHeader,
} from "./tool-source";

// The filesystem tools deepagents gives a sandboxed agent. The sandbox
// itself is opened by the runtime before every run — there is no tool for it.
const SANDBOX_TOOLS = [
	{ name: "execute", description: "Run shell commands in the environment" },
	{ name: "ls", description: "List files in a directory with metadata (size, modified time)" },
	{ name: "read_file", description: "Read file contents with line numbers, supports offset/limit for large files" },
	{ name: "write_file", description: "Create new files" },
	{ name: "edit_file", description: "Perform exact string replacements in files (with global replace mode)" },
	{ name: "glob", description: "Find files matching patterns (e.g., **/*.py)" },
	{ name: "grep", description: "Search file contents with multiple output modes (files only, content with context, or counts)" },
];

interface AgentSandboxProps {
	sandbox: Sandbox;
	readOnly?: boolean;
	/** Draft update: detach this sandbox from the agent. */
	onRemove?: () => void;
}

export default function AgentSandbox({
	sandbox,
	readOnly,
	onRemove,
}: AgentSandboxProps) {
	// Matches the MCP server cards: collapsed on page open.
	const [isExpanded, setIsExpanded] = useState(false);

	return (
		<div>
			<ToolSourceHeader
				iconUrl={SANDBOX_PROVIDER_ICONS[sandbox.provider]}
				name={sandbox.name}
				summary={`Code execution · ${SANDBOX_TOOLS.length} tools · ${SANDBOX_PROVIDER_LABELS[sandbox.provider]}`}
				expanded={isExpanded}
				onToggle={() => {
					setIsExpanded(!isExpanded);
				}}
			/>

			{isExpanded && (
				<ToolSourceBody>
					<div className="max-h-96 overflow-y-auto [scrollbar-width:thin]">
						{SANDBOX_TOOLS.map((tool) => (
							<ToolLine
								key={tool.name}
								name={humanizeToolName(tool.name)}
								description={tool.description}
							/>
						))}
					</div>
					{!readOnly && (
						<ToolSourceActions>
							<button
								type="button"
								className={TOOL_SOURCE_DANGER}
								onClick={() => {
									onRemove?.();
								}}
							>
								Disable {sandbox.name}
							</button>
						</ToolSourceActions>
					)}
				</ToolSourceBody>
			)}
		</div>
	);
}
