"""An answer and a reply from a notification on their way (design §4.7, §12.7, §12.9; contracts C7.3, C7.7, C8.1,
C8.2, C8.4): the store keeps each under the pseudo device `ha`, while the item's answer and John's message serve no
device, and every executor and every settle that reads one of them finds its row of `answers`, its audit records and
its call in flight under `ha`, and its reply or its event as `app:ha:<via>:<answer_id>`. And the tap that leaves
one there (C7.3's `answer`): the checks of an answer from a card, in their order, each refusal with its line; its
acceptance, the item `sending` at once with the receipt `accepted`; and its task, which carries it through R1 or
types it to its steward. And the tap of Reply (C7.3's `reply`): a message's checks, John's message in the chat,
`sending` at once, and its task, by the chat's route. Each test stands on `ha_ctx`, with time the context's clock."""
import asyncio
import dataclasses
import json
import sqlite3

import pytest

from agent_inbox import copycaps, limits, server
from agent_inbox.api import chats, ha, writes
from agent_inbox.api.app import build_app
from agent_inbox.audit import CALLING, append_audit, audit_body
from agent_inbox.clock import parse_ts, ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor, discussion, router, steward
from agent_inbox.executors.conductor import follow_catalog, match_replies, send, send_message
from agent_inbox.executors.discussion import (CUT_OFF_BOUND_S, app_event, delivery, event_of, ha_event,
                                              settle_left, stored_message, submit_turn, turn_key, write_event)
from agent_inbox.executors.router import send_router_answer, settle_cut_off
from agent_inbox.executors.steward import answer_in_call, send_steward_answer, sent_answer
from agent_inbox.lifecycle import close, said, stream_of
from agent_inbox.model import blank_message, option
from agent_inbox.notify import nonces
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.stewards import StewardReader
from agent_inbox.receipts import HA_DEVICE, as_write
from agent_inbox.routercopy import COPY_KEY
from agent_inbox.store import events_after, get_item, get_messages, head_seq, put_item, put_message, txn
from agent_inbox.vocab import ANSWER_IN_PANE, GatewayError
from agent_inbox.withdrawal import _credited, steward_outcome
from tests.fakes import FakeSources
from tests.helpers import (ARES, NIX, blocking_chat, client_for, fake_runner, ha_answer_row, ha_ctx, ha_due,
                           ha_due_as_before, ha_reply_row, ha_step, poll, router_row, run, set_capabilities, until,
                           records)
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)
from tests.test_conductor_route import IDENTITY, answering
from tests.test_ha_intake import code_of, ha_answers, tap
from tests.test_router_executor import r1, recording
from tests.test_steward_answers import JOHN, SENT_AT, SESSIONS, STQ, sends, steward_file, stq

DISC = "9a8b7c6d5e4f3a2b1c0d9e8f"  # the discussion that a chat by the discussion route is bound to


def carded(tmp_path, **over):
    """`ha_ctx` with `over`, its posts kept on the context too, where `card` reads the body that it posted."""
    ctx, posts = ha_ctx(tmp_path, **over)
    ctx.posts = posts
    return ctx, posts


def card(ctx, **fields):
    """A poll stored with `fields` and run due, so that its card stands: the item as the store then holds it, and
    the body that was posted for it."""
    item = poll(ctx, **fields)
    ha_due(ctx)
    return get_item(ctx.db, item["id"]), ctx.posts[-1]


def moved(ctx, item, state, **answer):
    """The stored `item` in `state`, its stream the state's, with `answer` over the answer it holds, as the store
    then holds it."""
    with txn(ctx.db):
        out = {**get_item(ctx.db, item["id"]), "state": state}
        if answer:
            out["answer"] = {**out["answer"], **answer}
        return put_item(ctx.db, {**out, "stream": stream_of(out)}, ctx.clock.now(), ctx.tag_key)


def answers_row(ctx, write_id):
    """The row of `answers` that the pseudo device keeps under `write_id`, its receipt and its payload decoded."""
    row = ctx.db.execute("SELECT state, receipt, payload FROM answers WHERE device_id = ? AND answer_id = ?",
                         (HA_DEVICE, write_id)).fetchone()
    return {"state": row["state"], "receipt": json.loads(row["receipt"]), "payload": json.loads(row["payload"])}


def router_only(ctx, row):
    """Sources that hold the router's `row` alone, read at the clock's time: no steward, no pass and no discussion,
    so that a tick registers nothing beside the card."""
    return FakeSources(now=ctx.clock.now(), router_rows=[RouterRow(**row)], stewards={},
                       hosts={"hera": HostState(True, 0.0, ctx.clock.now())})


def test_an_ha_answer_that_the_engine_settles_takes_its_receipt_on_its_row_and_says_its_line(tmp_path):
    ctx, posts = carded(tmp_path)
    item, _ = card(ctx)
    moved(ctx, item, "awaiting_confirmation")
    answer_id = ha_answer_row(ctx, item, "awaiting_confirmation", "Sent; the display has not caught up")
    waiting = router_row(status="awaiting_confirmation", reply=f"app:ha:iphone:{answer_id}")
    engine = Engine(ctx, router_only(ctx, waiting))
    run(engine.tick())                                                      # the engine's first sight of the row so
    assert get_item(ctx.db, item["id"])["state"] == "awaiting_confirmation"
    ctx.clock.t += 120
    engine.sources = router_only(ctx, waiting)
    run(engine.tick())
    settled = get_item(ctx.db, item["id"])
    assert (settled["state"], settled["stream"]) == ("uncertain", "blocking")
    assert settled["answer"]["receipt"]["text"] == "Uncertain: check the session"
    assert (settled["answer"]["answer_id"], settled["answer"]["by"], settled["answer"]["device_id"]) == (
        answer_id, "ha", None)
    assert answers_row(ctx, answer_id)["state"] == "uncertain"              # the engine's close keyed it by writer_of
    assert answers_row(ctx, answer_id)["receipt"]["text"] == "Uncertain: check the session"
    ha_step(ctx)
    assert [(p["op"], p["tag"], p["body"], p["level"], p["buttons"]) for p in posts[1:]] == [
        ("notify", item["tag"], "Uncertain: check the session", "passive", [])]


def test_a_card_answer_recorded_after_its_close_was_queued_uncertain_is_never_said_recorded(tmp_path):
    # CC-232's fourth round. While R1 is at work on the card's answer, the row goes elsewhere under the answer's own
    # reply, and rule 1 closes the item, the answer uncertain; the next step queues the clear and the outcome's line,
    # and Home Assistant refuses them; then R1 records the answer. The answer went through: the clear takes the card
    # off the phone, and the outcome's line, read at its attempt, says nothing (`Notifier._line_text`), never its
    # `Recorded`.
    ctx, posts = carded(tmp_path)
    item, _ = card(ctx)
    answer_id = ha_answer_row(ctx, item, "sending", "Sending 1")
    item = moved(ctx, item, "sending")
    elsewhere = router_row(status="resolved_elsewhere", reply=f"app:ha:iphone:{answer_id}")

    async def refuse(body):
        raise NotAccepted("connect")

    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse

    async def runner(argv, *, stdin=None, timeout, env=None):
        await Engine(ctx, router_only(ctx, elsewhere)).tick()              # rule 1 closes the item, uncertain
        ctx.clock.t += 1
        await ctx.notifier.step()                                          # the clear and the line, refused
        assert [row["what"] for row in ctx.notifier.sender.queued()] == ["clear", "replacement"]
        ctx.clock.t += 0.05
        return RunResult(0, r1("recorded"), 1, "0" * 64, False)
    ctx.run = runner
    write = {"answer_id": answer_id, "device_id": "ha", "path": "iphone", "choice": "1", "signature": None}
    assert run(send_router_answer(ctx, item, write))["state"] == "recorded"
    assert get_item(ctx.db, item["id"])["answer"]["receipt"]["state"] == "recorded"
    ctx.notifier.ha.post = accept
    ha_step(ctx, 60); ha_step(ctx, 60)
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [("clear", None)]
    assert ctx.notifier.sender.queued() == []


def test_a_replys_line_whose_message_was_sent_before_its_attempt_says_nothing(tmp_path):
    # CC-232's fourth round: the line of a reply from the card, queued while its message was held, waits; the message
    # is sent meanwhile, and the line, read at its attempt, says nothing.
    ctx, posts = carded(tmp_path)
    chat = blocking_chat(ctx); ha_due(ctx)

    async def refuse(body):
        raise NotAccepted("connect")

    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    message_id = ha_reply_row(ctx, chat, "held_unsent", "Held: nothing sent")
    ha_step(ctx)
    assert [row["what"] for row in ctx.notifier.sender.queued()] == ["replacement"]
    stored = json.loads(ctx.db.execute("SELECT data FROM messages WHERE chat_id = ? AND message_id = ?",
                                       (chat["id"], message_id)).fetchone()["data"])
    with txn(ctx.db):                                                      # the route sends it after all
        put_message(ctx.db, {**stored, "delivery": delivery("sent", "Sent; no reply matched yet")}, ctx.clock.now(),
                    turn_key(f"app:ha:iphone:{message_id}"), chat["positron"])
    ctx.notifier.ha.post = accept
    ha_step(ctx, 60)
    assert posts[1:] == [] and ctx.notifier.sender.queued() == []


def test_an_ha_answer_cut_off_by_a_stop_is_settled_from_the_row_at_the_start(tmp_path):
    ctx, posts = carded(tmp_path)
    item, _ = card(ctx)
    answer_id = ha_answer_row(ctx, item, "sending", "Sending 1")
    item = moved(ctx, item, "sending")
    began = ctx.clock.now()
    append_audit(ctx.db, audit_body("router-call", began, device_id=HA_DEVICE, answer_id=answer_id, target=item["id"],
                                    question_id=item["native"]["router_id"], status=CALLING, reason=None), began)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="recorded", reply=f"app:ha:iphone:{answer_id}", choice=1))
    now = began + 5
    assert run(settle_cut_off(ctx, item, now)) is True
    settled = get_item(ctx.db, item["id"])
    assert (settled["state"], settled["stream"], settled["reason"]["text"]) == (
        "answered", None, "Answered 1 from the iPhone")
    assert (settled["answer"]["device_id"], settled["answer"]["path"], settled["answer"]["receipt"]["text"]) == (
        None, "notification", "✓ Recorded")                                 # as served: no device, its own path
    assert answers_row(ctx, answer_id)["state"] == "recorded"
    assert [(r["device_id"], r["answer_id"], r["status"], r["reason"]) for r in records(ctx, "router-call")] == [
        ("ha", answer_id, "calling", None), ("ha", answer_id, "error", "cut_off")]


# Beyond the brief: each other place that reads an item's own answer or one of John's messages finds the pseudo
# device's write: the router executor's own close, rule 1's call in flight, the steward executor's settles and rule
# 4's readings of the answer's row, and a reply by each of the two routes, sent, left `sending` and cut off.

def test_the_executor_closes_a_card_answered_from_the_watch_by_its_via(tmp_path):
    ctx, posts = carded(tmp_path)
    item, _ = card(ctx)
    answer_id = ha_answer_row(ctx, item, "sending", "Sending 1")
    item = moved(ctx, item, "sending", via="watch", path="watch")
    calls = []
    ctx.run = recording([r1("recorded")], calls)
    write = {"answer_id": answer_id, "device_id": "ha", "path": "watch", "choice": "1", "signature": None}
    assert run(send_router_answer(ctx, item, write))["text"] == "✓ Recorded"
    assert json.loads(calls[0]["stdin"])["message"] == f"app:ha:watch:{answer_id}"
    settled = get_item(ctx.db, item["id"])
    assert (settled["state"], settled["reason"]["text"]) == ("answered", "Answered 1 from the Watch")
    assert (settled["answer"]["device_id"], settled["answer"]["path"], settled["answer"]["receipt"]["state"]) == (
        None, "watch", "recorded")
    assert answers_row(ctx, answer_id)["state"] == "recorded"
    assert [(r["device_id"], r["status"]) for r in records(ctx, "router-call")] == [("ha", "calling"),
                                                                                    ("ha", "recorded")]


def test_rule_1_counts_a_submitting_row_from_the_pseudo_devices_call_in_flight(tmp_path):
    ctx, posts = carded(tmp_path)
    item, _ = card(ctx)
    answer_id = ha_answer_row(ctx, item, "sending", "Sending 1")
    moved(ctx, item, "sending")
    claimed = router_row(status="submitting", reply=f"app:ha:iphone:{answer_id}")
    ctx.clock.t += 200                                                      # the item entered `sending` long ago
    router._CALLS[(HA_DEVICE, answer_id)] = ctx.clock.monotonic()           # its executor's call of R1 began just now
    try:
        run(Engine(ctx, router_only(ctx, claimed)).tick())
        assert get_item(ctx.db, item["id"])["state"] == "sending"           # within R1's 90 s of that call
    finally:
        del router._CALLS[(HA_DEVICE, answer_id)]
    run(Engine(ctx, router_only(ctx, claimed)).tick())
    settled = get_item(ctx.db, item["id"])                                  # no call in flight: from its entry
    assert (settled["state"], answers_row(ctx, answer_id)["state"]) == ("uncertain", "uncertain")


# A steward's question answered from a card: the fixture steward's nix-4.

def nix_4():
    """The fixture steward's question nix-4, as an item not yet stored: asked at 22:10Z, as its Questions row has
    it, by the steward's own conductor session, with the letters A and B."""
    item = stq()
    item.update(since="2026-11-07T22:10:00.000Z", ask="pin nixpkgs", options=[option("A", "pin"),
                                                                              option("B", "follow unstable")])
    item["asker"].update(title="nix-steward", conductor="nix-steward")
    return item


def steward_card(tmp_path):
    """A production context, whose stewards are the fixture conductor's (`sources.stewards_dir`), with nix-4 stored
    `sending` at SENT_AT with an answer A from a notification and its row of `answers`, as the intake leaves them,
    the launcher and agent-deck answering (`answering`); and the write as the intake hands it to the steward
    executor: the pseudo device's, by its via, with no signature."""
    ctx, _ = ha_ctx(tmp_path, "prod")
    ctx.clock.t = SENT_AT
    ctx.calls = []
    ctx.run = answering(ctx.calls)
    item = nix_4()
    with txn(ctx.db):
        put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)
    answer_id = ha_answer_row(ctx, item, "sending", "Sending A")
    stored = moved(ctx, item, "sending", choice="A")
    return ctx, {"answer_id": answer_id, "device_id": "ha", "path": "iphone", "choice": "A", "condition": None,
                 "given_at": stored["answer"]["given_at"], "outbox": False, "hold_id": None, "signature": None}


def typed(tmp_path):
    """`steward_card`'s answer typed by the steward executor, its receipt `sent`: the context and the answer's id."""
    ctx, write = steward_card(tmp_path)
    assert run(send_steward_answer(ctx, get_item(ctx.db, STQ), write))["state"] == "sent"
    return ctx, write["answer_id"]


def perhaps_typed(tmp_path):
    """`steward_card`'s answer of which agent-deck could not say that the session took it, its line tagged: its
    receipt `uncertain`, its item back in its run. Amended for the ruling of 2026-12-02 on J99: until then the
    settle's clock made a sent answer uncertain, one STATUS tick after its send; a delivered answer is none now."""
    ctx, write = steward_card(tmp_path)
    ctx.run = answering(ctx.calls, sent={"success": True, "tagged": True, "submitted": True})
    assert run(send_steward_answer(ctx, get_item(ctx.db, STQ), write))["state"] == "uncertain"
    return ctx, write["answer_id"]


def tick(ctx, engine, now, reply=None):
    """One tick at `now`, the stewards' files read as they stand, the steward's transcript giving `reply` as the
    completed turn that answers the send, or none yet; the item after it."""
    ctx.clock.t = now
    ctx.run = answering(ctx.calls, transcript={"outcome": "pending", "state": {"cursor": 1}} if reply is None
                        else {"outcome": "completed", "content": reply})
    engine.sources = FakeSources(now=now, stewards=StewardReader(ctx.cfg.conductor_dir).scan(), sessions=SESSIONS)
    run(engine.tick())
    return get_item(ctx.db, STQ)


def heard_by(ctx):
    engine = Engine(ctx, FakeSources(now=SENT_AT, stewards={}))
    heard = []
    engine.listeners.append(lambda item_id, winner: heard.append((item_id, winner)))
    return engine, heard


def test_a_stewards_answer_from_a_card_is_typed_and_applied_under_the_pseudo_device(tmp_path):
    ctx, answer_id = typed(tmp_path)
    assert sends(ctx.calls) == ["nix-4 A"]
    item = get_item(ctx.db, STQ)
    # amended for the ruling of 2026-12-02 on J99: delivered, the item is answered at once, by its notification
    assert (item["state"], item["answer"]["receipt"]["state"], item["answer"]["device_id"]) == ("answered", "sent", None)
    assert (item["reason"]["text"], item["answer"]["receipt"]["text"]) == ("Answered A from the iPhone",
                                                                           "Sent to nix-steward")
    row = answers_row(ctx, answer_id)
    assert row["state"] == "sent" and row["payload"]["sent_at"] == ts(SENT_AT)
    assert [(r["device_id"], r["answer_id"], r["state"], "signature" in r) for r in records(ctx, "steward-answer")] == [
        ("ha", answer_id, "sent", False)]
    found, reply = sent_answer(ctx.db, item)
    assert (found["device_id"], found["path"], found["by"], reply) == ("ha", "iphone", "ha", None)
    engine, heard = heard_by(ctx)
    item = tick(ctx, engine, SENT_AT + 10, reply="Recorded.\napplied nix-4 A at 22:41Z")
    assert (item["state"], item["reason"]["text"], item["answer"]["receipt"]["text"]) == (
        "answered", "Answered A from the iPhone", "✓ Applied")
    assert (item["answer"]["by"], item["answer"]["device_id"], item["answer"]["path"]) == ("ha", None, "notification")
    assert answers_row(ctx, answer_id)["state"] == "applied" and heard == []    # it left `sending` at its delivery


def test_johns_line_for_the_letter_typed_from_a_card_credits_the_notification_with_no_device(tmp_path):
    ctx, answer_id = perhaps_typed(tmp_path)
    engine, heard = heard_by(ctx)
    assert tick(ctx, engine, SENT_AT + 900)["state"] == "uncertain"
    assert answers_row(ctx, answer_id)["state"] == "uncertain"
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T225700Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n")
    files = StewardReader(ctx.cfg.conductor_dir).scan()["nix-steward"]
    winner = {"by": "ha", "device_id": None, "via": "iphone", "choice": "A", "at": "2026-11-07T22:57:00.000Z",
              "answer_id": answer_id}
    assert steward_outcome(get_item(ctx.db, STQ), files, SENT_AT + 960)[:5] == (
        "answered", "answered", winner, 1, {"key": "A", "via": "iPhone"})
    line = files.decisions[-1]                                              # and whatever its write's device (C3.1)
    assert _credited(as_write(get_item(ctx.db, STQ)["answer"]), line, SENT_AT + 960)[2] == winner
    item = tick(ctx, engine, SENT_AT + 960)
    assert (item["state"], item["reason"]["text"], item["answer"]["decision"], item["answer"]["device_id"]) == (
        "answered", "Answered A from the iPhone", "D-4", None)
    row = answers_row(ctx, answer_id)
    assert (row["state"], row["receipt"]["text"], item["answer"]["receipt"]) == ("applied", "✓ Applied", row["receipt"])
    assert heard == []                                                      # `uncertain` by its own executor: none told


def test_a_default_after_a_cards_answer_is_counted_from_the_send_that_its_row_keeps(tmp_path):
    ctx, _ = perhaps_typed(tmp_path)
    engine, _ = heard_by(ctx)
    assert tick(ctx, engine, SENT_AT + 900)["state"] == "uncertain"         # its receipt is stamped at its send
    raised = []
    ctx.raise_notice = lambda check, **args: raised.append((check, args))
    steward_file(ctx, "DECISIONS.md", append="D-4 20261107T224500Z nix-4 B hold | by: steward default | post: - | "
                                             "mail: -\n")                  # after the send, before that receipt
    assert tick(ctx, engine, SENT_AT + 960)["state"] == "defaulted"
    assert raised == [("not-applied", {"q_id": "nix-4", "key": "A"})]


def test_s2s_line_refuses_a_cards_typed_answer_at_rule_4s_close(tmp_path):
    ctx, answer_id = typed(tmp_path)
    engine, _ = heard_by(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 B unstable | by: {JOHN} | post: - | "
                                             "mail: -\n")
    item = tick(ctx, engine, SENT_AT + 30, reply="closed nix-4 D-4, nothing applied")
    assert (item["state"], item["reason"]["text"]) == ("resolved_elsewhere", "Answered at the terminal: B")
    row = answers_row(ctx, answer_id)
    assert (row["state"], row["receipt"]["text"], item["answer"]["receipt"]) == (
        "refused", "Already decided: D-4", row["receipt"])


def test_a_cards_answer_whose_executor_was_cut_off_is_settled_from_the_pseudo_devices_row(tmp_path, monkeypatch):
    ctx, write = steward_card(tmp_path)
    answer_id = write["answer_id"]
    item = get_item(ctx.db, STQ)
    assert answer_in_call(ctx, item) is False                               # no send's id kept on its row yet
    with txn(ctx.db):
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.send_id', 'a-send') WHERE answer_id = ?",
                       (answer_id,))
    monkeypatch.setattr(steward, "in_call", lambda ctx, send_id: send_id == "a-send")
    assert answer_in_call(ctx, item) is True                                # agent-deck is called for that send
    files = StewardReader(ctx.cfg.conductor_dir).scan()["nix-steward"]
    assert steward.settle_cut_off(ctx, item, files, SENT_AT + 5) is None    # the send's own to settle first
    monkeypatch.setattr(steward, "in_call", lambda ctx, send_id: False)
    assert steward.settle_cut_off(ctx, item, files, SENT_AT + 5) == ("refused", None)   # no row of the send: not typed
    settled = get_item(ctx.db, STQ)
    assert (settled["state"], settled["stream"], settled["answer"]["receipt"]["text"]) == (
        "refused", "rest", "Not sent")                                      # back in its run, and served with no device
    assert (settled["answer"]["by"], settled["answer"]["device_id"]) == ("ha", None)
    assert answers_row(ctx, answer_id)["state"] == "refused"
    assert [(r["device_id"], r["answer_id"], r["state"], r["code"]) for r in records(ctx, "steward-answer")] == [
        ("ha", answer_id, "refused", "cut_off")]


# A reply from a card, by each of the two routes.

def reply(ctx, route, session=ARES, binding=None):
    """A blocking chat of `session` by `route`, and a reply from its card left `sending`, as the intake leaves one:
    the chat and John's message as stored."""
    chat = blocking_chat(ctx, session, route, binding)
    message_id = ha_reply_row(ctx, chat, "sending", "Sending")
    return chat, stored_message(ctx.db, turn_key(f"app:ha:iphone:{message_id}"))


def delivered(ctx, message_id):
    """The state and the line of the delivery of John's reply `message_id`, and that he serves no device for it."""
    stored = stored_message(ctx.db, turn_key(f"app:ha:iphone:{message_id}"))
    assert (stored["via"], stored["device_id"]) == ("ha", None)
    return stored["delivery"]["state"], stored["delivery"]["line"]


def test_a_messages_event_is_its_writers(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    _, message = reply(ctx, "conductor")
    mid = message["message_id"]
    assert ha_event("watch", "a") == "app:ha:watch:a"
    assert event_of(ctx.db, message) == write_event(ctx.db, "ha", mid) == f"app:ha:iphone:{mid}"
    with txn(ctx.db):
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.via', 'watch') WHERE answer_id = ?", (mid,))
    assert event_of(ctx.db, message) == f"app:ha:watch:{mid}"               # the via that its row keeps
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM answers WHERE answer_id = ?", (mid,))
    assert event_of(ctx.db, message) == f"app:ha:iphone:{mid}"              # a row that is gone names no Watch
    apps = {"via": "app", "device_id": "7c1e2b9a40d3", "message_id": "m"}
    assert event_of(ctx.db, apps) == app_event("7c1e2b9a40d3", "m") == write_event(ctx.db, "7c1e2b9a40d3", "m")


def test_a_reply_by_the_discussion_route_is_submitted_as_app_ha_under_the_pseudo_device(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    chat, message = reply(ctx, "discussion", binding=DISC)
    mid = message["message_id"]
    event, calls, at_work = f"app:ha:iphone:{mid}", [], []
    r2 = fake_runner({"discussion-submit": {"status": "saved", "reason": None, "state": "received",
                                            "event_id": event, "discussion_id": DISC}}, calls)

    async def submitting(argv, **kw):
        at_work.append(set(discussion._SUBMITTING))                         # what the tick's settle passes over
        return await r2(argv, **kw)

    ctx.run = submitting
    given = run(submit_turn(ctx, chat, message))
    assert (given["state"], given["line"]) == ("saved", "Saved") == delivered(ctx, mid)
    assert json.loads(calls[0][1]) == {"discussion_id": DISC, "body": "do the second one", "event_id": event}
    assert at_work == [{(HA_DEVICE, mid)}] and discussion._SUBMITTING == set()
    assert answers_row(ctx, mid)["state"] == "saved"
    assert [(r["device_id"], r["message_id"], r["status"]) for r in records(ctx, "discussion-call")] == [
        ("ha", mid, "calling"), ("ha", mid, "saved")]


def test_a_reply_whose_row_keeps_a_capture_is_submitted_with_it_while_the_copy_carries_the_marker(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    set_capabilities(ctx, Capabilities(r1=True, r2=True, handover=True))
    chat, message = reply(ctx, "discussion", binding=DISC)
    mid = message["message_id"]
    with txn(ctx.db):                                                        # as the intake's acceptance captured it
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.shown', ?, '$.shown_kind', 'own_discussion') "
                       "WHERE answer_id = ?", (f"opening:{DISC}", mid))
    event, calls = f"app:ha:iphone:{mid}", []
    ctx.run = fake_runner({"discussion-submit": {"status": "saved", "reason": None, "state": "received",
                                                 "event_id": event, "discussion_id": DISC}}, calls)
    run(submit_turn(ctx, chat, message))
    assert json.loads(calls[0][1]) == {"discussion_id": DISC, "body": "do the second one", "event_id": event,
                                       "shown": f"opening:{DISC}"}
    assert answers_row(ctx, mid)["payload"]["handed_over"] is True          # `answers_row` gives the payload decoded


def test_a_reply_left_sending_on_the_discussion_route_is_settled_by_the_tick_from_its_own_records(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    chat, message = reply(ctx, "discussion", binding=DISC)
    mid, began, asked = message["message_id"], ctx.clock.now(), []
    append_audit(ctx.db, audit_body("discussion-call", began, device_id=HA_DEVICE, message_id=mid, target=chat["id"],
                                    discussion_id=DISC, status=CALLING, reason=None), began)
    ctx.find_turn = lambda event: asked.append(event) or {"event": event}
    assert run(settle_left(ctx)) == 0 and delivered(ctx, mid)[0] == "sending"   # within R2's bound of its call
    ctx.clock.t += CUT_OFF_BOUND_S
    discussion._SUBMITTING.add((HA_DEVICE, mid))                            # an executor of this process holds it
    try:
        assert run(settle_left(ctx)) == 0
    finally:
        discussion._SUBMITTING.discard((HA_DEVICE, mid))
    assert run(settle_left(ctx)) == 1 and asked == [f"app:ha:iphone:{mid}"]
    assert delivered(ctx, mid) == ("saved", "Saved") and answers_row(ctx, mid)["state"] == "saved"
    assert [(r["device_id"], r["status"], r["reason"]) for r in records(ctx, "discussion-call")] == [
        ("ha", "calling", None), ("ha", "error", "cut_off")]


def test_a_reply_by_the_direct_route_is_the_pseudo_devices_send_and_takes_its_reply(tmp_path):
    ctx, _ = ha_ctx(tmp_path, "prod")
    chat, message = reply(ctx, "conductor", session=NIX)
    mid, calls = message["message_id"], []
    ctx.run = answering(calls)
    given = run(send_message(ctx, chat, message))
    assert (given["state"], given["line"]) == ("sent", "Sent; no reply matched yet") == delivered(ctx, mid)
    assert sends(calls) == ["do the second one"]
    (sent,) = ctx.db.execute("SELECT device_id, message_id, op, state FROM conductor_sends").fetchall()
    assert tuple(sent) == ("ha", mid, "message", "sent") and answers_row(ctx, mid)["state"] == "sent"
    assert [(r["device_id"], r["message_id"], r["state"]) for r in records(ctx, "conductor-send")] == [
        ("ha", mid, "sent")]
    ctx.run = answering(calls, transcript={"outcome": "completed", "content": "Done."})
    assert run(match_replies(ctx, ctx.clock.now())) == 1                    # the session's reply to it is matched
    assert delivered(ctx, mid)[0] == "replied" and answers_row(ctx, mid)["state"] == "replied"


def listed_as(ctx, session_id, **fields):
    ctx.catalog._local[session_id] = dataclasses.replace(ctx.catalog._local[session_id], **fields)


def test_a_fresh_context_divider_stands_before_a_reply_from_a_card(tmp_path):
    ctx, _ = ha_ctx(tmp_path, "prod")
    calls = []
    ctx.run = answering(calls)
    listed_as(ctx, NIX, claude_session_id="native-1")
    run(send(ctx, ctx.catalog.session(NIX), "first", chat_id=f"chat:{NIX}", op="message"))
    ctx.clock.advance(60)
    chat, message = reply(ctx, "conductor", session=NIX)                    # John's reply, written now
    ctx.clock.advance(3)                                                    # and sent, in a new conversation, 3 s on
    listed_as(ctx, NIX, claude_session_id="native-2")
    assert run(send_message(ctx, chat, message))["state"] == "sent"
    (divider,) = [m for m in get_messages(ctx.db, chat["id"], None, 10)[0] if m["divider"]]
    assert (divider["divider"], parse_ts(divider["at"])) == ("fresh-context", parse_ts(message["at"]) - 0.001)


def test_the_start_settles_a_reply_left_sending_by_its_routes_record(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    (_, by_send), (_, by_turn) = reply(ctx, "conductor"), reply(ctx, "discussion", session=NIX, binding=DISC)
    mids = [by_send["message_id"], by_turn["message_id"]]
    assert [(row["message_id"], row["op"], json.loads(row["payload"])["route"])
            for row in server._sending_messages(ctx)] == [(mids[0], "message", "conductor"),
                                                          (mids[1], "message", "discussion")]
    run(server._settle_messages(ctx, ctx.clock.now()))                      # neither has a send's row or a call
    assert [delivered(ctx, mid) for mid in mids] == [("refused", "Not sent")] * 2
    assert [answers_row(ctx, mid)["state"] for mid in mids] == ["refused"] * 2
    assert [(r["device_id"], r["message_id"], r["send_op"], r["state"], r["code"])
            for r in records(ctx, "conductor-send")] == [("ha", mids[0], "message", "refused", "cut_off")]
    assert server._sending_messages(ctx) == []


# An answer from a card (C7.3's `answer`): its checks, its acceptance and its task, through R1 or to its steward.

# R1's reply to an answer that it recorded, as tests/test_answer.py has it.
RECORDED = {"handled": True, "status": "recorded", "reason": None, "row_status": "recorded", "winner": None,
            "replayed": False, "enter_sent": True, "response": ""}
DISCORD = "1435990000000000000"  # a reply of Discord's, as a router row keeps one
RISKY = {"level": "risky", "rule": "vocab:delete", "context_word": None}
YES_NO = {"kind": "yesno", "options": [option("1", "Yes"), option("2", "No")]}


def launcher(ctx, gate=None):
    """Make the context's runner the router's launcher as tests/test_answer.py fakes it, `fake_runner` answering
    `recorded`, and return `launched`, the list of its calls, each with its `stdin`. With `gate`, an event, a call
    is recorded and then waits for the event before it answers."""
    launched = []
    r1 = fake_runner({"router": RECORDED}, [])

    async def runner(argv, *, stdin=None, timeout, env=None):
        launched.append({"argv": list(argv), "stdin": stdin})
        if gate is not None:
            await gate.wait()
        return await r1(argv, stdin=stdin, timeout=timeout, env=env)

    ctx.run = runner
    return launched


def press(body, key):
    """The id of the posted body's button that answers with the option `key`."""
    return next(button["id"] for button in body["buttons"]
                if button["kind"] == "answer" and button["id"].split(":")[2] == key)


def nonce_states(ctx):
    """The states of the store's nonces, sorted."""
    return sorted(row["state"] for row in ctx.db.execute("SELECT state FROM ha_nonces"))


def rewritten(ctx, item, **fields):
    """The stored `item` with `fields` over it, written back at the clock's time."""
    with txn(ctx.db):
        return put_item(ctx.db, {**get_item(ctx.db, item["id"]), **fields}, ctx.clock.now(), ctx.tag_key)


def test_a_routine_answer_reaches_r1_as_app_ha_with_the_notifications_signature(tmp_path):
    ctx, posts = carded(tmp_path)
    launched = launcher(ctx)
    item, body = card(ctx)
    nonce = press(body, "1")[-22:]
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, press(body, "1"))
            assert (reply.status, (await reply.json())["notified"]) == (202, False)
            answer_id = (await reply.json())["answer_id"]
            await until(lambda: launched, timeout=60)
            stdin = json.loads(launched[0]["stdin"])
            assert stdin == {"principal": "app", "question_id": "2b3b5c56de32", "text": "1",
                             "expected_label": "File (2) only", "message": f"app:ha:iphone:{answer_id}",
                             "signature": {"ha_nonce_sha256": nonces.hash_of(nonce), "ha_user_id": "devuser",
                                           "ha_source": "iphone"}}
            await until(lambda: get_item(ctx.db, item["id"])["state"] == "answered", timeout=60)
            done = get_item(ctx.db, item["id"])
            assert done["reason"]["text"] == "Answered 1 from the iPhone"
            assert done["answer"]["receipt"]["text"] == "✓ Recorded"
            assert done["answer"] == {                                      # C7.3's answer, every key of C1.2's
                "answer_id": answer_id, "by": "ha", "device_id": None, "via": "iphone", "path": "notification",
                "choice": "1", "choices": None, "condition": None, "text": None, "given_at": ts(ctx.clock.now()),
                "hold_id": None,
                "due_at": None, "receipt": done["answer"]["receipt"], "decision": None}
            row = ctx.db.execute("SELECT * FROM answers WHERE device_id = 'ha'").fetchone()
            assert (row["answer_id"], row["op"], row["state"], row["hold_id"], row["signature"]) == (
                answer_id, "answer", "recorded", None, None)
            assert (row["target"], row["binding_sha256"]) == (item["id"], writes.binding_sha256(
                "ha", item["id"], "1", nonces.hash_of(nonce)))
            assert json.loads(row["payload"]) == {
                "choice": "1", "via": "iphone", "nonce_sha256": nonces.hash_of(nonce), "ha_user_id": "devuser",
                "given_at": ts(ctx.clock.now()), "path": "notification"}
            assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0   # the answer is not held
            assert nonce_states(ctx) == ["unused", "unused", "used"]        # nothing was voided at the acceptance
            await ctx.notifier.step()
            assert len(posts) == 1                                          # recorded: nothing more is sent
            # the tapped nonce was used at H5; the other two were voided by the close, not at the acceptance
            assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"used", "void"}
            assert answers_row(ctx, answer_id)["payload"]["lined"] == "none"
            return answer_id
    answer_id = run(go())
    assert len(launched) == 1 and ctx.ha_tasks == {}                        # its task ended, and is kept no longer
    assert [(r["verdict"], r["device_id"], r["answer_id"], r["iphone"], r["tag"], r["choice"], r["via"],
             r["ha_user_id"], r["nonce_sha256"]) for r in ha_answers(ctx)] == [
        ("accepted", "ha", answer_id, ctx.cfg.ha.iphone, item["tag"], "1", "iphone", "devuser", nonces.hash_of(nonce))]
    assert [(r["device_id"], r["answer_id"], r["status"]) for r in records(ctx, "router-call")] == [
        ("ha", answer_id, "calling"), ("ha", answer_id, "recorded")]
    assert nonce not in "\n".join(ctx.db.iterdump())                        # the nonce itself is kept nowhere


def test_the_first_receipt_is_accepted_and_the_item_is_sending_before_r1_is_called(tmp_path):
    ctx, posts = carded(tmp_path)
    item, body = card(ctx)
    head = head_seq(ctx.db)
    async def go():
        gate = asyncio.Event()                                              # the launcher waits on it: R1 is at work
        launched = launcher(ctx, gate)
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, press(body, "1"))
            assert reply.status == 202
            answer_id = (await reply.json())["answer_id"]
            first = get_item(ctx.db, item["id"])                            # after the 202, before the event is set
            assert (first["state"], first["stream"], first["reason"]) == ("sending", None, None)
            assert first["answer"]["receipt"]["state"] in ("accepted", "sending")
            await until(lambda: launched, timeout=60)
            # the item as each of its two writes announced it: accepted, with no line, and then C11.2's `Sending {key}`
            seen = [event["data"] for event in events_after(ctx.db, head, 10) if event["type"] == "item"]
            assert [(i["id"], i["state"], i["stream"], i["answer"]["receipt"]["state"], i["answer"]["receipt"]["code"],
                     i["answer"]["receipt"]["text"]) for i in seen] == [
                (item["id"], "sending", None, "accepted", None, None),
                (item["id"], "sending", None, "sending", None, "Sending 1")]
            row = answers_row(ctx, answer_id)
            assert (row["state"], row["receipt"]) == ("sending", get_item(ctx.db, item["id"])["answer"]["receipt"])
            # the other buttons' nonces stand: `sending` is no close (C7.9), so a tap of another passes H5
            assert nonce_states(ctx) == ["unused", "unused", "used"]
            await ctx.notifier.step()
            assert len(posts) == 1
            second = await tap(c, press(body, "2"))
            refused = await second.json()
            assert (second.status, refused["error"]["code"], refused["notified"]) == (409, "already_answered", True)
            assert refused["winner"] == {"by": "ha", "device_id": None, "via": "iphone", "choice": "1",
                                         "at": ts(ctx.clock.now())}
            await ctx.notifier.step()
            assert [(p["tag"], p["body"], p["level"], p["buttons"]) for p in posts[1:]] == [
                (item["tag"], "Not sent: already answered from a notification: 1", "passive", [])]
            assert len(launched) == 1 and get_item(ctx.db, item["id"])["answer"]["answer_id"] == answer_id
            gate.set()
            await until(lambda: get_item(ctx.db, item["id"])["state"] == "answered", timeout=60)
            return answer_id
    answer_id = run(go())
    assert answers_row(ctx, answer_id)["state"] == "recorded"
    assert [(r["verdict"], r["choice"]) for r in ha_answers(ctx)] == [("accepted", "1"), ("already_answered", "2")]
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 1   # the refused tap bound nothing


def test_a_watch_answer_is_recorded_watch(tmp_path):                        # source_device_id == ha_watch_id
    ctx, posts = carded(tmp_path)
    launched = launcher(ctx)
    item, body = card(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, press(body, "1"), source_device_id="dev-watch")
            assert reply.status == 202
            answer_id = (await reply.json())["answer_id"]
            await until(lambda: get_item(ctx.db, item["id"])["state"] == "answered", timeout=60)
            return answer_id
    answer_id = run(go())
    stdin = json.loads(launched[0]["stdin"])
    assert (stdin["message"], stdin["signature"]["ha_source"]) == (f"app:ha:watch:{answer_id}", "watch")
    done = get_item(ctx.db, item["id"])
    assert (done["answer"]["via"], done["answer"]["path"], done["answer"]["device_id"], done["reason"]["text"]) == (
        "watch", "watch", None, "Answered 1 from the Watch")
    row = answers_row(ctx, answer_id)
    assert (row["state"], row["payload"]["via"], row["payload"]["path"]) == ("recorded", "watch", "watch")
    assert [(r["verdict"], r["via"]) for r in ha_answers(ctx)] == [("accepted", "watch")]


def test_an_empty_watch_id_records_every_answer_iphone(tmp_path):           # ha_ctx(tmp_path, watch_id="")
    ctx, posts = carded(tmp_path, watch_id="")
    launched = launcher(ctx)
    cards = [card(ctx), card(ctx, item_id="qna:0000000000a2")]
    async def go():
        async with client_for(build_app(ctx)) as c:
            for (item, body), source in zip(cards, ("", "dev-watch")):
                assert (await tap(c, press(body, "1"), source_device_id=source)).status == 202
                await until(lambda: get_item(ctx.db, item["id"])["state"] == "answered", timeout=60)
    run(go())
    for item, _ in cards:
        done = get_item(ctx.db, item["id"])
        assert (done["answer"]["via"], done["answer"]["path"], done["reason"]["text"]) == (
            "iphone", "notification", "Answered 1 from the iPhone")
    assert [json.loads(call["stdin"])["signature"]["ha_source"] for call in launched] == ["iphone", "iphone"]
    assert all(json.loads(call["stdin"])["message"].startswith("app:ha:iphone:") for call in launched)
    assert [(r["verdict"], r["via"]) for r in ha_answers(ctx)] == [("accepted", "iphone")] * 2


@pytest.mark.parametrize("lacking", ["auth", "destructive"])
def test_a_risky_answer_needs_a_nonce_of_a_destructive_auth_button(tmp_path, lacking):
    ctx, posts = carded(tmp_path)
    launched = launcher(ctx)
    item, body = card(ctx, risk=RISKY, **YES_NO)
    assert [(b["auth"], b["destructive"]) for b in body["buttons"] if b["kind"] == "answer"] == [(True, True)] * 2
    # a second card, for the tap that is taken: a refusal's line goes out under the tag, and the tag's buttons with it
    other, second = card(ctx, item_id="qna:0000000000a2", risk=RISKY, **YES_NO)
    with txn(ctx.db):                                                       # as if issued for a button without them
        ctx.db.execute(f"UPDATE ha_nonces SET {lacking} = 0 WHERE choice = '1'")
    iphone = ctx.cfg.ha.iphone
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, press(body, "1"))) == (422, "risky_needs_unlock", True)
            await ctx.notifier.step()
            assert (posts[-1]["tag"], posts[-1]["body"], posts[-1]["buttons"]) == (item["tag"], "Not sent", [])
            assert launched == [] and get_item(ctx.db, item["id"])["state"] == "open"
            assert iphone not in ctx.switches._risky and iphone not in ctx.switches._typed   # refused before the rate
            assert (await tap(c, press(second, "2"))).status == 202         # auth and destructive
            await until(lambda: get_item(ctx.db, other["id"])["state"] == "answered", timeout=60)
    run(go())
    assert len(launched) == 1 and json.loads(launched[0]["stdin"])["expected_label"] == "No"
    assert get_item(ctx.db, other["id"])["reason"]["text"] == "Answered 2 from the iPhone"
    # the iPhone's risky bucket holds one token fewer, and its typed bucket too
    assert ctx.switches._risky[iphone]._level == (limits.RISKY_BURST - 1) * limits.MS_PER_MINUTE
    assert ctx.switches._typed[iphone]._level == (limits.TYPED_BURST - 1) * limits.MS_PER_MINUTE
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 1


def test_a_protected_answer_needs_the_same_nonce_and_spends_no_risky_token(tmp_path):
    ctx, posts = carded(tmp_path)
    launched = launcher(ctx)
    protected = {**RISKY, "level": "protected", "rule": "vocab:push"}
    item, body = card(ctx, risk=protected, **YES_NO)
    other, second = card(ctx, item_id="qna:0000000000a2", risk=protected, **YES_NO)
    with txn(ctx.db):
        ctx.db.execute("UPDATE ha_nonces SET auth = 0 WHERE item_id = ?", (item["id"],))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, press(body, "2"))) == (422, "risky_needs_unlock", True)
            assert (await tap(c, press(second, "2"))).status == 202
            await until(lambda: get_item(ctx.db, other["id"])["state"] == "answered", timeout=60)
    run(go())
    assert len(launched) == 1 and ctx.cfg.ha.iphone not in ctx.switches._risky   # it counts in the first limit alone


def test_a_tap_on_an_item_answered_meanwhile_names_the_winner(tmp_path):
    ctx, posts = carded(tmp_path)
    launched = launcher(ctx)
    item, body = card(ctx)
    now = ctx.clock.now()
    # closed after its card, its nonces not yet voided (no step between); its router row names who decided it
    rewritten(ctx, item, **close(get_item(ctx.db, item["id"]), "answered_on_discord", "answered_on_discord", now,
                                 ctx.cfg.tz))
    ctx.read_row = lambda qid: RouterRow(**router_row(status="recorded", reply=DISCORD, choice=2))
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, press(body, "1"))
            refused = await reply.json()
            assert (reply.status, refused["error"]["code"], refused["notified"]) == (409, "already_answered", True)
            assert refused["winner"] == {"by": "discord", "device_id": None, "via": None, "choice": "2", "at": ts(now)}
            await ctx.notifier.step()
    run(go())
    assert [(p["op"], p["tag"], p.get("body"), p.get("level"), p.get("buttons")) for p in posts[1:]] == [
        ("notify", item["tag"], "Not sent: already answered on Discord: 2", "passive", []),
        ("clear", item["tag"], None, None, None)]   # the withdrawal's clear, with no line of the close's own (J261)
    assert launched == [] and ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    assert get_item(ctx.db, item["id"])["state"] == "answered_on_discord"
    assert nonce_states(ctx) == ["used", "void", "void"]


@pytest.mark.parametrize("fault, code, status", [
    ("needs_pane", "needs_pane", 422), ("disabled", "choice_needs_pane", 422), ("paused_path", "router_drift", 503),
    ("host_down", "host_unreachable", 503), ("target_paused", "target_paused", 503), ("rate", "device_rate", 429)])
def test_each_refusal_of_an_answers_checks_is_notified_true_with_its_line(tmp_path, fault, code, status):
    ctx, posts = carded(tmp_path)
    launched = launcher(ctx)
    item, body = card(ctx)
    now = ctx.clock.now()
    if fault == "needs_pane":                                               # each fault is set after the card
        rewritten(ctx, item, marks={**item["marks"], "needs_pane": ANSWER_IN_PANE})
    elif fault == "disabled":
        first, *rest = item["options"]
        rewritten(ctx, item, options=[{**first, "enabled": False, "disabled_reason": "This option needs the terminal."},
                                      *rest])
    elif fault == "paused_path":
        ctx.switches.pause_path("router", "router_drift", now)
    elif fault == "host_down":
        ctx.catalog.set_hosts({"hera": HostState(False, now - 600, None)})
    elif fault == "target_paused":
        for _ in range(limits.REFUSALS):
            ctx.switches.note_refusal(ARES, now)
    else:                                                                   # the iPhone's typed bucket, emptied
        for _ in range(limits.TYPED_BURST):
            ctx.switches.take_typed(ctx.cfg.ha.iphone, False, now)
    assert get_item(ctx.db, item["id"])["display_digest"] == item["display_digest"]   # the card still shows the item
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, press(body, "1"))) == (status, code, True)
            await ctx.notifier.step()
    run(go())
    line = "Not sent: answers paused on hera" if code == "router_drift" else "Not sent"
    assert [(p["tag"], p["body"], p["level"], p["buttons"]) for p in posts[1:]] == [(item["tag"], line, "passive", [])]
    assert launched == [] and ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    left = get_item(ctx.db, item["id"])
    assert (left["state"], left["answer"]) == ("open", None)
    assert [(r["verdict"], r["answer_id"], r["choice"]) for r in ha_answers(ctx)] == [(code, None, "1")]
    assert nonce_states(ctx) == ["used", "void", "void"]                    # spent at H5, the others gone with the line


@pytest.mark.parametrize("replaced_by", ["change", "repage"])
def test_a_late_tap_of_the_card_that_was_replaced_ends_with_the_items_card_and_its_answer_is_taken(tmp_path,
                                                                                                   replaced_by):
    # C7.3's H6 paragraph, in the order that failed (F5 and F9 of the whole-branch review): the fresh card first, a
    # changed item's or a re-page's, and then the tap of the card it replaced, whose nonce is void, not used.
    ctx, posts = carded(tmp_path)
    launched = launcher(ctx)
    item, old = card(ctx)
    if replaced_by == "change":
        rewritten(ctx, item, ask="Both files, or neither?")
        ha_step(ctx)
    else:
        ha_step(ctx, 14400)
        rewritten(ctx, item, marks={**item["marks"], "still_open": True})
        ha_step(ctx)
    fresh = posts[1]                                                        # it stands, with buttons of its own
    assert len(posts) == 2 and press(fresh, "1") != press(old, "1") and nonce_states(ctx) == ["unused"] * 3 + ["void"] * 3
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, press(old, "2"))) == (409, "nonce_invalid", True)
            assert nonce_states(ctx) == ["void"] * 6                        # the line's own voiding: no button works
            await ctx.notifier.step()
            said, again = posts[2:]                                         # the line, and then the item's card
            assert (said["tag"], said["body"], said["level"], said["buttons"]) == (item["tag"], "Not sent", "passive", [])
            assert (again["tag"], again["level"], again["body"]) == (item["tag"], "passive", fresh["body"])
            assert [b["kind"] for b in again["buttons"]] == ["answer"] * 3 + ["open"]
            assert nonce_states(ctx) == ["unused"] * 3 + ["void"] * 6       # with three unused nonces
            assert await code_of(tap(c, press(fresh, "1"))) == (409, "nonce_invalid", True)   # the one before it: void
            await ctx.notifier.step()
            assert [p["body"] for p in posts[4:]] == ["Not sent", fresh["body"]] and launched == []
            reply = await tap(c, press(posts[5], "1"))                      # and the buttons of the card that stands
            assert reply.status == 202                                      # are taken
            await until(lambda: get_item(ctx.db, item["id"])["state"] == "answered", timeout=60)
            await ctx.notifier.step()
    run(go())
    assert len(launched) == 1 and len(posts) == 6                           # answered by its own card: nothing more
    assert get_item(ctx.db, item["id"])["reason"]["text"] == "Answered 1 from the iPhone"
    assert [r["verdict"] for r in ha_answers(ctx)] == ["nonce_invalid", "nonce_invalid", "accepted"]


def asked(ctx):
    """The fixture steward's nix-4 stored blocking, on a production context whose launcher and agent-deck answer
    (`answering`, their calls in `ctx.calls`), and run due as before John's word of 2026-12-03, since when a
    steward's question takes no card (`ha_due_as_before`), so that its card stands, one from before: the item as
    the store then holds it, and the body that was posted for it."""
    ctx.calls = []
    ctx.run = answering(ctx.calls)
    item = nix_4()
    item["blocking"] = {**item["blocking"], "value": True}
    item["stream"] = stream_of(item)
    with txn(ctx.db):
        put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)
    ha_due_as_before(ctx)
    return get_item(ctx.db, STQ), ctx.posts[-1]


@pytest.mark.parametrize("copy_approved", [True, False])  # a copy approved or none: the gateway types it (CC-271)
def test_a_stewards_question_takes_its_letter_and_is_applied_from_the_stewards_line(tmp_path, copy_approved):
    ctx, posts = carded(tmp_path, env="prod")                               # its stewards: the fixture conductor's
    if not copy_approved:
        with txn(ctx.db):
            ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    item, body = asked(ctx)
    assert [b["id"].split(":")[2] for b in body["buttons"] if b["kind"] == "answer"] == ["A", "B"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, press(body, "A"))
            assert reply.status == 202
            answer_id = (await reply.json())["answer_id"]
            await until(lambda: answers_row(ctx, answer_id)["state"] == "sent", timeout=60)
            await ctx.notifier.step()
            return answer_id
    answer_id = run(go())
    assert sends(ctx.calls) == ["nix-4 A"]                                  # the conductor route's send: no condition
    sent = get_item(ctx.db, STQ)
    # amended for the ruling of 2026-12-02 on J99: delivered, the item is answered, `Sent to <steward>`
    assert (sent["state"], sent["answer"]["receipt"]["state"], sent["answer"]["receipt"]["text"]) == (
        "answered", "sent", "Sent to nix-steward")
    assert (sent["answer"]["by"], sent["answer"]["device_id"], sent["answer"]["via"], sent["answer"]["path"],
            sent["answer"]["choice"], sent["answer"]["condition"]) == ("ha", None, "iphone", "notification", "A", None)
    assert len(posts) == 1                                                  # closed by its own card: no line is posted
    assert [(r["device_id"], r["answer_id"], r["state"], "signature" in r) for r in records(ctx, "steward-answer")] == [
        ("ha", answer_id, "sent", False)]                                   # no device signed it
    (send_row,) = ctx.db.execute("SELECT device_id, op, item_id, hold_id, state FROM conductor_sends").fetchall()
    assert tuple(send_row) == ("ha", "answer", STQ, None, "sent")
    # then the steward's DECISIONS.md line for the letter: the engine's settle applies the answer
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T222100Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n")
    engine, heard = heard_by(ctx)
    done = tick(ctx, engine, ctx.clock.now() + 60)
    assert (done["state"], done["reason"]["text"], done["answer"]["receipt"]["text"], done["answer"]["decision"]) == (
        "answered", "Answered A from the iPhone", "Sent to nix-steward, recorded as D-4", "D-4")
    assert answers_row(ctx, answer_id)["state"] == "applied" and heard == []    # answered at its delivery
    ha_step(ctx)
    assert len(posts) == 1 and nonce_states(ctx) == ["used", "void"]        # closed by its own card: nothing more


def test_an_item_that_changes_while_the_evidence_is_read_is_refused(tmp_path):
    ctx, posts = carded(tmp_path, env="prod")
    item, body = asked(ctx)
    read = ctx.sources.stewards

    async def changing():                                                   # a new line, while its files are read
        files = await read()
        rewritten(ctx, item, ask="pin nixpkgs to 25.05")
        return files

    ctx.sources.stewards = changing
    for _ in range(limits.STRIKES - 1):                                     # one more mismatch would trip the breaker
        ctx.switches.note_digest_mismatch(ctx.clock.now())
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, press(body, "A"))) == (409, "item_changed", True)
            await ctx.notifier.step()
    run(go())
    assert ctx.calls == []                                                  # nothing is typed, no launcher called
    # Its line, and no fresh card after it: nothing of a steward's is posted anew since John's word of 2026-12-03
    # (`policy.card_item`). An ordinary item's fresh card follows its line as before (`test_ha_intake`).
    (line,) = posts[1:]
    assert (line["tag"], line["body"], line["level"], line["buttons"]) == (
        item["tag"], "Not sent: the question changed", "passive", [])
    assert get_item(ctx.db, item["id"])["ask"].startswith("pin nixpkgs to 25.05") and ctx.notifier.sender.queued() == []
    assert ctx.switches.breaker()["tripped"] is False                       # it counts nothing toward the breaker
    left = get_item(ctx.db, STQ)
    assert (left["state"], left["answer"]) == ("open", None)
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    assert [r["verdict"] for r in ha_answers(ctx)] == ["item_changed"]


def test_an_answer_to_an_item_that_no_executor_carries_is_not_answerable(tmp_path):
    # a poll of an owner with no executor, as a missed menu's item would be: the card's checks pass, and nothing can
    # carry it. (A `page:` item has no answer button at all: C8.15.)
    ctx, posts = carded(tmp_path)
    launched = launcher(ctx)
    item, body = card(ctx, item_id="menu:1a2b3c4d-1794000600")
    iphone = ctx.cfg.ha.iphone
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, press(body, "1"))) == (422, "not_answerable", True)
            await ctx.notifier.step()
    run(go())
    assert [(p["tag"], p["body"], p["buttons"]) for p in posts[1:]] == [(item["tag"], "Not sent", [])]
    left = get_item(ctx.db, item["id"])
    assert launched == [] and (left["state"], left["answer"]) == ("open", None)
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    assert iphone not in ctx.switches._typed                                # refused before the rate: no token spent
    assert [(r["verdict"], r["answer_id"]) for r in ha_answers(ctx)] == [("not_answerable", None)]


def test_an_item_that_is_gone_once_the_evidence_is_read_is_not_found(tmp_path):
    ctx, posts = carded(tmp_path, env="prod")
    item, body = asked(ctx)
    read = ctx.sources.stewards

    async def vanishing():                                                  # the item goes while its files are read
        files = await read()
        with txn(ctx.db):
            ctx.db.execute("DELETE FROM items WHERE id = ?", (item["id"],))
        return files

    ctx.sources.stewards = vanishing
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, press(body, "A"))) == (404, "not_found", True)
            await ctx.notifier.step()
    run(go())
    assert ctx.calls == [] and ctx.ha_tasks == {}                      # nothing is typed, and no task made
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    assert [(r["verdict"], r["answer_id"]) for r in ha_answers(ctx)] == [("not_found", None)]


# Beyond the brief: an answer whose item left `sending` before its task began, and one whose executor fails, which
# is settled within the run by what the failure left (F7 of the whole-branch review).

def test_an_answer_whose_item_closed_before_its_task_began_is_sent_nothing_and_says_not_sent(tmp_path):
    ctx, posts = carded(tmp_path)
    launched = launcher(ctx)
    item, _ = card(ctx)
    now = ctx.clock.now()
    answer_id = ha_answer_row(ctx, item, "accepted")                        # as the acceptance leaves the two
    moved(ctx, item, "sending")
    rewritten(ctx, item, **close(get_item(ctx.db, item["id"]), "answered_on_discord", "answered_on_discord", now,
                                 ctx.cfg.tz))                               # Discord's answer, seen by the engine first
    ctx.clock.t += 1                                                        # and the task begins a moment later
    write = {"answer_id": answer_id, "device_id": "ha", "path": "iphone", "choice": "1", "condition": None,
             "given_at": ts(now), "outbox": False, "hold_id": None, "signature": None}
    run(ha._dispatch(ctx, item["id"], write))
    not_sent = {"state": "refused", "code": "not_sent", "text": "Not sent", "at": ts(now + 1)}
    left = get_item(ctx.db, item["id"])
    assert launched == [] and (left["state"], left["answer"]["receipt"]) == ("answered_on_discord", not_sent)
    assert (answers_row(ctx, answer_id)["state"], answers_row(ctx, answer_id)["receipt"]) == ("refused", not_sent)
    ha_step(ctx)
    # The close said by no line (J261): the refusal is the task's, stamped after the close, and not the close's own
    # (`policy.left_unsent`); the answer's outcome is said by its own line, as it always was.
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [("clear", None), ("notify", "Not sent")]
    # a receipt that the item's close gave the answer meanwhile is left as it stands
    again, _ = card(ctx, item_id="qna:0000000000a2")
    answer_id = ha_answer_row(ctx, again, "refused", "Not sent: item changed")
    rewritten(ctx, again, **close(get_item(ctx.db, again["id"]), "resolved_elsewhere", "question_gone", now,
                                  ctx.cfg.tz))
    run(ha._dispatch(ctx, again["id"], {**write, "answer_id": answer_id}))
    assert launched == [] and answers_row(ctx, answer_id)["receipt"]["text"] == "Not sent: item changed"
    assert get_item(ctx.db, again["id"])["answer"]["receipt"]["text"] == "Not sent: item changed"


def dispatch_failures(caplog, event="ha.dispatch_failed"):
    """The log's lines of `event`, each without its time."""
    lines = [json.loads(record.getMessage()) for record in caplog.records if f'"{event}"' in record.getMessage()]
    return [{key: line[key] for key in line if key != "at"} for line in lines]


async def tapped(ctx, c, button):
    """A tap of `button`, accepted: the `answer_id`, once the task that the acceptance made has ended."""
    reply = await tap(c, button)
    assert reply.status == 202
    answer_id = (await reply.json())["answer_id"]
    await until(lambda: not ctx.ha_tasks, timeout=60)
    return answer_id


def test_an_executors_failure_before_anything_was_typed_is_settled_not_sent_within_the_run(tmp_path, monkeypatch,
                                                                                           caplog):
    # F7 of the whole-branch review: nothing but a restart settled it, and the item stayed `sending`, out of the
    # stream, with no word on the phone.
    ctx, posts = carded(tmp_path)
    item, body = card(ctx)

    async def failing(ctx, item, write):
        raise ConnectionError("lost while sending 1")

    monkeypatch.setitem(writes._EXECUTORS, "qna", failing)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await tapped(ctx, c, press(body, "1"))
    with caplog.at_level("INFO", logger="agent_inbox"):
        answer_id = run(go())
    assert dispatch_failures(caplog) == [
        {"event": "ha.dispatch_failed", "target": item["id"], "answer": answer_id, "error": "connectionerror"}]
    assert "lost while sending" not in caplog.text
    left = get_item(ctx.db, item["id"])                                     # no call of R1 was recorded: no key pressed
    assert (left["state"], left["stream"], left["answer"]["receipt"]["text"]) == ("refused", "blocking", "Not sent")
    row = answers_row(ctx, answer_id)
    assert (row["state"], row["receipt"]) == ("refused", left["answer"]["receipt"])   # the row left `sending` too
    assert records(ctx, "router-call") == [] and ctx.ha_unsettled == {}
    ha_step(ctx)
    assert [(p["tag"], p["body"], p["level"], p["buttons"]) for p in posts[1:]] == [
        (item["tag"], "Not sent", "passive", [])]                           # and John is told, under the tag
    assert answers_row(ctx, answer_id)["payload"]["lined"] == "receipt"


def test_an_executors_failure_while_r1_was_called_is_settled_uncertain_within_the_run(tmp_path, caplog):
    ctx, posts = carded(tmp_path)
    item, body = card(ctx)

    async def lost(argv, *, stdin=None, timeout, env=None):                 # the launcher's call fails in the gateway
        raise OSError("the launcher's pipe broke")

    ctx.run = lost
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await tapped(ctx, c, press(body, "1"))
    with caplog.at_level("INFO", logger="agent_inbox"):
        answer_id = run(go())
    assert [line["error"] for line in dispatch_failures(caplog)] == ["oserror"]
    # R1's call began and was never heard: whether a key was pressed cannot be known
    assert [(r["device_id"], r["answer_id"], r["status"], r["reason"]) for r in records(ctx, "router-call")] == [
        ("ha", answer_id, "calling", None), ("ha", answer_id, "error", "cut_off")]
    left = get_item(ctx.db, item["id"])
    assert (left["state"], left["stream"], left["answer"]["receipt"]["text"]) == (
        "uncertain", "blocking", "Uncertain: check the session")
    assert answers_row(ctx, answer_id)["state"] == "uncertain" and router._CALLS == {}
    ha_step(ctx)
    assert [(p["tag"], p["body"], p["buttons"]) for p in posts[1:]] == [
        (item["tag"], "Uncertain: check the session", [])]


def test_a_settle_that_fails_too_is_kept_and_made_again_at_the_next_look(tmp_path, monkeypatch, caplog):
    ctx, posts = carded(tmp_path)
    item, body = card(ctx)
    settle, tries = router.settle_cut_off, []

    async def failing(ctx, item, write):
        raise ConnectionError("lost")

    async def locked_once(ctx, item, now):                                  # the store that failed the executor fails
        tries.append(now)                                                   # its settle too, the first time
        if len(tries) == 1:
            raise sqlite3.OperationalError("database is locked")
        return await settle(ctx, item, now)

    monkeypatch.setitem(writes._EXECUTORS, "qna", failing)
    monkeypatch.setattr(router, "settle_cut_off", locked_once)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await tapped(ctx, c, press(body, "1"))
    with caplog.at_level("INFO", logger="agent_inbox"):
        answer_id = run(go())
    assert dispatch_failures(caplog, "ha.settle_failed") == [
        {"event": "ha.settle_failed", "target": item["id"], "answer": answer_id, "error": "operationalerror"}]
    assert get_item(ctx.db, item["id"])["state"] == "sending" and ctx.ha_unsettled == {answer_id: item["id"]}
    head = head_seq(ctx.db)
    assert run(ha.settle_left(ctx)) == 1 and ctx.ha_unsettled == {} and len(tries) == 2
    left = get_item(ctx.db, item["id"])
    assert (left["state"], left["stream"], left["answer"]["receipt"]["text"]) == ("refused", "blocking", "Not sent")
    assert answers_row(ctx, answer_id)["state"] == "refused" and head_seq(ctx.db) > head
    assert run(ha.settle_left(ctx)) == 0 and len(tries) == 2                # settled: nothing is looked at again


# The parked finding of Task 11b: an accepted answer whose task never made its first write, the row still `accepted`
# on an item `sending`. Nothing was handed to an executor, so nothing was typed: it is refused `Not sent`, and the
# item takes an answer again, at the next look and at the start.

def never_begun(ctx, item):
    """`item` as the acceptance of an answer from its card leaves it and its row, with no task: `sending`, out of
    the stream, the receipt `accepted` on both. The answer's id."""
    answer_id = ha_answer_row(ctx, item, "accepted")
    moved(ctx, item, "sending")
    assert answers_row(ctx, answer_id)["state"] == "accepted"
    return answer_id


def stq_asked(tmp_path):
    """A production context with the fixture steward's nix-4 stored blocking and its card standing (`asked`)."""
    ctx, posts = carded(tmp_path, env="prod")
    item, _ = asked(ctx)
    return ctx, posts, item


def qna_asked(tmp_path):
    ctx, posts = carded(tmp_path)
    item, _ = card(ctx)
    return ctx, posts, item


@pytest.mark.parametrize("asking", [stq_asked, qna_asked])
def test_an_accepted_answer_whose_task_never_began_is_refused_not_sent_at_the_next_look(tmp_path, asking):
    ctx, posts, item = asking(tmp_path)
    answer_id = never_begun(ctx, item)
    async def go():
        waiting = asyncio.get_running_loop().create_future()                # its task is still to begin: its own
        ctx.ha_tasks[answer_id] = waiting
        assert await ha.settle_left(ctx) == 0 and get_item(ctx.db, item["id"])["state"] == "sending"
        waiting.cancel()                                                    # ended, though still named: no one's
        assert await ha.settle_left(ctx) == 1
        del ctx.ha_tasks[answer_id]
        assert await ha.settle_left(ctx) == 0                               # once
    run(go())
    left = get_item(ctx.db, item["id"])
    assert (left["state"], left["stream"], left["reason"]["code"]) == ("refused", "blocking", "refused")
    assert (left["answer"]["answer_id"], left["answer"]["receipt"]["state"], left["answer"]["receipt"]["code"],
            left["answer"]["receipt"]["text"]) == (answer_id, "refused", "not_sent", "Not sent")
    row = answers_row(ctx, answer_id)
    assert (row["state"], row["receipt"]) == ("refused", left["answer"]["receipt"])
    ha_step(ctx)
    assert [(p["tag"], p["body"], p["buttons"]) for p in posts[1:]] == [(item["tag"], "Not sent", [])]
    assert getattr(ctx, "calls", []) == []                                  # nothing was typed for it


def test_the_look_refuses_each_whose_task_is_gone_and_leaves_a_live_ones_and_a_settled_one(tmp_path):
    ctx, posts = carded(tmp_path)
    items = [card(ctx, item_id=f"qna:0000000000a{n}")[0] for n in (1, 2, 3, 4)]
    gone, live = never_begun(ctx, items[0]), never_begun(ctx, items[1])
    settled = ha_answer_row(ctx, items[2], "refused", "Not sent: item changed")   # its receipt given, its item open
    closed = never_begun(ctx, items[3])                                     # and one whose item closed meanwhile, on
    rewritten(ctx, items[3], **close(get_item(ctx.db, items[3]["id"]), "answered_on_discord", "answered_on_discord",
                                     ctx.clock.now(), ctx.cfg.tz))          # the engine's own evidence
    async def go():
        ctx.ha_tasks[live] = asyncio.get_running_loop().create_future()
        try:
            return await ha.settle_left(ctx)
        finally:
            ctx.ha_tasks.pop(live).cancel()
    assert run(go()) == 2
    assert [get_item(ctx.db, item["id"])["state"] for item in items] == [
        "refused", "sending", "open", "answered_on_discord"]
    assert [answers_row(ctx, a)["state"] for a in (gone, live, settled, closed)] == [
        "refused", "accepted", "refused", "refused"]
    assert answers_row(ctx, settled)["receipt"]["text"] == "Not sent: item changed"
    late = get_item(ctx.db, items[3]["id"])["answer"]["receipt"]            # as its task would have left it
    assert (late["text"], answers_row(ctx, closed)["receipt"]) == ("Not sent", late)


@pytest.mark.parametrize("asking", [stq_asked, qna_asked])
def test_the_start_refuses_an_accepted_answer_that_a_stop_left_before_its_first_write(tmp_path, asking):
    ctx, posts, item = asking(tmp_path)
    answer_id = never_begun(ctx, item)
    if asking is qna_asked:
        ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    report = run(server.startup(ctx))
    left = get_item(ctx.db, item["id"])
    assert (left["state"], left["stream"], left["answer"]["receipt"]["text"]) == ("refused", "blocking", "Not sent")
    assert answers_row(ctx, answer_id)["state"] == "refused" and report["sends_settled"] == 1
    ha_step(ctx)
    assert [(p["tag"], p["body"]) for p in posts[1:]] == [(item["tag"], "Not sent")]


@pytest.mark.parametrize("asking, key", [(stq_asked, "A"), (qna_asked, "1")])
def test_a_first_write_that_fails_is_settled_not_sent_at_once_and_no_executor_is_called(tmp_path, monkeypatch, caplog,
                                                                                        asking, key):
    ctx, posts, item = asking(tmp_path)
    launched = launcher(ctx) if asking is qna_asked else ctx.calls
    body = posts[-1]
    sending = writes._sending_receipt

    def locked(write, now, tz):                                             # the task's first transaction fails
        monkeypatch.setattr(writes, "_sending_receipt", sending)
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(writes, "_sending_receipt", locked)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await tapped(ctx, c, press(body, key))
    with caplog.at_level("INFO", logger="agent_inbox"):
        answer_id = run(go())
    assert [line["error"] for line in dispatch_failures(caplog)] == ["operationalerror"]
    assert dispatch_failures(caplog, "ha.unsent") == [{"event": "ha.unsent", "target": item["id"], "answer": answer_id}]
    left = get_item(ctx.db, item["id"])                                     # with no look, and no tick of the engine
    assert launched == [] and (left["state"], left["stream"], left["answer"]["receipt"]["text"]) == (
        "refused", "blocking", "Not sent")
    assert answers_row(ctx, answer_id)["state"] == "refused" and ctx.ha_unsettled == {}


def test_a_stewards_executor_that_fails_leaves_its_answer_to_the_ticks_settle_from_its_sends_row(tmp_path, monkeypatch):
    ctx, posts, item = stq_asked(tmp_path)

    async def failing(ctx, item, write):
        raise ConnectionError("lost while sending A")

    monkeypatch.setitem(writes._EXECUTORS, "stq", failing)
    async def go():
        async with client_for(build_app(ctx)) as c:
            answer_id = await tapped(ctx, c, press(posts[-1], "A"))
            assert await ha.settle_left(ctx) == 0                           # not the intake's: its owner's own
            return answer_id
    answer_id = run(go())
    assert (get_item(ctx.db, STQ)["state"], answers_row(ctx, answer_id)["state"]) == ("sending", "sending")
    engine, heard = heard_by(ctx)
    left = tick(ctx, engine, ctx.clock.now() + 5)                           # the engine's next tick: no send was made
    assert (left["state"], left["stream"], left["answer"]["receipt"]["text"]) == ("refused", "blocking", "Not sent")
    assert answers_row(ctx, answer_id)["state"] == "refused" and sends(ctx.calls) == [] and heard == [(STQ, None)]
    assert [(r["device_id"], r["answer_id"], r["state"], r["code"]) for r in records(ctx, "steward-answer")] == [
        ("ha", answer_id, "refused", "cut_off")]


def test_the_intakes_loop_looks_every_period_until_the_stop_and_a_look_that_fails_is_logged(tmp_path, monkeypatch,
                                                                                            caplog):
    ctx, posts, item = qna_asked(tmp_path)
    answer_id = never_begun(ctx, item)
    unsent, looks = ha.settle_unsent, []

    def locked_once(ctx, now):
        looks.append(now)
        if len(looks) == 1:
            raise sqlite3.OperationalError("database is locked")
        return unsent(ctx, now)

    monkeypatch.setattr(ha, "settle_unsent", locked_once)
    monkeypatch.setattr(ha, "LOOK_S", 0.05)
    async def go():
        stop = asyncio.Event()
        looking = asyncio.create_task(ha.run(ctx, stop))
        await asyncio.sleep(0)
        assert looks == []                                                  # the first look a period after it began
        await until(lambda: get_item(ctx.db, item["id"])["state"] == "refused", timeout=30)
        stop.set()
        async with asyncio.timeout(5):                                      # the stop ends the wait at once
            await looking
        return len(looks)
    with caplog.at_level("INFO", logger="agent_inbox"):
        seen = run(go())
    assert seen >= 2 and len(looks) == seen                                 # and no look after the stop
    assert dispatch_failures(caplog, "ha.look_failed") == [{"event": "ha.look_failed", "error": "operationalerror"}]
    assert answers_row(ctx, answer_id)["state"] == "refused"


# A reply from a card (C7.3's `reply`): its checks, a message's to the chat, its acceptance, John's message stored
# `sending` at once, and its task, which carries the message by the chat's route.

REPLY = "do the second one"  # what John typed under the card's Reply button


def chat_card(tmp_path, session=ARES, route="conductor", binding=None):
    """`carded`, with a blocking chat of `session` by `route` with `binding` run due, so that its card stands: the
    context, its posts, the chat as stored and the card's buttons, each by its kind. The chat is stored as the
    catalog's row of its session has it (`follow_catalog`), a steward's naming its steward, so that a call's own
    reading of the chat moves nothing of it and the card that stands is the chat's. A steward's own chat takes no
    card since John's word of 2026-12-03, so its card is one from before (`ha_due_as_before`)."""
    ctx, posts = carded(tmp_path)
    chat = follow_catalog(ctx, blocking_chat(ctx, session, route, binding), ctx.clock.now())
    (ha_due_as_before if said(chat) else ha_due)(ctx)
    return ctx, posts, chat, {button["kind"]: button for button in posts[-1]["buttons"]}


async def replied(c, button, *, ctx, **over):
    """A tap of the Reply `button` with REPLY as its text and `over` over the body, accepted: the `answer_id`, once
    the reply's task, which the acceptance made and `ctx` keeps, has ended."""
    reply = await tap(c, button["id"], reply_text=REPLY, **over)
    assert (reply.status, (await reply.json())["status"], (await reply.json())["notified"]) == (202, "accepted", False)
    await until(lambda: not ctx.ha_tasks, timeout=60)
    return (await reply.json())["answer_id"]


def test_a_reply_is_johns_message_in_the_chat_by_the_direct_route(tmp_path):
    ctx, posts, chat, buttons = chat_card(tmp_path)
    assert list(buttons) == ["later", "reply", "done", "open"] and buttons["reply"]["auth"] is True
    nonce, calls, head = buttons["reply"]["id"][-22:], [], head_seq(ctx.db)
    ctx.run = answering(calls, identity={**IDENTITY, "session": ARES})
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)
    answer_id = run(go())
    message = stored_message(ctx.db, turn_key(f"app:ha:iphone:{answer_id}"))
    assert {**message, "seq": None, "rev": None, "delivery": None} == {     # John's message, every key of C2.2's
        "chat_id": chat["id"], "message_id": answer_id, "seq": None, "rev": None, "from": "john", "via": "ha",
        "device_id": None, "at": ts(ctx.clock.now()), "text": REPLY, "format": "plain", "ask": None, "binding": None,
        "divider": None, "after_other_input": False, "delivery": None, "withheld": False}
    assert sends(calls) == [REPLY]                                          # the direct route typed exactly that
    assert ctx.switches._typed[ctx.cfg.ha.iphone]._level == (limits.TYPED_BURST - 1) * limits.MS_PER_MINUTE
    assert delivered(ctx, answer_id) == ("sent", "Sent; no reply matched yet")
    # the message as its acceptance announced it, `sending` at once, before its route had it
    first = next(e["data"] for e in events_after(ctx.db, head, 10) if e["type"] == "message")
    assert (first["message_id"], first["from"], first["via"], first["delivery"]["state"],
            first["delivery"]["line"]) == (answer_id, "john", "ha", "sending", "Sending")
    row = ctx.db.execute("SELECT * FROM answers WHERE device_id = 'ha'").fetchone()
    assert (row["answer_id"], row["op"], row["target"], row["state"], row["hold_id"], row["signature"]) == (
        answer_id, "message", chat["id"], "sent", None, None)
    assert row["binding_sha256"] == writes.binding_sha256("ha", chat["id"], "reply", nonces.hash_of(nonce))
    assert json.loads(row["payload"]) == {"route": "conductor", "via": "iphone", "nonce_sha256": nonces.hash_of(nonce),
                                          "ha_user_id": "devuser"}
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0   # the reply is not held
    assert [(r["verdict"], r["device_id"], r["answer_id"], r["iphone"], r["tag"], r["choice"], r["via"],
             r["ha_user_id"], r["nonce_sha256"]) for r in ha_answers(ctx)] == [
        ("accepted", "ha", answer_id, ctx.cfg.ha.iphone, chat["tag"], "reply", "iphone", "devuser",
         nonces.hash_of(nonce))]
    (sent,) = ctx.db.execute("SELECT device_id, message_id, op, state FROM conductor_sends").fetchall()
    assert tuple(sent) == ("ha", answer_id, "message", "sent")
    ha_step(ctx)
    assert len(posts) == 1                                                  # sent: no line
    assert answers_row(ctx, answer_id)["payload"]["lined"] == "none"
    # a reply closes nothing: the chat is still in the stream, and its card's Done for now still works
    assert get_item(ctx.db, chat["id"])["stream"] == "blocking"
    assert [r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces WHERE kind = 'done'")] == ["unused"]
    assert nonce_states(ctx) == ["unused", "used"]
    for _ in range(3):
        ha_step(ctx, 60)
    assert len(posts) == 1
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, chat["id"]), "done_for_now", "done_for_now", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)
    ha_step(ctx)
    assert len(posts) == 1                                                  # closed by its own reply: nothing more
    assert nonce_states(ctx) == ["used", "void"]
    assert nonce not in "\n".join(ctx.db.iterdump())                        # the nonce itself is kept nowhere


def test_a_reply_by_the_discussion_route_submits_app_ha_as_its_event(tmp_path):
    ctx, posts, chat, buttons = chat_card(tmp_path, route="discussion", binding=DISC)
    submitted = submitting(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)
    answer_id = run(go())
    assert submitted == [{"discussion_id": DISC, "body": REPLY, "event_id": f"app:ha:iphone:{answer_id}"}]
    message = stored_message(ctx.db, turn_key(f"app:ha:iphone:{answer_id}"))
    assert (message["from"], message["via"], message["device_id"], message["binding"], message["text"]) == (
        "john", "ha", None, DISC, REPLY)
    assert delivered(ctx, answer_id) == ("saved", "Saved")
    row = answers_row(ctx, answer_id)
    assert (row["state"], row["payload"]["route"], row["payload"]["via"]) == ("saved", "discussion", "iphone")
    assert [(r["device_id"], r["message_id"], r["status"]) for r in records(ctx, "discussion-call")] == [
        ("ha", answer_id, "calling"), ("ha", answer_id, "saved")]
    assert discussion._SUBMITTING == set()


def submitting(ctx):
    """Make the context's runner R2 as a copy that saves every turn it is given, and return the list of what it was
    given, each call's stdin decoded (C8.4)."""
    submitted = []

    async def r2(argv, *, stdin=None, timeout, env=None):
        sent = json.loads(stdin)
        submitted.append(sent)
        saved = {"status": "saved", "reason": None, "state": "received", "event_id": sent["event_id"],
                 "discussion_id": sent["discussion_id"]}
        return await fake_runner({"discussion-submit": saved}, [])(argv, stdin=stdin, timeout=timeout, env=env)

    ctx.run = r2
    return submitted


ASK = "Which of the two shall I take?"  # the ask of `blocking_chat`'s item, which the card's notification showed
PAGE = "prose:" + "a" * 64  # a prose question's page, as a declared question's response is: none of the director's


def chat_says(ctx, chat, key, binding, ask):
    """An agent's message of `chat` stored under `key` a minute before the tap, asking `ask`."""
    at = ctx.clock.now() - 60
    stored = blank_message(chat["id"], None, "agent", ts(at))
    stored.update(text="words", binding=binding, ask=ask)
    with txn(ctx.db):
        put_message(ctx.db, stored, at, key, False)


@pytest.mark.parametrize("key,binding,ask,shown,kind", [
    (f"disc:{DISC}", DISC, ASK, f"opening:{DISC}", "own_discussion"),
    (PAGE, None, ASK, "other", "not_directors"),                             # the page that the notification showed
    (PAGE, None, "Shall I also rebuild the index?", "other", "not_newest"),  # a page whose ask the item does not carry
])
def test_a_reply_from_a_notification_captures_the_gateways_own_newest_agent_message(tmp_path, key, binding, ask, shown,
                                                                                    kind):
    # Ruling 3 (C7.3): a notification names no message, so the acceptance captures the chat's own newest agent message.
    # Of a message that the director does not hold it keeps the direct route's kind only where the item's ask, to
    # which the nonce is bound, is that message's (S7 of phase 2E's whole-branch review).
    ctx, posts, chat, buttons = chat_card(tmp_path, route="discussion", binding=DISC)
    submitted = submitting(ctx)
    chat_says(ctx, chat, key, binding, ask)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)
    answer_id = run(go())
    got = answers_row(ctx, answer_id)["payload"]
    assert (got["route"], got["shown"], got["shown_kind"]) == ("discussion", shown, kind)
    assert "handed_over" not in got                                          # the copy here carries no marker: kept, unsent
    assert submitted == [{"discussion_id": DISC, "body": REPLY, "event_id": f"app:ha:iphone:{answer_id}"}]


def test_a_reply_from_a_notification_under_a_message_the_director_does_not_hold_goes_by_the_direct_route(tmp_path):
    # John's decision of 2026-11-15 (C7.3, C3.4): judged at its own acceptance as the app's message is. The chat's
    # newest agent message is a page that the director does not hold, and its ask is the one that the notification
    # showed: John's words are typed at the session's prompt, under the pseudo device, and nothing is submitted.
    ctx, posts, chat, buttons = chat_card(tmp_path, route="discussion", binding=DISC)
    set_capabilities(ctx, Capabilities(r1=True, r2=True, handover=True))
    chat_says(ctx, chat, PAGE, None, ASK)
    calls = []
    ctx.run = answering(calls, identity={**IDENTITY, "session": ARES})
    ctx.sources = FakeSources(now=ctx.clock.now(), discussions=([], []))    # the director's store: no turn unsettled
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)
    answer_id = run(go())
    got = answers_row(ctx, answer_id)["payload"]
    assert (got["route"], got["shown"], got["shown_kind"]) == ("conductor", "other", "not_directors")
    message = stored_message(ctx.db, turn_key(f"app:ha:iphone:{answer_id}"))
    assert (message["via"], message["binding"], message["text"]) == ("ha", None, REPLY)
    assert sends(calls) == [REPLY] and delivered(ctx, answer_id) == ("sent", "Sent; no reply matched yet")
    assert records(ctx, "discussion-call") == []
    (sent,) = ctx.db.execute("SELECT device_id, message_id, op, state FROM conductor_sends").fetchall()
    assert tuple(sent) == ("ha", answer_id, "message", "sent")


@pytest.mark.parametrize("key,binding,ask,shown,kind", [
    (PAGE, None, "Shall I also rebuild the index?", "other", "not_newest"),  # not what the notification showed
    (f"later:{DISC}:0123", DISC, ASK, "other", "unnamed"),                   # a director's key out of form
    (None, None, None, "other", "none"),                                     # a chat that holds no agent message
    (PAGE, None, None, "other", "not_newest"),                               # neither it nor the item asks anything
])
def test_a_reply_from_a_notification_that_is_no_positive_match_is_handed_over_as_other(tmp_path, key, binding, ask,
                                                                                       shown, kind):
    # ... and everything else that is `other` keeps the built path: submitted with `other`, for the director to hold.
    ctx, posts, chat, buttons = chat_card(tmp_path, route="discussion", binding=DISC)
    set_capabilities(ctx, Capabilities(r1=True, r2=True, handover=True))
    submitted = submitting(ctx)
    if key is not None:
        chat_says(ctx, chat, key, binding, ask)
    if key is not None and ask is None:
        # R5 of the fix wave's return: two asks that are both null are no match, since nothing then says that the
        # notification showed that message. The composer gives a chat that asks nothing no Reply button (C7.2), so
        # the case is reached here by taking the item's ask from under its card, whose digest is left standing.
        with txn(ctx.db):
            ctx.db.execute("UPDATE items SET data = json_set(data, '$.ask', json('null')) WHERE id = ?", (chat["id"],))
        assert get_item(ctx.db, chat["id"])["ask"] is None
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)
    answer_id = run(go())
    got = answers_row(ctx, answer_id)["payload"]
    assert (got["route"], got["shown"], got["shown_kind"], got["handed_over"]) == ("discussion", shown, kind, True)
    assert submitted == [{"discussion_id": DISC, "body": REPLY, "event_id": f"app:ha:iphone:{answer_id}",
                          "shown": "other"}]
    assert stored_message(ctx.db, turn_key(f"app:ha:iphone:{answer_id}"))["binding"] == DISC


def not_sent(tmp_path, session, text, refusal, fault=None, line="Not sent"):
    """A tap of the Reply button of a blocking chat of `session`, by the direct route, with `text`, after `fault`,
    given the context, has been set: refused with `refusal`, its status and its code, and `notified` true; its
    `line` under the tag, with no button; and nothing typed, stored or bound, and no token spent."""
    ctx, posts, chat, buttons = chat_card(tmp_path, session)
    calls = []
    ctx.run = answering(calls)
    if fault is not None:
        fault(ctx)
    assert get_item(ctx.db, chat["id"])["display_digest"] == chat["display_digest"]   # the card still shows the chat
    levels = {device: bucket._level for device, bucket in ctx.switches._typed.items()}
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, buttons["reply"]["id"], reply_text=text)) == (*refusal, True)
            await ctx.notifier.step()
    run(go())
    assert [(p["tag"], p["body"], p["level"], p["buttons"]) for p in posts[1:]] == [(chat["tag"], line, "passive", [])]
    assert calls == [] and ctx.ha_tasks == {}                               # nothing typed, and no task made
    assert get_messages(ctx.db, chat["id"], None, 10)[0] == []
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    # a refused reply spends no token
    assert {device: bucket._level for device, bucket in ctx.switches._typed.items()} == levels
    assert [(r["verdict"], r["answer_id"], r["choice"]) for r in ha_answers(ctx)] == [(refusal[1], None, "reply")]
    assert nonce_states(ctx) == ["used", "void"]                            # spent at H5; Done's gone with the line


@pytest.mark.parametrize("text, code", [(None, "empty_text"), ("  ", "empty_text"), ("x" * 4001, "text_too_long"),
                                        ("/clear", "confirm_command"), ("!ls", "confirm_command")])
def test_a_reply_the_app_would_have_to_confirm_is_never_sent_from_a_notification(tmp_path, text, code):
    not_sent(tmp_path, ARES, text, (422, code))


@pytest.mark.parametrize("text, code", [("dev-4 A", "use_answer_bar"), ("pause", "confirm_control")])
def test_a_reply_in_a_stewards_grammar_is_never_sent_from_a_notification(tmp_path, text, code):
    not_sent(tmp_path, NIX, text, (422, code))                              # the steward's own session's chat


# Beyond the brief: the Watch's via in the turn's event and its source key; the chat's other checks, each with its
# line, the iPhone's rate last; an item that is no chat; and a route's failure, after which the message is settled
# within the run, by the direct route's own settle at once and by the tick's for the discussion route.

def test_a_reply_from_the_watch_is_stored_and_submitted_under_its_via(tmp_path):
    ctx, posts, chat, buttons = chat_card(tmp_path, route="discussion", binding=DISC)
    submitted = submitting(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx, source_device_id="dev-watch")
    answer_id = run(go())
    assert [turn["event_id"] for turn in submitted] == [f"app:ha:watch:{answer_id}"]
    message = stored_message(ctx.db, turn_key(f"app:ha:watch:{answer_id}"))   # the one copy, under its turn's key
    assert (message["via"], message["device_id"], message["delivery"]["state"]) == ("ha", None, "saved")
    assert event_of(ctx.db, message) == f"app:ha:watch:{answer_id}"         # read again from what its row keeps
    assert len(get_messages(ctx.db, chat["id"], None, 10)[0]) == 1
    assert answers_row(ctx, answer_id)["payload"]["via"] == "watch"
    assert [r["via"] for r in ha_answers(ctx)] == ["watch"]


def _killed(ctx):
    ctx.cfg.kill_switch_path.touch()


def _host_down(ctx):
    ctx.catalog.set_hosts({"hera": HostState(False, ctx.clock.now() - 600, None)})


def _rate_spent(ctx):
    for _ in range(limits.TYPED_BURST):
        ctx.switches.take_typed(ctx.cfg.ha.iphone, False, ctx.clock.now())


def _done_held(ctx):
    """Done for now from the app on the iPhone, held: the chat `held`, out of the stream, its pending write the
    hold, whose device the refusal names as its winner."""
    with txn(ctx.db):
        chat = get_item(ctx.db, f"chat:{ARES}")
        ctx.holds.place(ctx.cfg.ha.iphone, "done", chat["id"], 5000, ctx.clock.now(), request_sig=None)
        put_item(ctx.db, writes._held_by_write(chat), ctx.clock.now(), ctx.tag_key)


@pytest.mark.parametrize("fault, refusal, line", [
    (_killed, (503, "writes_disabled"), "Not sent: answers paused on hera"),
    (_done_held, (409, "already_answered"), "Not sent: already answered on iPhone"),   # the winner's line (C11.5)
    (_host_down, (503, "host_unreachable"), "Not sent"), (_rate_spent, (429, "device_rate"), "Not sent")])
def test_each_refusal_of_a_replys_checks_is_notified_true_with_its_line(tmp_path, fault, refusal, line):
    not_sent(tmp_path, ARES, REPLY, refusal, fault, line)


def _no_r2(ctx):
    set_capabilities(ctx, dataclasses.replace(copycaps.of(ctx.db), r2=False))


def _session_gone(ctx):
    """The chat's session gone from the catalog, and its chat with no text path, as a chat made without its session
    is (`shape.chats.chat_route`): nothing of what its card shows moves."""
    del ctx.catalog._local[ARES]
    rewritten(ctx, get_item(ctx.db, f"chat:{ARES}"), chat={**get_item(ctx.db, f"chat:{ARES}")["chat"], "route": "pane"})


@pytest.mark.parametrize("route, binding, fault", [("discussion", DISC, _no_r2), ("conductor", None, _session_gone)])
def test_a_reply_to_a_chat_with_no_text_path_needs_the_pane(tmp_path, route, binding, fault):
    # C7.3's `reply`: `needs_pane` for a discussion's chat while the approved copy lacks R2, and for a `pane` route
    ctx, posts, chat, buttons = chat_card(tmp_path, route=route, binding=binding)
    submitted = submitting(ctx)
    fault(ctx)
    assert get_item(ctx.db, chat["id"])["display_digest"] == chat["display_digest"]   # the card still shows the chat
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, buttons["reply"]["id"], reply_text=REPLY)) == (422, "needs_pane", True)
            await ctx.notifier.step()
    run(go())
    assert [(p["tag"], p["body"], p["buttons"]) for p in posts[1:]] == [(chat["tag"], "Not sent", [])]
    assert submitted == [] and ctx.ha_tasks == {}
    assert get_messages(ctx.db, chat["id"], None, 10)[0] == []
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    assert ctx.cfg.ha.iphone not in ctx.switches._typed                     # a refused reply spends no token
    assert [(r["verdict"], r["answer_id"], r["choice"]) for r in ha_answers(ctx)] == [("needs_pane", None, "reply")]


def test_a_reply_nonce_for_an_item_that_is_no_chat_is_not_found(tmp_path):
    ctx, posts = carded(tmp_path)
    item, body = card(ctx)
    nonce = ctx.db.execute("SELECT * FROM ha_nonces WHERE item_id = ? LIMIT 1", (item["id"],)).fetchone()
    with pytest.raises(GatewayError) as refused:
        run(ha.KINDS["reply"](ctx, item, nonce, {"via": "iphone", "reply_text": REPLY, "user_id": "devuser"}))
    assert refused.value.code == "not_found"
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    assert ctx.db.execute("SELECT COUNT(*) FROM messages").fetchone()[0] == 0


def test_a_direct_routes_failure_is_logged_by_its_class_and_the_reply_is_settled_not_sent_within_the_run(
        tmp_path, monkeypatch, caplog):
    # F7 of the whole-branch review: only a start settled it, and nothing was said meanwhile.
    ctx, posts, chat, buttons = chat_card(tmp_path)

    async def failing(ctx, chat, message):
        raise ConnectionError(f"lost while sending {message['text']}")

    monkeypatch.setitem(chats._ROUTES, "conductor", failing)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)
    with caplog.at_level("INFO", logger="agent_inbox"):
        answer_id = run(go())
    assert dispatch_failures(caplog) == [
        {"event": "ha.dispatch_failed", "target": chat["id"], "answer": answer_id, "error": "connectionerror"}]
    assert REPLY not in caplog.text                                         # nothing of what John wrote is logged
    # no send's row names it, so agent-deck was never called for it: never sent
    assert delivered(ctx, answer_id) == ("refused", "Not sent") and answers_row(ctx, answer_id)["state"] == "refused"
    assert [(r["device_id"], r["message_id"], r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [
        ("ha", answer_id, "refused", "cut_off")]
    ha_step(ctx)
    assert [(p["tag"], p["body"], p["level"], p["buttons"]) for p in posts[1:]] == [
        (chat["tag"], "Not sent", "passive", [])]
    assert answers_row(ctx, answer_id)["payload"]["lined"] == "delivery"


def test_a_reply_whose_settle_fails_too_is_settled_at_the_next_look(tmp_path, monkeypatch, caplog):
    ctx, posts, chat, buttons = chat_card(tmp_path)
    settle, tries = conductor.settle_cut_off_message, []

    async def failing(ctx, chat, message):
        raise ConnectionError("lost")

    def locked_once(ctx, chat_id, message, now):
        tries.append(now)
        if len(tries) == 1:
            raise sqlite3.OperationalError("database is locked")
        return settle(ctx, chat_id, message, now)

    monkeypatch.setitem(chats._ROUTES, "conductor", failing)
    monkeypatch.setattr(conductor, "settle_cut_off_message", locked_once)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)
    with caplog.at_level("INFO", logger="agent_inbox"):
        answer_id = run(go())
    assert dispatch_failures(caplog, "ha.settle_failed") == [
        {"event": "ha.settle_failed", "target": chat["id"], "answer": answer_id, "error": "operationalerror"}]
    assert delivered(ctx, answer_id) == ("sending", "Sending") and answers_row(ctx, answer_id)["state"] == "accepted"
    async def look():
        ctx.ha_tasks[answer_id] = asyncio.get_running_loop().create_future()   # while its task is at work: its own
        assert await ha.settle_left(ctx) == 0
        ctx.ha_tasks.pop(answer_id).cancel()
        return await ha.settle_left(ctx)
    assert run(look()) == 1 and len(tries) == 2
    assert delivered(ctx, answer_id) == ("refused", "Not sent") and answers_row(ctx, answer_id)["state"] == "refused"
    assert run(ha.settle_left(ctx)) == 0 and len(tries) == 2


def test_a_discussion_routes_failure_is_left_to_the_ticks_settle_of_its_messages(tmp_path, monkeypatch, caplog):
    ctx, posts, chat, buttons = chat_card(tmp_path, route="discussion", binding=DISC)

    async def failing(ctx, chat, message):
        raise ConnectionError("lost")

    monkeypatch.setitem(chats._ROUTES, "discussion", failing)
    async def go():
        async with client_for(build_app(ctx)) as c:
            answer_id = await replied(c, buttons["reply"], ctx=ctx)
            assert await ha.settle_left(ctx) == 0                           # not the intake's: its route's own
            assert delivered(ctx, answer_id) == ("sending", "Sending")
            assert await settle_left(ctx) == 1                              # as the engine's tick runs it: no call
            return answer_id
    answer_id = run(go())
    assert delivered(ctx, answer_id) == ("refused", "Not sent") and answers_row(ctx, answer_id)["state"] == "refused"
