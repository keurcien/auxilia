"""auxilia's OAuth client for MCP servers, on the SDK's ``mcp.client.oauth``.

One ``OAuthApp`` serves every user and server. It owns discovery, client
registration, PKCE, the token exchange, refresh (with backoff and a
cross-process lock) and storage; what is left here is auxilia's configuration
of it:

* **Who a token belongs to.** :func:`user_auth` keys tokens by user and by MCP
  server *id* (the SDK's ``account``), not only by URL, so the stored state of
  one server row can be listed and purged (see ``storage.py``).
* **Per-server settings** (:func:`server_settings`): an admin-entered client
  registration, and the per-provider deviations in ``OAUTH_QUIRKS``.
* **Two steps the SDK cannot guess** (:class:`AuxiliaOAuthSteps`): quirks keyed
  on the authorization server, which is only known after discovery, and a
  discovery fallback for servers that publish their metadata under the MCP path.

The flow itself is split across two browser requests, both in
``app/mcp/servers/router.py``: ``GET /mcp-servers/{id}/connect`` starts it and
redirects to the provider, the callback finishes it. The SDK binds the two to
the same user and browser session.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from functools import cache
from urllib.parse import urlsplit
from uuid import UUID

from mcp.client.oauth import (
    AuthContext,
    Discovery,
    OAuthApp,
    OAuthError,
    OAuthSteps,
    PendingAuthorization,
    RegisteredClient,
    ServerSettings,
    StepContext,
    UserAuth,
    issuer_hash,
)

from app.database import AsyncSessionLocal
from app.mcp.client.storage import RedisOAuthStore
from app.mcp.client.urls import redirect_uri
from app.mcp.servers.models import MCPServerDB
from app.mcp.servers.repository import MCPServerRepository
from app.utils.encryption import decrypt_value


logger = logging.getLogger(__name__)

# RFC 7591 token-endpoint authentication *method names* — identifiers from the
# spec, not credentials. Bound to a constant because bandit reads a
# `token_endpoint_auth_method="..."` keyword argument as a hardcoded password
# (B106/CWE-259) and that finding fails the Codacy gate.
AUTH_METHOD_POST = "client_secret_post"


@dataclass(frozen=True)
class OAuthQuirk:
    """One provider's deviation from what the specs alone would give us.

    Matched on the **server URL**, or on the **issuer** when the provider is
    only known after metadata discovery. A quirk may set both.

    * ``token_endpoint_auth_method`` — the method to register with and use,
      when the server's own advertisement cannot be trusted. Server URL only:
      registration settings are fixed before discovery.
    * ``authorization_params`` — extra query params on the authorize URL.
    * ``scope`` — a fixed scope string, used when the server advertises none
      usable. Server URL only, for the same reason.
    """

    name: str
    issuer: str | None = None
    server_url: str | None = None
    token_endpoint_auth_method: str | None = None
    authorization_params: Mapping[str, str] = field(default_factory=dict)
    scope: str | None = None


OAUTH_QUIRKS: tuple[OAuthQuirk, ...] = (
    OAuthQuirk(
        name="supabase",
        server_url="https://mcp.supabase.com/mcp",
        # Rejects client_secret_basic on the token endpoint.
        token_endpoint_auth_method=AUTH_METHOD_POST,
    ),
    OAuthQuirk(
        name="google",
        issuer="https://accounts.google.com/",
        # Google returns a refresh token only when both are present, and only
        # on a consent screen the user actually sees — drop `prompt` and a
        # returning user silently gets an access token that cannot be renewed.
        authorization_params={"access_type": "offline", "prompt": "consent"},
    ),
    OAuthQuirk(
        name="gmail",
        server_url="https://gmailmcp.googleapis.com/mcp/v1",
        # Google's MCP endpoint advertises no usable scopes, so they are named
        # here. TODO: discover these instead of hardcoding them.
        scope=(
            "openid "
            "https://www.googleapis.com/auth/userinfo.email "
            "https://www.googleapis.com/auth/gmail.readonly "
            "https://www.googleapis.com/auth/gmail.compose "
            "https://www.googleapis.com/auth/gmail.modify"
        ),
    ),
)


def _issuer_key(issuer: str | None) -> str | None:
    """Issuers compare with a normalised trailing slash: the quirk table is
    written with one, and a server may declare itself without one."""
    if issuer is None:
        return None
    return issuer if issuer.endswith("/") else f"{issuer}/"


def resolve_quirks(
    *, server_url: str | None = None, issuer: str | None = None
) -> list[OAuthQuirk]:
    """Every quirk matching this server — by URL, by issuer, or either.

    A caller passes whichever keys it holds at that point in the flow; a quirk
    matches when any key it declares matches one that was passed.
    """
    issuer_url = _issuer_key(issuer)
    return [
        quirk
        for quirk in OAUTH_QUIRKS
        if (quirk.server_url is not None and quirk.server_url == server_url)
        or (quirk.issuer is not None and _issuer_key(quirk.issuer) == issuer_url)
    ]


def quirk_authorization_params(
    *, server_url: str | None = None, issuer: str | None = None
) -> dict[str, str]:
    """Extra authorize-URL params for this server (empty for most)."""
    params: dict[str, str] = {}
    for quirk in resolve_quirks(server_url=server_url, issuer=issuer):
        params.update(quirk.authorization_params)
    return params


# What auxilia accepted before the move to `mcp.client.oauth`, kept so that no
# server that connected then stops connecting now: servers that do S256 PKCE
# without advertising it, and MCP servers on plain HTTP (a compose network).
_BASE_SETTINGS = ServerSettings(assume_pkce_support=True, allow_insecure_http=True)


class AuxiliaOAuthSteps(OAuthSteps):
    """The SDK's steps, with the two places auxilia has to step in."""

    async def discover(self, ctx: StepContext, /) -> Discovery:
        """Discovery, with a fallback for metadata hosted under the MCP path.

        A server with no Protected Resource Metadata and no metadata at its
        origin (TikTok) may still publish it at
        ``{mcp_url}/.well-known/openid-configuration``. The SDK looks under a
        path only for a known issuer, so when it ends up guessing the legacy
        root endpoints (or finds nothing) for a server that has a path, the
        MCP URL is tried as the issuer before settling for that.
        """
        try:
            discovery = await super().discover(ctx)
        except OAuthError as exc:
            if exc.reason != "metadata_not_found":
                raise
            if found := await self._discover_under_path(ctx):
                return found
            raise
        if _is_legacy_guess(ctx, discovery):
            return await self._discover_under_path(ctx) or discovery
        return discovery

    async def _discover_under_path(self, ctx: StepContext) -> Discovery | None:
        if ctx.settings.issuer or ctx.settings.client:
            return None
        if urlsplit(ctx.server_url).path in ("", "/"):
            return None
        issuer = ctx.server_url.split("?")[0].rstrip("/")
        # The metadata comes from the MCP server's own origin, so it is trusted
        # as much as the server is; its declared issuer need not be the path.
        settings = replace(
            ctx.settings, issuer=issuer, skip_issuer_metadata_validation=True
        )
        try:
            return await super().discover(replace(ctx, settings=settings))
        except OAuthError:
            return None

    async def start_authorization(
        self,
        ctx: StepContext,
        discovery: Discovery,
        client: RegisteredClient,
        scopes: Sequence[str],
        /,
        **params: str | None,
    ) -> PendingAuthorization:
        """Add the authorize-URL params of quirks keyed on the issuer — the
        settings lookup runs before discovery and cannot know it."""
        by_issuer = quirk_authorization_params(
            issuer=discovery.authorization_server.issuer
        )
        return await super().start_authorization(
            ctx, discovery, client, scopes, **{**by_issuer, **params}
        )


def _is_legacy_guess(ctx: StepContext, discovery: Discovery) -> bool:
    """Whether `discovery` is the SDK's 2025-03-26 fallback: endpoints assumed
    at the server's origin because nothing was published. A published document
    carries fields the guess never has (`response_types_supported` is required
    by RFC 8414), which is what tells the two apart."""
    parts = urlsplit(ctx.server_url)
    root = f"{parts.scheme}://{parts.netloc}"
    server = discovery.authorization_server
    return (
        server.token_endpoint == f"{root}/token"
        and server.registration_endpoint == f"{root}/register"
        and not server.model_extra
    )


# --- Per-server settings ----------------------------------------------------

# The SDK asks for a server's settings on every MCP request. They change only
# when an admin edits the server, so they are kept for a short while instead of
# costing a query and a decrypt per tool call.
_SETTINGS_TTL_SECONDS = 30
_settings_cache: dict[tuple[str, str], tuple[float, ServerSettings]] = {}


def forget_server_settings(server_id: UUID | str) -> None:
    """Drop the cached settings of a server that was just edited."""
    for key in [key for key in _settings_cache if key[0] == str(server_id)]:
        del _settings_cache[key]


async def _discover_issuer(server_url: str) -> str:
    ctx = StepContext(server_url=server_url, settings=_BASE_SETTINGS)
    discovery = await AuxiliaOAuthSteps().discover(ctx)
    return discovery.authorization_server.issuer


async def registered_redirect_uri(server_url: str) -> str:
    """The exact redirect URI an admin registers at the provider of the MCP
    server at ``server_url``. It names the server's authorization server
    (``{issuer_hash}``), so it can only be known by discovering that server.
    Raises the SDK's ``OAuthError`` when discovery fails."""
    issuer = await _discover_issuer(server_url)
    return redirect_uri().replace("{issuer_hash}", issuer_hash(issuer))


async def _static_client(server_id: UUID, server_url: str) -> RegisteredClient | None:
    """The admin-entered client registration of a server, if it has one.

    The SDK sends a configured secret only to the authorization server the
    client names, so the registration needs its issuer. It is discovered the
    first time the client is used and stored with the credentials.
    """
    async with AsyncSessionLocal() as db:
        repository = MCPServerRepository(db)
        row = await repository.get_oauth_credentials(server_id)
        if row is None:
            return None
        issuer = row.issuer
        if issuer is None:
            issuer = await _discover_issuer(server_url)
            await repository.set_oauth_issuer(server_id, issuer)
            await db.commit()
        return RegisteredClient(
            issuer=issuer,
            client_id=row.client_id,
            client_secret=decrypt_value(row.client_secret_encrypted),
            token_endpoint_auth_method=row.token_endpoint_auth_method,
        )


async def server_settings(context: AuthContext) -> ServerSettings:
    """The ``ServerSettings`` of one MCP server: the SDK's settings lookup."""
    if context.account is None:
        return _BASE_SETTINGS
    cache_key = (context.account, context.server_url)
    hit = _settings_cache.get(cache_key)
    if hit and hit[0] > time.monotonic():
        return hit[1]

    quirks = resolve_quirks(server_url=context.server_url)
    auth_method = next(
        (q.token_endpoint_auth_method for q in quirks if q.token_endpoint_auth_method),
        None,
    )
    scope = next((q.scope for q in quirks if q.scope), None)
    client = await _static_client(UUID(context.account), context.server_url)
    if client and auth_method:
        client = client.model_copy(update={"token_endpoint_auth_method": auth_method})

    settings = replace(
        _BASE_SETTINGS,
        client=client,
        scopes=scope.split() if scope else None,
        authorization_params=quirk_authorization_params(server_url=context.server_url),
        registration_params=(
            {"token_endpoint_auth_method": auth_method} if auth_method else {}
        ),
    )
    _settings_cache[cache_key] = (time.monotonic() + _SETTINGS_TTL_SECONDS, settings)
    return settings


# --- The app ----------------------------------------------------------------


@cache
def get_oauth_app() -> OAuthApp:
    return OAuthApp(
        "auxilia",
        store=RedisOAuthStore(),
        redirect_uri=redirect_uri(),
        server_settings=server_settings,
        steps=AuxiliaOAuthSteps(),
    )


def user_auth(server: MCPServerDB, user_id: UUID | str) -> UserAuth:
    """The ``httpx2.Auth`` for one user and one MCP server.

    Stateless — the tokens are in the store — so it is cheap to build per call
    and safe to share between the sessions of a run.
    """
    return get_oauth_app().auth(
        server.url, user_id=str(user_id), account=str(server.id)
    )
