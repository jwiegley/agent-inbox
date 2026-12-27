# gateway/tests/test_declared_leave.py
"""How a declared question leaves when John does not answer it in the app (phase 2D, Task 9; contracts C1.8's rules 5
and 8, C3.1, C8.12; G-20): the session moved on, as one paced `question` read proves it; the session ended; the
session asked again; or John answered in his own words, which closes the item with his message as its winner and
drops a pending hold in the close's own transaction. A read that proves nothing leaves the item; what was declared on
a chat ends with the declared question; and Mark read returns an `ask:` item only while its question still stands."""
import json
import logging
import uuid
from dataclasses import replace

import pytest

from agent_inbox import declared
from agent_inbox.api.app import build_app
from agent_inbox.api.writes import _apply_unread
from agent_inbox.clock import ts
from agent_inbox.executors.discussion import delivery
from agent_inbox.lifecycle import close, mark_read, stream_of
from agent_inbox.model import blank_message
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.transcripts import LAUNCHER_FAILED
from agent_inbox.receipts import HA_DEVICE
from agent_inbox.shape.declared import PRIOR
from agent_inbox.sources import Output
from agent_inbox.store import due_returns, get_item, newest_message, put_item, put_message, set_return_at, txn
from tests.helpers import CTX_NOW, blocking_chat, client_for, enrol, open_ids, run, signed
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)

# Test helpers
from tests.test_conductor_route import PENDING, answering    # that file's runner, and a poll still pending
from tests.test_declared_accept import (ARES, ARGV, BODY, SESSIONS, accepted_ask, declare, events, failures, message_count,
                                        moved, page_pass, question_calls, said, scene, tick_at, verdict_of, waits)
from tests.test_declared_accept import no_judging_failed  # noqa: F401  (autouse here too: no judging of this file fails)
from tests.test_declared_chat import AT_PROMPT, CANARY, CHAT, PLAIN, SAID, accepted_chat

GONE = dict(outcome="pending")                         # a `question` read that shows the session at work on something new
IDENTITY = {"session": ARES, "tool": "claude"}         # the launcher's identity of ARES, as a send's baseline keeps it
SEND = "5d2c8e1f-6b10-4c1d-8b8e-0f8e5a529a77"          # the id of the send that `sent_row` makes
NEEDS_PANE = {"enabled": False, "via": None, "reason": "Answer at the terminal: ares-pipeline on hera"}       # C1.2: an escape present and disabled
SESSIONS_CHAT = {"enabled": True, "via": "conductor", "reason": None}                  # the session's chat, by the direct route
READS = ("output", "identity", "question")
FAILED = {"test_the_close_for_johns_message_and_the_drop_of_its_hold_are_one_transaction": ["withdraw.failed"]}   # its evidence is made to fail

@pytest.fixture(autouse=True)
def no_evidence_failed(request, caplog):
    """Each declaration is judged in a guard of its own, which would hide an evidence that raised, and the item would
    only seem to stay; and so does every other guard of the tick, the reply matcher's among them (M16 of the
    review). So every test of this file, and of each file that takes this guard as its own, ends with no event in
    its log whose name ends `failed`, but those that its module's FAILED names (`tests.test_declared_accept`)."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    yield
    assert failures(caplog) == getattr(request.module, "FAILED", {}).get(request.node.name, [])

def answer_call(ctx, item_id, choice, *, hold_ms=0, device=None, answer_id=None):
    """C3.3's answer posted to the signed API, as tests/test_answer.py's `post_to` posts one, by `device` or a device
    enrolled now: `(status, body)`. The context is one made with the fixture fleet."""
    device = device or enrol(ctx)
    body = {"answer_id": answer_id or str(uuid.uuid4()), "choice": choice, "condition": None,
            "display_digest": get_item(ctx.db, item_id)["display_digest"], "given_at": ts(ctx.clock.now()),
            "hold_ms": hold_ms, "outbox": False, "path": "screen"}

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/items/{item_id}/answer", body=json.dumps(body).encode(),
                             keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return r.status, await r.json()
    return run(go())

def answer_receipt(ctx, answer_id):
    return json.loads(ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (answer_id,)).fetchone()["receipt"])

def ask_item(ctx, made):
    return get_item(ctx.db, "ask:" + made["id"])

def stood(sources, version="v1"):
    """`session output` answers `unchanged` for the version kept: the response stands, and no other read is made."""
    sources.outputs[ARES] = Output("unchanged", version=version)

def johns_message_sent(ctx, session_id, at, *, device="7c1e2b9a40d3", via=None, sent=None):
    """A message of John's in the session's chat, made at `at` and sent a second later, or at `sent` where one is
    given, as the chats' call and a route leave one: `from` john, `via` `app` with its `device_id` `device`, its
    delivery `sent` with its `sent_at`; or, with a `via`, a reply from a notification as the intake leaves one
    (C7.7), `via` `ha` with no device, and its row of `answers` under the pseudo device, which keeps `via`, `iphone`
    or `watch`, in its payload. The device."""
    chat_id, message_id = f"chat:{session_id}", str(uuid.uuid4())
    message = {**blank_message(chat_id, message_id, "john", ts(at)), "text": "Hold it until Monday.", "via": "app" if via is None else "ha",
               "device_id": device, "delivery": {**delivery("sent", None), "sent_at": ts(at + 1 if sent is None else sent)}}
    with txn(ctx.db):
        put_message(ctx.db, message, at + 1, "john:" + message_id, False)
        if via is not None:
            ctx.db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, payload, "
                           "signature, created_at) VALUES (?, ?, 'message', ?, ?, NULL, 'sent', '{}', ?, NULL, ?)",
                           (HA_DEVICE, message_id, chat_id, "0" * 64, json.dumps({"route": "conductor", "via": via}), at))
    return device

def johns_message_that_names_no_winner(ctx, at, via, state):
    """A message of John's in ARES's chat, made at `at`, that names no winner: by the app, its delivery `state`, never
    sent; typed in the pane, with no delivery; or sent by Discord, a second later."""
    message = {**blank_message(CHAT, str(uuid.uuid4()), "john", ts(at)), "text": "One more thing.", "via": via,
               "device_id": "7c1e2b9a40d3" if via == "app" else None,
               "delivery": None if state is None else {**delivery(state, None), "sent_at": ts(at + 1) if state == "sent" else None}}
    put_message(ctx.db, message, at, "john:" + message["message_id"], False)

def sent_row(ctx, *, op="message", item_id=None, message_id=None, sent_at=CTX_NOW + 6, request=None):
    """A send of the gateway's direct route to ARES, typed and awaiting its reply, as `executors.conductor` leaves its
    row of `conductor_sends`: `sent` at `sent_at`, with the identity and the baseline that its polls read from, and,
    with `request`, the request that a poll has learned for it. The send's id."""
    baseline = {"identity": IDENTITY, "state": {"cursor": 0}, **({} if request is None else {"request_id": request})}
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, item_id, op, prompt, baseline, sent_at, "
                       "state, reply_message_id, hold_id, device_id, created_at) VALUES (?, ?, ?, ?, ?, ?, 'x', ?, ?, 'sent', NULL, NULL, NULL, ?)",
                       (SEND, ARES, CHAT, message_id, item_id, op, json.dumps(baseline), sent_at, sent_at - 1))
    return SEND

def polled(ctx, transcript):
    """Each poll of a send's reply, the launcher's `transcript`, answers `transcript` from here on."""
    ctx.run = answering([], identity=IDENTITY, transcript=transcript)

def send_state(ctx):
    return ctx.db.execute("SELECT state FROM conductor_sends WHERE send_id = ?", (SEND,)).fetchone()["state"]

def held_answer(ctx, made, device, answer_id="0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"):
    """An answer of `device`'s placed on the `ask:` item, its hold of 10 s still waiting: the answer's id."""
    assert answer_call(ctx, "ask:" + made["id"], "A", hold_ms=10000, device=device, answer_id=answer_id)[0] == 202
    assert ask_item(ctx, made)["state"] == "held"
    return answer_id

def hold_state(ctx, answer_id):
    return ctx.db.execute("SELECT state FROM holds WHERE answer_id = ?", (answer_id,)).fetchone()["state"]

def read_call(ctx, item_id, body):
    """C3.3's read or unread of `item_id` posted to the signed API with `body`, as `answer_call` posts an answer, by a
    device enrolled now: `(status, body)`. The context is one made with the fixture fleet."""
    device = enrol(ctx)

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/items/{item_id}/read", body=json.dumps(body).encode(),
                             keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return r.status, await r.json()
    return run(go())


def test_unchanged_says_the_response_stands_and_costs_no_question_read(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    before = question_calls(sources)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert ask_item(ctx, made)["state"] == "open" and question_calls(sources) == before
    assert [call for call in sources.calls if call[0] == "output"][-1] == ("output", ARES, "v1")     # asked after by the version kept

def test_a_moved_version_under_the_same_response_withdraws_nothing(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    said(sources, BODY, at=CTX_NOW + 4, version="v2", request="r1", message="m1")        # a hook's record moved the transcript
    tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert ask_item(ctx, made)["state"] == "open"
    assert json.loads(verdict_of(ctx, made["id"])["response"])["content_version"] == "v2"   # kept, so the next tick reads unchanged
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert [call for call in sources.calls if call[0] == "output"][-1] == ("output", ARES, "v2")

@pytest.mark.parametrize("read", [dict(outcome="pending"), dict(outcome="completed", request_id="r2", message_id="m9", body="x"),
                                  dict(outcome="completed", request_id="r1", message_id="m2", body="x")])
def test_a_session_that_moved_on_resolves_the_item_in_the_session(tmp_path, read):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    moved(sources, read); tick_at(ctx, engine, sources, CTX_NOW + 20)
    item = ask_item(ctx, made)
    assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == ("resolved_elsewhere", "resolved_in_session", "Resolved in the session")
    assert (item["reason"]["at"], verdict_of(ctx, made["id"])["ended_at"]) == (ts(CTX_NOW + 20), CTX_NOW + 20)

@pytest.mark.parametrize("read", [dict(outcome="held", reason="x"), dict(LAUNCHER_FAILED), dict(outcome="completed"), None])
def test_a_read_that_proves_nothing_leaves_the_item(tmp_path, read):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    if read is None:
        sources.outputs[ARES] = Output("failed")                 # a failed `session output`
    else:
        moved(sources, read)
    tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert ask_item(ctx, made)["state"] == "open" and verdict_of(ctx, made["id"])["ended_at"] is None

def test_the_question_read_is_paced_at_10_s_and_made_for_a_versionless_read_only_when_it_differs(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4, version=None); tick_at(ctx, engine, sources, CTX_NOW + 5)   # a Pi session's read: no version
    sources.calls.clear()
    for t in (10, 15, 20, 25):
        tick_at(ctx, engine, sources, CTX_NOW + t)
    assert question_calls(sources) == 0                          # the same content and time: the response stands, unread
    sources.transcripts[ARES] = dict(outcome="held", reason="x")
    sources.outputs[ARES] = Output("read", "Another block.", None, CTX_NOW + 26)        # it differs: one read, then the pace
    for t, reads in ((30, 1), (35, 1), (39, 1), (40, 2)):
        tick_at(ctx, engine, sources, CTX_NOW + t)
        assert question_calls(sources) == reads, t
    assert ask_item(ctx, made)["state"] == "open"
    sources.outputs[ARES] = Output("read", "Another block.", None, CTX_NOW + 4)         # the time kept, and other content: it differs too
    tick_at(ctx, engine, sources, CTX_NOW + 50)                  # (M21: a read is never judged by its time alone)
    assert question_calls(sources) == 3

def test_a_versionless_read_that_stands_is_kept_by_its_own_time_and_read_no_more(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4, version=None); tick_at(ctx, engine, sources, CTX_NOW + 5)
    said(sources, BODY, at=CTX_NOW + 4.5, version=None)          # the same response, another time from agent-deck (M3)
    sources.calls.clear()
    for t in (20, 30, 40, 50):
        tick_at(ctx, engine, sources, CTX_NOW + t)
    assert question_calls(sources) == 1 and ask_item(ctx, made)["state"] == "open"       # confirmed once, then kept by that read's time
    kept = json.loads(verdict_of(ctx, made["id"])["response"])
    assert (kept["timestamp"], kept["read_timestamp"]) == (CTX_NOW + 4, CTX_NOW + 4.5)   # the question's `since` has not moved
    assert ask_item(ctx, made)["since"] == ts(CTX_NOW + 4)
    said(sources, BODY, at=CTX_NOW + 4, version="v7"); tick_at(ctx, engine, sources, CTX_NOW + 60)   # a read with a version: its version kept
    assert json.loads(verdict_of(ctx, made["id"])["response"]) == {
        "timestamp": CTX_NOW + 4, "request_id": "r1", "message_id": "m1", "content_version": "v7", "content_sha256": None}

def test_a_versionless_read_with_no_timestamp_is_never_the_one_kept_and_is_read_again_at_each_10_s(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4, version=None); tick_at(ctx, engine, sources, CTX_NOW + 5)
    sources.outputs[ARES] = Output("read", BODY.split("\n\n")[-1], None, None)      # the same content, and no timestamp from agent-deck (G4)
    sources.calls.clear()
    for t, reads in ((20, 1), (25, 1), (30, 2), (39, 2), (40, 3), (50, 4)):
        tick_at(ctx, engine, sources, CTX_NOW + t)
        assert question_calls(sources) == reads, t               # a read with no time proves nothing by its content: no shortcut
    assert ask_item(ctx, made)["state"] == "open"
    assert "read_timestamp" not in json.loads(verdict_of(ctx, made["id"])["response"])   # and no time is kept of it
    said(sources, BODY, at=CTX_NOW + 4, version=None); sources.calls.clear()
    tick_at(ctx, engine, sources, CTX_NOW + 60)                  # the response's own time again: the shortcut holds, by the time kept
    assert question_calls(sources) == 0

def by_version(sources):
    """`session output` answers as agent-deck does from here on: `unchanged` when it is asked after the version that
    the session's read would give."""
    plain = sources.output
    async def output(session, known):
        out = await plain(session, known)
        return Output("unchanged", version=known) if out.outcome == "read" and known is not None and out.version == known else out
    sources.output = output

def test_a_reused_question_read_that_confirms_keeps_no_version_of_an_output_read_made_after_it(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    declare(spool.path, ["--ask", "Second?", "--option", "A|Now", "--option", "B|Later"], now=CTX_NOW + 8)
    kept = json.loads(verdict_of(ctx, made["id"])["response"])
    by_version(sources)
    sources.outputs[ARES] = Output("read", "Something later.", "v9", CTX_NOW + 30)      # what the item's own read finds, made after
    sources.transcripts[ARES] = {"outcome": "completed", "request_id": "r1", "message_id": "m1", "body": "x"}     # the judging's `question` read
    tick_at(ctx, engine, sources, CTX_NOW + 31)                  # that read says r1/m1: the response stands by it (M2)
    assert ask_item(ctx, made)["state"] == "open" and question_calls(sources) == 2       # the accepting read and the judging's
    assert json.loads(verdict_of(ctx, made["id"])["response"]) == kept                   # and v9 was read after it: not kept (G3)
    sources.transcripts[ARES] = {"outcome": "completed", "request_id": "r2", "message_id": "m2", "body": "x"}     # the session had moved on
    tick_at(ctx, engine, sources, CTX_NOW + 41)                  # asked after v1, the read is not `unchanged`, and a new read decides
    assert [call for call in sources.calls if call[0] == "output"][-1] == ("output", ARES, "v1")
    assert ask_item(ctx, made)["reason"]["code"] == "resolved_in_session"

def test_a_question_read_that_stands_made_itself_keeps_the_version_of_the_output_read_before_it(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    by_version(sources)
    said(sources, BODY, at=CTX_NOW + 4, version="v2"); tick_at(ctx, engine, sources, CTX_NOW + 20)   # its own read, after its `output` read
    assert json.loads(verdict_of(ctx, made["id"])["response"])["content_version"] == "v2"
    before = question_calls(sources); tick_at(ctx, engine, sources, CTX_NOW + 31)
    assert question_calls(sources) == before and ask_item(ctx, made)["state"] == "open"  # `unchanged` from here on

def test_a_waiting_records_question_read_is_the_evidence_for_the_sessions_older_item_too(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    later = declare(spool.path, ["--ask", "Second?", "--option", "A|Now", "--option", "B|Later"], now=CTX_NOW + 8)
    moved(sources, GONE); sources.calls.clear()                  # the session at work on something new: the read is `pending`
    tick_at(ctx, engine, sources, CTX_NOW + 31)                  # the judging of the record that waits takes the 10 s pace's one read
    assert question_calls(sources) == 1 and waits(spool, later)  # which decides nothing of that record
    item = ask_item(ctx, made)                                   # and is the same evidence for the older question (M2)
    assert (item["state"], item["reason"]["code"]) == ("resolved_elsewhere", "resolved_in_session")

def test_a_question_read_of_an_earlier_tick_serves_no_later_one(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    declare(spool.path, ["--ask", "Second?", "--option", "A|Now", "--option", "B|Later"], now=CTX_NOW + 8)
    sources.outputs[ARES] = Output("read", "Something later.", "v9", CTX_NOW + 30)
    sources.transcripts[ARES] = {"outcome": "completed", "request_id": "r1", "message_id": "m1", "body": "x"}     # a body that confirms no response
    tick_at(ctx, engine, sources, CTX_NOW + 31)                  # the judging's read: for the item, its response stands by it
    assert ask_item(ctx, made)["state"] == "open"
    engine._question_read[ARES] = (CTX_NOW + 31, declared.Reading("pending"))        # were that read `pending`, kept from that tick,
    sources.outputs[ARES] = Output("read", "Something later still.", "v10", CTX_NOW + 32)
    tick_at(ctx, engine, sources, CTX_NOW + 36)                  # the pace holds this tick's own read back, and the old one proves nothing
    assert ask_item(ctx, made)["state"] == "open" and question_calls(sources) == 2       # the accepting read and one since

def test_no_leaving_while_a_send_of_the_gateways_to_the_session_is_in_flight(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    sent_row(ctx); polled(ctx, PENDING)                          # a send as the route writes one, its reply still to come (M16)
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert (ask_item(ctx, made)["state"], send_state(ctx)) == ("open", "sent")       # most likely the reply that the send awaits
    polled(ctx, {"outcome": "completed", "content": "Done."})    # the route matches its reply, and the send is in flight no more
    tick_at(ctx, engine, sources, CTX_NOW + 30)
    assert (ask_item(ctx, made)["reason"]["code"], send_state(ctx)) == ("resolved_in_session", "replied")

def test_a_declared_chat_whose_session_moved_on_is_answered_in_the_pane_and_comes_back_derived(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 20)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["reason"]["text"]) == ("resolved_elsewhere", "Answered at the terminal")
    assert (chat["shape"], chat["blocking"], chat["time_sensitive"]["value"], chat["deadline"]) == ("derived", PLAIN, False, None)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 20

@pytest.mark.parametrize("how", ["johns_message_sent", "the_agents_next_message", "done_for_now", "session_moved_on"])
def test_what_was_declared_on_a_chat_ends_four_ways(tmp_path, how):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking", "--risky", "--deadline", "1h")
    prior = json.loads(verdict_of(ctx, made["id"])["prior"])
    stood(sources)                                               # the response stands, but for the last case
    if how == "johns_message_sent":
        johns_message_sent(ctx, ARES, at=CTX_NOW + 8)
    elif how == "the_agents_next_message":
        put_message(ctx.db, {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 8)), "text": "On it."}, CTX_NOW + 8, "reply:send:test", False)
    elif how == "done_for_now":
        chat = get_item(ctx.db, CHAT)
        put_item(ctx.db, close(chat, "done_for_now", "done_for_now", CTX_NOW + 8, ctx.cfg.tz), CTX_NOW + 8, ctx.tag_key)
    else:
        moved(sources, GONE)
    tick_at(ctx, engine, sources, CTX_NOW + 20)
    chat = get_item(ctx.db, CHAT)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 20
    assert {key: chat[key] for key in PRIOR} == prior            # derived again, nothing blocking, no deadline
    assert chat["risk"] == {"level": "routine", "rule": None, "context_word": None}      # and its own risk: the declared floor gone

@pytest.mark.parametrize("kind,text,ended", [
    ("later", SAID, None),                                       # the declared response, as a later message's row
    ("shown", "Two are free.  Which host should\ntake the canary?", None),     # as a shown row's, its white space otherwise
    ("later", "On it.", CTX_NOW + 20),                           # other words: the agent's next message
])
def test_a_row_that_repeats_a_declared_response_ends_nothing_declared_on_the_chat(tmp_path, kind, text, ended):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")     # said at CTX_NOW + 4, accepted at + 5
    discussion, key = "9a8b7c6d5e4f3a2b1c0d9e8f", f"{kind}:9a8b7c6d5e4f3a2b1c0d9e8f:0123456789abcdef"
    row = {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 8)), "text": text, "binding": discussion}
    put_message(ctx.db, row, CTX_NOW + 8, key, False)            # as the engine stores a row's message (C8.3)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert newest_message(ctx.db, CHAT, "agent")[0] == key       # the chat's newest agent message is the row's
    assert verdict_of(ctx, made["id"])["ended_at"] == ended
    assert get_item(ctx.db, CHAT)["shape"] == ("declared" if ended is None else "derived")

@pytest.mark.parametrize("sent", [CTX_NOW + 4, CTX_NOW + 8])
def test_a_message_of_johns_made_before_the_acceptance_ends_nothing_declared_on_the_chat(tmp_path, sent):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")    # accepted at CTX_NOW + 5
    johns_message_sent(ctx, ARES, at=CTX_NOW + 3, sent=sent)     # made before the tick that accepted; sent before it too, or, still
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 20)  # in its hold at the acceptance, after it: made is what counts (M17)
    assert (get_item(ctx.db, CHAT)["shape"], verdict_of(ctx, made["id"])["ended_at"]) == ("declared", None)

def test_a_message_the_chat_held_already_is_no_next_message_and_the_one_after_it_is(tmp_path):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path, "--blocking")
    reply = {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 30)), "text": "A reply the direct route matched."}
    put_message(ctx.db, reply, CTX_NOW + 30, "reply:send:test", False)       # stamped when the gateway read it, no tick since
    second = declare(spool.path, ["--ask", "And which one after that?", "--blocking"], now=CTX_NOW + 20)
    said(sources, "Noted.\n\nAnd which one after that?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 35)                  # its response is older than that message, and joins behind it
    stood(sources, "v2"); tick_at(ctx, engine, sources, CTX_NOW + 40)
    assert newest_message(ctx.db, CHAT, "agent")[0] == "reply:send:test"
    assert (get_item(ctx.db, CHAT)["shape"], verdict_of(ctx, second["id"])["ended_at"]) == ("declared", None)
    put_message(ctx.db, {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 41)), "text": "On it."}, CTX_NOW + 41, "reply:send:next", False)
    tick_at(ctx, engine, sources, CTX_NOW + 45)                  # the agent's next message: what was declared ends
    assert (get_item(ctx.db, CHAT)["shape"], verdict_of(ctx, second["id"])["ended_at"]) == ("derived", CTX_NOW + 45)

def test_a_page_that_came_first_stands_as_the_declared_message_until_the_next_questions_page(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path, sessions=AT_PROMPT)
    made = declare(spool.path, [*CANARY, "--blocking"], now=CTX_NOW)
    page_pass(sources, where="local/ares-pipeline", question=CANARY[1], at=CTX_NOW + 5)
    tick_at(ctx, engine, sources, CTX_NOW + 6)                   # the scanner's page of the question comes first (CC-9)
    sources.state_changed = False
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 11)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 16)
    assert message_count(ctx, CHAT, "agent") == 1                # the page is the declared message: nothing has joined since
    assert (get_item(ctx.db, CHAT)["shape"], verdict_of(ctx, made["id"])["ended_at"]) == ("declared", None)
    page_pass(sources, where="local/ares-pipeline", question="Shall I drain the second one too?", at=CTX_NOW + 20)
    tick_at(ctx, engine, sources, CTX_NOW + 21)                  # the session's next question, paged: the agent's next message
    chat = get_item(ctx.db, CHAT)
    assert message_count(ctx, CHAT, "agent") == 2 and (chat["state"], chat["shape"], chat["blocking"]) == ("open", "derived", PLAIN)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 21

def test_a_second_declaration_on_a_chat_leaves_it_derived_when_it_ends(tmp_path):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path, "--blocking")
    second = declare(spool.path, ["--ask", "And which one after that?", "--blocking"], now=CTX_NOW + 20)
    said(sources, "Noted.\n\nAnd which one after that?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert get_item(ctx.db, CHAT)["blocking"] == {"value": True, "how": "declared", "blocks": None}
    johns_message_sent(ctx, ARES, at=CTX_NOW + 30); stood(sources, "v2")
    tick_at(ctx, engine, sources, CTX_NOW + 35)
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["blocking"]) == ("derived", PLAIN)           # no declaration stands: it blocks nothing and rings nothing
    assert (verdict_of(ctx, first["id"])["ended_at"], verdict_of(ctx, second["id"])["ended_at"]) == (CTX_NOW + 25, CTX_NOW + 35)

def test_the_session_ended_closes_the_item(tmp_path):
    gone = {session_id: session for session_id, session in SESSIONS.items() if session_id != ARES}
    for case, sessions in (("not_listed", gone), ("stopped", {**SESSIONS, ARES: replace(SESSIONS[ARES], status="stopped")})):
        ctx, engine, sources, spool, made = accepted_ask(tmp_path / case)
        sources.sessions = sessions; tick_at(ctx, engine, sources, CTX_NOW + 10)
        item = ask_item(ctx, made)
        assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == ("resolved_elsewhere", "session_ended", "Session ended"), case
    ctx, engine, sources, spool, made = accepted_ask(tmp_path / "listing_failed")
    sources.sessions, sources.hosts = {}, {"hera": HostState(False, CTX_NOW + 6, CTX_NOW)}
    tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert ask_item(ctx, made)["state"] == "open"                # a listing that failed is no evidence
    ctx, engine, sources, spool, made = accepted_chat(tmp_path / "chat", "--blocking")
    sources.sessions = gone; tick_at(ctx, engine, sources, CTX_NOW + 10)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["reason"]["code"], chat["shape"]) == ("resolved_elsewhere", "session_ended", "derived")

@pytest.mark.parametrize("ended", ["not_listed", "stopped"])
def test_an_item_whose_answer_is_on_its_way_is_not_closed_when_its_session_ends(tmp_path, ended):
    sessions = ({session_id: session for session_id, session in SESSIONS.items() if session_id != ARES} if ended == "not_listed"
                else {**SESSIONS, ARES: replace(SESSIONS[ARES], status="stopped")})
    ctx, engine, sources, spool, made = accepted_ask(tmp_path / "ask")
    item = ask_item(ctx, made)                                   # its label is being typed: the item is its answer's (M18)
    sending = put_item(ctx.db, {**item, "state": "sending", "stream": None}, CTX_NOW + 6, ctx.tag_key)
    sources.sessions = sessions; tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert ask_item(ctx, made) == sending and verdict_of(ctx, made["id"])["ended_at"] is None     # never `Session ended` under its executor
    ctx, engine, sources, spool, made = accepted_chat(tmp_path / "chat", "--blocking")
    chat = get_item(ctx.db, CHAT)                                # and a chat whose own write is on its way, the same
    sending = put_item(ctx.db, {**chat, "state": "sending", "stream": None}, CTX_NOW + 6, ctx.tag_key)
    sources.sessions = sessions; tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert get_item(ctx.db, CHAT) == sending and verdict_of(ctx, made["id"])["ended_at"] is None

def test_a_later_declaration_of_the_session_supersedes_its_open_ask_items(tmp_path):
    for case, argv in (("as_an_item", ["--ask", "Second?", "--option", "A|Now", "--option", "B|Later"]), ("on_its_chat", ["--ask", "Second?"])):
        ctx, engine, sources, spool, made = accepted_ask(tmp_path / case)
        second = declare(spool.path, argv, now=CTX_NOW + 20)
        said(sources, "So.\n\nSecond?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
        tick_at(ctx, engine, sources, CTX_NOW + 25)
        first = ask_item(ctx, made)
        assert (first["state"], first["reason"]["code"], first["reason"]["text"]) == ("resolved_elsewhere", "superseded", "Superseded"), case
        assert (verdict_of(ctx, made["id"])["ended_at"], verdict_of(ctx, second["id"])["ended_at"]) == (CTX_NOW + 25, None), case

def test_a_later_declaration_leaves_a_marked_read_item_marked_read_and_ends_its_declaration(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    read, at = mark_read(ask_item(ctx, made), CTX_NOW + 6, ctx.cfg.tz, noise=False)
    put_item(ctx.db, read, CTX_NOW + 6, ctx.tag_key); set_return_at(ctx.db, read["id"], at)
    declare(spool.path, ["--ask", "Second?"], now=CTX_NOW + 20)
    said(sources, "So.\n\nSecond?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    first = ask_item(ctx, made)
    assert (first["state"], first["reason"]["code"], verdict_of(ctx, made["id"])["ended_at"]) == ("marked_read", "marked_read", CTX_NOW + 25)

@pytest.mark.parametrize("state", ["uncertain", "sending"])
def test_an_uncertain_item_stays_uncertain_when_its_session_moves_on(tmp_path, state):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    item = ask_item(ctx, made)                                   # its answer's label may have been typed, or is being typed
    put_item(ctx.db, {**item, "state": state, "stream": stream_of({**item, "state": state})}, CTX_NOW + 6, ctx.tag_key)
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert (ask_item(ctx, made)["state"], ask_item(ctx, made)["reason"]) == (state, None)       # it is its answer's, never closed here
    ended = verdict_of(ctx, made["id"])["ended_at"]
    assert ended == (CTX_NOW + 20 if state == "uncertain" else None)         # an uncertain one is read no more; a sending one's stands
    if state == "uncertain":
        seen = len(sources.calls); tick_at(ctx, engine, sources, CTX_NOW + 40)
        assert not {call[0] for call in sources.calls[seen:]} & set(READS)

def test_johns_own_words_close_the_item_answered_text_with_his_device_as_the_winner(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    device = enrol(ctx)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 7, device=device)             # a message of his to the session, its delivery `sent`
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    item = ask_item(ctx, made)
    assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == ("answered", "answered_text", "Answered (text)")
    assert item["reason"]["at"] == ts(CTX_NOW + 8)                           # the send's time
    status, body = answer_call(ctx, item["id"], "A", device=device)
    assert (status, body["error"]["code"]) == (409, "already_answered") and body["error"]["reason"].startswith("Already answered on ")
    assert body["winner"] == {"by": "app", "device_id": device, "via": None, "choice": None, "at": ts(CTX_NOW + 8)}

@pytest.mark.parametrize("sent", [CTX_NOW - 29, CTX_NOW + 4])
def test_a_message_from_before_the_question_closes_nothing(tmp_path, sent):
    ctx, engine, sources, spool = scene(tmp_path)
    johns_message_sent(ctx, ARES, at=CTX_NOW - 30, sent=sent)                # sent before the session asked, or at the instant of the
    made = declare(spool.path, ARGV, now=CTX_NOW)                            # response that asks, which is not after it (M21)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert ask_item(ctx, made)["state"] == "open"

@pytest.mark.parametrize("via, state", [("app", "in_hold"), ("app", "sending"), ("app", "held_uncertain"), ("discord", "sent")])
def test_a_message_not_yet_sent_or_not_from_the_app_or_a_notification_closes_nothing(tmp_path, via, state):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    message = {**blank_message(CHAT, str(uuid.uuid4()), "john", ts(CTX_NOW + 7)), "text": "Hold it.", "via": via,
               "device_id": "7c1e2b9a40d3" if via == "app" else None,
               "delivery": {**delivery(state, None), "sent_at": ts(CTX_NOW + 8) if state == "sent" else None}}
    put_message(ctx.db, message, CTX_NOW + 7, "john:test", False)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)  # in its hold, on its way, perhaps not landed; or by Discord,
    assert ask_item(ctx, made)["state"] == "open" and verdict_of(ctx, made["id"])["ended_at"] is None    # which names no winner

LATER = [("app", "in_hold"), ("app", "cancelled"), ("app", "held_unsent"), ("pane", None), ("discord", "sent")]

@pytest.mark.parametrize("via, state", LATER)
def test_a_newer_message_of_his_that_names_no_winner_hides_no_sent_one(tmp_path, via, state):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    device = enrol(ctx)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 7, device=device)             # his answer in words, sent at + 8
    johns_message_that_names_no_winner(ctx, CTX_NOW + 9, via, state)         # his newest: in its hold, cancelled, held, in the pane, by Discord
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    item = ask_item(ctx, made)
    assert (item["state"], item["reason"]["code"], item["reason"]["at"]) == ("answered", "answered_text", ts(CTX_NOW + 8))
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 10
    assert json.loads(verdict_of(ctx, made["id"])["winner"]) == {"by": "app", "device_id": device, "via": None, "choice": None, "at": ts(CTX_NOW + 8)}

def test_a_sent_message_under_a_newer_unsent_one_drops_a_pending_hold_as_already_answered(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    ctx.holds.attach(engine); device = enrol(ctx)
    answer_id = held_answer(ctx, made, device)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 7, device=device)
    johns_message_that_names_no_winner(ctx, CTX_NOW + 9, "app", "cancelled")
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert (ask_item(ctx, made)["state"], ask_item(ctx, made)["reason"]["code"], hold_state(ctx, answer_id)) == ("answered", "answered_text", "dropped")
    assert answer_receipt(ctx, answer_id)["text"] == "Not sent: already answered on iPhone"          # never the line alone

@pytest.mark.parametrize("via, state", LATER)
def test_a_newer_message_of_his_that_names_no_winner_keeps_nothing_declared_on_the_chat(tmp_path, via, state):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    johns_message_sent(ctx, ARES, at=CTX_NOW + 8)                            # his next message in the chat, sent
    johns_message_that_names_no_winner(ctx, CTX_NOW + 9, via, state)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 20)
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["blocking"], verdict_of(ctx, made["id"])["ended_at"]) == ("derived", PLAIN, CTX_NOW + 20)

def test_a_message_sent_after_the_question_wins_though_a_newer_one_was_sent_before_it(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)   # the question's `since` is CTX_NOW + 4
    device = enrol(ctx)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 1, sent=CTX_NOW + 8, device=device)       # made first, held, and sent after the question
    johns_message_sent(ctx, ARES, at=CTX_NOW + 2, sent=CTX_NOW + 3, device="5e0d4c3b2a19")   # his newest, sent before the session asked
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    item = ask_item(ctx, made)
    assert (item["state"], item["reason"]["code"], item["reason"]["at"]) == ("answered", "answered_text", ts(CTX_NOW + 8))
    assert json.loads(verdict_of(ctx, made["id"])["winner"])["device_id"] == device

def test_only_messages_sent_before_the_question_close_nothing(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 1); johns_message_sent(ctx, ARES, at=CTX_NOW + 2)     # each sent before CTX_NOW + 4
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert ask_item(ctx, made)["state"] == "open" and verdict_of(ctx, made["id"])["ended_at"] is None

def test_a_reply_from_a_notification_wins_as_ha_with_its_via(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 7, device=None, via="iphone")
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    status, body = answer_call(ctx, "ask:" + made["id"], "A")
    assert (status, body["error"]["reason"]) == (409, "Already answered from a notification.")
    assert (body["winner"]["by"], body["winner"]["device_id"], body["winner"]["via"], body["winner"]["choice"]) == ("ha", None, "iphone", None)

def test_an_item_that_left_with_no_winner_reads_already_answered_in_the_pane_and_drops_a_hold_as_not_sent(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    ctx.holds.attach(engine); device = enrol(ctx)
    answer_id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
    assert answer_call(ctx, "ask:" + made["id"], "A", hold_ms=10000, device=device, answer_id=answer_id)[0] == 202
    assert ask_item(ctx, made)["state"] == "held"                # an answer placed, its hold still waiting
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 20)
    receipt = answer_receipt(ctx, answer_id)
    assert (receipt["state"], receipt["text"]) == ("dropped", "Not sent")    # no winner is known: the line alone
    answer = ask_item(ctx, made)["answer"]                       # no longer held: its hold's id and due time gone (C1.2; M13)
    assert (answer["answer_id"], answer["receipt"], answer["hold_id"], answer["due_at"]) == (answer_id, receipt, None, None)
    status, body = answer_call(ctx, "ask:" + made["id"], "A", device=device)
    assert (status, body["winner"]["by"], body["winner"]["choice"], body["error"]["reason"]) == (409, "unknown", None, "Already answered at the terminal.")
    assert body["winner"]["at"] == ts(CTX_NOW + 20)              # the time of the item's reason

def test_johns_message_closes_a_held_item_and_drops_its_hold_as_already_answered_on_his_device(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    ctx.holds.attach(engine); device = enrol(ctx)
    answer_id = held_answer(ctx, made, device)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 7, device=device)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    item, receipt = ask_item(ctx, made), answer_receipt(ctx, answer_id)
    assert (item["state"], item["reason"]["code"], hold_state(ctx, answer_id)) == ("answered", "answered_text", "dropped")
    assert (receipt["state"], receipt["code"], receipt["text"]) == ("dropped", "resolved", "Not sent: already answered on iPhone")
    assert (item["answer"]["answer_id"], item["answer"]["receipt"], item["answer"]["hold_id"], item["answer"]["due_at"]) == (
        answer_id, receipt, None, None)                                      # no longer held (C1.2; M13)
    status, body = answer_call(ctx, item["id"], "B", device=device)          # his words won, not the answer that the item still holds
    assert (status, body["winner"]) == (409, {"by": "app", "device_id": device, "via": None, "choice": None, "at": ts(CTX_NOW + 8)})

def test_the_close_for_johns_message_and_the_drop_of_its_hold_are_one_transaction(tmp_path, monkeypatch, caplog):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    ctx.holds.attach(engine); device = enrol(ctx)
    answer_id = held_answer(ctx, made, device)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 7, device=device)
    stood(sources)

    def failing(*args, **kwargs):
        raise RuntimeError("the transaction's last write")
    monkeypatch.setattr(declared, "end", failing)                # the close and the drop are written, then the ending fails
    tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert [e["item"] for e in events(caplog) if e["event"] == "withdraw.failed"] == ["ask:" + made["id"]]
    assert (ask_item(ctx, made)["state"], hold_state(ctx, answer_id), answer_receipt(ctx, answer_id)["state"]) == ("held", "held", "held")
    assert verdict_of(ctx, made["id"])["ended_at"] is None       # nothing of it stands: neither the close nor the drop
    monkeypatch.undo()
    tick_at(ctx, engine, sources, CTX_NOW + 15)
    assert (ask_item(ctx, made)["state"], hold_state(ctx, answer_id)) == ("answered", "dropped")
    assert answer_receipt(ctx, answer_id)["text"] == "Not sent: already answered on iPhone"
    assert (verdict_of(ctx, made["id"])["ended_at"], json.loads(verdict_of(ctx, made["id"])["winner"])["device_id"]) == (CTX_NOW + 15, device)

@pytest.mark.parametrize("state", ["refused", "marked_read"])
def test_johns_message_leaves_a_refused_and_a_marked_read_item_to_the_sessions_own_evidence(tmp_path, state):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    item = ask_item(ctx, made)
    if state == "refused":                                       # refused in its run: its question still open
        put_item(ctx.db, {**item, "state": "refused"}, CTX_NOW + 6, ctx.tag_key)
    else:
        put_item(ctx.db, mark_read(item, CTX_NOW + 6, ctx.cfg.tz, noise=False)[0], CTX_NOW + 6, ctx.tag_key)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 7)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert (ask_item(ctx, made)["state"], verdict_of(ctx, made["id"])["ended_at"]) == (state, None)
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 20)        # the session's own evidence closes the one, ends the other
    assert ask_item(ctx, made)["state"] == ("resolved_elsewhere" if state == "refused" else "marked_read")
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 20

def test_mark_read_returns_after_30_minutes_only_while_the_declared_question_still_stands(tmp_path):
    def marked(tmp):
        ctx, engine, sources, spool, made = accepted_ask(tmp, fleet=True)
        stood(sources)
        read, at = mark_read(ask_item(ctx, made), CTX_NOW + 6, ctx.cfg.tz, noise=False)
        assert at == CTX_NOW + 6 + 1800                          # an `ask:` item is a poll: J241's 30 minutes (CC-205)
        put_item(ctx.db, read, CTX_NOW + 6, ctx.tag_key); set_return_at(ctx.db, read["id"], at)
        tick_at(ctx, engine, sources, CTX_NOW + 10)
        assert verdict_of(ctx, made["id"])["ended_at"] is None   # Mark read ends nothing: the declaration stands, and is read on
        return ctx, engine, sources, made, at

    ctx, engine, sources, made, at = marked(tmp_path / "stands")
    tick_at(ctx, engine, sources, at - 1); assert ask_item(ctx, made)["state"] == "marked_read"
    tick_at(ctx, engine, sources, at); item = ask_item(ctx, made)
    assert (item["state"], item["marks"]["returned"], item["stream"]) == ("open", True, "blocking")     # back, once
    assert (item["escapes"]["reply"], item["escapes"]["chat"]) == (None, NEEDS_PANE)   # no Reply, ever (C1.2); its Chat fails closed
    tick_at(ctx, engine, sources, at + 5); item = ask_item(ctx, made)                  # until the next tick shapes it again (F4)
    assert item["escapes"] == {"reply": None, "chat": SESSIONS_CHAT, "more": None, "drop": None}
    rev = item["rev"]
    tick_at(ctx, engine, sources, at + 10)
    assert ask_item(ctx, made)["rev"] == rev                     # written only when it differs

    ctx, engine, sources, made, at = marked(tmp_path / "moved")
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 30)
    assert ask_item(ctx, made)["state"] == "marked_read" and verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 30
    assert answer_call(ctx, "ask:" + made["id"], "A")[0] == 409              # from the history: taken, its question gone
    tick_at(ctx, engine, sources, at)
    assert ask_item(ctx, made)["state"] == "marked_read" and due_returns(ctx.db, at + 1) == []   # the return is spent

    ctx, engine, sources, made, at = marked(tmp_path / "listing_failed")
    sources.hosts = {"hera": HostState(False, at - 5, CTX_NOW)}
    tick_at(ctx, engine, sources, at)
    assert due_returns(ctx.db, at + 1) == ["ask:" + made["id"]]              # it waits for a listing

def test_an_ask_item_marked_unread_has_no_reply_and_its_sessions_chat_again(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    stood(sources)
    before = ask_item(ctx, made)["escapes"]
    assert before == {"reply": None, "chat": SESSIONS_CHAT, "more": None, "drop": None}
    read, at = mark_read(ask_item(ctx, made), CTX_NOW + 6, ctx.cfg.tz, noise=False)
    put_item(ctx.db, read, CTX_NOW + 6, ctx.tag_key); set_return_at(ctx.db, read["id"], at)
    ctx.clock.t = CTX_NOW + 8
    run(_apply_unread(ctx, {"target": read["id"]}))             # Mark unread from the history, its hold fallen due
    item = ask_item(ctx, made)
    assert (item["state"], item["escapes"]["reply"], item["escapes"]["chat"]) == ("open", None, NEEDS_PANE)
    sources.hosts = {"hera": HostState(False, CTX_NOW + 9, CTX_NOW)}
    tick_at(ctx, engine, sources, CTX_NOW + 10)                  # while hera's listing failed nothing is judged: it stays disabled
    assert ask_item(ctx, made)["escapes"]["chat"] == NEEDS_PANE
    sources.hosts = {"hera": HostState(True, 0.0, CTX_NOW + 14)}
    tick_at(ctx, engine, sources, CTX_NOW + 15)
    assert ask_item(ctx, made)["escapes"] == before and ask_item(ctx, made)["state"] == "open"

def ended_and_marked_read(tmp_path):
    """An `ask:` item marked read whose declaration then ended, its session having moved on (C8.12)."""
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    stood(sources)
    read, at = mark_read(ask_item(ctx, made), CTX_NOW + 6, ctx.cfg.tz, noise=False)
    put_item(ctx.db, read, CTX_NOW + 6, ctx.tag_key); set_return_at(ctx.db, read["id"], at)
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 30)
    assert ask_item(ctx, made)["state"] == "marked_read" and verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 30
    return ctx, made

def test_mark_unread_of_an_ask_item_whose_declaration_has_ended_is_item_changed(tmp_path):
    ctx, made = ended_and_marked_read(tmp_path)
    status, body = read_call(ctx, "ask:" + made["id"], {"read": False, "reason": None, "hold_ms": 0})
    assert (status, body["error"]["code"]) == (409, "item_changed")
    assert ask_item(ctx, made)["state"] == "marked_read" and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0

def test_an_unread_held_when_the_declaration_ends_leaves_the_item_marked_read(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, made = ended_and_marked_read(tmp_path)
    run(_apply_unread(ctx, {"target": "ask:" + made["id"]}))                 # the hold falls due after the end
    assert ask_item(ctx, made)["state"] == "marked_read"
    assert [(e["event"], e["target"]) for e in events(caplog) if e["event"].startswith("unread.")] == [
        ("unread.declaration_ended", "ask:" + made["id"])]

def test_an_open_ask_items_chat_follows_its_sessions_binding(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    stood(sources)
    engine._bound_sessions = frozenset({ARES})                   # as a tick whose discussions bind the session's chat reads it
    engine._read_reach = lambda snap: None
    tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert ask_item(ctx, made)["escapes"]["chat"] == {"enabled": True, "via": "discussion", "reason": None}
    held = {**ask_item(ctx, made), "state": "held", "stream": None}
    put_item(ctx.db, held, CTX_NOW + 11, ctx.tag_key)            # an item not `open` keeps the escapes it has
    engine._bound_sessions = frozenset()
    tick_at(ctx, engine, sources, CTX_NOW + 15)
    assert ask_item(ctx, made)["escapes"]["chat"]["via"] == "discussion"

@pytest.mark.parametrize("op, polls", [("message", {"request_id": "r1"}), ("answer", {"request_id": "r1"}), ("message", {})])
def test_the_declared_response_matched_as_a_sends_reply_is_stored_once_and_ends_nothing(tmp_path, op, polls):
    ctx, engine, sources, spool = scene(tmp_path)                # the parked finding of Task 9: John messages the session, or
    blocking = declare(spool.path, [*CANARY, "--blocking"], now=CTX_NOW + 3)     # answers a poll of it, and its reply is a declared question
    sent_row(ctx, op=op, item_id="ask:" + "0" * 8 if op == "answer" else None, sent_at=CTX_NOW + 2)
    polled(ctx, {"outcome": "completed", "content": SAID, **polls})          # the turn that answers the send: the response itself
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)      # judged first, then the reply is matched
    chat, row = get_item(ctx.db, CHAT), verdict_of(ctx, blocking["id"])
    assert message_count(ctx, CHAT, "agent") == 1 and newest_message(ctx.db, CHAT, "agent")[0] == "declared:" + blocking["id"]
    assert (chat["shape"], chat["blocking"]["value"], chat["stream"], row["ended_at"]) == ("declared", True, "blocking", None)
    sent = ctx.db.execute("SELECT state, reply_message_id FROM conductor_sends").fetchone()
    assert tuple(sent) == ("replied", newest_message(ctx.db, CHAT, "agent")[1]["message_id"])     # its reply is that message
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert (get_item(ctx.db, CHAT)["shape"], verdict_of(ctx, blocking["id"])["ended_at"]) == ("declared", None)

def test_a_reply_to_another_request_that_says_the_same_words_is_the_agents_next_message(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")    # its response answers the request r1
    sent_row(ctx, sent_at=CTX_NOW + 6)
    polled(ctx, {"outcome": "completed", "content": SAID, "request_id": "r2"})   # asked again, word for word, in answer to a later one
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert message_count(ctx, CHAT, "agent") == 2 and newest_message(ctx.db, CHAT, "agent")[0] == "reply:send:" + SEND
    assert (get_item(ctx.db, CHAT)["shape"], verdict_of(ctx, made["id"])["ended_at"]) == ("derived", CTX_NOW + 10)

@pytest.mark.parametrize("key, text, ends", [
    ("turn:d1:t9", "Checking the two.\n\n" + SAID, False),       # a bound chat's discussion turn of the same response: its words
    ("reply:send:" + SEND, SAID.replace("\n\n", "\n"), False),    # a reply stored before, its send's request never learned
    ("turn:d1:t9", "Two are free. Which rack?", True)])           # other words: the agent's next message
def test_a_message_that_holds_the_declared_responses_words_is_not_the_agents_next(tmp_path, key, text, ends):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    put_message(ctx.db, {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 8)), "text": text, "format": "markdown"}, CTX_NOW + 8, key, False)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert (get_item(ctx.db, CHAT)["shape"], verdict_of(ctx, made["id"])["ended_at"]) == (("derived", CTX_NOW + 10) if ends else ("declared", None))


# One wait, one row (C8.12; slice B's concern 4, as ruled): the reply to a message of John's that is a declared
# question with options makes the `ask:` item, and its chat, whose newest agent message is that reply, leaves the
# stream `superseded` while the item's declaration stands, in whichever order the reply and the acceptance come.

def asked_in_a_reply(tmp_path, request="r1", text=BODY):
    """ARES's chat stored, in the stream, a send of the gateway's to it awaiting its reply (`sent_row`), C8.12's
    example declared after the send, and the session's next response `text`, which each poll of the send's reply
    gives as answering `request`: the scene, the record still waiting."""
    ctx, engine, sources, spool = scene(tmp_path, fleet=True)
    blocking_chat(ctx)
    sent_row(ctx, sent_at=CTX_NOW + 1)
    made = declare(spool.path, ARGV, now=CTX_NOW + 2)
    polled(ctx, {"outcome": "completed", "content": text, **({} if request is None else {"request_id": request})})
    return ctx, engine, sources, spool, made

def chat_state(ctx):
    chat = get_item(ctx.db, CHAT)
    return chat["state"], chat["stream"], None if chat["reason"] is None else chat["reason"]["code"]

SUPERSEDED = ("resolved_elsewhere", None, "superseded")

@pytest.mark.parametrize("request_id", ["r1", None])             # known by its request, or, where no poll named one, by its words
def test_a_chat_whose_reply_is_the_declared_poll_leaves_the_stream_when_the_reply_is_matched_after_the_acceptance(tmp_path, request_id):
    ctx, engine, sources, spool, made = asked_in_a_reply(tmp_path, request_id)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)      # accepted, and then the reply matched, in one tick
    assert send_state(ctx) == "replied" and newest_message(ctx.db, CHAT, "agent")[0] == "reply:send:" + SEND   # the chat keeps the reply
    assert chat_state(ctx) == SUPERSEDED and open_ids(ctx) == ["ask:" + made["id"]]      # and one row asks
    assert verdict_of(ctx, made["id"])["ended_at"] is None
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert chat_state(ctx) == SUPERSEDED and open_ids(ctx) == ["ask:" + made["id"]]      # and stays so

def test_a_chat_whose_reply_is_the_declared_poll_leaves_the_stream_when_the_acceptance_comes_after_the_reply(tmp_path):
    ctx, engine, sources, spool, made = asked_in_a_reply(tmp_path)
    tick_at(ctx, engine, sources, CTX_NOW + 5)                   # no response read for the record yet: the reply is matched first
    assert chat_state(ctx) == ("open", "blocking", None) and waits(spool, made)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert chat_state(ctx) == SUPERSEDED and open_ids(ctx) == ["ask:" + made["id"]]

def test_a_marked_read_ask_item_still_keeps_its_replys_chat_out_of_the_stream(tmp_path):
    ctx, engine, sources, spool, made = asked_in_a_reply(tmp_path)
    polled(ctx, PENDING)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)      # accepted, the send's reply not yet read
    assert chat_state(ctx) == ("open", "blocking", None)
    read, at = mark_read(ask_item(ctx, made), CTX_NOW + 6, "America/Los_Angeles", noise=False)
    put_item(ctx.db, read, CTX_NOW + 6, ctx.tag_key); set_return_at(ctx.db, read["id"], at)
    polled(ctx, {"outcome": "completed", "content": BODY, "request_id": "r1"})
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert chat_state(ctx) == SUPERSEDED and open_ids(ctx) == []                         # Mark read holds: no row comes back for it

@pytest.mark.parametrize("request_id, text", [
    ("r0", BODY),                                                # the same words in answer to another request: another turn
    (None, "Rebased; the suite is green."),                      # other words, and no request named
    ("r1", "")])                                                 # a reply that says nothing is no message
def test_a_reply_that_is_not_the_response_that_asked_leaves_the_chat_in_the_stream(tmp_path, request_id, text):
    ctx, engine, sources, spool, made = asked_in_a_reply(tmp_path, request_id, text)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert send_state(ctx) == "replied" and chat_state(ctx) == ("open", "blocking", None)
    assert open_ids(ctx) == [CHAT, "ask:" + made["id"]] or open_ids(ctx) == ["ask:" + made["id"], CHAT]

def test_a_chat_that_was_out_of_the_stream_is_brought_back_by_johns_reply_and_leaves_again_for_the_poll(tmp_path):
    ctx, engine, sources, spool, made = asked_in_a_reply(tmp_path)
    chat = get_item(ctx.db, CHAT)
    put_item(ctx.db, close(chat, "done_for_now", "done_for_now", CTX_NOW + 1, ctx.cfg.tz), CTX_NOW + 1, ctx.tag_key)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert chat_state(ctx) == SUPERSEDED and open_ids(ctx) == ["ask:" + made["id"]]      # one row, the poll's

def test_once_the_ask_items_declaration_has_ended_its_replys_chat_is_left_as_it_is(tmp_path):
    ctx, engine, sources, spool, made = asked_in_a_reply(tmp_path)
    polled(ctx, PENDING)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    with txn(ctx.db):
        declared.end(ctx.db, made["id"], CTX_NOW + 6)             # ended, as by an answer: the item asks no more
    polled(ctx, {"outcome": "completed", "content": BODY, "request_id": "r1"})
    tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert send_state(ctx) == "replied" and chat_state(ctx) == ("open", "blocking", None)

def test_an_ask_item_that_johns_words_close_in_the_ticks_evidence_leaves_its_replys_chat_in_the_stream(tmp_path):
    ctx, engine, sources, spool, made = asked_in_a_reply(tmp_path)
    polled(ctx, PENDING)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 6)                # his own words answer the poll, sent before the reply is matched
    polled(ctx, {"outcome": "completed", "content": BODY, "request_id": "r1"})
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)  # the evidence closes the item, and its declaration ends, in this tick
    assert (ask_item(ctx, made)["reason"]["code"], verdict_of(ctx, made["id"])["ended_at"]) == ("answered_text", CTX_NOW + 10)
    assert send_state(ctx) == "replied" and chat_state(ctx) == ("open", "blocking", None)

def test_a_chat_put_down_after_the_reply_is_not_taken_out_again_for_the_poll(tmp_path):
    ctx, engine, sources, spool, made = asked_in_a_reply(tmp_path)
    tick_at(ctx, engine, sources, CTX_NOW + 5)                   # the reply matched first
    put_item(ctx.db, close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", CTX_NOW + 6, ctx.cfg.tz), CTX_NOW + 6, ctx.tag_key)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert chat_state(ctx) == ("done_for_now", None, "done_for_now") and open_ids(ctx) == ["ask:" + made["id"]]

@pytest.mark.parametrize("key", ["turn:d1:t9", "prose:0123456789abcdef"])
def test_only_the_direct_routes_reply_takes_the_chat_out_and_a_discussions_turn_of_the_response_does_not(tmp_path, key):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    blocking_chat(ctx)                                           # the response in the chat by another way, as a bound chat's turn has it
    put_message(ctx.db, {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 4)), "text": BODY, "format": "markdown"}, CTX_NOW + 6, key, False)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert chat_state(ctx) == ("open", "blocking", None) and verdict_of(ctx, made["id"])["ended_at"] is None
