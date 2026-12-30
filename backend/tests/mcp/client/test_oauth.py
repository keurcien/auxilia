"""auxilia's OAuth client for MCP servers, against a provider that is really
there.

The flow is the SDK's (`mcp.client.oauth`); what these tests pin is auxilia's
use of it — who a token belongs to, which browser may finish a flow, the
per-provider quirks, and the cases the old hand-written provider existed for.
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

import pytest
import uvicorn
from mcp.client.oauth import (
    AuthContext,
    AuthorizationFailedError,
    RegisteredClient,
    StoreKey,
    issuer_hash,
)
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.mcp.client import oauth
from app.mcp.client.connection import ConnectionSpec, open_client
from app.mcp.client.connectivity import is_authorized, oauth_auth, resolve_connection
from app.mcp.client.exceptions import OAuthAuthorizationRequired
from app.mcp.client.oauth import (
    get_oauth_app,
    quirk_authorization_params,
    resolve_quirks,
    server_settings,
    user_auth,
)
from app.mcp.client.storage import RedisOAuthStore
from app.mcp.client.urls import callback_url, connect_url, redirect_uri
from app.mcp.servers.models import MCPAuthType, MCPServerDB
from app.utils.encryption import encrypt_value


@dataclass
class Provider:
    """A fake MCP server and authorization server on one origin."""

    base: str
    # "standard": Protected Resource Metadata + metadata at the origin, with the
    #   trailing-slash issuer mismatch Google has.
    # "under_path": nothing but a 401 and metadata under the MCP path (TikTok).
    shape: str = "standard"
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
        return {
            # No trailing slash here, one in the PRM below: Google's shape.
            "issuer": base + prefix,
            "authorization_endpoint": f"{base}{prefix}/authorize",
            "token_endpoint": f"{base}{prefix}/token",
            "registration_endpoint": f"{base}{prefix}/register",
            "response_types_supported": ["code"],
            "code_challenge_methods_supported": ["S256"],
            "token_endpoint_auth_methods_supported": provider.auth_methods,
        }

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
# Quirks and per-server settings
# ---------------------------------------------------------------------------


def test_quirks_match_by_server_url_or_by_issuer():
    assert [q.name for q in resolve_quirks(server_url="https://mcp.supabase.com/mcp")]
    assert resolve_quirks(server_url="https://mcp.example.com") == []
    # An issuer matches with or without its trailing slash.
    for issuer in ("https://accounts.google.com", "https://accounts.google.com/"):
        assert [q.name for q in resolve_quirks(issuer=issuer)] == ["google"]


def test_google_gets_the_params_that_make_it_issue_a_refresh_token():
    assert quirk_authorization_params(issuer="https://accounts.google.com") == {
        "access_type": "offline",
        "prompt": "consent",
    }


async def test_issuer_keyed_params_reach_the_authorize_url(provider, monkeypatch):
    """The settings lookup runs before discovery, so a quirk keyed on the
    authorization server is applied by the step that builds the URL."""
    quirk = oauth.OAuthQuirk(
        name="fake", issuer=provider.base, authorization_params={"access_type": "x"}
    )
    monkeypatch.setattr(oauth, "OAUTH_QUIRKS", (quirk,))

    query = await _authorize(provider.server(), "user-1")

    assert query["access_type"] == "x"


async def test_a_fixed_scope_replaces_the_scopes_the_server_suggests(
    provider, monkeypatch
):
    quirk = oauth.OAuthQuirk(name="fake", server_url=provider.mcp_url, scope="a b")
    monkeypatch.setattr(oauth, "OAUTH_QUIRKS", (quirk,))

    query = await _authorize(provider.server(), "user-1")

    assert query["scope"] == "a b"


async def test_a_quirk_can_pin_the_registered_auth_method(provider, monkeypatch):
    """Supabase advertises client_secret_basic and then rejects it."""
    provider.auth_methods = ["client_secret_basic", "client_secret_post"]
    quirk = oauth.OAuthQuirk(
        name="fake",
        server_url=provider.mcp_url,
        token_endpoint_auth_method="client_secret_post",
    )
    monkeypatch.setattr(oauth, "OAUTH_QUIRKS", (quirk,))

    await _authorize(provider.server(), "user-1")

    [registration] = provider.registrations
    assert registration["token_endpoint_auth_method"] == "client_secret_post"


async def test_an_admin_entered_client_is_used_instead_of_registering(
    provider, monkeypatch
):
    provider.auth_methods = ["client_secret_post"]
    client = RegisteredClient(
        issuer=provider.base, client_id="static-id", client_secret="static-secret"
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
    # What auxilia accepted before the move to the SDK's flow, kept.
    assert first.assume_pkce_support and first.allow_insecure_http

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
    await redis.set(f"{base}:oauth_metadata", "{}")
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


async def test_importing_never_replaces_a_newer_connection(provider, fake_shared_redis):
    server = provider.server()
    query = await _authorize(server, "user-1")
    await get_oauth_app().finish_authorization(
        query["callback"], user_id="user-1", session_id="s1"
    )
    before = await fake_shared_redis.get(f"mcp:user-1:{server.id}:oauth_tokens")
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
