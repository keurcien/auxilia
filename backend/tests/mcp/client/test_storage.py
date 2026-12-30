"""`RedisOAuthStore` — the store the SDK's OAuth app reads and writes — and the
admin operations that depend on its key layout."""

from mcp.client.oauth import AuthContext, StoredTokens, StoreKey

from app.mcp.client.storage import OAuthConnections, RedisOAuthStore
from app.utils.encryption import encrypt_value


def _tokens_key(user_id="u1", server_id="s1") -> StoreKey:
    context = AuthContext(
        server_url="https://mcp.example.com", user_id=user_id, account=server_id
    )
    return StoreKey(kind="tokens", context=context)


# ---------------------------------------------------------------------------
# compare-and-set — what makes a refresh safe across workers
# ---------------------------------------------------------------------------


async def test_a_value_round_trips():
    store = RedisOAuthStore()
    key = _tokens_key()

    assert await store.get(key) is None
    assert await store.compare_and_set(key, None, '{"v": 1}', None) is True
    assert await store.get(key) == '{"v": 1}'


async def test_a_write_is_refused_when_the_value_has_moved_on():
    """Two workers refresh the same token: the second must lose, read again and
    see the first one's tokens — not overwrite them with a stale pair."""
    store = RedisOAuthStore()
    key = _tokens_key()
    await store.compare_and_set(key, None, "first", None)

    assert await store.compare_and_set(key, None, "second", None) is False
    assert await store.compare_and_set(key, "stale", "second", None) is False
    assert await store.get(key) == "first"

    assert await store.compare_and_set(key, "first", "second", None) is True
    assert await store.get(key) == "second"


async def test_setting_none_deletes(fake_shared_redis):
    store = RedisOAuthStore()
    key = _tokens_key()
    await store.compare_and_set(key, None, "value", None)

    assert await store.compare_and_set(key, "value", None, None) is True
    assert await store.get(key) is None
    assert await fake_shared_redis.keys("*") == []


async def test_a_ttl_expires_the_value(fake_shared_redis):
    """Pending authorizations are stored with one; tokens are not."""
    store = RedisOAuthStore()
    pending = StoreKey(kind="pending_authorization", id="abc")

    await store.compare_and_set(pending, None, "flow", 600)
    await store.compare_and_set(_tokens_key(), None, "tokens", None)

    [pending_key] = await fake_shared_redis.keys("mcp:oauth:*")
    assert 0 < await fake_shared_redis.ttl(pending_key) <= 600
    assert (
        await fake_shared_redis.ttl(f"mcp:u1:s1:oauth_tokens:{_tokens_key('u1', 's1')}")
        == -1
    )


async def test_values_are_encrypted_at_rest(fake_shared_redis):
    store = RedisOAuthStore()
    await store.compare_and_set(_tokens_key(), None, '{"access_token": "secret"}', None)

    raw = await fake_shared_redis.get(
        f"mcp:u1:s1:oauth_tokens:{_tokens_key('u1', 's1')}"
    )
    assert raw is not None
    assert "secret" not in raw


# ---------------------------------------------------------------------------
# Key layout — what the purges and the connections list scan
# ---------------------------------------------------------------------------


async def test_every_per_user_record_sits_under_the_user_and_server(fake_shared_redis):
    """Tokens and the SDK's other per-user records (a reusable registration)
    share the `mcp:{user}:{server}:` prefix; a pending authorization has no
    owner in its key and sits apart."""
    store = RedisOAuthStore()
    tokens = _tokens_key()
    registration = StoreKey(kind="registration", context=tokens.context)
    pending = StoreKey(kind="pending_authorization", id="abc")
    for key in (tokens, registration, pending):
        await store.compare_and_set(key, None, "value", None)

    keys = sorted(await fake_shared_redis.keys("*"))
    assert len(keys) == 3
    assert keys[0].startswith("mcp:oauth:pending_authorization/")
    assert keys[1].startswith("mcp:u1:s1:oauth:")
    assert keys[2] == f"mcp:u1:s1:oauth_tokens:{_tokens_key('u1', 's1')}"


async def _seed(redis) -> None:
    store = RedisOAuthStore()
    for user_id, server_id in (("u1", "s1"), ("u2", "s1"), ("u1", "s2")):
        key = _tokens_key(user_id, server_id)
        await store.compare_and_set(key, None, "tokens", None)
        registration = StoreKey(kind="registration", context=key.context)
        await store.compare_and_set(registration, None, "client", None)
    await store.compare_and_set(
        StoreKey(kind="pending_authorization", id="abc"), None, "flow", 600
    )
    # A connection that has not been imported from the old format yet.
    await redis.set("mcp:u3:s1:tokens", "legacy")
    await redis.set("mcp:u3:s1:client_info", "legacy")


async def test_clear_server_drops_every_users_state_for_that_server(fake_shared_redis):
    await _seed(fake_shared_redis)

    deleted = await OAuthConnections().clear_server("s1")

    assert deleted == 6  # two users x (tokens + registration), plus u3's old keys
    remaining = await fake_shared_redis.keys("*")
    assert not [key for key in remaining if ":s1:" in key]
    # Another server's connections and flows in progress are untouched.
    assert f"mcp:u1:s2:oauth_tokens:{_tokens_key('u1', 's2')}" in remaining
    assert any(key.startswith("mcp:oauth:") for key in remaining)


async def test_clear_user_server_drops_only_that_users_connection(fake_shared_redis):
    await _seed(fake_shared_redis)

    deleted = await OAuthConnections().clear_user_server("u1", "s1")

    assert deleted == 2
    remaining = await fake_shared_redis.keys("*")
    assert f"mcp:u1:s1:oauth_tokens:{_tokens_key('u1', 's1')}" not in remaining
    assert f"mcp:u2:s1:oauth_tokens:{_tokens_key('u2', 's1')}" in remaining
    assert f"mcp:u1:s2:oauth_tokens:{_tokens_key('u1', 's2')}" in remaining


async def test_connected_users_are_listed_per_format(fake_shared_redis):
    await _seed(fake_shared_redis)
    connections = OAuthConnections()

    assert sorted(await connections.list_connected_user_ids("s1")) == ["u1", "u2"]
    assert await connections.list_connected_user_ids("s1", legacy=True) == ["u3"]
    assert await connections.list_connected_user_ids("unknown") == []


async def test_old_sdk_key_moves_only_for_its_original_context(fake_shared_redis):
    key = _tokens_key()
    raw = StoredTokens(context=key.context).model_dump_json()
    old = "mcp:u1:s1:oauth_tokens"
    await fake_shared_redis.set(old, encrypt_value(raw))
    other = StoreKey(
        kind="tokens",
        context=AuthContext(
            user_id="u1", account="s1", server_url="https://other.example"
        ),
    )
    store = RedisOAuthStore()
    assert await store.get(other) is None
    assert await fake_shared_redis.exists(old)
    assert await store.get(key) == raw
    assert not await fake_shared_redis.exists(old)
    assert await store.compare_and_set(other, None, "new", None)
    assert await store.get(key) == raw
    assert await store.get(other) == "new"
    assert (
        await OAuthConnections().list_connected_user_ids(
            "s1", server_url="https://absent.example"
        )
        == []
    )
