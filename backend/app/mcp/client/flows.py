"""Bridge an MCP challenge, a browser connect and its callback across workers.

The SDK owns OAuth state, including session and user verification. Our short-lived
index lets the callback load the *current* server before asking that server's
UserAuth to finish. A second key under the connection prefix makes a reset or
revocation cancel the flow without inspecting the SDK's private records.
"""

import hashlib
from contextlib import suppress
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

from mcp.client.oauth import (
    AuthContext,
    AuthorizationFailedError,
    AuthorizationRequiredError,
    Challenge,
    StoreKey,
    UserAuth,
)
from redis.exceptions import WatchError

from app.redis_client import get_redis
from app.utils.encryption import decrypt_value, encrypt_value


_TTL = 30 * 60  # SDK authorization lifetime


def challenge_key(user_id: str, server_id: str, url: str) -> str:
    context = AuthContext(user_id=user_id, account=server_id, server_url=url)
    return f"mcp:{user_id}:{server_id}:{StoreKey(kind='challenge', context=context)}"


async def defer_authorization(auth: UserAuth, challenge: Challenge | None) -> None:
    """SDK authorization handler. Only the server can supply a challenge.
    Defer prompting to /connect and invalidate any positive readiness probe."""
    if challenge and auth.account:
        key = challenge_key(auth.user_id, auth.account, auth.server_url)
        async with get_redis().pipeline(transaction=True) as pipe:
            pipe.set(key, encrypt_value(challenge.model_dump_json()), ex=_TTL)
            pipe.delete(f"mcp:{auth.user_id}:{auth.account}:authprobe")
            await pipe.execute()
    reason = (
        "insufficient_scope"
        if challenge and challenge.insufficient_scope
        else "authorization_required"
    )
    raise AuthorizationRequiredError(reason=reason)


async def read_challenge(
    user_id: str, server_id: str, url: str
) -> tuple[Challenge | None, str]:
    raw = await get_redis().get(challenge_key(user_id, server_id, url))
    if not raw:
        return None, "none"
    # Compare content, not randomized ciphertext. Two concurrent calls may
    # encounter exactly the same challenge while the popup is open.
    payload = decrypt_value(raw)
    return Challenge.model_validate_json(payload), _digest(payload)


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


async def remember_flow(
    user_id: str, server_id: str, state: str, challenge_id: str
) -> None:
    flow = _digest(state)
    async with get_redis().pipeline(transaction=True) as pipe:
        pipe.set(f"mcp:oauth:server:{flow}", server_id, ex=_TTL)
        pipe.set(f"mcp:{user_id}:{server_id}:flow:{flow}", challenge_id, ex=_TTL)
        await pipe.execute()


async def lookup_flow(callback_url: str, user_id: str) -> tuple[UUID, str]:
    states = parse_qs(urlsplit(callback_url).query, keep_blank_values=True).get(
        "state", []
    )
    if len(states) == 1 and states[0]:
        flow = _digest(states[0])
        redis = get_redis()
        server_id = await redis.get(f"mcp:oauth:server:{flow}")
        if server_id:
            marker = await redis.get(f"mcp:{user_id}:{server_id}:flow:{flow}")
            if marker:
                return UUID(server_id), marker
    raise AuthorizationFailedError(
        "Unknown or expired authorization", reason="unknown_state"
    )


async def clear_challenge(
    user_id: str, server_id: str, url: str, challenge_id: str
) -> None:
    """Never acknowledge a challenge that arrived after this flow started."""
    if challenge_id == "none":
        return
    key = challenge_key(user_id, server_id, url)
    async with get_redis().pipeline(transaction=True) as pipe:
        await pipe.watch(key)
        raw = await pipe.get(key)
        if raw and _digest(decrypt_value(raw)) == challenge_id:
            pipe.multi()
            pipe.delete(key)
            with suppress(WatchError):  # The connection has already changed again.
                await pipe.execute()
