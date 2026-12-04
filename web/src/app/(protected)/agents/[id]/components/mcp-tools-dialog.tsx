"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { Check, Copy } from "lucide-react";
import { MCPServer, MCPServerTool } from "@/types/mcp-servers";
import { ToolStatus } from "@/types/agents";
import { Modal, ModalAction } from "@/components/ui/modal";
import { humanizeToolName } from "@/components/ai-elements/chain-of-thought";
import { cn } from "@/lib/utils";

const TOOL_STATUS_LABELS = new Map<ToolStatus, string>([
	["always_allow", "Always allowed"],
	["needs_approval", "Needs approval"],
	["disabled", "Disabled"],
]);

export function toolStatusLabel(status: ToolStatus): string {
	return TOOL_STATUS_LABELS.get(status) ?? status;
}

const SUBTITLE = "List of all tools available in the MCP server.";

/**
 * The Markdown the dialog copies: an h1 for the server, the subtitle, then
 * one h2 per tool — business-friendly name, a hyphen, the approval status —
 * followed by the tool's full description.
 */
export function buildToolsMarkdown(
	serverName: string,
	tools: MCPServerTool[],
	statusFor: (toolName: string) => ToolStatus,
): string {
	const sections = tools.map((tool) => {
		const heading = `## ${humanizeToolName(tool.name)} - ${toolStatusLabel(statusFor(tool.name))}`;
		const description = tool.description?.trim();
		return description ? `${heading}\n\n${description}` : heading;
	});
	return [`# ${serverName} MCP server`, SUBTITLE, ...sections].join("\n\n") + "\n";
}

/**
 * Servers often hard-wrap descriptions at ~80 columns. Blank lines stay
 * paragraph breaks; single newlines collapse so text fills the dialog width.
 */
function descriptionParagraphs(description: string | null | undefined): string[] {
	const paragraphs = (description ?? "")
		.split(/\n\s*\n/)
		.map((paragraph) => paragraph.replace(/\s*\n\s*/g, " ").trim())
		.filter(Boolean);
	return paragraphs.length > 0 ? paragraphs : ["No description provided."];
}

interface MCPToolsDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	server: MCPServer;
	tools: MCPServerTool[];
	statusFor: (toolName: string) => ToolStatus;
}

/**
 * Full-description view of a server's tools — the panel rows clamp their
 * descriptions so the list stays scannable; this dialog shows every tool
 * with its complete description and approval status, and copies the whole
 * thing to the clipboard as Markdown.
 */
export default function MCPToolsDialog({
	open,
	onOpenChange,
	server,
	tools,
	statusFor,
}: MCPToolsDialogProps) {
	const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
		"idle",
	);
	const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	// Bumped on every copy and on close, so a clipboard promise that settles
	// after the dialog closed (or after a newer click) cannot touch the state.
	const copyRequest = useRef(0);

	const clearResetTimer = () => {
		if (resetTimer.current) clearTimeout(resetTimer.current);
		resetTimer.current = null;
	};

	const settleCopy = (request: number, state: "copied" | "failed") => {
		if (request !== copyRequest.current) return;
		setCopyState(state);
		clearResetTimer();
		resetTimer.current = setTimeout(() => {
			setCopyState("idle");
		}, 2000);
	};

	const handleOpenChange = (next: boolean) => {
		if (!next) {
			copyRequest.current += 1;
			clearResetTimer();
			setCopyState("idle");
		}
		onOpenChange(next);
	};

	const handleCopy = () => {
		const request = ++copyRequest.current;
		// navigator.clipboard is absent on insecure origins (self-hosted over
		// plain HTTP) even though the DOM types claim otherwise.
		const clipboard = navigator.clipboard as Clipboard | undefined;
		if (!clipboard) {
			settleCopy(request, "failed");
			return;
		}
		clipboard
			.writeText(buildToolsMarkdown(server.name, tools, statusFor))
			.then(() => {
				settleCopy(request, "copied");
			})
			.catch(() => {
				settleCopy(request, "failed");
			});
	};

	return (
		<Modal
			open={open}
			onOpenChange={handleOpenChange}
			size="lg"
			figure={
				<span className="flex size-10 items-center justify-center rounded-full bg-raised shadow-pill">
					<Image
						unoptimized
						width={20}
						height={20}
						src={
							server.iconUrl ??
							"https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/mcp.png"
						}
						alt={server.name}
						className="rounded-[3px] object-contain"
					/>
				</span>
			}
			title={`${server.name} MCP server`}
			description={SUBTITLE}
			bodyClassName="gap-0 divide-y divide-hover dark:divide-white/5"
			actions={
				<>
					<ModalAction className="mr-auto" onClick={handleCopy}>
						{copyState === "copied" ? <Check /> : <Copy />}
						{copyState === "copied"
							? "Copied"
							: copyState === "failed"
								? "Copy failed"
								: "Copy as Markdown"}
					</ModalAction>
					<ModalAction
						variant="primary"
						onClick={() => {
							handleOpenChange(false);
						}}
					>
						Close
					</ModalAction>
				</>
			}
		>
			{tools.map((tool) => {
				const status = statusFor(tool.name);
				const isDisabled = status === "disabled";
				return (
					<section key={tool.name} className="py-4 first:pt-1">
						<div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
							<h3
								className={cn(
									"text-[15px] font-semibold tracking-[-0.01em]",
									isDisabled ? "text-muted-foreground" : "text-foreground",
								)}
							>
								{humanizeToolName(tool.name)}
							</h3>
							<span className="font-mono text-[12px] text-muted-foreground">
								{tool.name}
							</span>
							<span
								className={cn(
									"ml-auto text-[12.5px] font-medium",
									status === "always_allow" && "text-success",
									status === "needs_approval" && "text-warning",
									isDisabled && "text-muted-foreground",
								)}
							>
								{toolStatusLabel(status)}
							</span>
						</div>
						<div
							className={cn(
								"mt-1.5 flex flex-col gap-2 text-[13.5px] leading-[1.55]",
								isDisabled ? "text-faint dark:text-panel-dim" : "text-muted-foreground",
							)}
						>
							{descriptionParagraphs(tool.description).map((paragraph, index) => (
								<p key={index}>{paragraph}</p>
							))}
						</div>
					</section>
				);
			})}
		</Modal>
	);
}
