"""Outbound MCP connections: the one place a FastMCP ``Client`` is built.

Every path that talks to a remote MCP server — the agent runtime
(``app/runtime/toolset.py``), the handshake probes (``connectivity.py``) and the
MCP-app endpoints — gets its client from :func:`build_client`, so the things
auxilia needs on top of the framework defaults are decided once:

* **Client identity.** The client names itself ``auxilia`` (with the backend
  version) instead of the SDK's anonymous ``mcp`` default: in ``initialize``
  on legacy servers, in every request's ``io.modelcontextprotocol/clientInfo``
  on 2026-07-28 ones, where the spec says clients SHOULD send it. Servers use
  it for display, logging and tracing only; it is self-reported and unverified.
* **MCP Apps capability.** Servers gate UI-bearing tools (Metabase's
  ``visualize_query``) behind the client advertising the
  ``io.modelcontextprotocol/ui`` extension during the handshake. The SDK's
  ``advertise()`` does exactly that; it replaced a class-level monkeypatch of
  ``ClientSession.initialize`` that rebuilt private capability assembly.
* **Lenient output validation.** ``ClientSession.call_tool`` validates a
  result's ``structuredContent`` against the tool's ``outputSchema`` and raises
  on mismatch. Some servers (Metabase) declare schemas their own output does
  not satisfy, so the result would die before the model saw it.
  :class:`LenientClientSession` logs instead, installed through FastMCP's
  ``TransportOptions.session_class`` — the hook its own proxy uses to skip the
  same validation.
* **Session termination.** The MCP-app endpoints must *not* ``DELETE`` the
  session on exit: Metabase binds the ``sessionToken`` embedded in the widget
  HTML to the MCP session, so terminating it kills the token before the
  browser uses it. The SDK transport takes ``terminate_on_close``; FastMCP's
  ``StreamableHttpTransport`` does not forward it, hence the small subclass.
* **POST request isolation.** The SDK streamable-HTTP transport starts each
  request POST as a bare task in its shared task group. A dropped connection or
  read error from that task therefore aborts the whole session with an
  unhandled ``ExceptionGroup``. We catch it on the transport method and answer
  the waiting request with a JSON-RPC error, so the model gets a tool error and
  can keep going.

The FastMCP client is reentrant and hosts its session in a background task, so
its context manager may be entered and exited from different tasks — the
reason the runtime used to host every session in a dedicated task is gone.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any, Unpack

import httpx2
from fastmcp.client import Client
from fastmcp.client.transports import StreamableHttpTransport
from fastmcp.client.transports.base import SessionKwargs, TransportOptions
from mcp import ClientSession
from mcp.client import advertise
from mcp.client.streamable_http import StreamableHTTPTransport, streamable_http_client
from mcp.shared._httpx_utils import create_mcp_http_client
from mcp.shared.message import SessionMessage
from mcp.types import (
    INTERNAL_ERROR,
    CallToolResult,
    ErrorData,
    Implementation,
    JSONRPCError,
    JSONRPCRequest,
)

from app.mcp.client.exceptions import as_oauth_required
from app.version import __version__


logger = logging.getLogger(__name__)

# FastMCP configures its own logger on import: a RichHandler and
# ``propagate = False``, i.e. its records bypass the application's logging
# setup and go straight to stderr in rich formatting. Hand them back to the
# root logger so they get the same handlers and levels as everything else.
_fastmcp_logger = logging.getLogger("fastmcp")
_fastmcp_logger.handlers.clear()
_fastmcp_logger.propagate = True

# MCP Apps extension identifier and the capability payload a host advertises.
# https://github.com/modelcontextprotocol/ext-apps (spec 2026-01-26).
UI_EXTENSION = "io.modelcontextprotocol/ui"
UI_CAPABILITY = {"mimeTypes": ["text/html;profile=mcp-app"]}

CLIENT_INFO = Implementation(name="auxilia", version=__version__)


async def _handle_post_request_isolated(
    original: Callable[[StreamableHTTPTransport, Any], Awaitable[None]],
    transport: StreamableHTTPTransport,
    ctx: Any,
) -> None:
    """Run one SDK POST task without letting a transport error poison the group.

    ``mcp.client.streamable_http.post_writer`` launches ``_handle_post_request``
    in the session's shared anyio task group with no error handling. A dropped
    connection or read error therefore escapes as a task-group
    ``ExceptionGroup`` during teardown, outside every tool-call safety net. For
    a request we send back a correlated JSON-RPC error so the model sees a
    failed tool call and can continue; notifications have no waiter and are
    logged rather than raised.
    """
    try:
        await original(transport, ctx)
    except (
        Exception
    ) as exc:  # keep the session task group alive; auth is re-raised below
        if as_oauth_required(exc) is not None:
            # Authentication is a control-flow signal, not a tool failure.
            raise
        message = ctx.session_message.message
        if not isinstance(message, JSONRPCRequest):
            logger.warning(
                "Ignoring MCP transport error for %s: %s",
                type(message).__name__,
                exc,
            )
            return
        logger.warning("MCP transport error for request %r: %s", message.id, exc)
        reply = JSONRPCError(
            jsonrpc="2.0",
            id=message.id,
            error=ErrorData(
                code=INTERNAL_ERROR,
                message=f"MCP request failed before receiving a response: {exc}",
            ),
        )
        try:
            await ctx.read_stream_writer.send(SessionMessage(reply))
        except Exception as send_exc:  # noqa: BLE001 - delivery is best effort
            logger.warning(
                "Unable to deliver MCP transport error for request %r: %s",
                message.id,
                send_exc,
            )


_ORIGINAL_HANDLE_POST_REQUEST = StreamableHTTPTransport._handle_post_request


async def _isolated_handle_post_request(
    self: StreamableHTTPTransport, ctx: Any
) -> None:
    await _handle_post_request_isolated(_ORIGINAL_HANDLE_POST_REQUEST, self, ctx)


StreamableHTTPTransport._handle_post_request = _isolated_handle_post_request  # type: ignore[method-assign]


@dataclass(frozen=True)
class ConnectionSpec:
    """Everything needed to reach one MCP server for one user.

    ``headers`` carries an API key as a Bearer header; ``auth`` carries the
    user's OAuth ``UserAuth`` (an ``httpx2.Auth``). At most one is set — see
    ``connectivity.resolve_transport_auth``, the single auth dispatch.
    """

    url: str
    headers: dict[str, str] | None = None
    auth: httpx2.Auth | None = None


class LenientClientSession(ClientSession):
    """A ``ClientSession`` that logs output-schema mismatches instead of raising.

    Upstream raises ``RuntimeError`` when a tool's ``structuredContent`` does
    not match its declared ``outputSchema``, which kills the tool call. We
    would rather hand the result to the model and note the server's mistake.
    """

    async def validate_tool_result(self, name: str, result: CallToolResult) -> None:
        try:
            await super().validate_tool_result(name, result)
        except Exception as exc:  # noqa: BLE001 - intentionally lenient
            logger.warning(
                "Ignoring MCP output validation error for tool %s: %s", name, exc
            )


class SessionKeepingTransport(StreamableHttpTransport):
    """``StreamableHttpTransport`` that leaves the session alive on exit.

    Identical to the parent except that the SDK transport is opened with
    ``terminate_on_close=False``: no ``DELETE`` is sent when the context exits,
    and the server expires the session by its own TTL. Only the MCP-app
    endpoints use it (see the module docstring). The body mirrors the parent's
    ``connect_session`` because that method offers no seam for the flag;
    revisit when FastMCP exposes ``terminate_on_close``.
    """

    @asynccontextmanager
    async def connect_session(
        self,
        *,
        transport_options: TransportOptions | None = None,
        **session_kwargs: Unpack[SessionKwargs],
    ) -> AsyncIterator[ClientSession]:
        options = transport_options or TransportOptions()
        # As the parent does: no HTTP read timeout. The session enforces the
        # request timeouts itself, and an httpx ReadTimeout closes the session.
        timeout = httpx2.Timeout(30.0, read=None)
        http_client = create_mcp_http_client(
            headers=dict(self.headers), timeout=timeout, auth=self.auth
        )
        self._session_id = None
        http_client.event_hooks.setdefault("response", []).append(
            self._capture_session_id
        )
        # The session context is nested, not folded into the parenthesized
        # `async with`: the streams are bound by the transport context and
        # consumed by the session one, and Codacy's analyzer reads the folded
        # form as "using variable 'read_stream' before assignment".
        async with (  # noqa: SIM117 — nesting is deliberate, see above
            http_client,
            streamable_http_client(
                self.url, http_client=http_client, terminate_on_close=False
            ) as (read_stream, write_stream),
        ):
            async with options.session_class(
                read_stream, write_stream, **session_kwargs
            ) as session:
                yield session


def build_client(spec: ConnectionSpec, *, terminate_on_close: bool = True) -> Client:
    """A disconnected FastMCP ``Client`` for ``spec``, configured for auxilia.

    Connect it with ``async with client:`` — reentrant, so a tool bound to it
    can enter it again while a longer-lived context already holds the session.
    """
    transport_cls: type[StreamableHttpTransport] = (
        StreamableHttpTransport if terminate_on_close else SessionKeepingTransport
    )
    transport = transport_cls(spec.url, headers=spec.headers, auth=spec.auth)
    client: Client[Any] = Client(
        transport,
        client_info=CLIENT_INFO,
        extensions=[advertise(UI_EXTENSION, UI_CAPABILITY)],
    )
    # FastMCP's own proxy swaps the session class the same way; the attribute
    # is the only way in until `Client` takes transport options directly.
    client._transport_options = TransportOptions(session_class=LenientClientSession)
    return client


@asynccontextmanager
async def open_client(
    spec: ConnectionSpec, *, terminate_on_close: bool = True
) -> AsyncIterator[Client]:
    """Connect to ``spec`` for the duration of the block.

    This is the MCP seam for the per-request paths: a server that needs
    authorization fails with the SDK's ``AuthorizationRequiredError`` — plain
    on an open session, or as the cause of FastMCP's own "failed to connect"
    error when the session never came up. Either way it leaves here as our
    ``OAuthAuthorizationRequired``, so every caller can catch it plainly.

    The ``try`` deliberately covers the caller's body too: servers such as
    Google's answer ``initialize`` unauthenticated and challenge only later
    requests, so the requirement can surface from the caller's
    ``list_tools()`` rather than from the connect. Only an exception that
    *carries* the requirement is rewritten; any other failure from the body
    propagates untouched.
    """
    client = build_client(spec, terminate_on_close=terminate_on_close)
    try:
        async with client:
            yield client
    except BaseException as exc:
        oauth = as_oauth_required(exc)
        if oauth is not None and oauth is not exc:
            raise oauth from exc
        raise
