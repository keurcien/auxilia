"""`resolve_connection` — the single auth-type → transport dispatch.

Two implementations used to answer this question (the client-config factory and
the handshake path) and they had drifted: the factory raised on an unknown auth
type while the handshake silently connected *unauthenticated*, and both wrote a
missing API key into the header as the literal `Bearer None` (design review
§4.1). These tests pin both fixes, and that the memo actually memoizes.
"""

from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest

from app.exceptions import DomainValidationError
from app.mcp.client import connectivity
from app.mcp.client.connection import ConnectionSpec
from app.mcp.client.connectivity import CredentialCache, resolve_connection
from app.mcp.servers.models import MCPAuthType, MCPServerDB


def _server(auth_type, **kwargs) -> MCPServerDB:
    return MCPServerDB(
        id=kwargs.pop("id", uuid4()),
        name=kwargs.pop("name", "Example"),
        url=kwargs.pop("url", "https://mcp.example.com"),
        auth_type=auth_type,
        **kwargs,
    )


def _repository(*, api_key=None, oauth=None) -> MagicMock:
    repo = MagicMock()
    repo.get_api_key = AsyncMock(return_value=api_key)
    repo.get_oauth_credentials = AsyncMock(return_value=oauth)
    return repo


async def test_no_auth_sends_nothing():
    server = _server(MCPAuthType.none)
    spec = await resolve_connection(server, "u1", _repository())

    assert spec == ConnectionSpec(url=server.url)


async def test_api_key_becomes_a_bearer_header():
    spec = await resolve_connection(
        _server(MCPAuthType.api_key), "u1", _repository(api_key="secret")
    )

    assert spec.headers == {"Authorization": "Bearer secret"}
    assert spec.auth is None


async def test_a_missing_api_key_is_an_error_not_a_bearer_none():
    """The old code formatted `None` into the header and let the server answer
    with an opaque 401."""
    with pytest.raises(DomainValidationError, match="no API key stored"):
        await resolve_connection(
            _server(MCPAuthType.api_key, name="Stripe"), "u1", _repository()
        )


async def test_an_unknown_auth_type_raises_instead_of_connecting_open():
    server = _server(MCPAuthType.none)
    object.__setattr__(server, "auth_type", "totally-new-scheme")

    with pytest.raises(DomainValidationError, match="Unsupported MCP auth type"):
        await resolve_connection(server, "u1", _repository())


async def test_oauth_hands_the_transport_the_users_auth():
    server = _server(MCPAuthType.oauth2)
    auth = MagicMock()

    with patch(
        "app.mcp.client.connectivity.oauth_auth", AsyncMock(return_value=auth)
    ) as build:
        spec = await resolve_connection(server, "u1", _repository())

    assert spec.auth is auth
    assert spec.headers is None
    # Keyed by this user and this server: the wrong pair is someone else's token.
    build.assert_awaited_once_with(server, "u1")


async def test_the_memo_resolves_each_api_key_once_per_run_graph():
    """A parent and its subagents bind the same server; the key behind it is
    the same for all of them, so the query happens once — not once per agent."""
    server = _server(MCPAuthType.api_key)
    repository = _repository(api_key="secret")
    memo = CredentialCache()

    for _ in range(3):
        await resolve_connection(server, "u1", repository, credentials=memo)

    repository.get_api_key.assert_awaited_once()


async def test_without_a_memo_every_call_reads():
    server = _server(MCPAuthType.api_key)
    repository = _repository(api_key="secret")

    for _ in range(2):
        await resolve_connection(server, "u1", repository)

    assert repository.get_api_key.await_count == 2


# ---------------------------------------------------------------------------
# connect_to_server — the handshake path uses the same seam
# ---------------------------------------------------------------------------


async def test_connect_to_server_hands_the_resolved_spec_to_the_client():
    """The handshake used to carry its own auth-type branch; the only thing it
    should do now is open what the seam resolved."""
    opened: dict = {}

    @asynccontextmanager
    async def _fake_open_client(spec, **kwargs):
        opened["spec"] = spec
        opened["kwargs"] = kwargs
        yield "client"

    resolved = ConnectionSpec(
        url="https://mcp.example.com", headers={"Authorization": "Bearer k"}
    )
    with (
        patch.object(connectivity, "open_client", _fake_open_client),
        patch.object(connectivity, "MCPServerRepository"),
        patch.object(
            connectivity, "resolve_connection", new=AsyncMock(return_value=resolved)
        ),
    ):
        server = _server(MCPAuthType.api_key)
        async with connectivity.connect_to_server(server, "u1", MagicMock()) as result:
            assert result == "client"

    assert opened["spec"] is resolved
    assert opened["kwargs"] == {"terminate_on_close": True}


async def test_connect_to_server_opens_nothing_when_the_credential_is_missing():
    """An api_key server with no stored key must fail before the handshake,
    not connect with `Bearer None` and get an opaque 401 back."""
    with (
        patch.object(connectivity, "open_client") as open_client,
        patch.object(connectivity, "MCPServerRepository", return_value=_repository()),
        pytest.raises(DomainValidationError),
    ):
        async with connectivity.connect_to_server(
            _server(MCPAuthType.api_key), "u1", MagicMock()
        ):
            pass

    open_client.assert_not_called()
