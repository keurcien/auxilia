"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Plug, Plus, Search, X } from "lucide-react";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { ListEmptyState, ListToolbar } from "@/components/layout/list-toolbar";
import {
	AgentStack,
	ListCell,
	ListHeader,
	ListRow,
	ListRowActions,
	ListRowLead,
	ListRows,
	type ListColumn,
} from "@/components/layout/list-rows";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import ResourceInUseDialog from "@/components/resource-in-use-dialog";
import { useDeleteMcpServer } from "@/hooks/use-delete-mcp-server";
import { getApiErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { Agent } from "@/types/agents";
import { MCPServer } from "@/types/mcp-servers";
import { authTypeLabel } from "./auth-type-badge";
import { ServerIconTile } from "./server-icon-tile";
import { useConnectionTest } from "../lib/use-connection-test";
import { confirmDialog } from "@/components/ui/confirm-dialog";

// The agents list's language: rows straight on the page, split by
// hairlines, no card.
const GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_168px_80px_104px_88px]";

/** Servers in name order, A to Z, case and accents ignored. */
export function sortByName<T extends { name: string }>(servers: T[]): T[] {
	return [...servers].sort((a, b) =>
		a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
	);
}

/** Where a server lives, without the scheme: quicker to read. */
export function endpointLabel(url: string): string {
	return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

const COLUMNS: ListColumn[] = [
	{ label: "Server" },
	{ label: "Endpoint", wide: true },
	{ label: "Auth", wide: true },
	{ label: "Agents", wide: true },
	{},
];

interface MCPServerListProps {
	search: string;
	onSearchChange: (value: string) => void;
	onClearSearch: () => void;
	onAddServer?: () => void;
}

export default function MCPServerList({
	search,
	onSearchChange,
	onClearSearch,
	onAddServer,
}: MCPServerListProps) {
	const {
		mcpServers,
		fetchMcpServers,
		isInitialized,
		resetMcpServerConnections,
	} = useMcpServersStore();
	const agents = useAgentsStore((state) => state.agents);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);
	const [isLoading, setIsLoading] = useState(!isInitialized);
	const [loadError, setLoadError] = useState<string | null>(null);
	// Delete/reset failures render inline — they must not hide the list.
	const [actionError, setActionError] = useState<string | null>(null);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);

	useEffect(() => {
		// The Agents column reads the shared agents store.
		fetchAgents().catch(console.error);
	}, [fetchAgents]);

	useEffect(() => {
		if (isInitialized) {
			setIsLoading(false);
			return;
		}
		const load = async () => {
			try {
				await fetchMcpServers();
				setLoadError(null);
			} catch (err) {
				setLoadError(getApiErrorMessage(err, "Failed to load MCP servers."));
			} finally {
				setIsLoading(false);
			}
		};
		void load();
	}, [fetchMcpServers, isInitialized]);

	// The live agents bound to each server.
	const agentsByServer = useMemo(() => {
		const map = new Map<string, Agent[]>();
		for (const agent of agents) {
			for (const { mcpServerId } of agent.mcpServers ?? []) {
				map.set(mcpServerId, [...(map.get(mcpServerId) ?? []), agent]);
			}
		}
		return map;
	}, [agents]);
	const usedBy = (server: MCPServer) => agentsByServer.get(server.id) ?? [];

	const visible = useMemo(() => {
		const query = search.trim().toLowerCase();
		const sorted = sortByName(mcpServers);
		if (!query) return sorted;
		return sorted.filter(
			(server) =>
				server.name.toLowerCase().includes(query) ||
				server.url.toLowerCase().includes(query) ||
				(server.description ?? "").toLowerCase().includes(query),
		);
	}, [mcpServers, search]);

	const {
		guard: deleteGuard,
		clearGuard: clearDeleteGuard,
		requestDelete,
		confirmDetachAndDelete,
	} = useDeleteMcpServer({
		onError: (err) => {
			setActionError(getApiErrorMessage(err, "Failed to delete MCP server."));
		},
		onForbidden: () => {
			setForbiddenOpen(true);
		},
	});

	const handleDelete = async (server: MCPServer) => {
		// A stale failure banner must not outlive the next action.
		setActionError(null);
		await requestDelete(server);
	};

	const handleReset = async (server: MCPServer) => {
		if (!(await confirmDialog({
				title: "Reset all connections?",
				description:
					"Every user's connection to this MCP server is revoked. They'll need to sign in again to use it.",
				confirmLabel: "Reset connections",
				destructive: true,
			}))) return;
		// A stale failure banner must not outlive the next action.
		setActionError(null);
		try {
			await resetMcpServerConnections(server.id);
		} catch (err: unknown) {
			if (err instanceof Object && "status" in err && err.status === 403) {
				setForbiddenOpen(true);
			} else {
				setActionError(
					getApiErrorMessage(err, "Failed to reset MCP server connections."),
				);
			}
		}
	};

	if (loadError) {
		return (
			<p className="py-16 text-center text-[14px] font-medium text-destructive">
				{loadError}
			</p>
		);
	}

	if (isLoading) return null;

	const workspaceEmpty = mcpServers.length === 0;

	const body = () => {
		if (workspaceEmpty) {
			return (
				<ListEmptyState
					icon={<Plug className="size-[22px] text-[#4CA882]" />}
					title="Add your first MCP server"
					subtitle="MCP servers give your agents tools: your data, your apps, the web."
					action={
						onAddServer
							? {
									label: "Add an MCP server",
									icon: <Plus className="size-[15px] text-[#4CA882]" />,
									onClick: onAddServer,
								}
							: undefined
					}
				/>
			);
		}

		if (search && visible.length === 0) {
			return (
				<ListEmptyState
					icon={<Search className="size-[22px] text-[#4CA882]" />}
					title="No servers found"
					subtitle="Try adjusting your search to find what you're looking for."
					action={{
						label: "Clear search",
						icon: <Search className="size-[15px] text-[#4CA882]" />,
						onClick: onClearSearch,
					}}
				/>
			);
		}

		return (
			<ListRows>
				{visible.map((server) => (
					<li key={server.id}>
						<MCPServerRow
							server={server}
							agents={usedBy(server)}
							onReset={() => {
								void handleReset(server);
							}}
							onDelete={() => {
								void handleDelete(server);
							}}
						/>
					</li>
				))}
			</ListRows>
		);
	};

	return (
		<div className="w-full">
			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title="Insufficient privileges"
				message="You are not allowed to perform this action."
			/>
			<ResourceInUseDialog
				open={deleteGuard !== null}
				onOpenChange={(open) => {
					if (!open) clearDeleteGuard();
				}}
				resourceLabel="MCP server"
				resourceName={deleteGuard?.server.name ?? null}
				agents={deleteGuard?.agents ?? []}
				consequence="they lose its tools"
				onConfirm={confirmDetachAndDelete}
			/>
			<ListToolbar
				placeholder="Search MCP servers"
				search={search}
				onSearchChange={onSearchChange}
				summary={`${visible.length} of ${mcpServers.length} servers`}
			/>
			{actionError && (
				<p className="-mt-10 mb-6 text-[13px] font-medium text-destructive">
					{actionError}
				</p>
			)}
			{!workspaceEmpty && (
				// Indented past the icon (38) and its gap (14), over the names.
				<ListHeader grid={GRID} columns={COLUMNS} indent={52} />
			)}
			{body()}
		</div>
	);
}

/** One server: figure, name, description; where it lives, how it
 * authenticates, which agents use it; then Test and the row menu. The whole
 * row opens the server — a stretched link under the actions, since buttons
 * can't nest in an <a>. */
function MCPServerRow({
	server,
	agents,
	onReset,
	onDelete,
}: {
	server: MCPServer;
	agents: Agent[];
	onReset: () => void;
	onDelete: () => void;
}) {
	const router = useRouter();

	return (
		<ListRow grid={GRID} label={server.name} href={`/mcp-servers/${server.id}`}>
			<ListRowLead
				figure={<ServerIconTile iconUrl={server.iconUrl} name="" size={38} />}
				title={server.name}
				subtitle={server.description}
			/>

			{/* Where it lives */}
			<ListCell title={server.url} className="text-[13px]">
				{endpointLabel(server.url)}
			</ListCell>

			{/* How it authenticates */}
			<ListCell>{authTypeLabel(server.authType)}</ListCell>

			{/* The agents using it */}
			<span className="hidden min-w-0 items-center md:flex">
				<AgentStack agents={agents} label="Agents" />
			</span>

			{/* What you can do with it */}
			<ListRowActions>
				<TestButton server={server} />
				<DropdownMenu
					items={[
						{
							label: "Edit",
							onClick: () => {
								router.push(`/mcp-servers/${server.id}?edit=1`);
							},
						},
						...(server.authType === "oauth2"
							? [{ label: "Reset connections", onClick: onReset }]
							: []),
						{ separator: true as const },
						{ label: "Delete server", destructive: true, onClick: onDelete },
					]}
				/>
			</ListRowActions>
		</ListRow>
	);
}

/** Tests the connection as you: a quiet text action whose label carries the
 * last result; the tooltip carries the full message. */
function TestButton({ server }: { server: MCPServer }) {
	const { status, message, runSavedTest } = useConnectionTest();

	return (
		<button
			type="button"
			title={message ?? "Test the connection as you"}
			disabled={status === "testing"}
			onClick={() => {
				void runSavedTest(server);
			}}
			className={cn(
				"flex h-8 cursor-pointer items-center gap-1 rounded-full px-2 text-[13px] font-medium transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 disabled:cursor-default dark:hover:bg-white/5",
				status === "error"
					? "text-destructive"
					: status === "success"
						? "text-petrol dark:text-panel-terminal"
						: "text-muted-foreground hover:text-foreground",
			)}
		>
			{status === "success" && <Check className="size-3.5" />}
			{status === "error" && <X className="size-3.5" />}
			{status === "testing" ? "Testing…" : "Test"}
		</button>
	);
}
