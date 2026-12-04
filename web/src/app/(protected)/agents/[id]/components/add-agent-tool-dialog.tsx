"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { MCPServer } from "@/types/mcp-servers";
import { Sandbox } from "@/types/sandboxes";
import {
	SANDBOX_PROVIDER_ICONS,
	SANDBOX_PROVIDER_LABELS,
} from "@/lib/sandbox-providers";
import { ModalList, ModalSectionLabel } from "@/components/ui/modal";
import { AddDialog, AddDialogRow } from "./add-dialog";

const MCP_ICON = "https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/mcp.png";

interface AddAgentToolDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Servers already attached in the draft. */
	attachedServerIds: string[];
	/** Sandboxes already attached in the draft (at most one). */
	attachedSandboxIds: string[];
	/** Workspace sandboxes, fetched once by the tool list — not re-fetched here. */
	sandboxes: Sandbox[];
	/** Draft update: attach a server (tools stay null until synced/edited). */
	onAddServer: (serverId: string) => void;
	/** Draft update: attach a sandbox (replaces the current one, if any). */
	onAddSandbox: (sandboxId: string) => void;
}

function ToolIcon({ src, alt }: { src: string; alt: string }) {
	return (
		<span className="flex size-9 items-center justify-center rounded-full bg-raised shadow-pill">
			<Image unoptimized src={src} alt={alt} width={18} height={18} className="rounded-[3px] object-contain" />
		</span>
	);
}

export default function AddAgentToolDialog({
	open,
	onOpenChange,
	attachedServerIds,
	attachedSandboxIds,
	sandboxes,
	onAddServer,
	onAddSandbox,
}: AddAgentToolDialogProps) {
	const [search, setSearch] = useState("");
	const [allServers, setAllServers] = useState<MCPServer[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);

	useEffect(() => {
		if (!open) return;
		mcpServersApi
			.listMcpServers()
			.then((servers) => {
				setAllServers(servers);
				setLoadError(null);
			})
			.catch((error: unknown) => {
				console.error("Error loading MCP servers:", error);
				setLoadError(
					getApiErrorMessage(error, "Could not load the workspace's MCP servers."),
				);
			})
			.finally(() => {
				setIsLoading(false);
			});
	}, [open]);

	const availableServers = useMemo(() => {
		const enabledIds = new Set(attachedServerIds);
		return allServers.filter((server) => !enabledIds.has(server.id));
	}, [allServers, attachedServerIds]);

	// One sandbox per agent: once one is attached the section disappears.
	const availableSandboxes = attachedSandboxIds.length > 0 ? [] : sandboxes;

	const term = search.trim().toLowerCase();
	const servers = term
		? availableServers.filter(
				(s) =>
					s.name.toLowerCase().includes(term) ||
					(s.description?.toLowerCase().includes(term) ?? false),
			)
		: availableServers;
	const sandboxRows = term
		? availableSandboxes.filter((s) => s.name.toLowerCase().includes(term))
		: availableSandboxes;

	const handleServerAdded = (addedServerId: string) => {
		onAddServer(addedServerId);
		// Close once the last available server has been added — nothing is left to pick.
		const wasLastAvailable =
			availableServers.length === 1 && availableServers[0].id === addedServerId;
		if (wasLastAvailable) {
			onOpenChange(false);
		}
	};

	const serverEmpty = loadError ? (
		<p className="py-3 text-sm text-destructive" role="alert">
			{loadError} Close and reopen this dialog to try again.
		</p>
	) : allServers.length === 0 ? (
		<p className="py-3 text-[13.5px] text-muted-foreground">
			No MCP servers in the workspace yet.{" "}
			<Link href="/mcp-servers/add" className="font-medium text-petrol hover:underline dark:text-panel-terminal">
				Add an MCP server
			</Link>
		</p>
	) : availableServers.length === 0 ? (
		<p className="py-3 text-[13.5px] text-muted-foreground">
			All workspace servers are already enabled for this agent.
		</p>
	) : null;

	const nothingMatches = Boolean(term) && servers.length === 0 && sandboxRows.length === 0;

	return (
		<AddDialog
			open={open}
			onOpenChange={onOpenChange}
			title="Add tool"
			description="Give this agent an MCP server's tools, or a sandbox to run code in."
			searchPlaceholder="Search tools"
			search={search}
			onSearchChange={setSearch}
			isEmpty={nothingMatches}
			empty="No tool by that name."
			grouped
		>
			{isLoading ? (
				<div className="flex flex-col gap-3 pt-1" aria-hidden="true">
					{[0, 1, 2].map((i) => (
						<div key={i} className="h-10 animate-pulse rounded-xl bg-foreground/[0.04]" />
					))}
				</div>
			) : (
				<>
					{(servers.length > 0 || !term) && (
						<section>
							<ModalSectionLabel>MCP servers</ModalSectionLabel>
							{servers.length > 0 ? (
								<ModalList>
									{servers.map((server) => (
										<AddDialogRow
											key={server.id}
											figure={<ToolIcon src={server.iconUrl ?? MCP_ICON} alt={server.name} />}
											title={server.name}
											subtitle={server.description}
											onAdd={() => {
												handleServerAdded(server.id);
											}}
										/>
									))}
								</ModalList>
							) : (
								serverEmpty
							)}
						</section>
					)}
					{sandboxRows.length > 0 && (
						<section>
							<ModalSectionLabel>Sandboxes</ModalSectionLabel>
							<ModalList>
								{sandboxRows.map((sandbox) => (
									<AddDialogRow
										key={sandbox.id}
										figure={
											<ToolIcon
												src={SANDBOX_PROVIDER_ICONS[sandbox.provider]}
												alt={SANDBOX_PROVIDER_LABELS[sandbox.provider]}
											/>
										}
										title={sandbox.name}
										subtitle={sandbox.description ?? SANDBOX_PROVIDER_LABELS[sandbox.provider]}
										onAdd={() => {
											onAddSandbox(sandbox.id);
											onOpenChange(false);
										}}
									/>
								))}
							</ModalList>
						</section>
					)}
				</>
			)}
		</AddDialog>
	);
}
