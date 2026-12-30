"""Where "this MCP server needs authorization" is allowed to become a response.

It used to be an app-global exception handler, so *any* endpoint that touched
MCP could answer 401 with an auth URL, and the `ExceptionGroup` registration it
needed (the implicit 401 fires inside anyio task groups) swallowed unrelated
TaskGroup-wrapped exceptions on the way (design review §2.3, §2.4).

Now: the seam unwraps the client's connect failure, the endpoints whose job is
connecting answer explicitly, and nothing else can.
"""

from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from mcp.client.oauth import (
    AuthContext,
    AuthorizationRequiredError,
    OAuthUnavailableError,
)

from app.exceptions import DomainError, NotFoundError
from app.mcp.client import connection
from app.mcp.client.connection import ConnectionSpec
from app.mcp.client.exceptions import OAuthAuthorizationRequired, as_oauth_required
from app.mcp.client.urls import connect_url
from app.mcp.servers.models import MCPAuthType, MCPServerDB
from app.mcp.servers.schemas import AuthorizationRequired, ToolsListed
from app.mcp.servers.service import MCPServerService


AUTH_URL = "https://auth.example/authorize?client_id=abc"


def _server(auth_type=MCPAuthType.oauth2) -> MCPServerDB:
    return MCPServerDB(
        id=uuid4(), name="Example", url="https://mcp.example.com", auth_type=auth_type
    )


# ---------------------------------------------------------------------------
# as_oauth_required — the unwrap
# ---------------------------------------------------------------------------


def test_finds_the_requirement_however_deeply_it_is_wrapped():
    needed = OAuthAuthorizationRequired(AUTH_URL)
    nested = ExceptionGroup(
        "outer", [ExceptionGroup("inner", [ValueError("noise"), needed])]
    )

    assert as_oauth_required(needed) is needed
    assert as_oauth_required(nested) is needed


def test_the_first_failed_server_wins_when_several_need_authorization():
    """Concurrent connects can each fail with their own requirement; the
    caller shows one authorize URL, so it must be the first server's."""
    first = OAuthAuthorizationRequired("https://first.example/authorize")
    second = OAuthAuthorizationRequired("https://second.example/authorize")
    group = ExceptionGroup("tg", [ValueError("noise"), first, second])

    assert as_oauth_required(group) is first
    # A wrapper's own cause is still preferred over a sibling's.
    wrapped = RuntimeError("Client failed to connect")
    wrapped.__cause__ = first
    assert as_oauth_required(ExceptionGroup("tg", [wrapped, second])) is first


def test_the_sdks_own_error_becomes_the_servers_connect_link():
    """The SDK raises `AuthorizationRequiredError` naming the user and the
    server (its `account`), plain or as the cause of FastMCP's connect
    failure. Either way callers get our exception, carrying the connect link."""
    server_id = str(uuid4())
    error = AuthorizationRequiredError()
    error.context = AuthContext(
        server_url="https://mcp.example.com", user_id="u1", account=server_id
    )
    wrapped = RuntimeError("Client failed to connect: requires authorization")
    wrapped.__cause__ = error

    for raised in (error, wrapped, ExceptionGroup("tg", [wrapped])):
        found = as_oauth_required(raised)
        assert isinstance(found, OAuthAuthorizationRequired)
        assert found.url == connect_url(server_id)


def test_other_sdk_oauth_errors_are_not_an_authorization_requirement():
    """A provider outage must not show up as a prompt to connect."""
    assert as_oauth_required(OAuthUnavailableError()) is None


def test_leaves_unrelated_failures_alone():
    assert as_oauth_required(ValueError("noise")) is None
    assert as_oauth_required(ExceptionGroup("g", [ValueError("noise")])) is None


# ---------------------------------------------------------------------------
# the seam
# ---------------------------------------------------------------------------


class _FailingClient:
    """A FastMCP client whose connect fails the way the real one reports it:
    its own RuntimeError, raised *from* the actual failure."""

    def __init__(self, cause):
        self._cause = cause

    async def __aenter__(self):
        raise RuntimeError("Client failed to connect: nope") from self._cause

    async def __aexit__(self, *_exc):  # pragma: no cover — never entered
        return False


class _ConnectedClient:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *_exc):
        return False

    async def list_tools(self):
        return []


async def test_the_seam_unwraps_the_clients_connect_failure(monkeypatch):
    """The whole reason the global handler existed: the implicit 401 arrives
    wrapped, so a plain `except OAuthAuthorizationRequired` used to miss it."""
    needed = OAuthAuthorizationRequired(AUTH_URL)
    monkeypatch.setattr(
        connection, "build_client", lambda *a, **k: _FailingClient(needed)
    )

    with pytest.raises(OAuthAuthorizationRequired) as exc_info:
        async with connection.open_client(
            ConnectionSpec(url="https://mcp.example.com")
        ):
            pass

    assert exc_info.value.url == AUTH_URL


async def test_the_seam_leaves_other_failures_as_they_were(monkeypatch):
    monkeypatch.setattr(
        connection, "build_client", lambda *a, **k: _FailingClient(ValueError("boom"))
    )

    with pytest.raises(RuntimeError, match="failed to connect"):
        async with connection.open_client(
            ConnectionSpec(url="https://mcp.example.com")
        ):
            pass


async def test_a_requirement_raised_from_the_callers_body_is_unwrapped(monkeypatch):
    """Google-style servers answer `initialize` unauthenticated and challenge
    only later requests, so the requirement can arrive from the caller's own
    `list_tools()` — wrapped by FastMCP the same way. It must still come out
    plain, or `test_connection` would report a 500 instead of `oauth_required`."""
    needed = OAuthAuthorizationRequired(AUTH_URL)
    monkeypatch.setattr(connection, "build_client", lambda *a, **k: _ConnectedClient())

    with pytest.raises(OAuthAuthorizationRequired) as exc_info:
        async with connection.open_client(
            ConnectionSpec(url="https://mcp.example.com")
        ):
            raise RuntimeError("Server session was closed unexpectedly") from needed

    assert exc_info.value is needed


async def test_the_seam_does_not_touch_an_error_from_the_callers_body(monkeypatch):
    """P1-14's boundary, re-checked now that a `try` wraps the yield again."""
    monkeypatch.setattr(connection, "build_client", lambda *a, **k: _ConnectedClient())

    with pytest.raises(NotFoundError):
        async with connection.open_client(
            ConnectionSpec(url="https://mcp.example.com")
        ):
            raise NotFoundError("the caller's own problem")


def _async_cm(value):
    @asynccontextmanager
    async def _cm():
        yield value

    return _cm()


# ---------------------------------------------------------------------------
# list-tools: an answer, not an exception
# ---------------------------------------------------------------------------


async def _list_tools(*, authorized: bool, connect=None, server=None):
    service = MCPServerService(AsyncMock())
    with (
        patch(
            "app.mcp.servers.service.is_authorized",
            new=AsyncMock(return_value=authorized),
        ),
        patch(
            "app.mcp.servers.service.connect_to_server",
            connect or (lambda *a, **k: _async_cm(_ConnectedClient())),
        ),
    ):
        return await service.list_tools(server or _server(), "user-1")


async def test_list_tools_returns_the_connect_link_for_an_unconnected_server():
    """auxilia's own link, never a provider URL: the OAuth flow starts when a
    signed-in browser opens it, so answering here starts nothing."""
    server = _server()

    result = await _list_tools(authorized=False, server=server)

    assert isinstance(result, AuthorizationRequired)
    assert result.status == "auth_required"
    assert result.auth_url == connect_url(server.id)


async def test_list_tools_returns_the_auth_url_when_the_handshake_401s(monkeypatch):
    """A token the server revoked looks authorized until the handshake, so the
    *implicit* 401 must reach the same answer as the explicit one.

    This one runs the real `connect_to_server` and the real `open_client`, and
    fails the connect with the wrapped form FastMCP actually produces — a
    mocked `connect_to_server` would skip the seam that unwraps it and prove
    nothing about this path. `auth_type=none` keeps the credential resolution
    out of it.
    """
    needed = OAuthAuthorizationRequired(AUTH_URL)
    monkeypatch.setattr(
        connection, "build_client", lambda *a, **k: _FailingClient(needed)
    )
    service = MCPServerService(AsyncMock())

    result = await service.list_tools(_server(MCPAuthType.none), "user-1")

    assert isinstance(result, AuthorizationRequired)
    assert result.auth_url == AUTH_URL


async def test_list_tools_returns_tools_when_connected():
    tool = MagicMock()
    tool.name = "search"
    tool.description = "Search things"
    client = _ConnectedClient()
    client.list_tools = AsyncMock(return_value=[tool])  # type: ignore[method-assign]

    def _connect(*_args, **_kwargs):
        return _async_cm(client)

    result = await _list_tools(authorized=True, connect=_connect)

    assert isinstance(result, ToolsListed)
    assert result.status == "ok"
    assert [t.name for t in result.tools] == ["search"]


async def test_list_tools_still_fails_loudly_on_a_real_error():
    """Only the authorization condition is an answer; a broken server is not."""

    def _connect(*_args, **_kwargs):
        @asynccontextmanager
        async def _cm():
            raise DomainError("connection refused")
            yield  # pragma: no cover

        return _cm()

    with pytest.raises(DomainError):
        await _list_tools(authorized=True, connect=_connect)


# ---------------------------------------------------------------------------
# and nowhere else
# ---------------------------------------------------------------------------


def test_the_app_registers_no_oauth_handler():
    """A guard, not a tautology: re-adding it would quietly restore "any
    endpoint touching MCP can answer 401 with an auth URL". If a global handler
    is genuinely wanted, this test is the place to argue for it.

    The app *does* register an `ExceptionGroup` handler again (P3-4), and that
    is not a relapse: it only re-dispatches a `DomainError` leaf to the status
    the code already chose. `OAuthAuthorizationRequired` is not a `DomainError`,
    so a group carrying one is re-raised as a 500 exactly as it is today — the
    test below pins that rather than trusting the reasoning."""
    from app.main import app

    assert OAuthAuthorizationRequired not in set(app.exception_handlers)


def test_the_exception_group_handler_cannot_answer_with_an_auth_url():
    """The one way P3-4's group handler could undo P3-3: if a wrapped
    `OAuthAuthorizationRequired` came back out as a 401 with an auth URL from
    any endpoint at all."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.main import app

    mirror = FastAPI()
    for exc_type, handler in app.exception_handlers.items():
        mirror.add_exception_handler(exc_type, handler)  # type: ignore[arg-type]

    @mirror.get("/boom")
    async def boom():
        raise ExceptionGroup("tg", [OAuthAuthorizationRequired(AUTH_URL)])

    response = TestClient(mirror, raise_server_exceptions=False).get("/boom")

    assert response.status_code == 500
    assert AUTH_URL not in response.text
