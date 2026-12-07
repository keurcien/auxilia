import { describe, expect, it, vi } from "vitest";
import { McpAppToolRegistry } from "./registry";

const tool = { name: "set_period", inputSchema: { type: "object" as const } };

describe("MCP app tools", () => {
  it("routes identical names to the right mounted app and drops closed apps", async () => {
    const registry = new McpAppToolRegistry("thread");
    const first = vi.fn().mockResolvedValue({ content: [] });
    const second = vi.fn().mockResolvedValue({ content: [] });
    const a = registry.mount("Dashboard", "source-a", first);
    const b = registry.mount("Dashboard", "source-b", second);
    a.update([tool]);
    b.update([tool]);
    const catalog = registry.config()!.configurable.mcp_app_tools;
    const target = catalog.tools[0];
    expect(target.source_call_id).toBe("source-b");
    const signal = new AbortController().signal;
    await registry.call(target.app_id, tool.name, { period: 30 }, signal);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(tool.name, { period: 30 }, signal);

    b.update([]);
    await expect(registry.call(target.app_id, tool.name, {}, signal)).rejects.toThrow("no longer available");
    a.close();
    b.close();
    expect(registry.config()).toBeUndefined();
  });
});
