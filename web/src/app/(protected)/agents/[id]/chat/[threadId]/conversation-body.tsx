"use client";

import { Fragment, memo, useCallback, useMemo, useState } from "react";
import Image from "next/image";
import type { BaseMessage } from "@langchain/core/messages";
import {
  isAIMessage,
  isHumanMessage,
  isToolMessage,
} from "@langchain/core/messages";
import type { AnyStream, SubagentDiscoverySnapshot } from "@langchain/react";
import type { Interrupt } from "@langchain/langgraph-sdk";
import {
  CopyIcon,
  RefreshCcwIcon,
  XIcon,
} from "lucide-react";
import { FileIcon } from "@/components/artifacts/file-type-icon";
import type { ThreadSession } from "@/lib/thread-session";
import {
  Message,
  MessageAction,
  MessageActions,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import { REVEAL_REHYPE_PLUGINS } from "@/components/ai-elements/reveal-words";
import { useWordReveal } from "@/hooks/use-word-reveal";
import {
  ChainOfThought,
  ChainReasoningStep,
  ChainThinking,
} from "@/components/ai-elements/chain-of-thought";
import {
  Error,
  ErrorContent,
  ErrorDetails,
} from "@/components/ai-elements/error";
import {
  Attachment,
  AttachmentHoverCard,
  AttachmentHoverCardContent,
  AttachmentHoverCardTrigger,
  AttachmentInfo,
  AttachmentPreview,
  Attachments,
  getAttachmentLabel,
  getMediaCategory,
  type AttachmentData,
} from "@/components/ai-elements/attachments";
import { TodoList } from "@/components/ai-elements/todo-list";
import type { Todo } from "@/components/ai-elements/todo-list";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useAgentsStore } from "@/stores/agents-store";
import type { HitlDecision, HitlResponse } from "@/hooks/use-hitl-approvals";
import {
  AppSlot,
  ArtifactCards,
  useAttachedFiles,
} from "@/components/artifacts/workspace";
import { contentUrl } from "@/lib/api/resources/artifacts";
import {
  type ChainStepData,
  type ToolCallView,
  type ToolStepState,
  getAttachmentIds,
  getFileAttachments,
  getMcpAppInfo,
  getReasoning,
  getStructuredContent,
  getToolStepState,
  groupChains,
  findOpenChain,
  sanitizeToolIdentifier,
  claimsInterrupt,
  type ElicitationResponse,
  findElicitedCallId,
  isElicitation,
} from "@/lib/transcript";
import {
  SubAgentCard,
  SubAgentProgress,
  SynthesisIndicator,
} from "./subagent-card";
import { type DescribeTool, ToolStep, useDescribeTool } from "./tool-step";
import { ElicitationForm } from "./elicitation-form";

export type ConversationBodyProps = {
  /** Throttled `stream.messages` (or the hydrated history when idle). */
  messages: BaseMessage[];
  /** `pairToolCalls(messages, stream.toolCalls)`, memoized by the page. */
  toolCalls: ToolCallView[];
  /** `stream.subagents` — discovery snapshots keyed by `task` tool-call id. */
  subagents: ReadonlyMap<string, SubagentDiscoverySnapshot>;
  /** Identity-stable stream handle for the cards' scoped subscriptions. */
  stream: AnyStream;
  supervisorTodos: Todo[];
  isLoading: boolean;
  isInterrupted: boolean;
  hitlToolNames: Set<string> | null;
  decisions: Partial<Record<string, HitlDecision>>;
  recordDecision: (toolCallId: string, decision: HitlDecision) => void;
  /** Interrupts raised inside subagents (`stream.interrupts` minus the root
   *  one); each card claims its own and approves it itself. */
  nestedInterrupts: Interrupt[];
  /** The root interrupt when it is an MCP elicitation: its tool step asks. */
  elicitation: Interrupt | null;
  /** Resume an interrupt — `stream.respond(response, { interruptId })`. */
  respond: (
    response: HitlResponse | ElicitationResponse,
    interruptId: string | null,
  ) => void;
  modelUnavailable: boolean;
  onRegenerate: () => void;
  error: unknown;
  rehydratedError: string | null;
};

/**
 * The conversation render tree, memoized so the page that owns `useStream`
 * (notified on every store tick) renders almost nothing itself. Every prop is
 * either throttled or identity-stable between ticks.
 */
export const ConversationBody = memo(function ConversationBody({
  messages,
  toolCalls,
  subagents,
  stream,
  supervisorTodos,
  isLoading,
  isInterrupted,
  hitlToolNames,
  decisions,
  recordDecision,
  nestedInterrupts,
  elicitation,
  respond,
  modelUnavailable,
  onRegenerate,
  error,
  rehydratedError,
}: ConversationBodyProps) {
  const { mcpServers } = useMcpServersStore();
  const workspaceAgents = useAgentsStore((s) => s.agents);
  const describe = useDescribeTool(mcpServers);

  const findAgent = useCallback(
    (subagentType: string) =>
      workspaceAgents.find(
        (a) => sanitizeToolIdentifier(a.name) === subagentType,
      ) ??
      workspaceAgents.find(
        (a) =>
          a.name.toLowerCase() ===
          subagentType.replaceAll("_", " ").toLowerCase(),
      ),
    [workspaceAgents],
  );

  const chains = useMemo(
    () => groupChains(messages, toolCalls),
    [messages, toolCalls],
  );
  // Over the whole transcript, not per chain: one form per interrupt.
  const elicitedCallId = useMemo(
    () => findElicitedCallId(toolCalls, elicitation?.value),
    [toolCalls, elicitation],
  );

  const last = messages.at(-1);
  const assistantStreaming = isLoading && last != null && isAIMessage(last);
  // The assistant has started a message but produced no text or tool call
  // yet: its reasoning is what's streaming.
  const preamble =
    assistantStreaming &&
    last.text.length === 0 &&
    !toolCalls.some((tc) => tc.messageId === last.id);
  const reasoningStreamingId =
    preamble && getReasoning(last) ? (last.id ?? null) : null;
  const lastVisibleIndex = messages.findLastIndex((m) => !isToolMessage(m));
  // The chain the run is still working in: its header stays "in progress"
  // between steps instead of flashing "Worked" until the answer starts.
  const openChainId =
    isLoading && !isInterrupted ? findOpenChain(messages, chains) : null;
  // "Thinking…" until anything at all arrives. Not between steps: a new
  // model turn after a tool result is empty at first too, but the open
  // chain's header already says what the agent is doing.
  const showThinking =
    isLoading &&
    last != null &&
    openChainId == null &&
    (isHumanMessage(last) || (preamble && reasoningStreamingId == null));

  return (
    <>
      {supervisorTodos.length > 0 && (
        <TodoList
          todos={supervisorTodos}
          className="mb-4 rounded-lg border border-border/50 bg-muted/30 p-4"
        />
      )}
      {messages.map((message, index) => {
        const key = message.id ?? index;
        if (isHumanMessage(message)) {
          // Host notices are for the model; the chat already shows the files.
          return isHostNotice(message) ? null : (
            <UserTurn key={key} message={message} />
          );
        }
        if (!isAIMessage(message)) return null;

        const text = message.text;
        const chain = message.id ? chains.get(message.id) : undefined;
        const isLast = index === lastVisibleIndex;

        return (
          <Fragment key={key}>
            {chain && (
              <Chain
                steps={chain}
                reasoningStreamingId={reasoningStreamingId}
                subagents={subagents}
                stream={stream}
                describe={describe}
                findAgent={findAgent}
                isInterrupted={isInterrupted}
                hitlToolNames={hitlToolNames}
                decisions={decisions}
                recordDecision={recordDecision}
                nestedInterrupts={nestedInterrupts}
                elicitation={elicitation}
                elicitedCallId={elicitedCallId}
                respond={respond}
                resumeInFlight={isLoading}
                modelUnavailable={modelUnavailable}
                coordinatorStreaming={assistantStreaming && isLast}
                inProgress={message.id === openChainId}
              />
            )}
            {text && (
              <>
                <Message from="assistant">
                  <MessageContent>
                    <AssistantText
                      text={text}
                      streaming={assistantStreaming && isLast}
                    />
                  </MessageContent>
                </Message>
                {!isLoading && isLast && (
                  <MessageActions>
                    {!modelUnavailable && (
                      <MessageAction onClick={onRegenerate} label="Retry">
                        <RefreshCcwIcon className="size-3" />
                      </MessageAction>
                    )}
                    <MessageAction
                      onClick={() => {
                        void navigator.clipboard.writeText(text);
                      }}
                      label="Copy"
                    >
                      <CopyIcon className="size-3" />
                    </MessageAction>
                  </MessageActions>
                )}
              </>
            )}
          </Fragment>
        );
      })}

      {showThinking && <ChainThinking />}

      {(error != null || rehydratedError != null) && (
        <Error>
          <ErrorContent>An error occurred.</ErrorContent>
          <ErrorDetails>
            <div>
              {error != null
                ? error instanceof globalThis.Error
                  ? error.message
                  : String(error)
                : rehydratedError}
            </div>
          </ErrorDetails>
        </Error>
      )}
    </>
  );
});

/**
 * A user-role message the runtime authored, not the user: it carries
 * `name: "host"` and `additional_kwargs.host_notice` (e.g. the sandbox of
 * the thread was replaced). Context for the model, not shown in the chat.
 */
export function isHostNotice(message: BaseMessage): boolean {
  return (
    message.name === "host" &&
    typeof message.additional_kwargs?.host_notice === "string"
  );
}

/** Messages waiting behind the running turn, shown above the composer —
 *  dimmed until they are sent. "Send now" interrupts the turn with one. */
export const QueuedTurns = ({ queue }: { queue: ThreadSession["queue"] }) =>
  queue.messages.map((message) => (
    <div key={message.id} className="flex justify-end">
      <div className="flex max-w-[78%] min-w-0 flex-col items-end gap-1.5">
        <div className="relative flex min-w-0 items-center gap-2">
          <Message from="user" className="w-auto min-w-0 opacity-40">
            <MessageContent className="group-[.is-user]:max-w-full">
              <MessageResponse>{message.text}</MessageResponse>
            </MessageContent>
          </Message>
          <button
            type="button"
            aria-label="Discard queued message"
            onClick={() => {
              queue.remove(message.id);
            }}
            // In the page gutter past the bubble, which stays aligned with the
            // other user turns; inline below lg, where the gutter is too narrow.
            className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-meta transition-colors hover:text-foreground dark:text-panel-dim lg:absolute lg:left-full lg:top-1/2 lg:ml-1.5 lg:-translate-y-1/2"
          >
            <XIcon className="size-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            queue.sendNow(message.id);
          }}
          className="cursor-pointer text-[13.5px] font-medium text-meta transition-colors hover:text-foreground dark:text-panel-dim"
        >
          Send now
        </button>
      </div>
    </div>
  ));

/** An answer. One that is streaming when it mounts is revealed word by word
 *  at a steady pace (`useWordReveal`), each word fading in where it sits
 *  (`rehypeRevealWords`), and only once its markdown can no longer turn into
 *  another block; history renders as is. */
const AssistantText = ({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}) => {
  const [reveal] = useState(streaming);
  const shown = useWordReveal(text, streaming);
  return (
    <MessageResponse
      rehypePlugins={reveal ? REVEAL_REHYPE_PLUGINS : undefined}
    >
      {shown}
    </MessageResponse>
  );
};

const UserTurn = ({ message }: { message: BaseMessage }) => {
  const text = message.text;
  const inline = getFileAttachments(message);
  // Images the model saw already preview from their inline block.
  const hasInlineImages = inline.some((a) => getMediaCategory(a) === "image");
  const files = useAttachedFiles(getAttachmentIds(message))
    .filter((f) => !(hasInlineImages && f.mime_type.startsWith("image/")))
    .map(
      (f): AttachmentData => ({
        id: f.id,
        type: "file",
        url: contentUrl(f),
        filename: f.filename,
        mediaType: f.mime_type,
      }),
    );
  const attachments = [...inline, ...files];
  return (
    <>
      {/* `data-user-turn` marks where the turn starts: the conversation pins
          it to the top of the view when it is sent. */}
      {attachments.length > 0 && (
        <div className="flex justify-end" data-user-turn="">
          <Attachments variant="inline">
            {attachments.map((attachment) => {
              const label = getAttachmentLabel(attachment);
              return (
                <AttachmentHoverCard key={attachment.id}>
                  <AttachmentHoverCardTrigger asChild>
                    <Attachment data={attachment}>
                      <div className="relative size-5 shrink-0">
                        <div className="absolute inset-0 flex items-center justify-center transition-opacity group-hover:opacity-0">
                          <AttachmentPreview
                            fallbackIcon={
                              <FileIcon
                                mimeType={attachment.mediaType ?? ""}
                                className="h-5 w-4"
                              />
                            }
                          />
                        </div>
                      </div>
                      <AttachmentInfo />
                    </Attachment>
                  </AttachmentHoverCardTrigger>
                  <AttachmentHoverCardContent>
                    <div className="space-y-3">
                      {getMediaCategory(attachment) === "image" &&
                        "url" in attachment &&
                        attachment.url && (
                          <div className="flex items-center justify-center overflow-hidden rounded-md border">
                            <Image
                              alt={label}
                              className="object-contain"
                              height={200}
                              src={attachment.url}
                              width={200}
                            />
                          </div>
                        )}
                      <div className="space-y-1 px-0.5">
                        <h4 className="font-semibold text-sm leading-none">
                          {label}
                        </h4>
                      </div>
                    </div>
                  </AttachmentHoverCardContent>
                </AttachmentHoverCard>
              );
            })}
          </Attachments>
        </div>
      )}
      {text && (
        <Message
          from="user"
          data-user-turn={attachments.length > 0 ? undefined : ""}
        >
          <MessageContent>
            <MessageResponse>{text}</MessageResponse>
          </MessageContent>
        </Message>
      )}
    </>
  );
};

type ChainProps = {
  steps: ChainStepData[];
  /** The AI message whose reasoning is still streaming, if any. */
  reasoningStreamingId: string | null;
  subagents: ReadonlyMap<string, SubagentDiscoverySnapshot>;
  stream: AnyStream;
  describe: DescribeTool;
  findAgent: (subagentType: string) => SubAgentCardAgent | undefined;
  isInterrupted: boolean;
  hitlToolNames: Set<string> | null;
  decisions: Partial<Record<string, HitlDecision>>;
  recordDecision: (toolCallId: string, decision: HitlDecision) => void;
  nestedInterrupts: Interrupt[];
  elicitation: Interrupt | null;
  elicitedCallId: string | null;
  respond: (
    response: HitlResponse | ElicitationResponse,
    interruptId: string | null,
  ) => void;
  /** A run is executing: a card's approval waits for it to settle. */
  resumeInFlight: boolean;
  modelUnavailable: boolean;
  coordinatorStreaming: boolean;
  /** The run is still adding to this chain, even with no step running. */
  inProgress: boolean;
};

type SubAgentCardAgent = NonNullable<
  React.ComponentProps<typeof SubAgentCard>["agent"]
>;

type ToolRow = {
  kind: "tool";
  tc: ToolCallView;
  /** The discovered subagent, for a `task` call the SDK has bound. */
  sub: SubagentDiscoverySnapshot | undefined;
  state: ToolStepState;
};
type ChainRow = Extract<ChainStepData, { kind: "reasoning" }> | ToolRow;

/** One turn's chain of thought: reasoning, tool steps and subagent cards on
 *  the rail, then the MCP app widgets of any tool that returned one. */
const Chain = ({
  steps,
  reasoningStreamingId,
  subagents,
  stream,
  describe,
  findAgent,
  isInterrupted,
  hitlToolNames,
  decisions,
  recordDecision,
  nestedInterrupts,
  elicitation,
  elicitedCallId,
  respond,
  resumeInFlight,
  modelUnavailable,
  coordinatorStreaming,
  inProgress,
}: ChainProps) => {
  const rows: ChainRow[] = steps.map((step) =>
    step.kind === "reasoning"
      ? step
      : {
          kind: "tool",
          tc: step.tc,
          sub: step.tc.name === "task" ? subagents.get(step.tc.id) : undefined,
          state: getToolStepState(
            step.tc,
            isInterrupted,
            hitlToolNames,
            elicitedCallId,
          ),
        },
  );
  const tools = rows.filter((r): r is ToolRow => r.kind === "tool");
  const chainSubagents = tools
    .map((r) => r.sub)
    .filter((s): s is SubagentDiscoverySnapshot => s != null);
  const reasoningStreaming = rows.some(
    (r) => r.kind === "reasoning" && r.messageId === reasoningStreamingId,
  );
  // A subagent of this chain paused on an approval: its card shows the
  // approval, the chain stays open and stops reading as active.
  const pausedSubagents = chainSubagents.filter(
    (s) =>
      s.status === "running" &&
      nestedInterrupts.some((i) => claimsInterrupt(i, s)),
  );

  const isActive = (r: ToolRow) =>
    r.sub
      ? r.sub.status === "running" && !pausedSubagents.includes(r.sub)
      : r.state === "running";
  // The latest running step's model-written summary, else the last one
  // written: it holds between steps and stays once the chain is done.
  const label = (
    tools.findLast((r) => isActive(r) && r.tc.summary) ??
    tools.findLast((r) => r.tc.summary)
  )?.tc.summary;

  return (
    <div className="w-full space-y-2">
      <ChainOfThought
        active={inProgress || reasoningStreaming || tools.some(isActive)}
        label={label}
        lockOpen={
          pausedSubagents.length > 0 ||
          tools.some(
            (r) =>
              !r.sub &&
              (r.state === "awaiting-input" ||
                (r.state === "awaiting-approval" && !decisions[r.tc.id])),
          )
        }
      >
        {rows.map((row) => {
          if (row.kind === "reasoning") {
            return (
              <ChainReasoningStep
                key={row.id}
                text={row.text}
                streaming={row.messageId === reasoningStreamingId}
              />
            );
          }
          const { tc, sub, state } = row;
          return sub ? (
            <SubAgentCard
              key={sub.id}
              subagent={sub}
              stream={stream}
              describe={describe}
              agent={findAgent(sub.name)}
              interrupts={nestedInterrupts}
              respond={respond}
              resumeInFlight={resumeInFlight}
              modelUnavailable={modelUnavailable}
            />
          ) : (
            <ToolStep
              key={tc.id}
              tc={tc}
              state={state}
              describe={describe}
              approval={
                state === "awaiting-approval"
                  ? {
                      decided: decisions[tc.id],
                      disabled: modelUnavailable,
                      onDecide: (decision) => {
                        recordDecision(tc.id, decision);
                      },
                    }
                  : undefined
              }
              input={
                state === "awaiting-input" &&
                elicitation?.id != null &&
                isElicitation(elicitation.value) ? (
                  <ElicitationForm
                    key={elicitation.id}
                    interrupt={elicitation.value}
                    interruptId={elicitation.id}
                    respond={respond}
                    disabled={resumeInFlight || modelUnavailable}
                  />
                ) : undefined
              }
            />
          );
        })}
      </ChainOfThought>
      {chainSubagents.length > 0 && (
        <>
          <SubAgentProgress subagents={chainSubagents} />
          <SynthesisIndicator
            subagents={chainSubagents}
            isCoordinatorStreaming={coordinatorStreaming}
          />
        </>
      )}
      {tools.map(({ tc }) => <ArtifactCards key={`files-${tc.id}`} toolCallId={tc.callId ?? tc.id} />)}
      {tools.map(({ tc, sub }) => {
        const app = sub ? null : getMcpAppInfo(tc);
        if (!app) return null;
        const { serverName, toolName, icon } = describe(tc.name);
        return (
          <AppSlot
            key={`app-${tc.id}`}
            toolCallId={tc.callId ?? tc.id}
            app={{
              input: tc.args,
              output: tc.output,
              structuredContent: getStructuredContent(tc),
              errorText: tc.error,
              toolName,
              appToolInfo: app,
              serverName,
              serverIcon: icon,
            }}
          />
        );
      })}
    </div>
  );
};
