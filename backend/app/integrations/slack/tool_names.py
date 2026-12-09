"""Showing a tool call's name: which part is the MCP server, which the tool.

A tool the model calls is named `<server>_<tool>` when it comes from an MCP
server (`Toolset` prefixes and sanitizes it) and is a plain name otherwise —
the built-ins (`read_file`, `write_todos`, `task`). The underscore alone
cannot tell the two apart: cutting at the first one turns `read_file` into a
tool called `file` on a server called `read`. So a name is split only when
it starts with the name of a server the workspace actually has.
"""

import logging
import re
from collections.abc import Collection
from uuid import UUID

from app.agents.mcp_servers.repository import AgentMCPServerRepository
from app.agents.models import ToolStatus
from app.database import AsyncSessionLocal
from app.mcp.servers.repository import MCPServerRepository
from app.runtime.middleware.tool_summary import SUMMARY_ARG
from app.runtime.toolset import sanitize_tool_name
from app.threads.repository import ThreadRepository


logger = logging.getLogger(__name__)


async def load_server_names() -> list[str]:
    """Every MCP server's name. Workspace-wide rather than one agent's, so a
    subagent's tools are recognised too. Empty on failure: names are then
    shown whole, which is plain rather than wrong."""
    try:
        async with AsyncSessionLocal() as db:
            return [server.name for server in await MCPServerRepository(db).list()]
    except Exception:  # noqa: BLE001 — a label is never worth failing a delivery
        logger.warning("Could not load MCP server names", exc_info=True)
        return []


async def load_server_icons() -> dict[str, str]:
    """MCP server name → its logo's URL, for the servers that have one.
    Empty on failure, which only costs the logo."""
    try:
        async with AsyncSessionLocal() as db:
            servers = await MCPServerRepository(db).list()
    except Exception:  # noqa: BLE001 — a logo is never worth failing a delivery
        logger.warning("Could not load MCP server icons", exc_info=True)
        return {}
    return {server.name: server.icon_url for server in servers if server.icon_url}


async def load_approval_tool_names(thread_id: str) -> set[str]:
    """The tools of a thread's agent that pause a run for an approval, as
    the model names them — replaying `Toolset.prepare`'s rule
    (`sanitize("<server>_<tool>")`) from the saved tool settings, without
    opening an MCP session. The agent's own tools only: a subagent's calls
    are not shown as steps. Empty on failure, which only costs a nicety."""
    try:
        async with AsyncSessionLocal() as db:
            thread = await ThreadRepository(db).get(thread_id)
            if thread is None:
                return set()
            bindings = await AgentMCPServerRepository(db).list_for_agent(
                thread.agent_id
            )
            servers = await MCPServerRepository(db).list_by_ids(
                [binding.mcp_server_id for binding in bindings]
            )
    except Exception:  # noqa: BLE001 — a label is never worth failing a delivery
        logger.warning("Could not load the approval-gated tools", exc_info=True)
        return set()
    name_by_id: dict[UUID, str] = {}
    for server in servers:  # type: ignore[attr-defined]  # `list` is shadowed in the repository
        name_by_id[server.id] = server.name
    return {
        sanitize_tool_name(f"{name_by_id[binding.mcp_server_id]}_{tool}")
        for binding in bindings
        if binding.mcp_server_id in name_by_id
        for tool, status in (binding.tools or {}).items()
        if status == ToolStatus.needs_approval
    }


def tool_summary(tool_input: object) -> str | None:
    """The sentence the model wrote for the reader about this call ("Counting
    the orders placed last month"), when it wrote one.

    `ToolSummaryMiddleware` asks for it as an extra argument on every tool.
    It is absent for a provider's built-in tools, and once a call is about
    to run (the argument is stripped before the tool sees it) — callers fall
    back to the tool's name.
    """
    if not isinstance(tool_input, dict):
        return None
    summary = tool_input.get(SUMMARY_ARG)
    if not isinstance(summary, str):
        return None
    return " ".join(summary.split()) or None


def humanize_tool_name(name: str) -> str:
    """`execute_sql` / `executeSql` → "Execute sql", as the web app shows a
    tool (`humanizeToolName` in `chain-of-thought.tsx` — keep them alike)."""
    spaced = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", name)
    spaced = re.sub(r"[_-]+", " ", spaced).strip().lower()
    return spaced[:1].upper() + spaced[1:]


def split_tool_name(
    tool_name: str, server_names: Collection[str]
) -> tuple[str | None, str]:
    """(server, tool) for an MCP tool — the server under its own name, not
    the sanitized prefix — and (None, name) for anything else."""
    # Longest first: with servers "git" and "git_hub", `git_hub_search`
    # belongs to the second.
    for server in sorted(server_names, key=len, reverse=True):
        prefix = sanitize_tool_name(server) + "_"
        if tool_name.startswith(prefix) and len(tool_name) > len(prefix):
            return server, tool_name[len(prefix) :]
    return None, tool_name
