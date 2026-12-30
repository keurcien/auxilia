"""Block Kit builders for Slack tool messages."""

import re
from collections.abc import Collection, Mapping, Sequence
from typing import Any

from app.integrations.slack.tool_names import (
    humanize_tool_name,
    split_tool_name,
    tool_summary,
)


def _quote_lines(lines: list[str]) -> str:
    """Join entries as a Slack blockquote, prefixing *every physical line*.

    An entry may itself span several lines (a multi-line value like formatted
    SQL, or an already-quoted nested block), so we split on newlines before
    prefixing — otherwise the quote bar drops off after the first line.
    """
    return "\n".join(f"> {physical}" for line in lines for physical in line.split("\n"))


_MAX_CONNECT_NAMES_CHARS = 1500


def escape_mrkdwn(text: str) -> str:
    """Slack mrkdwn control characters, so a name renders as typed."""
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _format_tool_input(obj: Any, indent: int = 0) -> str:
    """Convert a JSON-compatible object into a clean YAML-like string."""

    if obj is None:
        return "  " * indent + "~"

    if isinstance(obj, bool):
        return "  " * indent + ("true" if obj else "false")

    if isinstance(obj, (int, float)):
        return "  " * indent + str(obj)

    if isinstance(obj, str):
        return "  " * indent + obj

    if isinstance(obj, list):
        if not obj:
            return "  " * indent + "[]"
        lines = []
        for item in obj:
            if isinstance(item, dict):
                # Nested object inside list
                inner = _format_tool_input(item, indent + 2).lstrip()
                lines.append("  " * indent + "- " + inner)
            else:
                lines.append("  " * indent + "- " + str(item))

        return _quote_lines(lines)

    if isinstance(obj, dict):
        if not obj:
            return "  " * indent + "{}"
        lines = []
        for key, value in obj.items():
            if isinstance(value, (dict, list)) and value:
                lines.append("  " * indent + "*" + key + "*:")
                lines.append(_format_tool_input(value, indent + 1))
            else:
                val_str = _format_tool_input(value, 0).strip()
                lines.append("  " * indent + "*" + key + "*: " + val_str)
        return _quote_lines(lines)

    return "  " * indent + str(obj)


def build_connect_prompt_blocks(
    connect_url: str, servers: Sequence[tuple[str, str]] = ()
) -> list[dict]:
    """Blocks telling the user to (re)connect the agent's MCP servers. Used by
    the pre-enqueue gates (handlers) and by the delivery consumer when the
    worker's OAuth pre-flight refused an already-enqueued run.

    ``servers`` is ``(name, connect link)`` for each server the user has to
    connect: one button each, opening the provider's sign-in directly. Without
    it the prompt links to the agent on auxilia (``connect_url``) instead.
    """
    if not servers:
        return [
            {
                "type": "section",
                "text": {
                    "type": "mrkdwn",
                    "text": "Agent is not configured or agent requires authentication on your behalf. Please sign in to auxilia to continue.",
                },
            },
            {
                "type": "actions",
                "elements": [
                    {
                        "type": "button",
                        "text": {"type": "plain_text", "text": "Connect on auxilia"},
                        "url": connect_url,
                        "style": "primary",
                    }
                ],
            },
        ]

    # Names are admin-entered: escaped so one cannot render as a mention or a
    # link, and cut well under the 3,000 characters a section's text may hold.
    names = ", ".join(name for name, _ in servers)
    if len(names) > _MAX_CONNECT_NAMES_CHARS:
        names = names[:_MAX_CONNECT_NAMES_CHARS].rstrip(", ") + "…"
    buttons = [
        {
            "type": "button",
            "text": {"type": "plain_text", "text": f"Connect {name}"[:75]},
            "url": url,
            **({"style": "primary"} if index == 0 else {}),
        }
        for index, (name, url) in enumerate(servers)
    ]
    return [
        {
            "type": "section",
            "text": {
                "type": "mrkdwn",
                "text": f"This agent needs access to {escape_mrkdwn(names)} on your behalf. Connect, then send your message again.",
            },
        },
        # Slack allows 25 elements in an actions block and 75 characters in a
        # button label, so the buttons go in rows of 25.
        *(
            {"type": "actions", "elements": buttons[start : start + 25]}
            for start in range(0, len(buttons), 25)
        ),
    ]


_MAX_CARD_TITLE_CHARS = 300
# The bar down the card's left edge.
_CARD_COLOR = "#c8c8c8"
APPROVAL_TITLE = "Approval needed"


def build_tool_approval_blocks(
    tool_call_id: str,
    tool_input: dict,
    interrupt_id: str | None = None,
    subagent: str | None = None,
    tool_name: str | None = None,
    server_names: Collection[str] = (),
) -> list[dict]:
    """Build the blocks of a tool approval card: a bold "Approval needed",
    what is asked, and Approve / Deny.

    What is asked is the summary the model wrote for the call, with the
    tool's name under it; the arguments are a click away in auxilia for
    whoever wants them. A call
    without a summary (a provider's built-in tool) reads "Approve the call
    to `tool`?" and shows its arguments, since the approver would otherwise
    have nothing to go on. `subagent` names the subagent that asked, when
    one did: without it a card would appear to belong to the agent the user
    is talking to.

    Post the result through `approval_card`, which gives it the bar down its
    left edge.

    The actions block carries a machine-readable ``block_id``
    (``hitl:<interrupt_id>:<tool_call_id>``) that ties the card to the
    checkpoint interrupt it answers — that id, not the card's position in the
    thread, is what the batch-resume logic keys on. `interrupt_id` is None
    only when the checkpoint didn't round-trip one; the card then falls back
    to the legacy emoji-scanned protocol.
    """
    actions_block: dict = {
        "type": "actions",
        "elements": [
            {
                "type": "button",
                "text": {"type": "plain_text", "text": "Approve"},
                "style": "primary",
                "action_id": "tool_approve",
                "value": tool_call_id,
            },
            {
                "type": "button",
                "text": {"type": "plain_text", "text": "Deny"},
                "action_id": "tool_reject",
                "value": tool_call_id,
            },
        ],
    }
    if interrupt_id is not None:
        actions_block["block_id"] = f"hitl:{interrupt_id}:{tool_call_id}"
    summary = tool_summary(tool_input)
    label = None
    if tool_name:
        server, tool = split_tool_name(tool_name, server_names)
        label = escape_mrkdwn(f"{server} › {tool}" if server else tool)
    if summary:
        asked = escape_mrkdwn(summary[:_MAX_CARD_TITLE_CHARS])
        if label:
            # The summary is the model's word for it; the tool is the fact.
            asked += f"\n`{label}`"
    elif label:
        asked = f"Approve the call to `{label}`?"
    else:
        asked = "Approve this call?"
    if subagent:
        asked += f"\n_Requested by subagent {escape_mrkdwn(subagent)}_"
    blocks: list[dict] = [
        {
            "type": "section",
            "text": {"type": "mrkdwn", "text": f"*{APPROVAL_TITLE}*\n{asked}"},
        }
    ]
    if not summary and tool_input:
        blocks.append(
            {
                "type": "section",
                "text": {"type": "mrkdwn", "text": _format_tool_input(tool_input)},
            }
        )
    return [*blocks, actions_block]


def approval_card(blocks: list[dict]) -> list[dict]:
    """`blocks` as the message's one attachment — what draws the bar down
    the card's left edge. Pass as `attachments=`."""
    return [{"color": _CARD_COLOR, "blocks": blocks}]


# Slack allows 150; the rest is kept for the decision's icon.
_MAX_CARD_SUBTITLE_CHARS = 125
_MAX_CARD_TITLE_CHARS_NATIVE = 150
# Marks, on the stand-in blocks `card_blocks` returns, the card they stand for.
NATIVE_CARD_KEY = "_card"


def build_tool_approval_card(
    tool_call_id: str,
    tool_input: dict,
    interrupt_id: str | None = None,
    subagent: str | None = None,
    tool_name: str | None = None,
    server_names: Collection[str] = (),
    server_icons: Mapping[str, str] | None = None,
    emoji: Collection[str] = (),
) -> dict | None:
    """The approval as Slack's own card block: the MCP server's logo
    (`server_icons`, name → image URL) as its icon — or, without one, the
    workspace's emoji named after the server (`emoji`, the names that
    exist), or failing that a generic icon —
    the tool (worded as the web app does) as its title, the model's summary
    of the call as its subtitle, and Deny / Approve on its right.

    None when the card cannot say enough or be told apart — a call without
    a summary (its arguments do not fit a card's 150-character subtitle), or an
    interrupt without an id; `build_tool_approval_blocks` covers those, and
    a workspace where Slack refuses the block.

    The card's ``block_id`` is the same ``hitl:<interrupt_id>:<tool_call_id>``
    an actions block would carry (see `card_blocks`).
    """
    summary = tool_summary(tool_input)
    if not summary or interrupt_id is None:
        return None
    if len(summary) > _MAX_CARD_SUBTITLE_CHARS:
        summary = summary[: _MAX_CARD_SUBTITLE_CHARS - 1].rstrip() + "…"
    server, tool = split_tool_name(tool_name or "", server_names)
    title = humanize_tool_name(tool) or APPROVAL_TITLE
    card: dict = {
        "type": "card",
        "block_id": f"hitl:{interrupt_id}:{tool_call_id}",
        "title": {
            "type": "mrkdwn",
            "text": escape_mrkdwn(title[:_MAX_CARD_TITLE_CHARS_NATIVE]),
            "verbatim": False,
        },
        "subtitle": {
            "type": "mrkdwn",
            "text": escape_mrkdwn(summary),
            "verbatim": False,
        },
        # Slack right-aligns them, the primary one furthest right.
        "actions": [
            {
                "type": "button",
                "text": {"type": "plain_text", "text": "Deny", "emoji": False},
                "action_id": "tool_reject",
                "value": tool_call_id,
            },
            {
                "type": "button",
                "text": {"type": "plain_text", "text": "Approve", "emoji": False},
                "style": "primary",
                "action_id": "tool_approve",
                "value": tool_call_id,
            },
        ],
    }
    icon_url = (server_icons or {}).get(server) if server else None
    if server and icon_url:
        # The card's icon slot, beside its title and subtitle.
        card["icon"] = {"type": "image", "image_url": icon_url, "alt_text": server}
    elif server and server_emoji_name(server) in emoji:
        # No logo, but the workspace has an emoji named after the server.
        card["title"]["text"] = with_server_emoji(card["title"]["text"], server)
    elif server:
        # Neither: one of Slack's own icons stands for "a tool".
        card["slack_icon"] = {"type": "icon", "name": GENERIC_TOOL_ICON}
    if subagent:
        card["subtext"] = {
            "type": "plain_text",
            "text": f"Requested by subagent {subagent}",
        }
    return card


GENERIC_TOOL_ICON = "code"


def server_emoji_name(server: str) -> str:
    """An MCP server's name as an emoji name: lower case, anything else an
    underscore ("Big Query" → `big_query`)."""
    return re.sub(r"[^a-z0-9_+-]+", "_", server.lower()).strip("_")


def with_server_emoji(title: str, server: str) -> str:
    """`title` behind the server as an emoji (`:big_query: …`)."""
    return f":{server_emoji_name(server)}: {title}"


# The one button of an answered card. It does nothing: Block Kit has no
# disabled button, and a card shows a decision nowhere else.
DECIDED_ACTION_ID = "tool_decided"
_PENDING_ACTION_IDS = ("tool_approve", "tool_reject")


def settle_native_card(card: dict, marker: str, decision: str) -> dict:
    """A native card once it is answered: Deny / Approve give way to one
    inert button that reads the decision ("Approved", "Denied"), and the
    decision closes its ``block_id``. The rest of the card stays as it was.

    A button, because a card right-aligns nothing else and has no line of
    its own for a status; clicking it is acknowledged and ignored."""
    label = marker.partition(" ")[2] or marker
    button: dict = {
        "type": "button",
        "text": {"type": "plain_text", "text": label[:75], "emoji": False},
        "action_id": DECIDED_ACTION_ID,
        "value": decision,
    }
    if decision == "approve":
        button["style"] = "primary"
    return {
        **card,
        "block_id": f"{card['block_id']}:{decision}",
        "actions": [button],
    }


def _as_plain_blocks(block: dict) -> dict:
    """A native approval card as the block the approval logic reads: an
    `actions` block while it has Approve / Deny, a `context` marker once
    decided — both carrying the card's ``block_id``. Anything else is
    returned as is."""
    block_id = block.get("block_id")
    if block.get("type") != "card" or not str(block_id or "").startswith("hitl:"):
        return block
    actions = block.get("actions") or []
    if any(el.get("action_id") in _PENDING_ACTION_IDS for el in actions):
        return {
            "type": "actions",
            "block_id": block_id,
            "elements": actions,
            NATIVE_CARD_KEY: block,
        }
    return {
        "type": "context",
        "block_id": block_id,
        "elements": [
            {"type": "mrkdwn", "text": (el.get("text") or {}).get("text", "")}
            for el in actions
        ],
    }


def card_blocks(message: Any) -> list[dict]:
    """The blocks of a message that may be an approval card, in one shape
    whichever way the card was posted: its own blocks, those of its
    attachments (the card with a bar down its left edge), and a native
    card block read as the plain blocks it stands for. Takes a Slack
    message dict or an interaction payload's message."""
    if isinstance(message, dict):
        blocks, attachments = message.get("blocks"), message.get("attachments")
    else:
        blocks = getattr(message, "blocks", None)
        attachments = getattr(message, "attachments", None)
    found = list(blocks or [])
    for attachment in attachments or []:
        if isinstance(attachment, dict):
            found.extend(attachment.get("blocks") or [])
    return [_as_plain_blocks(block) for block in found]
