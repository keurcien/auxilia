"""Connecting an agent's OAuth MCP servers from a Slack thread: the prompt
with one button per server, and the notice posted back once a link was used."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from app.integrations.slack import connect as connect_mod
from app.integrations.slack.blocks import build_connect_prompt_blocks
from app.integrations.slack.connect import connect_prompt_blocks, notify_connected
from app.mcp.servers.connect import read_connect_context


def _buttons(blocks):
    return [
        (el["text"]["text"], el["url"])
        for block in blocks
        if block["type"] == "actions"
        for el in block["elements"]
    ]


async def _prompt(readiness, rows=(), user_id=None):
    agent_service = MagicMock(describe_readiness=readiness)
    repository = MagicMock(list_by_ids=AsyncMock(return_value=list(rows)))
    with (
        patch("app.agents.core.service.AgentService", return_value=agent_service),
        patch(
            "app.mcp.servers.repository.MCPServerRepository", return_value=repository
        ),
    ):
        blocks = await connect_prompt_blocks(
            MagicMock(), uuid4(), user_id or uuid4(), "C1", "111.1"
        )
    return blocks, repository


async def test_the_prompt_has_one_button_per_server_to_connect():
    notion = SimpleNamespace(id=uuid4(), name="Notion")
    linear = SimpleNamespace(id=uuid4(), name="Linear")
    user_id = uuid4()
    readiness = AsyncMock(
        return_value={"disconnected_servers": [str(notion.id), str(linear.id)]}
    )

    blocks, repository = await _prompt(readiness, [notion, linear], user_id)

    # Asked as the Slack user's auxilia account: it is their connections.
    assert readiness.await_args.args[1] == str(user_id)
    assert repository.list_by_ids.await_args.args[0] == [notion.id, linear.id]
    (label_1, url_1), (label_2, url_2) = _buttons(blocks)
    assert (label_1, label_2) == ("Connect Notion", "Connect Linear")
    assert urlsplit(url_1).path.endswith(f"/mcp-servers/{notion.id}/connect")
    assert urlsplit(url_2).path.endswith(f"/mcp-servers/{linear.id}/connect")
    assert "Notion, Linear" in str(blocks)


async def test_each_link_is_for_this_user_and_reports_back_to_this_thread():
    """The link opens in whatever browser the Slack user has. Its signed
    context is what stops it connecting someone else's account, and what lets
    the callback find the thread."""
    server = SimpleNamespace(id=uuid4(), name="Notion")
    user_id = uuid4()
    readiness = AsyncMock(return_value={"disconnected_servers": [str(server.id)]})

    blocks, _ = await _prompt(readiness, [server], user_id)

    [(_, url)] = _buttons(blocks)
    [token] = parse_qs(urlsplit(url).query)["ctx"]
    context = read_connect_context(token)
    assert context is not None
    assert context.user_id == str(user_id)
    assert context.data == {"slack": {"channel": "C1", "thread_ts": "111.1"}}


async def test_a_readiness_the_caller_already_has_is_not_probed_again():
    server = SimpleNamespace(id=uuid4(), name="Notion")
    readiness = AsyncMock()
    repository = MagicMock(list_by_ids=AsyncMock(return_value=[server]))
    with (
        patch(
            "app.agents.core.service.AgentService",
            return_value=MagicMock(describe_readiness=readiness),
        ),
        patch(
            "app.mcp.servers.repository.MCPServerRepository", return_value=repository
        ),
    ):
        blocks = await connect_prompt_blocks(
            MagicMock(), uuid4(), uuid4(), "C1", "1.1", disconnected=[str(server.id)]
        )

    readiness.assert_not_awaited()
    assert [label for label, _ in _buttons(blocks)] == ["Connect Notion"]


async def test_nothing_to_connect_falls_back_to_the_agent_on_auxilia():
    """Not ready for another reason — e.g. the agent is not configured."""
    blocks, _ = await _prompt(AsyncMock(return_value={"disconnected_servers": []}))

    [(label, url)] = _buttons(blocks)
    assert label == "Connect on auxilia"
    assert url.endswith("/chat")


async def test_a_failed_lookup_still_posts_a_prompt():
    blocks, _ = await _prompt(AsyncMock(side_effect=RuntimeError("db down")))

    [(label, _)] = _buttons(blocks)
    assert label == "Connect on auxilia"


def test_slack_caps_a_row_of_buttons():
    """An actions block takes at most 25 elements; Slack rejects the whole
    message past that. Further servers get a row of their own."""
    servers = [(f"Server {i}", f"https://x.example/{i}") for i in range(40)]

    blocks = build_connect_prompt_blocks("https://x.example/agent", servers)

    rows = [block["elements"] for block in blocks if block["type"] == "actions"]
    assert [len(row) for row in rows] == [25, 15]
    assert [url for _, url in _buttons(blocks)] == [url for _, url in servers]
    # One primary button in the whole prompt: the first.
    styles = [el.get("style") for row in rows for el in row]
    assert styles == ["primary", *[None] * 39]


def test_server_names_render_as_typed_and_fit_a_section():
    """A name is admin-entered text, not markup; and a section's text may hold
    3,000 characters."""
    servers = [("<!channel> & co", "https://x.example/0")]
    servers += [("n" * 200, f"https://x.example/{i}") for i in range(1, 30)]

    [section, *_] = build_connect_prompt_blocks("https://x.example/agent", servers)

    text = section["text"]["text"]
    assert "&lt;!channel&gt; &amp; co" in text
    assert "<!channel>" not in text
    assert len(text) < 3000


async def test_the_thread_is_told_once_the_server_is_connected(monkeypatch):
    client = MagicMock(chat_postMessage=AsyncMock())
    monkeypatch.setattr(connect_mod, "AsyncWebClient", lambda token: client)

    await notify_connected({"channel": "C1", "thread_ts": "111.1"}, "Notion")

    kwargs = client.chat_postMessage.await_args.kwargs
    assert (kwargs["channel"], kwargs["thread_ts"]) == ("C1", "111.1")
    assert "Notion" in kwargs["text"]


async def test_the_connected_notice_shows_the_server_name_as_typed(monkeypatch):
    client = MagicMock(chat_postMessage=AsyncMock())
    monkeypatch.setattr(connect_mod, "AsyncWebClient", lambda token: client)

    await notify_connected({"channel": "C1", "thread_ts": "111.1"}, "<!here>")

    text = client.chat_postMessage.await_args.kwargs["text"]
    assert "&lt;!here&gt;" in text and "<!here>" not in text


async def test_a_notice_that_cannot_be_posted_does_not_fail_the_connection(
    monkeypatch,
):
    client = MagicMock(chat_postMessage=AsyncMock(side_effect=RuntimeError("slack")))
    monkeypatch.setattr(connect_mod, "AsyncWebClient", lambda token: client)

    await notify_connected({"channel": "C1", "thread_ts": "111.1"}, "Notion")
    # Malformed targets are ignored, not posted to.
    await notify_connected({"channel": 5}, "Notion")
    await notify_connected("C1", "Notion")

    assert client.chat_postMessage.await_count == 1
