import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as api from "@/lib/api/resources/mcp-apps";
import { McpAppToolRegistry } from "./registry";
import { McpAppToolRequests } from "./requests";

vi.mock("@/lib/api/resources/mcp-apps");

describe("app tool requests", () => {
  it.each(["Allow", "Decline"])("settles a request after the user chooses %s", async (button) => {
    const registry = new McpAppToolRegistry("thread");
    const result = { content: [], structuredContent: { period: 30 } };
    const call = vi.fn().mockResolvedValue(result);
    registry.mount("Sales", "source", call).update([
      { name: "set_period", inputSchema: { type: "object" } },
    ]);
    const { session_id, tools: [tool] } = registry.config()!.configurable.mcp_app_tools;
    vi.mocked(api.listAppToolCalls).mockResolvedValueOnce([{
      id: "request",
      app_id: tool.app_id,
      app_title: tool.app_title,
      name: tool.name,
      arguments: { period: 30 },
    }]);
    const reply = vi.mocked(api.replyToAppToolCall);
    reply.mockReset().mockResolvedValue(true);
    render(<McpAppToolRequests registry={registry} enabled />);

    const action = await screen.findByRole("button", { name: button });
    expect(call).not.toHaveBeenCalled();
    fireEvent.click(action);

    await waitFor(() => expect(reply).toHaveBeenCalledTimes(2));
    const claimId = reply.mock.calls[0][3];
    expect(reply).toHaveBeenNthCalledWith(1, "thread", session_id, "request", claimId, undefined);
    expect(reply).toHaveBeenNthCalledWith(
      2, "thread", session_id, "request", claimId,
      button === "Allow" ? { result } : { error: "The user declined to run this app tool." },
    );
    expect(call).toHaveBeenCalledTimes(button === "Allow" ? 1 : 0);
  });
});
