# gateway/tests/test_chat_shape.py
import dataclasses, json
from pathlib import Path
import pytest
from agent_inbox.canonical import canonical_json
from agent_inbox.clock import ts
from agent_inbox.model import ITEM_KEYS
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.readers.stewards import StewardReader
from agent_inbox.shape.chats import (prose_ask, quick_replies, delivery_of, shape_discussion_chat, shape_conductor_chat,
                                     shape_session_chat, age_text)

FIX = Path(__file__).parent / "fixtures"
TZ = "America/Los_Angeles"
NOW = 1794090005.0
D = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/ingest-worker-3", identity={"session": "c3d4e5f6-1794010000"},
               context="I found two layouts. Which constraints matter to you for the archive format?", state="active",
               thread=None, created=NOW - 3600, request="r1")

def turn(event, state, **kw):
    base = dict(event=event, discussion=D.id, body="Append speed most.", state=state, created=NOW - 600, result=None,
                wait=None, wait_at=None, sent_at=None, hold=None, request=None)
    return Turn(**{**base, **kw})

def test_ask_and_quick_replies():
    assert prose_ask("I found two ways. Which constraints matter to you: size or speed?") == "Which constraints matter to you: size or speed?"
    assert prose_ask("All done.") is None
    assert quick_replies("Shall I also migrate the 2025 archive now?") == ["Yes", "No"] and quick_replies("Which one?") == []
    assert (age_text(600), age_text(7500)) == ("10 min", "2 h 5 min")

@pytest.mark.parametrize("t,state,line", [
    (turn("e", "received", created=NOW - 30), "saved", "Saved"),
    (turn("e", "received", wait="queue-source", wait_at=NOW - 5), "waiting", "Saved; the session is working · 10 min"),
    (turn("e", "received", wait="queue-prior", wait_at=NOW - 5), "waiting", "Waiting for your previous message"),
    (turn("e", "received", created=NOW - 130), "not_picked_up", "Not yet picked up: check the bridge"),
    (turn("e", "submitting"), "sending", "Sending"),
    (turn("e", "waiting", sent_at=1794090005.0), "sent", "Sent 14:20:05"),
    (turn("e", "held", hold="not-sent"), "held_unsent", "Held: nothing sent"),
    (turn("e", "held", hold="uncertain"), "held_uncertain", "Held: input may have landed; check the session"),
    (turn("e", "held", hold="no-reply"), "held_no_reply", "Held: no reply yet; check the session"),
    (turn("e", "done", result="Done."), "replied", None)])
def test_delivery_table(t, state, line):
    d = delivery_of(t, NOW, TZ)
    assert (d["state"], d["line"]) == (state, line)
    assert d["resend"] is (state == "held_unsent")

def test_discussion_chat():
    discord = turn("1435990000000000000", "done", created=NOW - 3000, sent_at=NOW - 2990,
                   result="Done: day segments. Shall I also migrate the 2025 archive now?")
    app = turn("app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "received", created=NOW - 30)
    item, messages = shape_discussion_chat("c3d4e5f6-1794010000", [D], [discord, app], session=None,
                                           positron_hosts=(), tz=TZ, now=NOW)
    assert (item["id"], item["source"], item["chat"]["route"], item["chat"]["binding"]) == (
        "chat:c3d4e5f6-1794010000", "discussion", "discussion", D.id)
    assert item["chat"]["turn"] == "agent" and item["chat"]["quick_replies"] == ["Yes", "No"]
    assert item["native"]["discussion_ids"] == [D.id] and item["fingerprint"] == D.id and item["positron"] is True
    assert [(k, m["from"], m["via"]) for k, m in messages] == [
        ("disc:" + D.id, "agent", None), ("turn:1435990000000000000", "john", "discord"),
        ("reply:1435990000000000000", "agent", None), ("turn:" + app.event, "john", "app")]
    assert messages[0][1]["ask"] == "Which constraints matter to you for the archive format?"
    assert messages[3][1]["delivery"]["state"] == "saved" and messages[3][1]["message_id"] == "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    assert (messages[0][1]["at"], messages[2][1]["at"]) == (ts(D.created), ts(NOW - 2990))
    assert item["since"] == item["chat"]["last_agent_at"] == ts(NOW - 2990) and item["chat"]["live_line"] is None
    running = dataclasses.replace(parse_session(json.loads((FIX / "catalog_list.json").read_text())[1], "hera", None),
                                  id="c3d4e5f6-1794010000")
    live, _ = shape_discussion_chat("c3d4e5f6-1794010000", [D], [discord, app], session=running,
                                    positron_hosts=(), tz=TZ, now=NOW)
    assert live["chat"]["live_line"] == "bash Arm the 15-minute steward tick"

def test_remote_sent_line_until_proven():
    sent = turn("app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "waiting", sent_at=1794090005.0)
    _, messages = shape_discussion_chat("c3d4e5f6-1794010000", [dataclasses.replace(D, location="andoria-08/glm-5.2")], [sent],
                                        session=None, positron_hosts=(), tz=TZ, now=NOW, remote_unproven=True)
    assert messages[-1][1]["delivery"]["line"] == "Sent 14:20:05 · outcome may be unconfirmed"

def test_chat_text_is_sanitized():
    t = turn("1435990000000000000", "done", sent_at=NOW - 10, result="Set ghp_" + "A1b2C3d4" * 5 + "\U0000200b now.")
    _, messages = shape_discussion_chat("c3d4e5f6-1794010000", [D], [t], session=None, positron_hosts=(), tz=TZ, now=NOW)
    assert messages[2][1]["text"] == "Set ghp_⟨masked 44⟩C3d4 now."


# Beyond the brief's tests: the rules of its Step 3, its ruling and the controller's notes that those leave unpinned.

SESSION = "c3d4e5f6-1794010000"
APP = "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
ROWS = json.loads((FIX / "catalog_list.json").read_text())
SECRET = "ghp_" + "A1b2C3d4" * 5  # a GitHub token of 44 characters, which the sanitizer masks to MASKED
MASKED = "ghp_⟨masked 44⟩C3d4"
STEWARD = StewardReader(FIX / "conductor").scan()["nix-steward"]
CONDUCTOR = parse_session(ROWS[2], "hera", None)  # conductor-nix-steward, 5e6f7a8b-1794003600
DAY = 86400


def catalogued(index, **kw):
    """The fixture's session `index`, made the session of these chats."""
    return dataclasses.replace(parse_session(ROWS[index], "hera", None), id=SESSION, **kw)


def chat(discussions=(D,), turns=(), **kw):
    args = dict(session=None, positron_hosts=(), tz=TZ, now=NOW)
    return shape_discussion_chat(SESSION, list(discussions), list(turns), **{**args, **kw})


@pytest.mark.parametrize("text,ask", [
    ("Shall I proceed? It takes forty minutes.", "Shall I proceed?"),  # the last question, which need not end the text
    ("Which one? Or both? Say so.", "Or both?"),
    ("Done. Is that right?\n\nThanks.", "Is that right?"),
    ("First.\n\nWhich layout do you prefer?\n", "Which layout do you prefer?"),
    ("I read it.\nWhich constraints matter:\nsize or speed?", "Which constraints matter:\nsize or speed?"),  # a wrapped sentence
    ("What?\nWhy?", "Why?"),
    ("Maybe? yes", "Maybe?"),
    ("  Which one?  ", "Which one?"),  # the ask is the sentence, and no white space of the text's
    ("Wait.  \n Which one?", "Which one?"),  # a run of white space between sentences is one break
    ("See https://x.test/a?b=1 now?", "See https://x.test/a?b=1 now?"),  # a ? with no white space after it ends nothing
    ("Is it so", None), ("All done.", None), ("Wait! Stop.", None), ("", None), ("  \n ", None), (None, None)])
def test_prose_ask(text, ask):
    assert prose_ask(text) == ask


@pytest.mark.parametrize("ask", [
    "Shall I go on?", "should i go on?", "Should I merge it?", "Do you want the long form?", "WOULD YOU LIKE a summary?",
    "Can I merge it?", "may i continue?", "May I?", "Is it okay to restart?", "Proceed?", "Proceed with the migration?",
    "Shall  I\ngo on?"])
def test_the_loose_yes_no_openers(ask):
    assert quick_replies(ask) == ["Yes", "No"]


@pytest.mark.parametrize("ask", [
    None, "", "Which one?", "What shall I do?", "Also, shall I go on?", "Proceeding with it?", "Can Isabel come?",
    "May Ibrahim go?", "Do you wanted it?", "Is it OK to go on?", "Is it so?"])
def test_no_other_ask_gets_quick_replies(ask):
    assert quick_replies(ask) == []


@pytest.mark.parametrize("seconds,text", [
    (0, "0 min"), (59, "0 min"), (60, "1 min"), (125.9, "2 min"), (3599, "59 min"), (3600, "1 h 0 min"), (3660, "1 h 1 min"),
    (7500, "2 h 5 min"), (90000, "25 h 0 min"), (-5, "0 min")])
def test_age_text(seconds, text):
    assert age_text(seconds) == text


@pytest.mark.parametrize("age,wait,wait_at,state,line", [
    (59, "queue-source", 5, "saved", "Saved"),  # a wait shows only once the turn is 60 s old
    (60, "queue-source", 5, "waiting", "Saved; the session is working · 1 min"),
    (60, "queue-prior", 5, "waiting", "Waiting for your previous message"),
    (60, "queue-editor", 5, "waiting", "Saved; a menu or a draft is open"),
    (600, "queue-source", 119, "waiting", "Saved; the session is working · 10 min"),  # the age is counted from created
    (600, "queue-source", 120, "not_picked_up", "Not yet picked up: check the bridge"),  # a heartbeat 120 s stale
    (600, "queue-prior", None, "not_picked_up", "Not yet picked up: check the bridge"),  # no heartbeat at all
    (120, None, None, "saved", "Saved"),  # not older than 120 s
    (121, None, None, "not_picked_up", "Not yet picked up: check the bridge"),
    (600, None, 5, "saved", "Saved"),  # the worker has ticked on it just now, and records no wait
    (60, "queue-other", 5, "saved", "Saved"),  # a wait that R2 does not record has no line in C11.4
    (-30, "queue-source", 5, "saved", "Saved")])  # a turn from the future (a clock skew) is only saved
def test_a_received_turn_by_its_age_and_the_workers_heartbeat(age, wait, wait_at, state, line):
    t = turn("e", "received", created=NOW - age, wait=wait, wait_at=None if wait_at is None else NOW - wait_at)
    d = delivery_of(t, NOW, TZ)
    assert (d["state"], d["line"]) == (state, line)
    assert d["wait"] == (wait if state == "waiting" else None)  # the wait is reported while the turn is waiting on it


def test_a_delivery_has_every_key_and_no_float():
    d = delivery_of(turn("e", "waiting", sent_at=NOW - 20), NOW, TZ)
    assert list(d) == ["state", "wait", "line", "hold_id", "due_at", "saved_at", "sent_at", "replied_at", "resend"]
    assert d == {"state": "sent", "wait": None, "line": "Sent 14:19:45", "hold_id": None, "due_at": None,
                 "saved_at": ts(NOW - 600), "sent_at": ts(NOW - 20), "replied_at": None, "resend": False}
    assert canonical_json(d)  # no float (C0.3)
    # Before the send there is no sent_at; R2 records no completion time, so there is no replied_at either.
    assert delivery_of(turn("e", "received"), NOW, TZ)["sent_at"] is None
    assert delivery_of(turn("e", "done", sent_at=NOW - 20, result="Done."), NOW, TZ)["replied_at"] is None


@pytest.mark.parametrize("hold,state,line", [
    ("not-sent", "held_unsent", "Held: nothing sent"),
    ("uncertain", "held_uncertain", "Held: input may have landed; check the session"),
    ("no-reply", "held_no_reply", "Held: no reply yet; check the session"),
    (None, "held_uncertain", "Held: input may have landed; check the session"),  # a turn held before R2 has no hold
    ("restarted", "held_uncertain", "Held: input may have landed; check the session")])  # one that R2 does not record
def test_a_held_turn_by_its_hold(hold, state, line):
    d = delivery_of(turn("e", "held", hold=hold, result="why it was held"), NOW, TZ)
    assert (d["state"], d["line"], d["resend"]) == (state, line, state == "held_unsent")


def test_a_state_outside_c8_3_is_held_as_uncertain():
    d = delivery_of(turn("e", "settled"), NOW, TZ)  # the cautious reading, which tells John to look, never offers a resend
    assert (d["state"], d["line"], d["resend"]) == ("held_uncertain", "Held: input may have landed; check the session", False)


def test_a_notice_turn_is_a_done_turn():
    # C8.3: the session has answered and the Discord notice is still to post; the gateway reads it exactly as `done`.
    done = delivery_of(turn("e", "done", sent_at=NOW - 20, result="Done."), NOW, TZ)
    notice = delivery_of(turn("e", "notice", sent_at=NOW - 20, result="Done."), NOW, TZ)
    assert notice == done and (notice["state"], notice["line"]) == ("replied", None)
    for state in ("ready", "done", "notice"):
        assert delivery_of(turn("e", state, result="Done."), NOW, TZ)["state"] == "replied"
    item, messages = chat(turns=[turn("1", "notice", sent_at=NOW - 20, result="All done.")])
    assert [k for k, _ in messages] == ["disc:" + D.id, "turn:1", "reply:1"] and messages[2][1]["text"] == "All done."
    assert item["chat"]["turn"] == "john"


def test_a_null_sent_at_takes_the_turns_created_time():
    # A row reconcile() moved without a send, or one sent before R2, has no sent_at: its created time stands in.
    waiting = delivery_of(turn("e", "waiting"), NOW, TZ)  # created NOW - 600, 14:10:05
    assert (waiting["state"], waiting["line"], waiting["sent_at"]) == ("sent", "Sent 14:10:05", None)
    assert delivery_of(turn("e", "waiting"), NOW, TZ, remote_unproven=True)["line"] == (
        "Sent 14:10:05 · outcome may be unconfirmed")
    assert delivery_of(turn("e", "waiting", sent_at=NOW - 20), NOW, TZ)["line"] == "Sent 14:19:45"  # a sent_at wins
    for state in ("ready", "done", "notice"):  # the reply is at the turn's sent time, else at its created time
        _, messages = chat(turns=[turn("1", state, result="Done.")])
        assert messages[-1][1]["at"] == ts(NOW - 600)
        _, messages = chat(turns=[turn("1", state, result="Done.", sent_at=NOW - 20)])
        assert messages[-1][1]["at"] == ts(NOW - 20)


def test_remote_unproven_changes_only_the_sent_line():
    sent = turn("e", "waiting", sent_at=NOW)
    assert delivery_of(sent, NOW, TZ, remote_unproven=True)["line"] == "Sent 14:20:05 · outcome may be unconfirmed"
    assert delivery_of(sent, NOW, TZ)["line"] == "Sent 14:20:05"
    for state in ("received", "submitting", "ready", "done", "notice", "held"):
        assert delivery_of(turn("e", state), NOW, TZ, remote_unproven=True) == delivery_of(turn("e", state), NOW, TZ)


def test_the_item_whole():
    answered = turn("1435990000000000000", "done", created=NOW - 3000, sent_at=NOW - 2990, result="Done. Shall I go on?")
    item, _ = chat(turns=[answered])
    assert tuple(item) == ITEM_KEYS and canonical_json(item)  # every key of C1.1, and no float anywhere (C0.3)
    assert (item["id"], item["kind"], item["source"], item["shape"], item["state"], item["withheld"]) == (
        "chat:" + SESSION, "chat", "discussion", "derived", "open", False)
    assert item["since"] == ts(NOW - 2990)
    assert (item["ask"], item["context"], item["context_format"], item["options"]) == ("Shall I go on?", None, None, [])
    assert (item["command"], item["form"], item["deadline"], item["default"], item["fingerprint"]) == (
        None, None, None, None, D.id)
    assert item["blocking"] == {"value": False, "how": None, "blocks": None}
    assert item["time_sensitive"] == {"value": False, "how": None}
    assert item["escapes"] == {"reply": None, "chat": {"enabled": True, "via": "discussion", "reason": None},
                               "more": None, "drop": None}  # `escapes.chat` is the only escape
    # Amended for the coordinator's ruling on Task 26 (in 30c): native's `kind`, a page's kind.
    assert item["native"] == {"router_id": None, "router_status": None, "question_index": None, "tool_use_id": None,
                              "steward": None, "q_id": None, "discussion_ids": [D.id], "request_id": "r1",
                              "dedupe_key": None, "location": "local/ingest-worker-3", "kind": None}
    assert item["chat"] == {"session_id": SESSION, "route": "discussion", "binding": D.id, "turn": "john", "parked": False,
                            "live_line": None, "quick_replies": ["Yes", "No"], "last_agent_at": ts(NOW - 2990)}
    assert item["marks"] == {"needs_pane": None, "still_open": False, "reread_at": None, "rereading": False,
                             "returned": False}
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert item["notice_action"] is None and item["notified"] is None and item["answer"] is None


def test_the_messages_whole():
    answered = turn("1435990000000000000", "done", created=NOW - 3000, sent_at=NOW - 2990, result="Done. Shall I go on?")
    _, messages = chat(turns=[answered])
    opening, john, reply = (message for _, message in messages)
    chat_id = "chat:" + SESSION
    assert opening == {"chat_id": chat_id, "message_id": None, "seq": 0, "rev": 0, "from": "agent", "via": None,
                       "device_id": None, "at": ts(D.created), "text": D.context, "format": "markdown",
                       "ask": "Which constraints matter to you for the archive format?", "binding": D.id, "divider": None,
                       "after_other_input": False, "delivery": None, "withheld": False}
    assert john == {"chat_id": chat_id, "message_id": None, "seq": 0, "rev": 0, "from": "john", "via": "discord",
                    "device_id": None, "at": ts(NOW - 3000), "text": "Append speed most.", "format": "plain", "ask": None,
                    "binding": D.id, "divider": None, "after_other_input": False,
                    "delivery": delivery_of(answered, NOW, TZ), "withheld": False}
    assert john["delivery"]["state"] == "replied"
    assert reply == {"chat_id": chat_id, "message_id": None, "seq": 0, "rev": 0, "from": "agent", "via": None,
                     "device_id": None, "at": ts(NOW - 2990), "text": "Done. Shall I go on?", "format": "markdown",
                     "ask": "Shall I go on?", "binding": D.id, "divider": None, "after_other_input": False,
                     "delivery": None, "withheld": False}
    assert canonical_json(messages[0][1]) and canonical_json(messages[1][1])


UUID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"


@pytest.mark.parametrize("event,via,device,message_id", [
    ("1435990000000000000", "discord", None, None),
    (f"app:7c1e2b9a40d3:{UUID}", "app", "7c1e2b9a40d3", UUID),
    (f"app:ha:iphone:{UUID}", "ha", None, UUID),  # a reply from a notification (C8.4)
    (f"app:ha:watch:{UUID}", "ha", None, UUID),
    ("app:not-an-event", "app", None, None),  # it starts app:, so it is the app's; no id is made of what is no id
    (f"app:7c1e2b9a40d3:{UUID.upper()}", "app", None, None),
    ("1435990000000000000x", None, None, None), ("x1435990000000000000", None, None, None),  # a Discord id is all digits
    ("elsewhere", None, None, None)])
def test_who_a_turn_came_from(event, via, device, message_id):
    _, messages = chat(turns=[turn(event, "received")])
    john = messages[-1][1]
    assert (messages[-1][0], john["from"], john["via"], john["device_id"], john["message_id"]) == (
        "turn:" + event, "john", via, device, message_id)


@pytest.mark.parametrize("state", ["ready", "done", "notice"])
def test_the_result_of_an_answered_turn_is_the_agents_reply(state):
    _, messages = chat(turns=[turn("1", state, result="All done.")])
    assert [(k, m["from"], m["text"], m["binding"]) for k, m in messages[1:]] == [
        ("turn:1", "john", "Append speed most.", D.id), ("reply:1", "agent", "All done.", D.id)]


@pytest.mark.parametrize("kw", [
    dict(state="received", result="stray"), dict(state="submitting", result="stray"), dict(state="waiting", result="stray"),
    dict(state="held", hold="not-sent", result="not-sent: the session changed"),  # a held turn's result is the hold's reason
    dict(state="done", result=None), dict(state="ready", result=None), dict(state="done", result=""),
    dict(state="done", result=" \n\t"), dict(state="done", result="\U0000200b\U0000202e")])
def test_nothing_else_is_a_reply(kw):
    _, messages = chat(turns=[turn("1", **kw)])
    assert [k for k, _ in messages] == ["disc:" + D.id, "turn:1"]


@pytest.mark.parametrize("states,turn_of", [
    (("received",), "agent"), (("submitting",), "agent"), (("waiting",), "agent"),
    (("ready",), "john"), (("done",), "john"), (("notice",), "john"), (("held",), "john"), ((), "john"),
    (("done", "waiting"), "agent"), (("waiting", "done"), "agent"), (("held", "done", "notice"), "john")])
def test_the_turn_is_the_agents_while_any_of_johns_turns_is_unfinished(states, turn_of):
    turns = [turn(str(n), state, created=NOW - 600 + n, result="Done." if state in ("ready", "done", "notice") else None)
             for n, state in enumerate(states)]
    assert chat(turns=turns)[0]["chat"]["turn"] == turn_of


def test_the_ask_and_the_chips_are_the_newest_agent_messages():
    asking = turn("1", "done", created=NOW - 900, sent_at=NOW - 890, result="Shall I go on?")
    telling = turn("2", "done", created=NOW - 100, sent_at=NOW - 90, result="Done. All of it.")
    item, _ = chat(turns=[asking])
    assert (item["ask"], item["chat"]["quick_replies"]) == ("Shall I go on?", ["Yes", "No"])
    item, _ = chat(turns=[asking, telling])  # the newest says nothing to answer: an older question is no ask
    assert (item["ask"], item["chat"]["quick_replies"]) == (None, [])
    asked, messages = chat(turns=[turn("3", "received", created=NOW - 5, body="Shall I stop?")])  # only the agent asks
    assert asked["ask"] == "Which constraints matter to you for the archive format?"
    assert messages[1][1]["ask"] is None  # John's own question is no message's ask (C2.2)


def test_since_follows_the_newest_agent_message():
    first = turn("1", "done", created=NOW - 3010, sent_at=NOW - 3000, result="One.")
    second = turn("2", "done", created=NOW - 70, sent_at=NOW - 60, result="Two.")
    item, _ = chat(turns=[first])
    assert item["since"] == item["chat"]["last_agent_at"] == ts(NOW - 3000)
    item, _ = chat(turns=[first, second])
    assert item["since"] == item["chat"]["last_agent_at"] == ts(NOW - 60)
    # John's own messages move nothing; with no reply at all it is the opening question's time.
    item, _ = chat(turns=[turn("3", "received", created=NOW - 5)])
    assert item["since"] == item["chat"]["last_agent_at"] == ts(D.created)


def test_the_binding_is_the_newest_discussion_that_takes_a_submit():
    older, newer, fresh = (dataclasses.replace(D, id=f"{n:024x}", created=NOW - 7200 + 1800 * n, state=state)
                           for n, state in ((1, "active"), (2, "opening"), (3, "new")))
    item, messages = chat([fresh, older, newer])  # given in no order
    assert item["chat"]["binding"] == item["fingerprint"] == newer.id and item["chat"]["route"] == "discussion"
    assert item["native"]["discussion_ids"] == [older.id, newer.id, fresh.id]  # oldest first, the new one among them
    assert [key for key, _ in messages] == [f"disc:{older.id}", f"disc:{newer.id}", f"disc:{fresh.id}"]
    assert item["since"] == ts(fresh.created)  # a new discussion still fills the chat and sets its time, never its binding
    item, _ = chat([older, dataclasses.replace(newer, state="settled")])  # an inactive one binds nothing
    assert item["chat"]["binding"] == older.id


def test_the_chat_is_placed_by_the_discussion_it_is_bound_to_else_by_the_newest():
    first = dataclasses.replace(D, id="a" * 24, created=NOW - 7200, location="local/first", request="ra",
                                identity={"session": SESSION, "tool": "codex"})
    second = dataclasses.replace(D, id="b" * 24, created=NOW - 1800, state="new", location="andoria-08/second",
                                 request="rb", identity={"session": SESSION, "tool": "pi"})

    def placed(*discussions):
        item, _ = chat(list(discussions))
        return (item["native"]["location"], item["native"]["request_id"], item["asker"]["host"], item["asker"]["title"],
                item["asker"]["tool"])

    assert placed(first, second) == ("local/first", "ra", "hera", "first", "codex")  # the bound one, though not the newest
    assert placed(dataclasses.replace(first, state="settled"), second) == (
        "andoria-08/second", "rb", "andoria-08", "second", "pi")  # with none bound, the newest


def test_of_two_agent_messages_at_one_time_the_later_one_is_the_newest():
    tied = turn("1", "done", created=D.created, result="Shall I go on?")  # a reply with no sent_at is at its created time
    item, messages = chat(turns=[tied])
    assert messages[0][1]["at"] == messages[2][1]["at"]  # the opening question's time
    assert (item["ask"], item["chat"]["quick_replies"]) == ("Shall I go on?", ["Yes", "No"])


# Amended for phase 2A (C1.2): an escape that no route carries is disabled with `via` null.
@pytest.mark.parametrize("state", ["new", "settled"])
def test_a_chat_with_no_discussion_to_bind_needs_the_pane(state):
    item, messages = chat([dataclasses.replace(D, state=state)])
    assert (item["chat"]["binding"], item["chat"]["route"], item["fingerprint"]) == (None, "pane", None)  # C3.4: needs_pane
    assert item["marks"]["needs_pane"] == "Answer at the terminal"
    assert item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": "The inbox cannot answer this yet: the director's router is not approved"}
    assert [key for key, _ in messages] == ["disc:" + D.id] and messages[0][1]["binding"] == D.id


def test_discussions_are_oldest_first_by_creation_and_then_by_id():
    early, late = dataclasses.replace(D, id="b" * 24, created=NOW - 7200), dataclasses.replace(D, id="a" * 24, created=NOW - 100)
    assert [key for key, _ in chat([late, early])[1]] == ["disc:" + "b" * 24, "disc:" + "a" * 24]
    tied = [dataclasses.replace(D, id=n * 24) for n in "cba"]
    assert [key for key, _ in chat(tied)[1]] == ["disc:" + n * 24 for n in "abc"]


def test_the_openings_come_first_oldest_first_and_then_each_turn_with_its_reply():
    older, newer = dataclasses.replace(D, id="a" * 24, created=NOW - 7200), dataclasses.replace(D, id="b" * 24)
    late = turn("3", "done", created=NOW - 100, result="Late.", discussion=newer.id)
    early = turn("9", "done", created=NOW - 500, result="Early.", discussion=older.id)  # created first, its event last
    _, messages = chat([newer, older], [late, early])
    assert [(k, m["binding"]) for k, m in messages] == [
        ("disc:" + "a" * 24, "a" * 24), ("disc:" + "b" * 24, "b" * 24), ("turn:9", "a" * 24), ("reply:9", "a" * 24),
        ("turn:3", "b" * 24), ("reply:3", "b" * 24)]
    assert len({key for key, _ in messages}) == len(messages)  # each message has exactly one source key
    tied = [turn(event, "received", created=NOW - 50) for event in ("c", "a", "b")]  # at one time: by event
    assert [key for key, _ in chat(turns=tied)[1][1:]] == ["turn:a", "turn:b", "turn:c"]


def test_a_turn_of_another_discussion_is_left_out():
    stray = turn("9", "done", discussion="f" * 24, result="Not this chat's.")
    item, messages = chat(turns=[stray])
    assert [key for key, _ in messages] == ["disc:" + D.id] and item["chat"]["turn"] == "john"


def test_turns_older_than_thirty_days_never_register():
    # The 30-day cutoff (§12.9; Task 14's ruling): what prune would delete is never registered again.
    old = turn("1", "done", created=NOW - 30 * DAY - 1, sent_at=NOW - 30 * DAY, result="Old.")
    edge = turn("2", "done", created=NOW - 30 * DAY, sent_at=NOW - 30 * DAY + 5, result="Edge.")
    stuck = turn("3", "received", created=NOW - 31 * DAY)
    item, messages = chat(turns=[old, edge, stuck])
    assert [key for key, _ in messages] == ["disc:" + D.id, "turn:2", "reply:2"]
    assert item["chat"]["turn"] == "john"  # a turn that is not registered holds the chat for no one


def test_the_asker_from_the_catalog_else_from_the_discussion():
    assert chat(session=catalogued(0))[0]["asker"] == {
        "session_id": SESSION, "title": "ares-pipeline", "tool": "claude", "host": "hera", "group": "my-sessions",
        "conductor": None, "steward": None, "topic": None}
    assert chat(session=catalogued(2))[0]["asker"]["conductor"] == "nix-steward"
    assert chat(session=catalogued(0, title=None))[0]["asker"]["title"] is None  # the catalog's row is the asker, however
    assert chat()[0]["asker"] == {"session_id": SESSION, "title": "ingest-worker-3", "tool": "claude", "host": "hera",
                                  "group": None, "conductor": None, "steward": None, "topic": None}
    remote = chat([dataclasses.replace(D, location="andoria-08/glm-5.2")])[0]["asker"]  # the host is the location's
    assert (remote["host"], remote["title"]) == ("andoria-08", "glm-5.2")
    # With no catalog row the tool is the identity's (the coordinator's ruling on Tasks 22 and 23: one asker block),
    # one outside C1.2's served as null (the ruling on Task 25c, applied in Task 30c), else Claude's.
    for tool, shown in (("codex", "codex"), ("pi", "pi"), ("gemini", None), (None, "claude"), (7, "claude"),
                        ("", "claude")):
        d = dataclasses.replace(D, identity={"session": SESSION, "tool": tool})
        assert chat([d])[0]["asker"]["tool"] == shown


def test_a_chat_is_positrons_by_its_session_or_when_the_catalog_cannot_tell():
    assert chat()[0]["positron"] is True  # the catalog lacks the session (Task 13's rule)
    assert chat(session=catalogued(0))[0]["positron"] is False  # group my-sessions
    assert chat(session=catalogued(1))[0]["positron"] is True  # group Positron
    assert chat(session=catalogued(0, group="Positron/tron"))[0]["positron"] is True
    assert chat(session=catalogued(0, group=None))[0]["positron"] is True  # its row names no group
    assert chat(session=catalogued(0), positron_hosts=("hera",))[0]["positron"] is True
    assert chat(session=catalogued(0), positron_hosts=("clio",))[0]["positron"] is False
    remote = dataclasses.replace(D, location="andoria-08/glm-5.2")
    assert chat([remote], session=catalogued(0), positron_hosts=("andoria-08",))[0]["positron"] is True


def test_the_live_line_is_the_running_sessions_detail_sanitized():
    running = catalogued(1)  # status running, with a substate_detail
    assert chat(session=running)[0]["chat"]["live_line"] == "bash Arm the 15-minute steward tick"
    for kw in (dict(status="waiting"), dict(status=None), dict(substate_detail=None), dict(substate_detail=""),
               dict(substate_detail="\U0000200b")):
        assert chat(session=dataclasses.replace(running, **kw))[0]["chat"]["live_line"] is None
    noisy = dataclasses.replace(running, substate_detail="pushing " + SECRET + "\U0000200b now")
    assert chat(session=noisy)[0]["chat"]["live_line"] == "pushing " + MASKED + " now"


def test_every_text_is_sanitized_before_it_is_shaped_and_assessed():
    d = dataclasses.replace(D, location="local/ingest\U0000200b-worker-3",
                            context="Using " + SECRET + ". Shall I git\U0000200b push it?")
    john = turn(APP, "received", body="Yes " + SECRET + "\U0000202e")
    item, messages = chat([d], [john], session=catalogued(0, title="ares\U0000200b-pipeline " + SECRET))
    assert messages[0][1]["text"] == f"Using {MASKED}. Shall I git push it?"
    assert messages[0][1]["ask"] == "Shall I git push it?"
    assert messages[1][1]["text"] == "Yes " + MASKED
    assert item["asker"]["title"] == "ares-pipeline " + MASKED
    assert item["native"]["location"] == "local/ingest-worker-3"
    # The vocabulary is run over the sanitized words: the invisible character no longer hides "git push" from it.
    assert item["risk"] == {"level": "protected", "rule": "vocab:git push", "context_word": None}
    assert chat([d])[0]["asker"]["title"] == "ingest-worker-3"


def test_the_risk_is_assessed_over_the_ask_and_the_newest_agent_message():
    def risk(context, *replies, **kw):
        return chat([dataclasses.replace(D, context=context)], list(replies), **kw)[0]["risk"]

    routine = {"level": "routine", "rule": None, "context_word": None}
    assert risk("Which constraints matter to you?") == routine
    assert risk("Shall I git push the fix?") == {"level": "protected", "rule": "vocab:git push", "context_word": None}
    # A word found only in the context protects nothing; it is a mark (§4.6).
    assert risk("I will deploy it later. Which constraints matter to you?") == {
        "level": "routine", "rule": None, "context_word": "deploy"}
    assert risk("I will push it later.") == {"level": "routine", "rule": None, "context_word": "push"}  # no ask at all
    # Only the newest agent message counts: an older one that asked to push is not the chat's risk.
    newer = turn("1", "done", created=NOW - 100, sent_at=NOW - 90, result="Done. All of it.")
    assert risk("Shall I push the fix?", newer) == routine
    pushing = turn("1", "done", created=NOW - 100, sent_at=NOW - 90, result="Done. Shall I merge it?")
    assert risk("Which one?", pushing) == {"level": "protected", "rule": "vocab:merge", "context_word": None}


def test_remote_unproven_is_for_a_remote_session_by_the_catalog_else_by_the_location():
    sent = turn(APP, "waiting", sent_at=NOW)
    plain, unconfirmed = "Sent 14:20:05", "Sent 14:20:05 · outcome may be unconfirmed"

    def sent_line(location, session=None, **kw):
        _, messages = chat([dataclasses.replace(D, location=location)], [sent], session=session, **kw)
        return messages[-1][1]["delivery"]["line"]

    remote = dataclasses.replace(catalogued(0), host="andoria-08", remote="andoria-08")
    assert sent_line("andoria-08/glm-5.2", remote_unproven=True) == unconfirmed  # no catalog row: by the location
    assert sent_line("local/glm-5.2", remote_unproven=True) == plain
    assert sent_line("andoria-08/glm-5.2") == plain  # delivery to remotes proven
    assert sent_line("local/x", remote, remote_unproven=True) == unconfirmed  # a catalog row decides
    assert sent_line("andoria-08/x", catalogued(0), remote_unproven=True) == plain


@pytest.mark.parametrize("session_id", ["", "nope", "C3D4E5F6-1794010000", SESSION + "x", "chat:" + SESSION, "c3d4-"])
def test_a_session_id_outside_c0_5_makes_no_chat(session_id):
    with pytest.raises(ValueError):
        shape_discussion_chat(session_id, [D], [], session=None, positron_hosts=(), tz=TZ, now=NOW)


def test_a_chat_needs_a_discussion():
    with pytest.raises(ValueError):
        chat([])


def test_a_steward_chat():
    item = shape_conductor_chat("nix-steward", CONDUCTOR, steward=STEWARD)
    assert tuple(item) == ITEM_KEYS and canonical_json(item)
    assert (item["id"], item["kind"], item["source"], item["state"]) == ("chat:5e6f7a8b-1794003600", "chat", "conductor", "open")
    assert item["since"] is None  # no agent message yet, and no clock here: whoever opens the chat sets it
    assert item["asker"] == {"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "tool": "claude", "host": "hera",
                             "group": "conductor", "conductor": "nix-steward", "steward": "nix-steward",
                             "topic": "nix-config"}
    assert item["chat"] == {"session_id": "5e6f7a8b-1794003600", "route": "conductor", "binding": None, "turn": "john",
                            "parked": False, "live_line": None, "quick_replies": [], "last_agent_at": None}
    assert item["escapes"] == {"reply": None, "chat": {"enabled": True, "via": "conductor", "reason": None},
                               "more": None, "drop": None}
    assert (item["ask"], item["context"], item["fingerprint"], item["options"], item["blocking"]["value"]) == (
        None, None, None, [], False)
    assert item["native"]["discussion_ids"] == [] and item["marks"]["needs_pane"] is None
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None} and item["positron"] is False


def test_another_conductors_chat_and_a_steward_whose_files_are_missing():
    director = shape_conductor_chat("director", CONDUCTOR, steward=None)
    assert director["asker"] == {"session_id": "5e6f7a8b-1794003600", "title": "conductor-nix-steward", "tool": "claude",
                                 "host": "hera", "group": "conductor", "conductor": "director", "steward": None,
                                 "topic": None}
    lone = shape_conductor_chat("nix-steward", CONDUCTOR, steward=None)  # named a steward, so its questions are pinned
    assert (lone["asker"]["title"], lone["asker"]["steward"], lone["asker"]["topic"]) == ("nix-steward", "nix-steward", None)
    untitled = dataclasses.replace(CONDUCTOR, title=None)
    assert shape_conductor_chat("director", untitled, steward=None)["asker"]["title"] == "director"
    remote = dataclasses.replace(CONDUCTOR, host="andoria-08", remote="andoria-08")  # a conductor on a remote host
    assert shape_conductor_chat("director", remote, steward=None)["asker"]["host"] == "andoria-08"
    odd = shape_conductor_chat("dir\U0000200bector", dataclasses.replace(CONDUCTOR, title="dir\U0000200bector " + SECRET), steward=None)
    assert (odd["asker"]["conductor"], odd["asker"]["title"]) == ("director", "director " + MASKED)


def test_a_conductors_live_line_and_positron_rule():
    running = dataclasses.replace(CONDUCTOR, status="running", substate_detail="working " + SECRET + "\U0000200b")
    assert shape_conductor_chat("nix-steward", running, steward=STEWARD)["chat"]["live_line"] == "working " + MASKED
    assert shape_conductor_chat("nix-steward", dataclasses.replace(running, status="waiting"),
                                steward=STEWARD)["chat"]["live_line"] is None
    # §13.13: the session's group decides, and a row that names none is not told apart from Positron's.
    for group, positron in (("conductor", False), ("Positron", True), ("Positron/tron", True), (None, True)):
        item = shape_conductor_chat("nix-steward", dataclasses.replace(CONDUCTOR, group=group), steward=STEWARD)
        assert item["positron"] is positron


@pytest.mark.parametrize("session_id", ["", "nope", "5E6F7A8B-1794003600", "chat:5e6f7a8b-1794003600"])
def test_a_conductor_session_id_outside_c0_5_makes_no_chat(session_id):
    with pytest.raises(ValueError):
        shape_conductor_chat("nix-steward", dataclasses.replace(CONDUCTOR, id=session_id), steward=STEWARD)


# The coordinator's rulings on Task 22 (applied in Task 25c): the ask is the last sentence of its paragraph, and a
# stopped session's saved turn says so.

PLAN = "Plan:\n\n1. Push the branch\n2. Deploy it\n\nShall I go on?"


@pytest.mark.parametrize("text,ask", [
    (PLAN, "Shall I go on?"),  # a numbered list before the question
    ("Two layouts:\n\n- day segments\n- one file per source\n\nWhich do you prefer?", "Which do you prefer?"),
    ("Options:\n* one\n+ two\n- three\n\nWhich one?", "Which one?"),
    ("Steps:\n9. Build it\n10. Ship it.\nShall I go on?", "Shall I go on?"),  # any N.
    ("## Summary\nI will run the tests\n\nShall I go on?", "Shall I go on?"),  # after a heading
    ("## Shall I go on now\nThen say so?", "Then say so?"),  # a heading is a line of its own
    ("Run this:\n```\nnix build .#hera\n```\nShall I run it?", "Shall I run it?"),  # after a fence
    ("| host | state |\n|---|---|\n| hera | ok |\nShall I go on?", "Shall I go on?"),  # after a table row
    ("I checked both.\n\n**Shall I go on?**", "Shall I go on?"),  # a question in bold
    ("I checked both. __Shall I merge it?__", "Shall I merge it?"),
    ("*Shall I go on?*", "Shall I go on?"),
    ("Before I start:\n> Shall I?", "Shall I?"),  # a quoted question
    ("> Is this the one\n> you meant?", "Is this the one\nyou meant?"),  # each quoted line
    ('He asked: "Shall I go on?"', 'He asked: "Shall I go on?"'),  # a question that a closing quote ends
    ("(Shall I go on?)", "(Shall I go on?)"),
    ("Wait. Ready? Shall I go on?»", "Shall I go on?»"),
    ("**Shall I go on?** It takes a minute.", "Shall I go on?"),  # a closer before the break is the question's
    ("Done. Is that right?\n\nThanks.", "Is that right?"),  # the last question, which need not end the text
])
def test_the_ask_is_the_last_sentence_of_its_paragraph(text, ask):
    assert prose_ask(text) == ask


def test_a_list_before_the_question_is_context_not_ask():
    # The brief's example: the chips come back, and the plan's words ("push", then "deploy") only mark the context.
    item, messages = chat([dataclasses.replace(D, context=PLAN)])
    assert (item["ask"], item["chat"]["quick_replies"], messages[0][1]["ask"]) == (
        "Shall I go on?", ["Yes", "No"], "Shall I go on?")
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": "push"}
    assert messages[0][1]["text"] == PLAN  # the rest of the message is its context, none of it lost


@pytest.mark.parametrize("ask", ["**Shall I go on?**", "> Shall I go on?", "_Shall I go on?_",
                                 # a list item's or a heading's marker (the ruling on Task 25c, applied in Task 30c)
                                 "- Shall I go on?", "* Shall I go on?", "+ Shall I go on?", "## Shall I go on?",
                                 "- **Shall I go on?**", "> - Shall I go on?"])
def test_the_openers_are_found_on_the_ask_without_its_markers(ask):
    assert quick_replies(prose_ask("I checked both.\n\n" + ask)) == ["Yes", "No"]


STOPPED_AT = NOW - 1800  # 13:50:05 in hera's zone


@pytest.mark.parametrize("age,wait,wait_at", [(30, None, None), (600, "queue-source", 5), (600, None, None)])
def test_a_saved_turn_of_a_stopped_session_says_so(age, wait, wait_at):
    # Design 7.6, C2.2: the catalog shows the session stopped; nothing was sent, and nothing is offered again.
    t = turn("e", "received", created=NOW - age, wait=wait, wait_at=None if wait_at is None else NOW - wait_at)
    stopped = catalogued(0, status="stopped", last_activity_at=STOPPED_AT)
    d = delivery_of(t, NOW, TZ, session=stopped)
    assert d == {"state": "session_stopped", "wait": None, "line": "Session stopped 13:50; your message was not sent",
                 "hold_id": None, "due_at": None, "saved_at": ts(NOW - age), "sent_at": None, "replied_at": None,
                 "resend": False}
    # Gone from two clean listings of its host in a row (the ruling on Task 25c, applied in Task 30c): stopped too, at
    # no time the catalog knows, so the turn's own.
    gone = delivery_of(t, NOW, TZ, session=None, absent=True)
    assert (gone["state"], gone["line"]) == (
        "session_stopped", f"Session stopped {'14:19' if age == 30 else '14:10'}; your message was not sent")
    # Listings that were not got, or one alone, say nothing of the session; a running session is no stopped one.
    assert delivery_of(t, NOW, TZ, session=None, absent=False) == delivery_of(t, NOW, TZ)
    assert delivery_of(t, NOW, TZ, session=catalogued(0, status="waiting")) == delivery_of(t, NOW, TZ)


def test_only_a_saved_or_a_sent_turn_reads_session_stopped():
    # Amended for M7 and M49 of the whole-branch review: a turn sent and waiting for its completion whose session
    # stopped, or left two clean listings, reads that it was sent and has no reply (C2.2), its time the session's last
    # activity, else the turn's send.
    stopped = catalogued(0, status="stopped", last_activity_at=STOPPED_AT)
    for t in (turn("e", "submitting"), turn("e", "done", result="Done."), turn("e", "held", hold="not-sent")):
        assert delivery_of(t, NOW, TZ, session=stopped) == delivery_of(t, NOW, TZ)
    sent = turn("e", "waiting", sent_at=NOW - 20)
    assert delivery_of(sent, NOW, TZ, session=stopped) == {
        "state": "session_stopped", "wait": None, "line": "Session stopped 13:50; sent; no reply", "hold_id": None,
        "due_at": None, "saved_at": ts(sent.created), "sent_at": ts(NOW - 20), "replied_at": None, "resend": False}
    gone = delivery_of(sent, NOW, TZ, session=None, absent=True)
    assert (gone["state"], gone["line"]) == ("session_stopped", "Session stopped 14:19; sent; no reply")
    assert delivery_of(sent, NOW, TZ, session=catalogued(0, status="waiting"))["state"] == "sent"


def test_a_chat_reads_session_stopped_from_its_session_and_its_hosts_listings():
    saved = turn(APP, "received", created=NOW - 30)
    _, messages = chat(turns=[saved], session=catalogued(0, status="stopped", last_activity_at=STOPPED_AT))
    assert messages[-1][1]["delivery"]["line"] == "Session stopped 13:50; your message was not sent"
    # The engine names the hosts whose clean listings have lacked the session twice in a row (Task 30c).
    _, messages = chat(turns=[saved], absent_from=frozenset({"hera"}))  # the catalog lacks it, and hera's lack it
    assert messages[-1][1]["delivery"]["state"] == "session_stopped"
    remote = dataclasses.replace(D, location="andoria-08/glm-5.2")
    _, messages = chat([remote], [saved], absent_from=frozenset({"hera"}))  # andoria-08's do not
    assert messages[-1][1]["delivery"]["state"] == "saved"
    _, messages = chat([remote], [saved], absent_from=frozenset({"andoria-08"}))
    assert messages[-1][1]["delivery"]["state"] == "session_stopped"


# The coordinator's rulings on Task 25c (applied in Task 30c): the ask loses a list item's or a heading's marker and is
# never a line inside a code fence; the risk's context is everything before the ask; and a tool outside C1.2's is null.

from agent_inbox.shape.chats import prose_parts

@pytest.mark.parametrize("text,ask", [
    ("- Shall I go on?", "Shall I go on?"),
    ("Plan:\n\n* Shall I go on?", "Shall I go on?"),
    ("Done.\n+ Shall I go on?", "Shall I go on?"),
    ("## Shall I go on?", "Shall I go on?"),
    ("###### Shall I go on?", "Shall I go on?"),
    ("- **Shall I go on?**", "Shall I go on?"),
    ("> - Shall I go on?", "Shall I go on?"),
    ("-5 degrees, or colder?", "-5 degrees, or colder?"),  # no marker: a marker is followed by white space
    ("Shall I merge x - y?", "Shall I merge x - y?"),  # nor is one inside the sentence
    ("#hashtag or not?", "#hashtag or not?"),
    ("Run this:\n```\nis it ok?\n```\nDone.", None),  # a ? inside a fence is no ask
    ("Which one?\n```sh\n[ -f x ] && echo why?\n```\n", "Which one?"),
    ("Which one?\n  ```\nwhy?\n  ```", "Which one?"),  # an indented fence
    ("Shall I?\n```\nwhy?", "Shall I?"),  # a fence that never closes runs to the end
    ("```\nwhy?\n```\nAnd now?", "And now?"),  # the prose after the fence closes is read again
])
def test_the_ask_loses_its_marker_and_is_never_a_line_inside_a_fence(text, ask):
    assert prose_ask(text) == ask

# M9 of the whole-branch review: an abbreviation's period, and the last period of a dotted token, end no sentence.
@pytest.mark.parametrize("text,ask", [
    ("Should I use e.g. the JSON format?", "Should I use e.g. the JSON format?"),
    ("Shall I proceed with Dr. Smith's plan?", "Shall I proceed with Dr. Smith's plan?"),
    ("Shall I tag v1.2. now?", "Shall I tag v1.2. now?"),
    ("Should I push the branch, e.g. to origin?", "Should I push the branch, e.g. to origin?"),
    ("Is it ok, i.e. safe?", "Is it ok, i.e. safe?"), ("Fix x, y, etc. first?", "Fix x, y, etc. first?"),
    ("Tabs vs. spaces?", "Tabs vs. spaces?"), ("Is it fixed, cf. #12?", "Is it fixed, cf. #12?"),
    ("Ask Mr. Lee, Mrs. Ito or Ms. Roe?", "Ask Mr. Lee, Mrs. Ito or Ms. Roe?"),
    ("Done with U.S. builds. Next?", "Next?"),  # the dotted token's own period: then a sentence does end
    ("It is done. Shall I go on?", "Shall I go on?"), ("I read it. Dr. Who? No.", "Dr. Who?"),
])
def test_an_abbreviation_ends_no_sentence(text, ask):
    assert prose_ask(text) == ask


# The residual round's ruling on M9's dotted-token rule (the re-review of slice C): a dotted token's last period, not an
# abbreviation's, ends the sentence when the next word begins with a capital, as after a file name, a version, a domain
# or a decimal, and joins it to the next otherwise (`v1.2. now`, `U.S. builds`).
@pytest.mark.parametrize("text,ask", [
    ("I updated README.md. Shall I commit?", "Shall I commit?"),
    ("Coverage is now 95.2. Should I raise the floor?", "Should I raise the floor?"),
    ("I bumped it to v1.2. Shall I tag it?", "Shall I tag it?"),
    ("The site moved to example.com. Shall I update the links?", "Shall I update the links?"),
    ('I updated README.md. "Shall I commit?"', '"Shall I commit?"'),  # the next word read past its opening quote
    ("I updated README.md. **Shall I commit?**", "Shall I commit?"),
    ("Shall I tag v1.2. now?", "Shall I tag v1.2. now?"), ("Is it built for the U.S. market?",
                                                          "Is it built for the U.S. market?"),
    ("Pin it to 3.12. 3.13 breaks it?", "Pin it to 3.12. 3.13 breaks it?"),  # no capital: still one sentence
])
def test_a_dotted_token_ends_its_sentence_before_a_capital_and_only_then(text, ask):
    assert prose_ask(text) == ask


def test_an_abbreviation_keeps_the_asks_action_in_the_ask():
    item = chat([dataclasses.replace(D, context="Should I push the branch, e.g. to origin?")])[0]
    assert item["risk"] == {"level": "protected", "rule": "vocab:push", "context_word": None}


@pytest.mark.parametrize("text,ask,before", [
    ("I will push the branch. Shall I go on?", "Shall I go on?", "I will push the branch."),
    ("Shall I go on? Then I will push the branch.", "Shall I go on?", None),
    ("Plan:\n\n- push it\n- deploy it\n\n- Shall I go on?\n\nThanks.", "Shall I go on?",
     "Plan:\n\n- push it\n- deploy it"),
    ("Before I start:\n> Shall I?", "Shall I?", "Before I start:"),
    ("All done.", None, None), ("", None, None), (None, None, None),
])
def test_the_context_of_an_ask_is_everything_before_it(text, ask, before):
    assert prose_parts(text) == (ask, before)

def test_a_chats_risk_reads_the_words_before_its_ask_and_after_it():
    # Amended for M8 of the whole-branch review: the risk's context is the message with the ask's sentence removed,
    # what stands before it and after it; the ask stays the question.
    after = chat([dataclasses.replace(D, context="Shall I go on? Then I will push the branch.")])[0]
    assert (after["ask"], after["risk"]) == ("Shall I go on?", {"level": "routine", "rule": None,
                                                                "context_word": "push"})
    before = chat([dataclasses.replace(D, context="I will push the branch. Shall I go on?")])[0]
    assert before["risk"]["context_word"] == "push"
    silent = chat([dataclasses.replace(D, context="I will push the branch.")])[0]  # no ask: the message is the context
    assert (silent["ask"], silent["risk"]["context_word"]) == (None, "push")

def test_a_catalogued_sessions_tool_outside_c1_2s_is_null():
    for tool, shown in (("claude", "claude"), ("codex", "codex"), ("pi", "pi"), ("gemini", None), ("shell", None),
                        (None, None)):
        assert chat(session=catalogued(0, tool=tool))[0]["asker"]["tool"] == shown


# Phase 2A, Task 5a (the coordinator's ruling 1; C1.2's route rule): a chat with no discussion to bind takes the direct
# route while the catalog lists its session, and the chat of any session that `POST /v1/chats` makes.

def test_a_discussion_chat_without_a_binding_takes_the_direct_route_while_listed():
    item, _ = chat([dataclasses.replace(D, state="new")], session=catalogued(0))
    assert (item["chat"]["route"], item["chat"]["binding"], item["fingerprint"]) == ("conductor", None, None)
    assert item["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}
    assert item["marks"]["needs_pane"] is None
    unlisted, _ = chat([dataclasses.replace(D, state="new")], session=None)
    assert (unlisted["chat"]["route"], unlisted["escapes"]["chat"]["via"], unlisted["escapes"]["chat"]["enabled"]) == (
        "pane", None, False)
    bound, _ = chat(session=catalogued(0))  # an active binding goes first, listed or not
    assert (bound["chat"]["route"], bound["chat"]["binding"], bound["escapes"]["chat"]["via"]) == (
        "discussion", D.id, "discussion")


def test_a_sessions_chat_on_the_direct_route():
    worker = catalogued(0)
    item = shape_session_chat(SESSION, worker, host="hera", route="conductor", binding=None, positron_hosts=())
    assert tuple(item) == ITEM_KEYS
    assert (item["id"], item["kind"], item["source"], item["state"], item["since"]) == (
        "chat:" + SESSION, "chat", "conductor", "open", None)
    assert item["asker"] == {"session_id": SESSION, "title": "ares-pipeline", "tool": "claude", "host": "hera",
                             "group": "my-sessions", "conductor": None, "steward": None, "topic": None}
    assert item["chat"] == {"session_id": SESSION, "route": "conductor", "binding": None, "turn": "john",
                            "parked": False, "live_line": None, "quick_replies": [], "last_agent_at": None}
    assert item["escapes"] == {"reply": None, "chat": {"enabled": True, "via": "conductor", "reason": None},
                               "more": None, "drop": None}
    assert (item["ask"], item["fingerprint"], item["native"]["discussion_ids"], item["marks"]["needs_pane"],
            item["positron"]) == (None, None, [], None, False)


def test_a_sessions_chat_by_its_discussion_on_a_remote_and_by_the_pane():
    remote = dataclasses.replace(catalogued(0), host="andoria-08", remote="andoria-08", group="Positron")
    bound = shape_session_chat(SESSION, remote, host="andoria-08", route="discussion", binding=D.id,
                               positron_hosts=())
    assert (bound["source"], bound["chat"]["route"], bound["chat"]["binding"], bound["asker"]["host"]) == (
        "conductor", "discussion", D.id, "andoria-08")
    assert bound["escapes"]["chat"] == {"enabled": True, "via": "discussion", "reason": None}
    assert (bound["native"]["discussion_ids"], bound["positron"]) == ([D.id], True)
    pane = shape_session_chat(SESSION, None, host="andoria-08", route="pane", binding=None, positron_hosts=())
    assert (pane["asker"]["session_id"], pane["asker"]["host"], pane["chat"]["route"], pane["positron"]) == (
        SESSION, "andoria-08", "pane", True)  # a session the catalog lacks counts as Positron
    assert pane["escapes"]["chat"] == {"enabled": False, "via": None, "reason": "The inbox cannot answer this yet: the director's router is not approved"}
    assert pane["marks"]["needs_pane"] == "Answer at the terminal"
    running = dataclasses.replace(catalogued(0), status="running", substate_detail="working " + SECRET)
    shaped = shape_session_chat(SESSION, running, host="hera", route="conductor", binding=None,
                                positron_hosts=("hera",))
    assert (shaped["chat"]["live_line"], shaped["positron"]) == ("working " + MASKED, True)  # a Positron-only host
    with pytest.raises(ValueError):
        shape_session_chat("nope", None, host="hera", route="pane", binding=None, positron_hosts=())
