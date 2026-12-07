"""App-provided MCP tools backed by a live, thread-scoped browser session."""

import json
import re
from collections.abc import Awaitable
from hashlib import sha256
from time import time
from typing import cast
from uuid import UUID, uuid4

from langchain_core.tools import StructuredTool, ToolException
from pydantic import BaseModel, Field, ValidationError, field_validator
from redis.asyncio import Redis

from app.redis_client import get_redis


CATALOG_KEY = "mcp_app_tools"
MAX_TOOLS = 24
MAX_PAYLOAD = 64_000
CALL_TIMEOUT = 90
EXECUTION_WINDOW = 22


class AppTool(BaseModel):
    app_id: UUID
    app_title: str = Field(min_length=1, max_length=160)
    source_call_id: str | None = Field(default=None, max_length=160)
    name: str = Field(min_length=1, max_length=128)
    description: str = Field(default="", max_length=2_000)
    input_schema: dict

    @field_validator("input_schema")
    @classmethod
    def object_schema(cls, value: dict) -> dict:
        if value.get("type") != "object":
            raise ValueError("MCP tool inputs must be objects")
        return value


class AppToolCatalog(BaseModel):
    session_id: UUID
    tools: list[AppTool] = Field(max_length=MAX_TOOLS)


def app_tool_catalog(value: object) -> AppToolCatalog | None:
    if value is None:
        return None
    try:
        if len(json.dumps(value)) <= MAX_PAYLOAD:
            return AppToolCatalog.model_validate(value)
    except TypeError, ValueError, ValidationError:
        pass
    return None


class AppToolResult(BaseModel):
    result: dict | None = None
    error: str | None = Field(default=None, max_length=500)


# Claiming and settling are atomic with the existence check. A cancelled or
# expired request cannot start an iframe operation or complete a later call.
_CLAIM = """
if redis.call('TTL', KEYS[1]) < tonumber(ARGV[2]) then return 0 end
return redis.call('HSETNX', KEYS[1], 'claimed', ARGV[1])
"""
_SETTLE = """
if redis.call('HGET', KEYS[1], 'claimed') ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
redis.call('RPUSH', KEYS[2], ARGV[2])
redis.call('EXPIRE', KEYS[2], ARGV[3])
return 1
"""


class AppToolCalls:
    def __init__(self, redis: Redis, thread_id: str, user_id: str, session_id: UUID):
        self.redis = redis
        self.prefix = f"auxilia:app-tools:{thread_id}:{user_id}:{session_id}"

    def _keys(self, request_id: UUID) -> tuple[str, str]:
        key = f"{self.prefix}:{request_id}"
        return key, f"{key}:result"

    async def call(self, tool: AppTool, arguments: dict) -> str:
        request_id = uuid4()
        request, response = self._keys(request_id)
        payload = json.dumps(
            {
                "id": str(request_id),
                "app_id": str(tool.app_id),
                "app_title": tool.app_title,
                "name": tool.name,
                "arguments": arguments,
            }
        )
        if len(payload) > MAX_PAYLOAD:
            raise ToolException("The app tool arguments are too large.")
        async with self.redis.pipeline(transaction=True) as pipe:
            pipe.hset(request, "payload", payload)
            pipe.expire(request, CALL_TIMEOUT)
            pipe.zadd(self.prefix, {str(request_id): time() + CALL_TIMEOUT})
            pipe.expire(self.prefix, CALL_TIMEOUT)
            await pipe.execute()
        try:
            answer = await cast(
                "Awaitable[list[str] | None]",
                self.redis.blpop([response], timeout=CALL_TIMEOUT),
            )
            if answer is None:
                raise ToolException(
                    "The browser did not complete the app tool call in time."
                )
            result = AppToolResult.model_validate_json(answer[1])
            if result.error is not None:
                raise ToolException(result.error)
            if result.result is None:
                raise ToolException("The app returned no tool result.")
            if result.result.get("isError"):
                raise ToolException(json.dumps(result.result))
            return json.dumps(result.result, ensure_ascii=False)
        finally:
            async with self.redis.pipeline(transaction=True) as pipe:
                pipe.delete(request, response)
                pipe.zrem(self.prefix, str(request_id))
                await pipe.execute()

    async def pending(self) -> list[dict]:
        ids = await self.redis.zrangebyscore(
            self.prefix, time() + EXECUTION_WINDOW, "+inf", start=0, num=MAX_TOOLS
        )
        async with self.redis.pipeline(transaction=False) as pipe:
            for request_id in ids:
                request, _ = self._keys(UUID(request_id))
                pipe.hmget(request, ["payload", "claimed"])
            rows = await pipe.execute()
        return [
            json.loads(payload) for payload, claimed in rows if payload and not claimed
        ]

    async def claim(self, request_id: UUID, claim_id: UUID) -> bool:
        request, _ = self._keys(request_id)
        return bool(
            await self.redis.execute_command(
                "EVAL", _CLAIM, 1, request, str(claim_id), EXECUTION_WINDOW
            )
        )

    async def settle(
        self, request_id: UUID, claim_id: UUID, response: AppToolResult
    ) -> bool:
        request, result = self._keys(request_id)
        return bool(
            await self.redis.execute_command(
                "EVAL",
                _SETTLE,
                2,
                request,
                result,
                str(claim_id),
                response.model_dump_json(),
                CALL_TIMEOUT,
            )
        )


def build_app_tools(
    catalog: AppToolCatalog | None, thread_id: str, user_id: str, existing: list
) -> list[StructuredTool]:
    if catalog is None:
        return []
    calls = AppToolCalls(get_redis(), thread_id, user_id, catalog.session_id)
    used = {tool.name for tool in existing if hasattr(tool, "name")}
    tools = []
    for app_tool in catalog.tools:
        digest = sha256(f"{app_tool.app_id}:{app_tool.name}".encode()).hexdigest()[:14]
        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", app_tool.name)[:38]
        name = f"app_{slug}_{digest}"
        if name in used:
            continue
        used.add(name)
        tools.append(_build_tool(calls, app_tool, name))
    return tools


def _build_tool(calls: AppToolCalls, tool: AppTool, name: str) -> StructuredTool:
    async def invoke(**kwargs):
        return await calls.call(tool, kwargs)

    return StructuredTool.from_function(
        coroutine=invoke,
        name=name,
        description=(
            f"Tool {tool.name} from the open MCP app {tool.app_title!r}. "
            + (
                f"The app was opened by tool call {tool.source_call_id}. "
                if tool.source_call_id
                else ""
            )
            + f"Invokes the app in the user's browser, with user approval. "
            f"{tool.description}"
        ),
        args_schema=tool.input_schema,
    )
