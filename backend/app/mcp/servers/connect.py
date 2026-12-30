"""The browser side of connecting an OAuth MCP server: connect-link context
and the pages the popup or tab ends on.

A connect link (``urls.connect_url``) may carry a signed *context*: who the
link was issued to, and what to do once that user has connected. Slack uses it
to hand out a link that only works for the Slack user's own auxilia account
and that reports back in the thread. The context is signed, not encrypted — it
names a channel and a thread, nothing secret.
"""

import html
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi.responses import HTMLResponse
from jose import JWTError, jwt

from app.auth.settings import auth_settings


# Sets this token apart from an access token signed with the same key: the
# access-token decoder passes no audience, so it rejects any token that has one.
_AUDIENCE = "mcp-connect"
_LIFETIME = timedelta(days=7)

# The key in the signed session cookie (`SessionMiddleware`) that identifies a
# browser to the SDK, which lets only the session that started a flow finish it.
SESSION_KEY = "mcp_oauth_session"


@dataclass(frozen=True)
class ConnectContext:
    user_id: str
    data: dict[str, Any] = field(default_factory=dict)


def sign_connect_context(user_id: str, data: dict[str, Any]) -> str:
    claims = {
        "aud": _AUDIENCE,
        "uid": str(user_id),
        "data": data,
        "exp": datetime.now(UTC) + _LIFETIME,
    }
    return jwt.encode(
        claims, auth_settings.JWT_SECRET_KEY, algorithm=auth_settings.JWT_ALGORITHM
    )


def read_connect_context(token: str | None) -> ConnectContext | None:
    """The context of a connect link, or None for a link without one. A token
    that is forged, expired or malformed reads as no context at all."""
    if not token:
        return None
    try:
        claims = jwt.decode(
            token,
            auth_settings.JWT_SECRET_KEY,
            algorithms=[auth_settings.JWT_ALGORITHM],
            audience=_AUDIENCE,
        )
    except JWTError:
        return None
    user_id, data = claims.get("uid"), claims.get("data")
    if not isinstance(user_id, str) or not isinstance(data, dict):
        return None
    return ConnectContext(user_id=user_id, data=data)


_PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · auxilia</title>
<style>
  body {{ margin: 0; min-height: 100vh; display: grid; place-items: center;
         font: 15px/1.5 system-ui, sans-serif; color: #1c1c1c; background: #f6f6f4; }}
  main {{ max-width: 26rem; padding: 2rem; text-align: center; }}
  h1 {{ font-size: 1.15rem; font-weight: 600; margin: 0 0 .5rem; }}
  p {{ margin: 0; color: #5c5c58; }}
</style>
</head>
<body>
<main><h1>{title}</h1><p>{message}</p></main>
{script}
</body>
</html>
"""


def result_page(
    title: str, message: str, *, status_code: int = 200, close: bool = False
) -> HTMLResponse:
    """A page for the popup or tab the flow ran in. ``close`` closes a popup
    the web app opened; a tab opened from a link stays, showing the message."""
    script = "<script>window.close()</script>" if close else ""
    body = _PAGE.format(
        title=html.escape(title), message=html.escape(message), script=script
    )
    return HTMLResponse(body, status_code=status_code)
