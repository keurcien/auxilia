"""Tests for the worker-side Slack delivery consumer.

The consumer reads the run's event log — Agent Streaming Protocol events as
the worker stores them (`app/runtime/protocol/wire.py`) — so fixtures are
built with the real encoder and the terminal entry `finalize` appends.
"""

from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

from slack_sdk.errors import SlackApiError

import app.integrations.slack.consumer as consumer_mod
from app.integrations.slack.blocks import card_blocks
from app.integrations.slack.consumer import (
    PlanTitle,
    SlackProtocolAdapter,
    SlackRunConsumer,
    Status,
    StepUpdate,
    build_slack_delivery,
    build_slack_run_consumer,
)
from app.runtime.protocol import events as ev
from app.runtime.protocol.wire import encode_event, encode_terminal
from app.runtime.runs.models import RunDB
from app.runtime.runs.state import RunStatus


def _record(delivery=None) -> RunDB:
    return RunDB(id="r1", thread_id="t1", user_id=uuid4(), delivery=delivery)


def _slack_delivery() -> dict:
    return build_slack_delivery(
        channel_id="C1", thread_ts="t1", slack_user_id="U1", team_id="T1"
    )


class _FakeStreamer:
    def __init__(self, *, refuse_chunks: bool = False):
        self.appended: list[str] = []
        self.chunks: list[dict] = []
        self.stopped = False
        self.stop_kwargs: dict = {}
        self.kwargs: dict = {}
        self.ts: str | None = None
        self.refuse_chunks = refuse_chunks

    async def append(self, markdown_text: str | None = None, chunks=None):
        if chunks is not None:
            if self.refuse_chunks:
                raise _slack_error("invalid_arguments")
            self.chunks.extend(chunks)
            self.ts = "1.0"
        if markdown_text is not None:
            self.appended.append(markdown_text)

    async def stop(self, **kwargs):
        if kwargs.get("blocks") and self.refuse_chunks:
            raise _slack_error("invalid_blocks")
        self.stop_kwargs = kwargs
        self.stopped = True


def _slack_error(code):
    return SlackApiError(code, SimpleNamespace(get=lambda _k, _d=None: code))


class _FakeClient:
    def __init__(self, *, refuse_status: bool = False, refuse_chunks: bool = False):
        self.streamer = _FakeStreamer(refuse_chunks=refuse_chunks)
        self.streamers: list[_FakeStreamer] = []
        self.posts: list[dict] = []
        self.statuses: list[str] = []
        self.session_statuses: list[str] = []
        self.refuse_status = refuse_status

    async def chat_stream(self, **kwargs):
        if self.streamers:
            # Reopened after a refusal: a fresh message, plain text only.
            self.streamer = _FakeStreamer()
        self.streamer.kwargs = kwargs
        self.streamers.append(self.streamer)
        return self.streamer

    async def chat_postMessage(self, **kwargs):
        self.posts.append(kwargs)

    async def agents_sessions_setStatus(self, *, channel_id, thread_ts, status):
        if self.refuse_status:
            raise _slack_error("feature_disabled")
        self.session_statuses.append(status)

    async def assistant_threads_setStatus(self, *, channel_id, thread_ts, status):
        if self.refuse_status:
            raise _slack_error("not_allowed")
        self.statuses.append(status)


def _log(*events, status: RunStatus | None = RunStatus.success, error=None):
    """A stored log: encoded protocol events + the terminal entry."""
    chunks = [encode_event(e) for e in events]
    if status is not None:
        chunks.append(encode_terminal(status.value, error=error))

    async def _gen(*_args, **_kwargs):
        for chunk in chunks:
            yield chunk

    return _gen


def _text_message(ns, node, text, *, message_id="a", role="ai"):
    return [
        ev.message_start(ns, node, role=role, message_id=message_id),
        ev.content_block_start(ns, node, index=0, content={"type": "text", "text": ""}),
        ev.content_block_delta(
            ns, node, index=0, delta={"type": "text-delta", "text": text}
        ),
        ev.message_finish(ns, node),
    ]


def _patch_status(monkeypatch, status: RunStatus | None, error: str | None = None):
    """The consumer reads the terminal status off the durable record."""

    async def _get(self, run_id):
        return SimpleNamespace(status=status or RunStatus.running, error=error)

    monkeypatch.setattr(consumer_mod.RunService, "get", _get)


def _patch_thread_lookup(monkeypatch):
    @asynccontextmanager
    async def _session():
        yield SimpleNamespace(
            get=lambda model, pk: _async(
                SimpleNamespace(id="t1", agent_id="agent-1", user_id="user-1")
            )
        )

    monkeypatch.setattr(consumer_mod, "AsyncSessionLocal", _session)
    monkeypatch.setattr(
        consumer_mod,
        "ThreadRepository",
        lambda db: SimpleNamespace(get=lambda pk: db.get(None, pk)),
    )


# ── Factory ──────────────────────────────────────────────────────────


def test_factory_skips_non_slack_runs():
    assert build_slack_run_consumer(_record(None)) is None
    assert build_slack_run_consumer(_record({"channel": "web"})) is None


def test_factory_builds_for_slack_runs():
    consumer = build_slack_run_consumer(_record(_slack_delivery()))
    assert isinstance(consumer, SlackRunConsumer)


# ── Adapter: what reaches the streaming message ──────────────────────────


def test_adapter_relays_root_ai_text_only():
    adapter = SlackProtocolAdapter()
    out: list[str] = []
    for event in [
        *_text_message([], "model", "Hi"),
        # Subagent tokens stream under their namespace and are skipped.
        *_text_message(["tools:t1"], "model", "sub", message_id="s"),
        # A tool-role message carries the raw tool result — never chat text.
        ev.message_start([], None, role="tool", message_id="tm", tool_call_id="c1"),
        ev.content_block_start(
            [], None, index=0, content={"type": "text", "text": '{"raw": 1}'}
        ),
        ev.message_finish([], None),
        # Reasoning is never written out.
        ev.message_start([], "model", role="ai", message_id="b"),
        ev.content_block_delta(
            [], "model", index=0, delta={"type": "reasoning-delta", "reasoning": "hmm"}
        ),
        ev.content_block_delta(
            [], "model", index=1, delta={"type": "text-delta", "text": "!"}
        ),
        ev.message_finish([], "model"),
    ]:
        out.extend(item for item in adapter.items(event) if isinstance(item, str))
    # The second message starts a new paragraph.
    assert out == ["Hi", "\n\n!"]


def _reasoning(text):
    return ev.content_block_delta(
        [], "model", index=0, delta={"type": "reasoning-delta", "reasoning": text}
    )


def _text(text):
    return ev.content_block_delta(
        [], "model", index=1, delta={"type": "text-delta", "text": text}
    )


def _tool(call_id, name, **tool_input):
    return ev.tool_started(
        [], None, tool_call_id=call_id, tool_name=name, tool_input=tool_input or None
    )


def test_tool_calls_are_steps_under_one_title_that_follows_the_work():
    adapter = SlackProtocolAdapter(["github"])
    seen: list = []
    for event in [
        ev.message_start([], "model", role="ai", message_id="a"),
        _reasoning("First, "),
        _reasoning("look it up."),  # same status: nothing to send
        _text("Looking."),
        ev.message_finish([], "model"),
        _tool("c1", "github_search", summary="Looking for  open issues.", q="is:open"),
        _tool("c1", "github_search"),  # announced twice: one step
        _tool("c2", "read_file"),
        ev.tool_finished([], None, tool_call_id="c2", output="x"),
        ev.tool_error([], None, tool_call_id="c1", message="403"),
        # A subagent's own tools are not the agent's steps.
        ev.tool_started(["tools:t1"], None, tool_call_id="s1", tool_name="search"),
        ev.message_start([], "model", role="ai", message_id="b"),
        _text("Done."),
        ev.message_finish([], "model"),
    ]:
        seen.extend(adapter.items(event))
    seen.extend(adapter.close())
    summary = "Looking for open issues."
    assert seen == [
        Status("is thinking…"),
        Status(""),  # the answer is arriving
        "Looking.",
        # The model's summary is the step: no tool name beside it.
        PlanTitle(summary),
        StepUpdate("c1", summary, "in_progress", summarised=True),
        Status("Looking for open issues…", about_step=True),
        # A built-in keeps its whole name: `read_file` is not `file` on `read`.
        PlanTitle("read_file"),
        StepUpdate("c2", "read_file", "in_progress"),
        Status("is using read_file…", about_step=True),
        StepUpdate("c2", "read_file", "complete"),
        PlanTitle(summary),  # the call still running
        Status("Looking for open issues…", about_step=True),
        StepUpdate("c1", summary, "error", output="403"),
        Status("is thinking…"),  # the model reads the results
        Status(""),
        "\n\nDone.",
        PlanTitle("Completed 2 steps"),
    ]


def test_a_tool_awaiting_approval_gets_no_step_until_it_runs():
    adapter = SlackProtocolAdapter(approval_tools={"send_email"})
    assert adapter.items(_tool("c1", "send_email", summary="Sending it")) == []
    # The run pauses there: nothing to settle, no "Completed" title.
    assert adapter.close() == []

    # The run resuming it with an approval shows it from the start…
    approved = SlackProtocolAdapter(
        approval_tools={"send_email"}, decisions={"c1": "approve", "c2": "reject"}
    )
    items = approved.items(_tool("c1", "send_email"))
    assert StepUpdate("c1", "send_email", "in_progress") in items
    # …and a denied one as a failed step, without the model-facing wording.
    assert approved.items(_tool("c2", "send_email")) == []
    denied = approved.items(
        ev.tool_error(
            [], None, tool_call_id="c2", message="User rejected the tool call for x"
        )
    )
    assert StepUpdate("c2", "send_email", "error", output="Denied") in denied

    # A resume that carried no ids: the step appears once the tool has run.
    legacy = SlackProtocolAdapter(approval_tools={"send_email"})
    legacy.items(_tool("c1", "send_email"))
    items = legacy.items(ev.tool_finished([], None, tool_call_id="c1", output="ok"))
    assert [i.status for i in items if isinstance(i, StepUpdate)] == [
        "in_progress",
        "complete",
    ]


def test_a_failed_run_fails_the_step_it_died_on():
    adapter = SlackProtocolAdapter()
    adapter.items(_tool("c1", "read_file"))
    assert adapter.close(failed=True) == [StepUpdate("c1", "read_file", "error")]


async def test_consumer_streams_text_and_posts_link_on_success(monkeypatch):
    monkeypatch.setattr(
        consumer_mod.RunService, "stream", _log(*_text_message([], "model", "Hi"))
    )
    _patch_status(monkeypatch, RunStatus.success)
    _patch_thread_lookup(monkeypatch)

    consumer = SlackRunConsumer(_record(_slack_delivery()))
    fake = _FakeClient()
    consumer.client = fake
    await consumer.run()

    assert "Hi" in "".join(fake.streamer.appended)
    assert fake.streamer.stopped
    assert any("View in auxilia" in str(p["blocks"]) for p in fake.posts)
    # Streaming targets the right Slack thread/recipient.
    assert fake.streamer.kwargs["channel"] == "C1"
    assert fake.streamer.kwargs["recipient_user_id"] == "U1"


def _thinking_then_tool_then_answer():
    return [
        ev.message_start([], "model", role="ai", message_id="a"),
        _reasoning("Check the weather."),
        ev.message_finish([], "model"),
        ev.tool_started([], None, tool_call_id="c1", tool_name="get_weather"),
        ev.tool_finished([], None, tool_call_id="c1", output="sunny"),
        *_text_message([], "model", "Sunny.", message_id="b"),
    ]


async def test_steps_go_into_the_message_as_a_plan(monkeypatch):
    monkeypatch.setattr(
        consumer_mod.RunService, "stream", _log(*_thinking_then_tool_then_answer())
    )
    _patch_status(monkeypatch, RunStatus.success)
    _patch_thread_lookup(monkeypatch)
    fake = _FakeClient()
    consumer = SlackRunConsumer(_record(_slack_delivery()))
    consumer.client = fake

    await consumer.run()

    assert fake.streamer.kwargs["task_display_mode"] == "plan"
    assert fake.streamer.chunks == [
        {"type": "plan_update", "title": "get_weather"},
        {
            "type": "task_update",
            "id": "c1",
            "title": "get_weather",
            "status": "in_progress",
        },
        {
            "type": "task_update",
            "id": "c1",
            "title": "get_weather",
            "status": "complete",
        },
        {"type": "plan_update", "title": "Completed 1 step"},
    ]
    # The message shows the step, so the line only says "thinking".
    assert fake.statuses == ["is thinking…", "", "is thinking…", ""]
    assert "".join(fake.streamer.appended) == "Sunny."
    assert fake.streamer.stopped


async def test_refused_steps_fall_back_to_text_and_the_status_line(monkeypatch):
    monkeypatch.setattr(
        consumer_mod.RunService, "stream", _log(*_thinking_then_tool_then_answer())
    )
    _patch_status(monkeypatch, RunStatus.success)
    _patch_thread_lookup(monkeypatch)
    fake = _FakeClient(refuse_chunks=True)
    consumer = SlackRunConsumer(_record(_slack_delivery()))
    consumer.client = fake

    await consumer.run()

    # Reopened without the plan option; the answer arrives in it.
    assert len(fake.streamers) == 2
    assert "task_display_mode" not in fake.streamer.kwargs
    assert fake.streamer.chunks == []
    assert "".join(fake.streamer.appended) == "Sunny."
    assert fake.streamer.stopped
    # The status line says what the step would have.
    assert "is using get_weather…" in fake.statuses


async def test_a_refused_status_line_is_given_up_on_and_the_answer_arrives(
    monkeypatch,
):
    monkeypatch.setattr(
        consumer_mod.RunService, "stream", _log(*_thinking_then_tool_then_answer())
    )
    _patch_status(monkeypatch, RunStatus.success)
    _patch_thread_lookup(monkeypatch)
    fake = _FakeClient(refuse_status=True)
    consumer = SlackRunConsumer(_record(_slack_delivery()))
    consumer.client = fake

    await consumer.run()

    assert fake.statuses == [] and not consumer._status_enabled
    assert "".join(fake.streamer.appended) == "Sunny."
    assert fake.streamer.stopped
    assert any("View in auxilia" in str(post) for post in fake.posts)


def _scope(interrupt, subagent_type=None):
    """A `load_interrupt_scope` stand-in: the located pending interrupt."""

    async def _load(_checkpointer, _thread_id):
        return SimpleNamespace(
            root=None,
            state=None,
            interrupt=interrupt,
            namespace="tools:x" if subagent_type else "",
            subagent_type=subagent_type,
        )

    return _load


def _interrupted_with(monkeypatch, requests, *, iid="ab" * 16):
    monkeypatch.setattr(
        consumer_mod.RunService,
        "stream",
        _log(*_text_message([], "model", "Ready."), status=RunStatus.interrupted),
    )
    _patch_status(monkeypatch, RunStatus.interrupted)

    @asynccontextmanager
    async def _checkpointer():
        yield SimpleNamespace(aget_tuple=lambda config: _async(None))

    monkeypatch.setattr(consumer_mod, "get_checkpointer", _checkpointer)
    monkeypatch.setattr(
        consumer_mod, "load_interrupt_scope", _scope(SimpleNamespace(id=iid, value={}))
    )
    monkeypatch.setattr(
        consumer_mod, "pending_approval_requests", lambda _root, _scope, **_: requests
    )
    return iid


async def _post_card_refusing(monkeypatch, refused, tool_name):
    """Run an interrupted turn against a Slack that refuses any card holding
    one of the `refused` fields; return the card that got through."""
    monkeypatch.setattr(consumer_mod, "_REFUSED_ICONS", set())
    _interrupted_with(
        monkeypatch,
        [{"tool_call_id": "c1", "tool_name": tool_name, "input": {"summary": "Go"}}],
    )
    consumer = SlackRunConsumer(_record(_slack_delivery()))
    fake = _FakeClient()
    post = fake.chat_postMessage

    async def _refuse(**kwargs):
        if any(f in block for block in kwargs.get("blocks", []) for f in refused):
            raise _slack_error("invalid_blocks")
        await post(**kwargs)

    fake.chat_postMessage = _refuse
    consumer.client = fake
    await consumer.run()
    (card,) = fake.posts[0]["blocks"]
    return card


async def test_a_card_shows_the_servers_logo(monkeypatch):
    card = await _post_card_refusing(monkeypatch, (), "github_search")
    assert card["icon"]["image_url"] == "https://icons.example/github.png"
    assert card["title"]["text"] == "Search"


async def test_a_refused_logo_gives_way_to_the_workspace_emoji(monkeypatch):
    # `bigquery` is an emoji of the workspace (conftest); `github` is not.
    monkeypatch.setattr(
        consumer_mod,
        "load_server_icons",
        AsyncMock(return_value={"BigQuery": "https://icons.example/bq.png"}),
    )
    card = await _post_card_refusing(monkeypatch, ("icon",), "BigQuery_run")
    assert "icon" not in card and card["title"]["text"] == ":bigquery: Run"
    assert {"https://icons.example/bq.png"} == consumer_mod._REFUSED_ICONS


async def test_without_logo_or_emoji_a_generic_icon_then_none(monkeypatch):
    card = await _post_card_refusing(monkeypatch, ("icon",), "github_search")
    assert card["slack_icon"] == {"type": "icon", "name": "code"}
    assert card["title"]["text"] == "Search"

    bare = await _post_card_refusing(
        monkeypatch, ("icon", "slack_icon"), "github_search"
    )
    assert "icon" not in bare and "slack_icon" not in bare
    assert bare["title"]["text"] == "Search"
    assert "slack_icon:code" in consumer_mod._REFUSED_ICONS


async def test_consumer_posts_approval_blocks_on_interrupt(monkeypatch):
    monkeypatch.setattr(
        consumer_mod.RunService, "stream", _log(status=RunStatus.interrupted)
    )
    _patch_status(monkeypatch, RunStatus.interrupted)

    @asynccontextmanager
    async def _checkpointer():
        yield SimpleNamespace(aget_tuple=lambda config: _async(None))

    monkeypatch.setattr(consumer_mod, "get_checkpointer", _checkpointer)
    monkeypatch.setattr(
        consumer_mod, "load_interrupt_scope", _scope(SimpleNamespace(id=None, value={}))
    )
    monkeypatch.setattr(
        consumer_mod,
        "pending_approval_requests",
        lambda _root, _scope, **_: [
            {
                "tool_call_id": "call_1",
                "tool_name": "get_weather",
                "input": {"city": "Paris"},
            }
        ],
    )

    consumer = SlackRunConsumer(_record(_slack_delivery()))
    fake = _FakeClient()
    consumer.client = fake
    await consumer.run()

    assert fake.streamer.stopped
    assert len(fake.posts) == 1
    action_ids = [
        el.get("action_id")
        for block in card_blocks(fake.posts[0])
        if block.get("type") == "actions"
        for el in block.get("elements", [])
    ]
    assert "tool_approve" in action_ids
    assert "tool_reject" in action_ids


async def test_approval_cards_carry_the_interrupt_id_block_id(monkeypatch):
    """Each card is tied to the checkpoint's interrupt id via its block_id —
    the key the batch-resume logic reads back (P3-6)."""
    monkeypatch.setattr(
        consumer_mod.RunService, "stream", _log(status=RunStatus.interrupted)
    )
    _patch_status(monkeypatch, RunStatus.interrupted)

    @asynccontextmanager
    async def _checkpointer():
        yield SimpleNamespace(aget_tuple=lambda config: _async(None))

    monkeypatch.setattr(consumer_mod, "get_checkpointer", _checkpointer)
    iid = "ab" * 16
    monkeypatch.setattr(
        consumer_mod,
        "load_interrupt_scope",
        _scope(SimpleNamespace(id=iid, value={}), subagent_type="mailer"),
    )
    monkeypatch.setattr(
        consumer_mod,
        "pending_approval_requests",
        lambda _root, _scope, **_: [
            {"tool_call_id": "call_1", "tool_name": "t", "input": {}}
        ],
    )

    consumer = SlackRunConsumer(_record(_slack_delivery()))
    fake = _FakeClient()
    consumer.client = fake
    await consumer.run()

    blocks = card_blocks(fake.posts[0])
    actions = next(b for b in blocks if b.get("type") == "actions")
    assert actions["block_id"] == f"hitl:{iid}:call_1"
    # A subagent's request says which subagent asked.
    assert "Requested by subagent mailer" in blocks[0]["text"]["text"]
    # No top-level text (Slack would print it above the card).
    # In Slack's approval schema, for the approver's Activity feed; and the
    # session is marked as waiting on them.
    assert fake.posts[0]["metadata"] == {
        "event_type": "approval",
        "event_payload": {
            "approval_type": "tool_use",
            "title": "Approve t for mailer?",
            "source": {"ref_id": "call_1"},
            "approvers": [_slack_delivery()["slack_user_id"]],
        },
    }
    assert fake.session_statuses == ["suspended"]
    assert "text" not in fake.posts[0]
    assert fake.posts[0]["attachments"][0]["fallback"] == "Approve t for mailer?"


async def test_consumer_posts_failure_notice_on_error(monkeypatch):
    monkeypatch.setattr(
        consumer_mod.RunService, "stream", _log(status=RunStatus.error, error="boom")
    )
    _patch_status(monkeypatch, RunStatus.error, "boom")

    consumer = SlackRunConsumer(_record(_slack_delivery()))
    fake = _FakeClient()
    consumer.client = fake
    await consumer.run()

    assert fake.streamer.stopped
    # The failure is surfaced inline on the streaming message…
    assert any("Error: boom" in text for text in fake.streamer.appended)
    # …and as the generic notice.
    assert len(fake.posts) == 1
    assert "something went wrong" in fake.posts[0]["text"].lower()


async def test_cancelled_runs_stay_silent(monkeypatch):
    """The protocol terminal folds a Stop into `completed`; the durable record
    tells them apart, and a user Stop must not post the auxilia link."""
    monkeypatch.setattr(
        consumer_mod.RunService, "stream", _log(status=RunStatus.cancelled)
    )
    _patch_status(monkeypatch, RunStatus.cancelled)

    consumer = SlackRunConsumer(_record(_slack_delivery()))
    fake = _FakeClient()
    consumer.client = fake
    await consumer.run()

    assert fake.streamer.stopped
    assert fake.posts == []


async def test_consumer_posts_connect_prompt_on_reauth_gated_error(monkeypatch):
    """A run refused by the worker's OAuth pre-flight must surface the
    Connect button in the Slack thread, not the generic failure notice."""
    from app.runtime.runs.state import MCP_REAUTH_ERROR

    monkeypatch.setattr(
        consumer_mod.RunService,
        "stream",
        _log(status=RunStatus.error, error=MCP_REAUTH_ERROR),
    )
    _patch_status(monkeypatch, RunStatus.error, MCP_REAUTH_ERROR)
    _patch_thread_lookup(monkeypatch)
    asked: list = []

    async def _blocks(db, agent_id, user_id, channel, thread_ts):
        asked.append((agent_id, user_id, channel, thread_ts))
        return [{"type": "section", "text": "Connect Notion"}]

    monkeypatch.setattr(consumer_mod, "connect_prompt_blocks", _blocks)

    record = _record(_slack_delivery())
    consumer = SlackRunConsumer(record)
    fake = _FakeClient()
    consumer.client = fake
    await consumer.run()

    assert len(fake.posts) == 1
    assert "Connect Notion" in str(fake.posts[0]["blocks"])
    # For the thread's agent and the user whose run was refused — who need not
    # be the thread's creator ("user-1") — reporting back to this thread.
    assert asked == [("agent-1", record.user_id, "C1", "t1")]


async def test_consumer_posts_failure_notice_when_stream_crashes(monkeypatch):
    def _boom(*_args, **_kwargs):
        raise RuntimeError("redis gone")

    monkeypatch.setattr(consumer_mod.RunService, "stream", _boom)

    consumer = SlackRunConsumer(_record(_slack_delivery()))
    fake = _FakeClient()
    consumer.client = fake
    # A crash mid-delivery is handled: the thread gets a notice, not silence.
    await consumer.run()

    assert any("something went wrong" in p["text"].lower() for p in fake.posts)


async def test_non_terminal_record_after_the_log_ends_posts_the_failure_notice(
    monkeypatch,
):
    """The log ended but the record isn't terminal (a producer this build can't
    reconcile with): the thread must not be left with only a stopped
    streaming message."""
    monkeypatch.setattr(consumer_mod.RunService, "stream", _log())
    _patch_status(monkeypatch, None)

    consumer = SlackRunConsumer(_record(_slack_delivery()))
    fake = _FakeClient()
    consumer.client = fake
    await consumer.run()

    assert fake.streamer.stopped
    assert len(fake.posts) == 1
    assert "something went wrong" in fake.posts[0]["text"]


async def test_legacy_log_entries_are_ignored(monkeypatch):
    """A run in flight during the deploy has pre-protocol SSE entries in its
    log; they must be skipped, and the run still ends cleanly."""

    async def _gen(*_args, **_kwargs):
        yield 'event: messages\ndata: [{"type": "AIMessageChunk", "content": "Hi", "id": "a"}, {}]\n\n'
        yield encode_terminal("success")

    monkeypatch.setattr(consumer_mod.RunService, "stream", _gen)
    _patch_status(monkeypatch, RunStatus.success)
    _patch_thread_lookup(monkeypatch)

    consumer = SlackRunConsumer(_record(_slack_delivery()))
    fake = _FakeClient()
    consumer.client = fake
    await consumer.run()

    assert fake.streamer.appended == []
    assert any("View in auxilia" in str(p["blocks"]) for p in fake.posts)


async def _async(value):
    return value
