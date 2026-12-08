"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, RefreshCw } from "lucide-react";
import MCPServerList from "@/app/(protected)/mcp-servers/components/mcp-server-list";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import {
	SettingsAction,
	SettingsIntro,
	SettingsStatus,
} from "@/components/layout/settings-ui";
import { WorkspaceSettingsPage } from "@/components/layout/workspace-settings";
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
		<WorkspaceSettingsPage
			section="mcp-servers"
			actions={
				<>
					{isAdmin && (
						<SettingsAction
							className="text-muted-foreground"
							disabled={isSyncing}
							onClick={() => {
								void handleSyncCatalog();
							}}
						>
							<RefreshCw className={isSyncing ? "animate-spin" : undefined} />
							Sync catalog
						</SettingsAction>
					)}
					<SettingsAction
						// Until /auth/me resolves the role check can't run — a click
						// would silently no-op, so keep the button disabled.
						disabled={!user}
						onClick={() => {
							handleAddServer();
						}}
					>
						<Plus />
						Add MCP server
					</SettingsAction>
				</>
			}
		>
			<ForbiddenErrorDialog
				open={errorDialogOpen}
				onOpenChange={setErrorDialogOpen}
				title="Insufficient privileges"
				message="You need admin permissions to add MCP servers."
			/>
			<SettingsIntro>
				Servers any agent in the workspace can use. On OAuth servers, each
				member signs in with their own account.
			</SettingsIntro>
			<SettingsStatus status={syncStatus} />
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
		</WorkspaceSettingsPage>
	);
}
