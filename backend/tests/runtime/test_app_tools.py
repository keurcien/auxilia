import asyncio
from uuid import UUID, uuid4

import pytest
from fakeredis import aioredis

from app.runtime import app_tools
from app.runtime.app_tools import (
    AppTool,
    AppToolCalls,
    AppToolCatalog,
    AppToolResult,
    app_tool_catalog,
    build_app_tools,
)


def signal_waiting(redis, monkeypatch):
    waiting = asyncio.Event()
    pop = redis.blpop

    async def blpop(*args, **kwargs):
        waiting.set()
        return await pop(*args, **kwargs)

    monkeypatch.setattr(redis, "blpop", blpop)
    return waiting


async def test_live_app_tool_is_claimed_once_and_returns_to_the_model(monkeypatch):
    async with aioredis.FakeRedis(decode_responses=True) as redis:
        monkeypatch.setattr(app_tools, "get_redis", lambda: redis)
        session_id = uuid4()
        item = AppTool(
            app_id=uuid4(),
            app_title="Sales dashboard",
            name="set_period",
            input_schema={
                "type": "object",
                "properties": {"period": {"type": "string"}},
                "required": ["period"],
            },
        )
        catalog = AppToolCatalog(session_id=session_id, tools=[item])
        [tool] = build_app_tools(catalog, "thread", "owner", [])
        assert tool.args_schema == item.input_schema
        calls = AppToolCalls(redis, "thread", "owner", session_id)
        waiting = signal_waiting(redis, monkeypatch)
        actor = asyncio.create_task(tool.ainvoke({"period": "30 days"}))
        try:
            await asyncio.wait_for(waiting.wait(), 2)
            [request] = await calls.pending()
            assert request["arguments"] == {"period": "30 days"}
            assert request["app_id"] == str(item.app_id)
            request_id, claim_id = UUID(request["id"]), uuid4()
            other_session = AppToolCalls(redis, "thread", "owner", uuid4())
            other_thread = AppToolCalls(redis, "other", "owner", session_id)
            assert not await other_session.claim(request_id, claim_id)
            assert not await other_thread.claim(request_id, claim_id)
            assert await calls.claim(request_id, claim_id)
            assert not await calls.claim(request_id, uuid4())
            assert not await calls.pending()
            result = AppToolResult(result={"structuredContent": {"period": "30 days"}})
            assert not await calls.settle(request_id, uuid4(), result)
            assert await calls.settle(request_id, claim_id, result)
            assert not await calls.settle(request_id, claim_id, result)
            assert "30 days" in await asyncio.wait_for(actor, 2)
        finally:
            if not actor.done():
                actor.cancel()
                await asyncio.gather(actor, return_exceptions=True)


def test_empty_or_invalid_catalog_does_not_add_tools():
    assert app_tool_catalog({"session_id": "not-a-uuid", "tools": []}) is None
    assert build_app_tools(None, "thread", "owner", []) == []


@pytest.mark.asyncio
async def test_cancelled_app_tool_cannot_be_claimed(monkeypatch):
    async with aioredis.FakeRedis(decode_responses=True) as redis:
        calls = AppToolCalls(redis, "thread", "owner", uuid4())
        item = AppTool(
            app_id=uuid4(),
            app_title="Dashboard",
            name="read",
            input_schema={"type": "object"},
        )
        waiting = asyncio.Event()

        async def block_for_reply(*args, **kwargs):
            waiting.set()
            await asyncio.Event().wait()

        monkeypatch.setattr(redis, "blpop", block_for_reply)
        actor = asyncio.create_task(calls.call(item, {}))
        await asyncio.wait_for(waiting.wait(), 2)
        pending = await calls.pending()
        actor.cancel()
        with pytest.raises(asyncio.CancelledError):
            await actor
        assert not await calls.claim(UUID(pending[0]["id"]), uuid4())
        assert not await calls.pending()
