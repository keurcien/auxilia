"use client";

import { AppFrame } from "@mcp-ui/client";
import {
  AppBridge,
  RESOURCE_MIME_TYPE,
  type McpUiHostCapabilities,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import {
  ToolListChangedNotificationSchema,
  type CallToolResult,
  type JSONRPCRequest,
  type ReadResourceResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { useContext, useEffect, useRef, useState } from "react";
import { McpAppToolContext } from "@/lib/mcp-app-tools/registry";

type Props = {
  toolName: string;
  sourceCallId?: string;
  resourceUri: string;
  sandbox: { url: URL };
  hostContext: McpUiHostContext;
  hostCapabilities: McpUiHostCapabilities;
  toolInput?: Record<string, unknown>;
  toolResult?: CallToolResult;
  onReadResource: (params: { uri: string }) => Promise<ReadResourceResult>;
  onCallTool: (params: { name: string; arguments?: Record<string, unknown> }) => Promise<CallToolResult>;
  onOpenLink: (params: { url: string }) => Promise<Record<string, never>>;
  onFallbackRequest: (request: JSONRPCRequest) => Promise<Record<string, unknown>>;
};

function resourceHtml(result: ReadResourceResult): string {
  const resource = result.contents[0];
  if (result.contents.length === 1 && resource?.mimeType === RESOURCE_MIME_TYPE) {
    if ("text" in resource) return resource.text;
    if ("blob" in resource) {
      return new TextDecoder().decode(Uint8Array.from(atob(resource.blob), (c) => c.charCodeAt(0)));
    }
  }
  throw new Error("The MCP server did not return an HTML app resource.");
}

export function McpAppFrame(props: Props) {
  const {
    toolName, sourceCallId, resourceUri, sandbox, hostContext, hostCapabilities,
    toolInput, toolResult, onReadResource,
  } = props;
  const registry = useContext(McpAppToolContext);
  const callbacks = useRef(props);
  const [frame, setFrame] = useState<{
    bridge: AppBridge;
    html: string;
    initialized: () => void;
  }>();
  const [error, setError] = useState<string>();

  useEffect(() => { callbacks.current = props; });

  useEffect(() => {
    const cancel = new AbortController();
    const bridge = new AppBridge(null, { name: "auxilia", version: "1.0.0" }, hostCapabilities);
    bridge.oncalltool = (params) => callbacks.current.onCallTool(params);
    bridge.onreadresource = (params) => callbacks.current.onReadResource(params);
    bridge.onopenlink = (params) => callbacks.current.onOpenLink(params);
    bridge.fallbackRequestHandler = (request) => callbacks.current.onFallbackRequest(request);

    const app = registry?.mount(toolName, sourceCallId, (name, args, signal) =>
      bridge.callTool({ name, arguments: args }, { signal, timeout: 20_000 }),
    );
    let revision = 0;
    async function refreshTools() {
      if (!app || cancel.signal.aborted || !bridge.getAppCapabilities()?.tools) return;
      const current = ++revision;
      app.update([]);
      try {
        const tools: Tool[] = [];
        let cursor: string | undefined;
        for (let pageNumber = 0; pageNumber < 4; pageNumber++) {
          const page = await bridge.listTools(
            cursor ? { cursor } : {},
            { signal: cancel.signal, timeout: 5_000 },
          );
          tools.push(...page.tools.slice(0, 24 - tools.length));
          if (cursor === page.nextCursor) break;
          cursor = page.nextCursor;
          if (!cursor || tools.length >= 24 || current !== revision) break;
        }
        if (!cancel.signal.aborted && current === revision) app.update(tools);
      } catch {
        // The catalogue is optional. Leave the app running if discovery fails.
      }
    }

    bridge.setNotificationHandler(ToolListChangedNotificationSchema, () => {
      void refreshTools();
    });
    setFrame(undefined);
    setError(undefined);
    void onReadResource({ uri: resourceUri })
      .then(resourceHtml)
      .then((html) => {
        if (!cancel.signal.aborted) {
          bridge.setHostContext(callbacks.current.hostContext);
          setFrame({ bridge, html, initialized: () => { void refreshTools(); } });
        }
      })
      .catch((cause: unknown) => {
        if (!cancel.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load the MCP app.");
      });

    return () => {
      cancel.abort();
      app?.close();
      void bridge.close().catch(() => undefined);
    };
  }, [hostCapabilities, onReadResource, registry, resourceUri, sourceCallId, toolName]);

  useEffect(() => { frame?.bridge.setHostContext(hostContext); }, [frame, hostContext]);

  if (error) return <p role="alert" className="p-3 text-sm text-destructive">{error}</p>;
  if (!frame) return null;
  return (
    <AppFrame
      html={frame.html}
      sandbox={sandbox}
      appBridge={frame.bridge}
      onInitialized={frame.initialized}
      toolInput={toolInput}
      toolResult={toolResult}
    />
  );
}
