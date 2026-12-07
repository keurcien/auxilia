"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Search, X } from "lucide-react";
import {
	MCPServer,
	MCPServerTool,
} from "@/types/mcp-servers";
import { ToolStatus } from "@/types/agents";
import {
	TOOL_SOURCE_DANGER,
	TOOL_SOURCE_LINK,
	ToolLine,
	ToolSourceActions,
	ToolSourceBody,
	ToolSourceHeader,
} from "./tool-source";
import AgentMCPTool from "./agent-mcp-tool";
import { humanizeToolName } from "@/components/ai-elements/chain-of-thought";
import MCPToolsDialog from "./mcp-tools-dialog";
import { AgentMCPServerForm } from "../../lib/agent-form";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";

const DEFAULT_MCP_ICON =
	"https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/mcp.png";

/** Above this many tools, an open server shows a search over its tools. */
const SEARCH_THRESHOLD = 8;

interface AgentMCPServerProps {
	/** Saved agent id — undefined in create mode. */
	agentId?: string;
	server: MCPServer;
	binding: AgentMCPServerForm;
	readOnly?: boolean;
	/** Whether the viewer may edit this agent at all (default: yes). */
	canEdit?: boolean;
	/** Draft update: the complete per-tool map for this server. */
	onToolsChange?: (tools: Record<string, ToolStatus>) => void;
	/**
	 * Draft update: merge freshly fetched tool names into the binding's map.
	 * Applied against the latest state (existing statuses win), so parallel
	 * seeds from sibling servers and in-progress edits never clobber.
	 */
	onSeedTools?: (fetchedNames: string[]) => void;
	/**
	 * A read-mode connect persisted the tool map server-side (sync-tools) —
	 * `tools` is the map the backend saved.
	 */
	onToolsPersisted?: (tools: Record<string, ToolStatus>) => void;
	/** Draft update: detach this server. */
	onRemove?: () => void;
}

export default function AgentMCPServer({
	agentId,
	server,
	binding,
	readOnly,
	canEdit = true,
	onToolsChange,
	onSeedTools,
	onToolsPersisted,
	onRemove,
}: AgentMCPServerProps) {
	// Collapsed on page open; a not-connected server shows Connect in its
	// row, so nothing needs to open on its own.
	const [isExpanded, setIsExpanded] = useState(false);
	const [tools, setTools] = useState<MCPServerTool[]>([]);
	const [isLoading, setIsLoading] = useState(false);
	const [toolsFetched, setToolsFetched] = useState(false);
	const [isConnected, setIsConnected] = useState(false);
	const [isCheckingConnection, setIsCheckingConnection] = useState(true);
	const [detailsOpen, setDetailsOpen] = useState(false);
	const [query, setQuery] = useState("");

	const handleToggleExpand = () => {
		setIsExpanded(!isExpanded);
	};

	const statusFor = (toolName: string): ToolStatus => {
		// Object.hasOwn (not `in`) so a tool literally named "toString" etc.
		// can't match an inherited prototype member and return a non-status.
		if (binding.tools && Object.hasOwn(binding.tools, toolName)) {
			return binding.tools[toolName];
		}
		// Matches the runtime: a tool missing from the map never runs.
		return "disabled";
	};

	// The complete-map rule: the draft's tools map stays null until the user
	// actually edits, then it materializes from the fetched tool list so a
	// Save never sends a partial map (the backend does whole-map replace).
	const materializeTools = useCallback(
		(fetchedTools: MCPServerTool[]): Record<string, ToolStatus> => {
			const full: Record<string, ToolStatus> = Object.fromEntries(
				fetchedTools.map((tool) => [tool.name, "disabled" as ToolStatus]),
			);
			return { ...full, ...(binding.tools ?? {}) };
		},
		[binding.tools],
	);

	const handleStatusChange = (toolName: string, status: ToolStatus) => {
		if (readOnly) return;
		onToolsChange?.({ ...materializeTools(tools), [toolName]: status });
	};

	// Merge fetched tools into the draft's map whenever a connected server's
	// tools become known, so a Save always persists the complete, current map:
	// null (= never synced) gets seeded, and a stale map gains the server's new
	// tools — the runtime EXCLUDES any tool missing from the saved map, so a
	// draft that lags the server would silently drop tools from the agent.
	// Read mode has no draft to save; the post-connect sync-tools call below
	// covers persistence there.
	const seedFromFetched = useCallback(
		(fetchedTools: MCPServerTool[]) => {
			if (readOnly) return;
			onSeedTools?.(fetchedTools.map((tool) => tool.name));
		},
		[readOnly, onSeedTools],
	);

	// Read mode has no draft, so a saved map that disagrees with the server's
	// live tool list (never synced after an OAuth connect, or a keyless server
	// that gained/lost tools) must be healed server-side: sync-tools merges —
	// curated statuses survive, new tools default to disabled, vanished tools
	// drop. No-op when the map is already current, so merely viewing an
	// up-to-date agent never writes.
	const persistIfStale = useCallback(
		async (fetchedTools: MCPServerTool[]) => {
			// `canEdit` is the permission, `readOnly` only the view mode: a
			// member may view this page but sync-tools writes the agent's tool
			// map, and the API now rejects that below editor. Skipping keeps a
			// viewer from firing a request that can only 403.
			if (!readOnly || !agentId || !canEdit) return;
			const existing = binding.tools;
			const upToDate =
				existing !== null &&
				Object.keys(existing).length === fetchedTools.length &&
				fetchedTools.every((tool) => Object.hasOwn(existing, tool.name));
			if (upToDate) return;
			try {
				const binding = await mcpServersApi.syncAgentMcpServerTools(
					agentId,
					server.id,
				);
				const savedTools = binding.tools;
				if (savedTools) {
					onToolsPersisted?.(savedTools);
				}
			} catch (error) {
				console.error("Failed to sync tools:", error);
			}
		},
		[readOnly, canEdit, agentId, binding.tools, server.id, onToolsPersisted],
	);

	// Keep `fetchTools` stable (identity keyed only on server.id) so a sibling
	// server's seed re-rendering the parent — which hands us a fresh inline
	// onSeedTools each time — can't churn fetchTools' identity and retrigger the
	// mount effect, restarting an in-flight fetch. The refs track the latest
	// closures so behavior stays current without becoming dependencies.
	const seedRef = useRef(seedFromFetched);
	useEffect(() => {
		seedRef.current = seedFromFetched;
	}, [seedFromFetched]);
	const persistRef = useRef(persistIfStale);
	useEffect(() => {
		persistRef.current = persistIfStale;
	}, [persistIfStale]);

	const fetchTools = useCallback(async () => {
		setIsLoading(true);
		try {
			const result = await mcpServersApi.listMcpServerTools(server.id);

			// `auth_required` is an answer, not an error: the server simply is
			// not connected for this user yet, and the backend hands back the
			// URL to open. (This used to arrive as a 401 in the catch below.)
			if (result.status === "auth_required") {
				const popup = window.open(
					result.authUrl,
					"_blank",
					"width=600,height=700",
				);

				// Poll ticks overlap when a response is slow — only the first
				// tick that sees the connection may run the fetch/persist leg,
				// or sync-tools would fire once per in-flight tick.
				let connectHandled = false;
				const poll = async () => {
					try {
						const connected = await mcpServersApi.isMcpServerConnected(
							server.id,
						);

						if (connected && !connectHandled) {
							connectHandled = true;
							clearInterval(pollInterval);

							try {
								// Connecting is a deliberate action, so it must land
								// in the config: in edit mode the seed merges the
								// tools into the draft (saved on Save), in read mode
								// sync-tools persists the map server-side immediately.
								const retry = await mcpServersApi.listMcpServerTools(server.id);
								if (retry.status !== "ok") {
									throw new Error("still not authorized after connect");
								}
								const fetchedTools = retry.tools;
								setTools(fetchedTools);
								setToolsFetched(true);
								// Only after toolsFetched, in the same batch —
								// flipping isConnected first re-renders with
								// toolsFetched=false and the mount effect starts a
								// duplicate fetch.
								setIsConnected(true);
								setIsLoading(false);
								seedRef.current(fetchedTools);
								await persistRef.current(fetchedTools);
							} catch (fetchError) {
								console.error(
									"Failed to fetch tools after connect:",
									fetchError,
								);
								// The server IS connected — expose that even though
								// the fetch failed: with toolsFetched still false,
								// the mount effect retries the fetch instead of the
								// card sticking at NOT CONNECTED with polling dead.
								setIsConnected(true);
								setIsLoading(false);
							}

							if (popup && !popup.closed) {
								popup.close();
							}
						}
					} catch (pollError) {
						console.error("Error polling connection status:", pollError);
					}
				};
				const pollInterval = setInterval(() => {
					void poll();
				}, 2000);

				setTimeout(() => {
					clearInterval(pollInterval);
					setIsLoading(false);
				}, 60000);

				return;
			}

			setTools(result.tools);
			setToolsFetched(true);
			seedRef.current(result.tools);
			await persistRef.current(result.tools);
		} catch (error: unknown) {
			console.error("Failed to fetch tools:", error);
			setTools([]);
		} finally {
			setIsLoading(false);
		}
	}, [server.id]);

	const handleConnect = async () => {
		await fetchTools();
	};

	useEffect(() => {
		setIsCheckingConnection(true);
		mcpServersApi
			.isMcpServerConnected(server.id)
			.then(setIsConnected)
			.catch((error: unknown) => {
				console.error("Failed to check connection status:", error);
				setIsConnected(false);
			})
			.finally(() => {
				setIsCheckingConnection(false);
			});
	}, [server.id]);

	// Fetch tools on initial load if the server is connected
	useEffect(() => {
		if (!toolsFetched && isConnected) {
			fetchTools();
		}
	}, [toolsFetched, isConnected, fetchTools]);

	const hasTools =
		isConnected && !isLoading && !isCheckingConnection && tools.length > 0;

	// Reading, a disabled tool is not something the agent has: only the
	// tools it can call are listed and counted. Editing shows them all.
	const enabledTools = tools.filter((t) => statusFor(t.name) !== "disabled");
	const shownTools = readOnly ? enabledTools : tools;

	// Long servers get a search: it matches the raw name, the name as the row
	// shows it, and the description.
	const searchable = shownTools.length > SEARCH_THRESHOLD;
	const needle = query.trim().toLowerCase();
	const visibleTools =
		searchable && needle
			? shownTools.filter((t) =>
					[t.name, humanizeToolName(t.name), t.description ?? ""].some((s) =>
						s.toLowerCase().includes(needle),
					),
				)
			: shownTools;

	// Editing splits the list in two, what the agent can call first; a tool
	// moves across as soon as its rule changes. Reading lists only enabled
	// tools, so it needs no sections.
	const sections = readOnly
		? [{ label: null, tools: visibleTools }]
		: [
				{
					label: "Enabled",
					tools: visibleTools.filter((t) => statusFor(t.name) !== "disabled"),
				},
				{
					label: "Disabled",
					tools: visibleTools.filter((t) => statusFor(t.name) === "disabled"),
				},
			].filter((section) => section.tools.length > 0);

	// The line under the name: what this server gives the agent, so the
	// list reads without opening anything.
	const needsApproval = tools.filter((t) => statusFor(t.name) === "needs_approval").length;
	const disabled = tools.length - enabledTools.length;
	const notConnected = !isCheckingConnection && !isConnected;
	const summary = isCheckingConnection
		? "Checking connection…"
		: notConnected
			? "Not connected"
			: isLoading || !toolsFetched
				? "Loading tools…"
				: tools.length === 0
					? "No tools"
					: readOnly
						? enabledTools.length === 0
							? "No tools enabled"
							: [
									`${enabledTools.length} tool${enabledTools.length === 1 ? "" : "s"}`,
									needsApproval > 0 && `${needsApproval} need approval`,
								]
									.filter(Boolean)
									.join(" · ")
						: [
							`${tools.length} tool${tools.length === 1 ? "" : "s"}`,
							needsApproval > 0 && `${needsApproval} need approval`,
							disabled === tools.length
								? "all disabled"
								: disabled > 0 && `${disabled} disabled`,
						]
							.filter(Boolean)
							.join(" · ");

	return (
		<div>
			<ToolSourceHeader
				iconUrl={server.iconUrl ?? DEFAULT_MCP_ICON}
				name={server.name}
				summary={summary}
				alert={notConnected}
				expanded={isExpanded}
				onToggle={handleToggleExpand}
				trailing={
					notConnected ? (
						<button
							type="button"
							className="shrink-0 cursor-pointer rounded-full bg-petrol px-3.5 py-1.5 text-[12.5px] font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 focus-visible:ring-offset-2"
							onClick={() => {
								void handleConnect();
							}}
						>
							Connect
						</button>
					) : undefined
				}
			/>

			{isExpanded && (
				<ToolSourceBody>
					{notConnected ? (
						<ToolLine
							name="Connect your account to use these tools"
							description="This server signs in with your own account."
							muted
						/>
					) : isLoading || isCheckingConnection ? (
						<ToolLine name="Loading tools…" muted />
					) : hasTools && shownTools.length === 0 ? (
						<ToolLine name="No tools enabled" muted />
					) : hasTools ? (
						<>
							{searchable && (
								<label className="flex h-9 cursor-text items-center gap-2 border-b border-foreground/15 text-muted-foreground transition-colors focus-within:border-petrol focus-within:text-petrol dark:border-white/20 dark:focus-within:border-panel-terminal dark:focus-within:text-panel-terminal">
									<Search className="size-3.5 shrink-0" />
									<input
										type="search"
										value={query}
										onChange={(event) => {
											setQuery(event.target.value);
										}}
										onKeyDown={(event) => {
											if (event.key === "Escape" && query) {
												event.stopPropagation();
												setQuery("");
											}
										}}
										placeholder={`Search ${shownTools.length} tools`}
										aria-label={`Search ${server.name} tools`}
										className="h-full min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
									/>
									{query && (
										<button
											type="button"
											aria-label="Clear search"
											className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-petrol-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 dark:hover:bg-white/10"
											onClick={() => {
												setQuery("");
											}}
										>
											<X className="size-3.5" />
										</button>
									)}
								</label>
							)}
							{visibleTools.length === 0 ? (
								<ToolLine name={`No tools match “${query.trim()}”`} muted />
							) : (
								// Long lists scroll inside the open source.
								<div className="max-h-96 overflow-y-auto [scrollbar-width:thin]">
									{sections.map((section) => (
										<section key={section.label ?? "tools"}>
											{section.label && (
												<h4 className="pt-3 pb-1.5 text-[12.5px] font-semibold tabular-nums text-muted-foreground">
													{section.label} · {section.tools.length}
												</h4>
											)}
											{section.tools.map((tool) => (
												<AgentMCPTool
													key={tool.name}
													toolName={tool.name}
													toolDescription={tool.description ?? undefined}
													status={statusFor(tool.name)}
													readOnly={readOnly}
													onStatusChange={(status) => {
														handleStatusChange(tool.name, status);
													}}
												/>
											))}
										</section>
									))}
								</div>
							)}
						</>
					) : (
						<ToolLine name="No tools available" muted />
					)}
					{(shownTools.length > 0 || !readOnly) && (
						<ToolSourceActions>
							{shownTools.length > 0 && (
								<button
									type="button"
									className={TOOL_SOURCE_LINK}
									onClick={() => {
										setDetailsOpen(true);
									}}
								>
									See full descriptions
								</button>
							)}
							{!readOnly && (
								<button
									type="button"
									className={TOOL_SOURCE_DANGER}
									onClick={() => {
										onRemove?.();
									}}
								>
									Disable {server.name}
								</button>
							)}
						</ToolSourceActions>
					)}
				</ToolSourceBody>
			)}

			{hasTools && (
				<MCPToolsDialog
					open={detailsOpen}
					onOpenChange={setDetailsOpen}
					server={server}
					tools={shownTools}
					statusFor={statusFor}
				/>
			)}
		</div>
	);
}
