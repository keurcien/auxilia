"""Streamable-HTTP POST tasks never poison the MCP session task group."""

from types import SimpleNamespace

import pytest
from mcp.client.streamable_http import StreamableHTTPTransport
from mcp.shared.message import SessionMessage
from mcp.types import (
    INTERNAL_ERROR,
    JSONRPCError,
    JSONRPCNotification,
    JSONRPCRequest,
)

import app.mcp.client.connection as connection
from app.mcp.client.exceptions import OAuthAuthorizationRequired


class _Sink:
    def __init__(self) -> None:
        self.sent: list[SessionMessage] = []

    async def send(self, item: SessionMessage) -> None:
        self.sent.append(item)


def _ctx(message, sink: _Sink):
    return SimpleNamespace(
        session_message=SimpleNamespace(message=message),
        read_stream_writer=sink,
    )


async def test_a_failed_post_answers_the_waiting_request_with_a_jsonrpc_error(
    monkeypatch,
):
    sink = _Sink()
    request = JSONRPCRequest(
        jsonrpc="2.0", id=7, method="tools/call", params={"name": "search"}
    )
    ctx = _ctx(request, sink)

    async def fail(_transport, _ctx):
        raise OSError("connection reset by peer")

    monkeypatch.setattr(connection, "_ORIGINAL_HANDLE_POST_REQUEST", fail)

    await StreamableHTTPTransport("http://example.test/mcp")._handle_post_request(ctx)

    assert len(sink.sent) == 1
    reply = sink.sent[0].message
    assert isinstance(reply, JSONRPCError)
    assert reply.id == 7
    assert reply.error.code == INTERNAL_ERROR
    assert "connection reset by peer" in reply.error.message


async def test_a_failed_post_for_a_notification_is_logged_not_raised(
    monkeypatch, caplog
):
    sink = _Sink()
    notification = JSONRPCNotification(
        jsonrpc="2.0", method="notifications/progress", params={}
    )
    ctx = _ctx(notification, sink)

    async def fail(_transport, _ctx):
        raise OSError("connection reset by peer")

    monkeypatch.setattr(connection, "_ORIGINAL_HANDLE_POST_REQUEST", fail)

    await StreamableHTTPTransport("http://example.test/mcp")._handle_post_request(ctx)

    assert sink.sent == []
    assert "Ignoring MCP transport error" in caplog.text


async def test_a_successful_post_is_untouched(monkeypatch):
    sink = _Sink()
    request = JSONRPCRequest(jsonrpc="2.0", id=1, method="tools/list")
    ctx = _ctx(request, sink)
    calls = []

    async def ok(transport, got_ctx):
        calls.append((transport, got_ctx))

    monkeypatch.setattr(connection, "_ORIGINAL_HANDLE_POST_REQUEST", ok)
    transport = StreamableHTTPTransport("http://example.test/mcp")

    await transport._handle_post_request(ctx)

    assert calls == [(transport, ctx)]
    assert sink.sent == []


async def test_a_failed_error_delivery_is_logged_not_raised(monkeypatch, caplog):
    class _BrokenSink:
        async def send(self, item: SessionMessage) -> None:
            raise OSError("read stream closed")

    request = JSONRPCRequest(jsonrpc="2.0", id=3, method="tools/list")
    ctx = _ctx(request, _BrokenSink())

    async def fail(_transport, _ctx):
        raise OSError("connection reset by peer")

    monkeypatch.setattr(connection, "_ORIGINAL_HANDLE_POST_REQUEST", fail)

    await StreamableHTTPTransport("http://example.test/mcp")._handle_post_request(ctx)

    assert "Unable to deliver MCP transport error for request 3" in caplog.text


async def test_oauth_requirement_escapes_the_transport_unchanged(monkeypatch):
    sink = _Sink()
    request = JSONRPCRequest(jsonrpc="2.0", id=5, method="tools/list")
    ctx = _ctx(request, sink)
    required = OAuthAuthorizationRequired(
        "https://auth.example/authorize?client_id=abc"
    )

    async def needs_auth(_transport, _ctx):
        raise required

    monkeypatch.setattr(connection, "_ORIGINAL_HANDLE_POST_REQUEST", needs_auth)

    with pytest.raises(OAuthAuthorizationRequired) as exc_info:
        await StreamableHTTPTransport("http://example.test/mcp")._handle_post_request(
            ctx
        )

    assert exc_info.value is required
    assert exc_info.value.url == "https://auth.example/authorize?client_id=abc"
    assert sink.sent == []


async def test_cancellation_is_not_converted_into_a_jsonrpc_error(monkeypatch):
    sink = _Sink()
    request = JSONRPCRequest(jsonrpc="2.0", id=2, method="tools/list")
    ctx = _ctx(request, sink)

    async def cancelled(_transport, _ctx):
        raise __import__("asyncio").CancelledError

    monkeypatch.setattr(connection, "_ORIGINAL_HANDLE_POST_REQUEST", cancelled)

    with pytest.raises(__import__("asyncio").CancelledError):
        await StreamableHTTPTransport("http://example.test/mcp")._handle_post_request(
            ctx
        )
    assert sink.sent == []
