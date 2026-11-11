"""What the shapers share (design §4.2, §6.4, §7.1; contracts C1.2): the asker block of an item, C1.2's chat object, and
the escape that an item which only the pane can answer shows disabled. Each is written once, here, and the router
cards, the chats, the pages and the steward questions import it (the coordinator's ruling on Tasks 22 and 23), so that
the shapers cannot drift apart on any of them.
"""
from agent_inbox.ids import SESSION_ID
from agent_inbox.readers.catalog import Session
from agent_inbox.sanitize import sanitize
from agent_inbox.vocab import NEEDS_PANE_FOR_NOW

_TOOLS = ("claude", "codex", "pi")  # C1.2's asker tools


def asker_block(session: Session | None, location: str | None = None, identity: dict | None = None) -> dict:
    """The fields of C1.2's asker that say whose an item is, to update the item's `asker` with; its host stays the
    item's own. From the catalog's row of the session when there is one: its id, its title, its tool, its group and its
    conductor, each text of them sanitized, as every served string is (M34 of the whole-branch review); the Positron
    rule reads the row's own group (`is_positron`). Else from the identity that the item's source recorded (C8.1, C8.3):
    the session it names, where that is a C0.5 id; the rest of `location`, which the caller has sanitized, as the title;
    and the tool it names, Claude's when it names none or names it with no text, since the router and the director name
    a tool only for Pi and Codex. A tool outside C1.2's three is served as null, from the row as from the identity,
    since the app sends an item with a value it does not know to the pane (the coordinator's ruling on Task 25c). With
    no row and no identity nothing names the asker: `{}`."""
    if session is not None:
        return {"session_id": session.id, "title": _served(session.title),
                "tool": session.tool if session.tool in _TOOLS else None, "group": _served(session.group),
                "conductor": _served(session.conductor_name)}
    if identity is None:
        return {}
    session_id, tool = identity.get("session"), identity.get("tool")
    named = tool if isinstance(tool, str) and tool else "claude"
    return {"session_id": session_id if isinstance(session_id, str) and SESSION_ID.fullmatch(session_id) else None,
            "title": (location or "").partition("/")[2] or None, "tool": named if named in _TOOLS else None}


def _served(text: str | None) -> str | None:
    """A text of agent-deck's row as it is served, sanitized (§12.2 item 2, C0.4); None for none."""
    return None if text is None else sanitize(text)


def chat_block(session_id: str, route: str, *, binding: str | None, turn: str, live_line: str | None,
               quick_replies: list[str], last_agent_at: str | None) -> dict:
    """C1.2's chat object, in its order. `parked` is always false here: whether a chat is done for now is the
    lifecycle's to keep, never a source's to say (Task 24), and `merge` never takes it from a shaper (Task 25)."""
    return {"session_id": session_id, "route": route, "binding": binding, "turn": turn, "parked": False,
            "live_line": live_line, "quick_replies": quick_replies, "last_agent_at": last_agent_at}


def needs_pane_escape(via: str | None) -> dict:
    """An escape by `via` that is shown and disabled, since the pane is the only way in for now (C1.2, C1.7)."""
    return {"enabled": False, "via": via, "reason": NEEDS_PANE_FOR_NOW}
