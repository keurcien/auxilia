"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, RefreshCw } from "lucide-react";
import MCPServerList from "@/app/(protected)/mcp-servers/components/mcp-server-list";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import {
	WorkspacePage,
	WorkspaceTopBarButton,
} from "@/components/layout/workspace-page";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { isApiError } from "@/lib/api/errors";
import { useUserStore } from "@/stores/user-store";
import { MCPCatalogSyncResult } from "@/types/mcp-servers";

function syncSummary(result: MCPCatalogSyncResult): string {
	const changes = [
		result.added.length > 0 && `${result.added.length} added`,
		result.removed.length > 0 && `${result.removed.length} removed`,
	]
		.filter(Boolean)
		.join(", ");
	return `Catalog synced — ${changes || "no changes"} (${result.serverCount} servers).`;
}

function apiErrorDetail(error: unknown): string | null {
	return isApiError(error) ? error.detail : null;
}

export default function MCPServersPage() {
	const router = useRouter();
	const user = useUserStore((state) => state.user);
	const isAdmin = user?.role === "admin";
	const [search, setSearch] = useQueryParamState("q");
	const [errorDialogOpen, setErrorDialogOpen] = useState(false);
	const [isSyncing, setIsSyncing] = useState(false);
	const [syncStatus, setSyncStatus] = useState<{
		kind: "info" | "error";
		text: string;
	} | null>(null);

	// The catalog is CDN-hosted with a long cache TTL, so a newly published
	// server only shows up once an admin pulls it in.
	const handleSyncCatalog = async () => {
		setIsSyncing(true);
		setSyncStatus(null);
		try {
			const result = await mcpServersApi.syncMcpCatalog();
			setSyncStatus({ kind: "info", text: syncSummary(result) });
		} catch (error: unknown) {
			setSyncStatus({
				kind: "error",
				text: apiErrorDetail(error) ?? "Catalog sync failed. Please retry.",
			});
		} finally {
			setIsSyncing(false);
		}
	};

	const handleAddServer = () => {
		if (!user) return;
		if (user.role !== "admin") {
			setErrorDialogOpen(true);
			return;
		}
		router.push("/mcp-servers/add");
	};

	return (
		<WorkspacePage
			slug="mcp-servers"
			title="MCP servers"
			column
			actions={
				<>
					{isAdmin && (
						<WorkspaceTopBarButton
							className="text-muted-foreground"
							disabled={isSyncing}
							onClick={() => {
								void handleSyncCatalog();
							}}
						>
							<RefreshCw
								className={isSyncing ? "animate-spin" : undefined}
							/>
							Sync catalog
						</WorkspaceTopBarButton>
					)}
					<WorkspaceTopBarButton
						// Until /auth/me resolves the role check can't run — a click
						// would silently no-op, so keep the button disabled.
						disabled={!user}
						onClick={() => {
							handleAddServer();
						}}
					>
						<Plus className="size-3.5" />
						Add MCP server
					</WorkspaceTopBarButton>
				</>
			}
		>
			<ForbiddenErrorDialog
				open={errorDialogOpen}
				onOpenChange={setErrorDialogOpen}
				title="Insufficient privileges"
				message="You need admin permissions to add MCP servers."
			/>
			{syncStatus && (
				<p
					className={`-mt-6 mb-6 text-[13px] font-medium ${
						syncStatus.kind === "error"
							? "text-destructive"
							: "text-subtle dark:text-panel-body"
					}`}
				>
					{syncStatus.text}
				</p>
			)}
			<MCPServerList
				search={search}
				onSearchChange={setSearch}
				onClearSearch={() => {
					setSearch("");
				}}
				onAddServer={
					isAdmin
						? () => {
								handleAddServer();
							}
						: undefined
				}
			/>
		</WorkspacePage>
	);
}
