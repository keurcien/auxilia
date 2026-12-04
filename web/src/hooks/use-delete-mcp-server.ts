"use client";

import { useState } from "react";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import type { BoundAgent } from "@/types/agents";
import type { MCPServer } from "@/types/mcp-servers";
import { confirmDialog } from "@/components/ui/confirm-dialog";

interface DeleteGuard {
	server: MCPServer;
	agents: BoundAgent[];
}

/**
 * Shared MCP-server delete flow (table + detail page): a server still bound
 * to agents can't be removed silently — `guard` carries the agents for the
 * ResourceInUseDialog, whose confirm calls `confirmDetachAndDelete`.
 */
export function useDeleteMcpServer({
	onDeleted,
	onError,
	onForbidden,
}: {
	onDeleted?: (server: MCPServer) => void;
	onError?: (error: unknown) => void;
	onForbidden?: () => void;
}) {
	const deleteMcpServer = useMcpServersStore((state) => state.deleteMcpServer);
	const [guard, setGuard] = useState<DeleteGuard | null>(null);

	const requestDelete = async (server: MCPServer): Promise<void> => {
		try {
			const agents = await mcpServersApi.listMcpServerAgents(server.id);
			if (agents.length > 0) {
				setGuard({ server, agents });
				return;
			}
			let deleted = false;
			await confirmDialog({
				title: `Delete ${server.name}?`,
				description: "No agent uses it. Everyone's connection to it is removed.",
				confirmLabel: "Delete server",
				destructive: true,
				errorMessage: "Could not delete the MCP server.",
				onConfirm: async () => {
					try {
						await deleteMcpServer(server.id);
					} catch (error: unknown) {
						if (error instanceof Object && "status" in error && error.status === 403) {
							onForbidden?.();
							return;
						}
						throw error;
					}
					deleted = true;
				},
			});
			if (deleted) onDeleted?.(server);
		} catch (error: unknown) {
			if (error instanceof Object && "status" in error && error.status === 403) {
				onForbidden?.();
			} else {
				onError?.(error);
			}
		}
	};

	/** Dialog confirm — non-403 errors propagate so the dialog shows its
	 * own banner; a 403 opens the ForbiddenErrorDialog like every other path. */
	const confirmDetachAndDelete = async () => {
		if (!guard) return;
		try {
			await deleteMcpServer(guard.server.id, { detachAgents: true });
		} catch (error: unknown) {
			if (error instanceof Object && "status" in error && error.status === 403) {
				onForbidden?.();
				return;
			}
			throw error;
		}
		onDeleted?.(guard.server);
	};

	return {
		guard,
		clearGuard: () => {
			setGuard(null);
		},
		requestDelete,
		confirmDetachAndDelete,
	};
}
