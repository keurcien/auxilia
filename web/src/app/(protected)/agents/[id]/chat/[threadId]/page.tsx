"use client";

import { ArtifactWorkspace, ArtifactsButton } from "@/components/artifacts/workspace";
import { ChatHeaderActions } from "@/components/layout/chat-header";
import { RAIL_ACTION } from "@/components/editor/document-page";
import { cn } from "@/lib/utils";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { isHumanMessage } from "@langchain/core/messages";
import { useStickToBottomContext } from "use-stick-to-bottom";
import { McpAppToolContext, McpAppToolRegistry } from "@/lib/mcp-app-tools/registry";
import { McpAppToolRequests } from "@/lib/mcp-app-tools/requests";
import {
  Conversation,
  ConversationContent,
  ConversationFade,
  ConversationPin,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Button } from "@/components/ui/button";
import ChatPromptInput from "../components/prompt-input";
import { ComposerTransition } from "@/components/ui/shared-transitions";
import { AlertTriangle, ArchiveIcon, CircleSlash, ServerCrash, ShieldCheck } from "lucide-react";
import { useParams } from "next/navigation";
import { useAgentsStore } from "@/stores/agents-store";
import { canConfigureAgent } from "@/types/agents";
import { useAgentReadiness } from "@/hooks/use-agent-readiness";
import { useChatHeaderStore } from "@/stores/chat-header-store";
import { chatHeaderFromThread, useThreadSession } from "@/lib/thread-session";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getThreadCost } from "@/lib/api/resources/thread-costs";
import { ConversationBody, QueuedTurns } from "./conversation-body";
import { isElicitation } from "@/lib/transcript";
import { afterRevealsSettle } from "@/hooks/use-word-reveal";

/**
 * The chat page renders one thread session. Run state, HITL, hydration and
 * the failed-run error all come from `useThreadSession`; this file owns only
 * what is visual — the banners, the composer and the header sync.
 */
/** Turns the header's rails to glass once the conversation has scrolled under
 * them, and back at the top (see ChatHeader). */
const DockHeaderOnScroll = () => {
  const { scrollRef } = useStickToBottomContext();
  const setDocked = useChatHeaderStore((state) => state.setDocked);
  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const update = () => {
      setDocked(scroll.scrollTop > 4);
    };
    update();
    scroll.addEventListener("scroll", update, { passive: true });
    return () => {
      scroll.removeEventListener("scroll", update);
      setDocked(false);
    };
  }, [scrollRef, setDocked]);
  return null;
};

const ChatPage = () => {
  const params = useParams();
  const agentId = params.id as string;
  const threadId = params.threadId as string;
  const appTools = useMemo(() => new McpAppToolRegistry(threadId), [threadId]);

  const { meta, openError, run, transcript, hitl, queue, actions } = useThreadSession({
    threadId,
    agentId,
    appTools,
    onStaleInterrupt: () => {
      window.location.reload();
    },
    onCompleted: () => {
      // Chime when the answer has finished appearing, not when the stream
      // ends — the word reveal runs a little behind it.
      afterRevealsSettle(() => {
        const audio = new Audio("/success.mp3");
        audio.play().catch(() => {});
      });
    },
  });
  const thread = meta.thread;
  const userTurns = useMemo(
    () => transcript.messages.filter((m) => isHumanMessage(m)).length,
    [transcript.messages],
  );

  const canConfigure = useAgentsStore((s) =>
    canConfigureAgent(
      s.agents.find((a) => a.id === agentId)?.currentUserPermission,
    ),
  );
  const {
    ready: agentReady,
    status: agentStatus,
    detail: agentStatusDetail,
    acceptsFiles,
    disconnectedMcpServers,
    refetch: refetchReady,
  } = useAgentReadiness(meta.agentArchived ? undefined : agentId);
  // Two ways the sandbox can be down: readiness said so when the page opened,
  // or a command 409'd mid-session after the provider fell over. One notice
  // either way, cleared by "Check again".
  const sandboxDown =
    meta.sandboxUnavailable ??
    (agentStatus === "sandbox_unavailable"
      ? (agentStatusDetail ?? "This agent's sandbox is not available right now.")
      : null);

  const { setCurrentChat, clearCurrentChat, setCost } = useChatHeaderStore();
  useEffect(() => {
    if (thread) setCurrentChat(chatHeaderFromThread(thread));
  }, [thread, setCurrentChat]);
  useEffect(() => clearCurrentChat, [clearCurrentChat]);
  // The header is global: drop the previous thread's cost right away, even
  // when this thread's run is still going and the fetch below waits for it.
  useEffect(() => {
    setCost(null);
  }, [threadId, setCost]);
  // Re-read the checkpoint cost on open and each time a run settles.
  useEffect(() => {
    if (run.isLoading) return;
    let stale = false;
    getThreadCost(threadId).then(
      (cost) => {
        if (!stale) setCost(cost);
      },
      () => {
        if (!stale) setCost(null);
      },
    );
    return () => {
      stale = true;
    };
  }, [threadId, run.isLoading, setCost]);

  // The composer floats over the conversation (the text scrolls behind its
  // frosted card); its height pads the transcript so the last message still
  // clears it, and lifts the scroll button above it.
  const footRef = useRef<HTMLDivElement>(null);
  const [footHeight, setFootHeight] = useState(0);
  useEffect(() => {
    const foot = footRef.current;
    if (!foot) return;
    const observer = new ResizeObserver(() => {
      setFootHeight(foot.offsetHeight);
    });
    observer.observe(foot);
    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <McpAppToolContext.Provider value={appTools}>
    <ArtifactWorkspace key={threadId} threadId={threadId} running={run.isLoading} editable={meta.status === "ready" && meta.viewerRole !== "admin" && !meta.agentArchived} refreshKey={JSON.stringify(transcript.toolCalls.map(tc => [tc.id, tc.status]))} order={transcript.toolCalls.map(tc => tc.callId ?? tc.id)}>
      <ChatHeaderActions>
        {/* A text action like the pages' (Edit, Save…): ink words, underlined
            on hover and while the list is open. */}
        <ArtifactsButton className={cn(RAIL_ACTION, "font-medium text-foreground aria-pressed:underline [&>svg]:size-3.5")} />
      </ChatHeaderActions>
    <div
      className="h-full flex flex-col w-full overflow-hidden"
      style={{ "--composer-h": `${footHeight}px` } as CSSProperties}
    >
      <div className="h-full relative flex flex-1 flex-col min-h-0 w-full">
        <Conversation className="conversation-edges">
          <ConversationContent className="max-w-4xl mx-auto w-full lg:px-10 sm:px-6 px-2 pt-[calc(var(--chat-header-h)+12px)] pb-[calc(var(--composer-h)+16px)]">
            <ConversationBody
              messages={transcript.messages}
              toolCalls={transcript.toolCalls}
              subagents={transcript.subagents}
              stream={transcript.stream}
              supervisorTodos={transcript.todos}
              isLoading={run.isLoading}
              isInterrupted={run.status === "interrupted"}
              hitlToolNames={hitl.hitlToolNames}
              decisions={hitl.decisions}
              recordDecision={hitl.recordDecision}
              nestedInterrupts={hitl.nestedInterrupts}
              elicitation={isElicitation(hitl.interrupt?.value) ? hitl.interrupt : null}
              respond={actions.respond}
              modelUnavailable={!meta.modelAvailable}
              onRegenerate={actions.regenerate}
              error={run.error}
              rehydratedError={run.rehydratedError}
            />
          </ConversationContent>
          <ConversationPin turns={userTurns} running={run.isLoading} />
          <ConversationFade />
          <DockHeaderOnScroll />
          <ConversationScrollButton className="bottom-[calc(var(--composer-h)+8px)]" />
        </Conversation>
      <div
        ref={footRef}
        // Clicks pass through the foot's empty margins to the text behind;
        // only the composer, queue and banners take them.
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 [&>*>*]:pointer-events-auto"
      >
        <McpAppToolRequests key={threadId} registry={appTools} enabled={run.isLoading && meta.viewerRole !== "admin"} />
        {queue.messages.length > 0 && (
          // Above the composer, not in the thread: a growing answer would keep
          // moving the buttons away from the cursor. Outside the composer's
          // branches, so a banner replacing it (e.g. a sandbox outage) still
          // leaves the queue visible and discardable.
          <div className="w-full max-w-4xl mx-auto lg:px-10 sm:px-6 px-3 pt-3 flex flex-col gap-3">
            <QueuedTurns queue={queue} />
          </div>
        )}
        {meta.status === "error" ? (
          <div className="w-full max-w-4xl mx-auto lg:px-10 sm:px-6 px-3 py-6">
            <div className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 backdrop-blur-xl px-4 py-3">
              <AlertTriangle className="size-5 shrink-0 text-destructive" />
              <p className="flex-1 text-sm text-destructive">
                {getApiErrorMessage(openError, "This conversation could not be loaded.")}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 cursor-pointer"
                onClick={actions.reopen}
              >
                Retry
              </Button>
            </div>
          </div>
        ) : meta.viewerRole === "admin" ? (
          <div className="w-full max-w-4xl mx-auto lg:px-10 sm:px-6 px-3 py-6">
            <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 backdrop-blur-xl px-4 py-3">
              <ShieldCheck className="size-5 shrink-0 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                Viewing as admin — this thread belongs to another user and is
                read-only.
              </p>
            </div>
          </div>
        ) : meta.agentArchived ? (
          <div className="w-full max-w-4xl mx-auto lg:px-10 sm:px-6 px-3 py-6">
            <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 backdrop-blur-xl px-4 py-3">
              <ArchiveIcon className="size-5 shrink-0 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                The agent linked to this conversation has been archived. This
                thread is preserved as read-only so you can still review your
                past messages.
              </p>
            </div>
          </div>
        ) : !meta.modelAvailable ? (
          <div className="w-full max-w-4xl mx-auto lg:px-10 sm:px-6 px-3 py-6">
            <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 backdrop-blur-xl px-4 py-3">
              <CircleSlash className="size-5 shrink-0 text-muted-foreground" />
              <p className="flex-1 text-sm text-muted-foreground">
                The model used by this conversation
                {thread?.modelId ? ` (${thread.modelId})` : ""} is no longer
                available in this workspace. Ask a workspace admin to restore
                it, or start a new conversation.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 cursor-pointer"
                onClick={() => {
                  void actions.recheckModel();
                }}
              >
                Check again
              </Button>
            </div>
          </div>
        ) : sandboxDown ? (
          <div className="w-full max-w-4xl mx-auto lg:px-10 sm:px-6 px-3 py-6">
            <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 backdrop-blur-xl px-4 py-3">
              <ServerCrash className="size-5 shrink-0 text-muted-foreground" />
              <p className="flex-1 text-sm text-muted-foreground">
                {sandboxDown} Try again in a moment, or ask a workspace admin.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 cursor-pointer"
                onClick={() => {
                  actions.recheckSandbox();
                  refetchReady();
                }}
              >
                Check again
              </Button>
            </div>
          </div>
        ) : agentStatus === "not_configured" ? (
          <div className="w-full max-w-4xl mx-auto lg:px-10 sm:px-6 px-3 py-4">
            <div className="w-full flex items-center justify-center border border-destructive/30 bg-destructive/10 backdrop-blur-xl rounded-lg px-4 py-8">
              <p className="text-md text-center text-destructive">
                {canConfigure
                  ? "This agent's MCP tools aren't configured yet. Configure them in the agent's settings."
                  : "Agent is not configured yet. Contact agent owner to configure it first."}
              </p>
            </div>
          </div>
        ) : (
          <div className="w-full max-w-4xl mx-auto lg:px-10 sm:px-6 px-3 py-4">
            <ComposerTransition>
              <ChatPromptInput
                // Metadata still loading (first open, or a Retry in flight):
                // shown but blocked, so nothing is sent alongside a parked
                // message. Rendered from the first frame so the composer
                // never pops in, and its view transition finds its pair.
                blocked={meta.status !== "ready"}
                onSubmit={actions.send}
                queueFull={queue.full}
                status={run.isLoading ? "streaming" : "ready"}
                className="w-full"
                stop={actions.stop}
                selectedModel={thread?.modelId ?? undefined}
                readOnlyModel={true}
                selectedEffort={thread?.reasoningEffort ?? null}
                agentReady={agentReady}
                acceptsFiles={acceptsFiles}
                disconnectedServers={disconnectedMcpServers}
                onAllConnected={refetchReady}
              />
            </ComposerTransition>
          </div>
        )}
      </div>
      </div>
    </div>
    </ArtifactWorkspace>
    </McpAppToolContext.Provider>
  );
};

export default ChatPage;
