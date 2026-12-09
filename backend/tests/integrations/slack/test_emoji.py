from types import SimpleNamespace

import pytest
from slack_sdk.errors import SlackApiError

from app.integrations.slack import emoji as emoji_mod


@pytest.fixture(autouse=True)
def _fresh_cache():
    emoji_mod.reset_cache()
    yield
    emoji_mod.reset_cache()


class _Client:
    def __init__(self, result):
        self.result = result
        self.calls = 0

    async def emoji_list(self):
        self.calls += 1
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


async def test_lists_the_workspace_emoji_once():
    client = _Client({"emoji": {"bigquery": "https://x/b.png", "dbt": "alias:x"}})
    assert await emoji_mod.workspace_emoji(client) == {"bigquery", "dbt"}
    assert await emoji_mod.workspace_emoji(client) == {"bigquery", "dbt"}
    assert client.calls == 1


async def test_an_unreadable_list_is_no_emoji_at_all():
    # An app installed before `emoji:read` was asked for.
    error = SlackApiError(
        "missing_scope", SimpleNamespace(get=lambda _k, _d=None: "missing_scope")
    )
    client = _Client(error)
    assert await emoji_mod.workspace_emoji(client) == frozenset()
    # Not asked again straight away.
    assert await emoji_mod.workspace_emoji(client) == frozenset()
    assert client.calls == 1
