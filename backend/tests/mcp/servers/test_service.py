"""Tests for MCPServerService: CRUD rules, the admin view of stored
connections, the state an edit invalidates, and starting an OAuth connection.
"""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest

from app.exceptions import (
    AlreadyExistsError,
    DomainValidationError,
    PermissionDeniedError,
)
from app.mcp.servers import service as service_module
from app.mcp.servers.connect import ConnectContext
from app.mcp.servers.models import MCPAuthType
from app.mcp.servers.schemas import MCPServerCreate, MCPServerPatch
from app.mcp.servers.service import MCPServerService


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def mock_db():
    db = AsyncMock()
    db.add = MagicMock()
    db.commit = AsyncMock()
    db.flush = AsyncMock()
    db.execute = AsyncMock()
    return db


@pytest.fixture
def mock_repo():
    repo = MagicMock()
    repo.get_by_url = AsyncMock()
    repo.get = AsyncMock()
    repo.create = AsyncMock()
    repo.update = AsyncMock()
    repo.create_or_update_api_key = AsyncMock()
    repo.create_or_update_oauth_credentials = AsyncMock()
    repo.update_oauth_credentials = AsyncMock()
    repo.get_oauth_credentials = AsyncMock()
    repo.delete_credentials = AsyncMock()
    repo.set_oauth_issuer = AsyncMock()
    return repo


@pytest.fixture
def service(mock_db, mock_repo):
    svc = MCPServerService(mock_db)
    svc.repository = mock_repo
    return svc


def make_mcp_server(**kwargs):
    server = MagicMock()
    server.id = kwargs.get("id", uuid4())
    server.url = kwargs.get("url", "https://mcp.example.com/mcp")
    return server


# ---------------------------------------------------------------------------
# create
# ---------------------------------------------------------------------------


async def test_create_raises_already_exists_when_url_taken(service, mock_repo):
    mock_repo.get_by_url.return_value = make_mcp_server()

    data = MCPServerCreate(name="Duplicate", url="https://mcp.example.com/mcp")
    with pytest.raises(AlreadyExistsError) as exc_info:
        await service.create(data)

    assert exc_info.value.detail == "An MCP server with this URL already exists"
    mock_repo.create.assert_not_called()


async def test_create_succeeds_when_url_is_new(service, mock_repo):
    mock_repo.get_by_url.return_value = None
    created = make_mcp_server()
    mock_repo.create.return_value = created

    data = MCPServerCreate(name="Fresh", url="https://fresh.example.com/mcp")
    result = await service.create(data)

    assert result is created
    mock_repo.create.assert_awaited_once()


async def test_create_checks_duplicate_before_validating_auth(service, mock_repo):
    """A duplicate URL is reported as a conflict even if other fields are invalid."""
    mock_repo.get_by_url.return_value = make_mcp_server()

    # api_key auth without a key would normally raise DomainValidationError,
    # but the duplicate check runs first.
    data = MCPServerCreate(
        name="Duplicate",
        url="https://mcp.example.com/mcp",
        auth_type=MCPAuthType.api_key,
    )
    with pytest.raises(AlreadyExistsError):
        await service.create(data)


async def test_create_still_validates_api_key_for_new_url(service, mock_repo):
    mock_repo.get_by_url.return_value = None

    data = MCPServerCreate(
        name="Fresh",
        url="https://fresh.example.com/mcp",
        auth_type=MCPAuthType.api_key,
    )
    with pytest.raises(DomainValidationError):
        await service.create(data)

    mock_repo.create.assert_not_called()


# ---------------------------------------------------------------------------
# update — partial OAuth credentials
# ---------------------------------------------------------------------------


async def test_update_patches_client_id_without_secret(service, mock_repo):
    # Editing the client_id while leaving the secret blank must patch client_id
    # and pass client_secret=None so the stored secret is kept.
    server = make_mcp_server()
    server.auth_type = MCPAuthType.oauth2
    mock_repo.get.return_value = server
    mock_repo.update.return_value = server

    await service.update(server.id, MCPServerPatch(oauth_client_id="new-client-id"))

    mock_repo.update_oauth_credentials.assert_awaited_once()
    kwargs = mock_repo.update_oauth_credentials.await_args.kwargs
    assert kwargs["client_id"] == "new-client-id"
    assert kwargs["client_secret"] is None


async def test_update_skips_oauth_when_no_credential_fields(service, mock_repo):
    server = make_mcp_server()
    server.auth_type = MCPAuthType.oauth2
    mock_repo.get.return_value = server
    mock_repo.update.return_value = server

    await service.update(server.id, MCPServerPatch(name="Renamed"))

    mock_repo.update_oauth_credentials.assert_not_awaited()


# ---------------------------------------------------------------------------
# to_response — exposes client_id, never the secret
# ---------------------------------------------------------------------------


def _server_db(auth_type):
    from datetime import UTC, datetime

    from app.mcp.servers.models import MCPServerDB

    now = datetime(2026, 1, 1, tzinfo=UTC)
    return MCPServerDB(
        name="srv",
        url="https://mcp.example.com/mcp",
        auth_type=auth_type,
        created_at=now,
        updated_at=now,
    )


async def test_to_response_includes_oauth_client_id(service, mock_repo):
    server = _server_db(MCPAuthType.oauth2)
    mock_repo.get_oauth_credentials.return_value = SimpleNamespace(client_id="cid-123")

    response = await service.to_response(server)

    assert response.oauth_client_id == "cid-123"
    # The secret is never part of the response shape.
    assert not hasattr(response, "oauth_client_secret")


async def test_to_response_omits_client_id_for_non_oauth(service, mock_repo):
    server = _server_db(MCPAuthType.none)

    response = await service.to_response(server)

    assert response.oauth_client_id is None
    mock_repo.get_oauth_credentials.assert_not_awaited()


# ---------------------------------------------------------------------------
# get_oauth_secret_hint — last4 + length, never the full secret
# ---------------------------------------------------------------------------


async def test_secret_hint_returns_last4_and_length(service, mock_repo, monkeypatch):
    monkeypatch.setattr(
        service_module, "decrypt_value", lambda _: "supersecretvalue1234"
    )
    mock_repo.get_oauth_credentials.return_value = SimpleNamespace(
        client_secret_encrypted="enc"
    )

    hint = await service.get_oauth_secret_hint(uuid4())

    assert hint.is_set is True
    assert hint.last4 == "1234"
    assert hint.length == len("supersecretvalue1234")


async def test_secret_hint_not_set_when_no_credentials(service, mock_repo):
    mock_repo.get_oauth_credentials.return_value = None

    hint = await service.get_oauth_secret_hint(uuid4())

    assert hint.is_set is False
    assert hint.last4 is None
    assert hint.length is None


async def test_secret_hint_omits_last4_for_short_secret(
    service, mock_repo, monkeypatch
):
    # Secrets shorter than 10 chars expose length only, never a suffix.
    monkeypatch.setattr(service_module, "decrypt_value", lambda _: "short1")
    mock_repo.get_oauth_credentials.return_value = SimpleNamespace(
        client_secret_encrypted="enc"
    )

    hint = await service.get_oauth_secret_hint(uuid4())

    assert hint.is_set is True
    assert hint.last4 is None
    assert hint.length == len("short1")


async def test_secret_hint_404_for_missing_server(service, mock_repo):
    from app.exceptions import NotFoundError

    mock_repo.get.return_value = None  # get_or_404 -> NotFoundError

    with pytest.raises(NotFoundError):
        await service.get_oauth_secret_hint(uuid4())


# ---------------------------------------------------------------------------
# connections — list + revoke (Redis-backed, admin surface)
# ---------------------------------------------------------------------------


def _connections_store(monkeypatch, *, current=(), legacy=()):
    """Fake OAuthConnections: who holds tokens in the current and old formats."""
    store = MagicMock()

    async def _list(_server_id, *, legacy_only=False, **kwargs):
        return list(legacy if kwargs.get("legacy", legacy_only) else current)

    store.list_connected_user_ids = AsyncMock(side_effect=_list)
    store.clear_user_server = AsyncMock(return_value=3)
    monkeypatch.setattr(service_module, "OAuthConnections", lambda: store)
    return store


def _statuses(monkeypatch, state_by_user):
    """Fake `user_auth`: the SDK's stored status per user id."""

    def _auth(_server, user_id):
        state = state_by_user[str(user_id)]
        return SimpleNamespace(
            status=AsyncMock(return_value=SimpleNamespace(state=state))
        )

    monkeypatch.setattr(service_module, "user_auth", _auth)


def _users_repo(users):
    repo = MagicMock()
    repo.list_by_ids = AsyncMock(return_value=users)
    return repo


async def test_list_connections_classifies_token_status(
    service, mock_repo, monkeypatch
):
    server = make_mcp_server()
    mock_repo.get.return_value = server
    expired_id, changed_id, fresh_id, legacy_id = uuid4(), uuid4(), uuid4(), uuid4()

    store = _connections_store(
        monkeypatch,
        current=[str(expired_id), str(changed_id), str(fresh_id)],
        # Also listed in the old format: counted once, by its current status.
        legacy=[str(legacy_id), str(fresh_id)],
    )
    _statuses(
        monkeypatch,
        {
            # Cannot be used or renewed — dead until the user re-auths.
            str(expired_id): "expired",
            # Stored for settings the server no longer has — same outcome.
            str(changed_id): "not_authorized",
            str(fresh_id): "authorized",
        },
    )

    users = [
        SimpleNamespace(id=expired_id, name="Ada", email="ada@x.io", picture_url=None),
        SimpleNamespace(id=changed_id, name="Bob", email="bob@x.io", picture_url=None),
        SimpleNamespace(
            id=fresh_id,
            name="Cleo",
            email="cleo@x.io",
            picture_url="https://x.io/c.png",
        ),
        SimpleNamespace(id=legacy_id, name="Dee", email="dee@x.io", picture_url=None),
    ]
    monkeypatch.setattr(service_module, "UserRepository", lambda db: _users_repo(users))

    server_id = uuid4()
    connections = await service.list_connections(server_id)

    # Current tokens are listed for the server's URL as it is now: the store
    # leaves out tokens stored for an address the server no longer has.
    store.list_connected_user_ids.assert_any_await(
        str(server_id), server_url=server.url
    )
    by_user = {c.user_id: c for c in connections}
    assert by_user[expired_id].status == "expired"
    assert by_user[changed_id].status == "expired"
    assert by_user[fresh_id].status == "active"
    # Not imported yet: no status to read, so it counts as connected.
    assert by_user[legacy_id].status == "active"
    assert by_user[expired_id].name == "Ada"
    # Sorted by display name, each user once.
    assert [c.name for c in connections] == ["Ada", "Bob", "Cleo", "Dee"]


async def test_list_connections_keeps_orphaned_tokens_of_deleted_users(
    service, mock_repo, monkeypatch
):
    mock_repo.get.return_value = make_mcp_server()
    ghost_id = uuid4()
    _connections_store(monkeypatch, current=[str(ghost_id)])
    _statuses(monkeypatch, {str(ghost_id): "authorized"})
    monkeypatch.setattr(service_module, "UserRepository", lambda db: _users_repo([]))

    connections = await service.list_connections(uuid4())

    assert len(connections) == 1
    assert connections[0].user_id == ghost_id
    assert connections[0].name is None
    assert connections[0].email is None


async def test_delete_connection_clears_only_that_users_keys(
    service, mock_repo, monkeypatch
):
    mock_repo.get.return_value = make_mcp_server()
    store = _connections_store(monkeypatch)

    server_id, user_id = uuid4(), uuid4()
    result = await service.delete_connection(server_id, user_id)

    assert result == {"deleted_keys": 3}
    store.clear_user_server.assert_awaited_once_with(str(user_id), str(server_id))


# ---------------------------------------------------------------------------
# start_connect — the one place an OAuth flow starts
# ---------------------------------------------------------------------------


def _starting_auth(monkeypatch):
    start = AsyncMock(
        return_value=SimpleNamespace(
            url="https://idp.example/authorize", state="sdk-state"
        )
    )
    monkeypatch.setattr(
        service_module,
        "user_auth",
        MagicMock(return_value=SimpleNamespace(start_authorization=start)),
    )
    return start


async def test_start_connect_binds_the_flow_to_the_user_and_browser_session(
    service, monkeypatch
):
    start = _starting_auth(monkeypatch)
    server = make_mcp_server()
    server.auth_type = MCPAuthType.oauth2
    user = SimpleNamespace(id=uuid4())

    url = await service.start_connect(server, user, "session-1")

    assert url == "https://idp.example/authorize"
    service_module.user_auth.assert_called_once_with(server, user.id)
    start.assert_awaited_once_with(challenge=None, session_id="session-1", data=None)


async def test_start_connect_carries_the_links_context_to_the_callback(
    service, monkeypatch
):
    start = _starting_auth(monkeypatch)
    server = make_mcp_server()
    server.auth_type = MCPAuthType.oauth2
    user = SimpleNamespace(id=uuid4())
    context = ConnectContext(user_id=str(user.id), data={"slack": {"channel": "C1"}})

    await service.start_connect(server, user, "session-1", context)

    assert start.await_args.kwargs["data"] == {"slack": {"channel": "C1"}}


async def test_start_connect_refuses_a_link_issued_to_someone_else(
    service, monkeypatch
):
    """A Slack link names the auxilia user it is for. Opened in a browser
    signed in as another user, it would store the tokens on the wrong account
    and leave the thread it came from still disconnected."""
    start = _starting_auth(monkeypatch)
    server = make_mcp_server()
    server.auth_type = MCPAuthType.oauth2
    context = ConnectContext(user_id=str(uuid4()))

    with pytest.raises(PermissionDeniedError):
        await service.start_connect(
            server, SimpleNamespace(id=uuid4()), "session-1", context
        )
    start.assert_not_awaited()


async def test_start_connect_refuses_a_server_that_is_not_oauth(service, monkeypatch):
    start = _starting_auth(monkeypatch)
    server = make_mcp_server()
    server.auth_type = MCPAuthType.api_key

    with pytest.raises(DomainValidationError):
        await service.start_connect(server, SimpleNamespace(id=uuid4()), "session-1")
    start.assert_not_awaited()


async def test_update_persists_auth_method_only(service, mock_repo):
    server = make_mcp_server()
    server.auth_type = MCPAuthType.oauth2
    mock_repo.get.return_value = server
    mock_repo.update.return_value = server

    await service.update(
        server.id,
        MCPServerPatch(oauth_token_endpoint_auth_method="client_secret_basic"),
    )

    mock_repo.update_oauth_credentials.assert_awaited_once()
    assert (
        mock_repo.update_oauth_credentials.await_args.kwargs["auth_method"]
        == "client_secret_basic"
    )


# ---------------------------------------------------------------------------
# list_official — the catalog, joined to installed servers on url
# ---------------------------------------------------------------------------


async def test_list_official_flags_installed_entries(service, mock_repo, monkeypatch):
    from app.mcp.servers.catalog import OfficialServer

    catalog = [
        OfficialServer(
            name="Installed",
            url="https://installed.example.com/mcp",
            auth_type=MCPAuthType.oauth2,
            supports_dcr=True,
        ),
        OfficialServer(name="Fresh", url="https://fresh.example.com/mcp"),
    ]
    monkeypatch.setattr(
        service_module.mcp_catalog, "get_catalog", AsyncMock(return_value=catalog)
    )
    mock_repo.list_urls = AsyncMock(
        # An unrelated installed server must not flag anything.
        return_value={
            "https://installed.example.com/mcp",
            "https://other.example.com/mcp",
        }
    )

    result = await service.list_official()

    # File order is display order, and the entry shape carries no id/timestamps.
    assert [(r.name, r.is_installed) for r in result] == [
        ("Installed", True),
        ("Fresh", False),
    ]
    assert not hasattr(result[0], "id")


@pytest.mark.asyncio
async def test_delete_refused_while_agents_bound(service, mock_repo):
    """The binding FK has no cascade: a bound server's delete fails at flush,
    and that is the guard — surfaced as a clean 400, not a 500. Detaching is
    the agents module's job, composed by the router (#369)."""
    from sqlalchemy.exc import IntegrityError

    server = make_mcp_server()
    mock_repo.get.return_value = server
    mock_repo.delete = AsyncMock(
        side_effect=IntegrityError("DELETE", {}, Exception("fk_agent_mcp_servers"))
    )

    with pytest.raises(DomainValidationError, match="detach"):
        await service.delete(server.id)

    # The guard *is* the failed delete: no pre-check runs before it.
    mock_repo.delete.assert_awaited_once_with(server)


@pytest.mark.asyncio
async def test_delete_removes_the_row(service, mock_repo):
    server = make_mcp_server()
    mock_repo.get.return_value = server
    mock_repo.delete = AsyncMock()

    await service.delete(server.id)

    mock_repo.delete.assert_awaited_once_with(server)


@pytest.mark.asyncio
async def test_delete_unknown_server_is_404(service, mock_repo):
    from app.exceptions import NotFoundError

    mock_repo.get.return_value = None
    mock_repo.delete = AsyncMock()

    with pytest.raises(NotFoundError):
        await service.delete(uuid4())

    mock_repo.delete.assert_not_awaited()


# ---------------------------------------------------------------------------
# update — purging state the edit invalidated (design review §5.8 / P1-15)
# ---------------------------------------------------------------------------


def _server_at(url: str, auth_type: MCPAuthType, server_id=None):
    server = make_mcp_server(url=url)
    if server_id is not None:
        server.id = server_id
    server.auth_type = auth_type
    return server


@pytest.fixture
def token_storage(monkeypatch):
    """A stand-in OAuthConnections reporting 3 purged keys."""
    factory = MagicMock(clear_server=AsyncMock(return_value=3))
    monkeypatch.setattr(
        service_module, "OAuthConnections", MagicMock(return_value=factory)
    )
    return factory


async def test_changing_the_url_purges_tokens_minted_for_the_old_resource(
    service, mock_repo, token_storage
):
    """Access tokens, refresh tokens, the DCR registration and the cached AS
    metadata were all issued for the old URL. A surviving refresh token is worse
    than none: `is_authorized` keeps reporting the user as connected."""
    before = _server_at("https://old.example.com/mcp", MCPAuthType.oauth2)
    mock_repo.get.return_value = before
    mock_repo.update.return_value = _server_at(
        "https://new.example.com/mcp", MCPAuthType.oauth2, server_id=before.id
    )

    await service.update(before.id, MCPServerPatch(url="https://new.example.com/mcp"))

    token_storage.clear_server.assert_awaited_once_with(str(before.id))
    # Admin-entered config survives: re-pointing a server must not silently
    # discard a client id/secret the admin typed.
    mock_repo.delete_credentials.assert_not_awaited()
    # Its issuer does not: it was discovered for the old URL.
    mock_repo.set_oauth_issuer.assert_awaited_once_with(before.id, None)


async def test_leaving_oauth_deletes_the_now_dead_oauth_credentials(
    service, mock_repo, token_storage
):
    before = _server_at("https://mcp.example.com/mcp", MCPAuthType.oauth2)
    mock_repo.get.return_value = before
    mock_repo.update.return_value = _server_at(
        "https://mcp.example.com/mcp", MCPAuthType.api_key, server_id=before.id
    )

    await service.update(before.id, MCPServerPatch(auth_type=MCPAuthType.api_key))

    mock_repo.delete_credentials.assert_awaited_once_with(before.id, api_key=False)
    token_storage.clear_server.assert_awaited_once()


async def test_leaving_api_key_deletes_the_now_dead_api_key_and_purges_redis(
    service, mock_repo, token_storage
):
    before = _server_at("https://mcp.example.com/mcp", MCPAuthType.api_key)
    mock_repo.get.return_value = before
    mock_repo.update.return_value = _server_at(
        "https://mcp.example.com/mcp", MCPAuthType.oauth2, server_id=before.id
    )

    await service.update(before.id, MCPServerPatch(auth_type=MCPAuthType.oauth2))

    mock_repo.delete_credentials.assert_awaited_once_with(before.id, api_key=True)
    # Both directions must purge: stale per-user OAuth state left behind here
    # would report users as connected to a server they have never authorized.
    token_storage.clear_server.assert_awaited_once_with(str(before.id))


async def test_an_unrelated_edit_purges_nothing(service, mock_repo, token_storage):
    """Renaming a server must not disconnect every user of it."""
    before = _server_at("https://mcp.example.com/mcp", MCPAuthType.oauth2)
    mock_repo.get.return_value = before
    mock_repo.update.return_value = before

    await service.update(before.id, MCPServerPatch(name="Renamed"))

    token_storage.clear_server.assert_not_awaited()
    mock_repo.delete_credentials.assert_not_awaited()


async def test_a_redis_outage_does_not_fail_the_edit(service, mock_repo, monkeypatch):
    """The cost of a missed purge is a stale token, which the next authorization
    overwrites. The cost of a failed edit is an admin who cannot fix a server."""
    before = _server_at("https://old.example.com/mcp", MCPAuthType.oauth2)
    after = _server_at(
        "https://new.example.com/mcp", MCPAuthType.oauth2, server_id=before.id
    )
    mock_repo.get.return_value = before
    mock_repo.update.return_value = after
    monkeypatch.setattr(
        service_module,
        "OAuthConnections",
        MagicMock(
            return_value=MagicMock(
                clear_server=AsyncMock(side_effect=RuntimeError("redis down"))
            )
        ),
    )

    result = await service.update(
        before.id, MCPServerPatch(url="https://new.example.com/mcp")
    )

    assert result is after
