from mcp.client.oauth import AuthorizationRequiredError

from app.mcp.client.urls import connect_url


class OAuthAuthorizationRequired(Exception):
    """The user must visit ``url`` before this MCP server can be used.

    ``url`` is auxilia's own connect link (see ``urls.connect_url``), never the
    provider's authorize URL. It is deliberately *not* translated into a
    response by a global handler: only endpoints whose job involves connecting
    may turn it into an auth prompt, and they do it through normal control flow
    (design review §2.4).
    """

    def __init__(self, url: str):
        self.url = url
        super().__init__(url)


def _from_sdk(error: AuthorizationRequiredError) -> OAuthAuthorizationRequired:
    # `account` is the MCP server id: see `oauth.user_auth`.
    server_id = error.context.account if error.context else None
    return OAuthAuthorizationRequired(connect_url(server_id) if server_id else "")


def as_oauth_required(exc: BaseException) -> OAuthAuthorizationRequired | None:
    """Find "this server needs authorization" inside `exc`, however it is wrapped.

    The SDK raises ``AuthorizationRequiredError`` from its httpx auth flow. A
    request on an open session gets it plain. FastMCP reports a session that
    never came up as ``RuntimeError("Client failed to connect: …")`` raised
    ``from`` it, and the runtime's own task groups put it in an
    ``ExceptionGroup``. This function is the one place that knows that — it is
    what lets every caller write a plain ``except OAuthAuthorizationRequired``.

    Only ``__cause__`` (an explicit ``raise … from``) is followed, never
    ``__context__``: an exception raised while *handling* the requirement is a
    different failure, not the requirement itself.

    Returns ``None`` when nothing in the tree needs authorization.
    """
    seen: set[int] = set()
    pending: list[BaseException] = [exc]
    while pending:
        current = pending.pop()
        if id(current) in seen:
            continue
        seen.add(id(current))
        if isinstance(current, OAuthAuthorizationRequired):
            return current
        if isinstance(current, AuthorizationRequiredError):
            return _from_sdk(current)
        if current.__cause__ is not None:
            pending.append(current.__cause__)
        if isinstance(current, BaseExceptionGroup):
            # LIFO stack: push in reverse so siblings are visited in the
            # group's own order and the first failed server wins.
            pending.extend(reversed(current.exceptions))
    return None
