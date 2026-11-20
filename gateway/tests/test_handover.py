# gateway/tests/test_handover.py
"""The handover of what the chat showed (phase 2E, Task 2; contracts C3.4, C7.3, C8.4, C8.9, CC-74; the coordinator's
rulings 2 to 5, 12 and 15 to 17): `shown_message_id` in its form on a message's and a Send again's body; the capture
at acceptance, in the accepting transaction and never after, as the director's own name for the message named, with
its kind; C8.4's fourth key, `shown`, sent only while the approved copy carries the marker `handover`, the write's row
marked as handed over before the launcher is called; and the log line `handover.held`, once for a handed-over turn
that the director holds before its send, by ids and the kind alone."""
import dataclasses
import json
import logging
import re

import pytest

from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors.discussion import NOT_DIRECTORS, SHOWN
from agent_inbox.ids import UUID4
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.readers.discussions import Turn
from agent_inbox.api.app import build_app
from agent_inbox.store import put_message, txn
from tests.helpers import client_for, contract_section, run, set_capabilities
from tests.test_ha_dispatch import ASK, REPLY, answers_row, chat_card, chat_says, replied, submitting
from tests.test_ha_dispatch import DISC as CARD_DISC
from tests.test_session_chats import (AGAIN, BOUND, DISC, MID, NOW, ORIGINAL, RESEND, WORKER, calls, held_original,
                                      held_turn_sources, message, msg, resend_path, setup, submits)

# Test helpers
CHAT = f"chat:{BOUND}"
OTHER = "0f1e2d3c4b5a69788796a5b4"                       # another discussion than the chat binds
DIGEST = "0123456789abcdef"
DISCORD_EVENT = "1435990000000000123"                    # a Discord turn's event
APP_REPLY = "app:7c1e2b9a40d3:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
HA_REPLY = "app:ha:watch:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
HANDOVER = Capabilities(r1=True, r2=True, handover=True)
MESSAGES = f"/v1/chats/{CHAT}/messages"

# Names that C8.4's one pattern of `shown` takes and names that it refuses, the director's own test's among them
# (`HandoverStoreTests.test_shown_goes_by_one_pattern`), as texts.
_UUID, _HEX24 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "9a8b7c6d5e4f3a2b1c0d9e8f"
SHOWN_GOOD = (f"opening:{_HEX24}", "answer:0", "answer:1435990000000000001", f"answer:app:7c1e2b9a40d3:{_UUID}",
              f"answer:app:ha:iphone:{_UUID}", f"answer:app:ha:watch:{_UUID}", f"later:{_HEX24}:{DIGEST}",
              f"shown:{_HEX24}:{DIGEST}", "other")
SHOWN_BAD = ("", "Other", "other\n", " other", f"opening:{_HEX24.upper()}", f"opening:{_HEX24[:-1]}",
             f"opening:{_HEX24}:0", f"disc:{_HEX24}", "answer:", "answer:30a", "answer:-1", "reply:300",
             f"answer:app:ha:ipad:{_UUID}", f"answer:app:7c1e2b9a40d3:screen:{_UUID}",
             f"answer:app:7c1e2b9a40d3:{_UUID}".upper(), f"later:{_HEX24}", f"later:{_HEX24}:{DIGEST[:-1]}",
             f"shown:{_HEX24}:{DIGEST}:0", f"surface:{_HEX24}:0", f"opening:{_HEX24}\n", "answer:\u0663")

def bound_chat(tmp_path, caps=None):
    """`setup`'s context with BOUND's chat opened, and the copy's capabilities `caps` where given."""
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": BOUND}))
    if caps is not None:
        set_capabilities(ctx, caps)
    return ctx, d

def said(ctx, key, at, *, binding=DISC, sender="agent", chat_id=CHAT):
    """A message stored under the source key `key` at `at`, the agent's unless `sender` says otherwise: its id."""
    stored = blank_message(chat_id, None, sender, ts(at))
    stored.update(text="words", binding=binding)
    with txn(ctx.db):
        return put_message(ctx.db, stored, at, key, False)["message_id"]

def payload(ctx, write_id):
    return json.loads(ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (write_id,)).fetchone()["payload"])

def named(shown, **over):
    return {**msg(**over), "shown_message_id": shown}

def events(caplog):
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]

def test_the_gateways_pattern_of_shown_is_the_one_that_the_contracts_print():
    # M4 of phase 2E's whole-branch review: `SHOWN` is written out by hand, and C8.4 prints the one pattern that R2
    # checks `shown` by. A name that the gateway kept and R2 refused would read Not sent; one that R2 would take and
    # the gateway did not keep would be handed over as `other` and held. The printed text, its `<uuid>` C0.5's and
    # its anchors left off, since the gateway matches the whole text (`fullmatch`), is the gateway's pattern.
    printed = re.findall(r"against the one pattern `\^\(\?:([^`]+)\)\$`", contract_section("8.4"))
    assert [text.replace("<uuid>", UUID4.pattern) for text in printed] == [SHOWN.pattern]
    assert all(SHOWN.fullmatch(name) for name in SHOWN_GOOD) and not any(SHOWN.fullmatch(name) for name in SHOWN_BAD)

def test_the_kinds_of_a_capture_are_the_ones_that_the_contracts_name():
    # The kind routes a write and is what `handover.held` is counted by: C3.4 defines each, and C8.4 says what the
    # log's line means by it. The tests below meet every one of them, and no other, in a row's payload.
    kinds = ("own_discussion", "another_discussion", "not_directors", "not_newest", "none", "unknown", "unnamed")
    assert all(f"`{kind}`" in contract_section(section) for kind in kinds for section in ("3.4", "8.4"))
    assert NOT_DIRECTORS in kinds and f"`{NOT_DIRECTORS}`" in contract_section("7.3")

@pytest.mark.parametrize("bad", ["m-0", "m-", "48213", "M-5", " m-5", "m-12345678901234567890", "", 7, ["m-5"]])
def test_a_shown_message_id_out_of_its_form_is_malformed_on_either_route_and_nothing_is_held(tmp_path, bad):
    ctx, d = bound_chat(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))                       # a chat of the direct route's
    held_original(ctx, d, CHAT)
    for path, body in ((MESSAGES, named(bad)), (f"/v1/chats/chat:{WORKER}/messages", named(bad)),
                       (resend_path(CHAT), {**AGAIN, "shown_message_id": bad})):
        ((status, got),) = calls(ctx, d, (path, body))
        assert (status, got["error"]["code"]) == (400, "malformed")
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0

@pytest.mark.parametrize("key,binding,shown,kind", [
    (f"disc:{DISC}", DISC, f"opening:{DISC}", "own_discussion"),
    (f"reply:{APP_REPLY}", DISC, f"answer:{APP_REPLY}", "own_discussion"),
    (f"reply:{DISCORD_EVENT}", DISC, f"answer:{DISCORD_EVENT}", "own_discussion"),
    (f"reply:{HA_REPLY}", DISC, f"answer:{HA_REPLY}", "own_discussion"),
    (f"later:{DISC}:{DIGEST}", DISC, f"later:{DISC}:{DIGEST}", "own_discussion"),
    (f"shown:{DISC}:{DIGEST}", DISC, f"shown:{DISC}:{DIGEST}", "own_discussion"),
    (f"disc:{OTHER}", OTHER, f"opening:{OTHER}", "another_discussion"),      # handed over as it is: the director holds it
    ("prose:" + "a" * 64, None, "other", "not_directors"),                   # a prose question's page
    ("reply:send:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f", None, "other", "not_directors"),   # the direct route's reply
    ("declared:" + "b" * 32, None, "other", "not_directors"),                # a declared question's response
    ("reply:app:not-a-device:x", DISC, "other", "unnamed"),                  # an event in neither of C8.4's forms
    (f"later:{DISC}:0123", DISC, "other", "unnamed"),                        # no name that the pattern refuses is kept
    (f"shown:{DISC}", DISC, "other", "unnamed"), ("disc:not-a-discussion", DISC, "other", "unnamed"),
])
def test_the_message_named_is_captured_under_the_directors_name_with_its_kind(tmp_path, key, binding, shown, kind):
    ctx, d = bound_chat(tmp_path)
    ((status, _),) = calls(ctx, d, (MESSAGES, named(said(ctx, key, NOW - 60, binding=binding))))
    got = payload(ctx, MID)
    assert status == 202 and (got["shown"], got["shown_kind"]) == (shown, kind)
    assert SHOWN.fullmatch(got["shown"]) and "handed_over" not in got

@pytest.mark.parametrize("given,shown,kind", [
    ("missing", f"answer:{DISCORD_EVENT}", "own_discussion"),   # no key, an older build: the gateway's own newest
    ("null", "other", "none"),                                  # null: the chat listed none
    ("opening", f"opening:{DISC}", "own_discussion"),           # the message named, though a newer one stands
    ("page", "other", "not_newest"),                            # none of the director's, and the chat has said more
    ("johns", "other", "unknown"), ("elsewhere", "other", "unknown"), ("m-999999", "other", "unknown"),   # no agent
    ("johns_under_a_reply", "other", "unknown"),    # message of this chat, by its `from`, whatever its source key
])
def test_what_the_body_names_decides_the_capture(tmp_path, given, shown, kind):
    ctx, d = bound_chat(tmp_path)
    ids = {"opening": said(ctx, f"disc:{DISC}", NOW - 600), "reply": said(ctx, f"reply:{DISCORD_EVENT}", NOW - 60),
           "page": said(ctx, "prose:" + "a" * 64, NOW - 300, binding=None),
           "johns": said(ctx, f"turn:{DISCORD_EVENT}", NOW - 90, sender="john"),
           "johns_under_a_reply": said(ctx, f"reply:{APP_REPLY}", NOW - 80, sender="john"),
           "elsewhere": said(ctx, f"disc:{OTHER}", NOW - 30, binding=OTHER, chat_id=f"chat:{WORKER}")}
    body = msg() if given == "missing" else named(None if given == "null" else ids.get(given, given))
    assert calls(ctx, d, (MESSAGES, body))[0][0] == 202
    assert (payload(ctx, MID)["shown"], payload(ctx, MID)["shown_kind"]) == (shown, kind)

def test_a_body_without_the_key_in_a_chat_that_holds_no_agent_message_is_other(tmp_path):
    ctx, d = bound_chat(tmp_path)
    assert calls(ctx, d, (MESSAGES, msg()))[0][0] == 202
    assert (payload(ctx, MID)["shown"], payload(ctx, MID)["shown_kind"]) == ("other", "none")

# A capture that the client did not name never names a message shown after a hold (C3.4, C7.3, CC-74). After a hold
# that followed a send the director types a reply only where it names the message shown for that hold or a newer one
# (C8.4): the name is the proof that the reply was written after it. A body without the key and a notification's
# reply name nothing, and the gateway's own newest agent message at acceptance may be that message though John wrote
# before it, in an outbox or on a Lock Screen. So such a capture is `other`, of the kind `none`, and is held.

SHOWN_KEY = f"shown:{DISC}:{DIGEST}"


@pytest.mark.parametrize("before", [None, f"disc:{DISC}", f"reply:{DISCORD_EVENT}", f"later:{DISC}:{DIGEST}"])
def test_a_body_without_the_key_never_names_a_message_shown_after_a_hold(tmp_path, before):
    # Nor the message before it, which the session may have moved past: nothing is named, whatever the chat held.
    ctx, d = bound_chat(tmp_path, HANDOVER)
    if before is not None:
        said(ctx, before, NOW - 600)
    said(ctx, SHOWN_KEY, NOW - 60)
    ((status, _),) = calls(ctx, d, (MESSAGES, msg()), tick=NOW + 4)
    got = payload(ctx, MID)
    assert status == 202 and (got["shown"], got["shown_kind"], got["handed_over"]) == ("other", "none", True)
    assert submits(ctx) == [{"discussion_id": DISC, "body": "Append speed most.", "event_id": f"app:{d}:{MID}",
                             "shown": "other"}]


def test_a_body_that_names_a_message_shown_after_a_hold_still_names_it(tmp_path):
    ctx, d = bound_chat(tmp_path, HANDOVER)
    said(ctx, f"disc:{DISC}", NOW - 600)
    shown = said(ctx, SHOWN_KEY, NOW - 60)
    calls(ctx, d, (MESSAGES, named(shown)), tick=NOW + 4)
    assert (payload(ctx, MID)["shown"], payload(ctx, MID)["shown_kind"]) == (SHOWN_KEY, "own_discussion")
    assert submits(ctx)[0]["shown"] == SHOWN_KEY


@pytest.mark.parametrize("given,shown,kind", [("missing", "other", "none"), ("named", SHOWN_KEY, "own_discussion")])
def test_a_send_again_without_the_key_never_names_a_message_shown_after_a_hold(tmp_path, given, shown, kind):
    ctx, d = bound_chat(tmp_path, HANDOVER)
    held_original(ctx, d, CHAT)
    newest = said(ctx, SHOWN_KEY, NOW - 5)
    body = AGAIN if given == "missing" else {**AGAIN, "shown_message_id": newest}
    calls(ctx, d, (resend_path(CHAT), body), tick=NOW + 4)
    assert (payload(ctx, RESEND)["shown"], payload(ctx, RESEND)["shown_kind"]) == (shown, kind)
    assert submits(ctx)[0]["shown"] == shown


def test_a_reply_from_a_notification_never_names_a_message_shown_after_a_hold(tmp_path):
    # The notification showed the item's ask, and the message shown after a hold has that very ask where it repeats
    # the chat's last message: the reply may have been written under either, so it is handed over as `other`.
    ctx, posts, chat, buttons = chat_card(tmp_path, route="discussion", binding=CARD_DISC)
    set_capabilities(ctx, HANDOVER)
    submitted = submitting(ctx)
    chat_says(ctx, chat, f"disc:{CARD_DISC}", CARD_DISC, ASK)
    chat_says(ctx, chat, f"shown:{CARD_DISC}:{DIGEST}", CARD_DISC, ASK)

    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)
    answer_id = run(go())
    got = answers_row(ctx, answer_id)["payload"]
    assert (got["route"], got["shown"], got["shown_kind"], got["handed_over"]) == ("discussion", "other", "none", True)
    assert submitted == [{"discussion_id": CARD_DISC, "body": REPLY, "event_id": f"app:ha:iphone:{answer_id}",
                          "shown": "other"}]


def test_a_body_without_the_key_takes_the_kind_of_the_chats_own_newest_agent_message(tmp_path):
    # An older build names no message, and the gateway's own newest agent message stands for what it showed (ruling
    # 2): a page that the director does not hold is then the direct route's kind, as it is when it is named.
    ctx, d = bound_chat(tmp_path)
    said(ctx, f"disc:{DISC}", NOW - 600)
    said(ctx, "prose:" + "a" * 64, NOW - 60, binding=None)
    assert calls(ctx, d, (MESSAGES, msg()))[0][0] == 202
    assert (payload(ctx, MID)["shown"], payload(ctx, MID)["shown_kind"]) == ("other", "not_directors")

def test_what_the_chat_takes_during_the_hold_and_a_replay_change_nothing_of_the_capture(tmp_path):   # Review Focus 2
    ctx, d = bound_chat(tmp_path, HANDOVER)
    opening = said(ctx, f"disc:{DISC}", NOW - 600)
    calls(ctx, d, (MESSAGES, named(opening)))
    newer = said(ctx, f"reply:{DISCORD_EVENT}", NOW + 1)                    # the session speaks during the undo hold
    ((status, again),) = calls(ctx, d, (MESSAGES, named(newer)))            # the same id and text, another value
    assert (status, again["replayed"]) == (202, True) and payload(ctx, MID)["shown"] == f"opening:{DISC}"
    calls(ctx, d, tick=NOW + 4)
    assert submits(ctx) == [{"discussion_id": DISC, "body": "Append speed most.", "event_id": f"app:{d}:{MID}",
                             "shown": f"opening:{DISC}"}]
    assert payload(ctx, MID)["handed_over"] is True

@pytest.mark.parametrize("caps", [None, Capabilities(r1=True, r2=True, r6=True, r8=True, no_then_chat=True)])
def test_a_copy_without_the_marker_is_sent_three_keys_alone_and_the_capture_is_kept_unsent(tmp_path, caps):  # Focus 3
    ctx, d = bound_chat(tmp_path, caps)
    calls(ctx, d, (MESSAGES, named(said(ctx, f"disc:{DISC}", NOW - 600))), tick=NOW + 4)
    assert submits(ctx) == [{"discussion_id": DISC, "body": "Append speed most.", "event_id": f"app:{d}:{MID}"}]
    got = payload(ctx, MID)
    assert got["shown"] == f"opening:{DISC}" and "handed_over" not in got

def test_the_row_is_marked_handed_over_before_the_launcher_is_called(tmp_path):
    ctx, d = bound_chat(tmp_path, HANDOVER)
    inner, seen = ctx.run, []

    async def watching(argv, **kw):
        if argv[-1] == "discussion-submit":
            seen.append(payload(ctx, MID).get("handed_over"))
        return await inner(argv, **kw)
    ctx.run = watching
    calls(ctx, d, (MESSAGES, named(said(ctx, f"disc:{DISC}", NOW - 600))), tick=NOW + 4)
    assert seen == [True]

@pytest.mark.parametrize("trigger", [
    "BEFORE UPDATE OF payload ON answers WHEN json_extract(NEW.payload, '$.handed_over') = 1",   # the mark fails
    "BEFORE INSERT ON audit WHEN NEW.op = 'discussion-call'",                                    # the record fails
])
def test_the_mark_and_the_calling_record_are_written_together_or_not_at_all(tmp_path, caplog, trigger):
    # M10 of phase 2E's whole-branch review: one transaction holds both, so that a submit whose mark cannot be
    # written is not made, and no row says handed over of a turn that was never submitted.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = bound_chat(tmp_path, HANDOVER)
    calls(ctx, d, (MESSAGES, named(said(ctx, f"disc:{DISC}", NOW - 600))))
    with txn(ctx.db):
        ctx.db.execute(f"CREATE TRIGGER broken {trigger} BEGIN SELECT RAISE(ABORT, 'the store is full'); END")
    calls(ctx, d, tick=NOW + 4)
    assert submits(ctx) == [] and "handed_over" not in payload(ctx, MID)
    assert ctx.db.execute("SELECT COUNT(*) FROM audit WHERE op = 'discussion-call'").fetchone()[0] == 0
    assert message(ctx, MID)["delivery"]["state"] == "refused"
    assert [(e["chat"], e["message"]) for e in events(caplog) if e["event"] == "discussion.calling_unrecorded"] == [
        (CHAT, MID)]

def test_the_direct_route_captures_nothing(tmp_path):
    ctx, d = bound_chat(tmp_path, HANDOVER)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert calls(ctx, d, (f"/v1/chats/chat:{WORKER}/messages", named(None)))[0][0] == 202
    assert "shown" not in payload(ctx, MID) and "shown_kind" not in payload(ctx, MID)

def test_send_again_captures_what_the_chat_shows_at_its_tap_against_the_originals_discussion(tmp_path):   # ruling 5
    ctx, d = bound_chat(tmp_path, HANDOVER)
    held_original(ctx, d, CHAT, binding=OTHER)                              # the original was a turn of OTHER's
    newest = said(ctx, f"shown:{DISC}:{DIGEST}", NOW - 5)
    calls(ctx, d, (resend_path(CHAT), {**AGAIN, "shown_message_id": newest}), tick=NOW + 4)
    got = payload(ctx, RESEND)
    assert (got["shown"], got["shown_kind"], got["resend_of"], got["handed_over"]) == (
        f"shown:{DISC}:{DIGEST}", "another_discussion", ORIGINAL, True)
    assert submits(ctx) == [{"discussion_id": OTHER, "body": "Append speed most.", "event_id": f"app:{d}:{RESEND}",
                             "shown": f"shown:{DISC}:{DIGEST}"}]

@pytest.mark.parametrize("key,binding,kind", [
    (f"disc:{OTHER}", OTHER, "another_discussion"), (f"disc:{DISC}", DISC, "own_discussion"),
    (None, None, "none"),                                # the chat listed none
    ("m-999999", None, "unknown"),                       # an id of no agent message of this chat
    ("prose:" + "a" * 64, None, "not_newest"),           # none of the director's, and the session has spoken since
    (f"later:{DISC}:0123", DISC, "unnamed"),             # a director's key out of form
])
def test_a_handed_over_turn_that_the_director_holds_is_logged_once_by_ids_and_kind(tmp_path, caplog, key, binding, kind):
    # `handover.held` counts the director's holds alone, each with the kind that its capture kept (C8.4): the named
    # kinds, and the four that are handed over as `other`. A reply that goes by the direct route is none of them
    # (`tests/test_direct_reply.py`).
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = bound_chat(tmp_path, HANDOVER)
    shown = key if key is None or key.startswith("m-") else said(ctx, key, NOW - 60, binding=binding)
    if kind == "not_newest":
        said(ctx, f"reply:{DISCORD_EVENT}", NOW - 30)
    calls(ctx, d, (MESSAGES, named(shown, hold_ms=0)), tick=NOW + 1)
    for now in (NOW + 10, NOW + 20):            # the worker holds the turn; a new engine each time, as after a restart
        run(Engine(ctx, held_turn_sources(ctx, d, now)).tick())
    assert message(ctx, MID)["delivery"]["state"] == "held_unsent"
    held = [e for e in events(caplog) if e["event"] == "handover.held"]
    assert [{k: v for k, v in e.items() if k != "at"} for e in held] == [
        {"event": "handover.held", "chat": CHAT, "message": MID, "discussion": DISC, "kind": kind}]

@pytest.mark.parametrize("state,sent_at,delivery", [("received", None, "saved"), ("waiting", NOW - 90, "sent")])
def test_a_handed_over_turn_that_is_not_held_is_logged_nothing(tmp_path, caplog, state, sent_at, delivery):
    # The parked finding of Task 2: `handover.held` counts the director's holds, the count that ruling 15 puts before
    # John, so a turn handed over and then read as saved, or as sent, is no line and leaves its row unmarked.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = bound_chat(tmp_path, HANDOVER)
    calls(ctx, d, (MESSAGES, named(said(ctx, f"disc:{DISC}", NOW - 60), hold_ms=0)), tick=NOW + 1)
    sources = held_turn_sources(ctx, d, NOW + 10)
    discussions, (turn,) = sources.discussion_rows
    sources.discussion_rows = (discussions, [dataclasses.replace(turn, state=state, hold=None, sent_at=sent_at)])
    run(Engine(ctx, sources).tick())
    assert message(ctx, MID)["delivery"]["state"] == delivery
    got = payload(ctx, MID)
    assert got["handed_over"] is True and "held_logged" not in got
    log_event("test.listening")
    heard = [e["event"] for e in events(caplog)]
    assert "test.listening" in heard and "handover.held" not in heard
    sources.discussion_rows = (discussions, [turn])                          # and held after all: the one line, then
    run(Engine(ctx, sources).tick())
    assert payload(ctx, MID)["held_logged"] is True
    assert [e["kind"] for e in events(caplog) if e["event"] == "handover.held"] == ["own_discussion"]

def test_a_held_turn_that_no_submit_handed_over_is_logged_nothing(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = bound_chat(tmp_path)                                            # a copy without the marker
    calls(ctx, d, (MESSAGES, named(said(ctx, f"disc:{DISC}", NOW - 60), hold_ms=0)), tick=NOW + 1)
    run(Engine(ctx, held_turn_sources(ctx, d, NOW + 10)).tick())
    assert message(ctx, MID)["delivery"]["state"] == "held_unsent"
    got = payload(ctx, MID)                                                  # the row itself says that no line was logged:
    assert got["shown"] == f"opening:{DISC}" and "handed_over" not in got and "held_logged" not in got
    log_event("test.listening")                                              # and the log was heard: the positive beside it
    heard = [e["event"] for e in events(caplog)]
    assert "test.listening" in heard and "handover.held" not in heard

def test_where_the_chats_order_and_the_directors_differ_the_chats_newest_is_handed_over(tmp_path):   # ruling 17
    # A reply is dated by its send and a row by its making, while the director places each post on Discord's clock: a
    # later row made before a reply's send and posted after it is the director's newest question and not the chat's.
    # The gateway hands over the chat's newest, the reply, and corrects nothing: the director then holds the turn as
    # superseded (C8.4), which fails closed.
    ctx, d = bound_chat(tmp_path, HANDOVER)
    said(ctx, f"later:{DISC}:{DIGEST}", NOW - 120)
    said(ctx, f"reply:{DISCORD_EVENT}", NOW - 60)
    calls(ctx, d, (MESSAGES, msg()), tick=NOW + 4)
    assert submits(ctx)[0]["shown"] == f"answer:{DISCORD_EVENT}"

@pytest.mark.parametrize("state", ["ready", "notice"])
def test_a_discord_turns_answer_is_handed_over_as_the_chat_shows_it_the_accepted_hold(tmp_path, state):  # rulings 12, 17
    # The chat shows a Discord turn's answer from the moment its row holds it, and a turn in `notice` as one in `done`
    # (C8.3); the director counts neither until its post is done, and holds a reply written under it once,
    # NOT_THIS_DISCUSSION (C8.4). The gateway hands over what the chat showed and builds nothing around that hold.
    ctx, d = bound_chat(tmp_path, HANDOVER)
    sources = held_turn_sources(ctx, d, NOW)
    answer = Turn(event=DISCORD_EVENT, discussion=DISC, body="From Discord.", state=state, created=NOW - 50,
                  result="Done. Anything else?", wait=None, wait_at=None, sent_at=NOW - 40, hold=None, request="r2")
    sources.discussion_rows = (sources.discussion_rows[0], [answer])
    run(Engine(ctx, sources).tick())
    calls(ctx, d, (MESSAGES, msg()), tick=NOW + 4)
    assert (payload(ctx, MID)["shown"], payload(ctx, MID)["shown_kind"]) == (f"answer:{DISCORD_EVENT}", "own_discussion")
    assert submits(ctx)[0]["shown"] == f"answer:{DISCORD_EVENT}"
