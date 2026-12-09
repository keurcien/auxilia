"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Plus, Search, Server } from "lucide-react";
import { toast } from "sonner";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { ListEmptyState, ListToolbar } from "@/components/layout/list-toolbar";
import {
	ListCell,
	ListHeader,
	ListRow,
	ListRowActions,
	ListRowLead,
	ListRows,
	type ListColumn,
} from "@/components/layout/list-rows";
import { WorkspacePage } from "@/components/layout/workspace-page";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useUserStore } from "@/stores/user-store";
import { OfficialMCPServer } from "@/types/mcp-servers";
import { authTypeLabel } from "../components/auth-type-badge";
import { endpointLabel, sortByName } from "../components/mcp-server-list";
import { ServerIconTile } from "../components/server-icon-tile";
import { requiresStaticOAuthCredentials } from "../lib/mcp-server-create-form";

// The MCP servers list's grid, with Add in place of the Agents column.
const GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_168px_80px_88px]";

const COLUMNS: ListColumn[] = [
	{ label: "Server" },
	{ label: "Endpoint", wide: true },
	{ label: "Auth", wide: true },
	{},
];

/** One catalog entry: figure, name, description; where it lives and how it
 * authenticates; then Add — or a quiet "Added" once it is in the workspace. */
function CatalogRow({
	server,
	isAdded,
	isPending,
	disabled,
	onAdd,
}: {
	server: OfficialMCPServer;
	isAdded: boolean;
	isPending: boolean;
	/** Any add in flight locks every row — prevents duplicate submissions. */
	disabled: boolean;
	onAdd: () => void;
}) {
	return (
		<ListRow grid={GRID} label={server.name}>
			<ListRowLead
				figure={<ServerIconTile iconUrl={server.iconUrl} name="" size={38} />}
				title={server.name}
				subtitle={server.description || "No description provided."}
				muted={isAdded}
			/>
			<ListCell title={server.url} className="text-[13px]">
				{endpointLabel(server.url)}
			</ListCell>
			<ListCell>{authTypeLabel(server.authType)}</ListCell>
			<ListRowActions>
				{isAdded ? (
					<span className="flex h-8 items-center gap-1 px-2 text-[13px] font-medium text-muted-foreground">
						<Check className="size-3.5" />
						Added
					</span>
				) : (
					<button
						type="button"
						disabled={disabled}
						onClick={onAdd}
						className="flex h-8 cursor-pointer items-center gap-1 rounded-full px-2 text-[13px] font-medium text-petrol transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 disabled:cursor-default disabled:opacity-60 dark:text-panel-terminal dark:hover:bg-white/5"
					>
						{!isPending && <Plus className="size-3.5" />}
						{isPending ? "Adding…" : "Add"}
					</button>
				)}
			</ListRowActions>
		</ListRow>
	);
}

export default function AddMCPServerPage() {
	const router = useRouter();
	const user = useUserStore((state) => state.user);
	const createMcpServer = useMcpServersStore((state) => state.createMcpServer);

	const [officialServers, setOfficialServers] = useState<OfficialMCPServer[]>(
		[],
	);
	const [isLoading, setIsLoading] = useState(true);
	const [searchQuery, setSearchQuery] = useState("");
	// Catalog entries are file rows with no id — `url` is their identity.
	const [addedUrls, setAddedUrls] = useState<Set<string>>(new Set());
	const [pendingUrl, setPendingUrl] = useState<string | null>(null);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);

	useEffect(() => {
		const controller = new AbortController();
		void (async () => {
			try {
				const catalog = await mcpServersApi.listOfficialMcpServers({
					signal: controller.signal,
				});
				setOfficialServers(catalog);
				setIsLoading(false);
			} catch {
				// Aborted, or the catalog is unavailable — the custom form still works.
				if (!controller.signal.aborted) setIsLoading(false);
			}
		})();
		return () => {
			controller.abort();
		};
	}, []);

	const filtered = useMemo(() => {
		const query = searchQuery.trim().toLowerCase();
		const sorted = sortByName(officialServers);
		if (!query) return sorted;
		return sorted.filter(
			(server) =>
				server.name.toLowerCase().includes(query) ||
				server.url.toLowerCase().includes(query) ||
				(server.description ?? "").toLowerCase().includes(query),
		);
	}, [officialServers, searchQuery]);

	const handleAdd = async (server: OfficialMCPServer) => {
		if (user && user.role !== "admin") {
			setForbiddenOpen(true);
			return;
		}
		// Entries that need a credential can't be one-click added: non-DCR
		// OAuth servers need a client ID/secret, api_key servers need the key.
		// Collect them in the custom form, pre-filled with the catalog entry.
		if (requiresStaticOAuthCredentials(server) || server.authType === "api_key") {
			router.push(
				`/mcp-servers/add/custom?official=${encodeURIComponent(server.url)}`,
			);
			return;
		}
		setSubmitError(null);
		setPendingUrl(server.url);
		try {
			await createMcpServer({
				name: server.name,
				url: server.url,
				authType: server.authType,
				description: server.description || undefined,
				iconUrl: server.iconUrl || undefined,
			});
			setAddedUrls((prev) => new Set(prev).add(server.url));
			toast.success(`${server.name} added to the workspace`);
		} catch (error: unknown) {
			if (error instanceof Object && "status" in error && error.status === 403) {
				setForbiddenOpen(true);
			} else {
				setSubmitError(getApiErrorMessage(error, "Failed to add MCP server."));
			}
		} finally {
			setPendingUrl(null);
		}
	};

	const body = () => {
		if (isLoading) return null;
		if (officialServers.length === 0) {
			return (
				<ListEmptyState
					icon={<Server className="size-[22px] text-[#4CA882]" />}
					title="The catalog is unavailable"
					subtitle="The official catalog can't be reached right now. You can still connect a server yourself."
					action={{
						label: "Add a custom server",
						icon: <Plus className="size-[15px] text-[#4CA882]" />,
						onClick: () => {
							router.push("/mcp-servers/add/custom");
						},
					}}
				/>
			);
		}
		if (filtered.length === 0) {
			return (
				<ListEmptyState
					icon={<Search className="size-[22px] text-[#4CA882]" />}
					title="No servers found"
					subtitle="Nothing in the catalog matches. Try another search, or add the server yourself."
					action={{
						label: "Clear search",
						icon: <Search className="size-[15px] text-[#4CA882]" />,
						onClick: () => {
							setSearchQuery("");
						},
					}}
				/>
			);
		}
		return (
			<ListRows>
				{filtered.map((server) => (
					<li key={server.url}>
						<CatalogRow
							server={server}
							isAdded={server.isInstalled || addedUrls.has(server.url)}
							isPending={pendingUrl === server.url}
							disabled={pendingUrl !== null}
							onAdd={() => {
								void handleAdd(server);
							}}
						/>
					</li>
				))}
			</ListRows>
		);
	};

	return (
		<WorkspacePage
			slug="mcp-servers-add"
			title="Add an MCP server"
			back={{ href: "/mcp-servers", label: "MCP servers" }}
			column
		>
			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title="Insufficient privileges"
				message="You need admin permissions to add MCP servers."
			/>
			<ListToolbar
				placeholder="Search the catalog"
				search={searchQuery}
				onSearchChange={setSearchQuery}
				summary={`${filtered.length} of ${officialServers.length} servers`}
				trailing={
					<Link
						href="/mcp-servers/add/custom"
						className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-0.5 text-[15px] font-medium text-foreground underline-offset-[5px] transition-opacity hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 active:opacity-70"
					>
						<Plus className="size-4" />
						Add a custom server
					</Link>
				}
			/>
			{submitError && (
				<p className="-mt-10 mb-6 text-[13px] font-medium text-destructive">
					{submitError}
				</p>
			)}
			{!isLoading && filtered.length > 0 && (
				// Indented past the icon (38) and its gap (14), over the names.
				<ListHeader grid={GRID} columns={COLUMNS} indent={52} />
			)}
			{body()}
		</WorkspacePage>
	);
}
