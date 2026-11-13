"""An answer and a reply from a notification on their way (design §4.7, §12.7, §12.9; contracts C7.3, C7.7, C8.1,
C8.2, C8.4): the store keeps each under the pseudo device `ha`, while the item's answer and John's message serve no
device, and every executor and every settle that reads one of them finds its row of `answers`, its audit records and
its call in flight under `ha`, and its reply or its event as `app:ha:<via>:<answer_id>`. Each test stands on
`ha_ctx`, with time the context's clock."""
import json

from agent_inbox import server
from agent_inbox.audit import CALLING, append_audit, audit_body
from agent_inbox.clock import parse_ts, ts
from agent_inbox.engine import Engine
from agent_inbox.executors import discussion, router, steward
from agent_inbox.executors.conductor import match_replies, send, send_message
from agent_inbox.executors.discussion import (CUT_OFF_BOUND_S, app_event, event_of, ha_event, settle_left,
                                              stored_message, submit_turn, turn_key, write_event)
from agent_inbox.executors.router import send_router_answer, settle_cut_off
from agent_inbox.executors.steward import answer_in_call, send_steward_answer, sent_answer
from agent_inbox.lifecycle import stream_of
from agent_inbox.model import option
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.stewards import StewardReader
from agent_inbox.receipts import HA_DEVICE, as_write
from agent_inbox.store import get_item, get_messages, put_item, txn
from agent_inbox.withdrawal import _credited, steward_outcome
from tests.fakes import FakeSources
from tests.helpers import (ARES, NIX, blocking_chat, fake_runner, ha_answer_row, ha_ctx, ha_due, ha_reply_row, ha_step,
                           poll, router_row, run)
from tests.test_conductor_route import IDENTITY, answering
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


def records(ctx, op):
    """The bodies of the audit's records of `op`, oldest first."""
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq",
                                                              (op,))]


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

def steward_card(tmp_path):
    """A production context, whose stewards are the fixture conductor's (`sources.stewards_dir`), with nix-4 stored
    `sending` at SENT_AT with an answer A from a notification and its row of `answers`, as the intake leaves them,
    the launcher and agent-deck answering (`answering`); and the write as the intake hands it to the steward
    executor: the pseudo device's, by its via, with no signature."""
    ctx, _ = ha_ctx(tmp_path, "prod")
    ctx.clock.t = SENT_AT
    ctx.calls = []
    ctx.run = answering(ctx.calls)
    item = stq()
    item.update(since="2026-11-07T22:10:00.000Z", ask="pin nixpkgs", options=[option("A", "pin"),
                                                                              option("B", "follow unstable")])
    item["asker"].update(title="nix-steward", conductor="nix-steward")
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
    assert (item["state"], item["answer"]["receipt"]["state"], item["answer"]["device_id"]) == ("sending", "sent", None)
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
    assert answers_row(ctx, answer_id)["state"] == "applied" and heard == [(STQ, None)]


def test_johns_line_for_the_letter_typed_from_a_card_credits_the_notification_with_no_device(tmp_path):
    ctx, answer_id = typed(tmp_path)
    engine, heard = heard_by(ctx)
    assert tick(ctx, engine, SENT_AT + 900)["state"] == "uncertain"         # one STATUS tick after its send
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
    assert heard == [(STQ, None)]                                           # told once, when it left `sending`


def test_a_default_after_a_cards_answer_is_counted_from_the_send_that_its_row_keeps(tmp_path):
    ctx, _ = typed(tmp_path)
    engine, _ = heard_by(ctx)
    assert tick(ctx, engine, SENT_AT + 900)["state"] == "uncertain"         # its receipt is stamped 22:56:40Z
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
    assert (item["state"], item["reason"]["text"]) == ("resolved_elsewhere", "Answered in the pane: B")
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


def test_a_fresh_context_divider_stands_before_a_reply_from_a_card(tmp_path):
    ctx, _ = ha_ctx(tmp_path, "prod")
    calls = []
    ctx.run = answering(calls)
    run(send(ctx, ctx.catalog.session(NIX), "first", chat_id=f"chat:{NIX}", op="message"))
    ctx.clock.advance(60)
    chat, message = reply(ctx, "conductor", session=NIX)                    # John's reply, written now
    ctx.clock.advance(3)                                                    # and sent, in a new conversation, 3 s on
    ctx.run = answering(calls, identity={**IDENTITY, "thread": "native-2"})
    assert run(send_message(ctx, chat, message))["state"] == "sent"
    (divider,) = [m for m in get_messages(ctx.db, chat["id"], None, 10)[0] if m["divider"]]
    assert (divider["divider"], parse_ts(divider["at"])) == ("fresh-context", parse_ts(message["at"]) - 0.001)


def test_the_start_settles_a_reply_left_sending_by_its_routes_record(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    (direct, by_send), (bound, by_turn) = reply(ctx, "conductor"), reply(ctx, "discussion", session=NIX, binding=DISC)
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
