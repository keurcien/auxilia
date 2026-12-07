import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { McpAppToolContext, McpAppToolRegistry } from "@/lib/mcp-app-tools/registry";
import { McpAppFrame } from "./mcp-app-frame";

const fake = vi.hoisted(() => ({
  listed: vi.fn(),
  called: vi.fn(),
  handlers: { listChanged: () => {} },
}));

vi.mock("@modelcontextprotocol/ext-apps/app-bridge", () => ({
  RESOURCE_MIME_TYPE: "text/html;profile=mcp-app",
  AppBridge: class {
    getAppCapabilities() { return { tools: { listChanged: true } }; }
    listTools = fake.listed;
    callTool = fake.called;
    setHostContext() {}
    setNotificationHandler(_schema: unknown, handler: () => void) {
      fake.handlers.listChanged = handler;
    }
    async close() {}
  },
}));

vi.mock("@mcp-ui/client", async () => {
  const { useEffect } = await import("react");
  return {
    AppFrame({ onInitialized }: { onInitialized: () => void }) {
      useEffect(onInitialized, [onInitialized]);
      return <div>Guest frame</div>;
    },
  };
});

describe("MCP AppFrame", () => {
  it("discovers, calls and refreshes tools through the guest bridge", async () => {
    const registry = new McpAppToolRegistry("thread");
    const tool = { name: "read_period", inputSchema: { type: "object" } };
    fake.listed.mockResolvedValue({ tools: [tool] });
    fake.called.mockResolvedValue({ content: [], structuredContent: { days: 30 } });
    const mounted = render(
      <McpAppToolContext.Provider value={registry}>
        <McpAppFrame
          toolName="sales"
          resourceUri="ui://sales"
          sandbox={{ url: new URL("https://example.test/sandbox.html") }}
          hostContext={{ theme: "light" }}
          hostCapabilities={{}}
          onReadResource={async () => ({ contents: [
            { uri: "ui://sales", text: "<p>Chart</p>", mimeType: "text/html;profile=mcp-app" },
          ] })}
          onCallTool={vi.fn()}
          onOpenLink={vi.fn()}
          onFallbackRequest={vi.fn()}
        />
      </McpAppToolContext.Provider>,
    );
    await waitFor(() => expect(registry.config()).toBeDefined());
    const [listed] = registry.config()!.configurable.mcp_app_tools.tools;
    const signal = new AbortController().signal;
    expect(await registry.call(listed.app_id, listed.name, {}, signal)).toEqual({
      content: [], structuredContent: { days: 30 },
    });
    expect(fake.called).toHaveBeenCalledWith(
      { name: "read_period", arguments: {} }, { signal, timeout: 20_000 },
    );

    fake.listed.mockResolvedValue({ tools: [{ ...tool, name: "set_period" }] });
    fake.handlers.listChanged();
    await waitFor(() => expect(registry.config()?.configurable.mcp_app_tools.tools[0].name).toBe("set_period"));
    mounted.unmount();
    expect(registry.config()).toBeUndefined();
  });
});
