# gateway/tests/test_held_chat.py
"""Task 10 of the dialog plan: Chat from a card as a held write (C3.3 chat, CC-46): `router-chat` on a menu's "Chat
about this" row (R6) and `No, then chat` on a permission dialog's No (R8's own op), its text typed by the router or
sent after it by the direct route; the chat during the hold; the continuation that carries the session's reply; John's
No, then chat message, which keeps its delivery on the message alone, its row of `answers` the held Chat's; the reply
to that text never `after_other_input` for the dialog's own interrupt record; and the settles from the row and at a
restart.

Each test's context carries R6 and R8, the No, then chat op among them, before its cards are registered;
`menu_without_r6` and `permission_without_r8` register theirs under R1 and R2 alone. A row-settled No, then chat whose
row does not say `with typed text` is `held_uncertain`, never `held_unsent` (the coordinator's ruling on Task 8, and the
amended C3.3 and C8.8)."""
import dataclasses
import json
import sqlite3
from unittest.mock import ANY

import pytest

from agent_inbox.api import dialog
from agent_inbox.limits import TYPED_BURST  # the device's burst of typed operations (CC-146)
from agent_inbox.api.app import build_app
from agent_inbox.api.writes import _sending
from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors import router
from agent_inbox.executors.conductor import match_replies
from agent_inbox.executors.discussion import app_event, stored_message, turn_key, unfinished
from agent_inbox.health import Health
from agent_inbox.launch import LAUNCHER
from agent_inbox.lifecycle import stream_of
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.routerstore import RouterRow, RouterUnavailable
from agent_inbox.readers.run import RunResult
from agent_inbox.receipts import new_receipt
from agent_inbox.server import startup
from agent_inbox.shape.escapes import card_escapes
from agent_inbox.store import events_after, get_item, put_item, put_message, txn
from tests.fakes import FakeSources
from tests.helpers import (CTX_NOW, client_for, enrol, kept_as, make_ctx, open_ids, router_row, run,
                           set_capabilities, signed, until)

NOW = int(CTX_NOW)
WORKER = "0a1b2c3d-1794000000"  # hera's ares-pipeline, a session of no conductor's, which the fixture fleet lists
CHAT = f"chat:{WORKER}"
MID = "5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c"
OTHER_MID = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
EARLIER_MID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
MENU_QID, PERMISSION_QID = "2b3b5c56de32", "4e7a1c9b0d2f"
MENU_ID, PERMISSION_ID = f"qna:{MENU_QID}", f"qna:{PERMISSION_QID}"
PROSE_ID, MENU_WITHOUT_R6, PERMISSION_WITHOUT_R8 = "qna:0000000000a1", "qna:0000000000a2", "qna:0000000000a3"
ALL = Capabilities(True, True, True, True, True)  # R1, R2, R6, R8's one-time answers and its No, then chat
SLICE_1 = Capabilities(True, True)
MENU_SNAPSHOT = {**router_row()["snapshot"], "escapes": {"text": "3", "chat": "4"}}
PERMISSION_SNAPSHOT = {"body": "Bash command\n\n  pytest -q gateway/tests\n\nDo you want to proceed?",
                       "question": "Do you want to proceed?", "selected": 1, "command_permission": True,
                       "options": {"1": "Yes", "3": "No, and tell Claude what to do differently (esc)"},
                       "one_time": {"yes": "1", "no": "3"}, "fingerprint": "f" * 64}
ROWS = {MENU_QID: router_row(snapshot=MENU_SNAPSHOT),
        PERMISSION_QID: router_row(id=PERMISSION_QID, snapshot=PERMISSION_SNAPSHOT)}
ASK = "Which policy should be used for this evaluation?"
PERMISSION_ASK = "Do you want to proceed?"
COMMAND = "pytest -q gateway/tests"
TEXT = "Run only the fast tests: pytest -q -m 'not slow'."
SENT = {"success": True, "tagged": False, "delivery": "submitted", "submitted": True}
PENDING = {"outcome": "pending", "state": {"cursor": 1}}


def result(reply) -> RunResult:
    stdout = json.dumps(reply).encode("utf-8")
    return RunResult(0, json.loads(stdout), len(stdout), "", False)


def recorded(op, **extra):
    """R6's or R8's stdout for a write the router recorded (C8.8)."""
    return {"handled": True, "status": "recorded", "reason": None, "op": op, "replayed": False, **extra}


class Programs:
    """A stand-in for `run_json` that notes each call as `(argv, stdin)`: the launcher's `router` answers with the next
    of `router`, its `identity` with the session it is asked of, unless `identity` says otherwise, and its `transcript`
    with `snapshot` for a baseline and the next of `polls` for a poll, else a pending read; agent-deck's send answers
    with the next of `sends`, else as one typed and submitted. Any other call is a KeyError, the test's mistake."""

    def __init__(self):
        self.calls, self.router, self.polls, self.sends = [], [], [], []
        self.identity, self.snapshot = None, PENDING

    async def __call__(self, argv, *, stdin=None, timeout, env=None):
        self.calls.append((list(argv), stdin))
        if str(LAUNCHER) in argv:
            sub = argv[-1]
            if sub == "router":
                reply = self.router.pop(0)
                return reply if isinstance(reply, RunResult) else result(reply)
            if sub == "identity":
                if self.identity is not None:
                    return self.identity
                return result({"session": json.loads(stdin)["session"]["id"], "tool": "claude", "thread": "t-1"})
            if sub == "transcript":
                if json.loads(stdin)["request"]["op"] == "snapshot":
                    return self.snapshot if isinstance(self.snapshot, RunResult) else result(self.snapshot)
                return result(self.polls.pop(0) if self.polls else {"outcome": "pending", "state": {"cursor": 2}})
        if "send" in argv:
            return self.sends.pop(0) if self.sends else result(SENT)
        raise KeyError(tuple(argv))

    def launched(self, sub):
        return [json.loads(stdin) for argv, stdin in self.calls if str(LAUNCHER) in argv and argv[-1] == sub]

    def agent_deck_sends(self):
        return [(argv, stdin) for argv, stdin in self.calls if str(LAUNCHER) not in argv and "send" in argv]


def card(ctx, item_id, kind, source, snapshot, caps, *, ask, command=None):
    """A router card of `source` from the worker's session, its escapes as the shaper gives them with `caps`, its row
    pending, stored."""
    item = blank_item(item_id, kind, source)
    item.update(since=ts(NOW), ask=ask, command=command,
                options=[option(key, label) for key, label in snapshot.get("options", {}).items()])
    item["asker"].update(session_id=WORKER, title="ares-pipeline", tool="claude")
    item["native"].update(router_id=item_id.removeprefix("qna:"), router_status="pending")
    item["escapes"] = card_escapes(source, snapshot, joined=True, multi_select=False, tool="claude", listed=True,
                                   bound=False, caps=caps, row_pending=True)
    item["stream"] = stream_of(item)
    with txn(ctx.db):
        return put_item(ctx.db, item, float(NOW), ctx.tag_key)


def setup(tmp_path):
    """A context of the fixture fleet whose copy carries every capability, the menu and the permission dialog
    registered as cards, the rows the router reads at apply time, the programs answering as `Programs`; and an
    enrolled device."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    set_capabilities(ctx, ALL)
    card(ctx, MENU_ID, "poll", "menu", MENU_SNAPSHOT, ALL, ask=ASK)
    card(ctx, PERMISSION_ID, "yesno", "permission", PERMISSION_SNAPSHOT, ALL, ask=PERMISSION_ASK,
         command={"text": COMMAND, "warning": None, "clipped": False})
    ctx.rows = {qid: RouterRow(**row) for qid, row in ROWS.items()}
    ctx.read_row = lambda qid: ctx.rows.get(qid)
    ctx.programs = Programs()
    ctx.run = ctx.programs
    return ctx, enrol(ctx)


def held(text=None, as_command=False, **kw):
    return {"message_id": MID, "display_digest": None, "text": text, "as_command": as_command, "hold_ms": 3000, **kw}


def body_for(ctx, item_id, **kw):
    """`held(**kw)` bound to the item's display digest as it stands, unless `kw` names one."""
    return {**held(), "display_digest": get_item(ctx.db, item_id)["display_digest"], **kw}


def post(c, d, path, payload, scalar=1):
    return signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=d + ".sig", scalar=scalar, created=NOW)


def calls(ctx, d, *requests, tick=None, until_done=None):
    """Each of `requests`, `(path, payload)`, posted in turn, as `(status, body)`; then the holds' tick at `tick`, and
    a wait for `until_done` to hold."""
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = []
            for path, payload in requests:
                r = await post(c, d, path, payload)
                got.append((r.status, await r.json()))
            if tick is not None:
                await ctx.holds.tick(tick)
            if until_done is not None:
                await until(until_done)
            return got
    return run(go())


def chat_of(ctx, item_id, **kw):
    return (f"/v1/items/{item_id}/chat", body_for(ctx, item_id, **kw))


def msg(text="Append speed most.", mid=OTHER_MID):
    return {"message_id": mid, "text": text, "as_command": False, "confirm": None, "hold_ms": 3000}


def messages(ctx, chat_id=CHAT):
    rows = ctx.db.execute("SELECT data FROM messages WHERE chat_id = ? ORDER BY at, seq", (chat_id,))
    return [json.loads(row["data"]) for row in rows]


def agent_messages(ctx, chat_id=CHAT):
    return [message for message in messages(ctx, chat_id) if message["from"] == "agent"]


def john_message(ctx, d, mid=MID):
    return stored_message(ctx.db, turn_key(app_event(d, mid)))


def answers_receipt(ctx, d, mid=MID):
    row = ctx.db.execute("SELECT op, receipt FROM answers WHERE device_id = ? AND answer_id = ?", (d, mid)).fetchone()
    return row["op"], json.loads(row["receipt"])


def sends(ctx):
    return [dict(row) for row in ctx.db.execute("SELECT * FROM conductor_sends ORDER BY rowid")]


def continuations(ctx):
    return [row for row in sends(ctx) if row["prompt"] == ""]


def holds(ctx):
    return [dict(row) for row in ctx.db.execute("SELECT op, target, state FROM holds")]


def records(ctx, op):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq",
                                                               (op,))]


def answered(content, request, observed):
    """A completed poll whose copy took the prompt as the request `request`, the newest request that the session took
    before the prompt being `observed`."""
    return {"outcome": "completed", "content": content, "request_id": request,
            "state": {"cursor": 9, "completed": True, "observed_request_id": observed}}


# The call (C3.3).

def test_chat_on_a_menu_is_held_and_names_the_chat(tmp_path):
    ctx, d = setup(tmp_path)
    ((status, body),) = calls(ctx, d, chat_of(ctx, MENU_ID))
    assert status == 202 and body == {
        "hold_id": ANY, "due_at": ANY, "op": "chat", "target": MENU_ID, "answer_id": None, "message_id": MID,
        "replayed": False, "chat_id": CHAT,
        "receipt": {"state": "held", "code": "chat", "text": "Chat · ares-pipeline · Undo", "at": ANY}}
    item = get_item(ctx.db, MENU_ID)
    assert (item["state"], item["stream"]) == ("held", None)
    assert item["answer"] == {"answer_id": MID, "by": "app", "device_id": d, "via": None, "path": "chat",
                              "choice": "4", "choices": None, "condition": None, "text": None,
                              "given_at": ts(CTX_NOW),
                              "hold_id": body["hold_id"], "due_at": body["due_at"], "receipt": body["receipt"],
                              "decision": None}
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["reason"], chat["chat"]["turn"]) == ("done_for_now", None, None, "john")
    assert messages(ctx) == [] and holds(ctx) == [{"op": "chat", "target": MENU_ID, "state": "held"}]
    assert answers_receipt(ctx, d) == ("chat", body["receipt"])
    (record,) = records(ctx, "chat")
    assert (record["verdict"], record["message_id"], record["target"], record["chat_id"], record["hold_id"]) == (
        "accepted", MID, MENU_ID, CHAT, body["hold_id"])
    assert ctx.programs.calls == []  # nothing typed while held


def test_no_then_chat_carries_the_text_and_its_own_strip(tmp_path):
    ctx, d = setup(tmp_path)
    ((status, body),) = calls(ctx, d, chat_of(ctx, PERMISSION_ID, text="  Run only the fast tests:  pytest -q.  "))
    assert (status, body["receipt"]["text"], body["chat_id"]) == (202, "No, then chat · ares-pipeline · Undo", CHAT)
    answer = get_item(ctx.db, PERMISSION_ID)["answer"]
    assert (answer["path"], answer["choice"], answer["text"]) == ("chat", "3", "Run only the fast tests: pytest -q.")
    assert messages(ctx) == []  # John's text is no message before the router records
    assert TEXT not in json.dumps(records(ctx, "chat")) and "pytest -q." not in json.dumps(records(ctx, "chat"))


@pytest.mark.parametrize("item,change,status,code", [
    ("menu", {"text": "x"}, 400, "malformed"), ("menu", {"as_command": True}, 400, "malformed"),
    ("menu", {"message_id": MID.upper()}, 400, "malformed"), ("menu", {"display_digest": "x"}, 400, "malformed"),
    ("menu", {"as_command": None}, 400, "malformed"), ("menu", {"text": 3}, 400, "malformed"),
    ("menu", {"hold_ms": 10001}, 422, "invalid_hold"), ("menu", "writes_disabled", 503, "writes_disabled"),
    ("missing", {}, 404, "not_found"),
    ("permission", {"text": None}, 400, "malformed"), ("permission", {"text": "a\nb"}, 422, "one_line"),
    ("permission", {"text": "   "}, 422, "empty_text"), ("permission", {"text": "x" * 2001}, 422, "text_too_long"),
    ("permission", {"text": "/compact"}, 422, "confirm_command"),
    ("permission", {"text": "!ls"}, 422, "confirm_command"),
    ("permission", {"text": "and tell Claude what to do differently"}, 422, "placeholder_text"),
    ("permission", {"text": " and tell Claude what  to do differently (esc) "}, 422, "placeholder_text"),
    ("prose_yesno", {}, 409, "item_changed"),
    ("menu_without_r6", {}, 422, "chat_unavailable"), ("permission_without_r8", {"text": "x"}, 422, "chat_unavailable"),
    ("menu", {"display_digest": "0" * 64}, 409, "item_changed"),
    ("menu", {"display_digest": "0" * 64, "text": "x"}, 400, "malformed"),  # the via's body comes before the digest
    ("permission", {"display_digest": "0" * 64, "text": "a\nb"}, 409, "item_changed"),  # the digest before the text
])
def test_held_chat_checks(tmp_path, item, change, status, code):
    ctx, d = setup(tmp_path)
    card(ctx, PROSE_ID, "yesno", "prose-yesno", {"options": {}}, ALL, ask="Shall I go on?")
    card(ctx, MENU_WITHOUT_R6, "poll", "menu", MENU_SNAPSHOT, SLICE_1, ask=ASK)
    card(ctx, PERMISSION_WITHOUT_R8, "yesno", "permission", PERMISSION_SNAPSHOT, SLICE_1, ask=PERMISSION_ASK)
    item_id = {"menu": MENU_ID, "permission": PERMISSION_ID, "prose_yesno": PROSE_ID, "missing": "qna:00000000000f",
               "menu_without_r6": MENU_WITHOUT_R6, "permission_without_r8": PERMISSION_WITHOUT_R8}[item]
    payload = body_for(ctx, MENU_ID if item == "missing" else item_id)
    if item == "permission":
        payload["text"] = "Run only the fast tests."
    if change == "writes_disabled":
        ctx.cfg.kill_switch_path.write_text("")
    else:
        payload.update(change)
    ((got_status, body),) = calls(ctx, d, (f"/v1/items/{item_id}/chat", payload))
    assert (got_status, body["error"]["code"]) == (status, code)
    assert holds(ctx) == [] and get_item(ctx.db, CHAT) is None and messages(ctx) == []
    if item != "missing":
        assert get_item(ctx.db, item_id)["state"] == "open"
    (record,) = records(ctx, "chat")
    assert (record["verdict"], record["code"]) == ("refused", code)


def test_the_device_rate_comes_last_and_a_refused_chat_spends_no_token(tmp_path):
    ctx, d = setup(tmp_path)
    for _ in range(TYPED_BURST):  # the device's burst of typed operations, spent (§13.9; CC-146)
        ctx.switches.take_typed(d, False, CTX_NOW)
    # two Chats, of two items, each under an id of its own (C3.1; the fix wave's Task 50)
    refused, rated = calls(ctx, d, chat_of(ctx, PERMISSION_ID, text="a\nb"), chat_of(ctx, MENU_ID, message_id=OTHER_MID))
    assert (refused[1]["error"]["code"], rated[0], rated[1]["error"]["code"]) == ("one_line", 429, "device_rate")


def unread(qid):
    raise RouterUnavailable("locked")


@pytest.mark.parametrize("read_row", [unread, lambda qid: None,
                                      lambda qid: RouterRow(**router_row(id=qid, snapshot={"options": {}}))])
@pytest.mark.parametrize("item_id,text", [(MENU_ID, None), (PERMISSION_ID, TEXT)])
def test_a_held_chat_whose_rows_mark_cannot_be_read_is_refused_before_the_hold(tmp_path, item_id, text, read_row):
    # the answer's `choice` is the row's number as the snapshot marks it at acceptance (C3.3): a row that cannot be
    # read, that the store lacks, or whose snapshot marks no such row gives none, and the call is refused 409
    # `item_changed`, so that the device reads the item again; it counts nothing toward the breaker
    ctx, d = setup(tmp_path)
    ctx.read_row = read_row
    got = calls(ctx, d, *[chat_of(ctx, item_id, text=text, message_id=mid) for mid in (MID, OTHER_MID, EARLIER_MID)])
    assert [(status, body["error"]["code"]) for status, body in got] == [(409, "item_changed")] * 3
    assert ctx.switches.breaker()["tripped"] is False
    assert holds(ctx) == [] and get_item(ctx.db, CHAT) is None and get_item(ctx.db, item_id)["state"] == "open"
    assert [record["code"] for record in records(ctx, "chat")] == ["item_changed"] * 3


STEWARDS_SESSION = "5e6f7a8b-1794003600"  # hera's conductor-nix-steward, the steward's own session
STEWARDS_CHAT = f"chat:{STEWARDS_SESSION}"
STEWARDS_QID = "4e7a1c9b0d30"
STEWARDS_DIALOG, STEWARDS_MENU = f"qna:{STEWARDS_QID}", "qna:0000000000b1"
CONTROLS = [("pause", "confirm_control"), ("close", "confirm_control"), ("D-3 undo", "confirm_control"),
            ("drop pi", "confirm_control"), ("nix-4 a", "use_answer_bar"), ("digest", "use_answer_bar")]


def stewards_cards(ctx):
    """A permission dialog and a menu of the steward's own session, as cards, their rows readable."""
    for item_id, kind, source, snapshot, extra in (
            (STEWARDS_DIALOG, "yesno", "permission", PERMISSION_SNAPSHOT,
             {"command": {"text": COMMAND, "warning": None, "clipped": False}}),
            (STEWARDS_MENU, "poll", "menu", MENU_SNAPSHOT, {})):
        item = card(ctx, item_id, kind, source, snapshot, ALL, ask=PERMISSION_ASK, **extra)
        item["asker"].update(session_id=STEWARDS_SESSION, title="nix-steward")
        with txn(ctx.db):
            put_item(ctx.db, item, float(NOW), ctx.tag_key)
        ctx.rows[item_id.removeprefix("qna:")] = RouterRow(**router_row(id=item_id.removeprefix("qna:"),
                                                                        snapshot=snapshot))


def stored_stewards_chat(ctx, **asker):
    """The steward's chat as the store may hold it, its asker's `steward`, `conductor` and `topic` as given."""
    chat = blank_item(STEWARDS_CHAT, "chat", "conductor")
    chat.update(since=ts(NOW), state="done_for_now")
    chat["asker"].update(session_id=STEWARDS_SESSION, title="conductor-nix-steward", **asker)
    chat["chat"] = {"session_id": STEWARDS_SESSION, "route": "conductor", "binding": None, "turn": "john",
                    "live_line": None, "quick_replies": [], "last_agent_at": None, "parked": False}
    with txn(ctx.db):
        put_item(ctx.db, chat, float(NOW), ctx.tag_key)


# what names the session a steward's: the chat the call makes, a stored chat's `asker.steward`, a stored chat's
# `asker.conductor` of a steward's form, and the catalog's row alone
@pytest.mark.parametrize("stored", [None, {"steward": "nix-steward", "conductor": "nix-steward", "topic": "nix-config"},
                                    {"steward": None, "conductor": "nix-steward"},
                                    {"steward": None, "conductor": None}])
@pytest.mark.parametrize("text,code", CONTROLS)
def test_a_no_then_chat_to_a_stewards_session_takes_the_stewards_grammar(tmp_path, text, code, stored):
    # text bound for a steward passes its grammar first (SEC-1): R8 types it into the steward's dialog, or the direct
    # route into its session; the held body has no `confirm`, so a control is refused outright
    ctx, d = setup(tmp_path)
    stewards_cards(ctx)
    if stored is not None:
        stored_stewards_chat(ctx, **stored)
    for _ in range(4):  # one token left: a refused call spends none
        ctx.switches.take_typed(d, False, CTX_NOW)
    # another text is another Chat, under an id of its own (C3.1; the fix wave's Task 50)
    refused, accepted = calls(ctx, d, chat_of(ctx, STEWARDS_DIALOG, text=text),
                              chat_of(ctx, STEWARDS_DIALOG, text="Run only the fast tests.", message_id=OTHER_MID))
    assert (refused[0], refused[1]["error"]["code"]) == (422, code)
    if code == "confirm_control":
        assert refused[1]["error"]["reason"].startswith("Confirm: ") and refused[1]["error"]["args"]["control"]
    assert accepted[0] == 202 and [hold["target"] for hold in holds(ctx)] == [STEWARDS_DIALOG]
    assert ctx.programs.calls == []


def test_the_stewards_grammar_comes_after_the_texts_checks_and_before_the_rows_mark(tmp_path):
    ctx, d = setup(tmp_path)
    stewards_cards(ctx)
    ctx.read_row = unread
    command, control = calls(ctx, d, chat_of(ctx, STEWARDS_DIALOG, text="/pause"),
                             chat_of(ctx, STEWARDS_DIALOG, text="pause", message_id=OTHER_MID))
    assert [got[1]["error"]["code"] for got in (command, control)] == ["confirm_command", "confirm_control"]


@pytest.mark.parametrize("text,code", CONTROLS)
def test_a_reply_to_a_stewards_menu_takes_the_stewards_grammar(tmp_path, text, code):
    ctx, d = setup(tmp_path)
    stewards_cards(ctx)
    digest = get_item(ctx.db, STEWARDS_MENU)["display_digest"]
    reply = lambda line, mid: (f"/v1/items/{STEWARDS_MENU}/reply",
                               {"message_id": mid, "text": line, "display_digest": digest, "hold_ms": 3000})
    # another text is another Reply, under an id of its own (C3.1; the fix wave's Task 50)
    refused, accepted = calls(ctx, d, reply(text, MID), reply("Rename the columns only.", OTHER_MID))
    assert (refused[0], refused[1]["error"]["code"]) == (422, code)
    assert accepted[0] == 202 and [hold["op"] for hold in holds(ctx)] == ["reply"]


def test_a_worker_sessions_dialog_takes_a_controls_word_as_text(tmp_path):
    ctx, d = setup(tmp_path)
    assert [status for status, _ in calls(ctx, d, chat_of(ctx, PERMISSION_ID, text="pause"))] == [202]


def test_the_rows_mark_is_checked_after_the_body_and_the_text_and_before_the_rate(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.read_row = unread
    for _ in range(TYPED_BURST):  # the device's burst of typed operations, spent (§13.9; CC-146)
        ctx.switches.take_typed(d, False, CTX_NOW)
    # four Chats, each under an id of its own (C3.1; the fix wave's Task 50)
    fourth = "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e"
    body, text, command, mark = calls(ctx, d, chat_of(ctx, MENU_ID, text="x"),
                                      chat_of(ctx, PERMISSION_ID, text="a\nb", message_id=OTHER_MID),
                                      chat_of(ctx, PERMISSION_ID, text="/compact", message_id=EARLIER_MID),
                                      chat_of(ctx, PERMISSION_ID, text=TEXT, message_id=fourth))
    assert [got[1]["error"]["code"] for got in (body, text, command, mark)] == [
        "malformed", "one_line", "confirm_command", "item_changed"]


def test_a_replay_after_the_item_closed_still_replays(tmp_path):
    ctx, d = setup(tmp_path)
    sent = apply(ctx, d, MENU_ID, router=recorded("chat"))
    assert get_item(ctx.db, MENU_ID)["escapes"]["chat"]["via"] == "conductor"  # the item's escapes are now unheld
    again, other = calls(ctx, d, (f"/v1/items/{MENU_ID}/chat", sent),
                         (f"/v1/items/{MENU_ID}/chat", {**sent, "text": "x"}))
    assert again[0] == 202
    assert again[1] == {"hold_id": ANY, "due_at": ANY, "op": "chat", "target": MENU_ID, "answer_id": None,
                        "message_id": MID, "replayed": True, "chat_id": CHAT,
                        "receipt": {"state": "recorded", "code": None, "text": ANY, "at": ANY}}
    assert (other[0], other[1]["error"]["code"]) == (422, "idempotency_mismatch")
    assert len(ctx.programs.launched("router")) == 1


@pytest.mark.parametrize("change,status,code", [
    ({}, 202, None),  # the same tuple: a replay
    ({"text": "Run the slow tests."}, 422, "idempotency_mismatch"),
    ({"display_digest": "0" * 64}, 422, "idempotency_mismatch"),  # the digest is of the tuple (CC-18)
    ("another_item", 422, "idempotency_mismatch"),  # and so is the item
    ("bound_to_a_message", 422, "idempotency_mismatch"),  # an id bound to another op
    ("as_a_reply", 422, "idempotency_mismatch"),  # the same item, text and digest, by another call
    ("item_gone", 202, None),  # idempotency comes before the item's checks
    ("writes_disabled", 503, "writes_disabled"),  # and after the switches
])
def test_a_held_chats_id_is_bound_to_its_item_its_text_and_its_digest(tmp_path, change, status, code):
    ctx, d = setup(tmp_path)
    stewards_cards(ctx)
    path, payload = chat_of(ctx, PERMISSION_ID, text=TEXT)
    first = calls(ctx, d, ("/v1/chats", {"session": WORKER}), (f"/v1/chats/{CHAT}/messages", msg()),
                  (path, payload))[-1]
    assert first[0] == 202
    if isinstance(change, dict):
        payload = {**payload, **change}
    elif change == "another_item":  # the same id, text and digest: only the item differs
        path = f"/v1/items/{STEWARDS_DIALOG}/chat"
    elif change == "bound_to_a_message":
        payload = {**payload, "message_id": OTHER_MID}
    elif change == "as_a_reply":
        path = f"/v1/items/{PERMISSION_ID}/reply"
        payload = {name: payload[name] for name in ("message_id", "text", "display_digest", "hold_ms")}
    elif change == "item_gone":
        with txn(ctx.db):
            ctx.db.execute("DELETE FROM items WHERE id = ?", (PERMISSION_ID,))
    else:
        ctx.cfg.kill_switch_path.write_text("")
    ((got_status, body),) = calls(ctx, d, (path, payload))
    assert got_status == status
    if code is None:
        assert body == {**first[1], "replayed": True}
    else:
        assert body["error"]["code"] == code
    assert [hold["op"] for hold in holds(ctx)] == ["message", "chat"]


def test_a_message_to_the_chat_during_the_hold_is_already_answered(tmp_path):
    ctx, d = setup(tmp_path)
    held_chat, message = calls(ctx, d, chat_of(ctx, MENU_ID), (f"/v1/chats/{CHAT}/messages", msg()))
    assert held_chat[0] == 202
    status, body = message
    assert (status, body["error"]["code"], body["winner"]["by"]) == (409, "already_answered", "app")
    # "Chat about this" is no option that the card showed: the winner's line names no key (C3.1, C11.0)
    assert (body["winner"]["device_id"], body["winner"]["choice"]) == (d, None)
    assert body["error"]["reason"].startswith("Already answered on ") and ":" not in body["error"]["reason"]
    assert messages(ctx) == []


def test_a_no_then_chats_winner_names_the_no_it_chose(tmp_path):
    # the dialog's own No is an option of the card, and the line may name it
    ctx, d = setup(tmp_path)
    _, message = calls(ctx, d, chat_of(ctx, PERMISSION_ID, text=TEXT), (f"/v1/chats/{CHAT}/messages", msg()))
    assert (message[0], message[1]["winner"]["choice"]) == (409, "3")
    assert message[1]["error"]["reason"].endswith(": 3.")


AWAITING = {"handled": True, "status": "awaiting_confirmation", "reason": None, "op": "chat"}


@pytest.mark.parametrize("state", ["held", "sending", "awaiting_confirmation"])
def test_a_message_is_already_answered_in_each_state_of_the_held_chat(tmp_path, state):
    # C3.3: while the item is `held`, `sending` or `awaiting_confirmation`; `sending` is when the router is at the menu
    ctx, d = setup(tmp_path)
    if state == "held":
        assert calls(ctx, d, chat_of(ctx, MENU_ID))[0][0] == 202
    elif state == "sending":
        sending_held_chat(ctx, d, MENU_ID, None)
    else:
        apply(ctx, d, MENU_ID, router=AWAITING, state="awaiting_confirmation")
    assert get_item(ctx.db, MENU_ID)["state"] == state
    ((status, body),) = calls(ctx, d, (f"/v1/chats/{CHAT}/messages", msg()))
    assert (status, body["error"]["code"]) == (409, "already_answered")
    assert (body["winner"]["by"], body["winner"]["device_id"]) == ("app", d) and messages(ctx) == []


def test_a_reply_in_flight_and_another_sessions_held_chat_hold_no_message_back(tmp_path):
    # the rule is the held Chat's alone, and its own session's: a Reply types into the menu's field, never the chat
    ctx, d = setup(tmp_path)
    stewards_cards(ctx)
    digest = get_item(ctx.db, MENU_ID)["display_digest"]
    opened, reply, other, message = calls(
        ctx, d, ("/v1/chats", {"session": WORKER}),
        (f"/v1/items/{MENU_ID}/reply", {"message_id": MID, "text": "Strict.", "display_digest": digest,
                                        "hold_ms": 3000}),
        chat_of(ctx, STEWARDS_DIALOG, text="Run only the fast tests.", message_id=EARLIER_MID),
        (f"/v1/chats/{CHAT}/messages", msg()))
    assert [got[0] for got in (opened, reply, other, message)] == [200, 202, 202, 202]
    assert get_item(ctx.db, MENU_ID)["answer"]["path"] == "text" and dialog.held_chat_of(ctx.db, WORKER) is None
    assert dialog.held_chat_of(ctx.db, STEWARDS_SESSION)["id"] == STEWARDS_DIALOG


WORKING = RunResult(1, {"success": False, "delivery": "composer_blocked", "submitted": False,
                        "code": "DELIVERY_FAILED",
                        "error": "message not submitted: input prompt unavailable; no keys typed"}, 0, "", False)
RESEND = "7d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a"


def resend_of(mid=OTHER_MID, resend_id=RESEND, hold_ms=3000):
    return (f"/v1/chats/{CHAT}/messages/{mid}/resend", {"resend_id": resend_id, "hold_ms": hold_ms})


def unsent_message(ctx, d):
    """John's message OTHER_MID in the worker's chat, which agent-deck refused before typing: held with Send again."""
    ctx.programs.sends.append(WORKING)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}), (f"/v1/chats/{CHAT}/messages", msg()), tick=CTX_NOW + 4)
    assert john_message(ctx, d, OTHER_MID)["delivery"]["resend"] is True


def test_send_again_during_a_held_chat_is_already_answered(tmp_path):
    # Send again types John's text into the same session, so it is held back as a message is (C3.3, C3.4)
    ctx, d = setup(tmp_path)
    unsent_message(ctx, d)
    held_chat, again = calls(ctx, d, chat_of(ctx, PERMISSION_ID, text=TEXT), resend_of())
    assert held_chat[0] == 202
    assert (again[0], again[1]["error"]["code"]) == (409, "already_answered")
    assert (again[1]["winner"]["by"], again[1]["winner"]["device_id"], again[1]["winner"]["at"]) == (
        "app", d, get_item(ctx.db, PERMISSION_ID)["answer"]["given_at"])
    assert john_message(ctx, d, RESEND) is None and john_message(ctx, d, OTHER_MID)["delivery"]["resend"] is True
    assert len(ctx.programs.agent_deck_sends()) == 1 and [hold["op"] for hold in holds(ctx)] == ["message", "chat"]


def test_the_held_chat_refuses_send_again_before_the_original_is_looked_at(tmp_path):
    # its place in C3.4's order: after the chat's own state, before `resend_unavailable`
    ctx, d = setup(tmp_path)
    unsent_message(ctx, d)
    ((_, unknown),) = calls(ctx, d, chat_of(ctx, PERMISSION_ID, text=TEXT), resend_of(mid=EARLIER_MID))[1:]
    assert unknown["error"]["code"] == "already_answered"  # a message the chat lacks would be resend_unavailable


@pytest.mark.parametrize("op", ["message", "resend"])
def test_a_message_in_its_hold_when_a_held_chat_begins_is_not_sent(tmp_path, op):
    # accepted before the held Chat, its hold falls due while the Chat is still under way: dropped, Not sent, and
    # nothing typed into the session whose menu or dialog is open
    ctx, d = setup(tmp_path)
    if op == "message":
        calls(ctx, d, ("/v1/chats", {"session": WORKER}), (f"/v1/chats/{CHAT}/messages", msg()))
        waiting = OTHER_MID
    else:
        unsent_message(ctx, d)
        assert calls(ctx, d, resend_of())[0][0] == 202
        waiting = RESEND
    ctx.programs.calls.clear()
    assert calls(ctx, d, chat_of(ctx, PERMISSION_ID, text=TEXT, hold_ms=10000), tick=CTX_NOW + 8)[0][0] == 202
    assert get_item(ctx.db, PERMISSION_ID)["state"] == "held"  # the Chat's own hold has not fallen due
    dropped = john_message(ctx, d, waiting)["delivery"]
    assert (dropped["state"], dropped["line"]) == ("refused", "Not sent") and ctx.programs.calls == []
    if op == "resend":
        assert john_message(ctx, d, OTHER_MID)["delivery"]["resend"] is True  # offered again, as after any drop


def test_undo_leaves_the_chat_empty_and_out_of_the_stream(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, f"/v1/items/{PERMISSION_ID}/chat", body_for(ctx, PERMISSION_ID, text="Stop."))
            placed = await r.json()
            r = await signed(c, "DELETE", f"/v1/holds/{placed['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
            await ctx.holds.tick(CTX_NOW + 4)
            again = await post(c, d, f"/v1/items/{PERMISSION_ID}/chat", body_for(ctx, PERMISSION_ID, text="Stop."))
            message = await post(c, d, f"/v1/chats/{CHAT}/messages", msg())
            return await again.json(), message.status
    replayed, message_status = run(go())
    item = get_item(ctx.db, PERMISSION_ID)
    assert (item["state"], item["stream"] is not None) == ("open", True)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["reason"]) == ("done_for_now", None, None)
    assert replayed["receipt"]["state"] == "cancelled" and ctx.programs.launched("router") == []
    assert message_status == 202  # the chat takes John's messages once no held Chat holds it
    assert [m["from"] for m in messages(ctx)] == ["john"]


# The switches on the held Chat (§13.9), and a Positron item's (C1.6).

def test_three_held_chats_refused_for_their_digest_trip_the_breaker(tmp_path):
    ctx, d = setup(tmp_path)
    got = calls(ctx, d, *[chat_of(ctx, MENU_ID, display_digest="0" * 64, message_id=mid)
                          for mid in (MID, OTHER_MID, EARLIER_MID)])
    assert [body["error"]["code"] for _, body in got] == ["item_changed"] * 3
    assert ctx.switches.breaker()["tripped"] is True


PAUSED = "Answers to ares-pipeline are paused for ten minutes: three in a row were refused. Answer at its terminal"


@pytest.mark.parametrize("op", ["reply", "chat"])
def test_a_write_whose_session_is_paused_when_its_hold_falls_due_is_sent_nothing(tmp_path, op):
    # the router refused three other answers to the session while the hold waited (§13.9): the applier types nothing
    ctx, d = setup(tmp_path)
    digest = get_item(ctx.db, MENU_ID)["display_digest"]
    request = (chat_of(ctx, MENU_ID) if op == "chat" else
               (f"/v1/items/{MENU_ID}/reply", {"message_id": MID, "text": "Strict.", "display_digest": digest,
                                               "hold_ms": 3000}))
    assert calls(ctx, d, request)[0][0] == 202
    for _ in range(3):
        ctx.switches.note_refusal(WORKER, CTX_NOW)
    run(ctx.holds.tick(CTX_NOW + 4))
    item = get_item(ctx.db, MENU_ID)
    assert ctx.programs.calls == []
    if op == "reply":  # John's own words for the question are kept as an answer is (C8.21; J90)
        assert (item["state"], item["stream"], item["reason"]) == kept_as(item["answer"]["receipt"], "target_paused")
        assert answers_receipt(ctx, d) == (op, item["answer"]["receipt"])
        return
    not_sent = {"state": "dropped", "code": "not_sent", "text": PAUSED, "at": ts(CTX_NOW)}
    assert (item["state"], item["stream"] is not None, item["answer"]["receipt"]) == ("open", True, not_sent)
    assert answers_receipt(ctx, d) == (op, not_sent)
    assert holds(ctx) == [{"op": op, "target": MENU_ID, "state": "dropped"}]


def test_a_held_chat_on_a_card_whose_session_is_no_longer_listed_is_unavailable(tmp_path):
    ctx, d = setup(tmp_path)
    item = get_item(ctx.db, MENU_ID)
    item["asker"]["session_id"] = "ffffffff-1794000000"  # its escape as shaped while the session was listed
    with txn(ctx.db):
        put_item(ctx.db, item, CTX_NOW, ctx.tag_key)
    ((status, body),) = calls(ctx, d, chat_of(ctx, MENU_ID))
    assert (status, body["error"]["code"]) == (422, "chat_unavailable") and holds(ctx) == []


def test_an_unheld_chat_takes_an_empty_body_alone(tmp_path):
    ctx, d = setup(tmp_path)
    card(ctx, PROSE_ID, "yesno", "prose-yesno", {"options": {}}, ALL, ask="Shall I go on?")
    other, empty = calls(ctx, d, (f"/v1/items/{PROSE_ID}/chat", {"hold_ms": 0}), (f"/v1/items/{PROSE_ID}/chat", {}))
    assert (other[0], other[1]["error"]["code"]) == (400, "malformed")
    assert empty == (200, {"chat_id": CHAT, "created": True})


TRON = "9b8a7c6d-1794005000"  # the fixture fleet's tron-kernels, in the Positron group
TRON_QID = "4e7a1c9b0d31"
TRON_DIALOG, TRON_MENU = f"qna:{TRON_QID}", "qna:0000000000c1"
TRON_CHAT = f"chat:{TRON}"


def positron_cards(ctx):
    """A permission dialog and a menu of the Positron session, as cards, their rows readable."""
    for item_id, kind, source, snapshot, ask, extra in (
            (TRON_DIALOG, "yesno", "permission", PERMISSION_SNAPSHOT, PERMISSION_ASK,
             {"command": {"text": COMMAND, "warning": None, "clipped": False}}),
            (TRON_MENU, "poll", "menu", MENU_SNAPSHOT, ASK, {})):
        item = card(ctx, item_id, kind, source, snapshot, ALL, ask=ask, **extra)
        item["asker"].update(session_id=TRON, title="tron-kernels")
        item["positron"] = True
        with txn(ctx.db):
            put_item(ctx.db, item, float(NOW), ctx.tag_key)
        ctx.rows[item_id.removeprefix("qna:")] = RouterRow(**router_row(id=item_id.removeprefix("qna:"),
                                                                        snapshot=snapshot))


def message_events(ctx, chat_id):
    return [event["data"] for event in events_after(ctx.db, 0, 1000)
            if event["type"] == "message" and event["data"]["chat_id"] == chat_id]


@pytest.mark.parametrize("item_id,text,line", [(TRON_MENU, None, "Chat · Undo"),
                                               (TRON_DIALOG, TEXT, "No, then chat · Undo")])
def test_a_positron_items_held_chat_names_no_title_and_withholds_its_messages(tmp_path, item_id, text, line):
    # C1.6: the strip's line carries no title, and the question and John's text, once recorded, are whole in the
    # store and withheld in every event
    ctx, d = setup(tmp_path)
    positron_cards(ctx)
    op = "chat" if text is None else "no-then-chat"
    ctx.programs.router.append(recorded(op, **({} if text is None else {"body_typed": True})))
    ((status, body),) = calls(ctx, d, chat_of(ctx, item_id, text=text, hold_ms=0),
                              until_done=lambda: get_item(ctx.db, item_id)["state"] == "answered")
    assert (status, body["receipt"]["text"], body["chat_id"]) == (202, line, TRON_CHAT)
    assert get_item(ctx.db, TRON_CHAT)["positron"] is True
    stored = messages(ctx, TRON_CHAT)
    assert [m["from"] for m in stored] == (["agent"] if text is None else ["agent", "john"])
    assert all(m["text"] for m in stored)  # whole in the store
    pushed = message_events(ctx, TRON_CHAT)
    assert len(pushed) >= len(stored) and all(event["text"] is None and event["withheld"] for event in pushed)
    everything = json.dumps(events_after(ctx.db, 0, 1000))
    assert TEXT not in everything and "tron-kernels" not in everything
    assert stored[0]["text"] not in json.dumps(pushed)


@pytest.mark.parametrize("item_id,text", [(MENU_ID, None), (PERMISSION_ID, TEXT)])
def test_a_positron_items_words_are_withheld_though_its_chat_is_not_yet_positrons(tmp_path, item_id, text):
    # the question and John's text are the item's words (C1.6): withheld by the item's flag too, as when the item
    # was shaped after its session moved into Positron and the chat, stamped before, has yet to follow the catalog
    ctx, d = setup(tmp_path)
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item_id), "positron": True}, float(NOW), ctx.tag_key)
    op = "chat" if text is None else "no-then-chat"
    ctx.programs.router.append(recorded(op, **({} if text is None else {"body_typed": True})))
    calls(ctx, d, chat_of(ctx, item_id, text=text, hold_ms=0),
          until_done=lambda: get_item(ctx.db, item_id)["state"] == "answered")
    assert get_item(ctx.db, CHAT)["positron"] is False
    stored, pushed = messages(ctx), message_events(ctx, CHAT)
    assert [m["from"] for m in stored] == (["agent"] if text is None else ["agent", "john"])
    assert len(pushed) == len(stored) and all(event["text"] is None and event["withheld"] for event in pushed)
    assert TEXT not in json.dumps(pushed) and stored[0]["text"] not in json.dumps(pushed)


# After the hold: the router, the baseline and the chat (C3.3, C8.8).

def apply(ctx, d, item_id, *, text=None, router=None, state="answered"):
    """The held Chat on `item_id` with a hold of 0, its router call answered by `router`, and the wait for the item to
    reach `state`; the body it posted, which a replay posts again."""
    if router is not None:
        ctx.programs.router.append(router)
    path, payload = chat_of(ctx, item_id, text=text, hold_ms=0)
    ((status, _),) = calls(ctx, d, (path, payload), until_done=lambda: get_item(ctx.db, item_id)["state"] == state)
    assert status == 202
    return payload


def test_router_chat_recorded_opens_the_chat_on_the_question(tmp_path):
    ctx, d = setup(tmp_path)
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    run(until(lambda: continuations(ctx)))
    order = [argv[-1] for argv, _ in ctx.programs.calls]
    assert order == ["identity", "transcript", "router"]  # the baseline is taken before the router writes
    assert [t["request"] for t in ctx.programs.launched("transcript")] == [{"op": "snapshot", "mode": "continuation"}]
    payload = ctx.programs.launched("router")[0]
    assert (payload["op"], payload["text"], payload["body"], payload["message"]) == (
        "chat", "4", None, f"app:{d}:chat:{MID}")
    item = get_item(ctx.db, MENU_ID)
    assert (item["state"], item["reason"]["text"]) == ("answered", "Continued in the chat")
    (first,) = agent_messages(ctx)
    assert (first["text"], first["format"], first["at"]) == (ASK, "plain", ts(CTX_NOW))
    chat = get_item(ctx.db, CHAT)
    assert chat["chat"]["turn"] == "agent" and chat["stream"] is not None  # the chat opens on the question
    (row,) = continuations(ctx)
    assert (row["op"], row["state"], row["message_id"], row["item_id"]) == ("chat", "sent", None, MENU_ID)
    assert json.loads(row["baseline"]) == {"identity": {"session": WORKER, "tool": "claude", "thread": "t-1"},
                                           "state": {"cursor": 1}}
    assert [m["from"] for m in messages(ctx)] == ["agent"]  # no message of John's for a router-chat
    ctx.programs.polls.append(answered("Strict, then: say why.", "native-1:r2", "native-1:r1"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    assert [m["text"] for m in agent_messages(ctx)] == [ASK, "Strict, then: say why."]
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "john"
    assert answers_receipt(ctx, d)[1]["state"] == "recorded"


def test_a_held_chat_opens_its_chat_once_whoever_settles_it_first(tmp_path):
    # the applier and withdrawal's rule 1, or the settle at a start, may each find the write recorded
    ctx, d = setup(tmp_path)
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    run(until(lambda: continuations(ctx)))
    with txn(ctx.db):
        dialog.chat_recorded(ctx, get_item(ctx.db, MENU_ID), body_typed=None, now=CTX_NOW + 1)
    assert [m["text"] for m in agent_messages(ctx)] == [ASK] and len(continuations(ctx)) == 1


def test_no_then_chat_typed_by_r8_is_sent(tmp_path):
    ctx, d = setup(tmp_path)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=True))
    run(until(lambda: continuations(ctx)))
    payload = ctx.programs.launched("router")[0]
    assert (payload["op"], payload["text"], payload["body"]) == ("no-then-chat", "3", TEXT)
    item = get_item(ctx.db, PERMISSION_ID)
    assert (item["state"], item["reason"]["text"]) == ("answered", "Answered 3, then chat")
    (first,) = agent_messages(ctx)
    assert (first["text"], first["format"]) == (f"{PERMISSION_ASK}\n\n{COMMAND}", "plain")
    john = john_message(ctx, d)
    assert (john["from"], john["via"], john["device_id"], john["message_id"], john["text"]) == (
        "john", "app", d, MID, TEXT)
    assert (john["delivery"]["state"], john["delivery"]["line"]) == ("sent", "Sent; no reply matched yet")
    (row,) = continuations(ctx)
    assert (row["message_id"], row["device_id"]) == (MID, d) and json.loads(row["baseline"])["own_write"] is True
    assert ctx.programs.agent_deck_sends() == [] and get_item(ctx.db, CHAT)["chat"]["turn"] == "agent"
    ctx.programs.polls.append(answered("Running the fast tests.", "native-1:r3", "native-1:r2"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    assert john_message(ctx, d)["delivery"]["state"] == "replied"
    assert answers_receipt(ctx, d) == ("chat", {**answers_receipt(ctx, d)[1], "state": "recorded"})


def done_for_now(ctx, d):
    """Done for now on the worker's chat, its hold of 0 applied; and the chat as that leaves it."""
    calls(ctx, d, (f"/v1/chats/{CHAT}/done", {"hold_ms": 0}),
          until_done=lambda: get_item(ctx.db, CHAT)["state"] == "done_for_now")
    return get_item(ctx.db, CHAT)


@pytest.mark.parametrize("typed", [True, False])
def test_the_reply_to_johns_no_then_chat_brings_a_parked_chat_back(tmp_path, typed):
    # Done for now with John's instruction still unanswered parks the chat until that turn's reply (§7.3, UX-9),
    # whichever way the text reached the session: typed by R8, its reply the continuation's, or sent after the No
    ctx, d = setup(tmp_path)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=typed))
    run(until(lambda: (john_message(ctx, d) or {}).get("delivery", {}).get("state") == "sent"))
    parked = done_for_now(ctx, d)
    assert (parked["stream"], parked["chat"]["parked"]) == (None, True)
    ctx.programs.polls.append(answered("Running the fast tests.", "native-1:r3", "native-1:r2"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    back = get_item(ctx.db, CHAT)
    assert (back["state"], back["stream"], back["reason"], back["chat"]["parked"], back["chat"]["turn"]) == (
        "open", "rest", None, False, "john")
    assert john_message(ctx, d)["delivery"]["state"] == "replied"


def test_the_reply_after_a_menus_chat_leaves_a_chat_done_for_now_where_john_put_it(tmp_path):
    # Chat on a menu carries no message of John's: no turn of his is unfinished, the chat is not parked, and the
    # session's next turn joins it without bringing it back
    ctx, d = setup(tmp_path)
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    run(until(lambda: continuations(ctx)))
    assert done_for_now(ctx, d)["chat"]["parked"] is False
    ctx.programs.polls.append(answered("Strict, then: say why.", "native-1:r2", "native-1:r1"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["parked"]) == ("done_for_now", None, False)
    assert [m["text"] for m in agent_messages(ctx)] == [ASK, "Strict, then: say why."]


def test_no_then_chat_not_typed_goes_by_the_direct_route(tmp_path):
    ctx, d = setup(tmp_path)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=False))
    run(until(lambda: (john_message(ctx, d) or {}).get("delivery", {}).get("state") == "sent"))
    ((argv, stdin),) = ctx.programs.agent_deck_sends()
    assert stdin == TEXT and argv[-1] == WORKER and "--require-input-prompt" in argv
    assert continuations(ctx) == []  # that send's own baseline and poll carry its reply
    (row,) = sends(ctx)
    assert (row["message_id"], row["prompt"], row["state"]) == (MID, TEXT, "sent")
    assert json.loads(row["baseline"])["own_write"] is True
    assert [t["request"]["op"] for t in ctx.programs.launched("transcript")] == ["snapshot", "snapshot"]
    assert ctx.programs.launched("transcript")[1]["request"]["mode"] == "prompt"
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "agent"


def test_a_baseline_that_cannot_be_had_does_not_stop_the_call(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.programs.identity = RunResult(1, None, 0, "", False)
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    assert len(ctx.programs.launched("router")) == 1 and ctx.programs.launched("transcript") == []
    assert [m["text"] for m in agent_messages(ctx)] == [ASK]
    assert continuations(ctx) == [] and get_item(ctx.db, CHAT)["chat"]["turn"] == "john"


NO_REPLY = ("held_no_reply", "Held: no reply yet; check the session")


def test_a_held_snapshot_gives_no_baseline(tmp_path):
    # with no baseline no reply can be matched to the text that R8 typed: John's message says so at once, and ends
    # (C3.3, C2.2), where `sent` would wait for a poll that no row makes
    ctx, d = setup(tmp_path)
    ctx.programs.snapshot = {"outcome": "held", "reason": "No active request within snapshot window"}
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=True))
    assert continuations(ctx) == [] and get_item(ctx.db, CHAT)["chat"]["turn"] == "john"
    delivery = john_message(ctx, d)["delivery"]
    assert (delivery["state"], delivery["line"], delivery["sent_at"], delivery["resend"]) == (
        *NO_REPLY, ts(CTX_NOW), False)
    assert unfinished(ctx.db, CHAT) is False and ctx.programs.agent_deck_sends() == []


@pytest.mark.parametrize("failing", ["identity", "transcript"])
def test_a_baseline_whose_read_raises_does_not_stop_the_call(tmp_path, failing):
    # C3.3: a baseline that cannot be had never stops the router's call, whatever went wrong in taking it
    ctx, d = setup(tmp_path)
    programs = ctx.programs
    async def raising(argv, **kw):
        if argv[-1] == failing:
            raise OSError("the launcher could not be started")
        return await programs(argv, **kw)
    ctx.run = raising
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    assert len(programs.launched("router")) == 1 and [m["text"] for m in agent_messages(ctx)] == [ASK]
    assert continuations(ctx) == [] and get_item(ctx.db, CHAT)["chat"]["turn"] == "john"


def test_no_baseline_is_taken_through_a_copy_that_does_not_verify(tmp_path):
    # the copy's check comes before anything of the copy is run (§12.1): a copy whose files changed while the hold
    # waited launches neither `identity` nor `transcript`, and the write is refused with nothing called
    ctx, d = setup(tmp_path)
    assert calls(ctx, d, chat_of(ctx, MENU_ID))[0][0] == 202
    ctx.copy.check_files = lambda now: False
    run(ctx.holds.tick(CTX_NOW + 4))
    assert ctx.programs.calls == []
    item = get_item(ctx.db, MENU_ID)
    assert (item["state"], item["answer"]["receipt"]["code"]) == ("refused", "router_drift")


def test_a_held_chat_that_awaits_confirmation_keeps_its_baseline_for_whoever_settles_it(tmp_path):
    # R1's ordinary outcome when the display is slow: stdout says awaiting_confirmation, and withdrawal's rule 1
    # reads the row recorded at a later tick. The baseline that the applier took is kept with the write, so the
    # chat's continuation, the session's reply and John's `replied` come all the same
    ctx, d = setup(tmp_path)
    apply(ctx, d, PERMISSION_ID, text=TEXT, state="awaiting_confirmation",
          router={"handled": True, "status": "awaiting_confirmation", "reason": None, "op": "no-then-chat",
                  "body_typed": True})
    assert messages(ctx) == [] and continuations(ctx) == []
    sources = FakeSources(now=CTX_NOW + 5, sessions={s.id: s for s in ctx.catalog.sessions().values()},
                          hosts={"hera": HostState(True, 0.0, CTX_NOW)}, router_rows=[recorded_row(
                              PERMISSION_QID, d, "Q:4e7a1c9b0d2f: chose 3 with typed text. The dialog closed.")])
    run(Engine(ctx, sources).tick())
    assert get_item(ctx.db, PERMISSION_ID)["state"] == "answered"
    (row,) = continuations(ctx)
    assert (row["message_id"], row["device_id"], row["state"]) == (MID, d, "sent")
    assert json.loads(row["baseline"]) == {"identity": {"session": WORKER, "tool": "claude", "thread": "t-1"},
                                           "state": {"cursor": 1}, "own_write": True}
    assert john_message(ctx, d)["delivery"]["state"] == "sent" and get_item(ctx.db, CHAT)["chat"]["turn"] == "agent"
    ctx.programs.polls.append(answered("Running the fast tests.", "native-1:r3", "native-1:r2"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    assert john_message(ctx, d)["delivery"]["state"] == "replied"
    assert [m["text"] for m in agent_messages(ctx)] == [f"{PERMISSION_ASK}\n\n{COMMAND}", "Running the fast tests."]
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "john"


def test_a_menu_chat_that_awaits_confirmation_takes_the_sessions_reply_once_recorded(tmp_path):
    ctx, d = setup(tmp_path)
    apply(ctx, d, MENU_ID, router=AWAITING, state="awaiting_confirmation")
    sources = FakeSources(now=CTX_NOW + 5, sessions={s.id: s for s in ctx.catalog.sessions().values()},
                          hosts={"hera": HostState(True, 0.0, CTX_NOW)},
                          router_rows=[recorded_row(MENU_QID, d, "Q:2b3b5c56de32: chose 4.")])
    run(Engine(ctx, sources).tick())
    (row,) = continuations(ctx)
    assert (row["message_id"], row["item_id"]) == (None, MENU_ID) and "own_write" not in json.loads(row["baseline"])
    ctx.programs.polls.append(answered("Strict, then: say why.", "native-1:r2", "native-1:r1"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    assert [m["text"] for m in agent_messages(ctx)] == [ASK, "Strict, then: say why."]


@pytest.mark.parametrize("router,state", [
    ({"handled": True, "status": "refused", "reason": "draft_mismatch", "op": "no-then-chat"}, "open"),
    ({"handled": True, "status": "unconfirmed", "reason": "draft_mismatch", "op": "no-then-chat"}, "uncertain"),
    ({"handled": True, "status": "awaiting_confirmation", "reason": None, "op": "no-then-chat"},
     "awaiting_confirmation"),
    ({"handled": True, "status": "refused", "reason": "changed", "op": "no-then-chat"}, "refused"),
])
def test_draft_mismatch_and_refusals_write_no_message(tmp_path, router, state):
    ctx, d = setup(tmp_path)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=router, state=state)
    assert messages(ctx) == [] and continuations(ctx) == [] and ctx.programs.agent_deck_sends() == []
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"]) == ("done_for_now", None)
    assert get_item(ctx.db, PERMISSION_ID)["answer"]["text"] == TEXT


# `expired` (C8.1, C8.2, C8.8): the dialog's own timer was about to deny it, so R8 typed no Enter. Nothing was entered:
# the write is Not sent, the item goes out with its question, and the session's chat takes John's messages again.

EXPIRED = {"handled": True, "status": "expired", "reason": None, "op": "no-then-chat", "row_status": "expired",
           "body_typed": False, "replayed": False}


def expired_row(d):
    return RouterRow(**{**ROWS[PERMISSION_QID], "status": "expired", "reply": f"app:{d}:chat:{MID}",
                        "result": "Q:4e7a1c9b0d2f: the dialog's timer was about to deny it; no Enter sent."})


def not_sent_and_free(ctx, d):
    """What an expired No, then chat leaves: the item closed with its question, its receipt Not sent, John's text in
    no message and sent nowhere, his text still on the answer for the sheet; and the chat takes a message again."""
    item = get_item(ctx.db, PERMISSION_ID)
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("resolved_elsewhere", None, "question_gone")
    assert (item["answer"]["receipt"]["state"], item["answer"]["receipt"]["code"], item["answer"]["text"]) == (
        "refused", "not_sent", TEXT)
    assert answers_receipt(ctx, d) == ("chat", item["answer"]["receipt"])
    assert messages(ctx) == [] and continuations(ctx) == [] and ctx.programs.agent_deck_sends() == []
    assert dialog.held_chat_of(ctx.db, WORKER) is None
    ((status, _),) = calls(ctx, d, (f"/v1/chats/{CHAT}/messages", msg()))
    assert status == 202 and [m["from"] for m in messages(ctx)] == ["john"]


def test_an_expired_no_then_chat_is_not_sent_and_frees_the_sessions_chat(tmp_path):
    ctx, d = setup(tmp_path)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=EXPIRED, state="resolved_elsewhere")
    assert [record["status"] for record in records(ctx, "router-call")] == ["calling", "expired"]
    not_sent_and_free(ctx, d)


@pytest.mark.parametrize("by", ["tick", "start"])
def test_a_no_then_chat_left_sending_is_settled_by_its_expired_row(tmp_path, by):
    # as a gateway that read the status as a malformed reply left it: `sending`, and every message to the chat 409
    ctx, d = setup(tmp_path)
    sending_held_chat(ctx, d, PERMISSION_ID, TEXT)
    ((status, body),) = calls(ctx, d, (f"/v1/chats/{CHAT}/messages", msg(mid=EARLIER_MID)))
    assert (status, body["error"]["code"]) == (409, "already_answered")
    ctx.rows[PERMISSION_QID] = row = expired_row(d)
    if by == "tick":
        tick(ctx, CTX_NOW + 5, [row])
    else:
        run(startup(ctx))
    not_sent_and_free(ctx, d)


def test_a_no_then_chat_message_keeps_the_held_chats_receipt(tmp_path):
    ctx, d = setup(tmp_path)
    sent = apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=False))
    run(until(lambda: (john_message(ctx, d) or {}).get("delivery", {}).get("state") == "sent"))
    ((status, replayed),) = calls(ctx, d, (f"/v1/items/{PERMISSION_ID}/chat", sent))
    assert (status, replayed["replayed"], replayed["receipt"]["state"]) == (202, True, "recorded")
    assert john_message(ctx, d)["delivery"]["state"] == "sent"
    assert answers_receipt(ctx, d)[0] == "chat"


@pytest.mark.parametrize("typed", [True, False])
def test_no_then_chat_reply_is_not_after_other_input(tmp_path, typed):
    # an earlier gateway send to the session took its prompt as native-1:r1; the dialog's No, then its interrupt
    # record (native-1:r2), come before the reply's prompt: the gateway's own write, never other input (C3.3, C2.2)
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}), (f"/v1/chats/{CHAT}/messages", msg(mid=EARLIER_MID)),
          tick=CTX_NOW + 4)
    ctx.programs.polls.append(answered("Earlier reply.", "native-1:r1", "native-1:r0"))
    assert run(match_replies(ctx, CTX_NOW + 10)) == 1
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=typed))
    run(until(lambda: any(row["state"] == "sent" for row in sends(ctx))))
    ctx.programs.polls.append(answered("Running the fast tests.", "native-1:r3", "native-1:r2"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    newest = agent_messages(ctx)[-1]
    assert (newest["text"], newest["after_other_input"]) == ("Running the fast tests.", False)
    assert json.loads(sends(ctx)[-1]["baseline"])["request_id"] == "native-1:r3"  # it serves the next comparison


# Settled from the row, and at a restart (C3.3, C8.8; the coordinator's ruling on Task 8).

def sending_held_chat(ctx, d, item_id, text):
    """The held Chat on `item_id` accepted, its hold applied and the item `sending`, as its applier leaves it before
    the router's call returns."""
    ((status, body),) = calls(ctx, d, chat_of(ctx, item_id, text=text))
    assert status == 202
    with txn(ctx.db):
        ctx.db.execute("UPDATE holds SET state = 'applied' WHERE hold_id = ?", (body["hold_id"],))
        put_item(ctx.db, _sending(get_item(ctx.db, item_id), new_receipt("sending", None, "Sending", CTX_NOW)),
                 CTX_NOW, ctx.tag_key)


def recorded_row(qid, d, result):
    return RouterRow(**{**ROWS[qid], "status": "recorded", "reply": f"app:{d}:chat:{MID}", "result": result,
                        "choice": 3 if qid == PERMISSION_QID else 4})


UNCERTAIN = ("held_uncertain", "Held: input may have landed; check the session")


@pytest.mark.parametrize("result,delivery", [
    ("Q:4e7a1c9b0d2f: chose 3 with typed text. The dialog closed.", NO_REPLY),  # typed, and no baseline to match by
    ("Q:4e7a1c9b0d2f: chose 3. The dialog closed.", UNCERTAIN),  # a plain No's line, or a copy without F7's words
    (None, UNCERTAIN),
])
def test_a_no_then_chat_settled_from_the_row_takes_the_rows_word(tmp_path, result, delivery):
    # withdrawal's rule 1 settles the row recorded, for a write whose applier took no baseline: typed exactly when the
    # row says so, else held_uncertain, and never sent by the gateway itself
    ctx, d = setup(tmp_path)
    sending_held_chat(ctx, d, PERMISSION_ID, TEXT)
    sources = FakeSources(now=CTX_NOW + 5, router_rows=[recorded_row(PERMISSION_QID, d, result)],
                          sessions={s.id: s for s in ctx.catalog.sessions().values()},
                          hosts={"hera": HostState(True, 0.0, CTX_NOW)})
    run(Engine(ctx, sources).tick())
    item = get_item(ctx.db, PERMISSION_ID)
    assert (item["state"], item["reason"]["text"]) == ("answered", "Answered 3, then chat")
    john = john_message(ctx, d)
    assert (john["delivery"]["state"], john["delivery"]["line"], john["delivery"]["resend"]) == (*delivery, False)
    assert [m["text"] for m in agent_messages(ctx)] == [f"{PERMISSION_ASK}\n\n{COMMAND}"]
    assert ctx.programs.agent_deck_sends() == [] and continuations(ctx) == []
    assert answers_receipt(ctx, d) == ("chat", {**answers_receipt(ctx, d)[1], "state": "recorded"})
    run(Engine(ctx, sources).tick())  # settled once
    assert len(agent_messages(ctx)) == 1


BASELINE = {"identity": {"session": WORKER, "tool": "claude", "thread": "t-1"}, "state": {"cursor": 1}}


@pytest.mark.parametrize("kept", [True, False])
def test_a_held_chat_cut_off_by_a_stop_is_settled_from_its_row_at_the_start(tmp_path, kept):
    # the stop came while the router was at the dialog: with the baseline that the applier kept with the write
    # before its call, the start's settle makes the continuation too; with none, the message ends at once
    ctx, d = setup(tmp_path)
    sending_held_chat(ctx, d, PERMISSION_ID, TEXT)
    if kept:
        dialog.keep_baseline(ctx.db, d, MID, BASELINE)
    ctx.rows[PERMISSION_QID] = recorded_row(PERMISSION_QID, d, "Q:4e7a1c9b0d2f: chose 3 with typed text. The dialog "
                                                               "closed.")
    run(startup(ctx))
    assert get_item(ctx.db, PERMISSION_ID)["state"] == "answered"
    assert john_message(ctx, d)["delivery"]["state"] == ("sent" if kept else "held_no_reply")
    assert [(row["message_id"], json.loads(row["baseline"])) for row in continuations(ctx)] == (
        [(MID, {**BASELINE, "own_write": True})] if kept else [])
    assert [m["text"] for m in agent_messages(ctx)] == [f"{PERMISSION_ASK}\n\n{COMMAND}"]
    assert ctx.programs.agent_deck_sends() == [] and ctx.programs.launched("router") == []


def without_choice(ctx, item_id):
    """The item's answer with no `choice`, as a write accepted before the call refused an unread row left it."""
    with txn(ctx.db):
        item = get_item(ctx.db, item_id)
        item["answer"]["choice"] = None
        put_item(ctx.db, item, CTX_NOW, ctx.tag_key)


def test_a_recorded_no_then_chat_with_no_stored_choice_closes_by_the_rows_number(tmp_path):
    # the key of `Answered {key}, then chat` is the row's number in the payload the router was sent, made from the
    # row read when the hold fell due, never the stored choice (C8.8)
    ctx, d = setup(tmp_path)
    ctx.programs.router.append(recorded("no-then-chat", body_typed=True))
    ((status, _),) = calls(ctx, d, chat_of(ctx, PERMISSION_ID, text=TEXT))
    assert status == 202
    without_choice(ctx, PERMISSION_ID)
    run(ctx.holds.tick(CTX_NOW + 4))
    item = get_item(ctx.db, PERMISSION_ID)
    assert (item["state"], item["reason"]["text"]) == ("answered", "Answered 3, then chat")
    assert item["answer"]["choice"] == "3"  # and the item's answer takes it
    assert john_message(ctx, d)["delivery"]["state"] == "sent" and len(agent_messages(ctx)) == 1


def test_a_no_then_chat_with_no_stored_choice_is_settled_at_the_start_by_the_rows_choice(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, d = setup(tmp_path)
    sending_held_chat(ctx, d, PERMISSION_ID, TEXT)
    without_choice(ctx, PERMISSION_ID)
    ctx.rows[PERMISSION_QID] = recorded_row(PERMISSION_QID, d, "Q:4e7a1c9b0d2f: chose 3 with typed text. The dialog "
                                                               "closed.")
    run(startup(ctx))
    item = get_item(ctx.db, PERMISSION_ID)
    assert (item["state"], item["reason"]["text"]) == ("answered", "Answered 3, then chat")
    assert "startup.settle_failed" not in caplog.text


def asks(ctx):
    """What the chat serves as its question: its `ask`, its quick replies, and its newest agent message's own `ask`."""
    chat = get_item(ctx.db, CHAT)
    return chat["ask"], chat["chat"]["quick_replies"], agent_messages(ctx)[-1]["ask"]


TYPED_ROW = "Q:4e7a1c9b0d2f: chose 3 with typed text. The dialog closed."


@pytest.mark.parametrize("path", ["typed", "direct", "no_baseline", "row", "start"])
def test_the_chat_a_no_then_chat_opens_asks_nothing_until_the_session_does(tmp_path, path):
    # the chat opens on the dialog's question, which John has just refused: no Yes and No under it (C1.2: the chips
    # are the newest agent message's own ask, and that message has none)
    ctx, d = setup(tmp_path)
    if path == "row":
        sending_held_chat(ctx, d, PERMISSION_ID, TEXT)
        run(Engine(ctx, FakeSources(now=CTX_NOW + 5, router_rows=[recorded_row(PERMISSION_QID, d, TYPED_ROW)],
                                    sessions={s.id: s for s in ctx.catalog.sessions().values()},
                                    hosts={"hera": HostState(True, 0.0, CTX_NOW)})).tick())
    elif path == "start":
        sending_held_chat(ctx, d, PERMISSION_ID, TEXT)
        ctx.rows[PERMISSION_QID] = recorded_row(PERMISSION_QID, d, TYPED_ROW)
        run(startup(ctx))
    else:
        if path == "no_baseline":
            ctx.programs.snapshot = {"outcome": "held", "reason": "No active request within snapshot window"}
        apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=path != "direct"))
        if path == "direct":
            run(until(lambda: (john_message(ctx, d) or {}).get("delivery", {}).get("state") == "sent"))
    assert agent_messages(ctx)[-1]["text"].startswith(PERMISSION_ASK)
    assert asks(ctx) == (None, [], None)
    run(Engine(ctx, FakeSources(now=CTX_NOW + 9, sessions={s.id: s for s in ctx.catalog.sessions().values()},
                                hosts={"hera": HostState(True, 0.0, CTX_NOW)})).tick())
    assert asks(ctx) == (None, [], None)  # and a tick leaves it so


def test_the_sessions_next_turn_sets_the_chats_question_and_chips(tmp_path):
    ctx, d = setup(tmp_path)
    card(ctx, MENU_ID, "poll", "menu", MENU_SNAPSHOT, ALL, ask="Should I use the strict policy?")
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    run(until(lambda: continuations(ctx)))
    assert asks(ctx) == (None, [], None)  # a menu's question that reads as a yes/no gives no chips either
    ctx.programs.polls.append(answered("The strict policy is slower.\n\nShall I use it anyway?", "native-1:r2",
                                       "native-1:r1"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    assert asks(ctx) == ("Shall I use it anyway?", ["Yes", "No"], "Shall I use it anyway?")


# A continuation's reply is what the session said after John's write (C3.3, design §7.5): the copy's continuation
# snapshot keeps the open turn's text so far in its state, and a completed poll gives that text with the follow-up
# after it. The text the baseline held is cut from the front, before the chat's ask, chips and risk are derived.

BEFORE = ("I'll start by reading the loader. Should I also touch the cache?\n\nThe loader has three entry points; "
          "the last one runs rm -rf legacy/.\n\nNow I need a decision.")
FOLLOW_UP = "Understood. Tell me what to clarify."


def snapshot_holding(text, cursor=1):
    return {"outcome": "pending", "state": {"cursor": cursor, "machine": {"content": text}}}


@pytest.mark.parametrize("item_id,text", [(MENU_ID, None), (PERMISSION_ID, TEXT)])
@pytest.mark.parametrize("polls", [0, 2])
def test_a_continuations_reply_is_what_the_session_said_after_the_write(tmp_path, item_id, text, polls):
    ctx, d = setup(tmp_path)
    ctx.programs.snapshot = snapshot_holding(BEFORE)
    op = "chat" if text is None else "no-then-chat"
    apply(ctx, d, item_id, text=text, router=recorded(op, **({} if text is None else {"body_typed": True})))
    run(until(lambda: continuations(ctx)))
    for n in range(polls):  # polls that land in the reply, their state's content grown past the baseline's
        ctx.programs.polls.append(snapshot_holding(BEFORE + "\n\nUnderstood.", cursor=2 + n))
        assert run(match_replies(ctx, CTX_NOW + 10 + n)) == 0
    ctx.programs.polls.append(answered(f"{BEFORE}\n\n{FOLLOW_UP}", "native-1:r2", "native-1:r1"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    newest = agent_messages(ctx)[-1]
    assert (newest["text"], newest["ask"]) == (FOLLOW_UP, None)
    chat = get_item(ctx.db, CHAT)
    assert (chat["ask"], chat["chat"]["quick_replies"], chat["risk"]["level"]) == (None, [], "routine")
    assert BEFORE not in json.dumps(messages(ctx))


def test_a_continuations_reply_that_asks_gives_the_chat_its_question_from_the_follow_up_alone(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.programs.snapshot = snapshot_holding(BEFORE)
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    run(until(lambda: continuations(ctx)))
    ctx.programs.polls.append(answered(f"{BEFORE}\n\nThe strict policy is slower.\n\nShall I use it anyway?",
                                       "native-1:r2", "native-1:r1"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    assert asks(ctx) == ("Shall I use it anyway?", ["Yes", "No"], "Shall I use it anyway?")
    assert agent_messages(ctx)[-1]["text"] == "The strict policy is slower.\n\nShall I use it anyway?"


@pytest.mark.parametrize("content", ["Understood. Tell me what to clarify.",  # a reader that replaces the content
                                     BEFORE[5:] + "\n\nUnderstood."])  # or one that holds another text before it
def test_a_reply_that_does_not_begin_with_the_baselines_text_is_kept_whole(tmp_path, content):
    ctx, d = setup(tmp_path)
    ctx.programs.snapshot = snapshot_holding(BEFORE)
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    run(until(lambda: continuations(ctx)))
    ctx.programs.polls.append(answered(content, "native-1:r2", "native-1:r1"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    assert agent_messages(ctx)[-1]["text"] == content


def test_a_session_that_says_nothing_after_the_write_adds_no_message(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.programs.snapshot = snapshot_holding(BEFORE)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=True))
    run(until(lambda: continuations(ctx)))
    ctx.programs.polls.append(answered(BEFORE, "native-1:r2", "native-1:r1"))
    assert run(match_replies(ctx, CTX_NOW + 30)) == 1
    assert len(agent_messages(ctx)) == 1 and john_message(ctx, d)["delivery"]["state"] == "replied"
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "john"


def test_a_late_continuations_reply_is_trimmed_too(tmp_path):
    # held for want of a reply in its hour and polled again (C2.2): the same cut
    ctx, d = setup(tmp_path)
    ctx.programs.snapshot = snapshot_holding(BEFORE)
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    run(until(lambda: continuations(ctx)))
    assert run(match_replies(ctx, CTX_NOW + 3700)) == 0 and continuations(ctx)[0]["state"] == "held"
    ctx.programs.polls.append(answered(f"{BEFORE}\n\n{FOLLOW_UP}", "native-1:r2", "native-1:r1"))
    ctx.clock.advance(400)
    assert run(match_replies(ctx, CTX_NOW + 4100)) == 1
    assert agent_messages(ctx)[-1]["text"] == FOLLOW_UP


def test_a_direct_sends_reply_is_never_trimmed(tmp_path):
    # a send of the direct route names its prompt, and its reply is the turn that answers it: nothing is cut,
    # whatever its prompt-mode baseline held
    ctx, d = setup(tmp_path)
    ctx.programs.snapshot = snapshot_holding("An earlier turn.")
    calls(ctx, d, ("/v1/chats", {"session": WORKER}), (f"/v1/chats/{CHAT}/messages", msg()), tick=CTX_NOW + 4)
    ctx.programs.polls.append(answered("An earlier turn.\n\nAnd more.", "native-1:r1", "native-1:r0"))
    assert run(match_replies(ctx, CTX_NOW + 10)) == 1
    assert agent_messages(ctx)[-1]["text"] == "An earlier turn.\n\nAnd more."


# The applier's own path to a recorded No, then chat that cannot tell whether R8 typed the text (C3.3, C8.8): John's
# text is never sent by the gateway itself, which would type it into the session a second time.

def prompted_sends(ctx):
    return [row for row in sends(ctx) if row["prompt"] != ""]


@pytest.mark.parametrize("result,delivery", [
    (TYPED_ROW, ("sent", "Sent; no reply matched yet")),
    ("Q:4e7a1c9b0d2f: chose 3. The dialog closed.", UNCERTAIN),
    (None, UNCERTAIN),
])
def test_a_no_then_chat_whose_call_timed_out_is_settled_from_its_row_and_never_sent(tmp_path, result, delivery):
    # the call ran R1's whole timeout and told nothing; the row, pending when the payload was made, reads recorded
    # under the write's own reply once the router was at work
    ctx, d = setup(tmp_path)
    ctx.read_row = lambda qid: (recorded_row(qid, d, result) if ctx.programs.launched("router")
                                and qid == PERMISSION_QID else ctx.rows.get(qid))
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=RunResult(-9, None, 0, "", True))
    item = get_item(ctx.db, PERMISSION_ID)
    assert (item["state"], item["reason"]["text"]) == ("answered", "Answered 3, then chat")
    john = john_message(ctx, d)
    assert (john["delivery"]["state"], john["delivery"]["line"]) == delivery
    assert ctx.programs.agent_deck_sends() == [] and prompted_sends(ctx) == []
    assert [row["message_id"] for row in continuations(ctx)] == [MID if delivery[0] == "sent" else None]
    assert len(ctx.programs.launched("router")) == 1


@pytest.mark.parametrize("extra", [{}, {"body_typed": None}, {"body_typed": "false"}, {"body_typed": 0}])
def test_a_recorded_no_then_chat_that_does_not_say_whether_it_typed_is_never_sent(tmp_path, extra):
    # `body_typed` is read only as a boolean (C8.8): absent, null or anything else is unknown, never "not typed"
    ctx, d = setup(tmp_path)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", **extra))
    john = john_message(ctx, d)
    assert (john["delivery"]["state"], john["delivery"]["line"]) == UNCERTAIN
    assert ctx.programs.agent_deck_sends() == [] and prompted_sends(ctx) == []
    assert [row["message_id"] for row in continuations(ctx)] == [None]


# The sweep (C3.3): a held Chat that closed its item answered while its chat was never opened on the question.

def failing_once(monkeypatch):
    """`dialog.chat_recorded` failing at its first call, as a store locked past its busy timeout fails it, and then
    as it is."""
    real, failed = dialog.chat_recorded, []
    def recorded_once(*args, **kwargs):
        if not failed:
            failed.append(True)
            raise sqlite3.OperationalError("database is locked")
        return real(*args, **kwargs)
    monkeypatch.setattr(dialog, "chat_recorded", recorded_once)


def tick(ctx, at, rows=()):
    """One tick of a new engine at `at`, the router's store holding `rows`."""
    run(Engine(ctx, FakeSources(now=at, router_rows=list(rows), hosts={"hera": HostState(True, 0.0, CTX_NOW)},
                                sessions={s.id: s for s in ctx.catalog.sessions().values()})).tick())


ANOTHERS = "app:aaaaaaaaaaaa:chat:1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"  # the reply of another device's held Chat


@pytest.mark.parametrize("by", ["tick", "start"])
@pytest.mark.parametrize("typed,result,reply,delivery,carried", [
    (True, TYPED_ROW, None, ("sent", "Sent; no reply matched yet"), MID),
    # the row cannot tell: never sent again
    (False, "Q:4e7a1c9b0d2f: chose 3. The dialog closed.", None, UNCERTAIN, None),
    # the row is another write's: its word on what was typed is not this write's, whatever R8 told the applier
    (True, TYPED_ROW, ANOTHERS, UNCERTAIN, None),
])
def test_a_recorded_no_then_chat_whose_chat_write_failed_is_swept(tmp_path, monkeypatch, typed, result, reply,
                                                                  delivery, carried, by):
    # the router's record closes the item in one transaction and the chat's write is another: a failure between
    # them left "Answered 3, then chat" with John's text in no message. The sweep opens the chat by the row's word,
    # and takes that word only from a row whose reply is the write's own
    ctx, d = setup(tmp_path)
    failing_once(monkeypatch)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=typed))
    item = get_item(ctx.db, PERMISSION_ID)
    assert (item["state"], item["reason"]["text"]) == ("answered", "Answered 3, then chat") and messages(ctx) == []
    row = recorded_row(PERMISSION_QID, d, result)
    ctx.rows[PERMISSION_QID] = row = row if reply is None else dataclasses.replace(row, reply=reply)
    if by == "tick":
        tick(ctx, CTX_NOW + 5, [row])
    else:
        run(startup(ctx))
    john = john_message(ctx, d)
    assert (john["text"], john["delivery"]["state"], john["delivery"]["line"]) == (TEXT, *delivery)
    assert [m["text"] for m in agent_messages(ctx)] == [f"{PERMISSION_ASK}\n\n{COMMAND}"]
    assert get_item(ctx.db, CHAT)["stream"] is not None and ctx.programs.agent_deck_sends() == []
    assert [row["message_id"] for row in continuations(ctx)] == [carried]  # the baseline was kept
    tick(ctx, CTX_NOW + 10, [row])  # swept once
    assert len(agent_messages(ctx)) == 1 and len(continuations(ctx)) == 1


def test_a_write_the_sweep_cannot_settle_is_logged_once_and_again_when_its_error_changes(tmp_path, monkeypatch,
                                                                                         caplog):
    # the sweep runs at every tick: a write that keeps failing says so once in the process, and again only when it
    # fails otherwise, never once a tick for as long as its item is stored
    caplog.set_level("INFO", logger="agent_inbox")
    monkeypatch.setattr(dialog, "_SWEEP_FAILED", {})
    ctx, d = setup(tmp_path)
    locked = sqlite3.OperationalError("database is locked")
    failures = [locked] * 4 + [ValueError("no such message")] * 2  # the first is the applier's own
    real = dialog.chat_recorded
    def recorded_later(*args, **kwargs):
        if failures:
            raise failures.pop(0)
        return real(*args, **kwargs)
    monkeypatch.setattr(dialog, "chat_recorded", recorded_later)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=True))
    ctx.rows[PERMISSION_QID] = row = recorded_row(PERMISSION_QID, d, TYPED_ROW)
    def said():
        lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
        return [(line["message"], line["error"]) for line in lines if line["event"] == "chat.sweep_failed"]
    for n in range(1, 4):
        tick(ctx, CTX_NOW + 5 * n, [row])
    assert said() == [(MID, "operationalerror")] and messages(ctx) == []
    for n in range(4, 6):
        tick(ctx, CTX_NOW + 5 * n, [row])
    assert said() == [(MID, "operationalerror"), (MID, "valueerror")]
    tick(ctx, CTX_NOW + 30, [row])  # and the write settles: nothing is kept of its failures
    assert john_message(ctx, d)["text"] == TEXT and dialog._SWEEP_FAILED == {} and len(said()) == 2


def test_a_recorded_menu_chat_whose_chat_write_failed_is_swept(tmp_path, monkeypatch):
    ctx, d = setup(tmp_path)
    failing_once(monkeypatch)
    apply(ctx, d, MENU_ID, router=recorded("chat"))
    assert messages(ctx) == [] and get_item(ctx.db, CHAT)["stream"] is None
    tick(ctx, CTX_NOW + 5)
    assert [m["text"] for m in agent_messages(ctx)] == [ASK] and len(continuations(ctx)) == 1
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "agent"


def test_a_held_chat_that_rule_1_closes_while_its_call_is_in_flight_waits_for_the_call(tmp_path):
    # rule 1 reads the row recorded while this process's call of the router is still out: the applier opens the chat
    # once its call returns, by R8's own word, so neither rule 1 nor the sweep opens it meanwhile; a call that then
    # ends without that, as one whose reply told nothing, leaves the chat to the sweep
    ctx, d = setup(tmp_path)
    sending_held_chat(ctx, d, PERMISSION_ID, TEXT)
    row = recorded_row(PERMISSION_QID, d, TYPED_ROW)
    ctx.rows[PERMISSION_QID] = row
    router._CALLS[(d, MID)] = ctx.clock.monotonic()
    try:
        tick(ctx, CTX_NOW + 5, [row])
        assert get_item(ctx.db, PERMISSION_ID)["state"] == "answered" and messages(ctx) == []
    finally:
        del router._CALLS[(d, MID)]
    tick(ctx, CTX_NOW + 10, [row])
    assert john_message(ctx, d)["delivery"]["state"] == "held_no_reply"  # typed, by the row, with no baseline kept
    assert len(agent_messages(ctx)) == 1


def test_the_sweep_leaves_what_is_not_a_recorded_held_chat(tmp_path):
    # an answered Reply, a held Chat refused or undone, one still on its way, and one whose chat is gone: none is
    # opened, and the sweep reads no router row for them
    ctx, d = setup(tmp_path)
    digest = get_item(ctx.db, MENU_ID)["display_digest"]
    ctx.programs.router.append({"handled": True, "status": "recorded", "reason": None, "op": "text"})
    calls(ctx, d, (f"/v1/items/{MENU_ID}/reply", {"message_id": OTHER_MID, "text": "Strict.", "display_digest": digest,
                                                   "hold_ms": 0}),
          until_done=lambda: get_item(ctx.db, MENU_ID)["state"] == "answered")
    apply(ctx, d, PERMISSION_ID, text=TEXT, state="refused",
          router={"handled": True, "status": "refused", "reason": "changed", "op": "no-then-chat"})
    read = []
    ctx.read_row = lambda qid: read.append(qid)
    assert run(dialog.sweep_recorded(ctx, CTX_NOW + 5)) == 0
    assert messages(ctx) == [] and read == []


def test_restart_settles_an_orphaned_no_then_chat_message_held_unsent(tmp_path, monkeypatch, caplog):  # Review Focus 5
    # a no-then-chat message stored sending with no conductor_sends row, its only row of answers the held Chat's (op
    # chat, its payload naming no route): the stop came between the router's record and the direct route's send
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, d = setup(tmp_path)
    async def cut_off(*args, **kwargs):
        return None
    monkeypatch.setattr(dialog, "send_message", cut_off)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=False))
    assert john_message(ctx, d)["delivery"]["state"] == "sending" and sends(ctx) == []
    run(startup(ctx))
    delivery = john_message(ctx, d)["delivery"]
    assert (delivery["state"], delivery["line"], delivery["resend"]) == (
        "held_unsent", "Held: nothing sent", True)
    assert ctx.programs.agent_deck_sends() == []
    assert "startup.message_unrouted" not in caplog.text
    assert answers_receipt(ctx, d) == ("chat", {**answers_receipt(ctx, d)[1], "state": "recorded"})
    (cut,) = [r for r in records(ctx, "conductor-send") if r["code"] == "cut_off"]
    assert (cut["message_id"], cut["send_op"]) == (MID, "chat")


def test_any_other_message_left_sending_with_no_send_stays_not_sent(tmp_path):
    ctx, d = setup(tmp_path)
    ((status, body), _) = calls(ctx, d, ("/v1/chats", {"session": WORKER}), (f"/v1/chats/{CHAT}/messages", msg()))
    assert status == 200
    message = john_message(ctx, d, OTHER_MID)
    with txn(ctx.db):
        put_message(ctx.db, {**message, "delivery": {**message["delivery"], "state": "sending", "hold_id": None}},
                    CTX_NOW, turn_key(app_event(d, OTHER_MID)), False)
        ctx.db.execute("UPDATE holds SET state = 'applied'")
    run(startup(ctx))
    delivery = john_message(ctx, d, OTHER_MID)["delivery"]
    assert (delivery["state"], delivery["line"], delivery["resend"]) == ("refused", "Not sent", False)


# The answer-unsigned check over the gateway's own Reply and held Chat (§12.9, SEC-8): R6 and R8 record them under
# `app:<device>:text:<message_id>` and `app:<device>:chat:<message_id>`, and the `reply` or the `chat` record that
# accepted the write signs the row, as an `answer` record signs an answer's. The one alarm for a forged answer stays
# quiet for John's own writes, and still sounds for a reply that no write of his accounts for.

def unsigned(ctx, *rows, at=CTX_NOW + 5):
    """The answer-unsigned notices open after one run of the health checks over the router's `rows`."""
    run(Health(ctx).evaluate(FakeSources(now=at, router_rows=list(rows), stewards={}).snapshot_now(), at))
    return sorted(item_id for item_id in open_ids(ctx) if item_id.startswith("pipe:answer-unsigned:"))


def row_under(qid, reply, choice):
    return RouterRow(**{**ROWS[qid], "status": "recorded", "reply": reply, "choice": choice})


def reply_of_menu(ctx, mid=MID, hold_ms=0):
    digest = get_item(ctx.db, MENU_ID)["display_digest"]
    return (f"/v1/items/{MENU_ID}/reply", {"message_id": mid, "text": "Strict.", "display_digest": digest,
                                           "hold_ms": hold_ms})


def recorded_write(ctx, d, kind):
    """A Reply, a Chat on the menu or a No, then chat, accepted over HTTP, applied and recorded by the router; and
    the row as R6 or R8 leaves it: recorded under the write's own reply, the row it chose keyed."""
    if kind == "reply":
        ctx.programs.router.append(recorded("text"))
        calls(ctx, d, reply_of_menu(ctx), until_done=lambda: get_item(ctx.db, MENU_ID)["state"] == "answered")
        return row_under(MENU_QID, f"app:{d}:text:{MID}", 3)
    if kind == "chat":
        apply(ctx, d, MENU_ID, router=recorded("chat"))
        return row_under(MENU_QID, f"app:{d}:chat:{MID}", 4)
    apply(ctx, d, PERMISSION_ID, text=TEXT, router=recorded("no-then-chat", body_typed=True))
    return row_under(PERMISSION_QID, f"app:{d}:chat:{MID}", 3)


@pytest.mark.parametrize("kind", ["reply", "chat", "no-then-chat"])
def test_a_recorded_reply_or_held_chat_raises_no_unsigned_notice(tmp_path, kind):
    ctx, d = setup(tmp_path)
    row = recorded_write(ctx, d, kind)
    assert unsigned(ctx, row) == []
    assert unsigned(ctx, row, at=CTX_NOW + 10) == []  # nor at a later tick


@pytest.mark.parametrize("path", ["text", "chat"])
def test_a_text_or_chat_reply_that_no_write_accounts_for_is_unsigned(tmp_path, path):
    ctx, d = setup(tmp_path)
    assert unsigned(ctx, row_under(MENU_QID, f"app:{d}:{path}:{MID}", 3)) == ["pipe:answer-unsigned:1"]


@pytest.mark.parametrize("kind,path,choice", [
    ("reply", "chat", 3), ("reply", "screen", 3),  # a Reply's id under another path than the Reply's
    ("chat", "text", 4), ("chat", "keyboard", 4), ("no-then-chat", "text", 3),
    ("reply", "text", 2), ("chat", "chat", 1), ("no-then-chat", "chat", 1),  # keyed with another row than it chose
])
def test_a_write_signs_only_its_own_path_and_the_row_it_chose(tmp_path, kind, path, choice):
    ctx, d = setup(tmp_path)
    row = recorded_write(ctx, d, kind)
    forged = RouterRow(**{**row.__dict__, "reply": f"app:{d}:{path}:{MID}", "choice": choice})
    assert unsigned(ctx, forged) == ["pipe:answer-unsigned:1"]


def test_a_reply_that_john_undid_signs_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            placed = await (await post(c, d, *reply_of_menu(ctx, hold_ms=3000))).json()
            r = await signed(c, "DELETE", f"/v1/holds/{placed['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
    run(go())
    assert unsigned(ctx, row_under(MENU_QID, f"app:{d}:text:{MID}", 3)) == ["pipe:answer-unsigned:1"]


def test_an_answers_id_under_a_reply_path_signs_nothing(tmp_path):
    # the binding runs both ways: an answer's `answer` record signs `screen`, `swipe` and `keyboard` alone
    ctx, d = setup(tmp_path)
    digest = get_item(ctx.db, MENU_ID)["display_digest"]
    ctx.programs.router.append({"handled": True, "status": "recorded", "reason": None})
    ((status, _),) = calls(
        ctx, d, (f"/v1/items/{MENU_ID}/answer", {
            "answer_id": MID, "choice": "1", "condition": None, "display_digest": digest, "given_at": ts(CTX_NOW),
            "hold_ms": 0, "outbox": False, "path": "screen"}),
        until_done=lambda: get_item(ctx.db, MENU_ID)["state"] == "answered")
    assert status == 202
    assert unsigned(ctx, row_under(MENU_QID, f"app:{d}:screen:{MID}", 1)) == []
    assert unsigned(ctx, row_under(MENU_QID, f"app:{d}:text:{MID}", 1),
                    at=CTX_NOW + 10) == ["pipe:answer-unsigned:1"]
