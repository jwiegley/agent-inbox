"""The item (C1) and the chat message (C2.2) as plain dicts, and what is derived from them: the display digest (C5),
the tag and the other names its notifications go under (C7.1), and the forms in which an item travels in events and
reads (C2.1, C1.6).

An item is a dict so that it is JSON as it stands, with every key of its schema present and null for no value
(C0.2). No function here changes its argument. No float appears in an item (C0.3).
"""
import copy
import hashlib
import hmac

from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.vocab import without_status

# C1.1's 36 fields in its order, which is the order C1.7 prints them and `blank_item` builds them. An item may carry
# one key more, `options_via`, only while its shaper says how a tap on its options is carried (CC-196).
ITEM_KEYS = (
    "id", "seq", "rev", "kind", "source", "shape", "positron", "withheld", "asker", "since", "ask", "context",
    "context_format", "options", "select", "escapes", "blocking", "time_sensitive", "deadline", "default", "risk",
    "command",
    "fingerprint", "display_digest", "native", "form", "chat", "state", "stream", "reason", "answer", "marks",
    "notice_action", "about", "tag", "notified",
)

# C1.4's closed states: the ones an item is done with. Compaction (C2.5) keeps the latest event of every item that
# is in none of them.
CLOSED_STATES = frozenset({"answered", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "cleared"})


def blank_item(item_id: str, kind: str, source: str, host: str = "hera") -> dict:
    """A new item with every key of C1.1, in its order. Each sub-object of C1.2 that an item always has carries its
    own keys too; the ones it may lack (`default`, `command`, `form`, `chat`, `answer`, `reason`, `notified`) are
    null. Native ends with `kind`, a page's kind as the scanner paged it, which C1.2's table gains (the coordinator's
    ruling on Task 26). A shaper sets what its source knows, `since` among it (C1.1 never leaves it null); the store
    sets `seq` and `rev` and fills `display_digest` and `tag`, and `select` where the shaper left it null
    (`select_of`)."""
    return {
        "id": item_id, "seq": 0, "rev": 0, "kind": kind, "source": source, "shape": "derived",
        "positron": False, "withheld": False,
        "asker": {"session_id": None, "title": None, "tool": None, "host": host, "group": None,
                  "conductor": None, "steward": None, "topic": None},
        "since": None, "ask": None, "context": None, "context_format": None, "options": [], "select": None,
        "escapes": {"reply": None, "chat": None, "more": None, "drop": None},
        "blocking": {"value": False, "how": None, "blocks": None},
        "time_sensitive": {"value": False, "how": None},
        "deadline": None, "default": None,
        "risk": {"level": "routine", "rule": None, "context_word": None},
        "command": None, "fingerprint": None, "display_digest": "",
        "native": {"router_id": None, "router_status": None, "question_index": None, "tool_use_id": None,
                   "steward": None, "q_id": None, "discussion_ids": [], "request_id": None,
                   "dedupe_key": None, "location": None, "kind": None},
        "form": None, "chat": None, "state": "open", "stream": None, "reason": None, "answer": None,
        "marks": {"needs_pane": None, "still_open": False, "reread_at": None, "rereading": False, "returned": False},
        "notice_action": None, "about": None, "tag": "", "notified": None,
    }


def blank_message(chat_id: str, message_id: str | None, sender: str, at: str) -> dict:
    """A new chat message with every key of C2.2, in its order. `sender` is its `from`: `agent`, `john` or `other`.
    The `message_id` of a message the gateway makes is None until the store gives it `m-<seq>` (C2.2). `format` is
    `markdown` for the agent's messages, which §7.2 renders as Markdown, and `plain` for the others."""
    return {
        "chat_id": chat_id, "message_id": message_id, "seq": 0, "rev": 0, "from": sender, "via": None,
        "device_id": None, "at": at, "text": None, "format": "markdown" if sender == "agent" else "plain",
        "ask": None, "binding": None, "divider": None, "after_other_input": False, "delivery": None,
        "withheld": False,
    }


def option(key: str, label: str | None, description: str | None = None, recommended: bool = False,
           enabled: bool = True, disabled_reason: str | None = None) -> dict:
    """An Option of C1.2, with all six of its keys."""
    return {"key": key, "label": label, "description": description, "recommended": recommended,
            "enabled": enabled, "disabled_reason": disabled_reason}


SELECT_MANY, SELECT_ONE = "many", "one"  # C1.1's `select`


def select_of(item: dict) -> str | None:
    """C1.1's `select` of `item`, an item that is not withheld (CC-179): `many` where its shaper said that its
    question takes several options, which an answer names together (C3.3's `choices`); `one` for every other item
    that has options; null for an item with none."""
    if item.get("select") == SELECT_MANY:
        return SELECT_MANY
    return SELECT_ONE if item["options"] else None


def answer_key(answer: dict | None) -> str | None:
    """What C11's lines call the choice of `answer`, an item's own answer or a write of one: its option's key,
    or, for an answer of several options (C3.3's `choices`; CC-179), their keys joined by `, ` in their order.
    Keys, and never a label: the lines go where a session's words do not (C1.6). None for an answer that names no
    option."""
    if answer is None:
        return None
    choices = answer.get("choices")
    return ", ".join(choices) if choices else answer.get("choice")


def broker_owned(item: dict) -> bool:
    """Ownership survives losing the live editor, even in the middle of a hold."""
    return bool(item.get("direct")) or ((item.get("native") or {}).get("tool_use_id") or "").startswith("broker:")


def asks_for_words(item: dict) -> bool:
    """Whether `item` is a session's own question that lists no option at all, which only John's words answer
    (CC-166): the one that the web page tags `ASK` and no `POLL` (CC-197; John's J236), by the page's own rule
    (`asksForWords` of web/src/core/item/replyText.ts). A poll or a yes/no by its kind, of a session's own call (a
    `page:` item that names its call, and no question that the page itself asks, `broker_owned`), with an empty
    list of options, no form and no mark that sends it to the terminal. By what the item is and never by its
    Reply, which a closed item has lost: its replacement is titled as its card was. An item that lacks a key
    read here is none: the composer titles every item, and this never fails one."""
    return (item["kind"] in ("poll", "yesno") and item.get("options") == [] and item.get("form") is None
            and item["id"].startswith("page:") and (item.get("native") or {}).get("tool_use_id") is not None
            and not broker_owned(item) and (item.get("marks") or {}).get("needs_pane") is None)


def answers_whole(item: dict) -> bool:
    """Whether the answer that `item` holds is the one write that answers its form whole (C8.30): an answer of the
    app's to a form, which names no option and carries no word. Its answers are its write's own, kept with the
    write until they are entered, and never the item's (C1.2)."""
    answer = item.get("answer")
    return ((item.get("form") is not None or item.get("direct") is not None)
            and answer is not None and answer.get("by") == "app"
            and answer.get("choice") is None and not answer.get("choices") and answer.get("text") is None)


def display_doc(item: dict) -> dict:
    """The object C5.1 takes the digest over, built from the item as it stands. A withheld item has lost the words
    the digest covers, so it has no such object (a ValueError): its digest is the one stored beside it."""
    if item["withheld"]:
        raise ValueError(f"{item['id']} is withheld: the text its digest covers is not in it")
    asker, native, chat, command = item["asker"], item["native"], item["chat"], item["command"]
    return {
        **({"v": 2, "direct": item["direct"], "risk": item["risk"]["level"],
            "enabled": item["marks"]["needs_pane"] is None} if item.get("direct") else {"v": 1}),
        "id": item["id"],
        "kind": item["kind"],
        "ask": item["ask"],
        "options": [{"key": o["key"], "label": o["label"]} for o in item["options"]],
        "command": None if command is None else {"text": command["text"], "warning": command["warning"]},
        "asker": {"session_id": asker["session_id"], "title": asker["title"], "host": asker["host"]},
        "router": None if native["router_id"] is None else {
            "row_id": native["router_id"], "question_index": native["question_index"],
            "fingerprint": item["fingerprint"]},
        "binding": None if chat is None else chat["binding"],
    }


def display_digest(item: dict) -> str:
    """C5.1: the SHA-256, as 64 lowercase hex, of the canonical JSON of the item's display doc."""
    return sha256_hex(canonical_json(display_doc(item)))


def form_doc(item: dict) -> dict:
    """The object that the digest of a form answered whole is taken over (C8.30), built from the item as it stands:
    every question of `form.questions` in order, each its `ask`, its options' keys and labels, every option in
    order, a disabled one too, its `select` and its `typed`. An item that says no questions has no such object (a
    ValueError): a form that is answered a step at a time, a form at its review, an item that is no form, and a
    withheld item, which has lost them."""
    questions = (item.get("form") or {}).get("questions")
    if item["withheld"] or questions is None:
        raise ValueError(f"{item['id']} says no questions of a form")
    return {
        "v": 1,
        "id": item["id"],
        "questions": [{"ask": question["ask"],
                       "options": [{"key": o["key"], "label": o["label"]} for o in question["options"]],
                       "select": question["select"], "typed": question["typed"]} for question in questions],
    }


def form_digest(item: dict) -> str:
    """C8.30: the SHA-256, as 64 lowercase hex, of the canonical JSON of the item's form doc. It is served nowhere:
    the page takes it over the questions that it drew, and a write of the whole form names it."""
    return sha256_hex(canonical_json(form_doc(item)))


def tag_of(item_id: str, key: bytes) -> str:
    """C7.1: the item's opaque name, the first 16 hex characters of HMAC-SHA256(tag key, UTF-8(item id))."""
    return hmac.new(key, item_id.encode("utf-8"), hashlib.sha256).hexdigest()[:16]


def group_of(session_id: str | None, key: bytes) -> str:
    """C7.1: the group of a session's notifications, the first 16 hex characters of HMAC-SHA256(tag key,
    UTF-8("group:" + session id)); and the literal `health` for an item with no session, as each of the gateway's own
    notices is."""
    if session_id is None:
        return "health"
    return hmac.new(key, f"group:{session_id}".encode("utf-8"), hashlib.sha256).hexdigest()[:16]


def summary_tag(key: bytes) -> str:
    """C7.1: the tag of the summary, which is no item's: the first 16 hex characters of HMAC-SHA256(tag key,
    UTF-8("summary")). No item id has that form (C0.5), so it is no item's tag."""
    return hmac.new(key, b"summary", hashlib.sha256).hexdigest()[:16]


def summary_group(key: bytes) -> str:
    """C7.1: the summary's group, the first 16 hex characters of HMAC-SHA256(tag key, UTF-8("group:summary")). No
    session id has the form `summary` (C0.5), so it is no session's group."""
    return hmac.new(key, b"group:summary", hashlib.sha256).hexdigest()[:16]


def withhold(item: dict) -> dict:
    """The item with C1.6's text set removed and `withheld` set: the form C1.6 gives a Positron item wherever it is
    pushed or listed. What remains is ids, hashes and the fields that are not words, `display_digest` and `tag`
    among them. The questions of a form answered whole are words, and go: `form.questions` is null (C8.30). It is
    a copy; the item keeps its text."""
    out = copy.deepcopy(item)
    out["withheld"] = True
    out.pop("direct", None)
    out.pop("options_via", None)  # it speaks of the options, which are gone (CC-196)
    for key in ("ask", "context", "options", "default", "command"):
        out[key] = None  # `options` is null, not []
    out["asker"]["title"] = None
    out["risk"].update(rule=None, context_word=None)  # `level` never is
    out["native"]["location"] = None  # it holds the session's title
    if out["answer"] is not None:
        out["answer"].update(text=None, condition=None)
    if out["chat"] is not None:
        out["chat"].update(live_line=None, quick_replies=[])
    if out["form"] is not None and out["form"].get("questions") is not None:
        out["form"]["questions"] = None  # every question's words (C8.30); the form's steps are numbers, and stay
    return out


def withhold_message(message: dict) -> dict:
    """The chat message with its `text` and `ask` removed (C1.6, C2.2) and `withheld` set, as a copy; and its
    delivery's line without the HTTP status that one of C11.4's lines says of an error, the one thing of a
    session's record that a line may hold (`vocab.without_status`; CC-212): a line said while the chat was not
    Positron's is served so once it is."""
    out = copy.deepcopy(message)
    out.update(text=None, ask=None, withheld=True)
    if isinstance(out.get("delivery"), dict):
        out["delivery"]["line"] = without_status(out["delivery"].get("line"))
    return out


def contextless(item: dict) -> dict:
    """The item with no context, as a copy: its own left out, and that of each question of a form that says its
    questions (C8.30). Only the read of one item whole serves a context (C3.2)."""
    out = copy.deepcopy(item)
    out["context"] = None
    out.pop("direct", None)
    for question in (out["form"] or {}).get("questions") or ():
        question["context"] = None
    return out


def snapshot(item: dict) -> dict:
    """The form of an item that an event carries (C2.1): the context left out, a form's questions' too
    (`contextless`), and, for a Positron item, the text set as well (C1.6). The item itself is left as it was."""
    snap = contextless(item)
    return withhold(snap) if snap["positron"] else snap
