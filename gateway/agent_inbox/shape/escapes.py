"""C1.2's escapes (design §6.4; contracts C1.2, C8.1's marks, C8.9): which of Reply and Chat an item carries, by which
route, and when each is enabled, written once here, so that the cards, the pages, the chats and the lifecycle cannot
drift apart on them.

A card's escapes come from the approved copy's capabilities (`copycaps.Capabilities`, C8.9) and the marks the router put
in its snapshot (C8.1): `escapes`, R6's keys of a menu's "Type something." and "Chat about this" rows and of a Pi goal
draft's "Continue chatting" row, and `one_time`, R8's keys of a permission dialog's one-time Yes and its No, which R8's
one-time answers serve, and its No, then chat, a capability of its own, the Chat. Each route is served only while the
card's router row is `pending`. Where a form offers an escape that no route carries, the escape is present and disabled
(`OFF`). A permission dialog's always-allow row is never served, whatever its `one_time` says (`is_always_allow`). An
item that leaves its run, answered or closed, keeps no Reply, and its Chat is its session's chat, unheld
(`closed_escapes`); back in its run, its escapes fail closed until its shaper gives it its own again
(`reopened_escapes`).
"""
import sqlite3

from agent_inbox.copycaps import NONE, Capabilities
from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import Catalog
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.common import named, needs_pane_escape
from agent_inbox.shape.risk import ESCAPES, norm_label
from agent_inbox.store import get_item

# How the row of a permission dialog that would grant a standing permission begins, as every label of J7's
# PERSISTENT_CHOICE does and as the router's own `is_always_allow` reads one (C8.8). The gateway drops any option of a
# `permission` card whose label begins so, whatever `one_time` says (C1.2).
ALWAYS_ALLOW = "Yes, and don't ask again"

_TEXT, _CHAT, _CONTINUE = ESCAPES  # "Type something.", "Chat about this", "Continue chatting"
_PARSED_ONLY = ("pi", "codex")  # the tools whose cards rest on the router's own parse: no Claude menu among them


def _on(via: str) -> dict:
    return {"enabled": True, "via": via, "reason": None}


def _off() -> dict:
    """An escape the form offers and no route carries: present, disabled, `via` null (C1.2)."""
    return needs_pane_escape(None)


def _escapes(reply: dict | None, chat: dict | None) -> dict:
    return {"reply": reply, "chat": chat, "more": None, "drop": None}


def is_always_allow(label: str) -> bool:
    """Whether `label` is a permission dialog's always-allow row, by the router's own rule (C1.2, C8.8): normalized
    as C8.2 normalizes a label, it begins `Yes, and don't ask again`, in either of two readings, as it stands, which
    is the router's, or sanitized first, as a card's label is served. The check is the backstop for a snapshot whose
    marks are wrong, so it catches whatever the router's guard catches: a label with other words after those, one
    wrapped over two lines, one that differs only by a code point that the sanitizer removes, and one whose words a
    control character parts that the normalization takes as white space and the sanitizer removes (U+000B, U+000C,
    U+001C to U+001F, U+0085)."""
    return any(norm_label(read).startswith(ALWAYS_ALLOW) for read in (label, sanitize(label)))


def always_allow_keys(snapshot: dict) -> list[str]:
    """The keys of the snapshot's options whose label is an always-allow row's (`is_always_allow`), in the options'
    order."""
    return [key for key, label in snapshot["options"].items() if is_always_allow(label)]


def _one_time(snapshot: dict) -> tuple[str, str] | None:
    """R8's marks, `(yes, no)`, when they are two different keys of the snapshot's options, neither an always-allow
    row; None for anything else, which carries no route."""
    marks = snapshot.get("one_time")
    if not isinstance(marks, dict):
        return None
    yes, no = marks.get("yes"), marks.get("no")
    if not (isinstance(yes, str) and isinstance(no, str) and yes != no and {yes, no} <= snapshot["options"].keys()):
        return None
    return None if {yes, no} & set(always_allow_keys(snapshot)) else (yes, no)


def _marked(snapshot: dict, which: str, label_is) -> bool:
    """Whether R6's mark `which` of the snapshot names one of its options whose label, sanitized and normalized as
    C8.2 normalizes a label, `label_is` accepts; a mark on any other row carries no route."""
    marks = snapshot.get("escapes")
    key = marks.get(which) if isinstance(marks, dict) else None
    label = snapshot["options"].get(key) if isinstance(key, str) else None
    return isinstance(label, str) and label_is(norm_label(sanitize(label)))


def permission_options(row_id: str, snapshot: dict, real: list[tuple[str, str]], caps: Capabilities
                       ) -> tuple[list[tuple[str, str]], bool]:
    """A permission card's options as (key, label as stored), and whether it needs the pane. An always-allow row is
    dropped whatever `one_time` says, logged as `router.bug`, and the card needs the pane. Else with R8 and the
    snapshot's one-time marks, only the one-time Yes and the No, in that order; else `real` as it is, needing the
    pane (C1.2, C8.8)."""
    dropped = always_allow_keys(snapshot)
    if dropped:
        log_event("router.bug", question=row_id, reason="always_allow")
        return [(key, label) for key, label in real if key not in dropped], True
    marks = _one_time(snapshot) if caps.r1 and caps.r8 else None
    if marks is None:
        return real, True
    return [(key, snapshot["options"][key]) for key in marks], False


def session_chat_escape(listed: bool, bound: bool) -> dict:
    """The Chat of an item that is its session's chat, unheld, by C1.2's order: via `discussion` while the session's
    chat holds an active discussion binding, else via `conductor`, the gateway's direct route, while the catalog lists
    the session, else present and disabled."""
    if bound:
        return _on("discussion")
    return _on("conductor") if listed else _off()


def card_escapes(source: str, snapshot: dict, *, joined: bool, multi_select: bool, tool: str | None, listed: bool,
                 bound: bool, caps: Capabilities, row_pending: bool) -> dict:
    """A router card's escapes (C1.2). `joined` says that a Claude menu's transcript join holds (§4.9); `multi_select`
    that its join was refused as multi-select; `tool` is the snapshot's; `listed` and `bound` say whether the catalog
    lists the card's session and whether that session's chat is bound; `row_pending` whether its router row is
    `pending`.

    - A prose yes/no: no Reply, its text goes by Chat, the session's chat (`session_chat_escape`).
    - A permission dialog: no Reply; Chat via `no-then-chat` with R8, the copy's `no-then-chat` op
      (`no_then_chat`), its one-time marks and its row pending, unless it shows an always-allow row; else Chat
      disabled.
    - A Claude menu, a form's tab included, joined and not multi-select: Reply via `router-text` where the snapshot
      marks its "Type something." row, Chat via `router-chat` where it marks "Chat about this", each with R6 and the row
      pending. A Pi goal draft: Chat via `router-chat` where it marks its "Continue chatting" row, with R6 and the row
      pending. Every other escape of a menu, a review or a goal draft is disabled."""
    if source == "prose-yesno":
        return _escapes(None, session_chat_escape(listed, bound))
    if source == "permission":
        routed = (caps.r1 and caps.r8 and caps.no_then_chat and row_pending and not always_allow_keys(snapshot)
                  and _one_time(snapshot) is not None)
        return _escapes(None, _on("no-then-chat") if routed else _off())
    r6 = caps.r1 and caps.r6 and row_pending
    if source == "menu" and tool not in _PARSED_ONLY and joined and not multi_select and r6:
        text = _marked(snapshot, "text", lambda label: label == _TEXT)
        chat = _marked(snapshot, "chat", lambda label: label.startswith(_CHAT))
        return _escapes(_on("router-text") if text else _off(), _on("router-chat") if chat else _off())
    if source == "goal-draft" and r6 and _marked(snapshot, "chat", lambda label: label.startswith(_CONTINUE)):
        return _escapes(_off(), _on("router-chat"))
    return _escapes(_off(), _off())


def closed_escapes(item: dict, *, listed: bool, bound: bool) -> dict:
    """The escapes of `item` once it has left its run, answered or closed (C1.2): a chat keeps its own; any other item
    has no Reply, and its Chat, where it has one, is its session's chat, unheld (`session_chat_escape`), so that the
    history's Chat never places a held Chat on a menu or a dialog that is gone."""
    escapes = dict(item["escapes"])
    if item["chat"] is not None:
        return escapes
    return named(_closed(escapes, listed, bound), item["asker"], item["positron"])


def _closed(escapes: dict, listed: bool, bound: bool) -> dict:
    """`closed_escapes` for an item that is no chat, its disabled Chat's reason still to be filled (`named`)."""
    escapes["reply"] = None
    if escapes["chat"] is not None:
        escapes["chat"] = session_chat_escape(listed, bound)
    return escapes


def reopened_escapes(item: dict) -> dict:
    """`_reopened`, each disabled escape's reason filled for the item's own session (`shape.common.named`)."""
    return named(_reopened(item), item["asker"], item["positron"])


def _reopened(item: dict) -> dict:
    """The escapes of `item` back in its run after a close gave it a closed item's (`closed_escapes`): what it had
    before the close is not kept, and the closed item's are wrong for an open question (C1.2), so they fail closed
    until its shaper gives it its own again. A chat, and an item with no Chat, keep theirs, as `closed_escapes` left
    them. A router card takes its form's escapes with no route to carry them, `card_escapes` with no capability, no join
    and its row not pending: no Reply for a permission dialog or a prose yes/no, else Reply and Chat present and
    disabled. A declared question's `ask:` item never has a Reply (C1.2, C8.12): its Reply stays None and its Chat is
    present and disabled, until the next tick that judges its declaration serves it as its session's chat again
    (`declared.Declared._ask_evidence`). Any other item has Reply and Chat present and disabled, which a missed
    menu's and a pane modal page's always are. The engine's next tick re-shapes a card, a steward question and a page
    whose source still holds it open; it never re-shapes an open missed menu, whose escapes these are."""
    escapes = dict(item["escapes"])
    if item["chat"] is not None or escapes["chat"] is None:
        return escapes
    if item["id"].startswith("ask:"):
        return {**escapes, "reply": None, "chat": _off()}
    if item["id"].startswith("qna:"):
        shaped = card_escapes(item["source"], {"options": {}}, joined=False, multi_select=False, tool=None,
                              listed=False, bound=False, caps=NONE, row_pending=False)
        return {**escapes, "reply": shaped["reply"], "chat": shaped["chat"]}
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
