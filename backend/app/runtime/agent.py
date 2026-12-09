import asyncio
import logging
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from deepagents.backends import StateBackend
from deepagents.graph import DeepAgentState
from deepagents.middleware._prompt_caching import append_prompt_caching_middleware
from deepagents.middleware.patch_tool_calls import PatchToolCallsMiddleware
from deepagents.middleware.subagents import CompiledSubAgent, SubAgentMiddleware
from langchain.agents import create_agent
from langchain.agents.middleware import (
    HumanInTheLoopMiddleware,
    ModelRetryMiddleware,
    ToolCallLimitMiddleware,
)
from langchain.agents.structured_output import ToolStrategy
from langchain_core.messages import (
    AIMessage,
    BaseMessage,
    HumanMessage,
    convert_to_messages,
)
from langgraph.errors import GraphRecursionError
from langgraph.stream.transformers import UpdatesTransformer
from langgraph.types import Command
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.core.repository import AgentRepository
from app.agents.run_spec import AgentSpec
from app.artifacts.models import ArtifactDB
from app.artifacts.service import ATTACHMENTS_ROOT, ArtifactService
from app.artifacts.tool import present_files_tool
from app.database import AsyncSessionLocal, get_checkpointer
from app.exceptions import DomainValidationError, NotFoundError, StructuredOutputError
from app.integrations.tracing import NoOpTracing, RunTracing, get_tracing
from app.model_providers.catalog import ChatModelFactory
from app.model_providers.service import ModelService
from app.runtime.app_tools import CATALOG_KEY, app_tool_catalog, build_app_tools
from app.runtime.checkpoints import (
    RUN_METADATA_KEY,
    get_checkpoint_state,
    get_run_checkpoint_state,
)
from app.runtime.harness import (
    HARNESS_CONFIG,
    bind_private_state_keys,
    harness_middleware,
    harness_system_prompt,
    harness_tools,
    harness_trailing_middleware,
)
from app.runtime.middleware.current_date import CurrentDateMiddleware
from app.runtime.middleware.structured_output import (
    FORMAT_TOOL,
    PROVIDER_FORMAT_MODES,
    DeferredStructuredOutputMiddleware,
    is_structured_output_artifact,
)
from app.runtime.middleware.tool_errors import (
    RepairInvalidToolCallsMiddleware,
    ToolErrorMiddleware,
)
from app.runtime.middleware.tool_summary import ToolSummaryMiddleware
from app.runtime.protocol.emit import ProtocolEmitter
from app.runtime.settings import agent_settings
from app.runtime.toolset import (
    MCPResolutionScope,
    PreparedToolset,
    Toolset,
    sanitize_tool_name,
)
from app.sandbox.provider import (
    BaseSandboxProvider,
    SandboxSession,
    build_provider,
    open_sandbox,
)
from app.skills.middleware import skills_read_middleware
from app.skills.runtime import (
    SkillsBackend,
    resolve_run_skills,
    skill_files,
    upload_skills,
)
from app.skills.schemas import SkillBundle
from app.threads.models import ThreadDB
from app.threads.repository import ThreadRepository


logger = logging.getLogger(__name__)


def _log_model_failure(exc: Exception) -> str:
    """`ModelRetryMiddleware`'s `on_failure`: once retries are exhausted the run
    carries on with this text as the model's answer, so the exception is logged
    here or nowhere."""
    logger.error("Model call failed after retries", exc_info=exc)
    return f"Model call failed with {type(exc).__name__}: {exc}"


RECURSION_LIMIT_MESSAGE = (
    "I reached my step limit for this turn. Send any follow-up message "
    '(e.g. "continue") and I\'ll pick up where I left off.'
)

SANDBOX_REPLACED_NOTICE = (
    "[Host notice] The sandbox used earlier in this conversation no longer "
    "exists and had no snapshot. A new sandbox has been created: only the "
    "files listed in a host notice are back, anything else written earlier is "
    "gone, so recreate what you need before using it."
)

# Static, so the system prompt stays frozen per thread (prompt caching).
ATTACHMENTS_PROMPT = (
    f"Files the user attaches to messages are placed in {ATTACHMENTS_ROOT}/ "
    "on the sandbox disk."
)


def with_attachments_prompt(instructions: str, sandboxed: bool) -> str:
    return (
        f"{instructions}\n\n{ATTACHMENTS_PROMPT}".lstrip()
        if sandboxed
        else instructions
    )


def _size(size: int) -> str:
    for unit in ("B", "KB", "MB"):
        if size < 1024 or unit == "MB":
            return f"{size} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    raise AssertionError


def files_notice(rows: list[ArtifactDB]) -> str:
    lines = [f"- {r.source_path} ({r.mime_type}, {_size(r.size)})" for r in rows]
    return "[Host notice] Files are available on disk:\n" + "\n".join(lines)


@dataclass(frozen=True)
class RegenerationPoint:
    """Where a regeneration restarts the thread from, and with what.

    ``checkpoint_id`` is the checkpoint to fork from — the last one *before*
    the turn being redone. ``None`` means the turn being redone was the
    thread's first, so there is nothing earlier to fork from and the thread
    restarts from scratch instead. ``message`` is the user message that
    opened the turn, re-sent as the fork's input under its original id, and
    ``notices`` the host notices ahead of it, re-sent with it: the fork drops
    them, and the run that made them (e.g. placing the files) won't again.
    """

    checkpoint_id: str | None
    message: HumanMessage | None
    notices: tuple[HumanMessage, ...] = ()


async def get_regeneration_point(agent, config: dict) -> RegenerationPoint | None:
    """Where to restart from when regenerating the last answer, or ``None``
    when the thread has no turn to redo.

    The turn's ``source="input"`` checkpoint is found in one history read; it
    holds the user's message as a pending write. The fork target is that
    checkpoint's **parent** — the end of the previous turn — not the input
    checkpoint itself, and the message is re-sent as fresh input. Forking from
    the input checkpoint would be the obvious choice and is wrong under
    ``DeepAgentState``: langgraph copies the loaded checkpoint's pending
    writes onto the fork checkpoint it creates, and the ``DeltaChannel``
    replay then sees the user's message twice — once under each — so every
    later turn (and every reader) shows the question duplicated. The parent
    has no pending writes, so nothing is copied. Under ``add_messages`` both
    forks are equivalent, since it forks from stored values, not writes.
    """
    async for state in agent.aget_state_history(
        config, filter={"source": "input"}, limit=1
    ):
        # The input snapshot's values are the state *before* the message was
        # applied (it sits in the snapshot's pending writes), so the turn's
        # message is read off the thread's latest state instead: its last
        # human message.
        latest = await agent.aget_state(config)
        messages = latest.values.get("messages", [])
        at = next(
            (
                i
                for i in reversed(range(len(messages)))
                if isinstance(messages[i], HumanMessage)
            ),
            None,
        )
        message = None if at is None else messages[at]
        start = at or 0
        while start > 0 and _is_host_notice(messages[start - 1]):
            start -= 1
        notices = tuple(messages[start:at]) if at is not None else ()
        parent = state.parent_config
        return RegenerationPoint(
            checkpoint_id=parent["configurable"]["checkpoint_id"] if parent else None,
            message=message,
            notices=notices,
        )
    return None


def build_runnable(
    *,
    model,
    tools,
    system_prompt,
    sandbox_backend=None,
    skills: SkillsBackend | None = None,
    base_middleware=(),
    subagents=None,
    checkpointer=None,
    output_schema: dict | None = None,
    format_mode: str = FORMAT_TOOL,
    artifact_context: tuple[str, UUID] | None = None,
):
    """Build a LangGraph runnable. One construction path, one middleware list.

    Every agent — parent or subagent, sandboxed or not — is a ``create_agent``
    with an explicit middleware stack, ending in prompt caching (a no-op off
    Anthropic). A sandbox adds deepagents' harness (todos, skills, filesystem,
    the ``task`` tool, summarization and the tool-call patcher) and appends the
    harness prompt to the agent's instructions; ``app/runtime/harness.py``
    assembles that bundle and ``tests/runtime/test_harness_parity.py`` pins it
    to what ``create_deep_agent`` builds. Nothing else forks on the sandbox.

    ``sandbox_backend`` is a *live* sandbox — the runtime connects it before
    the graph is built (``Agent._setup``); the model never creates or
    reconnects one. ``skills`` is the run's read-only ``SkillsBackend`` (None
    when the graph has no skills, which means no middleware and no prompt
    fragment, as in ``create_deep_agent``): the skill index is always read
    from it, and an agent without a sandbox also gets ``ls`` / ``read_file``
    over it — its only filesystem, and no process anywhere.

    ``base_middleware`` is the caller's own stack — the parent passes
    ``build_parent_middleware``'s list; subagents pass their own retry/limit/
    repair/date stack (see ``ResolvedAgent.compile``). It sits where deepagents
    puts caller middleware: after the harness, before prompt caching.

    ``DeferredStructuredOutputMiddleware`` is appended whenever an
    ``output_schema`` is given (it keeps the schema off the tool-calling loop
    and applies it on one final formatting turn). ``ToolErrorMiddleware`` is
    always appended: without it the ToolNode has no tool-call wrapper, and
    langgraph's default handler re-raises any exception that isn't a
    ``ToolInvocationError`` — an MCP transport failure in a tool (or in a
    subagent reached through ``task``) would then kill the whole run instead of
    feeding back to the model as an error ToolMessage.

    ``subagents`` (already-compiled ``CompiledSubAgent`` runnables) wire in
    through ``SubAgentMiddleware`` either way: the harness builds it, and
    without a sandbox it is added here over the in-state filesystem.

    Every graph is compiled with deepagents' ``DeepAgentState``: its
    ``messages`` channel is a ``DeltaChannel``, so a checkpoint stores the
    step's writes rather than the whole conversation (O(N) growth over a
    thread instead of O(N²)). deepagents only does this for the deep agent;
    plain agents and subagents have the same long threads, so they get it
    too. The price is that ``channel_values["messages"]`` is no longer
    readable raw — every out-of-request reader goes through
    ``app.runtime.checkpoints.get_checkpoint_state``.
    """
    tools = list(tools)
    harness: list = []

    if sandbox_backend is not None:
        if artifact_context is not None:
            tools.append(present_files_tool(sandbox_backend, *artifact_context))
        tools = harness_tools(model, tools)
        harness += harness_middleware(
            model=model,
            tools=tools,
            backend=sandbox_backend,
            subagents=subagents,
            skills=skills,
        )
        system_prompt = harness_system_prompt(model, system_prompt)
        # The harness brings its own PatchToolCallsMiddleware and langchain
        # asserts against duplicates, so the caller's copy is dropped.
        base_middleware = [
            m for m in base_middleware if not isinstance(m, PatchToolCallsMiddleware)
        ]
    elif skills is not None:
        harness += skills_read_middleware(skills)

    middleware = [*harness, *base_middleware]
    if sandbox_backend is None and subagents:
        # On the far side of the caller's stack, where the plain path has
        # always put it — the harness wires its own SubAgentMiddleware *before*
        # the caller's, because that is where deepagents puts it. Since
        # deepagents 0.7 the middleware injects no system-prompt fragment of
        # its own (the `task` tool description carries the agent list), so the
        # position only orders hooks now.
        middleware.append(
            SubAgentMiddleware(backend=StateBackend(), subagents=subagents)
        )
    if output_schema is not None:
        middleware.append(DeferredStructuredOutputMiddleware(format_mode))
    middleware.append(ToolErrorMiddleware())
    if sandbox_backend is not None:
        middleware += harness_trailing_middleware(model, skills)
    else:
        # Same trailing caching as the harness, minus its profile guard
        # (which only concerns the sandbox stack).
        append_prompt_caching_middleware(middleware)
    bind_private_state_keys(middleware)

    agent = create_agent(
        model=model,
        tools=tools,
        system_prompt=system_prompt,
        checkpointer=checkpointer,
        middleware=middleware,
        # Pinned to ToolStrategy: a raw schema lets langchain pick a strategy
        # from the model's profile, so a dependency bump that marks a model as
        # supporting native structured output silently switches it to the
        # provider's json_schema path. The formatting middleware decides the
        # strategy per provider; this only fixes the default it starts from.
        response_format=(
            ToolStrategy(output_schema) if output_schema is not None else None
        ),
        state_schema=DeepAgentState,
    )
    # deepagents binds this onto every graph it builds; keep it on the sandbox
    # path so a subagent invoked by `task` keeps the recursion budget it had.
    return agent.with_config(HARNESS_CONFIG) if sandbox_backend is not None else agent


def build_agent_middleware(
    created_at: datetime,
    *,
    recursion_limit: int,
    interrupt_on: dict[str, bool] | None = None,
) -> list:
    """The middleware stack every agent gets, parent or subagent.

    Order is load-bearing. PatchToolCallsMiddleware runs first so that any
    dangling tool_calls left by a previous aborted turn (recursion limit,
    cancelled stream, etc.) get synthetic ToolMessage responses before the model
    sees them. ModelRetryMiddleware is listed early so a retry re-runs the whole
    inner pipeline (date stamp, deferred formatting); it retries transient model
    failures (rate limits, timeouts, connection drops — classified via
    ``ModelError.is_retryable``) and, when retries are exhausted, persists the
    failure as an AIMessage so the turn ends visibly instead of crashing.
    Non-retryable errors (e.g. provider 400s) re-raise immediately and surface
    through the run record. RepairInvalidToolCallsMiddleware is placed *before*
    HITL so it runs *after* it (after_model hooks execute last-to-first): HITL
    must see only the genuine tool_calls and gate those, while the malformed
    calls stay in invalid_tool_calls (invisible to HITL) until Repair promotes
    them into tool_calls answered by error ToolMessages.

    ``interrupt_on`` — a mapping (even an empty one) means this agent runs
    against a checkpointer, so it can be interrupted for approval and can have
    dangling tool calls persisted by an aborted turn; ``None`` drops both the
    approval gate and the patcher. Parent *and* subagents are checkpointed:
    the deepagents ``task`` tool spreads the parent's ``configurable`` into the
    subagent, which carries the checkpointer and the ``tools:<task-id>``
    namespace, so a subagent's interrupt propagates to the root checkpoint
    (with an id that encodes its namespace) and an id-keyed resume routes back
    into it — see ``app/runtime/hitl.py``. Only tests and the structured-output
    formatting turn pass ``None``.

    ``recursion_limit`` — the tool budget is sized to end the run gracefully
    one step before the graph's own recursion limit trips. A subagent runs
    under the same limit as its parent: the ``task`` tool invokes it inside
    the parent's tool node, and langgraph seeds the nested run from that
    ambient config, ``recursion_limit`` included (on the sandbox path the
    graph's bound ``HARNESS_CONFIG`` then wins the merge, so the tool budget
    is the limit that actually ends the run).
    """
    checkpointed = interrupt_on is not None
    return [
        *([PatchToolCallsMiddleware()] if checkpointed else []),
        ModelRetryMiddleware(on_failure=_log_model_failure),
        ToolCallLimitMiddleware(
            run_limit=(recursion_limit - 1) // 2, exit_behavior="end"
        ),
        RepairInvalidToolCallsMiddleware(),
        *(
            [
                HumanInTheLoopMiddleware(
                    interrupt_on=interrupt_on,
                    description_prefix="Tool execution pending approval",
                )
            ]
            if checkpointed
            else []
        ),
        CurrentDateMiddleware(created_at),
        # Innermost on the model side, so it sees every tool the outer
        # middleware added (filesystem, task, skills) and advertises
        # `summary` on each; strips it again before any tool runs.
        ToolSummaryMiddleware(),
    ]


def build_parent_middleware(created_at: datetime, prepared: PreparedToolset) -> list:
    """The parent agent's stack: checkpointed, under our own recursion limit."""
    return build_agent_middleware(
        created_at,
        recursion_limit=agent_settings.recursion_limit,
        interrupt_on=prepared.interrupt_on,
    )


@dataclass
class ResolvedSandbox:
    """An agent's sandbox binding, resolved to a ready provider: the row is
    loaded and its credential decrypted at request scope, so the streaming
    scope (and subagent compile) never touch the DB or a global."""

    provider: BaseSandboxProvider
    tools: dict | None
    # The sandbox row this provider was built from: the thread stores it
    # alongside the sandbox id, so a later run can tell whether the id it
    # remembers was issued by *this* sandbox or a previous binding.
    row_id: UUID | None = None


@dataclass
class ResolvedAgent:
    """An agent config with its prepared toolset. Used for both parent and subagents.

    ``prepared`` is built at request scope (all DB work). ``live`` is populated
    inside the streaming scope (``Agent._setup``) with tools bound to a persistent
    per-server MCP session, and is the toolset actually handed to the LLM.
    """

    config: AgentSpec
    prepared: PreparedToolset
    live: Toolset | None = None
    sandbox: ResolvedSandbox | None = None

    @classmethod
    async def resolve(
        cls,
        spec: AgentSpec,
        db: AsyncSession,
        user_id: str,
        *,
        is_parent: bool = False,
        scope: MCPResolutionScope | None = None,
    ) -> ResolvedAgent:
        """Bind one agent's spec to a prepared toolset.

        Takes an already-read `AgentSpec` rather than an id: the whole graph
        comes from a single `get_run_spec`, so resolving a subagent costs no
        further agent queries (design review §2.2). It also keeps the runtime
        off `AgentService`/`AgentResponse` — the run path has no business
        depending on API response assembly.

        `scope` carries the graph's MCP server rows, read once by `Agent.build`
        for the parent and every subagent together.
        """
        prepared = await Toolset.prepare(
            spec.mcp_servers, db, user_id, apply_ui=is_parent, scope=scope
        )
        return cls(config=spec, prepared=prepared, sandbox=cls._resolve_sandbox(spec))

    @staticmethod
    def _resolve_sandbox(spec: AgentSpec) -> ResolvedSandbox | None:
        if spec.sandbox is None:
            return None
        # A row that no longer validates (e.g. secret cleared) raises
        # `SandboxUnavailableError` and fails the run — the pre-run gate
        # reports the same, so this only covers a change made in between.
        # Silently running without code execution would be worse.
        provider = build_provider(spec.sandbox.row)
        return ResolvedSandbox(
            provider=provider,
            tools=spec.sandbox.tools,
            row_id=spec.sandbox.row.id,
        )

    def compile(
        self,
        model,
        created_at: datetime,
        *,
        sandbox_backend=None,
        skills: SkillsBackend | None = None,
        artifact_context: tuple[str, UUID] | None = None,
    ) -> CompiledSubAgent:
        """Compile into a CompiledSubAgent runnable (for subagent use).

        ``created_at`` is the thread's creation date, stamped onto the
        subagent's system prompt by ``CurrentDateMiddleware``.
        ``sandbox_backend`` is the run's one live sandbox, handed over when
        this subagent is bound to a sandbox; ``skills`` the run's shared set.

        A subagent gets its own copy of the shared middleware stack rather than
        inheriting the parent's: the deepagents ``task`` tool invokes it as a
        nested subgraph (parent middleware doesn't propagate; the run config —
        checkpointer, namespace, recursion limit — does) and reports back only
        the last AI message's text, so a subagent that exits its loop silently
        (invalid tool-call JSON) would return an empty ToolMessage and one that
        blows the recursion limit would discard its progress. Its own
        ``interrupt_on`` gates its tools: the interrupt surfaces on the root
        checkpoint and the web client / Slack approve it like a parent's
        (issue #301).
        """
        # A subagent bound to a sandbox shares the run's one live sandbox, so
        # the parent's turn-end persist covers what it wrote (issue #302).
        runnable = build_runnable(
            model=model,
            tools=self.live.all,
            artifact_context=artifact_context,
            system_prompt=with_attachments_prompt(
                self.config.instructions or "",
                sandbox_backend is not None and self.sandbox is not None,
            ),
            sandbox_backend=sandbox_backend if self.sandbox else None,
            skills=skills,
            base_middleware=build_agent_middleware(
                created_at,
                recursion_limit=agent_settings.recursion_limit,
                interrupt_on=self.prepared.interrupt_on,
            ),
        )
        return CompiledSubAgent(
            name=sanitize_tool_name(self.config.name),
            description=f"{self.config.name}: {self.config.description or self.config.name}",
            runnable=runnable,
        )


class Agent:
    def __init__(
        self,
        thread: ThreadDB,
        agent: ResolvedAgent,
        model,
        middleware: list,
        subagents: list[ResolvedAgent],
        provider: str | None = None,
        skills: list[SkillBundle] = (),
        tracing: RunTracing | None = None,
    ):
        self.thread = thread
        self.agent = agent
        self.model = model
        self.middleware = middleware
        self.tracing = tracing if tracing is not None else NoOpTracing()
        self.subagents = subagents
        self.provider = provider
        # One skill set for the whole graph, frozen for this run.
        self.skills = list(skills)
        # The run's live sandbox, opened by `_setup` for the length of one run.
        self._sandbox: SandboxSession | None = None
        # Thread files `_open_sandbox` put back on the disk: new to the model.
        self._restored: list[ArtifactDB] = []

    @property
    def metadata(self) -> dict:
        return {
            "user_id": self.thread.user_id,
            "thread_id": self.thread.id,
            "agent_id": self.thread.agent_id,
        }

    @property
    def _stream_config(self) -> dict:
        return {
            "configurable": {"thread_id": self.thread.id},
            "recursion_limit": agent_settings.recursion_limit,
            "callbacks": self.tracing.callbacks,
            "metadata": self.metadata,
        }

    @classmethod
    async def build(cls, thread: ThreadDB, db: AsyncSession) -> Agent:
        """Resolve everything a run needs from the database.

        A resume (a HITL approval) resolves exactly as a first run does —
        there is no per-thread copy of anything to reuse.
        """
        user_id = str(thread.user_id)

        # One read for the whole graph. This used to be a full `AgentService.get`
        # per agent, run sequentially for subagents (§1.2): ~8 + 7N round-trips
        # before the first token.
        spec = await AgentRepository(db).get_run_spec(thread.agent_id)
        if spec is None:
            raise NotFoundError("Agent not found")

        # Every MCP server the graph touches, in one query — the parent's and
        # each subagent's (design review §2.2 / P2-6).
        scope = await MCPResolutionScope.build(spec.all_mcp_bindings, db, user_id)
        agent = await ResolvedAgent.resolve(
            spec.agent, db, user_id, is_parent=True, scope=scope
        )

        # Backstop for the RunService.create gate: covers the race where the
        # model is disabled between enqueue and worker pickup, and any future
        # path that builds an agent without going through `create`.
        resolved = await ModelService(db).ensure_available(
            thread.model_id, reasoning_effort=thread.reasoning_effort
        )
        model = ChatModelFactory().create(
            resolved.provider,
            resolved.model_id,
            resolved.api_key,
            reasoning_effort=resolved.reasoning_effort,
        )

        middleware = build_parent_middleware(thread.created_at, agent.prepared)

        # Still sequential, and deliberately so: these share one AsyncSession,
        # which is not concurrency-safe. It no longer costs anything to be —
        # `get_run_spec` read the agent rows and `scope` the MCP ones, so each
        # resolve is Redis/CPU work over rows already in hand.
        subagents = [
            await ResolvedAgent.resolve(sub, db, user_id, scope=scope)
            for sub in spec.subagents
        ]

        # One skill set per graph: every agent lists, reads and runs the union
        # of what the supervisor and its subagents have enabled.
        skills = await resolve_run_skills(db, spec.all_agent_ids)

        return cls(
            thread=thread,
            agent=agent,
            model=model,
            middleware=middleware,
            tracing=get_tracing(),
            subagents=subagents,
            provider=resolved.provider,
            skills=skills,
        )

    def _build_agent(
        self, checkpointer, output_schema: dict | None = None, app_tools=()
    ):
        """Build the LangGraph agent (deep or standard) with the given checkpointer.

        `output_schema` is a raw JSON Schema dict passed to langchain as
        `response_format`. DeferredStructuredOutputMiddleware keeps the schema
        off the tool-calling loop and applies it on one final formatting turn;
        the parsed result surfaces in the run state under `structured_response`.
        """
        # Read-only and shared by every agent of the graph; None means no
        # skills middleware and no prompt fragment at all.
        skills = SkillsBackend(self.skills) if self.skills else None
        source_id = self.thread.sandbox_source_id
        artifact_context = (
            (self.thread.id, source_id) if self._sandbox and source_id else None
        )
        compiled = (
            [
                s.compile(
                    self.model,
                    self.thread.created_at,
                    sandbox_backend=self._sandbox_for(s),
                    artifact_context=artifact_context,
                    skills=skills,
                )
                for s in self.subagents
            ]
            if self.subagents
            else None
        )
        sandbox_backend = self._sandbox_for(self.agent)
        return build_runnable(
            model=self.model,
            tools=[*self.agent.live.all, *app_tools],
            artifact_context=artifact_context,
            system_prompt=with_attachments_prompt(
                self.agent.config.instructions or "", sandbox_backend is not None
            ),
            sandbox_backend=sandbox_backend,
            skills=skills,
            base_middleware=self.middleware,
            subagents=compiled,
            checkpointer=checkpointer,
            output_schema=output_schema,
            format_mode=PROVIDER_FORMAT_MODES.get(self.provider, FORMAT_TOOL),
        )

    def _resolve_input(
        self,
        agent_input: dict | None,
        command: dict | None,
        *,
        trusted_host_notices: bool = False,
    ):
        """Resolve raw input/command dicts into the value to pass to the agent.

        The message dicts come from a client (the chat UI, a trigger, Slack), so
        a malformed one is a bad request, not a server fault — `convert_to_messages`
        rejects an unknown role instead of silently filing it as a user turn.
        It signals rejection with whatever fits the shape it was handed:
        `ValueError` for an unknown role or a dict missing `content`,
        `NotImplementedError` for an item that is not a message at all (a bare
        number, `None`, a nested list). All of them are the client's fault.
        """
        if command is not None:
            return Command(resume=command.get("resume"))
        raw = agent_input.get("messages", []) if agent_input else []
        if not isinstance(raw, list):
            raise DomainValidationError("Invalid run input: `messages` must be a list")
        try:
            messages = convert_to_messages(raw)
        except (ValueError, TypeError, KeyError, NotImplementedError) as e:
            raise DomainValidationError(f"Invalid run input: {e}") from e
        for message in messages:
            # The host-notice marker is the runtime's own; a client can't claim it.
            if not trusted_host_notices:
                message.additional_kwargs.pop("host_notice", None)
        return {"messages": messages}

    async def _resolve_config(
        self,
        agent,
        checkpointer,
        trigger: str | None,
        config_overrides: dict | None,
        resolved_input: Any,
    ) -> tuple[dict, Any]:
        """Build the run config, applying overrides and regeneration logic.

        Returns the config and the input to run with. Regenerating forks the
        thread from before its last turn (see `get_regeneration_point`) and
        re-sends the message that opened it. The client submits *no* input
        for a regeneration — the documented `submit(null, …)` shape, so it
        echoes nothing optimistically and the page keeps the question in
        place while only the answer changes — and the server supplies the
        message, under its original id, from the turn's input checkpoint. A
        client that does re-send the message (Slack, older pages) is honoured
        as-is. When the turn was the thread's first there is no earlier
        checkpoint: the thread's checkpoints are wiped and the message starts
        it over — the same outcome, with no history to fork from.
        """
        config = self._stream_config
        if config_overrides and config_overrides.get("configurable"):
            config["configurable"].update(
                {
                    key: value
                    for key, value in config_overrides["configurable"].items()
                    if key != CATALOG_KEY
                }
            )
        if trigger == "regenerate-message":
            point = await get_regeneration_point(agent, config)
            has_input = isinstance(resolved_input, dict) and bool(
                resolved_input.get("messages")
            )
            if point is None or (not has_input and point.message is None):
                if not has_input:
                    raise DomainValidationError("Nothing to regenerate on this thread.")
            else:
                if not has_input:
                    resolved_input = {"messages": [point.message]}
                resolved_input = {
                    **resolved_input,
                    "messages": [*point.notices, *resolved_input["messages"]],
                }
                if point.checkpoint_id is None:
                    await checkpointer.adelete_thread(self.thread.id)
                else:
                    config["configurable"]["checkpoint_id"] = point.checkpoint_id
        return config, resolved_input

    @asynccontextmanager
    async def _setup(
        self,
        agent_input: dict | None,
        command: dict | None,
        trigger: str | None,
        config_overrides: dict | None,
        output_schema: dict | None = None,
        trusted_host_notices: bool = False,
        run_id: str | None = None,
    ):
        """Open a checkpointer scope and yield (agent, resolved_input, config).

        Scaffolding for `stream`: opens one persistent MCP
        session per server (parent + subagents) on an AsyncExitStack that lives for
        the whole astream/ainvoke loop, opens the AsyncPostgresSaver, connects the
        run's sandbox and puts its skills there, builds the LangGraph agent against
        the live tools, and resolves the request input and run config in one place.
        """
        async with AsyncExitStack() as stack, get_checkpointer() as checkpointer:
            stack.enter_context(
                self.tracing.run_context(
                    session_id=str(self.thread.id), user_id=str(self.thread.user_id)
                )
            )
            # Open every toolset (parent + subagents) concurrently.
            # return_exceptions=True so all enters finish before we
            # proceed or raise — a bare gather would orphan in-flight
            # session opens past the stack's unwind on first failure.
            resolved = [self.agent, *self.subagents]
            results = await asyncio.gather(
                *(
                    stack.enter_async_context(Toolset.open(ra.prepared))
                    for ra in resolved
                ),
                return_exceptions=True,
            )
            for result in results:
                if isinstance(result, BaseException):
                    raise result
            for ra, live in zip(resolved, results, strict=True):
                ra.live = live
            await self._open_sandbox()
            catalog = app_tool_catalog(
                ((config_overrides or {}).get("configurable") or {}).get(CATALOG_KEY)
            )
            app_tools = build_app_tools(
                catalog,
                str(self.thread.id),
                str(self.thread.user_id),
                self.agent.live.all,
            )
            agent = self._build_agent(checkpointer, output_schema, app_tools=app_tools)
            resolved_input = self._resolve_input(
                agent_input, command, trusted_host_notices=trusted_host_notices
            )
            config, resolved_input = await self._resolve_config(
                agent, checkpointer, trigger, config_overrides, resolved_input
            )
            if run_id is not None:
                # langgraph copies config metadata onto every checkpoint.
                config["metadata"] = {**config["metadata"], RUN_METADATA_KEY: run_id}
            # After `_resolve_config`: a notice must not count as the input a
            # no-input regeneration replaces with the user's message.
            if self._restored:
                resolved_input = _with_host_notice(
                    resolved_input, files_notice(self._restored), "files_restored"
                )
            if self._sandbox is not None and self._sandbox.replaced:
                resolved_input = _with_host_notice(
                    resolved_input, SANDBOX_REPLACED_NOTICE, "sandbox_replaced"
                )
            yield agent, resolved_input, config

    async def _persist_sandbox(self) -> None:
        """Snapshot the sandbox state at turn end, if one was used.

        Cloud Run sandboxes live inside a single instance, so their overlay is
        exported to GCS here for cross-instance reconnects; OpenSandbox's
        persist is a no-op. Failures are logged, never raised — a snapshot
        problem must not mask the run's result.
        """
        if self._sandbox is None:
            return
        try:
            await asyncio.to_thread(self._sandbox.persist)
        except Exception:
            logger.exception("Failed to persist sandbox state")

    def _sandbox_for(self, resolved: ResolvedAgent):
        """The run's live sandbox, for an agent bound to one."""
        if self._sandbox is None or resolved.sandbox is None:
            return None
        return self._sandbox.backend

    async def _open_sandbox(self) -> None:
        """Connect (or create) the thread's sandbox and put the run's skill
        files on it — before the graph runs, so the model only ever sees a
        live filesystem.

        One sandbox per run, shared by the parent and every sandbox-bound
        subagent (the first bound member's provider); the thread remembers its
        id so the next run reconnects to the same files. A sandbox that is
        gone is replaced and the model told (`SANDBOX_REPLACED_NOTICE`); any
        other failure fails the run as `SandboxUnavailableError`. Provider
        calls are blocking SDK calls, run off the loop.
        """
        bound = [ra for ra in [self.agent, *self.subagents] if ra.sandbox is not None]
        if not bound:
            return
        source = bound[0].sandbox
        # Only reconnect to an id this sandbox row issued. After a rebinding
        # the stored id belongs to the previous provider, which cannot know
        # it — reconnect failed the run instead of starting a fresh sandbox.
        # Reconnect only to an id this sandbox row issued. A null source means
        # the thread was stamped before that column existed — still this
        # sandbox, as far as anything knows, so it reconnects. Deleting a
        # sandbox row clears the thread's stamp outright (`SandboxService`),
        # so null never means "the issuer was deleted".
        previous = (
            self.thread.sandbox_id
            if self.thread.sandbox_source_id in (None, source.row_id)
            else None
        )
        session = await asyncio.to_thread(open_sandbox, source.provider, previous)
        # Also stamp legacy threads (null source) on reconnect: artifact
        # publication needs the source id, else present_files is dropped.
        if session.sandbox_id != self.thread.sandbox_id or (
            self.thread.sandbox_source_id is None and source.row_id is not None
        ):
            await self._remember_sandbox(session.sandbox_id, source.row_id)
        await asyncio.to_thread(
            upload_skills, session.backend, skill_files(self.skills)
        )
        # The thread's attachments and artifacts outlive its sandbox: put back
        # whatever this disk lacks. Own transaction, like `_remember_sandbox`.
        async with AsyncSessionLocal() as db:
            self._restored = await ArtifactService(db).restore(
                self.thread.id, session.backend, source.row_id
            )
            await db.commit()
        self._sandbox = session

    async def _remember_sandbox(self, sandbox_id: str, source_id) -> None:
        """Stamp the sandbox on the thread so the next run reconnects to it.

        Out-of-request, and outside the worker's session (which `_setup` does
        not have): the stamp gets its own short transaction, so it is written
        even if the run then fails.
        """
        async with AsyncSessionLocal() as db:
            await ThreadRepository(db).set_sandbox_id(
                self.thread.id, sandbox_id, source_id
            )
            await db.commit()
        self.thread.sandbox_id = sandbox_id
        self.thread.sandbox_source_id = source_id

    async def _persist_recursion_fallback(self, agent, config) -> AIMessage:
        """Persist a synthetic AI message after a GraphRecursionError so the
        next turn can pick up where we left off. Returns the message."""
        logger.info("Graph recursion limit reached; persisting synthetic AI message")
        ai_msg = AIMessage(content=RECURSION_LIMIT_MESSAGE, id=str(uuid4()))
        await agent.aupdate_state(config, {"messages": [ai_msg]})
        return ai_msg

    async def _persist_interrupted_answer(
        self, agent, config, emitter: ProtocolEmitter
    ) -> None:
        """Save what a cancelled turn's answer had streamed (Interrupt, Stop,
        the wall-clock cap), so the thread remembers what the page showed and
        the next turn's model reads it. Skipped when nothing streamed or the
        model call finished in time for the graph to checkpoint it. Never
        raises: a failed save must not mask the cancellation."""
        message = emitter.streamed_answer()
        if message is None:
            return
        try:
            state = await agent.aget_state(config)
            if any(m.id == message.id for m in state.values.get("messages", [])):
                return
            await agent.aupdate_state(config, {"messages": [message]})
        except Exception:
            logger.exception(
                "Could not save the interrupted answer of %s", self.thread.id
            )

    async def stream(
        self,
        agent_input: dict | None = None,
        command: dict | None = None,
        trigger: str | None = None,
        config_overrides: dict | None = None,
        output_schema: dict | None = None,
        trusted_host_notices: bool = False,
        run_id: str | None = None,
    ):
        """Run one turn, yielding Agent Streaming Protocol events (`{method,
        params}` dicts — see `app/runtime/protocol/emit.py`).

        The graph is driven through langgraph's `astream_events(version="v3")`,
        which emits the protocol grammar natively for every namespace
        (subagents included); `ProtocolEmitter` applies the publish-side
        policies the web client's contract needs. A graph failure propagates
        to the caller — the worker finalizes the run as `error` and publishes
        the terminal lifecycle with the root-cause message.

        Args:
            agent_input: Graph input dict (e.g. {"messages": [{"type": "human", ...}]}) or None for resume.
            trusted_host_notices: Internal-only permission to preserve host markers
                in server-authored Slack inputs. Never exposed by the public API.
            command: LangGraph Command dict (e.g. {"resume": {...}}) for HITL resume.
            trigger: Optional trigger ("regenerate-message") for regeneration.
            config_overrides: Optional config dict with configurable overrides.
            output_schema: Optional JSON Schema; when set, the run produces a
                `structured_response` in its final state (read via `read_run_result`).
            run_id: The durable run this turn executes; stamped on its
                checkpoints so `read_run_result` reads this run's state.
        """
        async with self._setup(
            agent_input,
            command,
            trigger,
            config_overrides,
            output_schema,
            trusted_host_notices,
            run_id,
        ) as (
            agent,
            stream_input,
            config,
        ):
            if output_schema is not None and command is None:
                # `structured_response` is a persistent channel: if this turn's
                # formatting never runs (e.g. recursion fallback), a previous
                # turn's value would otherwise be read back as this run's result.
                state = await agent.aget_state(config)
                if state.values.get("structured_response") is not None:
                    await agent.aupdate_state(config, {"structured_response": None})
            # The call itself must be awaited; iterating the returned run
            # stream is what drives the graph (no background task). The
            # context manager aborts the graph iterator on an early exit —
            # the worker's cancel lands here as a CancelledError. `updates`
            # is opt-in: the emitter reads each node's written messages off
            # it to complete tool calls that never ran (see ProtocolEmitter).
            run = await agent.astream_events(
                stream_input,
                config=config,
                version="v3",
                transformers=[UpdatesTransformer],
            )
            emitter = ProtocolEmitter()
            try:
                async with run:
                    async for event in emitter.stream(run):
                        yield event
                if output_schema is not None:
                    # Regeneration pins the starting checkpoint; validate the completed turn.
                    state = await agent.aget_state(
                        {
                            **config,
                            "configurable": {
                                **config["configurable"],
                                "checkpoint_id": None,
                            },
                        }
                    )
                    if (
                        not state.next
                        and state.values.get("structured_response") is None
                    ):
                        raise StructuredOutputError(
                            "Run ended without the required structured response"
                        )
            except asyncio.CancelledError, GeneratorExit:
                # A cancel lands here directly, or — when it hit the consumer
                # between two events — as the consumer's `aclose()`.
                # Shielded: the save must outlive the cancel it is reacting to.
                await asyncio.shield(
                    self._persist_interrupted_answer(agent, config, emitter)
                )
                raise
            except GraphRecursionError:
                ai_msg = await self._persist_recursion_fallback(agent, config)
                state = await agent.aget_state(config)
                for event in emitter.synthetic_ai_message(ai_msg, state.values):
                    yield event
            finally:
                await self._persist_sandbox()


def _with_host_notice(resolved_input, text: str, kind: str):
    """Prepend a host-authored message to a turn's input so it lands in the
    checkpoint ahead of the user's message.

    The user role is the one channel every provider accepts mid-history and
    every harness uses for this (LangChain's summaries, OpenHands' environment
    events, Claude Code's reminders); `name`/`host_notice` let the chat render
    it as an event rather than as the user, and Slack skip it. A resume
    (`Command`) carries no messages to prepend to and is left alone.
    """
    if not isinstance(resolved_input, dict):
        return resolved_input
    notice = HumanMessage(
        content=text, name="host", additional_kwargs={"host_notice": kind}
    )
    # A regeneration may carry the redone turn's notice of this kind: this one is current.
    rest = [
        m
        for m in resolved_input.get("messages", [])
        if not (_is_host_notice(m) and m.additional_kwargs["host_notice"] == kind)
    ]
    return {**resolved_input, "messages": [notice, *rest]}


def _is_host_notice(message) -> bool:
    return (
        isinstance(message, HumanMessage)
        and message.name == "host"
        and ("host_notice" in message.additional_kwargs)
    )


def extract_invoke_result(
    messages: list, structured_response: dict | None = None
) -> dict:
    """Project a turn's final messages into the invoke response shape.

    Skips formatting-turn artifacts so `content` is the prose answer on every
    provider path; the parsed object travels in its own field. Used by the
    durable path's `read_run_result`.
    """
    last = next(
        (m for m in reversed(messages) if not is_structured_output_artifact(m)),
        None,
    )
    return {
        "content": _extract_text(last) if last else "",
        "structured_response": structured_response,
    }


async def read_run_result(thread_id: str, run_id: str | None = None) -> dict:
    """Read a run's final-turn result from its checkpoint (out-of-request).

    The durable runtime streams a run to its event log rather than returning a
    value, so the `/runs/invoke` and `/runs/stream` consumers read the answer
    back from the LangGraph checkpoint once the run is terminal. With `run_id`
    it is that run's last checkpoint, not the thread's: the next run on the
    thread may already have written its input by the time this reads.
    """
    async with get_checkpointer() as checkpointer:
        if run_id is not None:
            state = await get_run_checkpoint_state(checkpointer, thread_id, run_id)
        else:
            state = await get_checkpoint_state(checkpointer, thread_id)
    return extract_invoke_result(state.messages, state.structured_response)


def _extract_text(message: BaseMessage) -> str:
    """Extract the text content from an AIMessage, skipping thinking blocks."""
    content = message.content
    if isinstance(content, str):
        return content
    return "".join(
        block.get("text", "")
        for block in content
        if isinstance(block, dict) and block.get("type") == "text"
    )
