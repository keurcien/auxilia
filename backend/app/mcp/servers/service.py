from __future__ import annotations

import logging
from uuid import UUID

from fastapi import Depends
from mcp.client.oauth import AuthorizationFailedError, AuthorizationResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.exceptions import (
    AlreadyExistsError,
    DomainValidationError,
    PermissionDeniedError,
)
from app.mcp.client import flows
from app.mcp.client.connectivity import connect_to_server, is_authorized
from app.mcp.client.exceptions import OAuthAuthorizationRequired
from app.mcp.client.oauth import forget_server_settings, user_auth
from app.mcp.client.storage import OAuthConnections
from app.mcp.client.urls import connect_url
from app.mcp.servers import catalog as mcp_catalog
from app.mcp.servers.connect import ConnectContext
from app.mcp.servers.models import MCPAuthType, MCPServerDB
from app.mcp.servers.repository import MCPServerRepository
from app.mcp.servers.schemas import (
    AuthorizationRequired,
    MCPCatalogSyncResponse,
    MCPServerConnectionResponse,
    MCPServerCreate,
    MCPServerPatch,
    MCPServerResponse,
    MCPToolInfo,
    OAuthSecretHint,
    OfficialMCPServerResponse,
    ToolsListed,
)
from app.service import BaseService
from app.users.models import UserDB
from app.users.repository import UserRepository
from app.utils.encryption import decrypt_value


logger = logging.getLogger(__name__)


class MCPServerService(BaseService[MCPServerDB, MCPServerRepository]):
    not_found_message = "MCP server not found"

    def __init__(self, db: AsyncSession):
        super().__init__(db, MCPServerRepository(db))

    async def create(self, data: MCPServerCreate) -> MCPServerDB:
        if await self.repository.get_by_url(data.url):
            raise AlreadyExistsError("An MCP server with this URL already exists")

        if data.auth_type == MCPAuthType.api_key and not data.api_key:
            raise DomainValidationError(
                "API key is required when auth_type is 'api_key'"
            )

        db_server = await self.repository.create(data)

        if data.auth_type == MCPAuthType.api_key and data.api_key:
            await self.repository.create_or_update_api_key(db_server.id, data.api_key)

        if (
            data.auth_type == MCPAuthType.oauth2
            and data.oauth_client_id
            and data.oauth_client_secret
        ):
            await self.repository.create_or_update_oauth_credentials(
                db_server.id,
                data.oauth_client_id,
                data.oauth_client_secret,
                data.oauth_token_endpoint_auth_method,
            )

        return db_server

    async def get(self, server_id: UUID) -> MCPServerDB:
        return await self.get_or_404(server_id)

    async def to_response(self, server: MCPServerDB) -> MCPServerResponse:
        """Project a server to its API response, enriching OAuth2 servers with
        their static client_id (the client secret is never exposed)."""
        oauth_client_id = None
        if server.auth_type == MCPAuthType.oauth2:
            creds = await self.repository.get_oauth_credentials(server.id)
            oauth_client_id = creds.client_id if creds else None
        return MCPServerResponse(**server.model_dump(), oauth_client_id=oauth_client_id)

    async def get_oauth_secret_hint(self, server_id: UUID) -> OAuthSecretHint:
        """Return a non-reversible hint (last 4 chars + length) about the stored
        OAuth client secret. Requires decrypting the secret, so the endpoint that
        exposes this is admin-gated."""
        await self.get_or_404(server_id)
        creds = await self.repository.get_oauth_credentials(server_id)
        if not creds:
            return OAuthSecretHint(is_set=False)
        secret = decrypt_value(creds.client_secret_encrypted)
        # Only reveal the last 4 for secrets long enough that it stays a small
        # fraction of the value; short secrets return length only.
        last4 = secret[-4:] if len(secret) >= 10 else None
        return OAuthSecretHint(is_set=True, last4=last4, length=len(secret))

    async def list_responses(self) -> list[MCPServerResponse]:
        rows = await self.repository.list_with_oauth_client_id()
        # Gate client_id on the current auth type (as to_response does): a server
        # switched away from OAuth2 may still have a stale credentials row.
        return [
            MCPServerResponse(
                **server.model_dump(),
                oauth_client_id=(
                    client_id if server.auth_type == MCPAuthType.oauth2 else None
                ),
            )
            for server, client_id in rows
        ]

    async def update(self, server_id: UUID, data: MCPServerPatch) -> MCPServerDB:
        server = await self.get_or_404(server_id)
        # Read before the patch is applied: both are needed to decide what
        # stored state the edit has invalidated (see `_purge_invalidated_state`).
        previous_auth_type = server.auth_type
        previous_url = server.url
        # Credential fields are excluded from serialization, so repository.update
        # only touches the mcp_servers row; secrets are persisted separately.
        updated = await self.repository.update(server, data)

        await self._purge_invalidated_state(
            server_id, updated, previous_auth_type, previous_url
        )

        if data.api_key:
            await self.repository.create_or_update_api_key(server_id, data.api_key)

        # Partial: editing client_id (or the token-endpoint auth method) alone
        # patches it while a blank secret keeps the stored one (the client secret
        # is write-only in the UI).
        if (
            data.oauth_client_id
            or data.oauth_client_secret
            or data.oauth_token_endpoint_auth_method
        ):
            await self.repository.update_oauth_credentials(
                server_id,
                client_id=data.oauth_client_id or None,
                client_secret=data.oauth_client_secret or None,
                auth_method=data.oauth_token_endpoint_auth_method or None,
            )

        # The OAuth app keeps a server's settings for a few seconds; an edit
        # must not wait that out (other workers do, at most that long).
        forget_server_settings(server_id)
        return updated

    async def _purge_invalidated_state(
        self,
        server_id: UUID,
        updated: MCPServerDB,
        previous_auth_type: MCPAuthType,
        previous_url: str,
    ) -> None:
        """Drop stored state the edit has just made meaningless.

        Two triggers, with deliberately different blast radii (design review
        §5.8 — this used to do nothing at all, orphaning credential rows and
        leaving every user holding tokens minted for the old resource):

        * **URL changed** — every per-user Redis artefact was issued *for the
          old resource*: access and refresh tokens, the DCR client registration,
          the cached authorization-server metadata. None of it is valid against
          a different URL, and a stale refresh token is worse than none because
          `is_authorized` will keep reporting the user as connected.
          Admin-entered credential rows are **kept**: a static client id/secret
          is configuration the admin typed, and an admin re-pointing a server at
          a new path of the same provider must not silently lose it.
        * **Auth type changed** — the same Redis purge, plus the credential row
          for the scheme being left. That row is dead config; `list_responses`
          already has to gate `oauth_client_id` on the current auth type
          precisely because it could linger.

        Redis purging is best-effort. The SDK token key also includes the
        URL, so a failed purge cannot shadow a new connection to another URL.
        """
        auth_type_changed = updated.auth_type != previous_auth_type
        if not auth_type_changed and updated.url == previous_url:
            return

        if updated.url != previous_url:
            # A static client's issuer was discovered for the old URL.
            await self.repository.set_oauth_issuer(server_id, None)

        if auth_type_changed:
            if previous_auth_type == MCPAuthType.api_key:
                await self.repository.delete_credentials(server_id, api_key=True)
            elif previous_auth_type == MCPAuthType.oauth2:
                await self.repository.delete_credentials(server_id, api_key=False)

        try:
            deleted = await OAuthConnections().clear_server(str(server_id))
        except Exception:  # noqa: BLE001 — a cache outage must not fail the edit
            logger.warning(
                "Could not purge stored authorization state for MCP server %s after "
                "an edit; users may need to reconnect manually",
                server_id,
                exc_info=True,
            )
            return
        if deleted:
            logger.info(
                "Purged %s stored Redis keys for MCP server %s after an auth-type/URL "
                "change; affected users must reconnect",
                deleted,
                server_id,
            )

    async def delete(self, server_id: UUID) -> None:
        """Delete the server row. Refused while agents are bound: the binding
        FK has no cascade, so the flush fails and surfaces as a clean 400.
        Detaching first is the agents module's job — the router composes
        `AgentMCPServerService.detach_server` before this when the dialog's
        explicit confirm asks for it (#369)."""
        server = await self.get_or_404(server_id)
        try:
            await self.repository.delete(server)
        except IntegrityError as exc:
            raise DomainValidationError(
                "MCP server is used by agents — detach it first"
            ) from exc

    async def list_official(self) -> list[OfficialMCPServerResponse]:
        """The catalog (file order) with each entry flagged as installed or not.
        The match is on url — installing an entry copies it into a workspace
        server, so that is the only link between the two."""
        catalog = await mcp_catalog.get_catalog()
        installed = await self.repository.list_urls()
        return [
            OfficialMCPServerResponse(
                **entry.model_dump(), is_installed=entry.url in installed
            )
            for entry in catalog
        ]

    @staticmethod
    async def sync_catalog() -> MCPCatalogSyncResponse:
        return MCPCatalogSyncResponse(**await mcp_catalog.sync_catalog())

    async def reset(self, server_id: UUID) -> dict:
        await self.get(server_id)
        deleted = await OAuthConnections().clear_server(str(server_id))
        return {"deleted_keys": deleted}

    async def list_connections(
        self, server_id: UUID
    ) -> list[MCPServerConnectionResponse]:
        """Users holding a stored OAuth token for the server, with a coarse
        token status: ``expired`` when the token can no longer be used or
        renewed (the user has to connect again), ``active`` otherwise."""
        server = await self.get(server_id)
        connections_store = OAuthConnections()

        current = await connections_store.list_connected_user_ids(
            str(server_id), server_url=server.url
        )
        # Tokens from before the move to `mcp.client.oauth` are imported on
        # first use; until then they have no status to read and count as active.
        legacy = [
            raw_id
            for raw_id in await connections_store.list_connected_user_ids(
                str(server_id), legacy=True
            )
            if raw_id not in current
        ]

        statuses: dict[UUID, str] = {}
        for raw_id in [*current, *legacy]:
            try:
                user_id = UUID(raw_id)
            except ValueError:
                continue
            if raw_id in legacy:
                statuses[user_id] = "active"
                continue
            state = (await user_auth(server, user_id).status()).state
            statuses[user_id] = "active" if state == "authorized" else "expired"

        users = await UserRepository(self.db).list_by_ids(list(statuses))
        users_by_id = {user.id: user for user in users}

        connections: list[MCPServerConnectionResponse] = []
        for user_id, status in statuses.items():
            # Deleted users may still hold tokens — keep them listed (name and
            # email None) so an admin can revoke the orphaned connection.
            user = users_by_id.get(user_id)
            connections.append(
                MCPServerConnectionResponse(
                    user_id=user_id,
                    name=user.name if user else None,
                    email=user.email if user else None,
                    picture_url=user.picture_url if user else None,
                    status=status,
                )
            )

        connections.sort(key=lambda c: (c.name or c.email or str(c.user_id)).lower())
        return connections

    async def delete_connection(self, server_id: UUID, user_id: UUID) -> dict:
        """Revoke one user's connection: clear their stored tokens and client
        registration for the server. The user re-authenticates on their next
        use."""
        await self.get(server_id)
        deleted = await OAuthConnections().clear_user_server(
            str(user_id), str(server_id)
        )
        return {"deleted_keys": deleted}

    async def start_connect(
        self,
        server: MCPServerDB,
        user: UserDB,
        session_id: str,
        context: ConnectContext | None = None,
    ) -> str:
        """Start the authorization-code flow for `user`, and return the
        provider URL to send their browser to.

        Only the browser session that starts a flow can finish it, which is
        why this is the one place a flow starts and why it is reached by a
        browser navigation (``GET /mcp-servers/{id}/connect``), never by an
        API call that would hand the provider URL to someone else. Discovery
        and client registration happen here; the SDK's ``OAuthError``s
        propagate for the router to render.
        """
        if server.auth_type != MCPAuthType.oauth2:
            raise DomainValidationError("This MCP server does not use OAuth")
        if context is not None and context.user_id != str(user.id):
            raise PermissionDeniedError(
                "This link was issued to a different auxilia account"
            )
        # A registration could have been added on another worker.
        forget_server_settings(server.id)
        uid, sid = str(user.id), str(server.id)
        challenge, marker = await flows.read_challenge(uid, sid, server.url)
        request = await user_auth(server, user.id).start_authorization(
            challenge=challenge,
            session_id=session_id,
            data=context.data if context else None,
        )
        await flows.remember_flow(uid, sid, request.state, marker)
        return request.url

    async def finish_connect(
        self, callback_url: str, user_id: UUID, session_id: str
    ) -> tuple[AuthorizationResult, MCPServerDB]:
        """Resolve the current server before exchanging the code. UserAuth
        verifies its exact URL, account, user and session against SDK state."""
        uid = str(user_id)
        server_id, marker = await flows.lookup_flow(callback_url, uid)
        server = await self.repository.get(server_id)
        if server is None or server.auth_type != MCPAuthType.oauth2:
            raise AuthorizationFailedError("Server changed", reason="settings_changed")
        # A different worker may have changed a static registration.
        forget_server_settings(server_id)
        result = await user_auth(server, uid).finish_authorization(
            callback_url, session_id=session_id
        )
        await flows.clear_challenge(uid, str(server_id), server.url, marker)
        return result, server

    async def list_tools(
        self, server: MCPServerDB, user_id: str
    ) -> ToolsListed | AuthorizationRequired:
        """This user's tools for `server`, or the connect link they need first.

        Both are ordinary answers, so both are ordinary return values: needing
        OAuth is the expected state of a server nobody has connected yet. It
        used to raise, and an app-global handler turned the exception into the
        response — which meant *any* endpoint touching MCP could answer 401
        with an auth URL, whether or not connecting was its job (§2.4).
        """
        if server.auth_type == MCPAuthType.oauth2 and not await is_authorized(
            server, user_id
        ):
            return AuthorizationRequired(auth_url=connect_url(server.id))

        try:
            async with connect_to_server(server, user_id, self.db) as client:
                tools = await client.list_tools()
                return ToolsListed(
                    tools=[
                        MCPToolInfo(name=tool.name, description=tool.description)
                        for tool in tools
                    ]
                )
        except OAuthAuthorizationRequired as exc:
            # Also catches the *implicit* 401 — a stored token that the server
            # has since revoked only fails during the handshake, and the seam
            # unwraps it out of the client's connect failure for us.
            return AuthorizationRequired(auth_url=exc.url)


def get_mcp_server_service(db: AsyncSession = Depends(get_db)) -> MCPServerService:
    return MCPServerService(db)
