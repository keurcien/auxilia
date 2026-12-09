import pytest


SERVER_NAMES = ["github", "BigQuery", "Google Drive"]


@pytest.fixture(autouse=True)
def mcp_server_names(monkeypatch):
    """The workspace's MCP servers, without a database (tool names are split
    against them — see `tool_names.py`)."""
    import app.integrations.slack.consumer as consumer_mod

    async def _names():
        return list(SERVER_NAMES)

    async def _no_gated_tools(_thread_id):
        return set()

    async def _icons():
        return {"github": "https://icons.example/github.png"}

    async def _emoji(_client):
        return frozenset({"bigquery"})

    monkeypatch.setattr(consumer_mod, "load_server_names", _names)
    monkeypatch.setattr(consumer_mod, "load_server_icons", _icons)
    monkeypatch.setattr(consumer_mod, "workspace_emoji", _emoji)
    monkeypatch.setattr(consumer_mod, "load_approval_tool_names", _no_gated_tools)
