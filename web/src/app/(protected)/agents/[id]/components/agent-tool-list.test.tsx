/**
 * Tool-map persistence: the runtime EXCLUDES any tool missing from the saved
 * map (backend toolset.py), so the editor must keep the map complete:
 *
 *  - edit mode: fetched tools are MERGE-seeded into the draft (new tools
 *    added as disabled, curated statuses preserved, stale keys dropped),
 *    making the form dirty so Save persists them;
 *  - read mode: a successful OAuth connect persists server-side via
 *    POST sync-tools (there is no draft to save after the editor flips back
 *    to read mode on Save).
 */
import { useMemo, useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import * as sandboxesApi from "@/lib/api/resources/sandboxes";
import type { MCPServer } from "@/types/mcp-servers";
import type { ToolStatus } from "@/types/agents";
import AgentToolList from "./agent-tool-list";
import {
	AgentFormState,
	AgentMCPServerForm,
	defaultAgentForm,
	isFormDirty,
	toPayload,
} from "../../lib/agent-form";

vi.mock("@/lib/api/resources/mcp-servers", () => ({
	listMcpServers: vi.fn(),
	listMcpServerTools: vi.fn(),
	isMcpServerConnected: vi.fn(),
	syncAgentMcpServerTools: vi.fn(),
}));
vi.mock("@/lib/api/resources/sandboxes", () => ({
	listSandboxes: vi.fn(),
}));

vi.mock("next/image", () => ({
	default: ({ alt, ...props }: React.ImgHTMLAttributes<HTMLImageElement>) => (
		// eslint-disable-next-line @next/next/no-img-element
		<img alt={alt ?? ""} {...props} />
	),
}));

vi.mock("./add-agent-tool-dialog", () => ({ default: () => null }));

vi.mock("@/components/ai-elements/chain-of-thought", () => ({
	humanizeToolName: (name: string) => name,
}));

const AGENT_ID = "agent-1";

const SERVER: MCPServer = {
	id: "server-1",
	name: "Notion",
	url: "https://notion.example.com/mcp",
	authType: "oauth2",
	createdAt: "2026-08-01T00:00:00Z",
	updatedAt: "2026-08-01T00:00:00Z",
};

/** Minimal stand-in for AgentEditor's form state + save wiring. */
function Harness({
	initialServers,
	readOnly,
	canEdit,
	onBindingPersisted,
}: {
	initialServers: AgentMCPServerForm[];
	readOnly: boolean;
	canEdit?: boolean;
	onBindingPersisted?: (
		serverId: string,
		tools: Record<string, ToolStatus>,
	) => void;
}) {
	const initialForm = useMemo<AgentFormState>(
		() => ({ ...defaultAgentForm(), name: "a", mcpServers: initialServers }),
		[initialServers],
	);
	const [form, setForm] = useState(initialForm);
	return (
		<>
			<AgentToolList
				agentId={AGENT_ID}
				readOnly={readOnly}
				canEdit={canEdit}
				mcpServers={form.mcpServers}
				sandboxes={form.sandboxes}
				onMcpServersChange={(update) => {
					setForm((prev) => ({
						...prev,
						mcpServers: update(prev.mcpServers),
					}));
				}}
				onBindingPersisted={onBindingPersisted}
			/>
			<output data-testid="dirty">
				{String(!readOnly && isFormDirty(form, initialForm))}
			</output>
			<output data-testid="payload">
				{JSON.stringify(toPayload(form).mcpServers)}
			</output>
		</>
	);
}

function mockApi({
	connected,
	tools,
}: {
	connected: boolean;
	tools: { name: string }[];
}) {
	vi.mocked(mcpServersApi.listMcpServers).mockResolvedValue([SERVER]);
	vi.mocked(sandboxesApi.listSandboxes).mockResolvedValue([]);
	vi.mocked(mcpServersApi.isMcpServerConnected).mockResolvedValue(connected);
	vi.mocked(mcpServersApi.listMcpServerTools).mockResolvedValue({
		status: "ok",
		tools,
	});
}

async function expandServerCard() {
	// The whole server row opens it; its accessible name starts with the
	// server's name.
	const expand = await screen.findByRole("button", { name: /^Notion/ });
	fireEvent.click(expand);
}

function payload() {
	return screen.getByTestId("payload").textContent ?? "";
}

describe("agent tool map persistence", () => {
	beforeEach(() => {
		vi.resetAllMocks();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("edit mode, never-synced binding: seed fills the draft so Save persists the full map", async () => {
		mockApi({ connected: true, tools: [{ name: "search" }] });
		render(
			<Harness
				readOnly={false}
				initialServers={[{ mcpServerId: SERVER.id, tools: null }]}
			/>,
		);

		await waitFor(() => {
			expect(payload()).toContain('"search":"disabled"');
		});
		expect(screen.getByTestId("dirty").textContent).toBe("true");
	});

	it("edit mode, server gained a tool: merge-seed adds it, preserves curated statuses, drops stale keys, and dirties the form", async () => {
		mockApi({
			connected: true,
			tools: [{ name: "search" }, { name: "create_page" }],
		});
		render(
			<Harness
				readOnly={false}
				initialServers={[
					{
						mcpServerId: SERVER.id,
						tools: {
							search: "needs_approval",
							removed_tool: "disabled",
						},
					},
				]}
			/>,
		);

		await waitFor(() => {
			expect(payload()).toContain('"create_page":"disabled"');
		});
		// Curated status preserved, vanished tool dropped.
		expect(payload()).toContain('"search":"needs_approval"');
		expect(payload()).not.toContain("removed_tool");
		// The form is dirty — Save is enabled and the UNSAVED chip shows.
		expect(screen.getByTestId("dirty").textContent).toBe("true");
	});

	it("edit mode, map already current: fetch does not dirty the form", async () => {
		mockApi({ connected: true, tools: [{ name: "search" }] });
		render(
			<Harness
				readOnly={false}
				initialServers={[
					{ mcpServerId: SERVER.id, tools: { search: "needs_approval" } },
				]}
			/>,
		);

		await expandServerCard();
		await screen.findByText("search");
		expect(screen.getByTestId("dirty").textContent).toBe("false");
	});

	it("read mode: OAuth connect persists the map via sync-tools and reports it upward", async () => {
		vi.useFakeTimers();
		let connected = false;
		vi.mocked(mcpServersApi.listMcpServers).mockResolvedValue([SERVER]);
		vi.mocked(sandboxesApi.listSandboxes).mockResolvedValue([]);
		vi.mocked(mcpServersApi.isMcpServerConnected).mockImplementation(() =>
			Promise.resolve(connected),
		);
		// A 200 either way: the tools, or the URL to authorize at.
		vi.mocked(mcpServersApi.listMcpServerTools).mockImplementation(() =>
			Promise.resolve(
				connected
					? { status: "ok", tools: [{ name: "search" }] }
					: { status: "auth_required", authUrl: "https://oauth.example.com" },
			),
		);
		vi.mocked(mcpServersApi.syncAgentMcpServerTools).mockResolvedValue({
			agentId: AGENT_ID,
			mcpServerId: SERVER.id,
			tools: { search: "always_allow" },
		});
		const openSpy = vi
			.spyOn(window, "open")
			.mockReturnValue(null as unknown as Window);
		const persisted = vi.fn();

		render(
			<Harness
				readOnly
				initialServers={[{ mcpServerId: SERVER.id, tools: null }]}
				onBindingPersisted={persisted}
			/>,
		);

		// A not-connected server offers Connect in its row, in read mode too.
		const connect = await vi.waitFor(() => {
			const button = screen.queryByRole("button", { name: "Connect" });
			if (!button) throw new Error("Connect not rendered yet");
			return button;
		});
		fireEvent.click(connect);
		await vi.waitFor(() => {
			expect(openSpy).toHaveBeenCalledWith(
				"https://oauth.example.com",
				"_blank",
				"width=600,height=700",
			);
		});

		// User consents in the popup; the next poll tick finds the connection.
		connected = true;
		await vi.advanceTimersByTimeAsync(2000);

		expect(mcpServersApi.syncAgentMcpServerTools).toHaveBeenCalledWith(
			AGENT_ID,
			SERVER.id,
		);
		expect(persisted).toHaveBeenCalledWith(SERVER.id, {
			search: "always_allow",
		});
	});

	it("read mode: a never-synced binding self-heals on view via sync-tools", async () => {
		mockApi({ connected: true, tools: [{ name: "search" }] });
		vi.mocked(mcpServersApi.syncAgentMcpServerTools).mockResolvedValue({
			agentId: AGENT_ID,
			mcpServerId: SERVER.id,
			tools: { search: "always_allow" },
		});
		const persisted = vi.fn();
		render(
			<Harness
				readOnly
				initialServers={[{ mcpServerId: SERVER.id, tools: null }]}
				onBindingPersisted={persisted}
			/>,
		);

		await waitFor(() => {
			expect(mcpServersApi.syncAgentMcpServerTools).toHaveBeenCalledWith(
				AGENT_ID,
				SERVER.id,
			);
		});
		expect(persisted).toHaveBeenCalledWith(SERVER.id, {
			search: "always_allow",
		});
	});

	it("read mode: a viewer who cannot edit the agent never calls sync-tools", async () => {
		// sync-tools writes the agent's tool map, and the API gates it at
		// editor — a member viewing the page would only get a 403.
		mockApi({ connected: true, tools: [{ name: "search" }] });
		render(
			<Harness
				readOnly
				canEdit={false}
				initialServers={[{ mcpServerId: SERVER.id, tools: null }]}
			/>,
		);

		await waitFor(() => {
			expect(mcpServersApi.listMcpServerTools).toHaveBeenCalledWith(SERVER.id);
		});
		expect(mcpServersApi.syncAgentMcpServerTools).not.toHaveBeenCalled();
	});

	it("read mode: a stale map (server gained a tool, no OAuth involved) self-heals on view", async () => {
		mockApi({
			connected: true,
			tools: [{ name: "search" }, { name: "create_page" }],
		});
		vi.mocked(mcpServersApi.syncAgentMcpServerTools).mockResolvedValue({
			agentId: AGENT_ID,
			mcpServerId: SERVER.id,
			tools: { search: "needs_approval", create_page: "always_allow" },
		});
		const persisted = vi.fn();
		render(
			<Harness
				readOnly
				initialServers={[
					{ mcpServerId: SERVER.id, tools: { search: "needs_approval" } },
				]}
				onBindingPersisted={persisted}
			/>,
		);

		await waitFor(() => {
			expect(mcpServersApi.syncAgentMcpServerTools).toHaveBeenCalledWith(
				AGENT_ID,
				SERVER.id,
			);
		});
		expect(persisted).toHaveBeenCalledWith(SERVER.id, {
			search: "needs_approval",
			create_page: "always_allow",
		});
	});

	it("read mode: an up-to-date map never writes on view", async () => {
		mockApi({ connected: true, tools: [{ name: "search" }] });
		render(
			<Harness
				readOnly
				initialServers={[
					{ mcpServerId: SERVER.id, tools: { search: "needs_approval" } },
				]}
			/>,
		);

		await expandServerCard();
		await screen.findByText("search");
		expect(mcpServersApi.syncAgentMcpServerTools).not.toHaveBeenCalled();
	});

	it("read mode lists only the tools the agent can call", async () => {
		mockApi({
			connected: true,
			tools: [{ name: "search" }, { name: "fetch" }, { name: "create_page" }],
		});
		render(
			<Harness
				readOnly
				initialServers={[
					{
						mcpServerId: SERVER.id,
						tools: {
							search: "always_allow",
							fetch: "needs_approval",
							create_page: "disabled",
						},
					},
				]}
			/>,
		);

		expect(await screen.findByText("2 tools · 1 need approval")).toBeInTheDocument();
		await expandServerCard();
		await screen.findByText("search");
		expect(screen.getByText("fetch")).toBeInTheDocument();
		expect(screen.queryByText("create_page")).not.toBeInTheDocument();
	});

	it("summarises a connected server's tools, and says when it is not connected", async () => {
		mockApi({ connected: true, tools: [{ name: "search" }] });
		const { unmount } = render(
			<Harness
				readOnly
				initialServers={[{ mcpServerId: SERVER.id, tools: null }]}
			/>,
		);
		// The single rendered row holds the summary — no scoping needed.
		await waitFor(() => {
			expect(screen.getByText("No tools enabled")).toBeInTheDocument();
		});
		unmount();

		mockApi({ connected: false, tools: [] });
		render(
			<Harness
				readOnly
				initialServers={[{ mcpServerId: SERVER.id, tools: null }]}
			/>,
		);
		expect(await screen.findByText("Not connected")).toBeInTheDocument();
	});
});
