"use client";

import { createContext } from "react";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";

type App = {
  title: string;
  sourceCallId: string | undefined;
  tools: Tool[];
  invoke: (name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<CallToolResult>;
};

export class McpAppToolRegistry {
  constructor(readonly threadId: string) {}

  private apps = new Map<string, App>();
  private session: string | undefined;

  get sessionId() {
    return this.session;
  }

  mount(title: string, sourceCallId: string | undefined, invoke: App["invoke"]) {
    const id = crypto.randomUUID();
    const app: App = { title, sourceCallId, tools: [], invoke };
    this.apps.set(id, app);
    return {
      update: (tools: Tool[]) => { app.tools = tools; },
      close: () => { this.apps.delete(id); },
    };
  }

  config() {
    const tools = Array.from(this.apps).reverse().flatMap(([app_id, app]) =>
      app.tools.map((tool) => ({
        app_id,
        app_title: app.title.slice(0, 160),
        source_call_id: app.sourceCallId?.slice(0, 160),
        name: tool.name,
        description: tool.description?.slice(0, 2000),
        input_schema: tool.inputSchema,
      })),
    ).filter((tool) => tool.name.length > 0 && tool.name.length <= 128).slice(0, 24);
    while (tools.length && JSON.stringify(tools).length > 50_000) tools.pop();
    if (!tools.length) return undefined;
    this.session ??= crypto.randomUUID();
    return { configurable: { mcp_app_tools: { session_id: this.session, tools } } };
  }

  async call(appId: string, name: string, args: Record<string, unknown>, signal: AbortSignal) {
    const app = this.apps.get(appId);
    if (!app || !app.tools.some((tool) => tool.name === name)) {
      throw new Error("This app or tool is no longer available. Open the app and try again.");
    }
    return app.invoke(name, args, signal);
  }
}

export const McpAppToolContext = createContext<McpAppToolRegistry | null>(null);
