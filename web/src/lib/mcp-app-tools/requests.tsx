"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  listAppToolCalls, replyToAppToolCall, type AppToolReply, type AppToolRequest,
} from "@/lib/api/resources/mcp-apps";
import type { McpAppToolRegistry } from "./registry";

export function McpAppToolRequests({
  registry, enabled,
}: { registry: McpAppToolRegistry; enabled: boolean }) {
  const threadId = registry.threadId;
  const sessionId = registry.sessionId;
  const [pending, setPending] = useState<AppToolRequest[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const active = enabled && sessionId;

  useEffect(() => {
    if (!active) return;
    const pollingSession = active;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const requests = await listAppToolCalls(threadId, pollingSession, controller.signal);
        if (!controller.signal.aborted) setPending(requests);
      } catch {
        // A transient connection failure is retried while the run is active.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 800);
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, threadId]);

  if (!active || (!pending.length && !busy)) return null;

  async function answer(request: AppToolRequest, approve: boolean) {
    if (!active || busy) return;
    setBusy(request.id);
    const claimId = crypto.randomUUID();
    const post = (reply?: AppToolReply) =>
      replyToAppToolCall(threadId, active, request.id, claimId, reply);
    try {
      if (!await post()) return;
      if (!approve) {
        await post({ error: "The user declined to run this app tool." });
        return;
      }
      let reply: AppToolReply;
      try {
        const result = await registry.call(
          request.app_id, request.name, request.arguments, AbortSignal.timeout(20_000),
        );
        reply = JSON.stringify(result).length <= 50_000
          ? { result }
          : { error: "The app tool result is too large." };
      } catch (cause) {
        reply = { error: (cause instanceof Error ? cause.message : "The app tool failed.").slice(0, 500) };
      }
      await post(reply);
    } catch {
      // The server times out if the reply cannot get back to the run.
    } finally {
      setPending((items) => items.filter((item) => item.id !== request.id));
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-2 px-3 py-2" aria-live="polite">
      {busy && <p className="w-fit rounded-lg bg-background/80 px-3 py-1 text-sm text-muted-foreground backdrop-blur-xl">Waiting for the app tool…</p>}
      {pending.map((request) => (
        <section key={request.id} className="rounded-lg border border-border bg-background/80 p-3 text-sm backdrop-blur-xl">
          <p>Allow <strong>{request.name}</strong> in <strong>{request.app_title}</strong>?</p>
          <details className="my-2">
            <summary className="cursor-pointer">Arguments</summary>
            <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(request.arguments, null, 2)}</pre>
          </details>
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={() => void answer(request, true)} disabled={busy !== null}>Allow</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void answer(request, false)} disabled={busy !== null}>Decline</Button>
          </div>
        </section>
      ))}
    </div>
  );
}
