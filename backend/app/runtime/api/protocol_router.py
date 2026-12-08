"""Agent Streaming Protocol HTTP surface (see package docstring).

Default `@langchain/langgraph-sdk` `HttpAgentServerAdapter` paths are served
as-is — `/threads/{id}/commands`, `/threads/{id}/stream/events`,
`/threads/{id}/state` — so the frontend needs no `paths` override, only the
`/api/backend` proxy prefix in `apiUrl`.

Authorization: the read endpoints (`/state`, `/history`, `/messages/{id}`,
`/stream/events`) accept the thread's owner *and* an admin of its agent
(`authorize_thread_read`) — the same audience `GET /threads/{id}` serves, so an
admin's read-only view hydrates. `/commands` stays owner-only.
"""

from uuid import UUID

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user  # noqa: F401 — via authorize_thread
from app.database import get_db
from app.exceptions import DomainValidationError
from app.mcp.client.responses import oauth_required_response
from app.redis_client import get_redis
from app.runtime.api.costs import (
    ConversationCost,
    CostService,
    MessageCost,
    get_cost_service,
)
from app.runtime.api.protocol_schemas import (
    EventStreamBody,
    HistoryBody,
    ProtocolCommand,
)
from app.runtime.api.protocol_service import ProtocolService
from app.runtime.api.runs_router import (
    SSE_HEADERS,
    authorize_thread,
    get_protocol_service,
    get_run_service,
)
from app.runtime.app_tools import MAX_PAYLOAD, AppToolCalls, AppToolResult
from app.runtime.runs.service import RunService
from app.threads.dependencies import authorize_thread_read
from app.threads.models import ThreadDB
from app.threads.schemas import ThreadResponse


router = APIRouter(prefix="/threads/{thread_id}", tags=["protocol"])


@router.get("/cost")
async def get_conversation_cost(
    thread_id: str,
    thread: ThreadDB = Depends(authorize_thread_read),
    service: CostService = Depends(get_cost_service),
) -> ConversationCost:
    """Estimate retained conversation usage at current catalog prices."""
    return await service.conversation(thread_id, thread.model_id)


@router.get("/messages/{message_id}/cost")
async def get_message_cost(
    thread_id: str,
    message_id: str,
    thread: ThreadDB = Depends(authorize_thread_read),
    service: CostService = Depends(get_cost_service),
) -> MessageCost:
    """Estimate one assistant call, with the same access rules as /state."""
    return await service.message(thread_id, thread.model_id, message_id)


@router.post("/commands")
async def post_command(
    thread_id: str,
    command: ProtocolCommand,
    thread: ThreadResponse = Depends(authorize_thread),
    service: ProtocolService = Depends(get_protocol_service),
    runs: RunService = Depends(get_run_service),
    db: AsyncSession = Depends(get_db),  # dependency-cached: same session auth used
):
    """Execute one protocol command against the thread."""
    # Same OAuth pre-flight as the run endpoints (`/runs/invoke`, `POST /runs`):
    # refuse to launch
    # when a bound MCP server needs (re)authorization, answering the same
    # 401 body the frontend's connect affordance consumes. Covers resumes
    # too — a thread can sit at an interrupt long enough for OAuth to
    # expire, and the run endpoints re-check on both paths.
    if command.method in ("run.start", "input.respond") and (
        auth_url := await runs.required_oauth_url(
            db, thread.agent_id, str(thread.user_id)
        )
    ):
        return oauth_required_response(auth_url)
    # Auth queries are done — release the pooled connection before RunService
    # opens its own sessions (holding both risks pool starvation).
    await db.commit()
    return await service.dispatch(thread_id, str(thread.user_id), command)


@router.post("/stream/events")
async def stream_events(
    thread_id: str,
    body: EventStreamBody,
    _: ThreadDB = Depends(authorize_thread_read),
    service: ProtocolService = Depends(get_protocol_service),
    db: AsyncSession = Depends(get_db),  # dependency-cached: same session auth used
):
    """Open one filtered protocol SSE session on the thread."""
    # Release the pooled connection before the response streams indefinitely.
    await db.commit()
    return StreamingResponse(
        service.stream_events(thread_id, body),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )


@router.post("/history")
async def get_history(
    thread_id: str,
    body: HistoryBody,
    _: ThreadDB = Depends(authorize_thread_read),
    service: ProtocolService = Depends(get_protocol_service),
) -> list[dict]:
    """Checkpoint history (LangGraph `client.threads.getHistory` shape).

    Root pages are empty; a `checkpoint.checkpoint_ns` of
    `tools:<tool_call_id>` returns that subagent's latest checkpoint, which
    is how the client hydrates an idle thread's subagent cards (see
    `ProtocolService.thread_history`). Served raw, like `/state`."""
    return await service.thread_history(thread_id, body.checkpoint_ns)


@router.get("/state")
async def get_state(
    thread_id: str,
    _: ThreadDB = Depends(authorize_thread_read),
    service: ProtocolService = Depends(get_protocol_service),
) -> dict:
    """LangGraph-shaped state snapshot (`values` / `next` / `tasks`) for
    client hydration. Served raw (never camelized) — the protocol client
    fetches it outside the axios interceptor."""
    return await service.thread_state(thread_id)


@router.get("/messages/{message_id}")
async def get_message(
    thread_id: str,
    message_id: str,
    _: ThreadDB = Depends(authorize_thread_read),
    service: ProtocolService = Depends(get_protocol_service),
) -> dict:
    """One message, whole. `/state` and `/history` ship tool results cut at
    `TOOL_PREVIEW_CHARS`; the client fetches the rest from here on demand.
    Served raw, like `/state`."""
    return await service.message(thread_id, message_id)


class AppToolReply(BaseModel):
    claim_id: UUID
    response: AppToolResult | None = None


@router.get("/mcp-app-tool-calls/{session_id}")
async def pending_app_tools(
    thread_id: str, session_id: UUID, thread: ThreadResponse = Depends(authorize_thread)
) -> list[dict]:
    calls = AppToolCalls(get_redis(), thread_id, str(thread.user_id), session_id)
    return await calls.pending()


@router.post("/mcp-app-tool-calls/{session_id}/{request_id}")
async def handle_app_tool(
    thread_id: str,
    session_id: UUID,
    request_id: UUID,
    reply: AppToolReply,
    thread: ThreadResponse = Depends(authorize_thread),
) -> dict[str, bool]:
    calls = AppToolCalls(get_redis(), thread_id, str(thread.user_id), session_id)
    if reply.response is None:
        return {"accepted": await calls.claim(request_id, reply.claim_id)}
    if len(reply.response.model_dump_json()) > MAX_PAYLOAD:
        raise DomainValidationError("The app tool result is too large.")
    return {"accepted": await calls.settle(request_id, reply.claim_id, reply.response)}
