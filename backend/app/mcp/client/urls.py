"""The public URLs of auxilia's MCP OAuth flow.

Both go through the frontend's backend proxy (``/api/backend``), not the
backend host: the flow is bound to the browser that started it, so the request
that starts it and the provider's redirect back must both arrive where the
user's auxilia cookies are sent.
"""

from urllib.parse import quote
from uuid import UUID

from app.auth.settings import auth_settings


# The SDK substitutes `{issuer_hash}`, so each authorization server gets its own
# redirect URI and a response can't be replayed against another (RFC 9700 §4.4.2).
CALLBACK_PATH = "/mcp-servers/oauth/{issuer_hash}/callback"


def public_api_url() -> str:
    return f"{auth_settings.FRONTEND_URL}/api/backend"


def redirect_uri() -> str:
    """The redirect URI template registered with authorization servers."""
    return f"{public_api_url()}{CALLBACK_PATH}"


def callback_url(issuer_hash: str, query: str) -> str:
    """The URL the browser requested, as the provider redirected to it.

    Rebuilt from the registered redirect URI because the proxy strips its
    prefix before the backend sees the request, and the SDK compares paths.
    """
    return f"{redirect_uri().replace('{issuer_hash}', issuer_hash)}?{query}"


def connect_url(server_id: UUID | str, context: str | None = None) -> str:
    """Where a user goes to connect an OAuth MCP server.

    Every "authorization required" answer carries this link rather than the
    provider's authorize URL: the flow starts when a signed-in browser opens it
    (``GET /mcp-servers/{id}/connect``), whoever handed the link out — the web
    app, an API client or Slack. ``context`` is a signed token from
    ``app.mcp.servers.connect`` naming who the link is for and what to do after.
    """
    url = f"{public_api_url()}/mcp-servers/{server_id}/connect"
    return f"{url}?ctx={quote(context, safe='')}" if context else url
