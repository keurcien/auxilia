"""One-time import of tokens stored before the move to ``mcp.client.oauth``.

TEMPORARY. Until that move, a connection was three Redis keys per user and
server — ``tokens`` (encrypted), ``client_info`` and ``oauth_metadata`` — in
shapes the SDK's old ``TokenStorage`` defined. The first time such a
connection is used, it is handed to the SDK (``UserAuth.set_tokens``) and the
old keys are deleted only after a safe import or a definitive rejection.
Connections with no verifiable original issuer must reconnect.

Delete this module, and its one call in ``connectivity.oauth_auth``, once
deployments have run long enough for active connections to have been imported.
A connection that is never imported simply asks its user to connect again.
"""

import json
import logging
from datetime import datetime
from urllib.parse import urlsplit

from cryptography.fernet import InvalidToken
from mcp.client.oauth import (
    AuthorizationServerMetadata,
    OAuthError,
    RegisteredClient,
    Tokens,
    UserAuth,
)
from redis.exceptions import RedisError, WatchError

from app.redis_client import get_redis
from app.utils.encryption import decrypt_value


logger = logging.getLogger(__name__)

_LEGACY_KEYS = ("tokens", "client_info", "oauth_metadata")


def _issuer(issuer: str) -> str:
    """Match the SDK's tolerance for a slash on an origin, never on a path."""
    parts = urlsplit(issuer)
    if parts.path == "/" and not parts.query and not parts.fragment:
        return issuer.removesuffix("/")
    return issuer


def _build_tokens(
    stored: dict, client_info: dict | None, server: AuthorizationServerMetadata
) -> Tokens:
    payload = stored["token_payload"]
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
    keys = [f"{base}:{name}" for name in _LEGACY_KEYS]
    try:
        # A single snapshot avoids combining credentials from different writes.
        raw, raw_client, raw_metadata = snapshot = await redis.mget(keys)
        if not raw:
            return

        try:
            stored = json.loads(decrypt_value(raw))
            client_info = json.loads(raw_client) if raw_client else None
            # Use the ORIGINAL issuer. set_tokens discovers the current issuer,
            # compares the two, and replaces the old endpoints with fresh ones.
            metadata = json.loads(raw_metadata or "{}")
            server = AuthorizationServerMetadata(
                issuer=metadata["issuer"], token_endpoint=metadata["token_endpoint"]
            )
            original_issuer = _issuer(server.issuer)
            tokens = _build_tokens(stored, client_info, server)
        except (
            InvalidToken,
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
            OverflowError,
        ):
            logger.warning(
                "Invalid legacy OAuth data for server %s; reconnect required",
                auth.account,
            )
        else:
            discovery = await auth.discover()
            if original_issuer != _issuer(discovery.authorization_server.issuer):
                logger.warning(
                    "Legacy OAuth issuer changed for server %s; reconnect required",
                    auth.account,
                )
            else:
                # The SDK independently verifies the issuer again. Discovery or
                # storage errors (including inconsistent metadata) are retryable.
                await auth.set_tokens(
                    tokens.model_copy(update={"resource": discovery.resource}),
                    overwrite=False,
                )

        # A concurrent importer or old worker may have changed the connection
        # while discovery ran. Only remove the snapshot we actually processed.
        async with redis.pipeline(transaction=True) as pipe:
            await pipe.watch(*keys)
            if await pipe.mget(keys) != snapshot:
                return
            pipe.multi()
            pipe.delete(*keys)
            await pipe.execute()
    except WatchError:
        return
    except (RedisError, OAuthError) as exc:
        # Never log the exception text: provider responses can contain secrets.
        logger.warning(
            "Could not import OAuth data for server %s (%s); will retry",
            auth.account,
            type(exc).__name__,
        )
