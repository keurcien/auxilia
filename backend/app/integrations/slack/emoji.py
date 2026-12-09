"""Which custom emoji the connected workspace has.

An MCP server without a logo is shown as an emoji named after it
(`:bigquery:`), which only reads as one where a workspace added it — anywhere
else Slack prints the name between its colons. `emoji.list` (scope
`emoji:read`) says which exist, so a missing one is replaced rather than
printed.
"""

import logging
import time

from slack_sdk.errors import SlackApiError, SlackClientError
from slack_sdk.web.async_client import AsyncWebClient


logger = logging.getLogger(__name__)

# A workspace's emoji change rarely; a failed read is retried sooner.
_TTL_SECONDS = 300.0
_FAILURE_TTL_SECONDS = 60.0

# (expires at, names) per process. One workspace per deployment.
_cache: tuple[float, frozenset[str]] | None = None


async def workspace_emoji(client: AsyncWebClient) -> frozenset[str]:
    """The names of the workspace's custom emoji, cached per process.

    Empty when they cannot be read — an app installed before `emoji:read`
    was asked for, Slack unreachable: no emoji is then assumed to exist,
    which costs a logo and never prints a raw `:name:`.
    """
    global _cache
    now = time.monotonic()
    if _cache is not None and _cache[0] > now:
        return _cache[1]
    try:
        response = await client.emoji_list()
        names = frozenset((response.get("emoji") or {}).keys())
        ttl = _TTL_SECONDS
    except SlackApiError as exc:
        logger.info("Could not list Slack emoji (%s)", exc.response.get("error"))
        names, ttl = frozenset(), _FAILURE_TTL_SECONDS
    except SlackClientError, OSError, TimeoutError:
        logger.info("Could not reach Slack (emoji.list)", exc_info=True)
        names, ttl = frozenset(), _FAILURE_TTL_SECONDS
    _cache = (now + ttl, names)
    return names


def reset_cache() -> None:
    """Forget the cached names (tests, and a reconnected workspace)."""
    global _cache
    _cache = None
