"""C1.2's escapes (design §6.4; contracts C1.2, C8.1's marks, C8.9): which of Reply and Chat an item carries, by which
route, and when each is enabled, written once here, so that the pages, the chats and the lifecycle cannot
drift apart on them.

Where a form offers an escape that no route carries, the escape is present and disabled (`_off`). An
item that leaves its run, answered or closed, keeps no Reply, and its Chat is its session's chat, unheld
(`closed_escapes`); back in its run, its escapes fail closed until its shaper gives it its own again
(`reopened_escapes`).
"""
import sqlite3

from agent_inbox.readers.catalog import Catalog
from agent_inbox.shape.common import named, needs_pane_escape
from agent_inbox.store import get_item




def _on(via: str) -> dict:
    return {"enabled": True, "via": via, "reason": None}


def _off() -> dict:
    """An escape the form offers and no route carries: present, disabled, `via` null (C1.2)."""
    return needs_pane_escape(None)


def session_chat_escape(listed: bool, bound: bool) -> dict:
    """The Chat of an item that is its session's chat, unheld, by C1.2's order: via `discussion` while the session's
    chat holds an active discussion binding, else via `conductor`, the gateway's direct route, while the catalog lists
    the session, else present and disabled."""
    if bound:
        return _on("discussion")
    return _on("conductor") if listed else _off()


def closed_escapes(item: dict, *, listed: bool, bound: bool) -> dict:
    """The escapes of `item` once it has left its run, answered or closed (C1.2): a chat keeps its own; any other item
    has no Reply, and its Chat, where it has one, is its session's chat, unheld (`session_chat_escape`), so that the
    history's Chat never places a held Chat on a menu or a dialog that is gone."""
    escapes = dict(item["escapes"])
    if item["chat"] is not None:
        return escapes
    escapes["reply"] = None
    if escapes["chat"] is not None:
        escapes["chat"] = session_chat_escape(listed, bound)
    return named(escapes, item["asker"], item["positron"])  # which fills its disabled Chat's reason


def reopened_escapes(item: dict) -> dict:
    """`_reopened`, each disabled escape's reason filled for the item's own session (`shape.common.named`)."""
    return named(_reopened(item), item["asker"], item["positron"])


def _reopened(item: dict) -> dict:
    """The escapes of `item` back in its run after a close gave it a closed item's (`closed_escapes`): what it had
    before the close is not kept, and the closed item's are wrong for an open question (C1.2), so they fail closed
    until its shaper gives it its own again. A chat, and an item with no Chat, keep theirs, as `closed_escapes` left
    them. A declared question's `ask:` item never has a Reply (C1.2, C8.12): its Reply stays None and its Chat is
    present and disabled, until the next tick that judges its declaration serves it as its session's chat again
    (`declared.Declared._ask_evidence`). Any other item has Reply and Chat present and disabled, which a missed
    menu's and a pane modal page's always are. The engine's next tick re-shapes a steward question and a page
    whose source still holds it open; it never re-shapes an open missed menu, whose escapes these are."""
    escapes = dict(item["escapes"])
    if item["chat"] is not None or escapes["chat"] is None:
        return escapes
    if item["id"].startswith("ask:"):
        return {**escapes, "reply": None, "chat": _off()}
    return {**escapes, "reply": _off(), "chat": _off()}


def reach(db: sqlite3.Connection, catalog: Catalog | None, session_id: str | None) -> dict:
    """What a closed item's Chat can reach, `{"listed", "bound"}`: whether the catalog lists the session, and whether
    the session's stored chat, `chat:<session_id>`, goes by its discussion binding. Both false for no session or no
    catalog, so that the Chat fails closed."""
    if session_id is None or catalog is None:
        return {"listed": False, "bound": False}
    chat = (get_item(db, f"chat:{session_id}") or {}).get("chat") or {}
    return {"listed": catalog.session(session_id) is not None,
            "bound": chat.get("route") == "discussion" and chat.get("binding") is not None}


def route_escape(route: str) -> dict:
    """The Chat of a `chat:` item whose `chat.route` is `route`: enabled by its discussion or by the direct route
    (`conductor`), and present and disabled for `pane`, which no route carries (C1.2)."""
    return _on(route) if route in ("discussion", "conductor") else _off()
