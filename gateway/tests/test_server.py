# gateway/tests/test_server.py
import json, plistlib, subprocess
from pathlib import Path
from agent_inbox.server import startup
from agent_inbox.store import put_item, get_item
from agent_inbox.readers.routerstore import RouterRow
from tests.helpers import run, make_ctx, router_row, records, accept_into

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090010.0
PLIST = Path(__file__).parents[1] / "launchd/org.newartisans.agent-inbox.plist"

def d1(ctx, item_id, router_id, state):
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(id=item_id, seq=0, rev=0, display_digest="", tag="", state=state, stream=None)
    item["native"] = {**item["native"], "router_id": router_id}
    return put_item(ctx.db, item, T0, ctx.tag_key)

def test_restart_drops_holds_and_settles_sends_without_calling(tmp_path):
    ctx = make_ctx(tmp_path); calls = []
    d1(ctx, "qna:000000000001", "000000000001", "held")
    ctx.holds.place("7c1e2b9a40d3", "answer", "qna:000000000001", 3000, T0)
    d1(ctx, "qna:000000000002", "000000000002", "sending")
    d1(ctx, "qna:000000000003", "000000000003", "sending")
    rows = {"000000000002": router_row(id="000000000002", status="recorded", choice=1,
                                       reply="app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"),
            "000000000003": router_row(id="000000000003", status="submitting", created=T0 - 200,
                                       reply="app:7c1e2b9a40d3:screen:1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d")}
    ctx.read_row = lambda qid: RouterRow(**rows[qid])
    async def no_calls(argv, **kw):
        calls.append(argv)
        raise AssertionError("startup must not call an owner")
    ctx.run = no_calls
    ctx.clock.advance(100)
    report = run(startup(ctx))
    assert (report["holds_dropped"], report["sends_settled"]) == (1, 2) and calls == []
    assert get_item(ctx.db, "qna:000000000001")["reason"]["text"] == "Not sent: gateway restarted"
    assert get_item(ctx.db, "qna:000000000002")["state"] == "answered"
    assert get_item(ctx.db, "qna:000000000003")["state"] == "uncertain"

def test_plist():
    subprocess.run(["plutil", "-lint", str(PLIST)], check=True, capture_output=True)
    doc = plistlib.loads(PLIST.read_bytes())
    assert doc["Label"] == "org.newartisans.agent-inbox" and doc["KeepAlive"] is True
    assert doc["ProgramArguments"][-1].endswith("/gateway/bin/agent-inbox serve")
    assert doc["EnvironmentVariables"]["PYTHONNOUSERSITE"] == "1"


# Beyond the brief: each settle of the startup and its order; the context that build_context makes; serving, its loops
# and its stop on SIGTERM, the streams ended at shutdown; the command; and the plist's values as Task 38 gives them.
# The row of 000000000002 above carries the choice that R1 keyed when it recorded the answer (`submissions`, C8.2), the
# one change to the brief's test: its item holds no answer, so without it C1.5's `Answered {key} · {secs} s` has no key.

import asyncio, dataclasses, logging, os, signal, socket, sqlite3, sys, time
import aiohttp
import pytest
from aiohttp import web
from yarl import URL
from agent_inbox import cli, gitrepo, server
from agent_inbox.api import chats as chats_module
from agent_inbox.clock import ts
from agent_inbox.config import load_config
from agent_inbox.engine import Engine
from agent_inbox.executors import router as router_executor
from agent_inbox.executors.discussion import SENDING_LINE, app_event, delivery, turn_key
from agent_inbox.executors.router import settle_from_row
from agent_inbox.health import Health
from agent_inbox.ids import new_token
from agent_inbox.logrule import setup_logging
from agent_inbox.model import blank_message
from agent_inbox.readers.catalog import Catalog
from agent_inbox.readers.discussions import Turn, find_turn
from agent_inbox.readers.routerstore import RouterUnavailable, read_row
from agent_inbox.receipts import line_receipt
from agent_inbox.routercopy import CopyGuard
from agent_inbox.sources import LiveSources
from agent_inbox.store import get_messages, put_message
from tests.helpers import (CTX_NOW, enrol, enrol_web, fake_runner, fixture_sources, kept_as, make_router_db,
                           router_store_of, sign_headers, web_toml)
from tests.test_discussion_chat import CHAT, DISC, chat
from tests.test_steward_answers import STQ, cut_off_send, in_flight

DEVICE = "7c1e2b9a40d3"
ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
OWN = f"app:{DEVICE}:screen:{ANSWER_ID}"  # the reply that names the card's own answer (C8.2's message)
CARD, ROW = "qna:000000000004", "000000000004"
SENDING = {"state": "sending", "code": None, "text": "Sending 1", "at": ts(T0)}
UNCERTAIN = {"state": "uncertain", "code": None, "text": "Uncertain: check the session", "at": ts(T0)}
GATEWAY = Path(__file__).parents[1]


@pytest.fixture(autouse=True)
def pristine_logging():
    """The logging that setup_logging, which a test or `serve` calls, leaves, put back as test_foundation does: its
    handler taken off the gateway's logger and the root logger, which has it too since the coordinator's ruling on
    Task 38 (in 40c), and the root logger's level as it was. It is put back before the test as well, since a module
    that runs earlier, test_app's or test_sync's, leaves the gateway's log set up."""
    root = logging.getLogger()
    level = root.level

    def put_back():
        logger = logging.getLogger("agent_inbox")
        for handler in list(logger.handlers):
            logger.removeHandler(handler)
            root.removeHandler(handler)
            handler.close()
        logger.setLevel(logging.NOTSET)
        logger.propagate = True
        root.setLevel(level)
        logging.getLogger("aiohttp.access").disabled = False

    put_back()
    yield
    put_back()


def logged(tmp_path, event=None):
    """The log's lines, those of `event` alone when given."""
    path = tmp_path / "gateway.log"
    lines = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
    return [line for line in lines if event is None or line["event"] == event]


def card(ctx, at=T0, item_id=CARD, router_id=ROW):
    """d1 `sending` with the app's answer, its choice 1, given at `at`, its receipt `Sending 1`, and the answer's row of
    `answers`, as the answer call and its applier leave them (Tasks 29 and 31)."""
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(id=item_id, seq=0, rev=0, display_digest="", tag="", state="sending", stream=None, answer={
        "answer_id": ANSWER_ID, "by": "app", "device_id": DEVICE, "via": None, "path": "screen", "choice": "1",
        "condition": None, "text": None, "given_at": ts(at), "hold_id": None, "due_at": None, "receipt": SENDING,
        "decision": None})
    item["native"] = {**item["native"], "router_id": router_id}
    put_item(ctx.db, item, at, ctx.tag_key)
    ctx.db.execute("INSERT INTO answers VALUES (?, ?, 'answer', ?, ?, NULL, 'sending', ?, '{}', NULL, ?)",
                   (DEVICE, ANSWER_ID, item_id, "0" * 64, json.dumps(SENDING), at))
    return item_id


def receipt_of(ctx, answer_id=ANSWER_ID):
    """The receipt on the answer's row of `answers`, its `state` checked to be the receipt's."""
    row = ctx.db.execute("SELECT state, receipt FROM answers WHERE answer_id = ?", (answer_id,)).fetchone()
    receipt = json.loads(row["receipt"])
    assert row["state"] == receipt["state"]
    return receipt


def refusing():
    """A runner that no call may reach: startup and the serving tests run no program."""
    return fake_runner({}, [])


# Cards left `sending`, from their router rows (C8.2, §4.7, P-F3; the coordinator's ruling on Task 30).

def calling(ctx, at=T0, op="router-call", **ids):
    """The `calling` record that the executor writes in a transaction of its own as a call of R1, or of R2, begins at
    `at` (the coordinator's ruling on Task 40c): of the card's own answer, unless `ids` name a message."""
    names = ids or {"answer_id": ANSWER_ID, "target": CARD, "question_id": ROW}
    append_audit(ctx.db, audit_body(op, at, device_id=DEVICE, **names, status="calling", reason=None), at)

@pytest.mark.parametrize("status", ["pending", "publishing", None])
def test_a_card_whose_row_is_still_open_or_cannot_be_read_is_uncertain_with_its_answer(tmp_path, status):
    # The stopped gateway's launcher may outlive it and claim an open row yet; a row that cannot be read tells nothing
    # of what was pressed. Either way the answer is never sent again, and John is asked to check. Amended for the
    # coordinator's ruling on Task 40c: so for a call in flight at the stop, its `calling` record with no outcome.
    ctx = make_ctx(tmp_path); card(ctx); calling(ctx)
    def read(qid):
        if status is None:
            raise RouterUnavailable("locked")
        return RouterRow(**router_row(id=qid, status=status))
    ctx.read_row = read
    assert run(startup(ctx))["sends_settled"] == 1
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("uncertain", "blocking", UNCERTAIN["text"])
    assert item["answer"]["receipt"] == receipt_of(ctx) == UNCERTAIN

def test_a_publishing_row_is_uncertain_only_when_its_launcher_may_outlive_the_gateway():
    row = RouterRow(**router_row(status="publishing"))
    at_startup, in_the_executor = (settle_from_row(row, T0, None, launcher_dead=dead) for dead in (False, True))
    assert (at_startup, in_the_executor) == (("uncertain", "uncertain"), None)  # the executor waits it out (C8.2)

def test_a_card_whose_row_recorded_its_own_answer_is_answered_from_the_tap(tmp_path):
    ctx = make_ctx(tmp_path); card(ctx, at=T0 - 30)
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="recorded", reply=OWN, choice=1))
    run(startup(ctx))
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("answered", None, "Answered 1 · 30 s")
    recorded = {"state": "recorded", "code": None, "text": "✓ Recorded", "at": ts(T0)}
    assert item["answer"]["receipt"] == receipt_of(ctx) == recorded

@pytest.mark.parametrize("reply,line", [
    ("1435990000000000000", "Already answered on Discord: 2."),
    ("app:5d4c3b2a1f0e:screen:1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "Already answered on another device: 2."),
])
def test_an_answer_whose_row_another_reply_holds_was_never_typed_and_is_refused_not_pending(tmp_path, reply, line):
    # R1 claims a row with its answer's reply before it presses any key (C8.2), so this answer was never typed. The item
    # follows the row, as after the executor's own call (`_from_row`): the engine's rule 1 closes it by its winner.
    # Amended for the coordinator's ruling on Task 40c: a call in flight at the stop, as R1 would have refused it.
    ctx = make_ctx(tmp_path); card(ctx); calling(ctx)
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="recorded", reply=reply, choice=2))
    run(startup(ctx))
    item = get_item(ctx.db, CARD)
    refused = {"state": "refused", "code": "not_pending", "text": line, "at": ts(T0)}
    assert (item["state"], item["answer"]["receipt"], receipt_of(ctx)) == ("sending", refused, refused)

def test_an_answer_whose_row_went_on_with_no_reply_is_refused_changed_and_the_item_follows_the_row(tmp_path):
    ctx = make_ctx(tmp_path); card(ctx); calling(ctx)  # amended for the ruling on Task 40c: a call in flight
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="resolved_elsewhere"))
    report = run(startup(ctx))
    assert (get_item(ctx.db, CARD)["state"], report["sends_settled"]) == ("sending", 0)  # rule 1 closes it, gone
    assert (receipt_of(ctx)["state"], receipt_of(ctx)["code"]) == ("refused", "changed")

@pytest.mark.parametrize("after,state", [(99, "sending"), (100, "uncertain")])
def test_a_submitting_rows_90_s_count_from_its_calls_start_never_from_the_rows_created(tmp_path, after, state):
    # Amended for the coordinator's ruling on Task 40c: the 90 s count from the call's `calling` record, 10 s after
    # the card went `sending` at T0 (a wait for the session's lock), its row created an hour before.
    ctx = make_ctx(tmp_path); card(ctx); calling(ctx, at=T0 + 10)
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="submitting", reply=OWN, created=T0 - 3600))
    ctx.clock.advance(after)
    run(startup(ctx))
    assert (get_item(ctx.db, CARD)["state"], receipt_of(ctx)["state"]) == (state, state)


def test_a_cut_off_cards_call_is_recorded_once_whatever_its_row_says_yet(tmp_path):
    # §12.9: the call's result, cut off, so that the answer's trail does not end at its hold-apply. A later start that
    # finds the card still `sending`, its row having said nothing yet, makes no second record of the one call.
    # Amended for the coordinator's ruling on Task 40c: the record follows the call's `calling` record.
    ctx = make_ctx(tmp_path); card(ctx); calling(ctx)
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="submitting", reply=OWN, created=T0 - 3600))
    ctx.clock.advance(30)
    run(startup(ctx))
    assert (get_item(ctx.db, CARD)["state"], receipt_of(ctx)) == ("sending", SENDING)  # within its 90 s: rule 1's
    ctx.clock.advance(60)
    run(startup(ctx))
    assert (get_item(ctx.db, CARD)["state"], receipt_of(ctx)["state"]) == ("uncertain", "uncertain")
    (began, record) = records(ctx, "router-call")
    assert (began["status"], began["at"]) == ("calling", ts(T0))
    assert record == {"op": "router-call", "at": ts(T0 + 30), "device_id": DEVICE, "answer_id": ANSWER_ID,
                      "target": CARD, "question_id": ROW, "status": "error", "reason": "cut_off", "replayed": False,
                      "seq": record["seq"]}

def test_a_cards_settle_and_the_record_of_its_call_are_written_together_or_not_at_all(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path); card(ctx); setup_logging(tmp_path / "gateway.log")
    calling(ctx)  # amended for the coordinator's ruling on Task 40c: a call in flight at the stop takes its record
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="recorded", reply=OWN, choice=1))
    def fails(*args, **kwargs):
        raise sqlite3.OperationalError("disk I/O error")
    monkeypatch.setattr(router_executor, "_record_call", fails)
    run(startup(ctx))
    assert (get_item(ctx.db, CARD)["state"], get_item(ctx.db, CARD)["answer"]["receipt"], receipt_of(ctx)) == (
        "sending", SENDING, SENDING)  # nothing settled without its record: the next start settles it
    assert [line["item"] for line in logged(tmp_path, "startup.settle_failed")] == [CARD]


# Steward answers, messages and held items (the coordinator's rulings on Tasks 33 to 35, carried to Task 38).

@pytest.mark.parametrize("send,state,text", [(None, "refused", "Not sent"),
                                             ("sending", "uncertain", "Uncertain: check the session")])
def test_a_cut_off_steward_answer_is_settled_from_its_send_row_after_the_conductor_routes_settle(tmp_path, send, state,
                                                                                                text):
    # No send's id kept on its row: nothing was typed. A send cut off after its baseline may have landed: uncertain.
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    ctx.run = refusing()
    in_flight(ctx)
    if send is not None:
        cut_off_send(ctx, send)
    assert run(startup(ctx))["sends_settled"] == 1
    item = get_item(ctx.db, STQ)
    assert (item["state"], item["answer"]["receipt"]["text"], receipt_of(ctx)["text"]) == (state, text, text)
    (record,) = [json.loads(r["body"]) for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'steward-answer'")]
    assert (record["state"], record["code"]) == (state, "cut_off")

def johns_sending(ctx, message_id, route, hold_id=None):
    """John's message `message_id` in CHAT, `sending` as its applier leaves it, and its row of `answers`, which names
    the route that carries it (C3.4) and the hold that carried it."""
    message = blank_message(CHAT, message_id, "john", ts(T0))
    message.update(via="app", device_id=DEVICE, text="Append speed most.", binding=DISC,
                   delivery=delivery("sending", SENDING_LINE))
    put_message(ctx.db, message, T0, turn_key(app_event(DEVICE, message_id)), False)
    sending = {"state": "sending", "code": None, "text": SENDING_LINE, "at": ts(T0)}
    ctx.db.execute("INSERT INTO answers VALUES (?, ?, 'message', ?, ?, ?, 'sending', ?, ?, NULL, ?)",
                   (DEVICE, message_id, CHAT, "0" * 64, hold_id, json.dumps(sending), json.dumps({"route": route}), T0))

def test_messages_left_sending_are_settled_from_their_routes_records(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx); ctx.run = refusing()
    saved, unsaved, cut, unsent = ("4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d",
                                   "6e4f1c3a-ad5f-4b8c-9e3a-4f5a6b7c8d9e", "7f5a2d4b-be6a-4c9d-8f4b-5a6b7c8d9e0f")
    unsent_hold = "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e"
    johns_sending(ctx, saved, "discussion"); johns_sending(ctx, unsaved, "discussion")
    for mid in (saved, unsaved):  # amended for the coordinator's ruling on Task 40c: R2 called for each, cut off
        calling(ctx, op="discussion-call", message_id=mid, target=CHAT, discussion_id=DISC)
    johns_sending(ctx, cut, "conductor"); johns_sending(ctx, unsent, "conductor", hold_id=unsent_hold)
    ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, item_id, op, prompt, "
                   "baseline, sent_at, state, reply_message_id, hold_id, device_id) VALUES (?, ?, ?, ?, NULL, "
                   "'message', ?, '{}', NULL, 'sending', NULL, NULL, ?)",
                   ("0c4f7d2e-8a1b-4e3c-9f5d-6b7a8c9d0e1f", "c3d4e5f6-1794010000", CHAT, cut, "Append speed most.",
                    DEVICE))  # its baseline kept: the text may have landed
    turns = {app_event(DEVICE, saved): Turn(app_event(DEVICE, saved), "9a8b7c6d5e4f3a2b1c0d9e8f", "Append speed most.",
                                            "received", T0, None, None, None, None, None, None)}
    ctx.find_turn = turns.get  # R2 saved one turn of the two; the other it never inserted
    # Amended for the coordinator's ruling on Task 38 (in 40c): the start comes once R2's bound has passed since the
    # messages went `sending`, so that a turn not inserted by then never will be.
    ctx.clock.advance(discussion.CUT_OFF_BOUND_S)
    assert run(startup(ctx))["sends_settled"] == 4
    states = {m["message_id"]: (m["delivery"]["state"], m["delivery"]["line"])
              for m in get_messages(ctx.db, CHAT, None, 10)[0]}
    assert states == {saved: ("saved", "Saved"), unsaved: ("refused", "Not sent"),
                      cut: ("held_uncertain", "Held: input may have landed; check the session"),
                      unsent: ("refused", "Not sent")}
    assert [receipt_of(ctx, mid)["state"] for mid in (saved, unsaved, cut, unsent)] == [
        "saved", "refused", "held_uncertain", "refused"]
    # §12.9: each route's record of what the stop cut off, so that no message's trail ends at its hold-apply.
    assert sorted((r["message_id"], r["discussion_id"], r["status"], r["reason"])
                  for r in records(ctx, "discussion-call") if r["status"] != "calling") == sorted(
        [(saved, DISC, "error", "cut_off"), (unsaved, DISC, "error", "cut_off")])
    sent = {r["message_id"]: (r["send_id"], r["hold_id"], r["send_op"], r["state"], r["code"])
            for r in records(ctx, "conductor-send")}
    assert sent == {cut: ("0c4f7d2e-8a1b-4e3c-9f5d-6b7a8c9d0e1f", None, "message", "uncertain", "cut_off"),
                    unsent: (None, unsent_hold, "message", "refused", "cut_off")}  # no send was made for it

def test_a_discussion_message_whose_store_cannot_be_read_stays_sending(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx)
    mid = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    johns_sending(ctx, mid, "discussion")  # make_ctx's discussion store is not there
    # amended for the coordinator's ruling on Task 40c: R2 called for it, and cut off
    calling(ctx, op="discussion-call", message_id=mid, target=CHAT, discussion_id=DISC)
    assert run(startup(ctx))["sends_settled"] == 0
    (message,) = get_messages(ctx.db, CHAT, None, 10)[0]
    assert message["delivery"]["state"] == "sending"  # R2 may have saved it: no Not sent is told
    run(startup(ctx))  # a later start that still cannot read the store makes no second record of the one submit
    event = app_event(DEVICE, mid)
    ctx.find_turn = {event: Turn(event, DISC, "Append speed most.", "received", T0, None, None, None, None, None,
                                 None)}.get
    run(startup(ctx))  # nor one that can, and settles it
    (message,) = get_messages(ctx.db, CHAT, None, 10)[0]
    assert (message["delivery"]["state"], receipt_of(ctx, mid)["state"]) == ("saved", "saved")
    (began, record) = records(ctx, "discussion-call")
    assert (record["message_id"], record["status"], record["reason"], record["at"]) == (mid, "error", "cut_off", ts(T0))

def test_a_held_item_that_no_pending_hold_names_is_uncertain_and_one_a_hold_names_is_dropped(tmp_path):
    # An applied hold whose applier the stop cut off before it moved its item out of `held` (the ruling carried to Task
    # 38); a pending hold's item comes back as every restart's does. Amended for M41 of the whole-branch review: the
    # applied hold's applier wrote nothing, so it is dropped as a restart too, its item back, never `uncertain`.
    ctx = make_ctx(tmp_path)
    d1(ctx, "qna:000000000001", "000000000001", "held")
    ctx.holds.place(DEVICE, "answer", "qna:000000000001", 3000, T0)
    card(ctx)
    item = get_item(ctx.db, CARD)
    held_receipt = {"state": "held", "code": None, "text": "Answered 1 · Undo", "at": ts(T0)}
    item.update(state="held", stream=None, answer={**item["answer"], "receipt": held_receipt})
    put_item(ctx.db, item, T0, ctx.tag_key)
    ctx.db.execute("UPDATE answers SET state = 'held', receipt = ?", (json.dumps(held_receipt),))
    applied = ctx.holds.place(DEVICE, "answer", CARD, 0, T0, answer_id=ANSWER_ID)
    ctx.db.execute("UPDATE holds SET state = 'applied' WHERE hold_id = ?", (applied["hold_id"],))
    assert run(startup(ctx))["holds_dropped"] == 1
    assert get_item(ctx.db, "qna:000000000001")["reason"]["code"] == "not_sent_restart"  # a hold that names no answer
    # The card's hold held an answer of John's: the item does not come back, and the answer is kept (C8.21; J90)
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["stream"], item["reason"]) == kept_as(receipt_of(ctx), "restart")
    assert item["answer"]["receipt"] == receipt_of(ctx) and item["state"] == "delivering"
    assert records(ctx, "hold-uncertain") == []
    record = records(ctx, "hold-drop")[-1]  # §12.9: the answer's trail goes on past its hold-apply
    assert (record["hold_id"], record["hold_op"], record["target"], record["answer_id"], record["code"]) == (
        applied["hold_id"], "answer", CARD, ANSWER_ID, "restart")

def test_a_cut_off_mark_read_settles_its_item_through_its_hold_and_leaves_the_items_earlier_answer(tmp_path):
    # Mark read takes a refused item `held` (C1.4). Its hold carries no answer, so its settle gives the refused answer
    # that the item holds from before no receipt: the answer keeps its own, on the item and on its row. Amended for M41
    # of the whole-branch review: its applier wrote nothing, so its hold is dropped as a restart, and the item comes
    # back as it was when the mark took it, refused.
    ctx = make_ctx(tmp_path); card(ctx)
    changed = line_receipt("refused", "changed", T0, ctx.cfg.tz)
    item = get_item(ctx.db, CARD)
    item.update(state="held", stream=None, answer={**item["answer"], "receipt": changed})
    put_item(ctx.db, item, T0, ctx.tag_key)
    ctx.db.execute("UPDATE answers SET state = 'refused', receipt = ?", (json.dumps(changed),))
    read = ctx.holds.place(DEVICE, "read", CARD, 3000, T0, note="read",
                           prior_state={CARD: {"state": "refused", "reason": item["reason"]}})
    ctx.db.execute("UPDATE holds SET state = 'applied' WHERE hold_id = ?", (read["hold_id"],))  # its applier cut off
    run(startup(ctx))
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["answer"]["receipt"], receipt_of(ctx)) == ("refused", changed, changed)
    assert records(ctx, "hold-uncertain") == []
    (record,) = records(ctx, "hold-drop")
    assert (record["hold_id"], record["hold_op"], record["answer_id"], record["code"]) == (
        read["hold_id"], "read", None, "restart")

def test_a_cut_off_batch_hold_settles_each_item_it_holds_once_and_a_held_item_no_hold_names_is_left(tmp_path):
    # A batch of notices read names its items in `targets`, its target the first: one settle and one record for the
    # hold. An item `held` that no hold names, which no write leaves, is logged, and, amended for the coordinator's
    # ruling on Task 38 (in 40c), settled `uncertain` with no hold to record, so that it is no longer out of the stream
    # for good. Amended for M41 of the whole-branch review: the batch's applier wrote nothing, so its hold is dropped as
    # a restart, its items back in their run.
    ctx = make_ctx(tmp_path); setup_logging(tmp_path / "gateway.log")
    first, second, stray = "qna:000000000005", "qna:000000000006", "qna:000000000007"
    for item_id in (first, second, stray):
        d1(ctx, item_id, item_id.removeprefix("qna:"), "held")
    batch = ctx.holds.place(DEVICE, "read-batch", first, 3000, T0, targets=[first, second])
    ctx.db.execute("UPDATE holds SET state = 'applied' WHERE hold_id = ?", (batch["hold_id"],))
    run(startup(ctx))
    assert [get_item(ctx.db, item_id)["state"] for item_id in (first, second, stray)] == ["open", "open", "uncertain"]
    assert records(ctx, "hold-uncertain") == []
    (record,) = records(ctx, "hold-drop")
    assert (record["hold_id"], record["targets"], record["code"]) == (batch["hold_id"], [first, second], "restart")
    assert [line["item"] for line in logged(tmp_path, "holds.unheld")] == [stray]
    # The start's line counts the held items settled, the two that the batch's drop gave back and the one settled
    # alone, as `held_settled`: since M41 of the whole-branch review most come back Not sent, not `uncertain`.
    assert [line["held_settled"] for line in logged(tmp_path, "server.recovered")] == [3]

def test_importing_the_server_registers_every_held_ops_applier():
    # In a fresh interpreter, as `agent-inbox serve` starts: the restart's drop then tells each op's on_drop, and no due
    # hold is dropped as having no applier (the coordinators' rulings on Tasks 30c, 31 and 33). Amended for Task 9 of
    # the dialog plan: the Reply's applier, which `api.dialog` registers, is among them; and for Task 10, the held
    # Chat's, which it registers too.
    code = ("import agent_inbox.server; from agent_inbox.appliers import HOLD_APPLIERS; "
            "print(' '.join(sorted(HOLD_APPLIERS)))")
    out = subprocess.run([sys.executable, "-c", code], cwd=GATEWAY, env={**os.environ, "PYTHONPATH": str(GATEWAY)},
                         check=True, capture_output=True, text=True).stdout.split()
    assert out == sorted(["answer", "read", "read-batch", "unread", "more", "drop", "message", "resend", "done",
                          "digest", "undo-decision", "reply", "chat", "flag"])   # and CC-248's, by `api.flagging`

def test_a_message_held_at_the_restart_is_not_sent_by_its_ops_on_drop(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx)
    message = blank_message(CHAT, "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "john", ts(T0))
    hold = ctx.holds.place(DEVICE, "message", CHAT, 3000, T0)
    message.update(via="app", device_id=DEVICE, text="Append speed most.",
                   delivery=delivery("in_hold", None, hold_id=hold["hold_id"], due_at=hold["due_at"]))
    put_message(ctx.db, message, T0, turn_key(app_event(DEVICE, message["message_id"])), False)
    ctx.db.execute("INSERT INTO answers VALUES (?, ?, 'message', ?, ?, ?, 'in_hold', ?, ?, NULL, ?)",
                   (DEVICE, message["message_id"], CHAT, "0" * 64, hold["hold_id"],
                    json.dumps({"state": "in_hold", "code": None, "text": None, "at": ts(T0)}),
                    json.dumps({"route": "discussion"}), T0))
    run(startup(ctx))
    (stored,) = get_messages(ctx.db, CHAT, None, 10)[0]
    assert (stored["delivery"]["state"], stored["delivery"]["line"]) == ("refused", "Not sent: gateway restarted")

def test_a_drop_that_cannot_be_made_stops_the_start_before_anything_else(tmp_path):
    ctx = make_ctx(tmp_path); card(ctx)
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="recorded", reply=OWN, choice=1))
    def fails(now):
        raise sqlite3.OperationalError("database is locked")
    ctx.holds.drop_pending_at_start = fails
    with pytest.raises(sqlite3.OperationalError):
        run(startup(ctx))
    assert get_item(ctx.db, CARD)["state"] == "sending"  # fail closed: nothing settled, no hold loop

def test_a_broken_audit_chain_is_logged_with_its_seq_and_the_start_goes_on(tmp_path):
    ctx = make_ctx(tmp_path); setup_logging(tmp_path / "gateway.log")
    ctx.holds.place(DEVICE, "read", CARD, 3000, T0)  # hold-place, then the restart's hold-drop
    ctx.db.execute("UPDATE audit SET body = replace(body, 'read', 'reed') WHERE seq = 1")
    report = run(startup(ctx))
    assert report["holds_dropped"] == 1
    assert [line["seq"] for line in logged(tmp_path, "audit.broken")] == [1]

def test_startup_drops_the_devices_still_pending_after_ten_minutes(tmp_path):
    ctx = make_ctx(tmp_path)
    enrol_web(ctx, confirm=False)
    ctx.clock.advance(601)
    assert run(startup(ctx))["pending_expired"] == 1

def test_startup_checks_the_copys_files_then_its_stores_once_what_was_in_flight_is_settled(tmp_path):
    ctx = make_ctx(tmp_path); card(ctx); checked = []
    calling(ctx)  # amended for the coordinator's ruling on Task 40c: a call in flight at the stop
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="pending"))
    class Guard:
        def check_files(self, now):
            checked.append(("files", get_item(ctx.db, CARD)["state"], now))
            return True
        async def check_stores(self, now):
            checked.append(("stores", get_item(ctx.db, CARD)["state"], now))
            return []
    ctx.copy = Guard()
    run(startup(ctx))
    assert checked == [("files", "uncertain", T0), ("stores", "uncertain", T0)]


# The context (design §12.2), in development, which reads no keychain.

def test_build_context_makes_one_context_whose_parts_share_the_engines_sources_and_holds(tmp_path):
    (tmp_path / "gateway.toml").write_text(f'conductor_dir = "{tmp_path / "c"}"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    ctx = server.build_context(cfg)
    try:
        assert ctx.engine.sources is ctx.sources and isinstance(ctx.sources, LiveSources)  # CC-22: the fleet's reader
        assert (isinstance(ctx.copy, CopyGuard), isinstance(ctx.catalog, Catalog),
                isinstance(ctx.health_checks, Health), ctx.health()["gateway"]["env"]) == (True, True, True, "dev")
        assert ctx.tag_key == (tmp_path / "tag.key").read_bytes() and len(ctx.tag_key) == 32  # the development key
        director = tmp_path / "fleet/director"  # the development fleet's stores, never the live conductor's
        assert (ctx.read_row.func, ctx.read_row.args) == (read_row, (director / "discord-qna.sqlite3",))
        assert (ctx.find_turn.func, ctx.find_turn.args) == (find_turn, (director / "direct-threads.sqlite3",))
        held = ctx.holds.place(DEVICE, "read", CARD, 3000, T0)
        for listener in ctx.engine.listeners:  # the holds hear the engine: an item it closes drops its holds
            listener(CARD, None)
        (state,) = ctx.db.execute("SELECT state FROM holds WHERE hold_id = ?", (held["hold_id"],)).fetchone()
        assert state == "dropped"
    finally:
        ctx.db.close()
    assert (tmp_path.stat().st_mode & 0o777, cfg.store_path.stat().st_mode & 0o777) == (0o700, 0o600)


# Serving (§12.1, §12.2): one app on its listener, the loops, and the stop.

from tests.helpers import CHANNELS_TEXT, fake_text_runner, until  # the whole-branch review's M64

def serving_ctx(tmp_path, monkeypatch):
    """A context as build_context makes one, over the fixture fleet, whose every program is refused but agent-mail,
    a stand-in that answers its two calls: its engine, holds, health and catalog, and its listener on 127.0.0.1,
    on a free port. The runner that the serving starts is kept in `ctx.runners`."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    ctx.cfg = dataclasses.replace(ctx.cfg, port=0)
    ctx.run = refusing()
    # the dashboard's Task 9: the fleet's loop reads agent-mail's two calls, which here answer, so that no serving
    # test's log gains a failed round
    ctx.run_text = fake_text_runner({"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}, [])
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.attach_health(Health(ctx))
    ctx.runners = []
    listen = server.start_listeners
    async def listening(app, cfg):
        ctx.runners.append(await listen(app, cfg))
        return ctx.runners[-1]
    monkeypatch.setattr(server, "start_listeners", listening)
    setup_logging(tmp_path / "gateway.log")
    return ctx

def test_serving_recovers_first_then_one_app_answers_on_its_listener_until_sigterm(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    device = enrol(ctx)
    d1(ctx, "qna:000000000001", "000000000001", "held")
    pending = ctx.holds.place(device, "answer", "qna:000000000001", 0, T0)  # due already: dropped, never applied
    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        await until(lambda: ctx.runners, timeout=10.0)
        ((address, port),) = ctx.runners[0].addresses
        assert address == "127.0.0.1"
        async with aiohttp.ClientSession() as session:
            async with session.get(f"http://127.0.0.1:{port}/v1/sync") as r:
                assert (r.status, (await r.json())["error"]["code"]) == (401, "signature_missing")
            headers = sign_headers("GET", "/v1/stream", "after=0", b"", device + ".sig", 1, int(CTX_NOW), new_token())
            url = URL(f"http://127.0.0.1:{port}/v1/stream?after=0", encoded=True)
            async with session.get(url, headers=headers) as stream:
                assert stream.status == 200 and (await stream.content.readline()).startswith(b"id: ")
                assert signal.getsignal(signal.SIGTERM) not in (signal.SIG_DFL, None)  # the serving's own handler
                os.kill(os.getpid(), signal.SIGTERM)
                async with asyncio.timeout(server.STREAMS_END_S + 3):  # ended by the bus, not aiohttp's minute
                    await stream.content.read()
        async with asyncio.timeout(server.WIND_DOWN_S + 5):
            await serving
        with pytest.raises(OSError):  # the listener is closed
            await asyncio.open_connection("127.0.0.1", port)
    run(go())
    row = ctx.db.execute("SELECT state, reason FROM holds WHERE hold_id = ?", (pending["hold_id"],)).fetchone()
    assert (row["state"], json.loads(row["reason"])["code"]) == ("dropped", "restart")
    # amended for M25 and M69 of the whole-branch review: the listener says that it is bound
    served = [(line["event"], line.get("listener")) for line in logged(tmp_path) if line["event"].startswith("server.")]
    assert served == [("server.recovered", None), ("server.listening", "loopback"), ("server.started", None),
                      ("server.stopped", None)]
    assert signal.getsignal(signal.SIGTERM) is signal.SIG_DFL  # put back

# M25, M69 and M33 of the whole-branch review (the coordinator's ruling): before its recovery the start checks that
# its listener can be bound, and fails at once when it cannot; a stop heard during the startup serves nothing; and
# while it serves, a listener whose address could not be bound is tried again every LISTEN_RETRY_S, each try logged,
# until it binds.

def test_a_start_at_which_the_address_cannot_be_bound_fails_before_its_recovery(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    recovered = []
    async def startup(ctx):
        recovered.append(True)
        return {}
    monkeypatch.setattr(server, "startup", startup)
    # amended for the residual round's ruling on the re-review of slice D: bounded, so that a precheck that regressed
    # fails within seconds rather than serving with no listener until a stop; and the OSError is the precheck's own,
    # never the bound's TimeoutError, which is an OSError too
    with socket.socket() as other:  # another process's listener, on the port the gateway is configured to take
        other.bind(("127.0.0.1", 0))
        other.listen()
        ctx.cfg = dataclasses.replace(ctx.cfg, port=other.getsockname()[1])
        with pytest.raises(OSError) as refused:
            run(asyncio.wait_for(server.serve_context(ctx), 10))
    assert not isinstance(refused.value, TimeoutError)
    assert str(refused.value.strerror).startswith("hera's loopback address cannot be bound")
    assert (recovered, ctx.runners, logged(tmp_path)) == ([], [], [])
    assert signal.getsignal(signal.SIGTERM) is signal.SIG_DFL


def test_a_stop_heard_during_the_startup_serves_nothing(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    async def startup(ctx):
        os.kill(os.getpid(), signal.SIGTERM)  # launchd's stop, while the recovery runs
        await asyncio.sleep(0.05)
        return {"holds_dropped": 0, "sends_settled": 0, "pending_expired": 0}
    monkeypatch.setattr(server, "startup", startup)
    run(server.serve_context(ctx))
    assert ctx.runners == [] and [line["event"] for line in logged(tmp_path)] == []  # no listener, no server.started
    assert signal.getsignal(signal.SIGTERM) is signal.SIG_DFL


def test_serving_binds_a_listener_it_could_not_once_its_address_can_be_trying_again_each_period(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    other = socket.socket()  # another process's listener, which took the port after the start's check of it
    other.bind(("127.0.0.1", 0))
    other.listen()
    port = other.getsockname()[1]
    ctx.cfg = dataclasses.replace(ctx.cfg, port=port)
    monkeypatch.setattr(server, "check_bindable", lambda cfg: None)
    monkeypatch.setattr(server, "LISTEN_RETRY_S", 0.05)
    def tries():
        return [(line["event"], line["listener"]) for line in logged(tmp_path) if "listener" in line]
    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        try:
            await until(lambda: ctx.runners and tries().count(("server.listener_failed", "loopback")) >= 3,
                        timeout=10.0)
            assert ctx.runners[0].addresses == []
        finally:
            other.close()  # the port free
        await until(lambda: ("server.listening", "loopback") in tries(), timeout=10.0)
        assert ctx.runners[0].addresses == [("127.0.0.1", port)]
        os.kill(os.getpid(), signal.SIGTERM)
        await serving
    run(go())
    assert tries()[-1] == ("server.listening", "loopback")
    assert [line["error"] for line in logged(tmp_path, "server.listener_failed")][0] == "eaddrinuse"
    assert ctx.runners[0].addresses == []  # closed at the stop


# M24 and M71 of the whole-branch review: the start reads hera's sessions and the conductors once, each within the
# catalog's bound, before the loops begin, so that the engine's first tick shapes no item Positron's for want of its
# session, nor registers one for want of its conductor's: a card served before the restart is shaped again as it was,
# and the first tick writes no item event.

def test_the_first_tick_after_a_start_follows_the_first_listing_and_writes_no_item_event(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    store = router_store_of(ctx.cfg, tmp_path)
    store.parent.mkdir(parents=True, exist_ok=True)
    # a pending card at local/ares-pipeline, a session of John's own group, from Codex, whose card rests on the router's
    # parse alone, so that no program is run to shape it
    make_router_db(store, [router_row(snapshot={**router_row()["snapshot"], "tool": "codex"})])
    run(server.startup(ctx)); run(ctx.engine.tick())
    assert (get_item(ctx.db, "qna:2b3b5c56de32")["state"], get_item(ctx.db, "qna:2b3b5c56de32")["positron"]) == (
        "open", False)
    head = ctx.db.execute("SELECT MAX(seq) FROM events").fetchone()[0]
    replies = {("list",): json.loads((FIX / "catalog_list.json").read_text()), ("remote", "list"): [],
               ("conductor", "status"): json.loads((FIX / "conductor_status.json").read_text())}
    answer = fake_runner(replies, [])
    async def slow(argv, **options):  # agent-deck, a moment long, as hera's own is
        await asyncio.sleep(0.3)
        return await answer(argv, **options)
    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=slow)  # the restart: nothing listed yet
    ctx.sources = fixture_sources(ctx)
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    first, tick = [], ctx.engine.tick
    async def noted():
        report = await tick()
        if not first:
            first.append([(row["type"], row["target"]) for row in ctx.db.execute(
                "SELECT type, target FROM events WHERE seq > ?", (head,))])
        return report
    ctx.engine.tick = noted
    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        await until(lambda: first, timeout=10.0)
        os.kill(os.getpid(), signal.SIGTERM)
        await serving
    run(go())
    assert [event for event in first[0] if event[0] == "item"] == []


def test_serving_drops_pending_devices_each_minute_and_prunes_each_hour(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    monkeypatch.setattr(server, "RESULTS_S", 0.05)
    monkeypatch.setattr(server, "MAINTENANCE_S", 0.05)
    enrol_web(ctx, confirm=False)  # pending, and not yet 10 minutes old at the start
    ctx.db.execute("INSERT INTO seen_nonces VALUES ('k', 'n', ?)", (T0 + 1,))
    def pending():
        return ctx.db.execute("SELECT COUNT(*) FROM devices WHERE state = 'pending'").fetchone()[0]
    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        await until(lambda: ctx.runners, timeout=10.0)
        assert pending() == 1
        ctx.clock.advance(700)  # the device's 10 minutes and the nonce's are past
        await until(lambda: pending() == 0
                    and ctx.db.execute("SELECT COUNT(*) FROM seen_nonces").fetchone()[0] == 0, timeout=10.0)
        os.kill(os.getpid(), signal.SIGTERM)
        await serving
    run(go())

def test_maintenance_samples_identify_the_serving_process_and_pending_work(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    monkeypatch.setattr(server, "RESULTS_S", 0.05)
    head = append_audit(ctx.db, audit_body("maintenance-drain", T0, on=True), T0)

    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        try:
            await until(lambda: ctx.runners, timeout=10.0)
            effect = ctx.drain.admit()
            assert effect is not None
            ((address, port),) = ctx.runners[0].addresses
            assert address == "127.0.0.1"
            origin = f"http://127.0.0.1:{port}"
            async with aiohttp.ClientSession() as client:
                async with client.get(origin + "/v1/sync") as response:
                    assert response.status == 401
                ctx.cfg.maintenance_path.write_text("00000000-0000-4000-8000-000000000001\n", encoding="ascii")
                for method, path in (("GET", "/v1/sync"), ("GET", "/v1/stream"),
                                     ("GET", "/v1/history"), ("POST", "/v1/settings/auto-approve")):
                    async with client.request(method, origin + path) as response:
                        assert (response.status, (await response.json())["error"]["code"]) == (503, "maintenance_active")
            assert ctx.drain.admit() is None
            await until(lambda: any(line["pending"] > 0 for line in logged(tmp_path, "drain.sample")), timeout=10.0)
            effect.finish(known=True)
            await until(lambda: any(line["pending"] == 0 for line in logged(tmp_path, "drain.sample")), timeout=10.0)
        finally:
            os.kill(os.getpid(), signal.SIGTERM)
            await serving

    run(go())
    samples = logged(tmp_path, "drain.sample")
    stopped, = logged(tmp_path, "drain.stopped")
    assert stopped["pid"] == os.getpid() and stopped["admission_closed"]
    assert stopped["pending"] == stopped["interrupted"] == 0
    assert {line["pid"] for line in samples} == {os.getpid()}
    assert len({line["instance"] for line in samples if isinstance(line["instance"], str)}) == 1
    assert all(line["admission_closed"] and "idle" not in line for line in samples)
    assert {line["marker_id"] for line in samples} == {"00000000-0000-4000-8000-000000000001"}
    assert (samples[-1]["audit_seq"], samples[-1]["audit_hash"]) == head
    assert all(line["durable_holds"] == line["hold_settlements"] == line["notification_settlements"] == 0
               for line in samples)


def test_failed_durable_sample_reports_in_memory_counts(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    monkeypatch.setattr(server, "RESULTS_S", 0.05)

    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        try:
            await until(lambda: ctx.runners, timeout=10.0)
            effect = ctx.drain.admit()
            assert effect is not None
            ctx.cfg.maintenance_path.touch()

            def unavailable(_db):
                raise RuntimeError("private details")

            monkeypatch.setattr(ctx.drain, "evidence", unavailable)
            await until(lambda: logged(tmp_path, "drain.sample_failed"), timeout=10.0)
            effect.finish(known=True)
        finally:
            os.kill(os.getpid(), signal.SIGTERM)
            await serving

    run(go())
    sample = logged(tmp_path, "drain.sample_failed")[0]
    assert sample["pending"] > 0 and sample["admission_closed"]
    assert sample["error"] == "runtimeerror"
    assert "private details" not in str(sample)
    assert not logged(tmp_path, "drain.sample")


def test_maintenance_status_reports_absent_invalid_and_valid_marker(tmp_path, capsys):
    ctx = make_ctx(tmp_path, env="dev")
    argv = ["--env", "dev", "--state-dir", str(tmp_path), "maintenance-status"]
    assert cli.main(argv) == 0
    assert "marker absent" in capsys.readouterr().out
    ctx.cfg.maintenance_path.touch()
    assert cli.main(argv) == 0
    assert "invalid or unreadable" in capsys.readouterr().out
    marker_id = "00000000-0000-4000-8000-000000000001"
    ctx.cfg.maintenance_path.write_text(marker_id + "\n", encoding="ascii")
    assert cli.main(argv) == 0
    assert marker_id in capsys.readouterr().out
    assert ctx.cfg.maintenance_path.exists()
    ctx.cfg.maintenance_path.unlink()
    ctx.cfg.maintenance_path.symlink_to(tmp_path / "missing-target")
    assert cli.main(argv) == 0
    assert "invalid or unreadable" in capsys.readouterr().out
    assert ctx.cfg.maintenance_path.is_symlink()


def test_maintenance_recover_requires_digest_and_audits(tmp_path):
    import hashlib
    ctx = make_ctx(tmp_path, env="dev")
    ctx.cfg.maintenance_path.write_bytes(b"invalid marker")
    argv = ["--env", "dev", "--state-dir", str(tmp_path), "maintenance-recover"]
    assert cli.main(argv + ["wrong"]) == 1
    assert ctx.cfg.maintenance_path.exists()
    digest = hashlib.sha256(b"invalid marker").hexdigest()
    assert cli.main(argv + [digest]) == 0
    assert not ctx.cfg.maintenance_path.exists()
    (record,) = records(ctx, "maintenance-recover")
    assert record["marker_sha256"] == digest


def test_maintenance_recover_audit_failure_keeps_marker(tmp_path, monkeypatch):
    import hashlib
    ctx = make_ctx(tmp_path, env="dev")
    ctx.cfg.maintenance_path.write_bytes(b"invalid marker")
    digest = hashlib.sha256(b"invalid marker").hexdigest()

    def unavailable(*_args, **_kwargs):
        raise OSError("audit unavailable")

    monkeypatch.setattr(cli, "append_audit", unavailable)
    argv = ["--env", "dev", "--state-dir", str(tmp_path), "maintenance-recover", digest]
    assert cli.main(argv) == 1
    assert ctx.cfg.maintenance_path.read_bytes() == b"invalid marker"


def test_maintenance_recover_rejects_marker_changed_after_audit(tmp_path, monkeypatch):
    import hashlib
    ctx = make_ctx(tmp_path, env="dev")
    ctx.cfg.maintenance_path.write_bytes(b"invalid marker")
    digest = hashlib.sha256(b"invalid marker").hexdigest()
    append = cli.append_audit

    def changed(*args, **kwargs):
        result = append(*args, **kwargs)
        ctx.cfg.maintenance_path.write_bytes(b"changed marker")
        return result

    monkeypatch.setattr(cli, "append_audit", changed)
    argv = ["--env", "dev", "--state-dir", str(tmp_path), "maintenance-recover", digest]
    assert cli.main(argv) == 1
    assert ctx.cfg.maintenance_path.read_bytes() == b"changed marker"


def test_maintenance_command_sets_marker_and_audits_once(tmp_path, capsys):
    ctx = make_ctx(tmp_path, env="dev")
    argv = ["--env", "dev", "--state-dir", str(tmp_path), "maintenance-drain"]
    assert cli.main(argv) == 0
    assert ctx.cfg.maintenance_path.is_file()
    assert "does not prove" in capsys.readouterr().out
    assert cli.main(argv) == 1
    assert "not claimed" in capsys.readouterr().err
    marker_id = ctx.cfg.maintenance_path.read_text().strip()
    assert [row["on"] for row in records(ctx, "maintenance-drain")] == [True]
    resume = argv[:-1] + ["maintenance-resume"]
    assert cli.main(resume + ["wrong"]) == 1
    assert ctx.cfg.maintenance_path.is_file()
    assert [row["on"] for row in records(ctx, "maintenance-drain")] == [True]
    ctx.cfg.kill_switch_path.touch()
    assert cli.main(resume + [marker_id]) == 0
    assert not ctx.cfg.maintenance_path.exists()
    assert ctx.cfg.kill_switch_path.is_file()
    assert [row["on"] for row in records(ctx, "maintenance-drain")] == [True, False]


def test_maintenance_resume_audit_failure_keeps_marker_and_can_be_retried(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    argv = ["--env", "dev", "--state-dir", str(tmp_path)]
    assert cli.main(argv + ["maintenance-drain"]) == 0
    marker_id = ctx.cfg.maintenance_path.read_text().strip()
    resume = argv + ["maintenance-resume", marker_id]

    def unavailable(*_args, **_kwargs):
        raise OSError("audit unavailable")

    with monkeypatch.context() as patches:
        patches.setattr(cli, "append_audit", unavailable)
        assert cli.main(resume) == 1
    assert ctx.cfg.maintenance_path.read_text().strip() == marker_id
    assert [row["on"] for row in records(ctx, "maintenance-drain")] == [True]
    assert cli.main(resume) == 0
    assert not ctx.cfg.maintenance_path.exists()
    assert [row["on"] for row in records(ctx, "maintenance-drain")] == [True, False]


def test_resume_retries_unlink_after_audited_release(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    argv = ["--env", "dev", "--state-dir", str(tmp_path)]
    assert cli.main(argv + ["maintenance-drain"]) == 0
    marker_id = ctx.cfg.maintenance_path.read_text().strip()
    resume = argv + ["maintenance-resume", marker_id]
    unlink = Path.unlink

    def unavailable(path, *args, **kwargs):
        if path == ctx.cfg.maintenance_path:
            raise OSError("unlink unavailable")
        return unlink(path, *args, **kwargs)

    with monkeypatch.context() as patches:
        patches.setattr(Path, "unlink", unavailable)
        assert cli.main(resume) == 1
    assert ctx.cfg.maintenance_path.exists()
    assert [row["on"] for row in records(ctx, "maintenance-drain")] == [True, False]
    assert cli.main(resume) == 0
    assert not ctx.cfg.maintenance_path.exists()
    assert [row["on"] for row in records(ctx, "maintenance-drain")] == [True, False]


def test_maintenance_command_audit_failure_leaves_admission_closed(tmp_path, monkeypatch, capsys):
    ctx = make_ctx(tmp_path, env="dev")

    def unavailable(*_args):
        raise OSError("disposable audit failure")

    argv = ["--env", "dev", "--state-dir", str(tmp_path)]
    with monkeypatch.context() as patches:
        patches.setattr(cli, "open_store", unavailable)
        assert cli.main(argv + ["maintenance-drain"]) == 1
    assert "or audit failed" in capsys.readouterr().err
    marker_id = ctx.cfg.maintenance_path.read_text().strip()
    assert cli.main(argv + ["maintenance-resume", marker_id]) == 1
    assert "no matching audited maintenance start" in capsys.readouterr().err
    assert ctx.cfg.maintenance_path.is_file()
    assert ctx.drain.admit() is None
    assert records(ctx, "maintenance-drain") == []


def test_replacement_listener_keeps_maintenance_closed_until_audited_resume(tmp_path, monkeypatch):
    instances = []
    argv = ["--env", "dev", "--state-dir", str(tmp_path)]
    for replacement in (False, True):
        if replacement:
            # The test factory recreates the synthetic conductor; keep gateway state intact.
            (tmp_path / "conductor").rename(tmp_path / "old-fixture-conductor")
        with monkeypatch.context() as patches:
            ctx = serving_ctx(tmp_path, patches)
            if not replacement:
                assert cli.main(argv + ["maintenance-drain"]) == 0
            marker_id = ctx.cfg.maintenance_path.read_text().strip()
            patches.setattr(server, "RESULTS_S", 0.05)

            async def go():
                serving = asyncio.create_task(server.serve_context(ctx))
                try:
                    await until(lambda: ctx.runners, timeout=10.0)
                    port = ctx.runners[0].addresses[0][1]
                    url = f"http://127.0.0.1:{port}/v1/sync"
                    async with aiohttp.ClientSession() as client:
                        async with client.get(url) as response:
                            assert (response.status, (await response.json())["error"]["code"]) == (503, "maintenance_active")
                        with txn(ctx.db):
                            evidence = ctx.drain.evidence(ctx.db)
                        assert evidence["marker_id"] == marker_id
                        instances.append(evidence["instance"])
                        if not replacement:
                            def ready_samples():
                                samples = logged(tmp_path, "drain.sample")[-2:]
                                if len(samples) != 2:
                                    return []
                                for sample in samples:
                                    if sample["marker_id"] != marker_id or not sample["admission_closed"]:
                                        return []
                                    counts = ("pending", "interrupted", "hold_settlements", "notification_settlements")
                                    if any(sample[key] != 0 for key in counts) or any(
                                            value != 0 for key, value in sample.items() if key.startswith("durable_")):
                                        return []
                                return samples

                            await until(lambda: ready_samples(), timeout=10.0)
                            first, last = ready_samples()
                            for key in ("pid", "instance", "marker_id", "admitted", "effects_started",
                                        "audit_seq", "audit_hash"):
                                assert first[key] == last[key]
                        else:
                            assert cli.main(argv + ["maintenance-resume", marker_id]) == 0
                            assert [(row["marker_id"], row["on"]) for row in records(ctx, "maintenance-drain")] == [
                                (marker_id, True), (marker_id, False)]
                            async with client.get(url) as response:
                                assert (response.status, (await response.json())["error"]["code"]) == (401, "signature_missing")
                finally:
                    os.kill(os.getpid(), signal.SIGTERM)
                    await serving

            run(go())
    assert instances[0] != instances[1]
    starts = logged(tmp_path, "maintenance.active")
    assert len(starts) == 2
    assert {entry["marker_id"] for entry in starts} == {marker_id}


def test_the_development_gateway_serves_from_its_own_state_until_sigterm(tmp_path, monkeypatch):   # Focus 5
    # `serve` whole, as `agent-inbox --env dev serve` runs it, its conductor this test's own, and its agent-deck the
    # development fleet's stand-in, which refuses every call while this state has no fleet, so that no call reaches the
    # live fleet: one plain HTTP listener on 127.0.0.1 (C0.1, CC-76), on a free port in place of 7444.
    conductor = tmp_path / "conductor"
    (tmp_path / "gateway.toml").write_text(f'listen = "loopback"\nconductor_dir = "{conductor}"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    bound, bind = [], socket.socket.bind
    def tracing(sock, address):
        bound.append(address)
        return bind(sock, address)
    monkeypatch.setattr(socket.socket, "bind", tracing)
    runners, sites = [], []
    listen = server.start_listeners
    async def listening(app, cfg):
        runners.append(await listen(app, dataclasses.replace(cfg, port=0)))
        return runners[-1]
    monkeypatch.setattr(server, "start_listeners", listening)
    async def probe():
        try:
            await until(lambda: runners, timeout=10.0)
            sites.extend(runners[0].addresses)  # read while it serves: a stop closes every site
            async with aiohttp.ClientSession() as session:
                for _, port in runners[0].addresses:
                    async with session.get(f"http://127.0.0.1:{port}/v1/sync") as r:
                        assert (r.status, (await r.json())["error"]["code"]) == (401, "signature_missing")
        finally:
            if signal.getsignal(signal.SIGTERM) not in (signal.SIG_DFL, None):  # still serving: stop it
                os.kill(os.getpid(), signal.SIGTERM)
    async def main():
        probing = asyncio.create_task(probe())
        # the main task, as under the command: what it leaves at work it cancels; on a free port, its precheck too
        await server.serve(dataclasses.replace(cfg, port=0))
        probing.result()
    run(main())
    # CC-267: the commands of the hour that the stop cuts short are counted in the log before the stop's last line
    counted, stopped = logged(tmp_path)[-2:]
    assert (counted["event"], stopped["event"]) == ("run.hour", "server.stopped") and counted["ran"] > 0
    served = [(line["event"], line.get("listener")) for line in logged(tmp_path) if line["event"].startswith("server.")]
    assert served == [("server.recovered", None), ("server.listening", "loopback"), ("server.started", None),
                      ("server.stopped", None)]
    assert sorted(path.name for path in tmp_path.iterdir() if path.name in ("tag.key", "inbox.sqlite3")) == [
        "inbox.sqlite3", "tag.key"]
    assert not conductor.exists()  # nothing of the gateway's own reached a conductor directory
    assert bound and all(address == ("127.0.0.1", 0) for address in bound), bound
    assert len(sites) == 1 and sites[0][0] == "127.0.0.1", sites


from agent_inbox.api import static
from tests.helpers import with_config, web_bundle

def test_a_production_start_without_a_whole_bundle_fails_before_anything_is_recovered(tmp_path, monkeypatch):
    # C0.7, CC-78: production's bundle is read when the app is built, the first thing a start does
    ctx = with_config(serving_ctx(tmp_path, monkeypatch), port=0)
    (ctx.cfg.web_root / "index.html").unlink()
    with pytest.raises(static.BundleError):
        run(server.serve_context(ctx))
    assert logged(tmp_path, "server.recovered") == []
    assert ctx.runners == [] and signal.getsignal(signal.SIGTERM) is signal.SIG_DFL     # nothing bound, nothing left
    # Beyond the brief, the positive beside that negative: with the bundle whole again the same start recovers, in
    # the same log, and serves the page.
    web_bundle(ctx.cfg.web_root)
    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        try:
            await until(lambda: ctx.runners, timeout=20.0)
            (_, port), = ctx.runners[0].addresses
            async with aiohttp.ClientSession() as session:
                async with session.get(f"http://127.0.0.1:{port}/pair") as r:
                    assert (r.status, r.headers["Content-Type"]) == (200, "text/html; charset=utf-8")
        finally:
            if signal.getsignal(signal.SIGTERM) not in (signal.SIG_DFL, None):  # still serving: stop it
                os.kill(os.getpid(), signal.SIGTERM)
            await serving
    run(go())
    assert len(logged(tmp_path, "server.recovered")) == 1


def test_a_loop_that_fails_ends_the_serving_so_that_launchd_starts_it_again(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    class Broken:
        async def run(self, stop):
            raise ValueError("a fault")
    ctx.engine = Broken()
    with pytest.raises(RuntimeError):
        run(server.serve_context(ctx))
    failed = [(line["loop"], line["error"]) for line in logged(tmp_path, "server.loop_failed")]
    assert failed == [("engine", "valueerror")]
    assert ctx.runners[0].addresses == []  # the listener was closed before the fault was raised
    assert signal.getsignal(signal.SIGTERM) is signal.SIG_DFL

def test_a_stream_that_the_bus_cannot_end_is_cancelled_at_shutdown_within_its_bound(tmp_path):
    ctx = make_ctx(tmp_path)
    async def stuck(request):
        response = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
        await response.prepare(request)
        await response.write(b": open\n\n")
        await asyncio.Event().wait()  # hears no bus, as a write waiting on a reader that stopped reading
    app = web.Application()
    app.router.add_get("/stream", stuck)
    server.end_streams_at_shutdown(app, ctx)
    async def go():
        runner = web.AppRunner(app)
        await runner.setup()
        await web.TCPSite(runner, "127.0.0.1", 0).start()
        port = runner.addresses[0][1]
        async with aiohttp.ClientSession() as session:
            async with session.get(f"http://127.0.0.1:{port}/stream") as r:
                assert await r.content.readline() == b": open\n"
                begun = time.monotonic()
                await runner.cleanup()
                return time.monotonic() - begun
    took = run(go())
    assert server.STREAMS_END_S <= took < server.STREAMS_END_S + 2


# The command (C3.0's `agent-inbox serve`), and the LaunchAgent as Task 38 gives it.

def test_the_command_serves_the_environment_it_is_given_and_reports_a_fault_by_its_class(tmp_path, monkeypatch,
                                                                                          capsys):
    (tmp_path / "gateway.toml").write_text(web_toml(tmp_path))
    served = []
    async def serve(cfg):
        served.append(cfg)
    monkeypatch.setattr(cli, "serve", serve)
    assert cli.main(["--env", "dev", "--state-dir", str(tmp_path), "serve"]) == 0
    assert [(cfg.env, cfg.port, cfg.state_dir) for cfg in served] == [("dev", 7444, tmp_path)]
    async def fails(cfg):
        setup_logging(cfg.log_path)
        raise OSError(49, "Can't assign requested address")
    monkeypatch.setattr(cli, "serve", fails)
    assert cli.main(["--state-dir", str(tmp_path), "serve"]) == 1
    assert capsys.readouterr().err == "agent-inbox serve: OSError: Can't assign requested address\n"
    assert [line["error"] for line in logged(tmp_path, "server.failed")] == ["oserror"]

def test_the_plist_has_task_38s_values_and_nothing_else():
    assert plistlib.loads(PLIST.read_bytes()) == {
        "Label": "org.newartisans.agent-inbox",
        "ProgramArguments": ["/bin/sh", "-c", "/bin/wait4path /nix/store && exec "
                             "/Users/johnw/src/sys/agent-inbox/gateway/bin/agent-inbox serve"],
        "EnvironmentVariables": {"HOME": "/Users/johnw",
                                 "PATH": "/etc/profiles/per-user/johnw/bin:/usr/local/bin:/opt/homebrew/bin:"
                                         "/usr/bin:/bin:/usr/sbin:/sbin",
                                 "PYTHONNOUSERSITE": "1", "PYTHONUNBUFFERED": "1"},
        "RunAtLoad": True, "KeepAlive": True, "ProcessType": "Interactive", "ThrottleInterval": 10,
        "ExitTimeOut": 60,  # the coordinator's ruling on Task 38, in 40c: a stop fits launchd's bound
        "WorkingDirectory": "/Users/johnw",
        "StandardOutPath": "/Users/johnw/.local/share/agent-inbox/launchd.log",
        "StandardErrorPath": "/Users/johnw/.local/share/agent-inbox/launchd.log",
    }


# Task 40c: the coordinator's rulings on Task 38. One `serve` a state directory; an item `held` that no hold held or
# applied names is `uncertain`, and a message `in_hold` whose hold is not held is Not sent; a cut-off call that has its
# own record takes no second; the wind-down outlives a cleanup that fails;
# and no launcher runs before the first approval.

import fcntl, functools
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.executors import discussion
from agent_inbox.store import txn
from agent_inbox.readers.transcripts import LAUNCHER_FAILED, Transcripts
from agent_inbox.routercopy import COPY_KEY


def test_a_second_serve_on_a_locked_state_directory_exits_1_with_one_line_naming_the_lock(tmp_path, monkeypatch,
                                                                                         capsys):
    (tmp_path / "gateway.toml").write_text('listen = "loopback"\n')
    async def serving(ctx):
        raise AssertionError("a second serve reached its serving")  # and never binds a port
    monkeypatch.setattr(server, "serve_context", serving)
    lock = tmp_path / "serve.lock"
    held = os.open(lock, os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)  # the gateway that serves already
        assert cli.main(["--env", "dev", "--state-dir", str(tmp_path), "serve"]) == 1
    finally:
        os.close(held)
    assert capsys.readouterr() == ("", f"agent-inbox serve: another agent-inbox serve holds {lock}\n")
    assert sorted(path.name for path in tmp_path.iterdir()) == ["gateway.toml", "serve.lock"]  # it went no further


@pytest.mark.parametrize("state", ["dropped", "cancelled"])
def test_a_held_item_whose_only_hold_has_ended_is_uncertain_after_startup(tmp_path, state):
    # A restart's drop that could not give its item back (`release` false), or a hold ended otherwise, leaves no hold
    # held or applied to name the item: it is settled alone, no receipt written, since no hold names an answer.
    ctx = make_ctx(tmp_path); setup_logging(tmp_path / "gateway.log")
    d1(ctx, "qna:000000000005", "000000000005", "held")
    hold = ctx.holds.place(DEVICE, "read", "qna:000000000005", 3000, T0, note="read")
    ctx.db.execute("UPDATE holds SET state = ? WHERE hold_id = ?", (state, hold["hold_id"]))
    run(startup(ctx))
    item = get_item(ctx.db, "qna:000000000005")
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("uncertain", "blocking", "uncertain")
    assert [line["item"] for line in logged(tmp_path, "holds.unheld")] == ["qna:000000000005"]
    assert records(ctx, "hold-uncertain") == []


def johns_in_hold(ctx, message_id, hold_id):
    """John's message `message_id` in CHAT, `in_hold` under `hold_id`, and its row of `answers`, as the message call
    leaves them (`api.chats._accept`)."""
    message = blank_message(CHAT, message_id, "john", ts(T0))
    message.update(via="app", device_id=DEVICE, text="Append speed most.", binding=DISC,
                   delivery=delivery("in_hold", None, hold_id=hold_id, due_at=ts(T0 + 3)))
    put_message(ctx.db, message, T0, turn_key(app_event(DEVICE, message_id)), False)
    ctx.db.execute("INSERT INTO answers VALUES (?, ?, 'message', ?, ?, ?, 'in_hold', ?, ?, NULL, ?)",
                   (DEVICE, message_id, CHAT, "0" * 64, hold_id,
                    json.dumps({"state": "in_hold", "code": None, "text": None, "at": ts(T0)}),
                    json.dumps({"route": "discussion"}), T0))


@pytest.mark.parametrize("state", ["applied", "dropped", "gone"])
def test_a_message_in_hold_whose_hold_is_not_held_at_startup_is_not_sent_with_its_text_back(tmp_path, monkeypatch,
                                                                                            state):
    # Its applier moves it `sending` before its first await, so a message still `in_hold` was never sent: its applier
    # was cut off first, or its hold's `on_drop` failed, or its hold is gone.
    ctx = make_ctx(tmp_path); chat(ctx); ctx.run = refusing()
    mid = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    hold = ctx.holds.place(DEVICE, "message", CHAT, 3000, T0)
    if state == "gone":
        ctx.db.execute("DELETE FROM holds WHERE hold_id = ?", (hold["hold_id"],))
    else:
        ctx.db.execute("UPDATE holds SET state = ? WHERE hold_id = ?", (state, hold["hold_id"]))
    johns_in_hold(ctx, mid, hold["hold_id"])
    # Amended for the coordinator's ruling on Task 40c (in the final wave): the settle is the chat module's own, which a
    # drop of the message's hold makes, and the receipt's code C11.2's `restart`, one code for the one outcome.
    shared = []
    def settle(*args):
        shared.append(args[1])
        return settled_by_chats(*args)
    settled_by_chats = chats_module.settle
    monkeypatch.setattr(chats_module, "settle", settle)
    run(startup(ctx))
    (message,) = get_messages(ctx.db, CHAT, None, 10)[0]
    assert (message["delivery"]["state"], message["delivery"]["line"], message["text"]) == (
        "refused", "Not sent: gateway restarted", "Append speed most.")
    assert (receipt_of(ctx, mid)["code"], receipt_of(ctx, mid)["text"]) == ("restart", "Not sent: gateway restarted")
    assert shared == [turn_key(app_event(DEVICE, mid))]
    row = ctx.db.execute("SELECT state, reason FROM holds WHERE hold_id = ?", (hold["hold_id"],)).fetchone()
    if state == "applied":  # its trail ends at a drop, never at its hold-apply
        assert (row["state"], json.loads(row["reason"])["code"]) == ("dropped", "restart")
        assert [r["hold_id"] for r in records(ctx, "hold-drop")] == [hold["hold_id"]]


# M27 of the whole-branch review, with the coordinator's ruling on Task 40c: a row of `messages` whose data is not JSON
# keeps no other message from its settle, and fails no start. The startup's queries pass over it, where SQLite's
# json_extract would raise for the whole statement, and it is logged once as `startup.row_unreadable`; each message's
# decode is inside its own settle's guard.
OTHER_CHAT = "chat:d4e5f6a7-1794010001"
from agent_inbox.logrule import safe_value

def test_a_message_row_that_is_not_json_keeps_no_other_from_its_settle_and_is_logged_once(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx); ctx.run = refusing(); setup_logging(tmp_path / "gateway.log")
    held, sent = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d"
    hold = ctx.holds.place(DEVICE, "message", CHAT, 3000, T0)
    ctx.db.execute("DELETE FROM holds WHERE hold_id = ?", (hold["hold_id"],))  # its hold gone: never sent
    johns_in_hold(ctx, held, hold["hold_id"])
    johns_sending(ctx, sent, "discussion")  # no `calling` record: its submit never began
    ctx.db.execute("INSERT INTO messages VALUES (?, 'unreadable', 'x:unreadable', 999, 0, ?, '{not JSON')",
                   (OTHER_CHAT, ts(T0)))
    run(startup(ctx))
    states = {row["message_id"]: json.loads(row["data"])["delivery"]["state"] for row in ctx.db.execute(
        "SELECT message_id, data FROM messages WHERE chat_id = ?", (CHAT,))}
    assert states == {held: "refused", sent: "refused"}
    assert (receipt_of(ctx, held)["text"], receipt_of(ctx, sent)["text"]) == ("Not sent: gateway restarted", "Not sent")
    chat_as_logged = OTHER_CHAT if safe_value(OTHER_CHAT) else said(OTHER_CHAT)  # an id, or its length and SHA-256
    assert [(line["table"], line["chat"]) for line in logged(tmp_path, "startup.row_unreadable")] == [
        ("messages", chat_as_logged)]
    assert logged(tmp_path, "server.recovered")  # the start went on to its end


def test_a_cut_off_call_that_has_its_own_record_takes_no_second(tmp_path):
    # The executor's own record of a call heard to fail (R1's exit, R2's timeout) left its card and its message
    # `sending`; the startup that settles them makes no second record of the one call (§4.7, §12.9). Amended for the
    # coordinator's ruling on Task 40c: each outcome follows its call's `calling` record.
    ctx = make_ctx(tmp_path); card(ctx); chat(ctx); ctx.run = refusing()
    mid = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    johns_sending(ctx, mid, "discussion")
    calling(ctx); calling(ctx, op="discussion-call", message_id=mid, target=CHAT, discussion_id=DISC)
    append_audit(ctx.db, audit_body("router-call", T0, device_id=DEVICE, answer_id=ANSWER_ID, target=CARD,
                                    question_id=ROW, status="error", reason="exit", replayed=False), T0)
    append_audit(ctx.db, audit_body("discussion-call", T0, device_id=DEVICE, message_id=mid, target=CHAT,
                                    discussion_id=DISC, status="error", reason="timeout"), T0)
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="recorded", reply=OWN, choice=1))
    ctx.clock.advance(60)  # the message past R2's bound
    run(startup(ctx))
    assert get_item(ctx.db, CARD)["state"] == "answered"
    assert [(r["status"], r["reason"]) for r in records(ctx, "router-call")] == [("calling", None), ("error", "exit")]
    assert [(r["status"], r["reason"]) for r in records(ctx, "discussion-call")] == [("calling", None),
                                                                                    ("error", "timeout")]


def test_the_wind_down_runs_though_the_runners_cleanup_fails(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    wound = []
    wind_down = server._wind_down
    async def watched(loops, carried=None):
        await wind_down(loops, carried)
        wound.append({name: task.cancelled() for name, task in loops.items()})
    monkeypatch.setattr(server, "_wind_down", watched)
    cleanup = web.AppRunner.cleanup
    async def fails(runner):
        await cleanup(runner)
        raise RuntimeError("an on_shutdown hook failed")
    monkeypatch.setattr(web.AppRunner, "cleanup", fails)
    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        await until(lambda: ctx.runners, timeout=10.0)
        os.kill(os.getpid(), signal.SIGTERM)
        with pytest.raises(RuntimeError):
            await serving
    run(go())
    # amended for M21, M28 and M43 of the whole-branch review: the engine's tick settles the messages left `sending`,
    # so the one-shot loop that did so once is gone; and for M25 and M69: the listeners' retry is a loop of its own;
    # and for the dashboard's Task 9: the fleet collector's loop, agent-mail's two reads
    # and for J90: the loop of the tries of the answers that were not delivered (C8.21)
    assert wound == [dict.fromkeys(("engine", "catalog", "fleet", "holds", "redelivery", "minute", "hour", "listeners"),
                                   False)]  # each ended


# M7 of the notifier's whole-branch review: the tasks that carry the answers and the replies accepted from a
# notification (`Context.ha_tasks`) are part of the stop: given WIND_DOWN_S beside the loops, and one still at work
# then is cancelled and waited for, so that none touches the store once the serving has ended.

CARRIED = ("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d")

def test_the_wind_down_waits_for_the_tasks_that_carry_accepted_answers_and_cuts_off_a_late_one(tmp_path, monkeypatch):
    setup_logging(tmp_path / "gateway.log")
    monkeypatch.setattr(server, "WIND_DOWN_S", 0.5)
    ended = []
    async def in_time():                                                    # at work when the wind-down begins, and
        await asyncio.sleep(0)                                              # done a turn of the loop later: no clock's
        ended.append("in time")                                             # time, so only the late one meets the bound
    async def late():
        try:
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            ended.append("cut off")
            raise
    async def a_loop():
        return None
    async def go():
        loops = {"engine": asyncio.create_task(a_loop())}
        carried = dict(zip(CARRIED, (asyncio.create_task(in_time()), asyncio.create_task(late()))))
        await server._wind_down(loops, carried)
        assert all(task.done() for task in carried.values())                # each waited for, to its end
        return [task.cancelled() for task in carried.values()]
    assert run(go()) == [False, True] and ended == ["in time", "cut off"]
    assert [(line.get("loop"), line.get("answer")) for line in logged(tmp_path, "server.cut_off")] == [
        (None, CARRIED[1])]
    async def none_carried():                                               # as a context without the notifier's
        loops = {"engine": asyncio.create_task(a_loop())}
        await server._wind_down(loops)
        await server._wind_down(loops, {})
    run(none_carried())


def test_a_stop_waits_for_the_task_of_an_accepted_answer_before_the_serving_ends(tmp_path, monkeypatch):
    ctx = serving_ctx(tmp_path, monkeypatch)
    wrote = []
    async def carrying():                                                   # as R1 at work for a card's answer
        await asyncio.sleep(0.5)
        wrote.append(ctx.db.execute("SELECT COUNT(*) FROM items").fetchone()[0])   # the store is still open
    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        await until(lambda: ctx.runners, timeout=10.0)
        task = ctx.ha_tasks[CARRIED[0]] = asyncio.create_task(carrying())
        os.kill(os.getpid(), signal.SIGTERM)
        async with asyncio.timeout(server.WIND_DOWN_S + 5):
            await serving
        return task.done() and not task.cancelled()
    assert run(go()) is True and len(wrote) == 1
    assert logged(tmp_path, "server.cut_off") == []


def test_the_serving_runs_the_fleets_loop_which_reads_agent_mails_two_calls_until_the_stop(tmp_path, monkeypatch):
    # the dashboard's Task 9: the collector's loop is one of the serving's, and health's sources follow its reads
    ctx = serving_ctx(tmp_path, monkeypatch); calls = []
    ctx.run_text = fake_text_runner({"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}, calls)
    async def go():
        serving = asyncio.create_task(server.serve_context(ctx))
        await until(lambda: ctx.runners and len(calls) == 2 and ctx.fleet.mail.paused() is False, timeout=60)
        sources = ctx.health()["sources"]
        assert (sources["channels"], sources["mail_doctor"], sources["session_output"]) == ("ok", "ok", "ok")
        os.kill(os.getpid(), signal.SIGTERM)
        await serving
    run(go())
    assert sorted(argv for argv, _, _ in calls) == [[ctx.cfg.agent_mail, "channels"], [ctx.cfg.agent_mail, "doctor"]]
    assert logged(tmp_path, "fleet.refresh_failed") == [] and logged(tmp_path, "server.cut_off") == []


def test_before_the_first_approval_a_transcript_read_is_held_and_runs_no_launcher(tmp_path):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    assert server._approved_copy_dir(ctx) is None
    calls = []
    transcripts = Transcripts(ctx.cfg, functools.partial(server._approved_copy_dir, ctx), run=fake_runner({}, calls))
    assert run(transcripts.question({"tmux_session": "s", "tool": "claude"}, "claude")) == LAUNCHER_FAILED
    assert calls == []


# Task 40c, the discussion settle's bound (the coordinator's ruling on Task 38, option B): outside launchd a stopped
# gateway's R2 may outlive it, so a message whose turn is absent at the start is Not sent only once R2's bound has
# passed since its call began; a younger one stays `sending` until then, and a turn R2 inserts meantime saves it.
# Amended for M21, M28 and M43 of the whole-branch review: the engine's tick settles it then (`settle_left`), in the
# place of the one-shot settle of the serving, whose test raced the fake clock and goes with it.

def deliveries(ctx):
    return {m["message_id"]: (m["delivery"]["state"], m["delivery"]["line"]) for m in get_messages(ctx.db, CHAT, None, 10)[0]}


def test_a_discussion_message_younger_than_r2s_bound_stays_sending_until_the_bound_passes(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx); ctx.run = refusing()
    young, late = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d"
    johns_sending(ctx, young, "discussion"); johns_sending(ctx, late, "discussion")  # both went `sending` at T0
    for mid in (young, late):  # amended for the coordinator's ruling on Task 40c: R2 called for each at T0
        calling(ctx, op="discussion-call", message_id=mid, target=CHAT, discussion_id=DISC)
    turns = {}
    ctx.find_turn = turns.get  # neither turn in the discussion store yet
    ctx.clock.advance(5)
    run(startup(ctx))
    assert deliveries(ctx) == {young: ("sending", SENDING_LINE), late: ("sending", SENDING_LINE)}  # 5 s old
    event = app_event(DEVICE, late)
    turns[event] = Turn(event, DISC, "Append speed most.", "received", T0 + 6, None, None, None, None, None, None)
    run(discussion.settle_left(ctx))
    assert deliveries(ctx)[young] == ("sending", SENDING_LINE)  # the engine's tick waits out the bound too
    ctx.clock.advance(discussion.CUT_OFF_BOUND_S - 5)  # the bound passes
    run(discussion.settle_left(ctx))
    assert deliveries(ctx) == {young: ("refused", "Not sent"), late: ("saved", "Saved")}
    assert sorted((r["message_id"], r["status"], r["reason"]) for r in records(ctx, "discussion-call")
                  if r["status"] != "calling") == sorted(
        [(young, "error", "cut_off"), (late, "error", "cut_off")])  # one record of each submit cut off


# Task 40c: the coordinator's ruling on Task 38's log and stop. Every logger's warnings, aiohttp's and asyncio's among
# them, reach the gateway's one handler through the root logger, and never stderr, which under launchd is launchd.log;
# a fault that escapes `serve` is logged through the handler before its line on stderr, even one that comes before
# `serve` set its log up; and a stop fits the LaunchAgent's ExitTimeOut, the handlers' wait 5 s and not a minute.

import contextlib, hashlib, io
from logging.handlers import RotatingFileHandler
from agent_inbox.api import app as app_module
from agent_inbox.clock import is_timestamp

FOREIGN_LINES = """\
import logging, sys
from pathlib import Path
from agent_inbox.logrule import log_event, setup_logging
setup_logging(Path(sys.argv[1]))
logging.getLogger("aiohttp.server").warning("Error handling request from %s", "10.6.0.2")
try:
    raise ConnectionResetError("Push the fix to ares-pipeline?")
except ConnectionResetError:
    logging.getLogger("asyncio").exception("Task exception was never retrieved")
logging.getLogger("aiohttp.web").info("below the root logger's level")
logging.getLogger("elsewhere").warning("%d sessions", "many")
log_event("check.done")
"""


def said(text):
    """The length and SHA-256 that the log gives in the place of `text` (logrule's `_clean`)."""
    return {"len": len(text), "sha256": hashlib.sha256(text.encode()).hexdigest()}


def test_a_warning_on_aiohttps_server_logger_reaches_the_gateways_handler_and_not_stderr(tmp_path):
    # A fresh interpreter, whose root logger has no handler but the one setup_logging gives it, as the gateway's own
    # process has under launchd; before the ruling, the warning went to stderr by logging's last resort.
    out = subprocess.run([sys.executable, "-B", "-W", "error", "-c", FOREIGN_LINES, str(tmp_path / "gateway.log")],
                         cwd=tmp_path, env={**os.environ, "PYTHONPATH": str(GATEWAY)}, capture_output=True, text=True,
                         timeout=60)  # the package found as bin/agent-inbox finds it
    assert (out.returncode, out.stdout, out.stderr) == (0, "", "")
    raw = (tmp_path / "gateway.log").read_text()
    lines = [json.loads(line) for line in raw.splitlines()]
    assert [{name: value for name, value in line.items() if name != "at"} for line in lines] == [
        {"event": "log.warning", "logger": "aiohttp.server", "message": said("Error handling request from 10.6.0.2")},
        {"event": "log.error", "logger": "asyncio", "message": said("Task exception was never retrieved"),
         "error": "connectionreseterror"},
        {"event": "log.warning", "logger": "elsewhere", "message": said("%d sessions")},  # its arguments do not fit
        {"event": "check.done"}]  # the gateway's own logger keeps its level, INFO
    assert all(is_timestamp(line["at"]) for line in lines)
    assert "Push" not in raw and "10.6.0.2" not in raw and "Traceback" not in raw


WARNING_LINES = """\
import sys, warnings
from pathlib import Path
from agent_inbox.logrule import log_event, setup_logging
setup_logging(Path(sys.argv[1]))
warnings.simplefilter("always")  # the interpreter runs under -W error, as the suite does: this one is shown
warnings.warn("Push the fix to ares-pipeline?", RuntimeWarning)
log_event("check.done")
"""


def test_a_python_warning_reaches_the_gateways_handler_as_a_line_of_its_own_and_not_stderr(tmp_path):
    # The coordinator's ruling on Task 40c (in the final wave): logging.captureWarnings, so that a warning that Python
    # shows goes through the one handler, by the py.warnings logger, its text by its length and SHA-256, rather than to
    # stderr, which under launchd is launchd.log.
    out = subprocess.run([sys.executable, "-B", "-W", "error", "-c", WARNING_LINES, str(tmp_path / "gateway.log")],
                         cwd=tmp_path, env={**os.environ, "PYTHONPATH": str(GATEWAY)}, capture_output=True, text=True,
                         timeout=60)
    assert (out.returncode, out.stdout, out.stderr) == (0, "", "")
    raw = (tmp_path / "gateway.log").read_text()
    lines = [json.loads(line) for line in raw.splitlines()]
    assert [(line["event"], line.get("logger"), sorted(line.get("message", {}))) for line in lines] == [
        ("log.warning", "py.warnings", ["len", "sha256"]), ("check.done", None, [])]
    assert "Push" not in raw and "RuntimeWarning" not in raw


def test_setup_logging_gives_the_root_logger_its_one_handler_at_warning_and_moves_it_on_both(tmp_path):
    root, gateway = logging.getLogger(), logging.getLogger("agent_inbox")
    setup_logging(tmp_path / "a.log"); setup_logging(tmp_path / "gateway.log")
    ours = [handler for handler in root.handlers if isinstance(handler, RotatingFileHandler)]
    assert ours == gateway.handlers and len(ours) == 1 and ours[0].baseFilename == str(tmp_path / "gateway.log")
    assert (gateway.level, gateway.propagate, root.level) == (logging.INFO, False, logging.WARNING)
    logging.getLogger("aiohttp.web").info("below the root logger's level")
    logging.getLogger("aiohttp.server").warning("Error handling request")
    assert (tmp_path / "a.log").read_text() == ""
    assert [(line["event"], line["logger"], line["message"]) for line in logged(tmp_path)] == [
        ("log.warning", "aiohttp.server", said("Error handling request"))]


def test_a_fault_before_serve_sets_its_log_up_is_logged_there_before_its_line_on_stderr(tmp_path, monkeypatch):
    (tmp_path / "gateway.toml").write_text(web_toml(tmp_path))
    async def fails(cfg):  # as ensure_state_dir's or the lock's own fault, before `serve` reaches setup_logging
        raise PermissionError(13, "Permission denied")
    monkeypatch.setattr(cli, "serve", fails)
    lines, logged_first = io.StringIO(), []
    class Stderr(io.StringIO):
        def write(self, text):
            logged_first.append([line["error"] for line in logged(tmp_path, "server.failed")])
            return lines.write(text)
    monkeypatch.setattr(sys, "stderr", Stderr())
    assert cli.main(["--state-dir", str(tmp_path), "serve"]) == 1
    assert lines.getvalue() == "agent-inbox serve: PermissionError: Permission denied\n"
    assert logged_first and all(seen == ["permissionerror"] for seen in logged_first)
    assert [set(line) for line in logged(tmp_path)] == [{"at", "event", "error"}]  # the fault's class alone


def test_a_fault_that_leaves_no_log_to_write_is_its_line_on_stderr_alone(tmp_path, monkeypatch, capsys):
    (tmp_path / "gateway.toml").write_text(web_toml(tmp_path))
    (tmp_path / "gateway.log").mkdir()  # a log that cannot be opened
    async def fails(cfg):
        raise PermissionError(13, "Permission denied")
    monkeypatch.setattr(cli, "serve", fails)
    assert cli.main(["--state-dir", str(tmp_path), "serve"]) == 1
    assert capsys.readouterr() == ("", "agent-inbox serve: PermissionError: Permission denied\n")
    assert logging.getLogger("agent_inbox").handlers == []


def test_the_runner_gives_a_request_still_at_work_its_shutdown_timeout_and_then_cancels_it(tmp_path, monkeypatch):
    monkeypatch.setattr(app_module, "SHUTDOWN_TIMEOUT_S", 0.5)  # 5 s in the gateway; aiohttp's own is a minute
    cfg = dataclasses.replace(make_ctx(tmp_path).cfg, port=0)
    ended = []
    async def go():
        began = asyncio.Event()
        async def at_work(request):
            began.set()
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                ended.append("cancelled")
                raise
        app = web.Application()
        app.router.add_get("/v1/at-work", at_work)
        runner = await app_module.start_listeners(app, cfg)
        port = runner.addresses[0][1]
        async with aiohttp.ClientSession() as session:
            async def ask():
                with contextlib.suppress(aiohttp.ClientError):  # the connection closes under it
                    async with session.get(f"http://127.0.0.1:{port}/v1/at-work") as r:
                        await r.read()
            asking = asyncio.create_task(ask())
            await began.wait()
            begun = time.monotonic()
            async with asyncio.timeout(10):
                await runner.cleanup()
            took = time.monotonic() - begun
            await asking
        return took
    took = run(go())
    assert ended == ["cancelled"] and 0.5 <= took < 2.5


def test_a_stop_fits_the_launch_agents_exit_timeout():
    # aiohttp waits SHUTDOWN_TIMEOUT_S for a request still at work, then as long again for it to end once cancelled;
    # the streams are ended before, within STREAMS_END_S, and the loops wound down after, within WIND_DOWN_S. Amended
    # for M40 of the whole-branch review: the loops are given 35 s, so that an owner's call at work at the stop, a
    # discussion submit's 25 s among them, ends rather than being cut off mid-type, and the 47 s in all leave a margin
    # within ExitTimeOut for a thread's git command, GIT_TIMEOUT_S, before launchd kills the gateway.
    exit_timeout = plistlib.loads(PLIST.read_bytes())["ExitTimeOut"]
    assert (app_module.SHUTDOWN_TIMEOUT_S, server.WIND_DOWN_S, exit_timeout) == (5.0, 35.0, 60)
    total = server.STREAMS_END_S + 2 * app_module.SHUTDOWN_TIMEOUT_S + server.WIND_DOWN_S
    assert total == 47.0 and exit_timeout - total >= gitrepo.GIT_TIMEOUT_S


# M40 of the whole-branch review: once the stop is set, the holds begin no hold that they have not begun, neither a
# tick's next due hold nor a hold of 0's own, so that each is left `held` for the next start's drop, `Not sent: gateway
# restarted`, rather than its applier being begun only to be cut off by the wind-down.

from agent_inbox.appliers import HOLD_APPLIERS, Applier

def test_a_tick_begins_no_further_hold_once_the_stop_is_set(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path); device = enrol(ctx)
    for n in (1, 2):
        d1(ctx, f"qna:00000000000{n}", f"00000000000{n}", "open")
    stop, begun = asyncio.Event(), []
    async def applier(c, hold):
        begun.append(hold["target"])
        stop.set()  # SIGTERM, heard while this applier is at work
    monkeypatch.setitem(HOLD_APPLIERS, "read", Applier(applier))
    first, second = (ctx.holds.place(device, "read", f"qna:00000000000{n}", 1000, T0, note="read")["hold_id"]
                     for n in (1, 2))
    ctx.clock.advance(2)  # both due
    run(ctx.holds.run(stop))
    states = dict(ctx.db.execute("SELECT hold_id, state FROM holds WHERE hold_id IN (?, ?)", (first, second)))
    assert (begun, states) == (["qna:000000000001"], {first: "applied", second: "held"})  # the next start drops it


def test_a_hold_of_0_placed_once_the_stop_is_set_takes_no_effect(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path); device = enrol(ctx)
    d1(ctx, "qna:000000000001", "000000000001", "open")
    begun = []
    async def applier(c, hold):
        begun.append(hold["hold_id"])
    monkeypatch.setitem(HOLD_APPLIERS, "read", Applier(applier))
    async def go():
        stop = asyncio.Event()
        stop.set()  # a request still at work while the listeners close, after SIGTERM
        await ctx.holds.run(stop)
        hold = ctx.holds.place(device, "read", "qna:000000000001", 0, T0, note="read")
        await asyncio.sleep(0.05)  # its own tick, had it one, would have run by now
        return hold["hold_id"]
    hold_id = run(go())
    (state,) = ctx.db.execute("SELECT state FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()
    assert (begun, state) == ([], "held")


# The coordinator's ruling on Task 40c, refined by the whole-branch review: at a start, an answer with no call in flight
# had no launcher at work, and is settled Not sent exactly, never uncertain, with no record; a discussion message that no
# `calling` record names is Not sent at once, and R2's bound counts from the call's `calling` record (M42), never from
# the message's entry into `sending`.

from agent_inbox.audit import append_audit as _append_audit, audit_body as _audit_body

@pytest.mark.parametrize("trail", ["none", "publishing"])  # a stop in the lock wait, or in the 60 s wait after it
@pytest.mark.parametrize("status,state", [("pending", "refused"), ("publishing", "refused"), (None, "refused"),
                                          ("recorded", "sending")])
def test_a_card_with_no_call_in_flight_at_the_stop_is_not_sent_exactly_and_takes_no_record(tmp_path, trail, status,
                                                                                         state):
    ctx = make_ctx(tmp_path); card(ctx)
    if trail == "publishing":
        calling(ctx)
        _append_audit(ctx.db, _audit_body("router-call", T0, device_id=DEVICE, answer_id=ANSWER_ID, target=CARD,
                                          question_id=ROW, status="refused", reason="publishing", replayed=False), T0)
    def read(qid):
        if status is None:
            raise RouterUnavailable("locked")
        reply = "1435990000000000000" if status == "recorded" else None  # Discord's, while the gateway was down
        return RouterRow(**router_row(id=qid, status=status, reply=reply, choice=2 if reply else None))
    ctx.read_row = read
    before = records(ctx, "router-call")
    run(startup(ctx))
    item = get_item(ctx.db, CARD)
    if state == "refused":  # nothing was sent, and the row is still open: the answer is kept (C8.21; J90)
        assert (item["state"], item["stream"], item["reason"]) == kept_as(receipt_of(ctx), "not_sent")
        assert item["answer"]["receipt"] == receipt_of(ctx) and item["state"] == "delivering"
    else:  # the row went on without the answer: Not sent, and the item follows its row
        not_sent = {"state": "refused", "code": "not_sent", "text": "Not sent", "at": ts(T0)}
        assert (item["state"], item["answer"]["receipt"], receipt_of(ctx)) == (state, not_sent, not_sent)
    assert records(ctx, "router-call") == before  # no call was cut off, so none is recorded as one


def test_a_discussion_message_that_no_calling_record_names_is_not_sent_at_once(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx); ctx.run = refusing()
    young = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    johns_sending(ctx, young, "discussion")  # its applier was stopped before its submit began, 5 s ago
    looked = []
    ctx.find_turn = lambda event: looked.append(event)
    ctx.clock.advance(5)
    run(startup(ctx))
    assert (deliveries(ctx)[young], receipt_of(ctx, young)["state"]) == (("refused", "Not sent"), "refused")
    assert (looked, records(ctx, "discussion-call")) == ([], [])  # R2 was never called: nothing to read or record


def test_r2s_bound_counts_from_the_calls_calling_record_not_from_the_messages_entry_into_sending(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx); ctx.run = refusing()
    mid = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    johns_sending(ctx, mid, "discussion")  # `sending` at T0, its submit begun 200 s on, after a router call's lock
    calling(ctx, at=T0 + 200, op="discussion-call", message_id=mid, target=CHAT, discussion_id=DISC)
    ctx.find_turn = {}.get
    ctx.clock.advance(210)
    run(startup(ctx))
    assert deliveries(ctx)[mid] == ("sending", SENDING_LINE)  # 10 s since R2 was called: it may insert the turn yet
    ctx.clock.advance(discussion.CUT_OFF_BOUND_S - 10)
    run(startup(ctx))
    assert deliveries(ctx)[mid] == ("refused", "Not sent")
    assert [(r["status"], r["reason"]) for r in records(ctx, "discussion-call")] == [("calling", None),
                                                                                    ("error", "cut_off")]


# The notifier in the context, the startup and the loops (C7.6, C7.8; the notifier plan's Task 7). All three use
# `load_config("dev", ...)`: a production configuration would make build_context read the login keychain. `_loops`
# returns coroutine objects, so each is closed unawaited, and each context's store is closed in a `finally`.

from contextlib import closing

from agent_inbox.notify.notifier import Notifier
from agent_inbox.store import meta_get, meta_set, open_store
from agent_inbox.vocab import NOTICE_ASKS_ONE
from tests.helpers import ha_ctx, poll

HA_TOML = ('ha_host = "127.0.0.1"\nha_secret_sha256 = "fc696bf8d3c0708a7d7081b21abb54f93a37bf798e3d67c4e83ac2936653e7f5"\n'
           'ha_user_id = "devuser"\nha_watch_id = "dev-watch"\nha_iphone = "7c1e2b9a40d3"\nha_webhook_http = true\n')

def dev_cfg(tmp_path, extra=""):
    tmp_path.mkdir(parents=True, exist_ok=True)
    (tmp_path / "gateway.toml").write_text(
        f'conductor_dir = {json.dumps(str(tmp_path / "c"))}\n' + extra)
    return load_config("dev", state_dir=tmp_path)

def loop_names(ctx):
    loops = server._loops(ctx, asyncio.Event(), None)
    for loop in loops.values():
        loop.close()                                                        # never awaited: closed, so that none warns
    return set(loops)

def test_the_context_reads_the_pi_sessions_own_files_in_a_loop_and_in_development_none_of_a_real_session(tmp_path):
    from agent_inbox.readers import pinative
    cfg = dev_cfg(tmp_path)
    ctx = server.build_context(cfg)
    try:
        assert "pinative" in loop_names(ctx)
        assert ctx.pinative._roots == (tmp_path / "fleet" / "pi" / "agent-deck",) and ctx.pinative._remote is False
        assert pinative.roots_of(dataclasses.replace(cfg, env="prod")) == (
            Path.home() / ".config/pi/agent-deck", Path.home() / ".pi/agent-deck")
        # And a Claude session's transcript (C8.14) only under the development fleet's own directory.
        assert ctx.pinative._claude_roots == (tmp_path / "fleet" / "claude",)
        # And the record that a session's own Pi process holds open, where that is not its directory's (CC-134).
        from agent_inbox.readers.piheld import HeldRecords
        assert isinstance(ctx.pinative.held, HeldRecords)
        ctx.pinative = None
        assert "pinative" not in loop_names(ctx)
    finally:
        ctx.db.close()

def test_a_context_without_ha_keys_has_no_notifier_and_no_loop(tmp_path):
    ctx = server.build_context(dev_cfg(tmp_path))
    try:
        assert ctx.notifier is None and not {"notifier", "ha"} & loop_names(ctx)
    finally:
        ctx.db.close()

def test_a_development_context_with_the_keys_reads_the_webhooks_file_and_runs_the_loop(tmp_path):
    cfg = dev_cfg(tmp_path / "a", HA_TOML)
    (cfg.state_dir / "ha-webhook-url").write_text("http://127.0.0.1:7445/api/webhook/" + "d" * 32 + "\n")
    ctx = server.build_context(cfg)
    try:
        assert isinstance(ctx.notifier, Notifier) and {"notifier", "ha"} <= loop_names(ctx)   # its step, and the
        assert ctx.ha_tasks == {} and ctx.ha_unsettled == {}                # intake's look at what its tasks left
    finally:
        ctx.db.close()
    bare = dev_cfg(tmp_path / "b", HA_TOML)                                 # the keys and no file: the start stops
    with pytest.raises(RuntimeError, match="ha-webhook-url"):
        server.build_context(bare)
    assert not bare.store_path.exists()                                     # before the store is opened: nothing leaks

def test_a_start_without_the_keys_forgets_that_the_notifier_was_on(tmp_path):
    cfg = dev_cfg(tmp_path)
    with closing(open_store(cfg.store_path, "dev")) as db, txn(db):
        meta_set(db, "ha_on_since", "1794090000.0")                         # the last run ended with the notifier on
    ctx = server.build_context(cfg)
    try:
        assert meta_get(ctx.db, "ha_on_since") is None
    finally:
        ctx.db.close()

def test_the_startup_takes_up_the_notifiers_queue_last_and_goes_on_when_that_fails(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    setup_logging(tmp_path / "gateway.log")
    item = poll(ctx)
    with txn(ctx.db):                                                       # a notification the stop left unsent
        ctx.notifier.sender.enqueue(item["tag"], "item", ctx.clock.now(), level="active")
        ctx.db.execute("UPDATE ha_queue SET next_at = next_at + 60")        # its next attempt a minute away
    order, check_files, at_start = [], ctx.copy.check_files, ctx.notifier.at_start

    def copy_checked(now):
        order.append("copy")
        return check_files(now)

    def queue_taken_up(now):
        order.append("notifier")
        at_start(now)

    ctx.copy.check_files, ctx.notifier.at_start = copy_checked, queue_taken_up
    ctx.clock.advance(5)
    run(startup(ctx))
    assert order == ["copy", "notifier"]                                    # after the last of the start's checks
    assert get_item(ctx.db, "pipe:ha-unsent:1")["ask"] == NOTICE_ASKS_ONE["ha-unsent"] == "Gateway restarted with 1 unsent notification"
    assert [r["next_at"] for r in ctx.notifier.sender.queued()] == [ctx.clock.now()] and posts == []

    def fails(now):
        raise sqlite3.OperationalError("database is locked")

    ctx.notifier.at_start = fails
    assert logged(tmp_path, "startup.notifier_failed") == []
    assert set(run(startup(ctx))) == {"holds_dropped", "sends_settled", "pending_expired"}
    assert [line["error"] for line in logged(tmp_path, "startup.notifier_failed")] == ["operationalerror"]
    assert len(logged(tmp_path, "server.recovered")) == 2                   # the second start went on to its end too


# The fix wave of the notifier's whole-branch review, F3 with F8: with gateway.toml's keys taken out there is no
# Notifier and no step, so the start does once what the off step's upkeep would have done in time (rulings-2c.md, 13).

from agent_inbox.clock import FakeClock
from agent_inbox.health import Notices
from agent_inbox.notify.webhook import NotAccepted
from tests.helpers import ha_due, ha_step


async def not_accepted(body):
    raise NotAccepted("connect")


def left_failing(tmp_path):
    """A store as a run leaves it whose notifier was on while Home Assistant failed: on `ha_ctx`, one poll's card
    unaccepted through 120 s, so that the outage and `ha-down` are open and the item's summary waits in the queue;
    an `ha-refused` and an `ha-limit` episode open; and a failed-notify report just taken. The context."""
    ctx, posts = ha_ctx(tmp_path)
    ctx.notifier.ha.post = not_accepted
    poll(ctx)
    ha_due(ctx)
    for dt in (5, 10, 20, 40, 45):
        ha_step(ctx, dt)
    ctx.notifier.refused("secret", ctx.clock.now())
    ctx.notifier.limited(ctx.clock.now())
    ctx.notifier.sender.note_failed_report(ctx.clock.now())
    ha_step(ctx)
    assert Notices(ctx).open_checks() >= {"ha-down", "ha-refused", "ha-limit"} and ctx.notifier.ha.outage()
    assert [row["what"] for row in ctx.notifier.sender.queued()] == ["summary"]
    return ctx


def kept(db, *keys):
    return {key: meta_get(db, key) for key in keys}


def test_a_start_without_the_keys_ends_what_the_notifier_left_open(tmp_path):
    ctx = left_failing(tmp_path)
    cfg, stopped = ctx.cfg, ctx.clock.now()
    (cfg.state_dir / "tag.key").write_bytes(ctx.tag_key)                    # the development gateway's key file
    ctx.db.close()
    bare = server.build_context(dataclasses.replace(cfg, ha=None), FakeClock(stopped + 30))   # the keys taken out
    try:
        assert bare.notifier is None and "notifier" not in loop_names(bare)
        assert meta_get(bare.db, "ha_on_since") is None and Notices(bare).open_checks() >= {"ha-down"}
        server._start_notifier(bare, bare.clock.now())                      # the last act of the startup
        down = get_item(bare.db, "pipe:ha-down:1")                          # though its report is 30 s old
        assert (down["state"], down["reason"]["text"]) == ("cleared", "Running again 14:23")
        assert Notices(bare).open_checks() & {"ha-down", "ha-refused", "ha-limit"} == set()
        for settled in ("pipe:ha-refused:1", "pipe:ha-limit:1"):            # settled, not cleared: John reads them
            assert get_item(bare.db, settled)["stream"] is not None
        assert kept(bare.db, "ha_outage", "ha_down", "ha_refused", "ha_limited", "ha_on_since") == {
            "ha_outage": None, "ha_down": None, "ha_refused": None, "ha_limited": None, "ha_on_since": None}
        assert bare.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 0
        assert [(r["what"], r["result"]) for r in records(bare, "ha-notify")] == [("item", "dropped"),
                                                                                 ("summary", "dropped")]
        assert get_item(bare.db, "pipe:ha-unsent:1") is None
        before = bare.db.total_changes
        server._start_notifier(bare, bare.clock.now() + 60)                 # and a second such start writes nothing
        assert bare.db.total_changes == before
    finally:
        bare.db.close()
    (cfg.state_dir / "ha-webhook-url").write_text("http://127.0.0.1:7445/api/webhook/" + "d" * 32 + "\n")
    again = server.build_context(cfg, FakeClock(stopped + 3 * 86400))       # the keys put back, three days on
    try:
        posts = []

        async def accept(body):
            posts.append(json.loads(body))

        again.notifier.ha.post = accept
        server._start_notifier(again, again.clock.now())
        run(again.notifier.step())
        assert again.notifier.health(again.clock.now()) == {"state": "ok", "since": None, "sent_today": 0,
                                                            "limit": 500, "mode": "normal", "device": "iPhone",
                                                            "push": {"state": "off", "devices": 0}}
        assert not again.notifier.ha.outage() and again.notifier.ha.outage_ended_at() is None
        assert posts == [] and get_item(again.db, "pipe:ha-unsent:1") is None and get_item(again.db, "pipe:ha-down:2") is None
    finally:
        again.db.close()


def test_the_startup_settles_the_notifiers_leavings_where_there_is_no_notifier_and_goes_on_when_that_fails(tmp_path,
                                                                                                         monkeypatch):
    ctx = left_failing(tmp_path)
    setup_logging(tmp_path / "gateway.log")
    ctx.cfg, ctx.notifier = dataclasses.replace(ctx.cfg, ha=None), None     # as build_context makes it without the keys

    def fails(ctx, now):
        raise sqlite3.OperationalError("database is locked")

    with monkeypatch.context() as patched:
        patched.setattr(server, "settle_unconfigured", fails)
        assert set(run(startup(ctx))) == {"holds_dropped", "sends_settled", "pending_expired"}
    assert [line["error"] for line in logged(tmp_path, "startup.notifier_failed")] == ["operationalerror"]
    assert Notices(ctx).open_checks() >= {"ha-down", "ha-refused", "ha-limit"}
    run(startup(ctx))
    assert Notices(ctx).open_checks() & {"ha-down", "ha-refused", "ha-limit"} == set()
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 0
    assert len(logged(tmp_path, "startup.notifier_failed")) == 1


# Push alone (the design of 2026-11-16, 10.3; the notifications plan's Task 22 and its Correction 8): a gateway whose
# gateway.toml holds `push_contact` and no key of Home Assistant's has a notifier, whose one carrier is web push.

from agent_inbox.config import new_vapid_key_text
from agent_inbox.notify import push


def push_toml(tmp_path, key=True):
    (tmp_path / "gateway.toml").write_text(f'listen = "loopback"\npush_contact = "mailto:push@example.invalid"\n'
                                           f'conductor_dir = "{tmp_path / "conductor"}"\n')
    if key:
        (tmp_path / "vapid-key").write_text(new_vapid_key_text() + "\n")
        (tmp_path / "vapid-key").chmod(0o600)
    return load_config("dev", state_dir=tmp_path)


def test_a_gateway_with_push_and_no_key_of_home_assistants_has_a_notifier_and_no_intake_loop(tmp_path):
    ctx = server.build_context(push_toml(tmp_path))
    try:
        assert ctx.cfg.ha is None and ctx.vapid is not None and ctx.notifier is not None
        assert ctx.notifier.push is not None and ctx.notifier.hook is None and not ctx.notifier.on()
        with txn(ctx.db):                                   # what an earlier run's Home Assistant left
            ctx.db.execute("INSERT INTO ha_queue (tag, what, wanted_at, attempts, next_at) "
                           "VALUES ('0123456789abcdef', 'summary', 1.0, 0, 1.0)")
        server._start_notifier(ctx, T0)
        assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 0
        assert meta_get(ctx.db, push.KEY_KEY) == ctx.vapid.public_b64
        loops = server._loops(ctx, asyncio.Event(), None)
        names = set(loops)
        for loop in loops.values():
            loop.close()                                    # none is run here
        assert "notifier" in names and "ha" not in names
    finally:
        ctx.db.close()


def test_a_gateway_with_neither_has_no_notifier_and_one_whose_key_cannot_be_read_does_not_start(tmp_path):
    (tmp_path / "plain").mkdir()
    (tmp_path / "plain" / "gateway.toml").write_text(f'listen = "loopback"\nconductor_dir = "{tmp_path / "conductor"}"\n')
    ctx = server.build_context(load_config("dev", state_dir=tmp_path / "plain"))
    try:
        assert ctx.vapid is None and ctx.notifier is None
    finally:
        ctx.db.close()
    (tmp_path / "keyless").mkdir()
    with pytest.raises(RuntimeError, match="vapid-key cannot be read"):
        server.build_context(push_toml(tmp_path / "keyless", key=False))
    assert not (tmp_path / "keyless" / "inbox.sqlite3").exists()                           # before the store is opened


# The fix wave of the notifications' whole-branch review: what a start does where web push was turned off (S1), and
# that each of the start's parts is tried whatever came of the others (M6, M13).

from agent_inbox.devfleet import fakepush
from agent_inbox.notify.pushcall import Answer, usable
from agent_inbox.notify.webpush import unb64u
from tests.helpers import push_ctx


def carriers_toml(tmp_path, *, push_on, iphone=None):
    """`gateway.toml` in the web mode, with `push_contact` where `push_on`, and Home Assistant's keys naming
    `iphone` where one is given; the development gateway's webhook file beside it. The configuration."""
    text = f'listen = "loopback"\nconductor_dir = "{tmp_path / "conductor"}"\n'
    if push_on:
        text += 'push_contact = "mailto:push@example.invalid"\n'
    if iphone is not None:
        text += HA_TOML.replace("7c1e2b9a40d3", iphone)
        (tmp_path / "ha-webhook-url").write_text("http://127.0.0.1:7445/api/webhook/" + "d" * 32 + "\n")
    (tmp_path / "gateway.toml").write_text(text)
    return load_config("dev", state_dir=tmp_path)


async def nothing_accepted(endpoint, body, headers):
    return Answer(503)


@pytest.mark.parametrize("with_ha", [False, True])
def test_a_start_with_web_push_turned_off_clears_an_open_push_down_and_a_return_raises_it_only_while_it_holds(
        tmp_path, with_ha):
    """S1: `push-down` is open, every device in its outage, when John removes `push_contact` and restarts. No push
    sender is left to bring the notice up to its condition, so the start clears it, as it clears Home Assistant's.
    Each run's context is made through `gateway.toml`, the store carried over."""
    posts = []

    def context(at, *, push_on, iphone=None):
        ctx = server.build_context(carriers_toml(tmp_path, push_on=push_on, iphone=iphone), FakeClock(at))
        if ctx.notifier is not None:
            ctx.notifier.ha.post = accept_into(posts)
            if ctx.notifier.push is not None:
                ctx.notifier.push.post = nothing_accepted
        return ctx

    paired = context(T0 - 60, push_on=push_toml(tmp_path) is not None)      # the key's file, and the two pairings
    try:
        mac, phone = enrol_web(paired, 1, "Mac Safari"), enrol_web(paired, 7, "Phone Safari")
        made = fakepush.new_subscription(paired.cfg)
        push.subscribe(paired.db, mac, usable(made["endpoint"], "dev"), unb64u(made["p256dh"]), unb64u(made["auth"]),
                       paired.clock.now())
    finally:
        paired.db.close()
    iphone = phone if with_ha else None
    first = context(T0, push_on=True, iphone=iphone)
    try:
        server._start_notifier(first, T0)
        run(first.notifier.step())                          # on, with the phone or by push alone
        assert meta_get(first.db, "ha_on_device") == (phone if with_ha else "push")
        item = poll(first)
        with txn(first.db):                                 # the Mac's card, unaccepted through its 120 s
            first.notifier.push.enqueue(mac, item["tag"], "item", T0 - 300, level="time-sensitive")
            first.db.execute("UPDATE push_queue SET attempts = 6, first_failed_at = ?", (T0 - 300,))
            first.db.execute("UPDATE push_subscriptions SET outage_open = 1, failed_at = ?, state = 'failing'",
                             (T0 - 300,))
        first.notifier.push.check_down(T0)
        assert Notices(first).open_checks() == {"push-down"}
        assert get_item(first.db, "pipe:push-down:1")["ask"] == "Web push down since 14:15"
    finally:
        first.db.close()
    off = context(T0 + 60, push_on=False, iphone=iphone)   # `push_contact` removed, and a restart
    try:
        assert off.vapid is None and (off.notifier is not None) is with_ha
        assert Notices(off).open_checks() == {"push-down"}
        server._start_notifier(off, off.clock.now())
        notice = get_item(off.db, "pipe:push-down:1")
        assert (notice["state"], notice["reason"]["text"]) == ("cleared", "Running again 14:21")
        assert Notices(off).open_checks() == set()
        if with_ha:
            for _ in range(3):
                off.clock.advance(700)
                run(off.notifier.step())
            assert off.notifier.health(off.clock.now())["push"] == {"state": "off", "devices": 0}
        else:
            before = off.db.total_changes
            server._start_notifier(off, off.clock.now() + 60)               # a second such start writes nothing
            assert off.db.total_changes == before
        assert Notices(off).open_checks() == set() and get_item(off.db, "pipe:push-down:2") is None
        assert off.db.execute("SELECT outage_open FROM push_subscriptions").fetchone()[0] == 1   # kept with it
    finally:
        off.db.close()
    back = context(T0 + 7200, push_on=True, iphone=iphone)  # `push_contact` back, under the same key
    try:
        server._start_notifier(back, back.clock.now())
        run(back.notifier.step())
        if with_ha:                                         # the notifier stayed on: the queue stands, still refused
            assert Notices(back).open_checks() == {"push-down"}
            assert get_item(back.db, "pipe:push-down:2")["ask"] == "Web push down since 14:15"
            assert back.notifier.health(back.clock.now())["push"] == {"state": "down", "devices": 1}
        else:                                               # push alone: a turning on, which drops the queue
            assert Notices(back).open_checks() == set() and get_item(back.db, "pipe:push-down:2") is None
            assert back.db.execute("SELECT outage_open FROM push_subscriptions").fetchone()[0] == 0
            assert back.notifier.health(back.clock.now())["push"] == {"state": "ok", "devices": 1}
    finally:
        back.db.close()


@pytest.mark.parametrize("failing", ["home_assistant", "push_key", "queues"])
def test_each_part_of_the_notifiers_start_is_tried_whatever_came_of_the_others(tmp_path, monkeypatch, failing):
    """M6 and M13: Home Assistant's leavings, the VAPID key's adoption and the queues' start each have a try of
    their own, so that one's failure skips no other, and each failure is one `startup.notifier_failed` line."""
    ctx, _, (mac,) = push_ctx(tmp_path)                     # push alone: no key of Home Assistant's, a VAPID key
    setup_logging(tmp_path / "gateway.log")
    other = a_vapid_public()
    with txn(ctx.db):
        meta_set(ctx.db, push.KEY_KEY, other)               # the subscription was made under another key
        ctx.db.execute("INSERT INTO ha_queue (tag, what, wanted_at, attempts, next_at) "
                       "VALUES ('0123456789abcdef', 'summary', 1.0, 0, 1.0)")       # an earlier run's leavings
    started = []

    def fails(*args, **kw):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(ctx.notifier, "at_start", fails if failing == "queues" else started.append)
    if failing == "home_assistant":
        monkeypatch.setattr(server, "settle_unconfigured", fails)
    elif failing == "push_key":
        monkeypatch.setattr(push, "adopt_key", fails)
    server._start_notifier(ctx, T0)
    assert [(line["part"], line["error"]) for line in logged(tmp_path, "startup.notifier_failed")] == [
        (failing, "operationalerror")]
    settled = ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 0
    adopted = meta_get(ctx.db, push.KEY_KEY) == ctx.vapid.public_b64 and push.subscription(ctx.db, mac) is None
    assert (settled, adopted, started == [T0]) == tuple(failing != part for part in ("home_assistant", "push_key",
                                                                                     "queues"))


def a_vapid_public():
    from tests.helpers import a_vapid
    return a_vapid().public_b64


def test_a_start_that_cannot_clear_push_down_still_takes_up_the_queues(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)                           # Home Assistant alone: no VAPID key
    setup_logging(tmp_path / "gateway.log")
    started = []
    monkeypatch.setattr(ctx.notifier, "at_start", started.append)

    def fails(self, check, now):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(Notices, "clear", fails)
    server._start_notifier(ctx, T0)
    assert [(line["part"], line["error"]) for line in logged(tmp_path, "startup.notifier_failed")] == [
        ("push_off", "operationalerror")] and started == [T0]
