"""Connecting an agent's OAuth MCP servers from a Slack thread.

A Slack user cannot be handed a provider URL: the OAuth flow is bound to the
browser that starts it. So the thread gets one button per server that needs
connecting, each a link to auxilia's own connect endpoint. The link carries a
signed context naming the auxilia user it is for and the thread to report back
to, and the OAuth callback calls :func:`notify_connected` when it is done.
"""

import logging
from collections.abc import Sequence
from uuid import UUID

from slack_sdk.web.async_client import AsyncWebClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.settings import auth_settings
from app.integrations.slack.blocks import build_connect_prompt_blocks, escape_mrkdwn
from app.integrations.slack.settings import slack_settings
from app.mcp.client.urls import connect_url
from app.mcp.servers.connect import sign_connect_context


logger = logging.getLogger(__name__)


async def connect_prompt_blocks(
    db: AsyncSession,
    agent_id: UUID,
    user_id: UUID,
    channel: str,
    thread_ts: str,
    *,
    disconnected: Sequence[str] | None = None,
) -> list[dict]:
    """The blocks asking a Slack user to connect an agent's MCP servers.

    One button per OAuth server this user has not connected. When the agent is
    not ready for another reason (it is not configured, or the lookup failed),
    the prompt falls back to a single link to the agent on auxilia.

    ``disconnected`` is the readiness check's ``disconnected_servers`` when the
    caller has just run it; without it the check runs here.
    """
    # Local imports avoid an import cycle: the MCP servers router imports this
    # module for `notify_connected`, and AgentService pulls in far more.
    from app.agents.core.service import AgentService
    from app.mcp.servers.repository import MCPServerRepository

    fallback_url = f"{auth_settings.FRONTEND_URL}/agents/{agent_id}/chat"
    servers: list[tuple[str, str]] = []
    try:
        if disconnected is None:
            readiness = await AgentService(db).describe_readiness(
                agent_id, str(user_id)
            )
            disconnected = readiness["disconnected_servers"]
        server_ids = [UUID(raw) for raw in disconnected]
        if server_ids:
            context = sign_connect_context(
                str(user_id), {"slack": {"channel": channel, "thread_ts": thread_ts}}
            )
            rows = await MCPServerRepository(db).list_by_ids(server_ids)
            servers = [(row.name, connect_url(row.id, context)) for row in rows]
    except Exception:  # noqa: BLE001 — a prompt with the fallback link beats none
        logger.warning(
            "Could not list the servers to connect for agent %s",
            agent_id,
            exc_info=True,
        )
    return build_connect_prompt_blocks(fallback_url, servers)


async def notify_connected(target: object, server_name: str) -> None:
    """Tell the Slack thread a connect link came from that the server is now
    connected. ``target`` is the ``slack`` entry of the link's signed context.
    Best-effort: the connection succeeded whether or not Slack hears of it."""
    if not isinstance(target, dict):
        return
    channel, thread_ts = target.get("channel"), target.get("thread_ts")
    if not isinstance(channel, str) or not isinstance(thread_ts, str):
        return
    try:
        client = AsyncWebClient(token=slack_settings.slack_bot_token)
        await client.chat_postMessage(
            channel=channel,
            thread_ts=thread_ts,
            text=f":white_check_mark: Connected to {escape_mrkdwn(server_name)}. "
            "Send your message again to continue.",
        )
    except Exception:  # noqa: BLE001 — see the docstring
        logger.warning("Could not post the connected notice to Slack", exc_info=True)
