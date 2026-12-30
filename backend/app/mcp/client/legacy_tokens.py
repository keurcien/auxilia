"""One-time import of tokens stored before the move to ``mcp.client.oauth``.

TEMPORARY. Until that move, a connection was three Redis keys per user and
server — ``tokens`` (encrypted), ``client_info`` and ``oauth_metadata`` — in
shapes the SDK's old ``TokenStorage`` defined. The first time such a
connection is used, it is handed to the SDK (``UserAuth.set_tokens``) and the
old keys are deleted, so nobody has to reconnect and scheduled triggers keep
running across the upgrade.

Delete this module, and its one call in ``connectivity.oauth_auth``, once
deployments have run long enough for active connections to have been imported.
A connection that is never imported simply asks its user to connect again.
"""

import json
import logging
from datetime import datetime

from mcp.client.oauth import (
    OAuthUnavailableError,
    RegisteredClient,
    Tokens,
    UserAuth,
)

from app.redis_client import get_redis
from app.utils.encryption import decrypt_value


logger = logging.getLogger(__name__)

_LEGACY_KEYS = ("tokens", "client_info", "oauth_metadata")


def _build_tokens(stored: dict, client_info: dict | None, discovery) -> Tokens:
    payload = stored["token_payload"]
    server = discovery.authorization_server
    client = None
    if client_info and client_info.get("client_id"):
        client = RegisteredClient(
            kind="dynamic",
            issuer=server.issuer,
            client_id=client_info["client_id"],
            client_secret=client_info.get("client_secret"),
            token_endpoint_auth_method=client_info.get("token_endpoint_auth_method"),
        )
    expires_at = stored.get("expires_at")
    if isinstance(expires_at, str):
        expires_at = datetime.fromisoformat(expires_at).timestamp()
    return Tokens(
        access_token=payload["access_token"],
        refresh_token=payload.get("refresh_token"),
        expires_at=expires_at,
        scopes=tuple((payload.get("scope") or "").split()),
        authorization_server=server,
        resource=discovery.resource,
        client=client,
    )


async def import_legacy_tokens(auth: UserAuth) -> None:
    """Move this user's old-format tokens for this server into the SDK's store.

    Costs one Redis read when there is nothing to import. Tokens already in the
    new store win. A provider outage leaves the old keys for the next call;
    tokens that cannot be imported at all are dropped, which is the same as the
    user having to reconnect.
    """
    redis = get_redis()
    base = f"mcp:{auth.user_id}:{auth.account}"
    raw = await redis.get(f"{base}:tokens")
    if not raw:
        return

    try:
        stored = json.loads(decrypt_value(raw))
        raw_client = await redis.get(f"{base}:client_info")
        client_info = json.loads(raw_client) if raw_client else None
        discovery = await auth.discover()
        tokens = _build_tokens(stored, client_info, discovery)
        await auth.set_tokens(tokens, overwrite=False)
    except OAuthUnavailableError:
        logger.warning(
            "Could not import stored tokens for MCP server %s yet; will retry",
            auth.account,
        )
        return
    except Exception as exc:  # noqa: BLE001 — unreadable, mismatched or refused alike
        # Not `exc_info`: a traceback here can carry token material.
        logger.warning(
            "Dropping stored tokens for MCP server %s that cannot be imported (%s); "
            "the user will be asked to reconnect",
            auth.account,
            type(exc).__name__,
        )
    else:
        logger.info("Imported stored tokens for MCP server %s", auth.account)

    await redis.delete(*(f"{base}:{name}" for name in _LEGACY_KEYS))
