"""Worker-side Slack delivery for durable runs.

A Slack turn has no client connection to ride the event log, so the worker spawns
a `SlackRunConsumer`: it subscribes to the run's event log (Agent Streaming
Protocol events, see `app/runtime/protocol/`), relays root text deltas into a
Slack streaming message (`chat.startStream`/`appendStream`/`stopStream` via
`slack_sdk`'s `chat_stream`), shows the turn's tool calls as one collapsed
block of steps above the answer ("thinking steps", plan mode), and once the
run is terminal
posts either the tool-approval blocks (interrupted) or the "View in auxilia"
link (success). This is the Slack half of the durable runtime — the web tier
only enqueues the run (see `handlers.py`).
"""

import logging
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Final, Literal, TypedDict, cast

from aiohttp import ClientError
from redis.asyncio import Redis
from slack_sdk.errors import SlackApiError, SlackClientError
from slack_sdk.web.async_client import AsyncWebClient

from app.auth.settings import auth_settings
from app.database import AsyncSessionLocal, get_checkpointer
from app.integrations.slack.blocks import (
    approval_card,
    build_tool_approval_blocks,
    build_tool_approval_card,
)
from app.integrations.slack.connect import connect_prompt_blocks
from app.integrations.slack.emoji import workspace_emoji
from app.integrations.slack.settings import slack_settings
from app.integrations.slack.tool_names import (
    load_approval_tool_names,
    load_server_icons,
    load_server_names,
    split_tool_name,
    tool_summary,
)
from app.runtime.hitl import (
    is_elicitation,
    load_interrupt_scope,
    pending_approval_requests,
)
from app.runtime.protocol.wire import decode_event
from app.runtime.runs.delivery import DeliveryConsumer
from app.runtime.runs.models import RunDB
from app.runtime.runs.service import RunService
from app.runtime.runs.state import MCP_REAUTH_ERROR, RunStatus, is_terminal
from app.threads.repository import ThreadRepository


logger = logging.getLogger(__name__)

# Final, so mypy sees Literal["slack"] and the SlackDelivery construction checks.
SLACK_CHANNEL: Final = "slack"


class SlackDelivery(TypedDict):
    """The delivery descriptor stored on a Slack-bound run (`RunDB.delivery`).

    Written by `build_slack_delivery`, read back as JSONB — the shape is a
    contract between the enqueue path and this consumer, so it is a TypedDict
    rather than an opaque dict: mistype a key on either side and mypy fails
    instead of a KeyError mid-delivery.
    """

    channel: Literal["slack"]
    channel_id: str
    thread_ts: str
    slack_user_id: str
    team_id: str | None


def build_slack_run_consumer(record: RunDB) -> SlackRunConsumer | None:
    """The `DeliveryFactory` for Slack: build a consumer iff the run is Slack-bound."""
    delivery = record.delivery
    if not delivery or delivery.get("channel") != SLACK_CHANNEL:
        return None
    return SlackRunConsumer(record)


def build_slack_delivery(
    *, channel_id: str, thread_ts: str, slack_user_id: str, team_id: str | None
) -> SlackDelivery:
    """The delivery descriptor stored on a Slack-bound run."""
    return {
        "channel": SLACK_CHANNEL,
        "channel_id": channel_id,
        "thread_ts": thread_ts,
        "slack_user_id": slack_user_id,
        "team_id": team_id,
    }


# Icons Slack would not take on a card (see `_icon_key`), for this process.
_REFUSED_ICONS: set[str] = set()
THINKING_STATUS = "is thinking…"
# How the HITL middleware words a denied call to the model.
_REJECTED_PREFIX = "User rejected the tool call"
_MAX_STATUS_CHARS = 100
_MAX_STEP_TITLE_CHARS = 150
_MAX_STEP_OUTPUT_CHARS = 1000


def _clip(text: str, limit: int) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[:limit].rstrip() + "…"


@dataclass(frozen=True)
class Status:
    """The line Slack shows under the conversation while the app works
    ("auxilia is thinking…"). Empty clears it.

    `about_step` marks a status that says what a running step already says
    in the message; it is only shown where Slack takes no steps.
    """

    text: str
    about_step: bool = False


@dataclass(frozen=True)
class PlanTitle:
    """The one line of the steps block a reader sees without opening it —
    what the agent is doing now, then how much it did."""

    title: str

    def chunk(self) -> dict[str, str]:
        return {"type": "plan_update", "title": self.title}


@dataclass(frozen=True)
class StepUpdate:
    """One tool call, at one point of its life. Updates sharing an `id` are
    the same step."""

    id: str
    title: str
    status: Literal["in_progress", "complete", "error"]
    output: str | None = None
    # Titled with the model's own sentence rather than the tool's name.
    summarised: bool = False

    def chunk(self) -> dict[str, str]:
        chunk = {
            "type": "task_update",
            "id": self.id,
            "title": self.title,
            "status": self.status,
        }
        if self.output:
            chunk["output"] = self.output
        return chunk


Step = PlanTitle | StepUpdate


def _tool_label(tool_name: str, server_names: Collection[str]) -> str:
    """`github_create_issue` → "github › create_issue" for an MCP server's
    tool; a built-in (`read_file`) is named as is."""
    server, tool = split_tool_name(tool_name, server_names)
    return f"{server} › {tool}" if server else tool


def _steps_done(count: int) -> str:
    return "Completed 1 step" if count == 1 else f"Completed {count} steps"


class SlackProtocolAdapter:
    """Turns stored protocol events into what Slack shows: the answer's text
    (`str`), the steps block above it (`PlanTitle` / `StepUpdate`) and the
    status line (`Status`).

    Slack's "thinking steps" in *plan* mode: every tool call of the turn is
    a step in one block, closed by default, under a single title. The title
    is what everyone reads — the step in hand while the agent works ("Counting
    the orders placed last month"), then "Completed 4 steps" — and whoever
    wants the trace opens the block. A step is titled with the summary the
    model wrote for the call and nothing else — the tool's name only when
    there is no summary. Tool names, arguments and raw results are not
    shown: the run's page has them.

    A tool that needs an approval gets no step until it really runs: the
    approval card that follows the message is its place in the thread, and
    a step saying "waiting" could never be updated once this message is
    closed. The run resuming it shows it — running when approved, failed
    with "Denied" when not — and the answered cards leave the thread.

    Reasoning is never written out; "is thinking…" goes to the status line.

    Only the **root** namespace is surfaced — subagent tokens stream under
    `tools:<task-id>` namespaces and are intentionally skipped; a subagent
    shows as the one `task` step that runs it. `messages` text deltas are
    relayed only while the open message is AI-authored (a `message-start`
    with role `ai`): the tool-role message triple carries the raw tool
    result.

    Approval requests are *not* derived from `input.requested`: the HITL
    payload names tools without their tool-call ids, so the consumer reads
    them off the checkpoint (`pending_approval_requests`) once the run is
    terminal.
    """

    def __init__(
        self,
        server_names: Collection[str] = (),
        *,
        approval_tools: Collection[str] = (),
        decisions: Mapping[str, str] | None = None,
    ) -> None:
        # The workspace's MCP servers, to tell `github_search` (a server's
        # tool) from `read_file` (a built-in).
        self._server_names = server_names
        # Tools that pause the run for an approval, and what this run's
        # resume command decided per tool-call id ("approve" / "reject").
        self._approval_tools = approval_tools
        self._decisions = decisions or {}
        # tool-call id → its step, for the calls still running (in order)…
        self._running: dict[str, StepUpdate] = {}
        # …and for the calls announced but waiting on an approval.
        self._held: dict[str, StepUpdate] = {}
        self._tools_seen: set[str] = set()
        self._steps_shown = 0
        self._steps_failed = False
        # The role of the message currently open on the root namespace, per
        # node — deltas from a tool-role message must not reach the chat.
        self._open_role: dict[str, str] = {}
        self._status = Status("")
        # Text was written, then something else happened: the next text is
        # a new paragraph, not the end of the previous sentence.
        self._has_text = False
        self._break_before_text = False

    def items(self, event: dict[str, Any]) -> list[str | Status | Step]:
        """What one protocol event changes (usually nothing, or one item)."""
        params = event.get("params") or {}
        if params.get("namespace"):
            return []
        data = params.get("data")
        if not isinstance(data, dict):
            return []
        method = event.get("method")
        if method == "messages":
            return self._on_message(str(params.get("node") or ""), data)
        if method == "tools":
            return self._on_tool(data)
        return []

    def close(self, *, failed: bool = False) -> list[Step]:
        """Settle the block when the stream ends: a step the run died on
        failed with it, and the title stops naming a step in hand."""
        updates: list[Step] = []
        if failed:
            updates.extend(
                StepUpdate(id=step.id, title=step.title, status="error")
                for step in self._running.values()
            )
            self._running.clear()
        self._held.clear()
        if self._steps_shown and not self._running and not failed:
            updates.append(PlanTitle(_steps_done(self._steps_shown)))
        return updates

    def _show(self, status: Status) -> list[str | Status | Step]:
        """`status`, unless it is already what Slack shows."""
        if status == self._status:
            return []
        self._status = status
        return [status]

    # --- tools ------------------------------------------------------------

    def _on_tool(self, data: dict[str, Any]) -> list[str | Status | Step]:
        kind = data.get("event")
        tool_call_id = data.get("tool_call_id")
        if not isinstance(tool_call_id, str) or not tool_call_id:
            return []
        if kind == "tool-started":
            tool_name = str(data.get("tool_name") or "")
            if not tool_name or tool_call_id in self._tools_seen:
                return []
            self._tools_seen.add(tool_call_id)
            self._break_before_text = self._has_text
            label = _tool_label(tool_name, self._server_names)
            summary = tool_summary(data.get("input"))
            step = StepUpdate(
                id=tool_call_id,
                title=_clip(summary or label, _MAX_STEP_TITLE_CHARS),
                status="in_progress",
                summarised=summary is not None,
            )
            if (
                tool_name in self._approval_tools
                and self._decisions.get(tool_call_id) != "approve"
            ):
                # Announced when the model asks for it, which is before the
                # run pauses for the approval: held until it actually runs.
                self._held[tool_call_id] = step
                return []
            return self._start(step)
        if kind not in ("tool-finished", "tool-error"):
            return []
        items: list[str | Status | Step] = []
        held = self._held.pop(tool_call_id, None)
        if held is not None:
            # It ran after all (a resume that carried no ids): one step.
            items.extend(self._start(held))
        if tool_call_id not in self._running:
            return items
        step = self._running.pop(tool_call_id)
        message = data.get("message") if kind == "tool-error" else None
        if message and (
            self._decisions.get(tool_call_id) == "reject"
            or str(message).startswith(_REJECTED_PREFIX)
        ):
            # What the model is told about a denied call is not for the
            # reader; the step is what is left of its card.
            message = "Denied"
        items.append(
            StepUpdate(
                id=step.id,
                title=step.title,
                status="error" if kind == "tool-error" else "complete",
                output=_clip(str(message), _MAX_STEP_OUTPUT_CHARS) if message else None,
            )
        )
        # Another call of the same batch may still be running; otherwise
        # the model is reading the result.
        remaining = list(self._running.values())
        if remaining:
            items.append(PlanTitle(remaining[-1].title))
            items.extend(self._show(self._step_status(remaining[-1])))
        else:
            items.extend(self._show(Status(THINKING_STATUS)))
        return items

    def _start(self, step: StepUpdate) -> list[str | Status | Step]:
        self._running[step.id] = step
        self._steps_shown += 1
        return [PlanTitle(step.title), step, *self._show(self._step_status(step))]

    @staticmethod
    def _step_status(step: StepUpdate) -> Status:
        """The step, for the status line of a conversation Slack shows no
        steps in: the model's summary as written, or "is using <tool>"."""
        text = step.title if step.summarised else f"is using {step.title}"
        return Status(
            _clip(text.rstrip(".… "), _MAX_STATUS_CHARS) + "…", about_step=True
        )

    # --- messages ---------------------------------------------------------

    def _on_message(self, node: str, data: dict[str, Any]) -> list[str | Status | Step]:
        kind = data.get("event")
        if kind == "message-start":
            self._open_role[node] = str(data.get("role") or "ai")
            return []
        if kind == "message-finish":
            if self._open_role.pop(node, "ai") == "ai":
                self._break_before_text = self._has_text
            return []
        if self._open_role.get(node, "ai") != "ai":
            return []
        part: Any = None
        keys: dict[str, str] = {}
        if kind == "content-block-start":
            part = data.get("content")
            keys = {"text": "text", "reasoning": "reasoning"}
        elif kind == "content-block-delta":
            part = data.get("delta")
            keys = {"text-delta": "text", "reasoning-delta": "reasoning"}
        if not isinstance(part, dict):
            return []
        field = keys.get(str(part.get("type")))
        if field == "reasoning":
            return self._show(Status(THINKING_STATUS))
        if field == "text":
            text = part.get("text")
            if isinstance(text, str) and text:
                if self._break_before_text:
                    text = "\n\n" + text
                self._break_before_text = False
                self._has_text = True
                # The answer is arriving: that is the indicator now.
                return [*self._show(Status("")), text]
        return []


class _PlanStream:
    """A Slack streaming message that takes answer text and plan steps, and
    degrades to text alone where Slack refuses the steps.

    Steps are a newer part of the streaming API than text. If Slack rejects
    one (a workspace or plan without them, a field it dislikes), the answer
    must still arrive: steps are switched off for the rest of the message,
    and the status line says what they would have. When the refusal comes
    before the message exists, the stream is reopened without the plan
    option and the text held so far is replayed.
    """

    def __init__(self, client: AsyncWebClient, **stream_args: Any):
        self._client = client
        self._stream_args = stream_args
        self._streamer: Any = None
        self.steps_enabled = True
        # Text appended before the message exists (the SDK buffers it).
        self._held: list[str] = []

    async def open(self) -> None:
        self._streamer = await self._client.chat_stream(
            **self._stream_args, task_display_mode="plan"
        )

    async def text(self, text: str) -> None:
        await self._streamer.append(markdown_text=text)
        if self._streamer.ts is None:
            self._held.append(text)
        else:
            self._held.clear()

    async def steps(self, steps: list[Step]) -> None:
        """Send `steps` in one call (a tool's start is a title and a step)."""
        if not self.steps_enabled or not steps:
            return
        try:
            await self._streamer.append(chunks=[step.chunk() for step in steps])
        except SlackApiError as exc:
            logger.warning(
                "Slack refused the steps (%s %s); continuing with text and status only",
                exc.response.get("error"),
                exc.response.get("response_metadata"),
            )
            self.steps_enabled = False
            if self._streamer.ts is None:
                self._streamer = await self._client.chat_stream(**self._stream_args)
                held, self._held = self._held, []
                for text in held:
                    await self.text(text)
        else:
            self._held.clear()

    async def stop(self) -> None:
        await self._streamer.stop()


def _resume_decisions(command: dict | None) -> dict[str, str]:
    """tool-call id → "approve" / "reject", from a run's resume command.
    Empty for a new turn, and for a legacy positional resume (no ids)."""
    resume = (command or {}).get("resume")
    decisions = resume.get("decisions") if isinstance(resume, dict) else None
    if not isinstance(decisions, list):
        return {}
    return {
        str(d["tool_call_id"]): str(d.get("type"))
        for d in decisions
        if isinstance(d, dict) and d.get("tool_call_id")
    }


class SlackRunConsumer(DeliveryConsumer):
    """Relays one run's event log to its Slack thread."""

    def __init__(self, record: RunDB, redis: Redis | None = None):
        self.record = record
        # The factory only builds this consumer for a record whose delivery
        # carries channel == "slack", so the JSONB dict is a SlackDelivery.
        self.delivery = cast(SlackDelivery, record.delivery or {})
        self.redis = redis
        self.client = AsyncWebClient(token=slack_settings.slack_bot_token)
        self._status_enabled = True
        self._native_cards = True
        self._status_sent = ""

    async def run(self) -> None:
        channel_id = self.delivery["channel_id"]
        thread_ts = self.delivery["thread_ts"]
        logger.info(
            "Slack delivery starting for run %s (channel=%s, thread_ts=%s)",
            self.record.id,
            channel_id,
            thread_ts,
        )
        try:
            text_chars = await self._stream_to_slack(channel_id, thread_ts)
            status = await self._terminal_status()
        except Exception:
            logger.exception("Slack delivery crashed for run %s", self.record.id)
            await self._post_failure_notice(channel_id, thread_ts)
            return

        logger.info(
            "Slack delivery for run %s ended: status=%s text_chars=%s",
            self.record.id,
            status,
            text_chars,
        )
        if status is None:
            # The log ended but the record is not terminal (it vanished, or a
            # producer this build doesn't understand finalized it): the
            # streaming message is already stopped, so say *something* rather
            # than leaving the thread hanging. `cancelled` stays silent below
            # on purpose — the user stopped the run themselves.
            await self._post_failure_notice(channel_id, thread_ts)
        elif status is RunStatus.interrupted:
            await self._post_approvals(channel_id, thread_ts)
        elif status is RunStatus.success:
            await self._post_auxilia_link(channel_id, thread_ts)
        elif status in (
            RunStatus.error,
            RunStatus.timeout,
        ) and not await self._post_reauth_prompt_if_gated(channel_id, thread_ts):
            await self._post_failure_notice(channel_id, thread_ts)

    async def _stream_to_slack(self, channel_id: str, thread_ts: str) -> int:
        """Relay the event log into a Slack streaming message.

        Returns how many characters of answer text were streamed (0 is the
        tell-tale of an empty/never-answered turn). Always closes the
        streaming message — a mid-stream error must not leave an in-progress
        Slack message open. Returns once the log's terminal entry is read.
        """
        stream = _PlanStream(
            self.client,
            channel=channel_id,
            thread_ts=thread_ts,
            recipient_team_id=self.delivery.get("team_id"),
            recipient_user_id=self.delivery.get("slack_user_id"),
        )
        await stream.open()
        adapter = SlackProtocolAdapter(
            await load_server_names(),
            approval_tools=await load_approval_tool_names(self.record.thread_id),
            decisions=_resume_decisions(self.record.command),
        )
        text_chars = 0
        failed = False

        async def show(items: Sequence[str | Status | Step]) -> int:
            """Send one event's items; return the answer characters among them."""
            written = 0
            await stream.steps(
                [i for i in items if isinstance(i, PlanTitle | StepUpdate)]
            )
            for item in items:
                if isinstance(item, str):
                    written += len(item)
                    await stream.text(item)
                elif isinstance(item, Status):
                    # Where the message shows the step, the line need not.
                    shown = stream.steps_enabled and item.about_step
                    await self._set_status(
                        channel_id, thread_ts, Status("") if shown else item
                    )
            return written

        try:
            async for raw in RunService(self.redis).stream(self.record.id):
                event = decode_event(raw)
                if event is None:
                    continue
                if _is_failed_terminal(event):
                    failed = True
                    error = (event["params"]["data"] or {}).get("error")
                    await show(adapter.close(failed=True))
                    await stream.text(
                        f"\n\n**`Error: {error or 'Unknown error'}`**\n\n"
                    )
                    continue
                text_chars += await show(adapter.items(event))
        finally:
            try:
                await show(adapter.close(failed=failed))
                await self._set_status(channel_id, thread_ts, Status(""))
            except Exception:  # noqa: BLE001 — never let it skip `stop()` below
                # Settling the block is cosmetic; closing the message is not.
                logger.warning(
                    "Could not settle the steps of run %s",
                    self.record.id,
                    exc_info=True,
                )
            await stream.stop()
        return text_chars

    async def _set_status(
        self, channel_id: str, thread_ts: str, status: Status
    ) -> None:
        """Show `status` under the conversation. Best-effort, and given up on
        for the rest of the run after a refusal: the line is a courtesy, and
        Slack only offers it in assistant threads."""
        if not self._status_enabled or status.text == self._status_sent:
            return
        self._status_sent = status.text
        try:
            await self.client.assistant_threads_setStatus(
                channel_id=channel_id, thread_ts=thread_ts, status=status.text
            )
        except SlackApiError, SlackClientError, ClientError, TimeoutError, OSError:
            logger.info(
                "Slack status line unavailable for run %s; continuing without it",
                self.record.id,
                exc_info=True,
            )
            self._status_enabled = False

    async def _terminal_status(self) -> RunStatus | None:
        """The run's terminal status, from the durable record.

        `finalize` commits the record before it publishes the terminal entry,
        so once the log has ended the record is authoritative — and, unlike
        the protocol terminal event (which folds `cancelled` into
        `completed`), it distinguishes a user Stop from a clean finish."""
        record = await RunService(self.redis).get(self.record.id)
        return record.status if is_terminal(record.status) else None

    async def _post_reauth_prompt_if_gated(
        self, channel_id: str, thread_ts: str
    ) -> bool:
        """When the worker's OAuth pre-flight refused the run (a token expired
        between the enqueue-time check and execution), post the Connect button
        instead of the generic failure notice. Best-effort: False on any
        doubt, so the caller falls back to the notice."""
        try:
            record = await RunService(self.redis).get(self.record.id)
            if record.error != MCP_REAUTH_ERROR:
                return False
            async with AsyncSessionLocal() as db:
                thread = await ThreadRepository(db).get(self.record.thread_id)
                if thread is None:
                    return False
                blocks = await connect_prompt_blocks(
                    db, thread.agent_id, self.record.user_id, channel_id, thread_ts
                )
            await self.client.chat_postMessage(
                channel=channel_id,
                thread_ts=thread_ts,
                blocks=blocks,
                text="Please reconnect this agent's MCP servers on auxilia.",
            )
            return True
        except Exception:
            logger.exception(
                "Reauth prompt failed for run %s; posting generic notice",
                self.record.id,
            )
            return False

    async def _post_failure_notice(self, channel_id: str, thread_ts: str) -> None:
        """Tell the user the turn failed, so the thread is never left blank."""
        await self.client.chat_postMessage(
            channel=channel_id,
            thread_ts=thread_ts,
            text=(
                "Sorry — something went wrong while generating a response. "
                "Please try again."
            ),
        )

    async def _post_approvals(self, channel_id: str, thread_ts: str) -> None:
        """Post a Block Kit approve/reject message per pending tool call."""
        async with get_checkpointer() as checkpointer:
            scope = await load_interrupt_scope(checkpointer, self.record.thread_id)
        if scope is None:
            return
        if is_elicitation(scope.interrupt.value):
            # shortcut: no Block Kit form for MCP elicitation yet — the user
            # answers in the web app; build Slack inputs if this gets used.
            await self.client.chat_postMessage(
                channel=channel_id,
                thread_ts=thread_ts,
                text=f"{scope.interrupt.value.get('tool_name')} needs more "
                "information — answer it in auxilia.",
            )
            await self._post_auxilia_link(channel_id, thread_ts)
            return
        # A subagent's gated calls live in its own checkpoint; the card says
        # which subagent asked, since the tool name alone is ambiguous.
        subagent = scope.subagent_type
        server_names = await load_server_names()
        server_icons = await load_server_icons()
        emoji = await workspace_emoji(self.client)
        for request in pending_approval_requests(
            scope.root, scope.state, interrupt_id=scope.interrupt.id
        ):
            fallback = tool_summary(request["input"]) or (
                f"Approve {request['tool_name']} for {subagent}?"
                if subagent
                else f"Approve {request['tool_name']}?"
            )

            def native_card(*, logos: bool, request: Any = request) -> dict | None:
                return build_tool_approval_card(
                    request["tool_call_id"],
                    request["input"],
                    interrupt_id=scope.interrupt.id,
                    subagent=subagent,
                    tool_name=request["tool_name"],
                    server_names=server_names,
                    server_icons=server_icons if logos else None,
                    emoji=emoji,
                )

            native = native_card(logos=True)
            # Slack's approval schema: what puts the request (and, where
            # Slack finds the buttons, Approve / Deny themselves) in the
            # approver's Activity feed. Unknown metadata is ignored by Slack.
            metadata = _approval_metadata(
                request["tool_call_id"],
                fallback,
                approver=self.delivery.get("slack_user_id"),
            )
            if native is not None and self._native_cards:
                try:
                    without_logo = native_card(logos=False) or native
                    await self._post_native_card(
                        [
                            native,
                            without_logo,
                            {
                                k: v
                                for k, v in without_logo.items()
                                if k != "slack_icon"
                            },
                        ],
                        channel=channel_id,
                        thread_ts=thread_ts,
                        text=fallback,
                        metadata=metadata,
                    )
                    continue
                except SlackApiError as exc:
                    # The card block is newer than the rest; an approval
                    # must reach the thread either way.
                    logger.warning(
                        "Slack refused the card block (%s %s); posting a plain card",
                        exc.response.get("error"),
                        exc.response.get("response_metadata"),
                    )
                    self._native_cards = False
            # No `text`: beside an attachment Slack would print it above the
            # card. The attachment's `fallback` is what a notification reads.
            card = approval_card(
                build_tool_approval_blocks(
                    request["tool_call_id"],
                    request["input"],
                    tool_name=request["tool_name"],
                    server_names=server_names,
                    interrupt_id=scope.interrupt.id,
                    subagent=subagent,
                )
            )
            card[0]["fallback"] = fallback
            await self.client.chat_postMessage(
                channel=channel_id,
                thread_ts=thread_ts,
                attachments=card,
                metadata=metadata,
            )
        await self._suspend_session(channel_id, thread_ts)

    async def _post_native_card(self, cards: list[dict], **message: Any) -> None:
        """Post the first of `cards` Slack takes — the same card with less
        and less of an icon (the server's logo, its emoji or a generic icon,
        none). An icon Slack refused is not asked for again. Raises when
        even the last is refused."""
        *preferred, last = cards
        for card in preferred:
            key = _icon_key(card)
            if key is None or key in _REFUSED_ICONS:
                continue
            try:
                await self.client.chat_postMessage(blocks=[card], **message)
                return
            except SlackApiError as exc:
                logger.info(
                    "Slack refused the card with %s (%s %s); trying without",
                    key,
                    exc.response.get("error"),
                    exc.response.get("response_metadata"),
                )
                _REFUSED_ICONS.add(key)
        await self.client.chat_postMessage(blocks=[last], **message)

    async def _suspend_session(self, channel_id: str, thread_ts: str) -> None:
        """Tell Slack the agent waits on the user (its "suspended" session
        status), so the conversation is flagged as needing them rather than
        looking finished. Best-effort: sessions are a newer part of the
        platform, and the cards are what the approval rests on."""
        try:
            await self.client.agents_sessions_setStatus(
                channel_id=channel_id, thread_ts=thread_ts, status="suspended"
            )
        except SlackApiError, SlackClientError, ClientError, TimeoutError, OSError:
            logger.info(
                "Could not mark the Slack session suspended for run %s",
                self.record.id,
                exc_info=True,
            )

    async def _post_auxilia_link(self, channel_id: str, thread_ts: str) -> None:
        """Post a divider + 'View in auxilia' link once the turn finishes cleanly."""
        async with AsyncSessionLocal() as db:
            thread = await ThreadRepository(db).get(self.record.thread_id)
        if thread is None:
            return
        url = f"{auth_settings.FRONTEND_URL}/agents/{thread.agent_id}/chat/{thread.id}"
        await self.client.chat_postMessage(
            channel=channel_id,
            thread_ts=thread_ts,
            blocks=[
                {"type": "divider"},
                {
                    "type": "context",
                    "elements": [
                        {"type": "mrkdwn", "text": f"<{url}|*View in auxilia*>"}
                    ],
                },
            ],
        )


def _icon_key(card: dict) -> str | None:
    """What a card shows as its icon, to remember a refusal by: a logo's
    URL or one of Slack's icons. None for a card that asks for neither."""
    image = (card.get("icon") or {}).get("image_url")
    if image:
        return str(image)
    name = (card.get("slack_icon") or {}).get("name")
    return f"slack_icon:{name}" if name else None


def _approval_metadata(
    tool_call_id: str, title: str, *, approver: str | None
) -> dict[str, Any]:
    """A tool approval in Slack's message-metadata approval schema
    (docs.slack.dev/messaging/message-metadata/#approval-schema). Only the
    person the agent works for may answer, so they are the one approver."""
    payload: dict[str, Any] = {
        "approval_type": "tool_use",
        "title": title[:150],
        "source": {"ref_id": tool_call_id},
    }
    if approver:
        payload["approvers"] = [approver]
    return {"event_type": "approval", "event_payload": payload}


def _is_failed_terminal(event: dict[str, Any]) -> bool:
    """A root lifecycle `failed` event — the run's error, surfaced inline."""
    params = event.get("params") or {}
    data = params.get("data")
    return (
        event.get("method") == "lifecycle"
        and not params.get("namespace")
        and isinstance(data, dict)
        and data.get("event") == "failed"
    )
