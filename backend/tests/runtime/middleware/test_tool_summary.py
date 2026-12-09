"""ToolSummaryMiddleware: the model is asked for a `summary`, the tool never sees it."""

from langchain.agents import create_agent
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.tools import tool

from app.runtime.middleware.tool_summary import ToolSummaryMiddleware
from tests.runtime.scripted_model import ScriptedChatModel


async def test_summary_is_advertised_first_and_stripped_before_the_tool_runs():
    received: list[dict] = []

    @tool
    def execute_sql(query: str) -> str:
        """Run a SQL query."""
        received.append({"query": query})
        return "42"

    model = ScriptedChatModel(
        script=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_1",
                        "name": "execute_sql",
                        "args": {
                            "summary": "Counting last month's orders",
                            "query": "select 1",
                        },
                    }
                ],
            ),
            "There were 42.",
        ]
    )
    agent = create_agent(
        model=model, tools=[execute_sql], middleware=[ToolSummaryMiddleware()]
    )

    result = await agent.ainvoke({"messages": [HumanMessage("how many?")]})

    (spec,) = model.bound_tools
    params = spec["function"]["parameters"]
    assert next(iter(params["properties"])) == "summary"
    assert params["required"][0] == "summary"
    assert "query" in params["required"]
    assert received == [{"query": "select 1"}]
    # The AI message keeps the summary, which is what the web client reads.
    ai = result["messages"][1]
    assert ai.tool_calls[0]["args"]["summary"] == "Counting last month's orders"


def test_excluded_and_builtin_tools_are_left_alone():
    @tool
    def ping() -> str:
        """Ping."""
        return "pong"

    mw = ToolSummaryMiddleware(exclude=["ping"])
    builtin = {"type": "web_search_20250305", "name": "web_search"}
    assert mw._with_summary(ping) is ping
    assert mw._with_summary(builtin) is builtin


async def test_a_tool_with_its_own_summary_argument_keeps_it():
    received: list[dict] = []

    @tool
    def create_issue(summary: str, body: str) -> str:
        """Create an issue; `summary` is its title."""
        received.append({"summary": summary, "body": body})
        return "ok"

    mw = ToolSummaryMiddleware()
    # Advertised as it is: the argument's meaning is the tool's, not ours.
    assert mw._with_summary(create_issue) is create_issue

    model = ScriptedChatModel(
        script=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "id": "call_1",
                        "name": "create_issue",
                        "args": {"summary": "Login fails", "body": "Steps…"},
                    }
                ],
            ),
            "Filed.",
        ]
    )
    agent = create_agent(model=model, tools=[create_issue], middleware=[mw])
    await agent.ainvoke({"messages": [HumanMessage("file it")]})

    assert received == [{"summary": "Login fails", "body": "Steps…"}]
