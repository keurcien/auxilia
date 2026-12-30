"""Where MCP OAuth tokens and pending authorizations live: Redis, encrypted.

``RedisOAuthStore`` is the ``OAuthStore`` the SDK's ``OAuthApp`` reads and
writes. Everything auxilia needs beyond that — purging a server's or a user's
connections, listing who is connected — works on the key layout below, which
is why the layout is ours rather than the SDK's hashed default.

    mcp:{user_id}:{server_id}:oauth_tokens:{…} tokens for one exact server URL
    mcp:{user_id}:{server_id}:oauth:{…}         the SDK's other per-user records
    mcp:oauth:{…}                               pending authorizations (by state)

``server_id`` is the ``account`` of the SDK's context (see ``oauth.user_auth``).
The first two shapes match ``mcp:*:{server_id}:*``, the pattern the purges scan.
"""

from contextlib import suppress

from mcp.client.oauth import AuthContext, StoredTokens, StoreKey
from redis.asyncio import Redis
from redis.exceptions import WatchError

from app.redis_client import get_redis
from app.utils.encryption import decrypt_value, encrypt_value


_TOKENS = "oauth_tokens"
# Tokens written before the move to `mcp.client.oauth`; see `legacy_tokens.py`.
_LEGACY_TOKENS = "tokens"


def _redis_key(key: StoreKey) -> str:
    context = key.context
    if context is None:
        return f"mcp:oauth:{key}"
    base = f"mcp:{context.user_id}:{context.account}"
    # str(key) includes the exact URL. A late write for a previous URL must
    # never collide with or replace a new connection to the same server row.
    kind = _TOKENS if key.kind == "tokens" else "oauth"
    return f"{base}:{kind}:{key}"


class RedisOAuthStore:
    """The SDK's ``OAuthStore`` protocol over the app-wide Redis client.

    Values hold tokens and client secrets, so they are encrypted at rest. The
    client is looked up per call: it is created by the app's lifespan, after
    this store is built.
    """

    def __init__(self, redis: Redis | None = None):
        self._redis = redis

    @property
    def redis(self) -> Redis:
        return self._redis if self._redis is not None else get_redis()

    async def get(self, key: StoreKey, /) -> str | None:
        name = _redis_key(key)
        if key.kind == "tokens" and key.context:
            old = f"mcp:{key.context.user_id}:{key.context.account}:{_TOKENS}"
            raw, previous = await self.redis.mget([name, old])
            if raw is None and previous:
                raw = await self._move_unscoped_tokens(old, name, key.context)
        else:
            raw = await self.redis.get(name)
        return decrypt_value(raw) if raw else None

    async def _move_unscoped_tokens(
        self, old: str, name: str, context: AuthContext
    ) -> str | None:
        """Keep SDK connections created before the URL was part of the key.
        Move the complete record (including any lock) only for the same URL."""
        async with self.redis.pipeline(transaction=True) as pipe:
            await pipe.watch(old)
            raw = await pipe.get(old)
            if (
                raw is not None
                and StoredTokens.model_validate_json(decrypt_value(raw)).context
                == context
            ):
                pipe.multi()
                pipe.renamenx(old, name)
                with suppress(WatchError):
                    await pipe.execute()
        return await self.redis.get(name)

    async def compare_and_set(
        self, key: StoreKey, expected: str | None, value: str | None, ttl: int | None, /
    ) -> bool:
        """Store ``value`` only if the key still holds ``expected``.

        Optimistic: the key is watched while it is read, so a write by another
        worker in between aborts the transaction and this returns False — the
        SDK then reads again and retries. Encryption is not deterministic, so
        the comparison is on the decrypted value, not the stored bytes.
        """
        name = _redis_key(key)
        async with self.redis.pipeline(transaction=True) as pipe:
            await pipe.watch(name)
            raw = await pipe.get(name)
            if (decrypt_value(raw) if raw else None) != expected:
                return False
            pipe.multi()
            if value is None:
                pipe.delete(name)
            else:
                pipe.set(name, encrypt_value(value), ex=ttl)
            try:
                await pipe.execute()
            except WatchError:
                return False
        return True


class OAuthConnections:
    """Admin operations on stored connections, across users.

    Holds no connection of its own: it borrows the app-wide client from
    ``app.redis_client``. ``redis`` is injectable for tests.
    """

    def __init__(self, redis: Redis | None = None):
        self.redis = redis if redis is not None else get_redis()

    async def _delete_matching(self, pattern: str) -> int:
        deleted = 0
        async for key in self.redis.scan_iter(match=pattern):
            await self.redis.delete(key)
            deleted += 1
        return deleted

    async def clear_server(self, mcp_server_id: str) -> int:
        """Delete every user's stored state for an MCP server. Returns the
        number of keys deleted."""
        return await self._delete_matching(f"mcp:*:{mcp_server_id}:*")

    async def clear_user_server(self, user_id: str, mcp_server_id: str) -> int:
        """Delete one user's stored state for an MCP server. Returns the number
        of keys deleted."""
        return await self._delete_matching(f"mcp:{user_id}:{mcp_server_id}:*")

    async def list_connected_user_ids(
        self, mcp_server_id: str, *, server_url: str | None = None, legacy: bool = False
    ) -> list[str]:
        """List holders of current or pre-SDK tokens, excluding stale URLs."""
        suffix = _LEGACY_TOKENS if legacy else _TOKENS
        user_ids: set[str] = set()
        pattern = f"mcp:*:{mcp_server_id}:{suffix}"
        async for key in self.redis.scan_iter(
            match=pattern if legacy else pattern + "*"
        ):
            parts = key.split(":")
            if len(parts) not in (4, 5) or parts[3] != suffix:
                continue
            user_id = parts[1]
            if server_url and not legacy:
                context = AuthContext(
                    user_id=user_id, account=mcp_server_id, server_url=server_url
                )
                if len(parts) == 5:
                    if key != _redis_key(StoreKey(kind="tokens", context=context)):
                        continue
                else:
                    raw = await self.redis.get(key)
                    if (
                        not raw
                        or StoredTokens.model_validate_json(decrypt_value(raw)).context
                        != context
                    ):
                        continue
            user_ids.add(user_id)
        return sorted(user_ids)
