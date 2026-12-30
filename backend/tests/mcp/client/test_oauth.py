"""auxilia's OAuth client for MCP servers, against a provider that is really
there.

The flow is the SDK's (`mcp.client.oauth`); what these tests pin is auxilia's
use of it — who a token belongs to, which browser may finish a flow, the
provider defaults, and the cases the old hand-written provider existed for.
A local HTTP server plays the MCP server and its authorization server, so
discovery, registration, the code exchange and the authenticated MCP call all
run for real.
"""

from __future__ import annotations

import asyncio
import json
import socket
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx2
import pytest
import uvicorn
from mcp.client.oauth import (
    AuthContext,
    AuthorizationFailedError,
    AuthorizationRequiredError,
    OAuthError,
    RegisteredClient,
    StoreKey,
    issuer_hash,
)
from redis.exceptions import TimeoutError as RedisTimeoutError
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.mcp.client import oauth
from app.mcp.client.connection import ConnectionSpec, open_client
from app.mcp.client.connectivity import is_authorized, oauth_auth, resolve_connection
from app.mcp.client.exceptions import OAuthAuthorizationRequired
from app.mcp.client.oauth import (
    get_oauth_app,
    server_settings,
    user_auth,
)
from app.mcp.client.storage import OAuthConnections, RedisOAuthStore
from app.mcp.client.urls import callback_url, connect_url, redirect_uri
from app.mcp.servers.models import MCPAuthType, MCPServerDB
from app.mcp.servers.service import MCPServerService
from app.utils.encryption import encrypt_value


@dataclass
class Provider:
    """A fake MCP server and authorization server on one origin."""

    base: str
    # "standard": Protected Resource Metadata + metadata at the origin, with the
    #   trailing-slash issuer mismatch Google has.
    # "under_path": nothing but a 401 and metadata under the MCP path (TikTok).
    shape: str = "standard"
    advertise_pkce: bool = True
    auth_methods: list[str] = field(default_factory=lambda: ["none"])
    registrations: list[dict] = field(default_factory=list)
    token_requests: list[dict] = field(default_factory=list)

    @property
    def mcp_url(self) -> str:
        return f"{self.base}/mcp"

    def server(self) -> MCPServerDB:
        return MCPServerDB(
            id=uuid4(), name="Fake", url=self.mcp_url, auth_type=MCPAuthType.oauth2
        )


def _app(provider: Provider) -> Starlette:
    def metadata(prefix: str = "") -> dict:
        base = provider.base
        result = {
            # No trailing slash here, one in the PRM below: Google's shape.
            "issuer": base + prefix,
            "authorization_endpoint": f"{base}{prefix}/authorize",
            "token_endpoint": f"{base}{prefix}/token",
            "registration_endpoint": f"{base}{prefix}/register",
            "response_types_supported": ["code"],
            "token_endpoint_auth_methods_supported": provider.auth_methods,
        }
        if provider.advertise_pkce:
            result["code_challenge_methods_supported"] = ["S256"]
        return result

    async def mcp_endpoint(request: Request) -> Response:
        if request.method != "POST":
            return Response(status_code=405)
        body = json.loads(await request.body() or b"{}")
        if request.headers.get("authorization") != "Bearer access-1":
            challenge = "Bearer"
            if provider.shape == "standard":
                url = f"{provider.base}/.well-known/oauth-protected-resource/mcp"
                challenge = f'Bearer resource_metadata="{url}"'
            return Response(status_code=401, headers={"WWW-Authenticate": challenge})
        if body.get("method") == "initialize":
            result = {
                "protocolVersion": body["params"]["protocolVersion"],
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "fake", "version": "0"},
            }
        elif "id" not in body:
            return Response(status_code=202)
        elif body.get("method") == "tools/list":
            result = {"tools": []}
        else:
            error = {"code": -32601, "message": "unknown method"}
            return JSONResponse({"jsonrpc": "2.0", "id": body["id"], "error": error})
        return JSONResponse({"jsonrpc": "2.0", "id": body["id"], "result": result})

    async def resource_metadata(_: Request) -> Response:
        if provider.shape != "standard":
            return Response(status_code=404)
        return JSONResponse(
            {
                "resource": provider.mcp_url,
                "authorization_servers": [f"{provider.base}/"],
                "scopes_supported": ["read"],
            }
        )

    async def root_metadata(_: Request) -> Response:
        if provider.shape != "standard":
            return Response(status_code=404)
        return JSONResponse(metadata())

    async def path_metadata(_: Request) -> Response:
        if provider.shape != "under_path":
            return Response(status_code=404)
        return JSONResponse(metadata("/mcp"))

    async def register(request: Request) -> Response:
        body = await request.json()
        provider.registrations.append(body)
        return JSONResponse({**body, "client_id": "client-1"}, status_code=201)

    async def token(request: Request) -> Response:
        form = dict((await request.form()).items())
        provider.token_requests.append(form)
        return JSONResponse(
            {
                "access_token": "access-1",
                "token_type": "Bearer",
                "expires_in": 3600,
                "refresh_token": "refresh-1",
            }
        )

    app = Starlette()
    app.add_route("/mcp", mcp_endpoint, methods=["POST", "GET", "DELETE"])
    app.add_route("/.well-known/oauth-protected-resource/mcp", resource_metadata)
    app.add_route("/.well-known/oauth-authorization-server", root_metadata)
    app.add_route("/mcp/.well-known/openid-configuration", path_metadata)
    for prefix in ("", "/mcp"):
        app.add_route(f"{prefix}/register", register, methods=["POST"])
        app.add_route(f"{prefix}/token", token, methods=["POST"])
    return app


@pytest.fixture
async def provider(monkeypatch) -> AsyncIterator[Provider]:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    provider = Provider(base=f"http://127.0.0.1:{port}")
    config = uvicorn.Config(
        _app(provider), host="127.0.0.1", port=port, log_level="warning"
    )
    server = uvicorn.Server(config)
    task = asyncio.create_task(server.serve())
    while not server.started:
        if task.done():
            task.result()
        await asyncio.sleep(0.01)

    # No server in these tests has an admin-entered client unless it says so,
    # and settings must not leak from one test's provider to the next.
    monkeypatch.setattr(oauth, "_static_client", AsyncMock(return_value=None))
    oauth._settings_cache.clear()
    try:
        yield provider
    finally:
        oauth._settings_cache.clear()
        server.should_exit = True
        await task


async def _authorize(server: MCPServerDB, user_id: str, session_id: str = "s1") -> dict:
    """Start a flow and return the authorize URL's query, plus what the
    provider would redirect the browser back to."""
    request = await user_auth(server, user_id).start_authorization(
        session_id=session_id
    )
    query = {k: v[0] for k, v in parse_qs(urlsplit(request.url).query).items()}
    issuer = urlsplit(query["redirect_uri"]).path.split("/")[-2]
    query["callback"] = callback_url(issuer, f"code=abc&state={request.state}")
    return query


# ---------------------------------------------------------------------------
# The whole flow
# ---------------------------------------------------------------------------


async def test_a_user_connects_and_the_mcp_call_then_carries_their_token(provider):
    server = provider.server()

    assert await is_authorized(server, "user-1") is False
    query = await _authorize(server, "user-1")
    result = await get_oauth_app().finish_authorization(
        query["callback"], user_id="user-1", session_id="s1"
    )

    assert (result.user_id, result.account) == ("user-1", str(server.id))
    assert await is_authorized(server, "user-1") is True
    spec = ConnectionSpec(url=server.url, auth=user_auth(server, "user-1"))
    async with open_client(spec) as client:
        assert await client.list_tools() == []


async def test_the_flow_uses_auxilias_redirect_uri_and_registers_as_itself(provider):
    """The redirect goes through the frontend's backend proxy, with a path per
    authorization server; the client is named auxilia and registers with a
    method the server advertises (here a public client — TikTok's shape, which
    the old provider needed a retry to negotiate)."""
    query = await _authorize(provider.server(), "user-1")

    expected = redirect_uri().replace("{issuer_hash}", issuer_hash(provider.base))
    assert query["redirect_uri"] == expected
    assert query["code_challenge_method"] == "S256"
    [registration] = provider.registrations
    assert registration["client_name"] == "auxilia"
    assert registration["redirect_uris"] == [expected]
    assert registration["token_endpoint_auth_method"] == "none"


async def test_missing_pkce_metadata_prevents_authorization(provider):
    provider.advertise_pkce = False

    with pytest.raises(OAuthError) as exc_info:
        await _authorize(provider.server(), "user-1")

    assert exc_info.value.reason == "pkce_not_advertised"


async def test_an_issuer_differing_by_a_trailing_slash_is_accepted(provider):
    """Google lists `https://accounts.google.com/` in its resource metadata and
    declares `https://accounts.google.com` — which used to need a monkeypatch
    of the SDK. The fake provider has the same mismatch."""
    query = await _authorize(provider.server(), "user-1")

    assert query["client_id"] == "client-1"


async def test_metadata_under_the_mcp_path_is_found(provider):
    """No resource metadata and nothing at the origin (TikTok): the SDK alone
    would guess `/authorize`, `/token` and `/register` at the root and fail to
    register. The MCP URL is tried as the issuer first."""
    provider.shape = "under_path"

    query = await _authorize(provider.server(), "user-1")

    assert query["client_id"] == "client-1"
    [registration] = provider.registrations
    assert registration["client_name"] == "auxilia"


# ---------------------------------------------------------------------------
# Who may finish a flow
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("user_id", "session_id", "reason"),
    [("user-2", "s1", "wrong_user"), ("user-1", "other", "wrong_session")],
)
async def test_only_the_user_and_browser_that_started_a_flow_can_finish_it(
    provider, user_id, session_id, reason
):
    """The callback used to trust `state` alone, so whoever completed the
    provider's consent screen handed their tokens to whoever started the flow."""
    server = provider.server()
    query = await _authorize(server, "user-1", session_id="s1")

    with pytest.raises(AuthorizationFailedError) as exc_info:
        await get_oauth_app().finish_authorization(
            query["callback"], user_id=user_id, session_id=session_id
        )

    assert exc_info.value.reason == reason
    assert provider.token_requests == []
    assert await is_authorized(server, "user-1") is False


async def test_tokens_belong_to_one_user_and_one_server_row(provider):
    server = provider.server()
    query = await _authorize(server, "user-1")
    await get_oauth_app().finish_authorization(
        query["callback"], user_id="user-1", session_id="s1"
    )

    assert await is_authorized(server, "user-2") is False
    # Another row with the same URL is a different connection: tokens are
    # keyed by server id, as the purges and the connections list need.
    assert await is_authorized(provider.server(), "user-1") is False


# ---------------------------------------------------------------------------
# "Authorization required", from a live connection
# ---------------------------------------------------------------------------


async def test_an_unconnected_server_surfaces_as_its_connect_link(provider):
    """The SDK's error arrives as the cause of FastMCP's connect failure; the
    seam turns it into ours, carrying the link that starts the flow."""
    server = provider.server()
    spec = ConnectionSpec(url=server.url, auth=user_auth(server, "user-1"))

    with pytest.raises(OAuthAuthorizationRequired) as exc_info:
        async with open_client(spec):
            pass

    assert exc_info.value.url == connect_url(server.id)
    # Reporting the requirement starts nothing: no client was registered.
    assert provider.registrations == []


# ---------------------------------------------------------------------------
# Provider defaults and per-server settings
# ---------------------------------------------------------------------------


async def test_google_requests_offline_consent(provider, monkeypatch):
    google = oauth._AUTHORIZATION_PARAMS_BY_ISSUER["https://accounts.google.com"]
    monkeypatch.setitem(oauth._AUTHORIZATION_PARAMS_BY_ISSUER, provider.base, google)

    query = await _authorize(provider.server(), "user-1")

    assert query["access_type"] == "offline"
    assert query["prompt"] == "consent"


async def test_gmail_scopes_replace_the_advertised_list(provider, monkeypatch):
    gmail = oauth._SCOPES_BY_SERVER["https://gmailmcp.googleapis.com/mcp/v1"]
    monkeypatch.setitem(oauth._SCOPES_BY_SERVER, provider.mcp_url, gmail)

    query = await _authorize(provider.server(), "user-1")

    assert set(query["scope"].split()) == {
        "openid",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.compose",
        "https://www.googleapis.com/auth/gmail.modify",
    }


async def test_sdk_prefers_post_for_the_methods_advertised_by_supabase(provider):
    provider.auth_methods = ["client_secret_basic", "client_secret_post"]

    query = await _authorize(provider.server(), "user-1")

    [registration] = provider.registrations
    assert registration["token_endpoint_auth_method"] == "client_secret_post"
    assert query["scope"] == "read"
    assert "access_type" not in query
    assert "prompt" not in query


@pytest.mark.parametrize("shape", ["standard", "under_path"])
async def test_an_admin_entered_client_is_used_instead_of_registering(
    provider, monkeypatch, shape
):
    provider.shape = shape
    provider.auth_methods = ["client_secret_basic", "client_secret_post"]
    client = RegisteredClient(
        issuer=await oauth._discover_issuer(provider.mcp_url),
        client_id="static-id",
        client_secret="static-secret",
    )
    monkeypatch.setattr(oauth, "_static_client", AsyncMock(return_value=client))
    server = provider.server()

    query = await _authorize(server, "user-1")
    await get_oauth_app().finish_authorization(
        query["callback"], user_id="user-1", session_id="s1"
    )

    assert query["client_id"] == "static-id"
    assert provider.registrations == []
    [exchange] = provider.token_requests
    assert exchange["client_secret"] == "static-secret"


async def test_settings_are_kept_briefly_and_forgotten_on_an_edit(monkeypatch):
    """The SDK asks on every MCP request; a tool call must not cost a query."""
    load = AsyncMock(return_value=None)
    monkeypatch.setattr(oauth, "_static_client", load)
    oauth._settings_cache.clear()
    server_id = str(uuid4())
    context = AuthContext(
        server_url="https://mcp.example.com", user_id="u1", account=server_id
    )

    first = await server_settings(context)
    assert await server_settings(context) is first
    assert load.await_count == 1
    assert not first.assume_pkce_support and not first.allow_insecure_http

    oauth.forget_server_settings(server_id)
    await server_settings(context)
    assert load.await_count == 2
    oauth._settings_cache.clear()


async def test_a_static_clients_issuer_is_discovered_once_and_stored(
    provider, monkeypatch
):
    """The SDK sends a configured secret only to the issuer its client names,
    and existing registrations have none recorded."""
    monkeypatch.undo()  # this test is about the real `_static_client`
    row = SimpleNamespace(
        issuer=None,
        client_id="static-id",
        client_secret_encrypted="enc",
        token_endpoint_auth_method=None,
    )
    repository = MagicMock(
        get_oauth_credentials=AsyncMock(return_value=row),
        set_oauth_issuer=AsyncMock(),
    )
    db = MagicMock(commit=AsyncMock())
    db.__aenter__ = AsyncMock(return_value=db)
    db.__aexit__ = AsyncMock(return_value=False)
    monkeypatch.setattr(oauth, "AsyncSessionLocal", lambda: db)
    monkeypatch.setattr(oauth, "MCPServerRepository", lambda _db: repository)
    monkeypatch.setattr(oauth, "decrypt_value", lambda _: "static-secret")
    server_id = uuid4()

    client = await oauth._static_client(server_id, provider.mcp_url)

    assert client is not None
    assert (client.issuer, client.client_secret) == (provider.base, "static-secret")
    repository.set_oauth_issuer.assert_awaited_once_with(server_id, provider.base)
    db.commit.assert_awaited_once()

    # Once recorded, it is read back and nothing is discovered again.
    row.issuer = "https://recorded.example"
    client = await oauth._static_client(server_id, provider.mcp_url)
    assert client is not None and client.issuer == "https://recorded.example"
    repository.set_oauth_issuer.assert_awaited_once()


# ---------------------------------------------------------------------------
# Connections made before the move to the SDK's flow (TEMPORARY, with
# app/mcp/client/legacy_tokens.py)
# ---------------------------------------------------------------------------


async def _store_legacy(redis, server, user_id="user-1", *, tokens=None) -> list[str]:
    """Write a connection the way the old `RedisTokenStorage` did."""
    base = f"mcp:{user_id}:{server.id}"
    stored = {
        "token_payload": {
            "access_token": "access-1",
            "token_type": "Bearer",
            "refresh_token": "refresh-0",
            "scope": "read",
        },
        "expires_at": (datetime.now(UTC) + timedelta(hours=1)).isoformat(),
    }
    await redis.set(
        f"{base}:tokens",
        tokens if tokens is not None else encrypt_value(json.dumps(stored)),
    )
    await redis.set(f"{base}:client_info", json.dumps({"client_id": "client-0"}))
    issuer = server.url.removesuffix("/mcp")
    await redis.set(
        f"{base}:oauth_metadata",
        json.dumps(
            {
                "issuer": issuer + "/",
                "token_endpoint": issuer + "/token",
                "scopes_supported": None,
                "registration_endpoint": None,
            }
        ),
    )
    return [f"{base}:{name}" for name in ("tokens", "client_info", "oauth_metadata")]


async def test_a_connection_from_before_the_upgrade_keeps_working(
    provider, fake_shared_redis
):
    """Nobody reconnects, and a scheduled trigger's first run after the
    upgrade finds its owner's tokens."""
    server = provider.server()
    legacy_keys = await _store_legacy(fake_shared_redis, server)

    spec = await resolve_connection(server, "user-1", MagicMock())
    async with open_client(spec) as client:
        assert await client.list_tools() == []

    assert await is_authorized(server, "user-1") is True
    # Moved, not copied: the old keys are gone and no flow was started.
    assert await fake_shared_redis.exists(*legacy_keys) == 0
    assert provider.registrations == []
    await user_auth(server, "user-1").refresh()
    [refresh] = provider.token_requests
    assert refresh["refresh_token"] == "refresh-0"
    assert refresh["resource"] == provider.mcp_url


async def test_importing_never_replaces_a_newer_connection(provider, fake_shared_redis):
    server = provider.server()
    query = await _authorize(server, "user-1")
    await get_oauth_app().finish_authorization(
        query["callback"], user_id="user-1", session_id="s1"
    )
    before = await user_auth(server, "user-1").get_tokens()
    legacy_keys = await _store_legacy(fake_shared_redis, server)

    await oauth_auth(server, "user-1")

    stored = RedisOAuthStore()
    context = AuthContext(
        server_url=server.url, user_id="user-1", account=str(server.id)
    )
    assert "client-1" in (await stored.get(StoreKey(kind="tokens", context=context)))
    assert before is not None
    assert await fake_shared_redis.exists(*legacy_keys) == 0


async def test_an_unreachable_provider_leaves_the_old_tokens_for_next_time(
    provider, fake_shared_redis
):
    server = provider.server()
    server.url = "http://127.0.0.1:9/mcp"  # nothing listens here
    legacy_keys = await _store_legacy(fake_shared_redis, server)

    await oauth_auth(server, "user-1")

    assert await fake_shared_redis.exists(*legacy_keys) == 3


async def test_tokens_that_cannot_be_read_are_dropped(provider, fake_shared_redis):
    """Encrypted under another key, or not what the old storage wrote: the
    user reconnects, which is what they would have had to do anyway."""
    server = provider.server()
    legacy_keys = await _store_legacy(fake_shared_redis, server, tokens="garbage")

    await oauth_auth(server, "user-1")

    assert await fake_shared_redis.exists(*legacy_keys) == 0
    assert await is_authorized(server, "user-1") is False


@pytest.mark.parametrize(
    "metadata",
    [
        None,
        "{}",
        '{"issuer":"https://other.example","token_endpoint":"https://other.example/token"}',
    ],
)
async def test_unknown_or_changed_legacy_issuer_requires_reconnection(
    provider, fake_shared_redis, metadata
):
    server = provider.server()
    keys = await _store_legacy(fake_shared_redis, server)
    if metadata is None:
        await fake_shared_redis.delete(keys[2])
    else:
        await fake_shared_redis.set(keys[2], metadata)
    assert not await is_authorized(server, "user-1")
    assert await user_auth(server, "user-1").get_tokens() is None
    assert not provider.token_requests


async def test_redis_timeout_preserves_legacy_snapshot_for_retry(
    provider, fake_shared_redis, monkeypatch
):
    server = provider.server()
    keys = await _store_legacy(fake_shared_redis, server)
    with monkeypatch.context() as patch:
        patch.setattr(
            fake_shared_redis, "mget", AsyncMock(side_effect=RedisTimeoutError())
        )
        await oauth_auth(server, "user-1")
    assert await fake_shared_redis.exists(*keys) == 3
    assert await is_authorized(server, "user-1")
    assert await fake_shared_redis.exists(*keys) == 0


def _service(server):
    service = MCPServerService(MagicMock())
    service.repository.get = AsyncMock(return_value=server)
    return service


def _callback_for(url):
    query = parse_qs(urlsplit(url).query)
    issuer = urlsplit(query["redirect_uri"][0]).path.split("/")[-2]
    return callback_url(issuer, "code=abc&state=" + query["state"][0])


@pytest.mark.parametrize("change", ["url", "purge", "revoke", "delete", "auth_type"])
async def test_callback_rechecks_connection_before_exchange(provider, change):
    server = provider.server()
    user = SimpleNamespace(id=uuid4())
    service = _service(server)
    url = await service.start_connect(server, user, "s1")
    if change == "url":
        # Even if the purge failed, the SDK checks the current URL.
        server.url += "/new"
    elif change == "purge":
        await OAuthConnections().clear_server(str(server.id))
    elif change == "revoke":
        await OAuthConnections().clear_user_server(str(user.id), str(server.id))
    elif change == "delete":
        service.repository.get.return_value = None
    else:
        server.auth_type = MCPAuthType.none
    with pytest.raises(AuthorizationFailedError):
        await service.finish_connect(_callback_for(url), user.id, "s1")
    assert not provider.token_requests


async def _reject(auth, scope):
    def challenge(_):
        return httpx2.Response(
            403,
            headers={
                "WWW-Authenticate": f'Bearer error="insufficient_scope", scope="{scope}"'
            },
        )

    async with httpx2.AsyncClient(
        transport=httpx2.MockTransport(challenge), auth=auth
    ) as client:
        with pytest.raises(AuthorizationRequiredError) as error:
            await client.post(auth.server_url)
        assert error.value.reason == "insufficient_scope"


async def test_reconnect_keeps_challenge_and_waits_for_callback(
    provider, fake_shared_redis
):
    server = provider.server()
    user = SimpleNamespace(id=uuid4())
    uid = str(user.id)
    service = _service(server)
    url = await service.start_connect(server, user, "s1")
    await service.finish_connect(_callback_for(url), user.id, "s1")
    assert await is_authorized(server, uid)
    cache = f"mcp:{uid}:{server.id}:authprobe"
    await fake_shared_redis.set(cache, "1")
    auth = user_auth(server, uid)
    await _reject(auth, "write")
    assert not await fake_shared_redis.exists(cache)
    assert not await is_authorized(server, uid)
    assert not await is_authorized(server, uid, refresh=False)
    other_url = await service.start_connect(server, SimpleNamespace(id=uuid4()), "s2")
    assert parse_qs(urlsplit(other_url).query)["scope"] == ["read"]
    url = await service.start_connect(server, user, "s1")
    assert parse_qs(urlsplit(url).query)["scope"] == ["read write"]
    assert not await is_authorized(server, uid)
    await _reject(auth, "admin")
    await service.finish_connect(_callback_for(url), user.id, "s1")
    assert not await is_authorized(server, uid)
    retry = await service.start_connect(server, user, "s1")
    assert "admin" in parse_qs(urlsplit(retry).query)["scope"][0].split()
    # A second request with the identical challenge should not force a third popup.
    await _reject(auth, "admin")
    result, _ = await service.finish_connect(_callback_for(retry), user.id, "s1")
    assert not result.repeated
    assert await is_authorized(server, uid)
    result, _ = await service.finish_connect(_callback_for(retry), user.id, "s1")
    assert result.repeated


async def test_static_client_secrets_are_not_cached_across_requests(monkeypatch):
    context = AuthContext(
        server_url="https://mcp.example", user_id="u1", account=str(uuid4())
    )
    clients = [
        RegisteredClient(issuer=context.server_url, client_id="id", client_secret=s)
        for s in ("first", "second")
    ]
    monkeypatch.setattr(oauth, "_static_client", AsyncMock(side_effect=clients))
    for client in clients:
        assert (await server_settings(context)).client == client
    assert (context.account, context.server_url) not in oauth._settings_cache


def test_http_exception_is_exact_and_still_requires_pkce(monkeypatch):
    local = "http://internal/mcp"
    monkeypatch.setattr(
        oauth.mcp_server_settings, "mcp_oauth_allow_http_urls", frozenset([local])
    )
    assert oauth._base_settings(local).allow_insecure_http
    assert not oauth._base_settings(local).assume_pkce_support
    assert not oauth._base_settings(local + "/other").allow_insecure_http
