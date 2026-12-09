"""Ask the model for a plain-language ``summary`` with every tool call.

The model sees an extra required ``summary`` argument on each tool, placed
first so it is generated — and streamed — before the real arguments. The web
client reads it off the AI message's ``tool_calls`` and shows it on the step
instead of raw arguments. The argument is stripped again before the tool
runs, so tools (MCP or harness) never see it.

Provider built-in tools (already dicts) are left untouched, and so is a tool
that has a `summary` argument of its own (an issue tracker's "summary" is the
issue's title): it is neither re-described nor stripped, and whatever the model
puts there is what readers see.
"""

from __future__ import annotations

import copy
from collections.abc import Awaitable, Callable, Iterable
from typing import Any

from langchain.agents.middleware.types import (
    AgentMiddleware,
    ModelRequest,
    ModelResponse,
    ToolCallRequest,
)
from langchain_core.messages import ToolMessage
from langchain_core.tools import BaseTool
from langchain_core.utils.function_calling import convert_to_openai_tool
from langgraph.types import Command


SUMMARY_ARG = "summary"

DEFAULT_SUMMARY_DESCRIPTION = (
    "One short sentence, shown to a non-technical end user, describing what this "
    "step does and why, in the user's language. Present progressive, no jargon, "
    "no code, SQL, table or column names. Example: 'Counting all orders placed "
    "last month'."
)


class ToolSummaryMiddleware(AgentMiddleware):
    """Adds a model-written, user-facing ``summary`` argument to every tool call."""

    def __init__(
        self,
        *,
        arg_name: str = SUMMARY_ARG,
        description: str = DEFAULT_SUMMARY_DESCRIPTION,
        exclude: Iterable[str] = (),
    ) -> None:
        super().__init__()
        self.arg_name = arg_name
        self.description = description
        self.exclude = set(exclude)
        # name -> (tool, spec). The tool is kept and compared by identity so a
        # rebuilt tool with the same name never gets a stale spec.
        self._cache: dict[str, tuple[BaseTool, dict[str, Any]]] = {}

    # ---- model side: advertise the extra argument -------------------------

    def _with_summary(
        self, tool: BaseTool | dict[str, Any]
    ) -> BaseTool | dict[str, Any]:
        if (
            not isinstance(tool, BaseTool)
            or tool.name in self.exclude
            or self._owns_arg(tool)
        ):
            return tool
        cached = self._cache.get(tool.name)
        if cached is not None and cached[0] is tool:
            return cached[1]

        spec = copy.deepcopy(convert_to_openai_tool(tool))
        params = spec["function"].setdefault("parameters", {"type": "object"})
        props = params.get("properties") or {}
        params["properties"] = {
            self.arg_name: {"type": "string", "description": self.description},
            **props,
        }
        params["required"] = [self.arg_name, *params.get("required", [])]

        self._cache[tool.name] = (tool, spec)
        return spec

    def _owns_arg(self, tool: BaseTool | None) -> bool:
        """Whether `tool` declares the argument itself. Read off the tool
        rather than remembered from the model call: a run resumed after an
        approval executes a tool this instance never advertised."""
        return tool is not None and self.arg_name in tool.args

    def _patch(self, request: ModelRequest) -> ModelRequest:
        if not request.tools:
            return request
        return request.override(tools=[self._with_summary(t) for t in request.tools])

    def wrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ModelResponse:
        return handler(self._patch(request))

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        return await handler(self._patch(request))

    # ---- tool side: strip it before the real tool runs --------------------

    def _strip(self, request: ToolCallRequest) -> ToolCallRequest:
        args = request.tool_call.get("args") or {}
        if (
            self.arg_name not in args
            or request.tool_call["name"] in self.exclude
            or self._owns_arg(request.tool)
        ):
            return request
        clean_args = {k: v for k, v in args.items() if k != self.arg_name}
        return request.override(tool_call={**request.tool_call, "args": clean_args})

    def wrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], ToolMessage | Command],
    ) -> ToolMessage | Command:
        return handler(self._strip(request))

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        return await handler(self._strip(request))
