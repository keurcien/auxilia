import logging
import secrets
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from mcp.client.oauth import (
    AuthorizationFailedError,
    OAuthError,
    PreRegistrationRequiredError,
)
from redis.exceptions import RedisError
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.mcp_servers.service import (
    AgentMCPServerService,
    get_agent_mcp_server_service,
)
from app.auth.dependencies import (
    get_current_user,
    get_current_user_optional,
    require_admin,
)
from app.auth.settings import auth_settings
from app.database import get_db
from app.exceptions import DomainError, DomainValidationError, status_for
from app.integrations.slack.connect import notify_connected
from app.mcp.client.connectivity import is_authorized, probe_candidate, test_connection
from app.mcp.client.oauth import registered_redirect_uri
from app.mcp.client.urls import callback_url
from app.mcp.servers.connect import SESSION_KEY, read_connect_context, result_page
from app.mcp.servers.models import MCPServerDB
from app.mcp.servers.schemas import (
    AuthorizationRequired,
    ConnectionProbeRequest,
    ConnectionTestResult,
    ListToolsResult,
    MCPCatalogSyncResponse,
    MCPServerAgentResponse,
    MCPServerConnectionResponse,
    MCPServerCreate,
    MCPServerPatch,
    MCPServerResponse,
    OAuthRedirectURIResponse,
    OAuthSecretHint,
    OfficialMCPServerResponse,
    ToolsListed,
)
from app.mcp.servers.service import MCPServerService, get_mcp_server_service
from app.users.models import UserDB


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/mcp-servers", tags=["mcp-servers"])


async def get_mcp_server_dependency(
    server_id: UUID,
    service: MCPServerService = Depends(get_mcp_server_service),
) -> MCPServerDB:
    return await service.get(server_id)


@router.post("/", response_model=MCPServerResponse, status_code=201)
async def create_mcp_server(
    server: MCPServerCreate,
    _current_user: UserDB = Depends(require_admin),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> MCPServerResponse:
    created = await service.create(server)
    return await service.to_response(created)


@router.get("/", response_model=list[MCPServerResponse])
async def get_mcp_servers(
    _current_user: UserDB = Depends(get_current_user),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> list[MCPServerResponse]:
    return await service.list_responses()


@router.get("/official", response_model=list[OfficialMCPServerResponse])
async def get_official_mcp_servers(
    _current_user: UserDB = Depends(get_current_user),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> list[OfficialMCPServerResponse]:
    return await service.list_official()


@router.post("/catalog/sync", response_model=MCPCatalogSyncResponse)
async def sync_official_catalog(
    _current_user: UserDB = Depends(require_admin),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> MCPCatalogSyncResponse:
    """Force-fetch the CDN catalog now. Raises 400 (instead of silently falling
    back) when the fetch or validation fails — the admin pressed the button and
    needs to know."""
    return await service.sync_catalog()


@router.get("/{server_id}", response_model=MCPServerResponse)
async def get_mcp_server(
    server_id: UUID,
    _current_user: UserDB = Depends(get_current_user),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> MCPServerResponse:
    server = await service.get(server_id)
    return await service.to_response(server)


@router.patch("/{server_id}", response_model=MCPServerResponse)
async def update_mcp_server(
    server_id: UUID,
    server_update: MCPServerPatch,
    _current_user: UserDB = Depends(require_admin),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> MCPServerResponse:
    updated = await service.update(server_id, server_update)
    return await service.to_response(updated)


@router.get("/{server_id}/oauth-secret-hint", response_model=OAuthSecretHint)
async def get_oauth_secret_hint(
    server_id: UUID,
    _current_user: UserDB = Depends(require_admin),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> OAuthSecretHint:
    """Admin-only: a non-reversible hint (last 4 chars + length) about the
    stored OAuth client secret, so an admin editing the server can confirm which
    secret is set. The full secret is never returned."""
    return await service.get_oauth_secret_hint(server_id)


@router.get(
    "/{server_id}/agents",
    response_model=list[MCPServerAgentResponse],
    # In this order: the admin gate first, so a non-admin cannot tell an
    # existing server id from a missing one by 404 vs 403.
    dependencies=[Depends(require_admin), Depends(get_mcp_server_dependency)],
)
async def list_mcp_server_agents(
    server_id: UUID,
    bindings: AgentMCPServerService = Depends(get_agent_mcp_server_service),
) -> list[MCPServerAgentResponse]:
    return await bindings.list_agents_for_server(server_id)


@router.delete("/{server_id}", status_code=204)
async def delete_mcp_server(
    server_id: UUID,
    detach_agents: bool = False,
    _current_user: UserDB = Depends(require_admin),
    service: MCPServerService = Depends(get_mcp_server_service),
    bindings: AgentMCPServerService = Depends(get_agent_mcp_server_service),
) -> None:
    """Composes the two modules in the right direction: bindings belong to
    agents, so they are detached there; the server row is deleted here. Both
    run in the one request transaction, so a refused delete (still bound,
    no `detach_agents`) rolls the whole thing back."""
    if detach_agents:
        await bindings.detach_server(server_id)
    await service.delete(server_id)


@router.post("/{server_id}/reset", status_code=200)
async def reset_mcp_server(
    server_id: UUID,
    _current_user: UserDB = Depends(require_admin),
    service: MCPServerService = Depends(get_mcp_server_service),
):
    """Reset all user connections for an MCP server.

    Clears all per-user OAuth tokens, client info, and metadata from Redis.
    """
    return await service.reset(server_id)


@router.get(
    "/{server_id}/connections", response_model=list[MCPServerConnectionResponse]
)
async def list_mcp_server_connections(
    server_id: UUID,
    _current_user: UserDB = Depends(require_admin),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> list[MCPServerConnectionResponse]:
    """Admin-only: users holding a stored OAuth connection to this server."""
    return await service.list_connections(server_id)


@router.delete("/{server_id}/connections/{user_id}", status_code=200)
async def revoke_mcp_server_connection(
    server_id: UUID,
    user_id: UUID,
    _current_user: UserDB = Depends(require_admin),
    service: MCPServerService = Depends(get_mcp_server_service),
):
    """Admin-only: revoke one user's connection to this server.

    Clears the user's OAuth tokens, client info, and metadata from Redis;
    they will need to re-authenticate to use the server again.
    """
    return await service.delete_connection(server_id, user_id)


def _oauth_error_page(exc: OAuthError | RedisError) -> HTMLResponse:
    """The page for a flow the SDK refused. Its messages are written for
    developers, so only the cases a user can act on are spelled out."""
    if isinstance(exc, PreRegistrationRequiredError):
        return result_page(
            "This server needs a registered client",
            "Its provider does not let auxilia register itself. Ask a workspace "
            "admin to register an OAuth client with the redirect URI "
            f"{exc.redirect_uri} and enter its client ID and secret on the server.",
            status_code=400,
        )
    if isinstance(exc, AuthorizationFailedError):
        message = {
            "access_denied": "Access was not granted. You can close this window "
            "and connect again when you are ready.",
            "wrong_user": "This sign-in was started from a different auxilia "
            "account. Start again from the account you want to connect.",
            "wrong_session": "This sign-in was started in a different browser. "
            "Start again in the browser where you are signed in to auxilia.",
        }.get(
            exc.reason,
            "The sign-in could not be completed or has expired. Close this "
            "window and connect again.",
        )
        return result_page("Not connected", message, status_code=400)
    return result_page(
        "Could not reach the provider",
        "The server's sign-in service did not answer as expected. Try again in "
        "a moment.",
        status_code=502,
    )


@router.get("/oauth/redirect-uri")
async def oauth_redirect_uri(
    url: str = Query(description="The MCP server's URL"),
    _: UserDB = Depends(require_admin),  # side-effect auth check
) -> OAuthRedirectURIResponse:
    """The redirect URI to register at the provider of the MCP server at `url`,
    for an admin creating an OAuth client by hand.

    It differs per authorization server, so it takes a discovery round trip to
    the server — which is why this is a lookup and not a constant in the docs.
    """
    try:
        return OAuthRedirectURIResponse(redirect_uri=await registered_redirect_uri(url))
    except (OAuthError, ValueError) as exc:
        raise DomainValidationError(
            "Could not find this server's sign-in service. Check the URL."
        ) from exc


@router.get("/{server_id}/connect", response_model=None)
async def connect_mcp_server(
    request: Request,
    server_id: UUID,
    ctx: str | None = Query(None, description="Signed context of the connect link"),
    current_user: UserDB | None = Depends(get_current_user_optional),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> RedirectResponse | HTMLResponse:
    """Where connecting an OAuth server starts: a browser navigation that
    redirects to the provider's sign-in page.

    Every "authorization required" answer in the API links here. The flow is
    bound to the browser that opens the link, so a link handed to an API
    client or posted in Slack works the same as the web app's popup — and a
    visitor who is not signed in is sent to sign in first, then back.
    """
    if current_user is None:
        here = f"/api/backend/mcp-servers/{server_id}/connect"
        if ctx:
            here += f"?ctx={quote(ctx, safe='')}"
        return RedirectResponse(
            f"{auth_settings.FRONTEND_URL}/auth?next={quote(here, safe='')}",
            status_code=302,
        )

    session_id = request.session.setdefault(SESSION_KEY, secrets.token_urlsafe(16))
    # HTML rather than the JSON error envelope: a person is looking at this.
    try:
        server = await service.get(server_id)
        provider_url = await service.start_connect(
            server, current_user, session_id, read_connect_context(ctx)
        )
    except (OAuthError, RedisError) as exc:
        logger.warning(
            "Could not start OAuth for MCP server %s (%s)",
            server_id,
            type(exc).__name__,
        )
        return _oauth_error_page(exc)
    except DomainError as exc:
        return result_page("Cannot connect", str(exc), status_code=status_for(exc))
    return RedirectResponse(provider_url, status_code=302)


@router.get("/oauth/{issuer_hash}/callback", response_model=None)
async def oauth_callback(
    request: Request,
    issuer_hash: str,
    current_user: UserDB | None = Depends(get_current_user_optional),
    service: MCPServerService = Depends(get_mcp_server_service),
) -> HTMLResponse:
    """Where the provider sends the browser back. The SDK accepts the response
    only from the user and browser session that started the flow, which is why
    both come from this request's cookies and nothing from its URL."""
    session_id = request.session.get(SESSION_KEY)
    if current_user is None or not session_id:
        return result_page(
            "Not connected",
            "Sign in to auxilia in this browser, then connect again.",
            status_code=401,
        )
    try:
        result, server = await service.finish_connect(
            callback_url(issuer_hash, request.url.query), current_user.id, session_id
        )
    except (OAuthError, RedisError) as exc:
        logger.warning(
            "OAuth callback failed (%s)",
            exc.reason if isinstance(exc, OAuthError) else type(exc).__name__,
        )
        return _oauth_error_page(exc)

    server_name = server.name
    if not result.repeated and (slack := result.data.get("slack")):
        await notify_connected(slack, server_name)
    return result_page(
        "Connected",
        f"auxilia can now use {server_name} on your behalf. You can close this window.",
        close=True,
    )


@router.get("/{server_id}/list-tools", response_model=ListToolsResult)
async def list_tools(
    mcp_server: MCPServerDB = Depends(get_mcp_server_dependency),
    current_user: UserDB = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ToolsListed | AuthorizationRequired:
    """List available tools from an MCP server.

    Returns a discriminated union on `status`: `ok` with the tools, or
    `auth_required` with the connect link the user must open first — a 200 either way.
    An unconnected OAuth server is an expected answer here, not an error. The
    answer starts nothing: the flow begins when a browser opens the link.

    Goes through the MCP SDK transport (`ClientSession`). The raw-HTTP bypass
    this docstring used to describe was removed; the upstream GET-SSE deadlock it
    worked around is still unfixed in every released `mcp` SDK, so a POST-only
    server that holds the standalone GET stream can still wedge this call for
    ~15s. See `mcp-streamable-http-deadlock.md`.
    """
    return await MCPServerService(db).list_tools(mcp_server, str(current_user.id))


@router.get("/{server_id}/is-connected")
async def is_connected(
    refresh: bool = Query(
        True, description="Attempt a token refresh when the stored token is expired"
    ),
    mcp_server: MCPServerDB = Depends(get_mcp_server_dependency),
    current_user: UserDB = Depends(get_current_user),
):
    """Whether the current user holds a usable credential for the server.

    OAuth servers count as connected when a token exists; with ``refresh=true``
    (the default) an expired-but-refreshable token is refreshed first. This is a
    credential check, not a handshake — use ``/test-connection`` to probe the
    server itself.
    """
    connected = await is_authorized(mcp_server, str(current_user.id), refresh=refresh)
    return {"connected": connected}


@router.post("/test-connection", response_model=ConnectionTestResult)
async def test_connection_candidate(
    payload: ConnectionProbeRequest,
    _current_user: UserDB = Depends(require_admin),
) -> ConnectionTestResult:
    """Test candidate credentials without saving (create/edit form).

    Performs a real MCP handshake for ``none``/``api_key`` servers; OAuth can't
    be validated before saving (it is per-user and interactive).
    """
    return await probe_candidate(
        payload.url, payload.auth_type, api_key=payload.api_key
    )


@router.post("/{server_id}/test-connection", response_model=ConnectionTestResult)
async def test_saved_connection(
    mcp_server: MCPServerDB = Depends(get_mcp_server_dependency),
    current_user: UserDB = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConnectionTestResult:
    """Test connectivity to a saved server as the current user.

    Returns discovered tools on success; an unauthorized OAuth server is
    reported as ``oauth_required`` with the ``auth_url`` to open, not a 401.
    """
    return await test_connection(mcp_server, str(current_user.id), db)
