import pytest

from app.integrations.slack.tool_names import split_tool_name


SERVERS = ["github", "git", "git_hub", "BigQuery", "Google Drive"]


@pytest.mark.parametrize(
    "tool_name,expected",
    [
        ("github_create_issue", ("github", "create_issue")),
        # The server keeps its own name, not the sanitized prefix.
        ("BigQuery_execute_sql_readonly", ("BigQuery", "execute_sql_readonly")),
        ("Google_Drive_search", ("Google Drive", "search")),
        ("git_log", ("git", "log")),
        # The longest matching server wins: not `hub_search` on "git".
        ("git_hub_search", ("git_hub", "search")),
        # Built-ins have underscores too, and no server.
        ("read_file", (None, "read_file")),
        ("write_todos", (None, "write_todos")),
        ("task", (None, "task")),
        # A server's name alone is not one of its tools.
        ("github_", (None, "github_")),
    ],
)
def test_a_name_is_split_only_on_a_real_server(tool_name, expected):
    assert split_tool_name(tool_name, SERVERS) == expected


def test_without_server_names_nothing_is_split():
    assert split_tool_name("github_create_issue", []) == (None, "github_create_issue")
