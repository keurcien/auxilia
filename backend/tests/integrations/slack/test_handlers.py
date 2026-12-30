"""Tests for the thin Slack web tier — turns enqueue durable runs."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from slack_sdk.errors import SlackRequestError

import app.integrations.slack.handlers as handlers_mod
from app.exceptions import DomainValidationError
from app.integrations.slack.blocks import (
    approval_card,
    build_tool_approval_blocks,
    build_tool_approval_card,
    card_blocks,
)
from app.integrations.slack.handlers import _extract_decision
from app.integrations.slack.models import SlackEvent


class _RecordingClient:
    def __init__(self):
        self.updated: dict = {}

    async def chat_update(self, **kwargs):
        self.updated = kwargs


def _context_text(blocks: list[dict]) -> str:
    return " ".join(
        el.get("text", "")
        for b in blocks
        if b.get("type") == "context"
        for el in b.get("elements", [])
    )


async def test_approval_card_is_a_title_the_summary_and_two_buttons():
    blocks = build_tool_approval_blocks(
        "call_1",
        {"summary": "Counting <all> orders", "query": "SELECT 1"},
        tool_name="BigQuery_execute_sql",
        server_names=["BigQuery"],
    )
    assert [b["type"] for b in blocks] == ["section", "actions"]
    # The model's summary, then the tool it is about to call.
    assert blocks[0]["text"]["text"] == (
        "*Approval needed*\nCounting &lt;all&gt; orders\n`BigQuery › execute_sql`"
    )
    assert [e["text"]["text"] for e in blocks[1]["elements"]] == ["Approve", "Deny"]
    # Not its arguments.
    assert "SELECT" not in str(blocks)
    # A pending card carries no decision.
    assert _extract_decision({"blocks": blocks}) is None
    # Posted as an attachment (the bar down its left edge), and read back
    # from there as from a card posted before the bar.
    message = {"attachments": approval_card(blocks)}
    assert card_blocks(message) == blocks
    assert card_blocks({"blocks": blocks}) == blocks
    assert card_blocks(SimpleNamespace(blocks=blocks)) == blocks


async def test_approval_card_without_a_summary_names_the_tool_and_its_arguments():
    # Otherwise the approver would have nothing to go on.
    blocks = build_tool_approval_blocks(
        "call_1", {"a": 1}, tool_name="github_create_issue", server_names=["github"]
    )
    assert blocks[0]["text"]["text"] == (
        "*Approval needed*\nApprove the call to `github › create_issue`?"
    )
    assert "*a*" in blocks[1]["text"]["text"]
    by_subagent = build_tool_approval_blocks(
        "call_1", {"summary": "Sending it"}, subagent="mailer"
    )
    assert "Requested by subagent mailer" in by_subagent[0]["text"]["text"]


async def test_native_card_is_read_and_settled_like_any_other_card():
    card = build_tool_approval_card(
        "call_1",
        {"summary": "Counting orders"},
        interrupt_id=IID,
        subagent="mailer",
        tool_name="Big_Query_execute_sql",
        server_names=["Big Query"],
        server_icons={"Big Query": "https://icons.example/bq.png"},
    )
    assert card["type"] == "card" and "body" not in card
    # The server as the card's icon, the tool as its title, the summary under.
    assert card["icon"] == {
        "type": "image",
        "image_url": "https://icons.example/bq.png",
        "alt_text": "Big Query",
    }
    assert card["title"] == {"type": "mrkdwn", "text": "Execute sql", "verbatim": False}
    assert card["subtitle"]["text"] == "Counting orders"
    builtin = build_tool_approval_card(
        "call_1", {"summary": "x"}, interrupt_id=IID, tool_name="write_file"
    )
    assert builtin["title"]["text"] == "Write file" and "icon" not in builtin

    # A server without a logo: its emoji in front of the title, where the
    # workspace has one; a generic icon otherwise.
    def _no_logo(emoji):
        return build_tool_approval_card(
            "call_1",
            {"summary": "x"},
            interrupt_id=IID,
            tool_name="Big_Query_execute_sql",
            server_names=["Big Query"],
            emoji=emoji,
        )

    with_emoji = _no_logo({"big_query"})
    assert with_emoji["title"]["text"] == ":big_query: Execute sql"
    assert "icon" not in with_emoji and "slack_icon" not in with_emoji
    generic = _no_logo(set())
    assert generic["title"]["text"] == "Execute sql"
    assert generic["slack_icon"] == {"type": "icon", "name": "code"}
    assert [b["text"]["text"] for b in card["actions"]] == ["Deny", "Approve"]
    assert "mailer" in card["subtext"]["text"]
    # No summary, or no interrupt id: the plain card takes over.
    assert build_tool_approval_card("call_1", {"a": 1}, interrupt_id=IID) is None
    assert build_tool_approval_card("call_1", {"summary": "x"}) is None

    # Read as the pending actions block the approval logic knows.
    message = {"blocks": [card], "ts": "1.1"}
    assert handlers_mod._card_interrupt_id(card_blocks(message)) == IID
    assert handlers_mod._addressed_cards([message], IID) == ({}, True)

    # Answered: still a card, without buttons, and read back as decided.
    client = _RecordingClient()
    await handlers_mod._update_approval_message(
        client, "C1", "1.1", card_blocks(message), "reject"
    )
    (settled,) = client.updated["blocks"]
    # Deny / Approve gave way to one inert button reading the decision; the
    # rest of the card is as it was.
    assert settled["type"] == "card"
    assert settled["subtitle"]["text"] == "Counting orders"
    (button,) = settled["actions"]
    assert button["text"]["text"] == "Denied" and "style" not in button
    assert button["action_id"] == "tool_decided"
    decided = {"blocks": [settled], "ts": "1.1"}
    assert handlers_mod._addressed_cards([decided], IID) == (
        {"call_1": "reject"},
        False,
    )
    # No longer pending, and a click on the inert button is not an answer.
    assert not handlers_mod._is_pending(decided)
    assert handlers_mod._card_interrupt_id(card_blocks(decided)) is None

    await handlers_mod._update_approval_message(
        client, "C1", "1.1", card_blocks(message), "approve"
    )
    (approved,) = client.updated["blocks"][0]["actions"]
    assert approved["text"]["text"] == "Approved" and approved["style"] == "primary"


async def test_approval_decision_round_trips_through_context_block():
    blocks = build_tool_approval_blocks("call_1", {"a": 1})
    msg = {"blocks": blocks}
    # Pending: no decision yet, buttons present.
    assert _extract_decision(msg) is None

    client = _RecordingClient()
    await handlers_mod._update_approval_message(
        client, "C1", "111.1", blocks, "approve"
    )
    updated = card_blocks(client.updated)

    # Decision lands in a context block; the buttons are gone.
    assert ":white_check_mark:" in _context_text(updated)
    assert not any(b.get("type") == "actions" for b in updated)
    assert _extract_decision({"blocks": updated}) == "approve"


def _patch_run_service(monkeypatch, *, raises: Exception | None = None):
    """Replace RunService with a recorder; returns the captured create kwargs."""
    captured: dict = {}

    class _FakeRunService:
        def __init__(self, *args, **kwargs):
            pass

        async def create(self, **kwargs):
            if raises is not None:
                raise raises
            captured.update(kwargs)
            return SimpleNamespace(id="run-1")

    monkeypatch.setattr(handlers_mod, "RunService", _FakeRunService)
    return captured


async def test_enqueue_builds_slack_delivery_and_passes_input(monkeypatch):
    captured = _patch_run_service(monkeypatch)

    await handlers_mod._enqueue_slack_run(
        thread_id="t1",
        user_id="u1",
        channel_id="C1",
        slack_user_id="U1",
        team_id="T1",
        input={"messages": [{"type": "human", "content": "hi"}]},
    )

    assert captured["thread_id"] == "t1"
    assert captured["user_id"] == "u1"
    assert captured["input"] == {"messages": [{"type": "human", "content": "hi"}]}
    assert captured["command"] is None
    assert captured["delivery"] == {
        "channel": "slack",
        "channel_id": "C1",
        "thread_ts": "t1",
        "slack_user_id": "U1",
        "team_id": "T1",
    }


async def test_enqueue_passes_resume_command(monkeypatch):
    captured = _patch_run_service(monkeypatch)

    await handlers_mod._enqueue_slack_run(
        thread_id="t1",
        user_id="u1",
        channel_id="C1",
        slack_user_id="U1",
        team_id=None,
        command={"resume": {"decisions": [{"type": "approve"}]}},
    )

    assert captured["command"] == {"resume": {"decisions": [{"type": "approve"}]}}
    assert captured["input"] is None


async def test_readiness_gap_delegates_to_describe_readiness(monkeypatch):
    """The gate's contract: project readiness['ready'] for the given user.
    Its hand-rolled predecessor was always-ready because of an untested bug."""
    from uuid import uuid4

    agent_id = uuid4()
    seen: list = []

    async def _readiness(self, aid, user_id):
        seen.append((aid, user_id))
        return {"ready": False, "disconnected_servers": ["s"], "status": "disconnected"}

    monkeypatch.setattr(handlers_mod.AgentService, "__init__", lambda self, db: None)
    monkeypatch.setattr(handlers_mod.AgentService, "describe_readiness", _readiness)
    # Not ready: the servers to connect, handed on to the prompt unprobed.
    assert await handlers_mod._readiness_gap(str(agent_id), "u1", None) == ["s"]
    # str agent_id converted to UUID; probed for the given user.
    assert seen == [(agent_id, "u1")]


async def test_readiness_gap_fails_open_on_infra_errors(monkeypatch):
    async def _boom(self, aid, user_id):
        raise ConnectionError("redis down")

    monkeypatch.setattr(handlers_mod.AgentService, "describe_readiness", _boom)
    monkeypatch.setattr(handlers_mod.AgentService, "__init__", lambda self, db: None)
    from uuid import uuid4

    assert await handlers_mod._readiness_gap(str(uuid4()), "u1", None) is None


def _resume_fixture(monkeypatch, *, ready: bool, created: bool = True):
    thread = SimpleNamespace(agent_id="a1")

    class _Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def get(self, model, pk):
            return thread

    prompts: list = []
    enqueued: list = []

    async def _user(_):
        return SimpleNamespace(id="u1")

    async def _gap(*_):
        return None if ready else ["s1"]

    async def _prompt(client, channel, thread_ts, agent_id, user_id, db, disconnected):
        assert disconnected == ["s1"]
        prompts.append((agent_id, user_id))

    async def _enqueue(**kwargs):
        enqueued.append(kwargs)
        return created

    async def _noop_status(**kwargs):
        return None

    monkeypatch.setattr(handlers_mod, "resolve_user", _user)
    monkeypatch.setattr(handlers_mod, "AsyncSessionLocal", lambda: _Session())
    monkeypatch.setattr(handlers_mod, "_readiness_gap", _gap)
    monkeypatch.setattr(handlers_mod, "_post_connect_prompt", _prompt)
    monkeypatch.setattr(handlers_mod, "_enqueue_slack_run", _enqueue)
    client = SimpleNamespace(assistant_threads_setStatus=_noop_status)
    return client, prompts, enqueued


async def test_resume_agent_prompts_reconnect_when_mcp_unauthorized(monkeypatch):
    """An approval clicked after the user's OAuth expired must post the
    connect prompt, not enqueue a doomed run."""
    client, prompts, enqueued = _resume_fixture(monkeypatch, ready=False)
    payload = SimpleNamespace(user=SimpleNamespace(id="U1"), team=None)

    await handlers_mod._resume_agent(
        client, payload, "C1", "111.1", {"resume": {"decisions": [{"type": "approve"}]}}
    )

    # For this agent, and as the resolved auxilia user: the buttons are links
    # that only work for that account.
    assert prompts == [("a1", "u1")]
    assert enqueued == []


async def test_resume_agent_enqueues_resume_when_ready(monkeypatch):
    client, prompts, enqueued = _resume_fixture(monkeypatch, ready=True)
    payload = SimpleNamespace(user=SimpleNamespace(id="U1"), team={"id": "T1"})

    command = {
        "resume": {
            "interrupt_id": "ab" * 16,
            "decisions": [{"tool_call_id": "call_1", "type": "approve"}],
        }
    }
    resumed = await handlers_mod._resume_agent(client, payload, "C1", "111.1", command)

    assert resumed is True
    assert prompts == []
    assert len(enqueued) == 1
    assert enqueued[0]["command"] == command
    assert enqueued[0]["team_id"] == "T1"


async def test_resume_agent_is_not_resumed_when_the_enqueue_was_skipped(monkeypatch):
    """Another run holds the thread: nothing was enqueued, so the caller must
    keep the cards rather than delete the only way to answer."""
    client, _prompts, enqueued = _resume_fixture(monkeypatch, ready=True, created=False)
    payload = SimpleNamespace(user=SimpleNamespace(id="U1"), team=None)

    resumed = await handlers_mod._resume_agent(
        client, payload, "C1", "111.1", {"resume": {"decisions": []}}
    )

    assert len(enqueued) == 1
    assert resumed is False


async def test_enqueue_swallows_active_run_conflict(monkeypatch):
    _patch_run_service(monkeypatch, raises=DomainValidationError("active run"))

    # A duplicate that loses the per-thread mutex race must not raise — the
    # webhook still needs to ack cleanly.
    await handlers_mod._enqueue_slack_run(
        thread_id="t1",
        user_id="u1",
        channel_id="C1",
        slack_user_id="U1",
        team_id=None,
        input={"messages": []},
    )


# ---------------------------------------------------------------------------
# Block-id protocol (P3-6): the card is tied to the checkpoint's interrupt id
# ---------------------------------------------------------------------------

IID = "ab" * 16
OTHER_IID = "cd" * 16


def _card(tool_call_id, iid=IID):
    blocks = build_tool_approval_blocks(tool_call_id, {}, interrupt_id=iid)
    return {"attachments": approval_card(blocks)}


async def _decided_card(tool_call_id, decision, iid=IID):
    client = _RecordingClient()
    blocks = build_tool_approval_blocks(tool_call_id, {}, interrupt_id=iid)
    await handlers_mod._update_approval_message(client, "C1", "1.1", blocks, decision)
    return {"attachments": client.updated["attachments"]}


def test_block_id_round_trips_the_decision():
    blocks = build_tool_approval_blocks("call_1", {}, interrupt_id=IID)
    actions = next(b for b in blocks if b["type"] == "actions")
    assert handlers_mod._parse_hitl_block_id(actions["block_id"], decided=False) == (
        IID,
        "call_1",
        None,
    )
    assert handlers_mod._card_interrupt_id(blocks) == IID


async def test_decided_marker_carries_the_decision_in_its_block_id():
    msg = await _decided_card("call_1", "approve")
    marker = next(
        b
        for b in card_blocks(msg)
        if b["type"] == "context" and b["block_id"].startswith("hitl:")
    )
    assert handlers_mod._parse_hitl_block_id(marker["block_id"], decided=True) == (
        IID,
        "call_1",
        "approve",
    )
    # The emoji is still there, but purely as presentation.
    assert ":white_check_mark:" in _context_text(card_blocks(msg))


def test_parse_tolerates_colons_in_tool_call_ids():
    # Decided marker: the decision is always the appended last segment, so a
    # tool_call_id containing ':' survives.
    assert handlers_mod._parse_hitl_block_id(
        f"hitl:{IID}:mcp:tool:1:reject", decided=True
    ) == (IID, "mcp:tool:1", "reject")
    # Pending actions block: never split a suffix — a tool_call_id that itself
    # ends in ':approve' must not read as decided.
    assert handlers_mod._parse_hitl_block_id(
        f"hitl:{IID}:mcp:tool:approve", decided=False
    ) == (IID, "mcp:tool:approve", None)
    assert handlers_mod._parse_hitl_block_id("not-hitl", decided=False) is None
    assert handlers_mod._parse_hitl_block_id(None, decided=True) is None


async def test_pending_card_with_decisionlike_tool_call_id_stays_pending():
    """cubic P2: a pending actions block whose tool_call_id ends in ':approve'
    must count as pending, not decided — the block type decides, not the tail."""
    messages = [_card("call:approve")]
    decided, any_pending = handlers_mod._addressed_cards(messages, IID)
    assert decided == {}
    assert any_pending is True


async def test_addressed_batch_is_identified_not_guessed():
    """An interleaved non-approval message and a card from an older interrupt
    must not affect the batch — the contiguity heuristic did both wrong."""
    interrupt = handlers_mod.PendingInterrupt(id=IID, value={})
    requests = [
        {"tool_call_id": "call_1", "tool_name": "a", "input": {}},
        {"tool_call_id": "call_2", "tool_name": "b", "input": {}},
    ]
    messages = [
        await _decided_card("call_9", "approve", iid=OTHER_IID),  # older batch
        await _decided_card("call_1", "approve"),
        {"text": "something went wrong, retry"},  # interleaved notice
        await _decided_card("call_2", "reject"),
    ]

    command = handlers_mod._collect_batch_command(
        messages, interrupt, requests, allow_legacy=False
    )

    assert command == {
        "resume": {
            "interrupt_id": IID,
            "decisions": [
                {"tool_call_id": "call_1", "type": "approve"},
                {"tool_call_id": "call_2", "type": "reject"},
            ],
        }
    }


async def test_addressed_batch_waits_while_a_card_is_pending():
    interrupt = handlers_mod.PendingInterrupt(id=IID, value={})
    requests = [
        {"tool_call_id": "call_1", "tool_name": "a", "input": {}},
        {"tool_call_id": "call_2", "tool_name": "b", "input": {}},
    ]
    messages = [await _decided_card("call_1", "approve"), _card("call_2")]
    assert (
        handlers_mod._collect_batch_command(
            messages, interrupt, requests, allow_legacy=False
        )
        is None
    )


async def test_addressed_batch_with_a_vanished_card_never_resumes():
    interrupt = handlers_mod.PendingInterrupt(id=IID, value={})
    requests = [
        {"tool_call_id": "call_1", "tool_name": "a", "input": {}},
        {"tool_call_id": "call_2", "tool_name": "b", "input": {}},
    ]
    messages = [await _decided_card("call_1", "approve")]  # call_2's card deleted
    assert (
        handlers_mod._collect_batch_command(
            messages, interrupt, requests, allow_legacy=False
        )
        is None
    )


def test_legacy_cards_fall_back_to_the_emoji_scan():
    """Cards posted before the block-id protocol resume positionally — but
    only while the checkpoint's interrupt is id-less too, so the scan can't
    be replaying decisions onto an identifiable interrupt they may not answer."""
    interrupt = handlers_mod.PendingInterrupt(id=None, value={})
    requests = [{"tool_call_id": "call_1", "tool_name": "a", "input": {}}]
    legacy_decided = {
        "blocks": [
            {
                "type": "context",
                "elements": [{"type": "mrkdwn", "text": ":white_check_mark: Approved"}],
            }
        ]
    }
    command = handlers_mod._collect_batch_command(
        [legacy_decided], interrupt, requests, allow_legacy=True
    )
    assert command == {"resume": {"decisions": [{"type": "approve"}]}}


def test_legacy_scan_never_touches_an_identifiable_interrupt():
    """cubic P1 (round 2): even a legacy *click* (allow_legacy=True) must not
    resume an id-bearing interrupt from emoji-scanned cards — same-size older
    batches would be replayed onto it positionally."""
    interrupt = handlers_mod.PendingInterrupt(id=IID, value={})
    requests = [{"tool_call_id": "call_1", "tool_name": "a", "input": {}}]
    legacy_decided = {
        "blocks": [
            {
                "type": "context",
                "elements": [{"type": "mrkdwn", "text": ":white_check_mark: Approved"}],
            }
        ]
    }
    assert (
        handlers_mod._collect_batch_command(
            [legacy_decided], interrupt, requests, allow_legacy=True
        )
        is None
    )


async def test_legacy_click_on_identifiable_interrupt_points_to_the_web_ui(
    monkeypatch,
):
    """A pre-block-id card against an interrupt the checkpoint identifies:
    unprovable — the card keeps its buttons and the user is sent to the web."""

    async def _state(thread_id):
        return (
            handlers_mod.PendingInterrupt(id=IID, value={}),
            [{"tool_call_id": "call_1", "tool_name": "t", "input": {}}],
        )

    resumed: list = []
    updates: list = []
    posts: list = []

    async def _resume(*args, **kwargs):
        resumed.append(args)

    async def _update(*args, **kwargs):
        updates.append(args)

    async def _post(**kwargs):
        posts.append(kwargs)

    monkeypatch.setattr(handlers_mod, "_pending_hitl_state", _state)
    monkeypatch.setattr(handlers_mod, "_resume_agent", _resume)
    monkeypatch.setattr(handlers_mod, "_update_approval_message", _update)
    monkeypatch.setattr(
        handlers_mod,
        "AsyncWebClient",
        lambda **_: SimpleNamespace(chat_postMessage=_post),
    )

    legacy_blocks = build_tool_approval_blocks("call_1", {})  # no interrupt_id
    await handlers_mod.handle_interaction(_interaction_payload(legacy_blocks))

    assert resumed == []
    assert updates == []  # buttons stay — the card is never marked
    assert len(posts) == 1
    assert "auxilia" in posts[0]["text"]


async def test_id_tagged_click_never_falls_back_to_the_emoji_scan():
    """cubic P1: with the current interrupt's tagged cards gone, older legacy
    decided cards must not be replayed onto it — unresolved, web UI takes over."""
    interrupt = handlers_mod.PendingInterrupt(id=IID, value={})
    requests = [{"tool_call_id": "call_1", "tool_name": "a", "input": {}}]
    stale_legacy = {
        "blocks": [
            {
                "type": "context",
                "elements": [{"type": "mrkdwn", "text": ":white_check_mark: Approved"}],
            }
        ]
    }
    assert (
        handlers_mod._collect_batch_command(
            [stale_legacy], interrupt, requests, allow_legacy=False
        )
        is None
    )


def test_legacy_scan_requires_the_decision_count_to_match():
    """A legacy batch whose size disagrees with the pending requests answers
    some other batch — never resume with it."""
    interrupt = handlers_mod.PendingInterrupt(id=None, value={})
    requests = [
        {"tool_call_id": "call_1", "tool_name": "a", "input": {}},
        {"tool_call_id": "call_2", "tool_name": "b", "input": {}},
    ]
    one_legacy_decision = {
        "blocks": [
            {
                "type": "context",
                "elements": [{"type": "mrkdwn", "text": ":white_check_mark: Approved"}],
            }
        ]
    }
    assert (
        handlers_mod._collect_batch_command(
            [one_legacy_decision], interrupt, requests, allow_legacy=True
        )
        is None
    )


def _interaction_payload(blocks):
    return SimpleNamespace(
        actions=[SimpleNamespace(action_id="tool_approve", value="call_1")],
        container=SimpleNamespace(
            channel_id="C1", thread_ts="111.1", message_ts="222.2"
        ),
        channel=None,
        message=SimpleNamespace(blocks=blocks),
        user=SimpleNamespace(id="U1"),
        team=None,
    )


async def test_answered_cards_leave_the_thread_once_the_run_resumes():
    # The answer that follows shows each call as a step, approved or denied.
    approved = {**await _decided_card("call_1", "approve"), "ts": "1.1"}
    rejected = {**await _decided_card("call_2", "reject"), "ts": "1.2"}
    other = {**await _decided_card("call_3", "approve"), "ts": "1.3"}
    for block in card_blocks(other):
        if block.get("block_id", "").startswith("hitl:"):
            block["block_id"] = block["block_id"].replace(IID, OTHER_IID)
    deleted: list = []

    class _Client:
        async def chat_delete(self, *, channel, ts):
            deleted.append((channel, ts))

    await handlers_mod._remove_answered_cards(
        _Client(),
        "C1",
        [approved, rejected, other, {"ts": "1.4"}],
        IID,
        clicked_ts="1.1",
    )
    assert deleted == [("C1", "1.1"), ("C1", "1.2")]


def _click_client(messages, calls):
    async def _replies(**_):
        return {"messages": messages}

    async def _update(**kwargs):
        calls.append(("update", kwargs["ts"], kwargs))

    async def _delete(*, channel, ts):
        calls.append(("delete", ts))

    return SimpleNamespace(
        conversations_replies=_replies, chat_update=_update, chat_delete=_delete
    )


async def _click(monkeypatch, messages, requests, *, resumed=True):
    calls: list = []

    async def _state(thread_id):
        return handlers_mod.PendingInterrupt(id=IID, value={}), requests

    async def _resume(*args, **kwargs):
        calls.append(("resume", args[-1]))
        return resumed

    monkeypatch.setattr(handlers_mod, "_pending_hitl_state", _state)
    monkeypatch.setattr(handlers_mod, "_resume_agent", _resume)
    monkeypatch.setattr(
        handlers_mod, "AsyncWebClient", lambda **_: _click_client(messages, calls)
    )
    clicked = next(m for m in messages if m["ts"] == "222.2")
    payload = _interaction_payload(clicked.get("blocks", []))
    payload.message.attachments = clicked.get("attachments", [])
    await handlers_mod.handle_interaction(payload)
    return calls


def _request(tool_call_id):
    return {"tool_call_id": tool_call_id, "tool_name": "t", "input": {}}


async def test_the_click_that_completes_the_batch_removes_the_card_unmarked(
    monkeypatch,
):
    card = {**_card("call_1"), "ts": "222.2"}
    calls = await _click(monkeypatch, [card], [_request("call_1")])
    # Resumed with the decision, then gone — never updated to "Approved".
    assert [c[0] for c in calls] == ["resume", "delete"]
    assert calls[0][1]["resume"]["decisions"] == [
        {"tool_call_id": "call_1", "type": "approve"}
    ]


async def test_a_click_with_cards_still_waiting_marks_the_card(monkeypatch):
    cards = [{**_card("call_1"), "ts": "222.2"}, {**_card("call_2"), "ts": "333.3"}]
    calls = await _click(monkeypatch, cards, [_request("call_1"), _request("call_2")])
    assert [c[:2] for c in calls] == [("update", "222.2")]


async def test_a_resume_that_did_not_start_leaves_the_card_marked(monkeypatch):
    card = {**_card("call_1"), "ts": "222.2"}
    calls = await _click(monkeypatch, [card], [_request("call_1")], resumed=False)
    assert [c[0] for c in calls] == ["resume", "update"]


async def test_stale_click_marks_the_card_and_never_resumes(monkeypatch):
    """A click on a card whose interrupt was already resolved elsewhere (web,
    another batch) must not resume whatever the thread pends on now."""
    resumed: list = []

    async def _no_state(thread_id):
        return None  # nothing pending on the checkpoint

    async def _resume(*args, **kwargs):
        resumed.append(args)

    monkeypatch.setattr(handlers_mod, "_pending_hitl_state", _no_state)
    monkeypatch.setattr(handlers_mod, "_resume_agent", _resume)
    updates: list = []

    async def _update(client, channel_id, message_ts, blocks, decision, **_):
        updates.append(decision)

    monkeypatch.setattr(handlers_mod, "_update_approval_message", _update)

    await handlers_mod.handle_interaction(
        _interaction_payload(card_blocks(_card("call_1")))
    )

    assert updates == ["stale"]
    assert resumed == []


async def test_click_on_an_older_batch_card_is_stale(monkeypatch):
    """A *different* interrupt pends: the old card is marked, the new batch
    is untouched."""

    async def _state(thread_id):
        return (
            handlers_mod.PendingInterrupt(id=OTHER_IID, value={}),
            [{"tool_call_id": "call_7", "tool_name": "t", "input": {}}],
        )

    resumed: list = []

    async def _resume(*args, **kwargs):
        resumed.append(args)

    updates: list = []

    async def _update(client, channel_id, message_ts, blocks, decision, **_):
        updates.append(decision)

    monkeypatch.setattr(handlers_mod, "_pending_hitl_state", _state)
    monkeypatch.setattr(handlers_mod, "_resume_agent", _resume)
    monkeypatch.setattr(handlers_mod, "_update_approval_message", _update)

    await handlers_mod.handle_interaction(
        _interaction_payload(card_blocks(_card("call_1")))
    )

    assert updates == ["stale"]
    assert resumed == []


async def test_resume_agent_reports_a_lost_race_as_already_handled(monkeypatch):
    """`RunService.create` is the stale backstop; the Slack thread hears about
    it instead of failing silently."""
    from app.exceptions import StaleApprovalError

    client, _prompts, _enqueued = _resume_fixture(monkeypatch, ready=True)

    async def _stale_enqueue(**kwargs):
        raise StaleApprovalError("already handled")

    posts: list = []

    async def _post(**kwargs):
        posts.append(kwargs)

    monkeypatch.setattr(handlers_mod, "_enqueue_slack_run", _stale_enqueue)
    client.chat_postMessage = _post
    payload = SimpleNamespace(user=SimpleNamespace(id="U1"), team=None)

    await handlers_mod._resume_agent(
        client,
        payload,
        "C1",
        "111.1",
        {"resume": {"interrupt_id": IID, "decisions": []}},
    )

    assert len(posts) == 1
    assert "already handled" in posts[0]["text"].lower()


@pytest.mark.parametrize(
    "failure",
    [
        ValueError("incomplete history"),
        SlackRequestError("connection failed"),
        TimeoutError("timeout"),
    ],
)
async def test_first_turn_imports_history_once_and_retries_failures(
    monkeypatch, failure
):

    thread = SimpleNamespace(agent_id="a1", first_message_content=None)
    db = AsyncMock()
    db.get.return_value = thread
    session = AsyncMock()
    session.__aenter__.return_value = db
    monkeypatch.setattr(handlers_mod, "AsyncSessionLocal", lambda: session)
    monkeypatch.setattr(
        handlers_mod, "resolve_user", AsyncMock(return_value=SimpleNamespace(id="u1"))
    )
    monkeypatch.setattr(handlers_mod, "_readiness_gap", AsyncMock(return_value=None))
    client = AsyncMock()
    monkeypatch.setattr(handlers_mod, "AsyncWebClient", lambda **kw: client)
    history = AsyncMock(side_effect=failure)
    monkeypatch.setattr(handlers_mod, "thread_history_messages", history)
    enqueue = AsyncMock(return_value=True)
    monkeypatch.setattr(handlers_mod, "_enqueue_slack_run", enqueue)
    event = SlackEvent(
        type="message",
        user="U1",
        channel="C1",
        thread_ts="1.0",
        ts="2.0",
        text="question",
    )

    await handlers_mod.handle_message(event)
    enqueue.assert_not_awaited()
    client.chat_postMessage.assert_awaited_once()
    assert client.chat_postMessage.await_args.kwargs["thread_ts"] == "1.0"
    assert "couldn't read" in client.chat_postMessage.await_args.kwargs["text"]
    assert thread.first_message_content is None
    history.side_effect = None
    history.return_value = [{"type": "human", "content": "earlier"}]
    # An active-run conflict must not mark history as imported, either.
    enqueue.return_value = False
    await handlers_mod.handle_message(event)
    assert thread.first_message_content is None
    enqueue.return_value = True
    await handlers_mod.handle_message(event)
    assert enqueue.call_args.kwargs["input"]["messages"] == [
        {"type": "human", "content": "earlier"},
        {"type": "human", "content": "question"},
    ]
    assert thread.first_message_content == "question"
    history.reset_mock()
    await handlers_mod.handle_message(event)
    history.assert_not_awaited()
    assert enqueue.call_args.kwargs["input"]["messages"] == [
        {"type": "human", "content": "question"}
    ]


@pytest.mark.parametrize(
    "event_type,channel_type,thread_ts,selected,picker,runs",
    [
        ("message", "channel", None, False, False, False),
        ("message", "channel", "1.0", False, False, False),
        ("message", "group", "1.0", False, False, False),
        ("app_mention", "channel", None, False, True, False),
        ("app_mention", "channel", "1.0", False, True, False),
        ("message", "channel", "1.0", True, False, True),
        ("app_mention", "channel", "1.0", True, False, False),
        ("message", "im", None, False, True, False),
    ],
)
async def test_channel_activation_requires_mention_and_selected_thread(
    monkeypatch, event_type, channel_type, thread_ts, selected, picker, runs
):

    db = AsyncMock()
    db.get.return_value = (
        SimpleNamespace(agent_id="a1", first_message_content="already started")
        if selected
        else None
    )
    session = AsyncMock()
    session.__aenter__.return_value = db
    monkeypatch.setattr(handlers_mod, "AsyncSessionLocal", lambda: session)
    identity = AsyncMock(
        return_value=SimpleNamespace(id="u1", role="member", team_id=None)
    )
    monkeypatch.setattr(handlers_mod, "resolve_user", identity)
    client = AsyncMock()
    monkeypatch.setattr(handlers_mod, "AsyncWebClient", lambda **kw: client)
    pick = AsyncMock()
    enqueue = AsyncMock(return_value=True)
    monkeypatch.setattr(handlers_mod, "post_agent_picker", pick)
    monkeypatch.setattr(handlers_mod, "_enqueue_slack_run", enqueue)
    monkeypatch.setattr(handlers_mod, "_readiness_gap", AsyncMock(return_value=None))
    await handlers_mod.handle_message(
        SlackEvent(
            type=event_type,
            channel_type=channel_type,
            channel="C1",
            user="U1",
            ts="2.0",
            thread_ts=thread_ts,
            text="hello",
        )
    )
    assert pick.await_count == int(picker)
    assert enqueue.await_count == int(runs)
    if not picker and not runs:
        identity.assert_not_awaited()


@pytest.mark.parametrize(
    "event_type,initially_selected,finally_selected,expect_run,expect_picker",
    [
        ("message", True, True, True, False),
        ("message", True, False, False, False),
        ("app_mention", False, True, False, False),
        ("app_mention", False, False, False, True),
    ],
)
async def test_identity_resolution_releases_lookup_session_and_rechecks_thread(
    monkeypatch,
    event_type,
    initially_selected,
    finally_selected,
    expect_run,
    expect_picker,
):

    thread = SimpleNamespace(agent_id="a1", first_message_content="existing")
    db = AsyncMock()
    db.get.side_effect = [
        thread if initially_selected else None,
        thread if finally_selected else None,
    ]
    open_sessions = 0
    sessions_entered = 0

    class Session:
        async def __aenter__(self):
            nonlocal open_sessions, sessions_entered
            open_sessions += 1
            sessions_entered += 1
            return db

        async def __aexit__(self, *args):
            nonlocal open_sessions
            open_sessions -= 1

    monkeypatch.setattr(handlers_mod, "AsyncSessionLocal", Session)

    async def resolve(_slack_user):
        assert sessions_entered == 1
        assert open_sessions == 0, (
            "Thread lookup must release its connection before resolving identity"
        )
        return SimpleNamespace(id="u1", role="member", team_id=None)

    monkeypatch.setattr(handlers_mod, "resolve_user", resolve)
    client = AsyncMock()
    monkeypatch.setattr(handlers_mod, "AsyncWebClient", lambda **kw: client)
    enqueue = AsyncMock(return_value=True)
    picker = AsyncMock()
    monkeypatch.setattr(handlers_mod, "_enqueue_slack_run", enqueue)
    monkeypatch.setattr(handlers_mod, "post_agent_picker", picker)
    monkeypatch.setattr(handlers_mod, "_readiness_gap", AsyncMock(return_value=None))
    await handlers_mod.handle_message(
        SlackEvent(
            type=event_type,
            channel="C1",
            channel_type="channel",
            user="U1",
            ts="2.0",
            thread_ts="1.0",
            text="hello",
        )
    )
    assert sessions_entered == 2
    assert open_sessions == 0
    assert db.get.await_count == 2
    assert enqueue.await_count == int(expect_run)
    assert picker.await_count == int(expect_picker)
