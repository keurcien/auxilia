"""RunService.required_oauth_url — the pre-flight OAuth gate.

Tested directly (not via an endpoint) because it resolves agents and MCP
servers, whose Postgres-only tables the SQLite `run_db` fixture doesn't create.
"""

from contextlib import ExitStack
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from app.mcp.client.urls import connect_url
from app.mcp.servers.models import MCPAuthType
from app.runtime.runs.service import RunService


def _binding(server_id):
    b = MagicMock()
    b.mcp_server_id = server_id
    return b


async def _run_gate(*, auth_type, probe_result):
    """Drive the gate with one bound server. Returns the collaborator mocks
    plus the gate's answer (`auth_url`: the URL a launch needs, or None)."""
    server = MagicMock()
    server.id = uuid4()
    server.auth_type = auth_type

    agent_service = MagicMock(
        collect_run_bindings=AsyncMock(return_value=[_binding(server.id)])
    )
    probe = AsyncMock(return_value=probe_result)
    db = AsyncMock()
    db.execute.return_value = MagicMock(
        scalars=MagicMock(return_value=MagicMock(all=MagicMock(return_value=[server])))
    )

    with ExitStack() as stack:
        stack.enter_context(
            patch("app.agents.core.service.AgentService", return_value=agent_service)
        )
        stack.enter_context(
            patch("app.mcp.client.connectivity.is_authorized", new=probe)
        )
        auth_url = await RunService(redis=MagicMock()).required_oauth_url(
            db, uuid4(), "user-1"
        )
    return SimpleNamespace(
        server=server,
        probe=probe,
        db=db,
        auth_url=auth_url,
    )


async def test_gate_returns_the_connect_link_when_oauth_server_unauthorized():
    """The URL is a return value, not an exception: each caller decides what
    to do with it (401, a failed background run, a rejected trigger). It is
    auxilia's connect link — reporting the requirement starts no OAuth flow."""
    gate = await _run_gate(auth_type=MCPAuthType.oauth2, probe_result=False)

    assert gate.auth_url == connect_url(gate.server.id)
    # Args matter: probing the wrong user (or swapped args) would authorize
    # against the wrong identity.
    gate.probe.assert_awaited_once_with(gate.server, "user-1")


async def test_gate_passes_when_authorized():
    gate = await _run_gate(auth_type=MCPAuthType.oauth2, probe_result=True)
    assert gate.auth_url is None
    gate.probe.assert_awaited_once_with(gate.server, "user-1")
    # The gate releases the request connection before its network IO.
    gate.db.commit.assert_awaited_once()


async def test_gate_ignores_non_oauth_servers():
    # api_key/none are always authorized — never probed, never gated.
    gate = await _run_gate(auth_type=MCPAuthType.api_key, probe_result=False)
    assert gate.auth_url is None
    gate.probe.assert_not_awaited()
