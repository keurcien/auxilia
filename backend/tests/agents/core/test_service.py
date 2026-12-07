from datetime import datetime
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest

from app.agents.core.repository import AgentAccess
from app.agents.core.service import AgentService
from app.agents.models import (
    AgentDB,
    AgentMCPServerDB,
    AgentSubagentDB,
    EffectivePermission,
    PermissionLevel,
    ToolStatus,
)
from app.agents.run_spec import AgentSpec, RunSpec
from app.agents.schemas import (
    AgentConfig,
    AgentCreateDB,
    AgentMCPServerConfig,
    AgentPatch,
    AgentResponse,
    AgentSandboxConfig,
)
from app.exceptions import DomainValidationError, NotFoundError, PermissionDeniedError
from app.tags.models import TagDB
from app.users.models import WorkspaceRole


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def mock_db():
    db = AsyncMock()
    db.add = MagicMock()
    db.commit = AsyncMock()
    db.refresh = AsyncMock()
    db.delete = AsyncMock()
    db.execute = AsyncMock()
    db.flush = AsyncMock()
    return db


@pytest.fixture
def mock_repo():
    repo = MagicMock()

    async def _access_from_rows(
        agent_id, *, user_id=None, user_team_id=None, include_archived=False
    ):
        """`get_access` (what the permission gate reads) and
        `list_with_permissions` (what a read returns) answer the same question
        from the same rows, so derive one from the other: a test seeds its
        agent once and both paths agree.

        The kwargs are honoured, not ignored: the real query only joins the
        team table when the caller forwards `user_team_id`, and matches the
        link on that exact team; it hides an archived agent unless asked for
        it. A mock that granted team access (or resolved an archived agent)
        regardless would hide a service that forgot to forward either one, or
        one that let a member of some other team through.
        """
        for row in repo.list_with_permissions.return_value:
            agent = row[0]
            if agent.id != agent_id:
                continue
            if agent.is_archived and not include_archived:
                return None
            linked_team_id = row[3] if len(row) > 3 else None
            return AgentAccess(
                owner_id=agent.owner_id,
                granted=row[2] if len(row) > 2 else None,
                team_member=user_team_id is not None and linked_team_id == user_team_id,
            )
        return None

    repo.get_access = AsyncMock(side_effect=_access_from_rows)
    repo.get = AsyncMock()
    repo.create = AsyncMock()
    repo.update = AsyncMock()
    # The mutation paths take the id, not a loaded row: `require_permission`
    # already proved the agent exists, so there is nothing left for a `get` to
    # establish (P3-5).
    repo.update_by_id = AsyncMock()
    repo.set_archived = AsyncMock()
    repo.delete_by_id = AsyncMock()
    repo.delete_all_permissions = AsyncMock()
    repo.get_permissions = AsyncMock()
    repo.set_permissions = AsyncMock()
    repo.get_team_ids = AsyncMock(return_value=[])
    repo.set_teams = AsyncMock(return_value=[])
    repo.delete_all_teams = AsyncMock()
    repo.list_with_permissions = AsyncMock(return_value=[])
    repo.get_run_spec = AsyncMock(return_value=None)
    repo.list_by_ids = AsyncMock(return_value=[])
    # Subagent links — a binding of the aggregate, so they live here too.
    repo.get_subagent_link = AsyncMock(return_value=None)
    repo.list_subagent_links = AsyncMock(return_value=[])
    repo.list_subagent_links_for_agents = AsyncMock(return_value=[])
    repo.has_subagents = AsyncMock(return_value=False)
    repo.is_subagent = AsyncMock(return_value=False)
    repo.create_subagent_link = AsyncMock()
    repo.delete_subagent_link = AsyncMock()
    repo.delete_all_subagent_links = AsyncMock()
    # Sandbox binding.
    repo.list_sandbox_bindings = AsyncMock(return_value=[])
    repo.set_sandbox = AsyncMock()
    repo.list_for_sandbox = AsyncMock(return_value=[])
    repo.delete_all_sandbox_bindings_for_sandbox = AsyncMock()
    return repo


@pytest.fixture
def mock_agent_mcp_repo():
    repo = MagicMock()
    repo.delete_all_for_agent = AsyncMock()
    return repo


@pytest.fixture
def mock_mcp_server_service():
    svc = MagicMock()
    svc.set_for_agent = AsyncMock()
    return svc


@pytest.fixture
def mock_sandboxes():
    """The sandbox registry the binding is validated against."""
    repo = MagicMock()
    repo.get = AsyncMock(return_value=MagicMock())
    return repo


@pytest.fixture
def mock_skill_service():
    svc = MagicMock()
    svc.set_for_agent = AsyncMock()
    svc.list_for_agent = AsyncMock(return_value=[])
    return svc


@pytest.fixture
def mock_tag_service():
    svc = MagicMock()
    svc.get = AsyncMock()
    svc.list_by_ids = AsyncMock(return_value=[])
    return svc


@pytest.fixture
def mock_user_service():
    svc = MagicMock()
    svc.list_by_ids = AsyncMock(return_value=[])
    return svc


@pytest.fixture
def service(
    mock_db,
    mock_repo,
    mock_tag_service,
    mock_user_service,
    mock_agent_mcp_repo,
    mock_mcp_server_service,
    mock_sandboxes,
    mock_skill_service,
):
    svc = AgentService(mock_db)
    svc.repository = mock_repo
    svc.tag_service = mock_tag_service
    svc.user_service = mock_user_service
    svc.mcp_server_repository = mock_agent_mcp_repo
    svc.mcp_server_service = mock_mcp_server_service
    svc.sandboxes = mock_sandboxes
    svc.skill_service = mock_skill_service
    return svc


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def make_agent(**kwargs):
    defaults = {
        "id": uuid4(),
        "name": "Test Agent",
        "instructions": "Be helpful",
        "owner_id": uuid4(),
        "emoji": None,
        "description": None,
        "created_at": datetime.now(),
        "updated_at": datetime.now(),
    }
    return AgentDB(**{**defaults, **kwargs})


_UNSET = object()


def _make_mock_execute_result(*, rows=_UNSET, scalar=_UNSET, scalars_list=_UNSET):
    result = MagicMock()
    if rows is not _UNSET:
        result.all.return_value = rows
    if scalar is not _UNSET:
        result.scalar_one_or_none.return_value = scalar
    if scalars_list is not _UNSET:
        result.scalars.return_value.all.return_value = scalars_list
    return result


# ---------------------------------------------------------------------------
# create_from_config
# ---------------------------------------------------------------------------


async def test_create_from_config_orchestrates(
    service, mock_repo, mock_mcp_server_service
):
    owner_id = uuid4()
    agent = make_agent(owner_id=owner_id)
    mock_repo.create.return_value = agent
    sub = make_agent(name="Sub")
    # The subagent validations load both ends of the link, and the access
    # gate on the subagent reads its row.
    mock_repo.list_with_permissions.return_value = [(agent, None), (sub, None)]
    mock_repo.get.return_value = sub
    server_id = uuid4()
    sub_id = sub.id
    config = AgentConfig(
        name="Drafted",
        instructions="Do things",
        description="From a draft",
        mcp_servers=[AgentMCPServerConfig(mcp_server_id=server_id, tools=None)],
        subagent_ids=[sub_id],
    )

    result = await service.create_from_config(
        config, owner_id=owner_id, user_role=WorkspaceRole.admin
    )

    create_schema = mock_repo.create.call_args[0][0]
    assert isinstance(create_schema, AgentCreateDB)
    assert create_schema.owner_id == owner_id
    assert create_schema.name == "Drafted"
    assert create_schema.description == "From a draft"
    mock_mcp_server_service.set_for_agent.assert_awaited_once_with(
        agent.id, config.mcp_servers
    )
    mock_repo.create_subagent_link.assert_awaited_once_with(agent.id, sub_id)
    assert isinstance(result, AgentResponse)
    assert result.current_user_permission == "owner"


async def test_create_from_config_binding_failure_propagates(
    service, mock_repo, mock_mcp_server_service
):
    """An invalid binding aborts the whole create — the request transaction
    rolls back, so no stray agent is left behind."""
    agent = make_agent()
    mock_repo.create.return_value = agent
    mock_mcp_server_service.set_for_agent.side_effect = NotFoundError(
        "MCP server not found"
    )
    config = AgentConfig(
        name="Drafted",
        instructions="Do things",
        mcp_servers=[AgentMCPServerConfig(mcp_server_id=uuid4(), tools=None)],
    )

    with pytest.raises(NotFoundError):
        await service.create_from_config(config, owner_id=uuid4())


# ---------------------------------------------------------------------------
# get_agent
# ---------------------------------------------------------------------------


async def test_get_agent_returns_agent_read(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    result = await service.get(agent.id)

    assert isinstance(result, AgentResponse)
    assert result.id == agent.id
    assert result.name == agent.name
    assert result.mcp_servers == []
    assert result.current_user_permission is None


async def test_get_agent_raises_404_when_not_found(service, mock_repo):
    mock_repo.list_with_permissions.return_value = []

    with pytest.raises(NotFoundError) as exc_info:
        await service.get(uuid4())

    assert exc_info.value.detail == "Agent not found"


async def test_get_agent_sets_owner_permission(service, mock_repo):
    owner_id = uuid4()
    agent = make_agent(owner_id=owner_id)
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    result = await service.get(agent.id, user_id=owner_id)

    assert result.current_user_permission == "owner"


async def test_get_agent_sets_admin_permission(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    result = await service.get(agent.id, user_role=WorkspaceRole.admin)

    assert result.current_user_permission == "admin"


async def test_get_agent_includes_mcp_servers_from_bindings(service, mock_repo):
    agent = make_agent()
    server_id = uuid4()
    tools = {"search": ToolStatus.always_allow}
    binding = AgentMCPServerDB(
        id=uuid4(),
        agent_id=agent.id,
        mcp_server_id=server_id,
        tools=tools,
        created_at=datetime.now(),
        updated_at=datetime.now(),
    )
    mock_repo.list_with_permissions.return_value = [(agent, binding)]

    result = await service.get(agent.id)

    assert len(result.mcp_servers) == 1
    assert result.mcp_servers[0].mcp_server_id == server_id
    assert result.mcp_servers[0].tools == tools


async def test_get_agent_skips_null_bindings(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    result = await service.get(agent.id)

    assert result.mcp_servers == []


# ---------------------------------------------------------------------------
# list_agents
# ---------------------------------------------------------------------------


async def test_list_agents_returns_empty_when_no_agents(service, mock_repo):
    mock_repo.list_with_permissions.return_value = []

    result = await service.list()

    assert result == []


async def test_list_agents_returns_one_per_agent(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    result = await service.list()

    assert len(result) == 1
    assert result[0].id == agent.id


async def test_list_agents_deduplicates_multiple_bindings_per_agent(service, mock_repo):
    agent = make_agent()
    binding1 = AgentMCPServerDB(
        id=uuid4(),
        agent_id=agent.id,
        mcp_server_id=uuid4(),
        tools=None,
        created_at=datetime.now(),
        updated_at=datetime.now(),
    )
    binding2 = AgentMCPServerDB(
        id=uuid4(),
        agent_id=agent.id,
        mcp_server_id=uuid4(),
        tools=None,
        created_at=datetime.now(),
        updated_at=datetime.now(),
    )
    mock_repo.list_with_permissions.return_value = [
        (agent, binding1),
        (agent, binding2),
    ]

    result = await service.list(user_role=WorkspaceRole.admin)

    assert len(result) == 1
    assert len(result[0].mcp_servers) == 2


async def test_list_agents_owner_gets_owner_permission(service, mock_repo):
    owner_id = uuid4()
    agent = make_agent(owner_id=owner_id)
    mock_repo.list_with_permissions.return_value = [(agent, None, None)]

    result = await service.list(user_id=owner_id, user_role=WorkspaceRole.member)

    assert result[0].current_user_permission == "owner"


async def test_list_agents_admin_gets_admin_permission(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    result = await service.list(user_role=WorkspaceRole.admin)

    assert result[0].current_user_permission == "admin"


async def test_list_agents_granted_permission_from_row(service, mock_repo):
    agent = make_agent()
    non_owner_id = uuid4()
    mock_repo.list_with_permissions.return_value = [
        (agent, None, PermissionLevel.editor)
    ]

    result = await service.list(user_id=non_owner_id, user_role=WorkspaceRole.member)

    assert result[0].current_user_permission == "editor"


async def test_list_agents_no_permission_when_not_granted(service, mock_repo):
    agent = make_agent()
    non_owner_id = uuid4()
    mock_repo.list_with_permissions.return_value = [(agent, None, None)]

    result = await service.list(user_id=non_owner_id, user_role=WorkspaceRole.member)

    assert result[0].current_user_permission is None


async def test_list_agents_no_user_returns_agents_with_no_permission(
    service, mock_repo
):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    result = await service.list()

    assert result[0].current_user_permission is None


async def test_list_attaches_tag(service, mock_repo, mock_tag_service):
    tag_id = uuid4()
    agent = make_agent(tag_id=tag_id)
    mock_repo.list_with_permissions.return_value = [(agent, None)]
    mock_tag_service.list_by_ids.return_value = [
        TagDB(
            id=tag_id,
            name="Data",
            created_at=datetime.now(),
            updated_at=datetime.now(),
        )
    ]

    result = await service.list()

    mock_tag_service.list_by_ids.assert_awaited_once_with([tag_id])
    assert result[0].tag is not None
    assert result[0].tag.id == tag_id
    assert result[0].tag.name == "Data"


async def test_list_untagged_agents_attach_no_tag(service, mock_repo, mock_tag_service):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    result = await service.list()

    mock_tag_service.list_by_ids.assert_awaited_once_with([])
    assert result[0].tag is None


# ---------------------------------------------------------------------------
# update_agent
# ---------------------------------------------------------------------------


async def test_update_agent_patches_by_id_and_returns_the_reread_agent(
    service, mock_repo
):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    result = await service.update(
        agent.id, AgentPatch(name="Updated"), user_id=agent.owner_id
    )

    agent_id, patch = mock_repo.update_by_id.call_args[0]
    assert agent_id == agent.id
    assert isinstance(patch, AgentPatch)
    assert patch.name == "Updated"
    assert isinstance(result, AgentResponse)
    assert result.id == agent.id
    assert result.mcp_servers == []


async def test_update_agent_passes_only_set_fields(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    await service.update(agent.id, AgentPatch(name="New Name"), user_id=agent.owner_id)

    update_schema = mock_repo.update_by_id.call_args[0][1]
    assert isinstance(update_schema, AgentPatch)
    assert update_schema.model_dump(exclude_unset=True) == {"name": "New Name"}


async def test_update_agent_raises_404_when_not_found(service, mock_repo):
    mock_repo.list_with_permissions.return_value = []

    with pytest.raises(NotFoundError) as exc_info:
        await service.update(uuid4(), AgentPatch(name="X"))

    assert exc_info.value.detail == "Agent not found"
    mock_repo.update_by_id.assert_not_called()


async def test_update_agent_raises_403_when_no_permission(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    with pytest.raises(PermissionDeniedError):
        await service.update(agent.id, AgentPatch(name="X"), user_id=uuid4())

    mock_repo.update_by_id.assert_not_called()


async def test_update_agent_allows_workspace_admin(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    await service.update(
        agent.id,
        AgentPatch(name="Renamed"),
        user_id=uuid4(),
        user_role=WorkspaceRole.admin,
    )

    mock_repo.update_by_id.assert_awaited_once()


async def test_update_agent_validates_tag_exists(service, mock_repo, mock_tag_service):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]
    tag_id = uuid4()

    await service.update(agent.id, AgentPatch(tag_id=tag_id), user_id=agent.owner_id)

    mock_tag_service.get.assert_awaited_once_with(tag_id)
    mock_repo.update_by_id.assert_awaited_once()


async def test_update_agent_raises_404_for_unknown_tag(
    service, mock_repo, mock_tag_service
):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]
    mock_tag_service.get.side_effect = NotFoundError("Tag not found")

    with pytest.raises(NotFoundError) as exc_info:
        await service.update(
            agent.id, AgentPatch(tag_id=uuid4()), user_id=agent.owner_id
        )

    assert exc_info.value.detail == "Tag not found"
    mock_repo.update_by_id.assert_not_called()


async def test_update_agent_untag_skips_tag_lookup(
    service, mock_repo, mock_tag_service
):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    await service.update(agent.id, AgentPatch(tag_id=None), user_id=agent.owner_id)

    mock_tag_service.get.assert_not_called()
    update_schema = mock_repo.update_by_id.call_args[0][1]
    assert update_schema.model_dump(exclude_unset=True) == {"tag_id": None}


# ---------------------------------------------------------------------------
# set_config
# ---------------------------------------------------------------------------


def make_config(**kwargs):
    defaults = {"name": "Configured", "instructions": "Do things"}
    return AgentConfig(**{**defaults, **kwargs})


async def test_set_config_orchestrates_scalars_bindings_subagents(
    service, mock_repo, mock_mcp_server_service
):
    agent = make_agent()
    sub = make_agent(name="Sub")
    mock_repo.list_with_permissions.return_value = [(agent, None), (sub, None)]
    mock_repo.get.return_value = sub
    server_id = uuid4()
    sub_id = sub.id
    config = make_config(
        description="A description",
        mcp_servers=[
            AgentMCPServerConfig(
                mcp_server_id=server_id,
                tools={"search": ToolStatus.needs_approval},
            )
        ],
        subagent_ids=[sub_id],
    )

    result = await service.set_config(
        agent.id, config, user_id=agent.owner_id, user_role=WorkspaceRole.admin
    )

    patch_schema = mock_repo.update_by_id.call_args[0][1]
    assert isinstance(patch_schema, AgentPatch)
    assert patch_schema.name == "Configured"
    assert patch_schema.description == "A description"
    mock_mcp_server_service.set_for_agent.assert_awaited_once_with(
        agent.id, config.mcp_servers
    )
    mock_repo.set_sandbox.assert_awaited_once_with(agent.id, None)
    mock_repo.create_subagent_link.assert_awaited_once_with(agent.id, sub_id)
    assert isinstance(result, AgentResponse)


async def test_set_config_clears_unset_scalars(service, mock_repo):
    """Full replace: omitting description/emoji/color in the config clears
    them — every scalar field is explicitly written."""
    agent = make_agent(description="old", emoji="🤖")
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    await service.set_config(agent.id, make_config(), user_id=agent.owner_id)

    patch_schema = mock_repo.update_by_id.call_args[0][1]
    dumped = patch_schema.model_dump(exclude_unset=True)
    assert dumped["description"] is None
    assert dumped["emoji"] is None
    assert dumped["color"] is None
    assert "tag_id" not in dumped  # tags are outside the config document


async def test_set_config_denies_member(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [
        (agent, None, PermissionLevel.member)
    ]

    with pytest.raises(PermissionDeniedError):
        await service.set_config(agent.id, make_config(), user_id=uuid4())

    mock_repo.update_by_id.assert_not_called()


async def test_set_config_denies_without_permission(
    service, mock_repo, mock_mcp_server_service
):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    with pytest.raises(PermissionDeniedError):
        await service.set_config(agent.id, make_config(), user_id=uuid4())

    mock_mcp_server_service.set_for_agent.assert_not_called()


async def test_set_config_allows_agent_editor(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [
        (agent, None, PermissionLevel.editor)
    ]

    await service.set_config(agent.id, make_config(), user_id=uuid4())

    mock_repo.update_by_id.assert_awaited_once()


async def test_set_config_allows_workspace_admin(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    await service.set_config(
        agent.id, make_config(), user_id=uuid4(), user_role=WorkspaceRole.admin
    )

    mock_repo.update_by_id.assert_awaited_once()


async def test_set_config_passes_subagents_to_the_binding(service, mock_repo):
    """The caller's identity travels with the set: `create_subagent` gates
    each added subagent on it."""
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]
    sub_id = uuid4()
    user_id, team_id = uuid4(), uuid4()

    with patch.object(service, "set_subagents", new=AsyncMock()) as mock_set:
        await service.set_config(
            agent.id,
            make_config(subagent_ids=[sub_id]),
            user_id=user_id,
            user_role=WorkspaceRole.admin,
            user_team_id=team_id,
        )

    mock_set.assert_awaited_once_with(
        agent.id,
        [sub_id],
        user_id=user_id,
        user_role=WorkspaceRole.admin,
        user_team_id=team_id,
    )


async def test_set_config_agent_editor_can_change_subagents(service, mock_repo):
    """Subagents are gated like MCP bindings and skills: `editor` on the
    agent is enough, no workspace-admin role required."""
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [
        (agent, None, PermissionLevel.editor)
    ]
    sub_id = uuid4()
    user_id = uuid4()

    with patch.object(service, "set_subagents", new=AsyncMock()) as mock_set:
        await service.set_config(
            agent.id,
            make_config(subagent_ids=[sub_id]),
            user_id=user_id,
            user_role=WorkspaceRole.member,
        )

    mock_set.assert_awaited_once_with(
        agent.id,
        [sub_id],
        user_id=user_id,
        user_role=WorkspaceRole.member,
        user_team_id=None,
    )


async def test_set_config_passes_sandboxes_to_the_binding(
    service, mock_repo, mock_sandboxes
):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]
    sandbox_id = uuid4()
    wanted = AgentSandboxConfig(
        sandbox_id=sandbox_id, tools={"execute": ToolStatus.needs_approval}
    )

    await service.set_config(
        agent.id, make_config(sandboxes=[wanted]), user_id=agent.owner_id
    )

    mock_sandboxes.get.assert_awaited_once_with(sandbox_id)
    mock_repo.set_sandbox.assert_awaited_once_with(agent.id, wanted)


async def test_set_config_unknown_sandbox_is_404(service, mock_repo, mock_sandboxes):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]
    mock_sandboxes.get.return_value = None

    with pytest.raises(NotFoundError, match="Sandbox not found"):
        await service.set_config(
            agent.id,
            make_config(sandboxes=[AgentSandboxConfig(sandbox_id=uuid4())]),
            user_id=agent.owner_id,
        )

    mock_repo.set_sandbox.assert_not_called()


def test_agent_config_rejects_duplicate_servers():
    server_id = uuid4()
    with pytest.raises(ValueError, match="duplicate"):
        AgentConfig(
            name="X",
            instructions="Y",
            mcp_servers=[
                AgentMCPServerConfig(mcp_server_id=server_id, tools=None),
                AgentMCPServerConfig(mcp_server_id=server_id, tools=None),
            ],
        )


def test_agent_config_accepts_palette_colors():
    for color in ("#DDE8C9", "#DFA07A", "#E2B76D"):
        assert AgentConfig(name="X", instructions="Y", color=color).color == color


def test_agent_config_rejects_invalid_color():
    with pytest.raises(ValueError, match="color"):
        AgentConfig(name="X", instructions="Y", color="#123456")


# ---------------------------------------------------------------------------
# delete_agent
# ---------------------------------------------------------------------------


async def test_delete_agent_delegates_to_repository(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    await service.delete(agent.id, user_id=agent.owner_id)

    mock_repo.delete_all_subagent_links.assert_awaited_once_with(agent.id)
    mock_repo.set_archived.assert_awaited_once_with(agent.id, archived=True)


async def test_delete_agent_raises_404_when_not_found(service, mock_repo):
    mock_repo.list_with_permissions.return_value = []

    with pytest.raises(NotFoundError) as exc_info:
        await service.delete(uuid4())

    assert exc_info.value.detail == "Agent not found"
    mock_repo.set_archived.assert_not_called()


async def test_delete_agent_raises_403_for_non_owner(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    with pytest.raises(PermissionDeniedError):
        await service.delete(agent.id, user_id=uuid4())

    mock_repo.delete_all_subagent_links.assert_not_called()
    mock_repo.set_archived.assert_not_called()


async def test_delete_agent_allows_workspace_admin(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    await service.delete(agent.id, user_id=uuid4(), user_role=WorkspaceRole.admin)

    mock_repo.delete_all_subagent_links.assert_awaited_once_with(agent.id)
    mock_repo.set_archived.assert_awaited_once_with(agent.id, archived=True)


# ---------------------------------------------------------------------------
# restore
# ---------------------------------------------------------------------------


async def test_restore_agent_sets_unarchived_for_owner(service, mock_repo):
    agent = make_agent(is_archived=True)
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    await service.restore(agent.id, user_id=agent.owner_id)

    mock_repo.set_archived.assert_awaited_once_with(agent.id, archived=False)


async def test_restore_agent_allows_workspace_admin(service, mock_repo):
    agent = make_agent(is_archived=True)
    mock_repo.list_with_permissions.return_value = [(agent, None)]

    await service.restore(agent.id, user_id=uuid4(), user_role=WorkspaceRole.admin)

    mock_repo.set_archived.assert_awaited_once_with(agent.id, archived=False)


async def test_restore_agent_denied_for_editor(service, mock_repo):
    agent = make_agent(is_archived=True)
    mock_repo.list_with_permissions.return_value = [
        (agent, None, PermissionLevel.editor)
    ]

    with pytest.raises(PermissionDeniedError):
        await service.restore(agent.id, user_id=uuid4())

    mock_repo.set_archived.assert_not_called()


# ---------------------------------------------------------------------------
# delete_permanently
# ---------------------------------------------------------------------------


async def test_delete_permanently_cascades_the_agents_owned_rows(
    service, mock_repo, mock_agent_mcp_repo
):
    """Threads and checkpoints are deliberately not touched here: the route
    deletes the threads first (their FK points at the agent) and purges
    checkpoints only after its commit (P1-9, §5.5, #369). The gate is on the
    route for the same reason — see `test_router`."""
    agent = make_agent(is_archived=True)

    await service.delete_permanently(agent.id)

    mock_repo.delete_all_subagent_links.assert_awaited_once_with(agent.id)
    mock_agent_mcp_repo.delete_all_for_agent.assert_awaited_once_with(agent.id)
    mock_repo.delete_all_permissions.assert_awaited_once_with(agent.id)
    mock_repo.delete_all_teams.assert_awaited_once_with(agent.id)
    mock_repo.delete_by_id.assert_awaited_once_with(agent.id)
    mock_repo.get_access.assert_not_called()


# ---------------------------------------------------------------------------
# check_ready
# ---------------------------------------------------------------------------


def _binding(agent_id, server_id, *, tools_ok=True) -> AgentMCPServerDB:
    return AgentMCPServerDB(
        id=uuid4(),
        agent_id=agent_id,
        mcp_server_id=server_id,
        tools=({"x": ToolStatus.always_allow} if tools_ok else None),
        created_at=datetime.now(),
        updated_at=datetime.now(),
    )


def _spec(agent_id, server_ids, *, tools_ok=True) -> AgentSpec:
    return AgentSpec(
        id=agent_id,
        name="Agent",
        instructions="do things",
        description=None,
        mcp_servers=[_binding(agent_id, sid, tools_ok=tools_ok) for sid in server_ids],
        sandbox=None,
    )


def _run_spec(agent_id, server_ids, *, subagents=(), tools_ok=True) -> RunSpec:
    """A `RunSpec` as `AgentRepository.get_run_spec` would return it.

    Real dataclasses rather than duck-typed mocks: the readiness rules turn on
    `tools is None` and on parent/subagent bindings staying separate, and a mock
    would happily satisfy either reading."""
    return RunSpec(
        agent=_spec(agent_id, server_ids, tools_ok=tools_ok),
        subagents=list(subagents),
    )


async def test_check_ready_returns_ready_when_no_mcp_servers(service, mock_repo):
    agent_id = uuid4()
    mock_repo.get_run_spec.return_value = _run_spec(agent_id, [])

    result = await service.describe_readiness(agent_id, "user-id")

    assert result["ready"] is True
    assert result["status"] == "ready"
    assert result["disconnected_servers"] == []


async def test_check_ready_returns_not_configured_when_tools_is_none(
    service, mock_repo
):
    agent_id = uuid4()
    mock_repo.get_run_spec.return_value = _run_spec(agent_id, [uuid4()], tools_ok=False)

    result = await service.describe_readiness(agent_id, "user-id")

    assert result["ready"] is False
    assert result["status"] == "not_configured"


async def test_check_ready_returns_ready_when_all_servers_connected(
    service, mock_db, mock_repo
):
    agent_id, server_id = uuid4(), uuid4()
    mock_repo.get_run_spec.return_value = _run_spec(agent_id, [server_id])
    mock_db.execute.return_value = _make_mock_execute_result(
        scalars_list=[MagicMock(id=server_id)]
    )

    with patch(
        "app.agents.core.service.probe_authorization",
        new=AsyncMock(return_value={server_id: True}),
    ):
        result = await service.describe_readiness(agent_id, "user-id")

    assert result["ready"] is True
    assert result["disconnected_servers"] == []
    assert result["status"] == "ready"


async def test_check_ready_returns_not_ready_when_server_disconnected(
    service, mock_db, mock_repo
):
    agent_id, server_id = uuid4(), uuid4()
    mock_repo.get_run_spec.return_value = _run_spec(agent_id, [server_id])
    mock_db.execute.return_value = _make_mock_execute_result(
        scalars_list=[MagicMock(id=server_id)]
    )

    with patch(
        "app.agents.core.service.probe_authorization",
        new=AsyncMock(return_value={server_id: False}),
    ):
        result = await service.describe_readiness(agent_id, "user-id")

    assert result["ready"] is False
    assert str(server_id) in result["disconnected_servers"]


async def test_check_ready_disconnected_status_label(service, mock_db, mock_repo):
    agent_id, server_id = uuid4(), uuid4()
    mock_repo.get_run_spec.return_value = _run_spec(agent_id, [server_id])
    mock_db.execute.return_value = _make_mock_execute_result(
        scalars_list=[MagicMock(id=server_id)]
    )

    with patch(
        "app.agents.core.service.probe_authorization",
        new=AsyncMock(return_value={server_id: False}),
    ):
        result = await service.describe_readiness(agent_id, "user-id")

    assert result["status"] == "disconnected"


async def test_check_ready_on_a_missing_agent_reports_ready_with_no_servers(
    service, mock_repo
):
    """`get_run_spec` returns None for an unknown agent; readiness must not
    explode on the polled endpoint."""
    mock_repo.get_run_spec.return_value = None

    result = await service.describe_readiness(uuid4(), "user-id")

    assert result["ready"] is True


async def test_describe_readiness_includes_subagent_servers(
    service, mock_db, mock_repo
):
    # The bug: a subagent's unauthorized OAuth server must keep the agent "not
    # ready" — otherwise the run launches and fails mid-flight.
    parent_id, sub_id = uuid4(), uuid4()
    parent_server, sub_server = uuid4(), uuid4()
    mock_repo.get_run_spec.return_value = _run_spec(
        parent_id, [parent_server], subagents=[_spec(sub_id, [sub_server])]
    )
    mock_db.execute.return_value = _make_mock_execute_result(
        scalars_list=[MagicMock(id=parent_server), MagicMock(id=sub_server)]
    )

    with patch(
        "app.agents.core.service.probe_authorization",
        # parent authorized, subagent's server is not
        new=AsyncMock(return_value={parent_server: True, sub_server: False}),
    ):
        result = await service.describe_readiness(parent_id, "user-id")

    assert result["ready"] is False
    assert str(sub_server) in result["disconnected_servers"]
    assert str(parent_server) not in result["disconnected_servers"]


async def test_collect_run_bindings_keeps_shared_server_across_agents(
    service, mock_repo
):
    # `tools` is per binding, so a server shared by parent + subagent yields
    # BOTH bindings (not deduped) — the readiness check needs to see each one.
    parent_id, sub_id = uuid4(), uuid4()
    shared = uuid4()
    mock_repo.get_run_spec.return_value = _run_spec(
        parent_id, [shared], subagents=[_spec(sub_id, [shared])]
    )

    bindings = await service.collect_run_bindings(parent_id)

    assert [b.mcp_server_id for b in bindings] == [shared, shared]


async def test_collect_run_bindings_is_empty_for_a_missing_agent(service, mock_repo):
    mock_repo.get_run_spec.return_value = None

    assert await service.collect_run_bindings(uuid4()) == []


async def test_describe_readiness_flags_unconfigured_shared_subagent_binding(
    service, mock_repo
):
    # Parent configures server X; a subagent binds the SAME X but leaves it
    # unconfigured (tools=None). Deduping by server id would hide the None and
    # wrongly report ready — it must be not_configured.
    parent_id, sub_id = uuid4(), uuid4()
    shared = uuid4()
    mock_repo.get_run_spec.return_value = _run_spec(
        parent_id,
        [shared],
        subagents=[_spec(sub_id, [shared], tools_ok=False)],
    )

    result = await service.describe_readiness(parent_id, "user-id")

    assert result["ready"] is False
    assert result["status"] == "not_configured"


# ---------------------------------------------------------------------------
# _resolve_permission (unit tests for the private helper)
# ---------------------------------------------------------------------------


def test_resolve_permission_returns_owner_when_owner(service):
    owner_id = uuid4()

    result = service._resolve_permission(
        owner_id=owner_id,
        user_id=owner_id,
        user_role=WorkspaceRole.member,
        granted=None,
    )

    assert result is EffectivePermission.owner


def test_resolve_permission_returns_admin_when_admin_role(service):
    result = service._resolve_permission(
        owner_id=uuid4(), user_id=uuid4(), user_role=WorkspaceRole.admin, granted=None
    )

    assert result is EffectivePermission.admin


def test_resolve_permission_owner_takes_priority_over_admin(service):
    owner_id = uuid4()

    result = service._resolve_permission(
        owner_id=owner_id, user_id=owner_id, user_role=WorkspaceRole.admin, granted=None
    )

    assert result is EffectivePermission.owner


def test_resolve_permission_returns_granted_permission(service):
    result = service._resolve_permission(
        owner_id=uuid4(),
        user_id=uuid4(),
        user_role=WorkspaceRole.member,
        granted=PermissionLevel.editor,
    )

    assert result is EffectivePermission.editor


def test_resolve_permission_returns_none_when_no_match(service):
    result = service._resolve_permission(
        owner_id=uuid4(), user_id=uuid4(), user_role=WorkspaceRole.member, granted=None
    )

    assert result is None


def test_resolve_permission_returns_none_when_no_user(service):
    result = service._resolve_permission(
        owner_id=uuid4(), user_id=None, user_role=None, granted=None
    )

    assert result is None


def test_resolve_permission_returns_member_when_team_granted(service):
    result = service._resolve_permission(
        owner_id=uuid4(),
        user_id=uuid4(),
        user_role=WorkspaceRole.member,
        granted=None,
        team_member=True,
    )

    assert result is EffectivePermission.member


def test_resolve_permission_explicit_grant_beats_team(service):
    result = service._resolve_permission(
        owner_id=uuid4(),
        user_id=uuid4(),
        user_role=WorkspaceRole.member,
        granted=PermissionLevel.editor,
        team_member=True,
    )

    assert result is EffectivePermission.editor


def test_resolve_permission_no_team_grant_when_not_a_member(service):
    result = service._resolve_permission(
        owner_id=uuid4(),
        user_id=uuid4(),
        user_role=WorkspaceRole.member,
        granted=None,
        team_member=False,
    )

    assert result is None


# ---------------------------------------------------------------------------
# team grants through list (4-tuple rows carry the team match)
# ---------------------------------------------------------------------------


async def test_list_agents_team_member_gets_member(service, mock_repo):
    agent = make_agent()
    team_id = uuid4()
    # 4th element = matching agent↔team link's team_id
    mock_repo.list_with_permissions.return_value = [(agent, None, None, team_id)]

    result = await service.list(
        user_id=uuid4(), user_role=WorkspaceRole.member, user_team_id=team_id
    )

    assert result[0].current_user_permission == "member"


async def test_list_agents_explicit_editor_beats_team(service, mock_repo):
    agent = make_agent()
    team_id = uuid4()
    mock_repo.list_with_permissions.return_value = [
        (agent, None, PermissionLevel.editor, team_id)
    ]

    result = await service.list(
        user_id=uuid4(), user_role=WorkspaceRole.member, user_team_id=team_id
    )

    assert result[0].current_user_permission == "editor"


async def test_list_agents_no_team_match_stays_none(service, mock_repo):
    agent = make_agent()
    mock_repo.list_with_permissions.return_value = [(agent, None, None, None)]

    result = await service.list(
        user_id=uuid4(), user_role=WorkspaceRole.member, user_team_id=uuid4()
    )

    assert result[0].current_user_permission is None


# ---------------------------------------------------------------------------
# agent team bindings
# ---------------------------------------------------------------------------


async def test_get_team_ids_delegates(service, mock_repo):
    agent_id = uuid4()
    team_ids = [uuid4(), uuid4()]
    mock_repo.get_team_ids = AsyncMock(return_value=team_ids)

    result = await service.get_team_ids(agent_id)

    mock_repo.get_team_ids.assert_awaited_once_with(agent_id)
    assert result == team_ids


async def test_set_teams_delegates(service, mock_repo):
    agent_id = uuid4()
    team_ids = [uuid4()]
    mock_repo.set_teams = AsyncMock(return_value=team_ids)

    result = await service.set_teams(agent_id, team_ids)

    mock_repo.set_teams.assert_awaited_once_with(agent_id, team_ids)
    assert result == team_ids


# ---------------------------------------------------------------------------
# Subagents — a binding of the aggregate (relocated from the former
# SubagentService tests)
# ---------------------------------------------------------------------------


def make_link(supervisor_id, subagent_id):
    return AgentSubagentDB(
        id=uuid4(), supervisor_id=supervisor_id, subagent_id=subagent_id
    )


async def test_set_subagents_noop_when_set_unchanged(service, mock_repo):
    supervisor_id = uuid4()
    sub_id = uuid4()
    mock_repo.list_subagent_links.return_value = [make_link(supervisor_id, sub_id)]

    await service.set_subagents(supervisor_id, [sub_id])

    mock_repo.create_subagent_link.assert_not_called()
    mock_repo.delete_subagent_link.assert_not_called()


async def test_set_subagents_adds_and_removes(service, mock_repo):
    supervisor_id = uuid4()
    kept_id, dropped_id, added_id = uuid4(), uuid4(), uuid4()
    dropped_link = make_link(supervisor_id, dropped_id)
    mock_repo.list_subagent_links.return_value = [
        make_link(supervisor_id, kept_id),
        dropped_link,
    ]
    mock_repo.get_subagent_link.return_value = dropped_link

    user_id = uuid4()
    with patch.object(service, "create_subagent", new=AsyncMock()) as mock_create:
        await service.set_subagents(
            supervisor_id,
            [kept_id, added_id],
            user_id=user_id,
            user_role=WorkspaceRole.editor,
        )

    mock_create.assert_awaited_once_with(
        supervisor_id,
        added_id,
        user_id=user_id,
        user_role=WorkspaceRole.editor,
        user_team_id=None,
    )
    mock_repo.get_subagent_link.assert_awaited_once_with(supervisor_id, dropped_id)
    mock_repo.delete_subagent_link.assert_awaited_once_with(dropped_link)


async def test_set_subagents_runs_validations_through_create(service, mock_repo):
    """Additions go through create_subagent, so its validations still fire."""
    supervisor_id = uuid4()
    mock_repo.list_subagent_links.return_value = []

    with pytest.raises(DomainValidationError):
        await service.set_subagents(supervisor_id, [supervisor_id])


async def test_set_subagents_deduplicates_input(service, mock_repo):
    supervisor_id = uuid4()
    sub_id = uuid4()
    mock_repo.list_subagent_links.return_value = []

    with patch.object(service, "create_subagent", new=AsyncMock()) as mock_create:
        await service.set_subagents(supervisor_id, [sub_id, sub_id])

    mock_create.assert_awaited_once_with(
        supervisor_id, sub_id, user_id=None, user_role=None, user_team_id=None
    )


async def test_create_subagent_links_two_live_agents(service, mock_repo):
    supervisor, sub = make_agent(), make_agent(name="Sub")
    mock_repo.get.side_effect = lambda agent_id: {
        supervisor.id: supervisor,
        sub.id: sub,
    }.get(agent_id)
    mock_repo.list_with_permissions.return_value = [(sub, None)]
    link = make_link(supervisor.id, sub.id)
    mock_repo.create_subagent_link.return_value = link

    result = await service.create_subagent(
        supervisor.id, sub.id, user_id=uuid4(), user_role=WorkspaceRole.admin
    )

    assert result is link
    mock_repo.create_subagent_link.assert_awaited_once_with(supervisor.id, sub.id)


async def test_create_subagent_requires_member_on_the_subagent(service, mock_repo):
    """An editor of the supervisor may only delegate to an agent they can
    use themselves: a granted `member` passes, no grant at all is denied —
    and nothing is linked on denial."""
    supervisor, sub = make_agent(), make_agent(name="Sub")
    mock_repo.get.side_effect = lambda agent_id: {
        supervisor.id: supervisor,
        sub.id: sub,
    }.get(agent_id)
    user_id = uuid4()

    mock_repo.list_with_permissions.return_value = [(sub, None)]
    with pytest.raises(PermissionDeniedError, match="use this agent as a subagent"):
        await service.create_subagent(
            supervisor.id, sub.id, user_id=user_id, user_role=WorkspaceRole.editor
        )
    mock_repo.create_subagent_link.assert_not_called()

    mock_repo.list_with_permissions.return_value = [(sub, None, PermissionLevel.member)]
    await service.create_subagent(
        supervisor.id, sub.id, user_id=user_id, user_role=WorkspaceRole.editor
    )
    mock_repo.create_subagent_link.assert_awaited_once_with(supervisor.id, sub.id)


async def test_create_subagent_grants_team_members(service, mock_repo):
    """Team-derived `member` on the subagent is enough — and only for the
    team the subagent is actually bound to."""
    supervisor, sub = make_agent(), make_agent(name="Sub")
    mock_repo.get.side_effect = lambda agent_id: {
        supervisor.id: supervisor,
        sub.id: sub,
    }.get(agent_id)
    team_id = uuid4()
    mock_repo.list_with_permissions.return_value = [(sub, None, None, team_id)]

    with pytest.raises(PermissionDeniedError):
        await service.create_subagent(
            supervisor.id,
            sub.id,
            user_id=uuid4(),
            user_role=WorkspaceRole.editor,
            user_team_id=uuid4(),
        )
    mock_repo.create_subagent_link.assert_not_called()

    await service.create_subagent(
        supervisor.id,
        sub.id,
        user_id=uuid4(),
        user_role=WorkspaceRole.editor,
        user_team_id=team_id,
    )

    mock_repo.create_subagent_link.assert_awaited_once_with(supervisor.id, sub.id)


async def test_create_subagent_is_idempotent(service, mock_repo):
    supervisor, sub = make_agent(), make_agent(name="Sub")
    mock_repo.get.side_effect = lambda agent_id: {
        supervisor.id: supervisor,
        sub.id: sub,
    }.get(agent_id)
    mock_repo.list_with_permissions.return_value = [(sub, None)]
    existing = make_link(supervisor.id, sub.id)
    mock_repo.get_subagent_link.return_value = existing

    result = await service.create_subagent(
        supervisor.id, sub.id, user_id=uuid4(), user_role=WorkspaceRole.admin
    )

    assert result is existing
    mock_repo.create_subagent_link.assert_not_called()


async def test_create_subagent_rejects_archived_and_missing_agents(service, mock_repo):
    supervisor = make_agent()
    archived = make_agent(is_archived=True)
    mock_repo.get.side_effect = lambda agent_id: {
        supervisor.id: supervisor,
        archived.id: archived,
    }.get(agent_id)

    with pytest.raises(NotFoundError, match="Subagent not found"):
        await service.create_subagent(
            supervisor.id, archived.id, user_role=WorkspaceRole.admin
        )
    with pytest.raises(NotFoundError, match="Supervisor agent not found"):
        await service.create_subagent(
            uuid4(), supervisor.id, user_role=WorkspaceRole.admin
        )


async def test_create_subagent_keeps_the_graph_one_level_deep(service, mock_repo):
    supervisor, sub = make_agent(), make_agent(name="Sub")
    mock_repo.get.side_effect = lambda agent_id: {
        supervisor.id: supervisor,
        sub.id: sub,
    }.get(agent_id)

    mock_repo.list_with_permissions.return_value = [(sub, None)]

    mock_repo.has_subagents.return_value = True
    with pytest.raises(DomainValidationError, match="already has subagents"):
        await service.create_subagent(
            supervisor.id, sub.id, user_role=WorkspaceRole.admin
        )

    mock_repo.has_subagents.return_value = False
    mock_repo.is_subagent.return_value = True
    with pytest.raises(DomainValidationError, match="already used as a subagent"):
        await service.create_subagent(
            supervisor.id, sub.id, user_role=WorkspaceRole.admin
        )

    mock_repo.create_subagent_link.assert_not_called()


async def test_delete_subagent_404s_on_a_missing_link(service, mock_repo):
    with pytest.raises(NotFoundError):
        await service.delete_subagent(uuid4(), uuid4())

    mock_repo.delete_subagent_link.assert_not_called()


# ---------------------------------------------------------------------------
# Sandbox-side views — what DELETE /sandboxes/{id} composes (#369)
# ---------------------------------------------------------------------------


async def test_list_for_sandbox_projects_the_delete_guard_shape(service, mock_repo):
    sandbox_id = uuid4()
    agent = make_agent(name="Python Developer", emoji="🐍", color="#00B894")
    mock_repo.list_for_sandbox.return_value = [agent]

    result = await service.list_for_sandbox(sandbox_id)

    mock_repo.list_for_sandbox.assert_awaited_once_with(sandbox_id)
    assert [(r.id, r.name, r.emoji, r.color) for r in result] == [
        (agent.id, "Python Developer", "🐍", "#00B894")
    ]
    assert not hasattr(result[0], "instructions")


async def test_detach_sandbox_drops_every_binding(service, mock_repo):
    sandbox_id = uuid4()

    await service.detach_sandbox(sandbox_id)

    mock_repo.delete_all_sandbox_bindings_for_sandbox.assert_awaited_once_with(
        sandbox_id
    )
