"""Connecting an OAuth MCP server from a browser: `GET /mcp-servers/{id}/connect`
starts the flow, `GET /mcp-servers/oauth/{issuer_hash}/callback` finishes it.

The OAuth flow itself is the SDK's, exercised for real in
tests/mcp/client/test_oauth.py. These tests pin what the endpoints add: who is
asked to sign in, which browser session a flow is bound to, and what a person
sees when it ends.
"""

from types import SimpleNamespace
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from mcp.client.oauth import (
    AuthorizationFailedError,
    OAuthUnavailableError,
    PreRegistrationRequiredError,
    issuer_hash,
)

from app.auth.dependencies import get_current_user_optional
from app.auth.settings import auth_settings
from app.exceptions import DomainValidationError, NotFoundError
from app.main import app
from app.mcp.client import oauth
from app.mcp.client.urls import callback_url, connect_url, redirect_uri
from app.mcp.servers import router as router_module
from app.mcp.servers.connect import (
    ConnectContext,
    read_connect_context,
    sign_connect_context,
)
from app.mcp.servers.service import get_mcp_server_service


PROVIDER_URL = "https://idp.example/authorize?client_id=abc"


@pytest.fixture
def service():
    service = AsyncMock()
    service.get.return_value = SimpleNamespace(id=uuid4(), name="Notion")
    service.start_connect.return_value = PROVIDER_URL
    app.dependency_overrides[get_mcp_server_service] = lambda: service
    yield service
    app.dependency_overrides.pop(get_mcp_server_service, None)


@pytest.fixture
def signed_in():
    user = SimpleNamespace(id=uuid4())
    app.dependency_overrides[get_current_user_optional] = lambda: user
    yield user
    app.dependency_overrides.pop(get_current_user_optional, None)


@pytest.fixture
def signed_out():
    app.dependency_overrides[get_current_user_optional] = lambda: None
    yield
    app.dependency_overrides.pop(get_current_user_optional, None)


def _connect(client, server_id, **params):
    return client.get(
        f"/mcp-servers/{server_id}/connect", params=params, follow_redirects=False
    )


# ---------------------------------------------------------------------------
# /connect
# ---------------------------------------------------------------------------


def test_connect_sends_the_browser_to_the_provider(client, service, signed_in):
    server_id = uuid4()

    response = _connect(client, server_id)

    assert response.status_code == 302
    assert response.headers["location"] == PROVIDER_URL
    service.get.assert_awaited_once_with(server_id)
    server, user, session_id, context = service.start_connect.await_args.args
    assert server is service.get.return_value
    assert user is signed_in
    assert session_id
    assert context is None


def test_one_browser_keeps_one_session_across_connects(client, service, signed_in):
    """The session id lives in the signed session cookie; a second server
    connected from the same browser reuses it, another browser gets its own."""
    _connect(client, uuid4())
    _connect(client, uuid4())
    first, second = (call.args[2] for call in service.start_connect.await_args_list)
    assert first == second

    client.cookies.clear()
    _connect(client, uuid4())
    assert service.start_connect.await_args.args[2] != first


def test_a_visitor_who_is_not_signed_in_signs_in_first_and_comes_back(
    client, service, signed_out
):
    """A link opened from Slack or handed to an API client lands in a browser
    that may hold no auxilia session. Nothing starts; the visitor is sent to
    sign in with the link — context included — as the place to return to."""
    server_id = uuid4()

    response = _connect(client, server_id, ctx="signed.context")

    assert response.status_code == 302
    location = urlsplit(response.headers["location"])
    assert response.headers["location"].startswith(
        f"{auth_settings.FRONTEND_URL}/auth?"
    )
    [next_path] = parse_qs(location.query)["next"]
    assert next_path == (
        f"/api/backend/mcp-servers/{server_id}/connect?ctx=signed.context"
    )
    service.start_connect.assert_not_awaited()


def test_connect_passes_the_links_signed_context_on(client, service, signed_in):
    context = sign_connect_context(str(signed_in.id), {"slack": {"channel": "C1"}})

    _connect(client, uuid4(), ctx=context)

    assert service.start_connect.await_args.args[3] == ConnectContext(
        user_id=str(signed_in.id), data={"slack": {"channel": "C1"}}
    )


@pytest.mark.parametrize(
    ("error", "status", "text"),
    [
        (NotFoundError("MCP server not found"), 404, "MCP server not found"),
        (DomainValidationError("This MCP server does not use OAuth"), 400, "OAuth"),
        (OAuthUnavailableError("down"), 502, "Could not reach the provider"),
    ],
)
def test_a_connect_that_cannot_start_ends_on_a_page_not_json(
    client, service, signed_in, error, status, text
):
    """A person is looking at this in a popup or a tab."""
    service.start_connect.side_effect = error

    response = _connect(client, uuid4())

    assert response.status_code == status
    assert response.headers["content-type"].startswith("text/html")
    assert text in response.text


def test_a_provider_that_needs_a_registered_client_names_the_redirect_uri(
    client, service, signed_in
):
    error = PreRegistrationRequiredError("no registration endpoint")
    error.issuer = "https://idp.example"
    error.redirect_uri = "https://auxilia.example/api/backend/cb"
    service.start_connect.side_effect = error

    response = _connect(client, uuid4())

    assert response.status_code == 400
    assert "https://auxilia.example/api/backend/cb" in response.text


# ---------------------------------------------------------------------------
# the callback
# ---------------------------------------------------------------------------


def _callback(client, issuer="abc123", query="code=xyz&state=st"):
    return client.get(f"/mcp-servers/oauth/{issuer}/callback?{query}")


def _finished(service, data=None, name="Notion"):
    result = SimpleNamespace(data=data or {}, account=str(uuid4()), repeated=False)
    service.finish_connect.return_value = (result, SimpleNamespace(name=name))


def test_the_callback_finishes_the_flow_for_this_user_and_session(
    client, service, signed_in
):
    _finished(service)
    _connect(client, uuid4())
    session_id = service.start_connect.await_args.args[2]

    response = _callback(client)

    assert response.status_code == 200
    assert "Notion" in response.text
    assert "window.close()" in response.text
    # The URL the SDK checks is the public one — through the frontend's proxy —
    # because that is the redirect URI the provider was given. The user and the
    # session come from this request's cookies, never from its URL.
    service.finish_connect.assert_awaited_once_with(
        callback_url("abc123", "code=xyz&state=st"), signed_in.id, session_id
    )


@pytest.mark.parametrize("who", ["signed_out", "no_session"])
def test_the_callback_refuses_a_browser_it_cannot_identify(
    client, service, request, who
):
    """No auxilia sign-in, or no session that started a flow: nothing to check
    the response against, so the code is never exchanged."""
    request.getfixturevalue("signed_out" if who == "signed_out" else "signed_in")

    response = _callback(client)

    assert response.status_code == 401
    assert response.headers["content-type"].startswith("text/html")
    service.finish_connect.assert_not_awaited()


@pytest.mark.parametrize(
    ("reason", "text"),
    [
        ("wrong_user", "different auxilia account"),
        ("wrong_session", "different browser"),
        ("access_denied", "Access was not granted"),
        ("state_not_found", "expired"),
    ],
)
def test_a_refused_callback_says_what_the_user_can_do(
    client, service, signed_in, reason, text
):
    _connect(client, uuid4())
    service.finish_connect.side_effect = AuthorizationFailedError("no", reason=reason)

    response = _callback(client)

    assert response.status_code == 400
    assert text in response.text
    assert "window.close()" not in response.text


def test_a_link_from_slack_reports_back_to_its_thread(
    client, service, signed_in, monkeypatch
):
    notify = AsyncMock()
    monkeypatch.setattr(router_module, "notify_connected", notify)
    target = {"channel": "C1", "thread_ts": "111.1"}
    _finished(service, data={"slack": target})
    _connect(client, uuid4())

    assert _callback(client).status_code == 200

    service.finish_connect.return_value[0].repeated = True
    assert _callback(client).status_code == 200
    notify.assert_awaited_once_with(target, "Notion")


def test_a_connect_from_the_web_app_notifies_nobody(
    client, service, signed_in, monkeypatch
):
    notify = AsyncMock()
    monkeypatch.setattr(router_module, "notify_connected", notify)
    _finished(service)
    _connect(client, uuid4())

    _callback(client)

    notify.assert_not_awaited()


def test_page_text_is_escaped(client, service, signed_in):
    """The server name is admin-entered and lands in HTML."""
    _finished(service, name="<script>alert(1)</script>")
    _connect(client, uuid4())

    response = _callback(client)

    assert "<script>alert(1)</script>" not in response.text
    assert "&lt;script&gt;" in response.text


# ---------------------------------------------------------------------------
# connect links and their context
# ---------------------------------------------------------------------------


def test_a_connect_link_goes_through_the_frontends_backend_proxy():
    """So it lands on the host that holds the visitor's auxilia cookies."""
    server_id = uuid4()

    assert connect_url(server_id) == (
        f"{auth_settings.FRONTEND_URL}/api/backend/mcp-servers/{server_id}/connect"
    )
    with_context = connect_url(server_id, "a.b+c")
    assert parse_qs(urlsplit(with_context).query) == {"ctx": ["a.b+c"]}


def test_a_context_round_trips_and_a_forged_one_reads_as_none():
    token = sign_connect_context("user-1", {"slack": {"channel": "C1"}})

    assert read_connect_context(token) == ConnectContext(
        user_id="user-1", data={"slack": {"channel": "C1"}}
    )
    assert read_connect_context(None) is None
    assert read_connect_context("not-a-token") is None
    assert read_connect_context(token[:-2] + "xx") is None


def test_a_connect_context_is_not_an_access_token_and_vice_versa():
    """Both are signed with the same key. A context must not authenticate a
    request, and a session token must not be accepted as a link's context."""
    from app.auth.utils import create_access_token, decode_access_token

    context = sign_connect_context(str(uuid4()), {})
    assert decode_access_token(context) is None

    access = create_access_token(uuid4())
    assert decode_access_token(access) is not None
    assert read_connect_context(access) is None


# ---------------------------------------------------------------------------
# the redirect URI an admin registers
# ---------------------------------------------------------------------------


def test_an_admin_can_look_up_the_redirect_uri_to_register(
    client, admin_user, monkeypatch
):
    monkeypatch.setattr(
        oauth, "_discover_issuer", AsyncMock(return_value="https://idp.example")
    )

    response = client.get(
        "/mcp-servers/oauth/redirect-uri", params={"url": "https://mcp.example/mcp"}
    )

    assert response.status_code == 200
    # Names the discovered authorization server, not just any hash.
    assert response.json()["redirect_uri"] == redirect_uri().replace(
        "{issuer_hash}", issuer_hash("https://idp.example")
    )


def test_the_redirect_uri_lookup_is_admin_only(client, current_user):
    response = client.get(
        "/mcp-servers/oauth/redirect-uri", params={"url": "https://mcp.example/mcp"}
    )

    assert response.status_code == 403


def test_a_server_whose_provider_cannot_be_found_is_a_400(
    client, admin_user, monkeypatch
):
    monkeypatch.setattr(
        oauth,
        "_discover_issuer",
        AsyncMock(side_effect=OAuthUnavailableError("no metadata")),
    )

    response = client.get(
        "/mcp-servers/oauth/redirect-uri", params={"url": "https://nope.example"}
    )

    assert response.status_code == 400
