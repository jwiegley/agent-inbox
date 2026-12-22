"""Withdrawal and an answer's outcome line (design §9.3, §9.5, §9.7; C7.9, C11.5; CC-65): what the notifier does
with a card once its item closes, a clear, after a replacement that says how only where the close failed (John's
J261), each once and with the item's nonces voided; which states are no close; the item that its own notification
closed, for which nothing more is sent; and the one line, with no clear after it, that tells John how an answer or a
reply from a card ended when it did not end well. Each test stands on `ha_ctx`, as the policy's do, with time the
context's clock, moved by `step`."""
import json
from functools import partial

import pytest

from agent_inbox.clock import ts
from agent_inbox.executors import native
from agent_inbox.lifecycle import close, reopen, stream_of
from agent_inbox.notify.nonces import consume
from agent_inbox.notify.policy import CLOSES, FAILED, card_works, closed, closed_by_own, withdraw
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.receipts import HA_DEVICE, as_write, new_receipt
from agent_inbox.store import get_item, meta_get, notification, put_item, txn
from agent_inbox.vocab import RECEIPTS, REVIEW_FINISHED, GatewayError
from tests.helpers import (CTX_NOW, NIX, blocking_chat, contract_blocks, ha_answer, ha_answer_row, ha_burst, ha_ctx,
                           ha_due, ha_reply_row, ha_step, poll)


def notified(ctx):
    """A poll stored and run due, so that its card stands: the item as the store then holds it."""
    item = poll(ctx)
    ha_due(ctx)
    return get_item(ctx.db, item["id"])


def ends(ctx, item, state, code, **kw):
    """`item` closed through `lifecycle.close` at the clock's time, and stored."""
    with txn(ctx.db):
        return put_item(ctx.db, close(item, state, code, ctx.clock.now(), ctx.cfg.tz, **kw), ctx.clock.now(),
                        ctx.tag_key)


def fails(ctx, item):
    """`item` closed at the clock's time as `refused` with its question gone, as `executors.declared` closes it, and
    stored: his answer refused, a close that failed (`policy.failed`), whose line is said (J261)."""
    with txn(ctx.db):
        out = close(item, "refused", "refused", ctx.clock.now(), ctx.cfg.tz)
        return put_item(ctx.db, {**out, "stream": stream_of(out, question_open=False)}, ctx.clock.now(), ctx.tag_key)


def nonce_states(ctx):
    return {row["state"] for row in ctx.db.execute("SELECT state FROM ha_nonces")}


def lined(ctx, answer_id):
    """What the answers row (`ha`, `answer_id`) holds as `lined`, None while its outcome has not been dealt with."""
    row = ctx.db.execute("SELECT payload FROM answers WHERE device_id = ? AND answer_id = ?",
                         (HA_DEVICE, answer_id)).fetchone()
    return json.loads(row["payload"]).get("lined")


# John's J261 of 2026-12-21 (CC-232): "I do not ever want to receive notifications that an answer has been submitted.
# Just don't." A close that went well takes its card off the phone by the clear alone, which shows nothing; only a
# close that failed is said, by its line, before the clear.
@pytest.mark.parametrize("state, code, variant, args", [
    ("answered", "answered", 0, {"key": "1", "secs": 4}),                  # from the app
    ("answered", "answered", 3, {"secs": 9}),                               # a form's answers submitted
    ("answered", "answered_text", 0, {}),                                   # in words
    ("answered", "answered_chat", 0, {}),                                   # continued in the chat
    ("answered", "answered_chat", 1, {"key": "1"}),                         # answered, then chat
    ("resolved_elsewhere", "answered_in_pane", 1, {"key": "2"}),
    ("answered_on_discord", "answered_on_discord", 0, {}),
    ("resolved_elsewhere", "resolved_in_session", 0, {}),
    ("resolved_elsewhere", "session_ended", 0, {}),
    ("resolved_elsewhere", "superseded", 0, {}),
    ("resolved_elsewhere", "question_gone", 0, {}),
    ("resolved_elsewhere", "dropped", 0, {"default": "Keep"}),               # by its steward
    ("marked_read", "marked_read", 0, {}),
    ("marked_read", "noise", 0, {}),                                        # reported as not a question
    ("policy", "policy", 0, {}),
    ("defaulted", "default_applied", 0, {"default": "Keep", "hhmm": "22:21"})])
def test_a_close_that_went_well_sends_the_clear_alone_and_voids_the_nonces(tmp_path, state, code, variant, args):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx); ctx.clock.t = CTX_NOW + 50                        # 14:21:00
    ends(ctx, item, state, code, variant=variant, **args)
    withdraw(ctx, ctx.clock.now())                                          # the withdrawal's own decision: the clear
    assert [(row["what"], row["tag"]) for row in ctx.notifier.sender.queued()] == [("clear", item["tag"])]
    step()
    assert [(p["op"], p["tag"]) for p in posts[1:]] == [("clear", item["tag"])]
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}
    row = notification(ctx.db, item["tag"])
    assert (row["result"], row["cleared_at"], row["count"]) == ("cleared", ctx.clock.now(), 1)
    step(30); step(3600)
    assert len(posts) == 2                                                  # once, and never a line


@pytest.mark.parametrize("state, code, args, line", [
    ("refused", "refused", {}, "Changed or answered at the terminal; nothing sent · 14:21"),
    ("resolved_elsewhere", "not_done", {"reason": "the draft changed"}, "Not done: the draft changed · 14:21")])
def test_a_close_that_failed_sends_its_line_then_the_clear_and_voids_the_nonces(tmp_path, state, code, args, line):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx); ctx.clock.t = CTX_NOW + 50                        # 14:21:00
    with txn(ctx.db):                                                       # its question gone
        out = close(item, state, code, ctx.clock.now(), ctx.cfg.tz, **args)
        put_item(ctx.db, {**out, "stream": stream_of(out, question_open=False)}, ctx.clock.now(), ctx.tag_key)
    step()
    assert [(p["op"], p.get("body"), p.get("level"), p.get("buttons")) for p in posts[1:]] == [
        ("notify", line, "passive", []), ("clear", None, None, None)]
    assert posts[1]["tag"] == posts[2]["tag"] == item["tag"] and posts[1]["title"] == posts[0]["title"]
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}
    row = notification(ctx.db, item["tag"])
    assert (row["result"], row["cleared_at"], row["count"]) == ("cleared", ctx.clock.now(), 2)
    step(30)
    assert len(posts) == 3                                                  # once


def holding(item, receipt):
    """`item` holding an answer of his from the app, whose receipt is `receipt`."""
    return {**item, "answer": {
        "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "app", "device_id": "7c1e2b9a40d3", "via": None,
        "path": "screen", "choice": "1", "condition": None, "text": None, "given_at": ts(CTX_NOW), "hold_id": None,
        "due_at": None, "receipt": receipt, "decision": None}}


# CC-232's second round: a close whose reason went well, which left his own answer unsent at that moment, refused by the
# dialog's timer or uncertain by a row that went elsewhere, failed (`policy.left_unsent`); its line is the receipt's.
@pytest.mark.parametrize("state, code, text", [
    ("refused", "not_sent", "Not sent"),                                    # the dialog's timer, or its row expired
    ("uncertain", None, "Uncertain: check the session")],                   # its row went elsewhere on its way
    ids=["not sent", "uncertain"])
def test_a_close_that_left_his_own_answer_unsent_sends_the_receipts_line_then_the_clear(tmp_path, state, code, text):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx); ctx.clock.t = CTX_NOW + 50                        # 14:21:00
    ends(ctx, holding(item, new_receipt(state, code, text, ctx.clock.now())), "resolved_elsewhere", "question_gone")
    step()
    assert [(p["op"], p.get("body"), p.get("level")) for p in posts[1:]] == [
        ("notify", text, "passive"), ("clear", None, None)]
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}
    step(30); step(3600)
    assert len(posts) == 3                                                  # once


REVIEW = {"step": 3, "steps": 3, "review": True, "questions": None}  # a form at its review


@pytest.mark.parametrize("form", [None, REVIEW], ids=["an approval", "a form's review"])
def test_the_gateways_own_approval_left_unsent_says_nothing_but_its_submit_of_his_answers_does(tmp_path, form):
    # CC-237: he answered at the terminal, and Auto-approve took the question before the reader saw it, found the
    # call gone and closed it `Answered at the terminal`, with a refused receipt on the gateway's OWN answer
    # (`by` `policy`). An approval, an item with no form, is no answer of his left unsent: the clear alone. But the
    # gateway also submits, under the same writer, the review of a form whose answers were his (`ownsubmit.take`):
    # a submit refused so left HIS answers unsent, and that is said (CC-232).
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx); ctx.clock.t = CTX_NOW + 50
    own = holding({**item, "form": form}, new_receipt("refused", "changed",
                                                      "Changed or answered at the terminal; nothing sent",
                                                      ctx.clock.now()))
    own["answer"].update(by="policy", device_id=None, path=None)
    ends(ctx, own, "resolved_elsewhere", "answered_in_pane", variant=0)
    step(); step(30); step(3600)
    said = [] if form is None else [("notify", item["tag"])]
    assert [(p["op"], p["tag"]) for p in posts[1:]] == [*said, ("clear", item["tag"])]


# CC-237: his answer dropped from its hold as its question ended (`dropped`, `resolved`), stamped when the drop was
# told, at or after the moment at which the close's read began: a close that took his answer with it, failed, where
# the question went, was superseded or its session ended; never where he, or another answer, settled it (J261), nor
# where the drop came before the close.
DROPPED = "Not sent: already answered at the terminal (1)"


# Each close: its state, its reason's code and what `lifecycle.close` takes for its text
CLOSED = {"question_gone": ("resolved_elsewhere", {}), "superseded": ("resolved_elsewhere", {}),
          "session_ended": ("resolved_elsewhere", {}),
          "answered_in_pane": ("resolved_elsewhere", {"variant": 1, "key": "1"}),
          "answered_on_discord": ("answered_on_discord", {}), "answered_text": ("answered", {}),
          "answered": ("answered", {"key": "1", "secs": 4}), "policy": ("policy", {})}


@pytest.mark.parametrize("code, later, said, why", [
    ("question_gone", 0, True, "resolved"), ("superseded", 2, True, "resolved"), ("session_ended", 0, True, "resolved"),
    ("answered_in_pane", 0, False, "resolved"), ("answered_on_discord", 0, False, "resolved"),
    ("answered_text", 0, False, "resolved"), ("answered", 0, False, "resolved"), ("policy", 0, False, "resolved"),
    ("question_gone", -2, False, "resolved"),                              # dropped before the close: not its
    ("question_gone", 0, False, "revoked")])                               # a drop for another cause
def test_his_answer_dropped_as_its_question_ended_is_said_where_the_question_went(tmp_path, code, later, said, why):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx); ctx.clock.t = CTX_NOW + 50                        # 14:21:00
    state, args = CLOSED[code]
    dropped = new_receipt("dropped", why, DROPPED, ctx.clock.now() + later)
    ends(ctx, holding(item, dropped), state, code, **args)
    step(); step(30); step(3600)
    assert [(p["op"], p.get("body")) for p in posts[1:]] == (
        [("notify", DROPPED), ("clear", None)] if said else [("clear", None)])


def test_an_answer_from_the_card_itself_left_unsent_is_said_by_its_outcomes_line_alone(tmp_path):
    # CC-232's third round: the outcome of the card's own answer has its line (`say_outcomes`), so the withdrawal of
    # the close that left it unsent sends the clear alone (`withdrawal_says`), and the phone is told once; an answer
    # of the app's is said by the withdrawal's line, as above.
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx); ctx.clock.t = CTX_NOW + 50
    ha_answer_row(ctx, item, "refused", "Not sent")                         # from the card, refused
    ends(ctx, get_item(ctx.db, item["id"]), "resolved_elsewhere", "question_gone")   # in the close that took it
    step(); step(30)
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [("clear", None), ("notify", "Not sent")]


def test_an_answer_from_the_card_whose_outcome_was_said_already_is_said_by_the_withdrawal_when_its_close_fails(tmp_path):
    # CC-232's fourth round: `say_outcomes` says an answer's outcome once, at its first end. The card's answer was put
    # back uncertain in its run and its line said; then its row read `expired`, and rule 1 closed the item with its
    # question, Not sent. Only the withdrawal can say that now: its line, then the clear.
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx); ctx.clock.t = CTX_NOW + 50
    uncertain = "Uncertain: check the session"
    answer_id = ha_answer_row(ctx, item, "uncertain", uncertain)            # from the card, uncertain
    with txn(ctx.db):                                                       # and back in its run, so
        put_item(ctx.db, close(get_item(ctx.db, item["id"]), "uncertain", "uncertain", ctx.clock.now(), ctx.cfg.tz),
                 ctx.clock.now(), ctx.tag_key)
    step()
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [("notify", uncertain)] and lined(ctx, answer_id)
    ctx.clock.t += 60
    not_sent = new_receipt("refused", "not_sent", "Not sent", ctx.clock.now())
    with txn(ctx.db):                                                       # rule 1's close, as its row `expired` makes it
        out = close(get_item(ctx.db, item["id"]), "resolved_elsewhere", "question_gone", ctx.clock.now(), ctx.cfg.tz)
        put_item(ctx.db, {**out, "answer": {**out["answer"], "receipt": not_sent}}, ctx.clock.now(), ctx.tag_key)
        ctx.db.execute("UPDATE answers SET state = ?, receipt = ? WHERE device_id = ? AND answer_id = ?",
                       ("refused", json.dumps(not_sent), HA_DEVICE, answer_id))
    step(); step(30)
    assert [(p["op"], p.get("body")) for p in posts[2:]] == [("notify", "Not sent"), ("clear", None)]


# The Confirm of a task list's whole review (C8.29) closes its item with his answer refused in one write, by the
# native executor's own (`executors.native._write`): where its walk found the review confirmed at the terminal, his
# own act, the clear alone; where it was kept or ended there, where no input was sent, or where nothing was confirmed,
# the receipt's line and the clear. An answer from the card itself has that line from its outcome instead, after the
# clear (`say_outcomes`), and none where he confirmed the review (CC-232's fifth round).
@pytest.mark.parametrize("by", ["app", "card"])
@pytest.mark.parametrize("outcome, args, line", [
    (native._FINISHED, {"why": "confirmed", "step": (2, 3)}, None),
    (native._FINISHED, {"why": "kept", "step": (2, 3)},
     RECEIPTS[("refused", "review_finished")].format(n=2, m=3, what="was kept")),
    (native._FINISHED, {"why": "ended", "step": (2, 3)},
     RECEIPTS[("refused", "review_finished")].format(n=2, m=3, what="ended")),
    (native._GONE, {}, RECEIPTS[("refused", "changed")]),
    (native._STOPPED, {"step": (2, 3)}, RECEIPTS[("refused", "review_stopped")].format(n=2, m=3))],
    ids=["confirmed at the terminal", "kept at the terminal", "ended at the terminal", "no input sent",
         "nothing confirmed"])
def test_a_whole_reviews_confirm_is_said_where_it_failed_and_cleared_alone_where_he_confirmed_it(tmp_path, outcome,
                                                                                                args, line, by):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx); ctx.clock.t = CTX_NOW + 50
    if by == "app":
        answer = holding(item, new_receipt("sending", None, "Sending 1", ctx.clock.now()))["answer"]
        with txn(ctx.db):                                                   # his answer from the app, on its way
            put_item(ctx.db, {**get_item(ctx.db, item["id"]), "answer": answer, "state": "sending", "stream": None},
                     ctx.clock.now(), ctx.tag_key)
    else:
        answer_id = ha_answer_row(ctx, item, "sending", "Sending 1")       # his answer from the card, on its way
        with txn(ctx.db):
            put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "sending", "stream": None}, ctx.clock.now(),
                     ctx.tag_key)
        answer = as_write(get_item(ctx.db, item["id"])["answer"])
        assert (answer["answer_id"], answer["device_id"]) == (answer_id, HA_DEVICE)
    native._write(ctx, item["id"], answer, outcome, ctx.clock.now(), **args)
    step(); step(30); step(60)
    said = [(p["op"], p.get("body")) for p in posts[1:]]
    if line is None:
        assert said == [("clear", None)]
    else:
        assert said == ([("notify", line), ("clear", None)] if by == "app" else [("clear", None), ("notify", line)])
    if by == "card":                                                        # its outcome dealt with, once
        assert lined(ctx, answer["answer_id"]) == ("none" if line is None else "receipt")


def test_an_older_refusal_of_his_answer_leaves_a_later_close_that_went_well_to_its_clear(tmp_path):
    # His answer refused while the question stayed in its run, its receipt of that moment kept on the item; answered
    # at the terminal 30 s on, the close went well, and the receipt is not this close's: the clear alone.
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    refused = new_receipt("refused", "not_sent", "Not sent", ctx.clock.now())
    with txn(ctx.db):                                                       # refused, and still in its run
        put_item(ctx.db, {**holding(item, refused), "state": "refused"}, ctx.clock.now(), ctx.tag_key)
    assert get_item(ctx.db, item["id"])["stream"] == "blocking"
    step(); ctx.clock.t += 30
    ends(ctx, get_item(ctx.db, item["id"]), "resolved_elsewhere", "answered_in_pane", variant=1, key="2")
    step(); step(3600)
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [("clear", None)]


@pytest.mark.parametrize("state, code, args", [
    ("uncertain", "uncertain", {}), ("not_applied", "not_applied", {"default": "hold", "hhmm": "17:00", "key": "B"}),
    ("open", "not_sent_restart", {})], ids=["uncertain", "not applied", "not sent at a restart"])
def test_a_line_whose_item_is_back_in_its_run_for_a_reason_that_failed_says_nothing(tmp_path, state, code, args):
    """The line of a close that failed waits unposted; its item comes back into its run holding a reason that says a
    failure, which is no close (C1.4). At the attempt (`Notifier._line_text`) the item has closed no longer, and the
    line says nothing; the clear still takes the dead card off the phone."""
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)

    async def refuse(body):
        raise NotAccepted("connect")

    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    fails(ctx, item); step()
    assert [row["what"] for row in ctx.notifier.sender.queued()] == ["replacement", "clear"]
    with txn(ctx.db):
        back = close(get_item(ctx.db, item["id"]), state, code, ctx.clock.now(), ctx.cfg.tz, **args)
        put_item(ctx.db, back, ctx.clock.now(), ctx.tag_key)
    assert back["stream"] == "blocking" and back["reason"]["code"] in FAILED
    ctx.notifier.ha.post = accept
    step(60)
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [("clear", None)]


@pytest.mark.parametrize("state", ["held", "sending", "awaiting_confirmation", "uncertain", "not_applied"])
def test_a_state_that_is_no_close_keeps_the_card_and_its_buttons(tmp_path, state):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):
        moved = {**get_item(ctx.db, item["id"]), "state": state}
        put_item(ctx.db, {**moved, "stream": stream_of(moved)}, ctx.clock.now(), ctx.tag_key)
    step(); step(30)
    assert len(posts) == 1 and {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"unused"}


def test_refused_with_its_question_gone_is_a_close_and_refused_in_its_run_is_not(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "refused", "stream": "blocking"}, ctx.clock.now(),
                 ctx.tag_key)
    step()
    assert len(posts) == 1
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "refused", "stream": None,
                          "reason": {"code": "refused", "text": "Changed or answered at the terminal; nothing sent",
                                     "at": ts(ctx.clock.now())}}, ctx.clock.now(), ctx.tag_key)
    step()
    assert [p["op"] for p in posts[1:]] == ["notify", "clear"]


def answered_by_its_card(ctx, item):
    """`item` closed `answered` at the clock's time by its own answer, a card's, as the store then holds the item:
    `Answered 1 from the iPhone`."""
    with txn(ctx.db):
        return put_item(ctx.db, close(get_item(ctx.db, item["id"]), "answered", "answered", ctx.clock.now(), ctx.cfg.tz,
                                      variant=1, key="1", via="iPhone"), ctx.clock.now(), ctx.tag_key)


def moves_to(ctx, item, answer_id, state, text):
    """The answer `answer_id` of `item`, a card's, moved to the receipt `state` with `text` at the clock's time, on
    the item and in its row of `answers`, as a late settle moves it (`receipts.record_receipt`)."""
    receipt = new_receipt(state, None, text, ctx.clock.now())
    with txn(ctx.db):
        stored = get_item(ctx.db, item["id"])
        put_item(ctx.db, {**stored, "answer": {**stored["answer"], "receipt": receipt}}, ctx.clock.now(), ctx.tag_key)
        ctx.db.execute("UPDATE answers SET state = ?, receipt = ? WHERE device_id = ? AND answer_id = ?",
                       (state, json.dumps(receipt, ensure_ascii=False), HA_DEVICE, answer_id))


def test_an_item_closed_by_its_own_notification_sends_nothing_more(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    answer_id = ha_answer_row(ctx, item, "recorded", "✓ Recorded")          # recorded and closed in the one write
    answered_by_its_card(ctx, item)
    step(); step(30)
    assert len(posts) == 1 and {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}
    assert notification(ctx.db, item["tag"])["result"] == "sent" and lined(ctx, answer_id) == "none"


@pytest.mark.parametrize("state, text, said", [
    ("uncertain", "Uncertain: check the session", "Uncertain: check the session"),
    ("unconfirmed", "⚠ Unconfirmed: check the terminal", "Unconfirmed: check the terminal")])
def test_an_answer_said_uncertain_and_recorded_later_has_its_line_taken_away_with_no_word(tmp_path, state, text, said):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    answer_id = ha_answer_row(ctx, item, state, text)
    step()
    assert [p["body"] for p in posts[1:]] == [said] and notification(ctx.db, item["tag"])["result"] == "replaced"
    ctx.clock.t = CTX_NOW + 200                                             # 14:23:30: the row settles late
    moves_to(ctx, item, answer_id, "recorded", "✓ Recorded")
    answered_by_its_card(ctx, item)
    step()
    assert [(p["op"], p.get("body")) for p in posts[2:]] == [("clear", None)]   # no `Answered 1 from the iPhone`
    assert notification(ctx.db, item["tag"])["result"] == "cleared"         # the line that was false stands no longer
    step(30); step(3600)
    assert len(posts) == 3


def test_an_old_recorded_answer_does_not_keep_a_later_cards_close_silent(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    ha_answer_row(ctx, item, "recorded", "✓ Recorded")
    answered_by_its_card(ctx, item)
    step()
    assert len(posts) == 1                                                  # its own close: nothing more
    with txn(ctx.db):                                                       # it comes back, its answer kept (`reopen`)
        put_item(ctx.db, reopen(get_item(ctx.db, item["id"]), returned=True), ctx.clock.now(), ctx.tag_key)
    step(60)
    assert get_item(ctx.db, item["id"])["answer"]["receipt"]["state"] == "recorded"
    with txn(ctx.db):                                                       # a later body under the tag: a re-page's
        ctx.notifier.sender.enqueue(item["tag"], "item", ctx.clock.now(), level="passive")
    step(60)
    assert len(posts) == 2 and not closed_by_own(ctx.db, get_item(ctx.db, item["id"]))
    ends(ctx, get_item(ctx.db, item["id"]), "resolved_elsewhere", "answered_in_pane", variant=1, key="2"); step()
    assert [(p["op"], p.get("body")) for p in posts[2:]] == [("clear", None)]   # withdrawn, by no line (J261)


def test_a_summarized_item_that_closes_sends_nothing_of_its_own(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due, burst = partial(ha_step, ctx), partial(ha_due, ctx), partial(ha_burst, ctx)
    items = burst(6); due(); n = len(posts)
    joined = ctx.db.execute("SELECT item_id FROM notifications WHERE result = 'summarized'").fetchone()[0]
    assert n == 6 and joined in {item["id"] for item in items}
    ends(ctx, get_item(ctx.db, joined), "resolved_elsewhere", "answered_in_pane")
    step()
    assert [p["op"] for p in posts[n:]] == ["clear"] and posts[-1]["tag"] == "52594a91128aeb51"


def test_a_card_that_came_back_and_closes_again_is_withdrawn_again(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    ends(ctx, item, "marked_read", "marked_read"); step()
    assert [p["op"] for p in posts[1:]] == ["clear"]                        # his own Mark read: no line (J261)
    with txn(ctx.db):
        put_item(ctx.db, reopen(get_item(ctx.db, item["id"]), returned=True), ctx.clock.now(), ctx.tag_key)
    step(14400)
    assert len(posts) == 2                                                  # it returned: nothing more is sent for that
    with txn(ctx.db):
        ctx.db.execute("UPDATE notifications SET result = 'replaced' WHERE tag = ?", (item["tag"],))   # a line stood
    fails(ctx, get_item(ctx.db, item["id"])); step()
    assert [p["op"] for p in posts[2:]] == ["notify", "clear"]


@pytest.mark.parametrize("receipt, text, said", [
    ("unconfirmed", "⚠ Unconfirmed: check the terminal", "Unconfirmed: check the terminal"),
    ("uncertain", "Uncertain: check the session", "Uncertain: check the session"),
    ("refused", "Labels differ: answer at the terminal", "Labels differ: answer at the terminal"),
    ("dropped", "Not sent", "Not sent"),
    ("recorded", "✓ Recorded", None), ("applied", "✓ Applied", None), ("sent", "Sent to nix-steward", None),
    ("sending", "Sending 1", None), ("accepted", None, None), ("awaiting_confirmation", "Sent; the display has not caught up", None)])
def test_an_answers_outcome_sends_its_line_once_with_no_clear(tmp_path, receipt, text, said):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    ha_answer_row(ctx, item, receipt, text)                                 # the answers row (`ha`, id) and the item's answer
    step(); step(30)
    lines = [p["body"] for p in posts[1:]]
    assert lines == ([] if said is None else [said]) and all(p["op"] == "notify" for p in posts[1:])
    if said is not None:
        assert notification(ctx.db, item["tag"])["result"] == "replaced"


def test_send_line_reads_a_winners_line_at_the_attempt(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):
        ctx.notifier.send_line(item["tag"], "resolved", ctx.clock.now(),
                               winner={"by": "discord", "device_id": None, "via": None, "choice": "2", "at": ts(ctx.clock.now())})
    assert "Discord" not in "\n".join(ctx.db.iterdump()).split("CREATE TABLE ha_queue")[1].split("CREATE")[0]
    step()
    assert posts[-1]["body"] == "Not sent: already answered on Discord: 2" and posts[-1]["buttons"] == []


@pytest.mark.parametrize("what, said", [("confirmed", False), ("kept", True), ("ended", True)])
def test_a_receipts_line_is_judged_again_at_its_attempt_where_a_review_was_confirmed_at_the_terminal(tmp_path, what,
                                                                                                   said):
    # CC-232's fifth round: a line of the card's answer, queued, whose answer reads at its attempt as a whole review
    # that he confirmed at the terminal says nothing, as `say_outcomes` would have queued none; kept or ended there, it
    # is said.
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    line = RECEIPTS[("refused", "review_finished")].format(n=2, m=3, what=REVIEW_FINISHED[what])
    answer_id = ha_answer_row(ctx, item, "uncertain", "Uncertain: check the session")
    with txn(ctx.db):                                                       # its line queued, as `say_outcomes` does
        ctx.notifier.send_line(item["tag"], "receipt", ctx.clock.now(), answer_id=answer_id)
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.lined', 'receipt') WHERE device_id = ? "
                       "AND answer_id = ?", (HA_DEVICE, answer_id))
        ctx.db.execute("UPDATE answers SET state = ?, receipt = ? WHERE device_id = ? AND answer_id = ?",
                       ("refused", json.dumps(new_receipt("refused", "review_finished", line, ctx.clock.now())),
                        HA_DEVICE, answer_id))                              # and its receipt so before the attempt
    step(); step(30)
    assert [(p["op"], p.get("body")) for p in posts[1:]] == ([("notify", line)] if said else [])


def test_a_reply_that_was_sent_keeps_its_chats_close_silent_however_many_steps_pass(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    chat = blocking_chat(ctx); due()
    assert [b["kind"] for b in posts[0]["buttons"]] == ["later", "reply", "done", "open"]
    ha_reply_row(ctx, chat, "sent", "Sent; no reply matched yet")          # a reply from the card, its message sent
    step(); step(60); step(60)
    assert len(posts) == 1 and get_item(ctx.db, chat["id"])["stream"] is not None   # a chat stays open after his message
    ends(ctx, get_item(ctx.db, chat["id"]), "done_for_now", "done_for_now"); step(); step(30)
    assert len(posts) == 1                                                  # closed by its own notification: nothing more
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}


@pytest.mark.parametrize("state, line, said", [
    ("held_unsent", "Held: nothing sent", True),
    ("held_uncertain", "Held: input may have landed; check the session", True),
    ("held_no_reply", "Held: no reply yet; check the session", True),
    ("session_stopped", "Session stopped 14:20; your message was not sent", True),
    ("refused", "Not sent", True),
    ("sent", "Sent; no reply matched yet", False), ("replied", None, False), ("sending", "Sending", False)])
def test_a_replys_delivery_sends_its_line_once(tmp_path, state, line, said):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    chat = blocking_chat(ctx); due()
    ha_reply_row(ctx, chat, state, line)
    step(); step(30)
    assert [(p["body"], p["level"], p["buttons"]) for p in posts[1:]] == ([(line, "passive", [])] if said else [])
    if said:                                                                # its line stands: a later close withdraws it,
        ends(ctx, get_item(ctx.db, chat["id"]), "done_for_now", "done_for_now"); step()
        assert [p["op"] for p in posts[2:]] == ["clear"]                    # one of his own, by the clear alone


# Beyond the brief: the two judgments by themselves, what marks an outcome as dealt with, a line's void nonces and its
# refusals, what the attempt does with a line whose text or whose item is not what it was, and the helpers.

def test_what_is_a_close():
    d1 = json.loads(contract_blocks("1.7")[0])
    assert CLOSES == {"answered", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "marked_read",
                      "done_for_now", "cleared"}
    assert all(closed({**d1, "state": state, "stream": None}) for state in (*CLOSES, "refused"))
    assert not any(closed({**d1, "state": state, "stream": None})
                   for state in ("held", "sending", "awaiting_confirmation"))
    assert not any(closed({**d1, "state": state, "stream": "blocking"})
                   for state in ("open", "uncertain", "not_applied", "refused"))


def test_which_closes_are_the_notifications_own(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    item = notified(ctx)
    assert not closed_by_own(ctx.db, item)
    for state, own in (("recorded", True), ("applied", True), ("uncertain", False), ("refused", False),
                       ("sending", False)):
        ha_answer_row(ctx, item, state)
        assert closed_by_own(ctx.db, get_item(ctx.db, item["id"])) is own
    assert not closed_by_own(ctx.db, {**item, "answer": ha_answer("recorded")})   # an answer `answers` has no row of
    assert not closed_by_own(ctx.db, {**item, "answer": ha_answer("recorded", by="app", device_id="7c1e2b9a40d3")})
    answer_id = ha_answer_row(ctx, item, "recorded")
    with txn(ctx.db):                                                       # one whose own line went out, or waits
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.lined', 'receipt') WHERE answer_id = ?",
                       (answer_id,))
    assert not closed_by_own(ctx.db, get_item(ctx.db, item["id"]))
    with txn(ctx.db):                                                       # and one given before the body that stands
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.lined', 'none'), created_at = ? "
                       "WHERE answer_id = ?", (notification(ctx.db, item["tag"])["last_at"] - 1, answer_id))
    assert not closed_by_own(ctx.db, get_item(ctx.db, item["id"]))
    with txn(ctx.db):                                                       # the intake's stamp: a Mark read, a Done
        ctx.db.execute("UPDATE ha_arrivals SET closed_at = ? WHERE item_id = ?", (ctx.clock.now(), item["id"]))
    assert closed_by_own(ctx.db, item)


def test_a_reply_made_before_the_card_that_stands_does_not_keep_the_close_silent(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    chat = blocking_chat(ctx); due()
    sent = ha_reply_row(ctx, chat, "sent", "Sent; no reply matched yet")
    step()
    assert lined(ctx, sent) == "none" and closed_by_own(ctx.db, get_item(ctx.db, chat["id"]))
    with txn(ctx.db):                                                       # a later body under the tag: a re-page's
        ctx.notifier.sender.enqueue(chat["tag"], "item", ctx.clock.now(), level="passive")
    step(60)
    assert len(posts) == 2 and not closed_by_own(ctx.db, get_item(ctx.db, chat["id"]))
    ends(ctx, get_item(ctx.db, chat["id"]), "resolved_elsewhere", "session_ended"); step()
    assert [p["op"] for p in posts[2:]] == ["clear"]                        # withdrawn, by no line (J261)


def test_an_outcome_is_marked_with_the_line_queued_for_it_and_waits_until_it_is_known(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    waiting = ha_answer_row(ctx, item, "sending", "Sending 1")
    step(); step(30)
    assert lined(ctx, waiting) is None and nonce_states(ctx) == {"unused"}   # no line, and the card keeps its buttons
    receipt = new_receipt("uncertain", None, "Uncertain: check the session", ctx.clock.now())
    with txn(ctx.db):
        ctx.db.execute("UPDATE answers SET state = ?, receipt = ? WHERE answer_id = ?",
                       ("uncertain", json.dumps(receipt), waiting))
    step()
    assert lined(ctx, waiting) == "receipt" and posts[-1]["body"] == "Uncertain: check the session"
    assert nonce_states(ctx) == {"void"}                                    # a line voids the tag's nonces (C7.5)
    for state, code in (("unconfirmed", "unconfirmed"), ("not_applied", "receipt"), ("recorded", "none"),
                        ("applied", "none")):
        answer_id = ha_answer_row(ctx, item, state, "x")
        assert lined(ctx, answer_id) is None
        step()
        assert lined(ctx, answer_id) == code
    assert [p["body"] for p in posts[1:]] == ["Uncertain: check the session", "Unconfirmed: check the terminal", "x"]


@pytest.mark.parametrize("state", ["accepted", "sending", "sent", "awaiting_confirmation", "held"])
def test_an_answer_still_on_its_way_is_no_outcome_yet(tmp_path, state):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    answer_id = ha_answer_row(ctx, notified(ctx), state, None)
    step(); step(30)
    assert lined(ctx, answer_id) is None and len(posts) == 1                # a steward's `sent` may yet be not applied


@pytest.mark.parametrize("state", ["sending", "saved", "waiting", "not_picked_up"])
def test_a_reply_still_on_its_way_is_no_outcome_yet(tmp_path, state):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    chat = blocking_chat(ctx); due()
    message_id = ha_reply_row(ctx, chat, state, None)
    step(); step(30)
    assert lined(ctx, message_id) is None and len(posts) == 1
    with txn(ctx.db):                                                       # and so is one whose message is lost
        ctx.db.execute("DELETE FROM messages WHERE message_id = ?", (message_id,))
    step()
    assert lined(ctx, message_id) is None and len(posts) == 1


def test_a_close_and_an_outcome_in_one_step_leave_the_outcomes_line_standing(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    said = "That question changed or was answered locally. No input sent."
    ha_answer_row(ctx, item, "refused", said)                               # the answer from the card was refused,
    with txn(ctx.db):                                                       # and its question is gone
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "refused", "stream": None,
                          "reason": {"code": "refused", "text": "Changed or answered at the terminal; nothing sent",
                                     "at": ts(ctx.clock.now())}}, ctx.clock.now(), ctx.tag_key)
    step(); step(30)
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [
        ("notify", "Changed or answered at the terminal; nothing sent · 14:20"), ("clear", None), ("notify", said)]
    assert notification(ctx.db, item["tag"])["result"] == "replaced"


@pytest.mark.parametrize("result", ["summarized", "cleared", "failed"])
def test_a_close_with_no_card_standing_voids_and_queues_nothing(tmp_path, result):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):
        ctx.db.execute("UPDATE notifications SET result = ? WHERE tag = ?", (result, item["tag"]))
    ends(ctx, item, "answered_on_discord", "answered_on_discord")
    step(); step(30)
    assert len(posts) == 1 and ctx.notifier.sender.queued() == [] and nonce_states(ctx) == {"void"}
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals").fetchone()[0] == ctx.clock.now() - 30


def test_a_read_and_a_done_row_are_never_an_outcome_to_say(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    answer_id = ha_answer_row(ctx, item, "applied", None)
    with txn(ctx.db):
        ctx.db.execute("UPDATE answers SET op = 'read' WHERE answer_id = ?", (answer_id,))
    step(); step(30)
    assert len(posts) == 1 and lined(ctx, answer_id) is None


def test_a_line_whose_text_cannot_be_a_body_says_not_sent(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    # the last but one is within the body's characters and past its bytes (M14 of the whole-branch review)
    for text in ("Default applied 22:25Z: one\ttwo; your 1 was not applied", "two\nlines", "x" * 1501, "é" * 1400, None):
        ha_answer_row(ctx, item, "not_applied", text)
        step()
    with txn(ctx.db):                                                       # a row that names an answer the store lacks
        ctx.notifier.send_line(item["tag"], "receipt", ctx.clock.now(), answer_id="none-such")
        ctx.notifier.send_line(item["tag"], "delivery", ctx.clock.now(), answer_id="none-such")
        ctx.notifier.send_line(item["tag"], "resolved", ctx.clock.now(), winner=None)
    step()
    assert [p["body"] for p in posts[1:]] == ["Not sent"] * 8


def test_send_line_takes_c11_5s_codes_and_refuses_what_it_could_never_compose(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):
        for code, args in (("changed", {}), ("not_sent", {}), ("answered_in_pane", {"key": "2"}), ("paused", {})):
            ctx.notifier.send_line(item["tag"], code, ctx.clock.now(), **args)
    assert nonce_states(ctx) == {"void"}
    with pytest.raises(ValueError):
        ctx.notifier.send_line(item["tag"], "no_such_line", ctx.clock.now())
    with pytest.raises(KeyError):
        ctx.notifier.send_line(item["tag"], "answered_in_pane", ctx.clock.now())   # its key is not given
    assert len(ctx.notifier.sender.queued("replacement")) == 4
    step()
    assert [p["body"] for p in posts[1:]] == ["Not sent: the question changed", "Not sent",
                                              "Not sent: already answered at the terminal (2)",
                                              "Not sent: answers paused on hera"]
    assert all((p["level"], p["buttons"]) == ("passive", []) for p in posts[1:])


def test_a_withdrawal_that_waited_until_its_item_came_back_says_nothing_and_the_dead_card_is_cleared(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)

    async def refuse(body):
        raise NotAccepted("connect")

    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    fails(ctx, item); step()
    assert [row["what"] for row in ctx.notifier.sender.queued()] == ["replacement", "clear"]
    with txn(ctx.db):
        put_item(ctx.db, reopen(get_item(ctx.db, item["id"]), returned=True), ctx.clock.now(), ctx.tag_key)
    ctx.notifier.ha.post = accept
    step(14400)
    assert [p["op"] for p in posts[1:]] == ["clear"] and ctx.notifier.sender.queued() == []
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals WHERE item_id = ?", (item["id"],)).fetchone()[0] is None


def test_a_withdrawal_whose_item_has_no_reason_to_give_says_nothing_and_never_holds_the_queue(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "refused", "stream": None, "reason": None},
                 ctx.clock.now(), ctx.tag_key)
    step(); step(30)
    assert [p["op"] for p in posts[1:]] == ["clear"] and ctx.notifier.sender.queued() == []


def test_a_second_withdrawal_behind_one_that_never_went_out_still_ends_with_its_clear(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)

    async def refuse(body):
        raise NotAccepted("connect")

    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    fails(ctx, item); step()
    assert [row["what"] for row in ctx.notifier.sender.queued()] == ["replacement", "clear"]
    with txn(ctx.db):                                                       # back, then closed before an attempt
        put_item(ctx.db, reopen(get_item(ctx.db, item["id"]), returned=True), ctx.clock.now(), ctx.tag_key)
    step()
    fails(ctx, get_item(ctx.db, item["id"])); step()
    assert [row["what"] for row in ctx.notifier.sender.queued()] == ["replacement", "replacement", "clear"]
    ctx.notifier.ha.post = accept
    step(60)
    refused = "Changed or answered at the terminal; nothing sent · 14:20"
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [("notify", refused), ("notify", refused), ("clear", None)]
    assert notification(ctx.db, item["tag"])["result"] == "cleared"


def test_a_line_queued_for_a_close_that_failed_says_nothing_once_its_item_has_closed_again_and_well(tmp_path):
    """J261, read at the attempt (`Notifier._line_text`): the line of a close that failed waits unposted; its item
    comes back and closes again, answered at the terminal, which no line says. The waiting line says nothing either,
    and the clear alone takes the card off the phone."""
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)

    async def refuse(body):
        raise NotAccepted("connect")

    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    fails(ctx, item); step()
    assert [row["what"] for row in ctx.notifier.sender.queued()] == ["replacement", "clear"]
    with txn(ctx.db):                                                       # back, then closed before an attempt
        put_item(ctx.db, reopen(get_item(ctx.db, item["id"]), returned=True), ctx.clock.now(), ctx.tag_key)
    step()
    ends(ctx, get_item(ctx.db, item["id"]), "resolved_elsewhere", "answered_in_pane"); step()
    assert [row["what"] for row in ctx.notifier.sender.queued()] == ["replacement", "clear"]   # no second line
    ctx.notifier.ha.post = accept
    step(60)
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [("clear", None)]
    assert notification(ctx.db, item["tag"])["result"] == "cleared" and ctx.notifier.sender.queued() == []


def test_a_line_for_an_item_the_store_no_longer_holds_is_dropped(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):
        ctx.notifier.send_line(item["tag"], "not_sent", ctx.clock.now())
        ctx.db.execute("DELETE FROM items WHERE id = ?", (item["id"],))
    step()
    assert len(posts) == 1 and ctx.notifier.sender.queued() == []


def test_a_card_queued_again_when_its_item_closes_gives_way_to_the_withdrawal(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):                                                       # a re-page's row, not yet posted
        ctx.notifier.sender.enqueue(item["tag"], "item", ctx.clock.now(), level="passive")
    fails(ctx, item); step()
    assert [p["op"] for p in posts[1:]] == ["notify", "clear"] and posts[1]["buttons"] == []


def test_a_withdrawal_is_two_ha_notify_records_and_holds_no_text(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    fails(ctx, item); step()
    records = [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify'")]
    assert [(r["what"], r["level"], r["nonces"], r["result"]) for r in records[1:]] == [
        ("replacement", "passive", [], "sent"), ("clear", None, [], "sent")]
    assert "Changed or answered" not in json.dumps(records)


def test_the_helpers_chat_answer_and_reply(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    assert chat["id"] == "chat:0a1b2c3d-1794000000" and chat["kind"] == "chat" and chat["chat"]["route"] == "conductor"
    assert (chat["blocking"]["value"], chat["stream"], chat["since"]) == (True, "blocking", ts(CTX_NOW))
    assert blocking_chat(ctx, session=NIX, route="discussion", binding="d-1")["chat"]["binding"] == "d-1"
    answer = ha_answer("recorded", "✓ Recorded", choice="2")
    assert (answer["by"], answer["device_id"], answer["via"], answer["path"], answer["choice"]) == (
        "ha", None, "iphone", "notification", "2")
    assert answer["receipt"] == new_receipt("recorded", None, "✓ Recorded", CTX_NOW)
    assert ha_answer("applied")["answer_id"] != answer["answer_id"]
    item = poll(ctx)
    answer_id = ha_answer_row(ctx, item, "sending", "Sending 1")
    row = ctx.db.execute("SELECT * FROM answers WHERE device_id = 'ha' AND answer_id = ?", (answer_id,)).fetchone()
    stored = get_item(ctx.db, item["id"])["answer"]
    assert (row["op"], row["target"], row["state"], row["hold_id"], row["signature"], row["created_at"]) == (
        "answer", item["id"], "sending", None, None, CTX_NOW)
    assert stored["answer_id"] == answer_id and json.loads(row["receipt"]) == stored["receipt"]
    message_id = ha_reply_row(ctx, chat, "sent", "Sent; no reply matched yet")
    row = ctx.db.execute("SELECT * FROM answers WHERE device_id = 'ha' AND answer_id = ?", (message_id,)).fetchone()
    message = json.loads(ctx.db.execute("SELECT data FROM messages WHERE chat_id = ? AND message_id = ?",
                                        (chat["id"], message_id)).fetchone()["data"])
    assert (row["op"], row["target"], row["created_at"]) == ("message", chat["id"], CTX_NOW)
    assert (message["from"], message["via"], message["device_id"]) == ("john", "ha", None)
    assert (message["delivery"]["state"], message["delivery"]["line"]) == ("sent", "Sent; no reply matched yet")


# The fix wave of the whole-branch review, F5 with F9, the notifier's part: a refusal's line that takes the place of a
# card whose buttons worked is followed by the item's own card again. The tap itself is the intake's: here the
# notifier is told as the intake tells it of a refusal's line (`Notifier.line_then_card`), in the order that failed,
# the step that posts the fresh card first and the stale tap after it.

def nonce_of(post, key):
    """The nonce that the answer button `key` of the notify body `post` carries (C7.1's `AINBOX:<tag>:<key>:<nonce>`)."""
    (button,) = [b["id"] for b in post["buttons"] if b["kind"] == "answer" and b["id"].split(":")[2] == key]
    return button.split(":")[3]


def works(ctx, post, key="1"):
    """Whether the answer button `key` of `post` would be taken now: its nonce is consumed (C7.5), or refused."""
    try:
        consume(ctx.db, nonce_of(post, key), post["tag"], key, ctx.clock.now())
    except GatewayError as err:
        return err.code
    return True


def test_a_stale_taps_line_over_the_fresh_card_is_followed_by_the_items_card_with_buttons_that_work(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "ask": "Both, or neither?"}, ctx.clock.now(), ctx.tag_key)
    step()                                                                  # the step first: the fresh card is posted
    assert len(posts) == 2 and posts[1]["body"].startswith("Both, or neither?")
    assert works(ctx, posts[0]) == "nonce_invalid"                          # then the tap of the old card's button
    with txn(ctx.db):                                                       # and its refusal's line, as the intake's
        assert ctx.notifier.line_then_card(item["tag"], "not_sent", ctx.clock.now()) is True
    step()
    assert [(p["body"].split("\n")[0], p["level"], len(p["buttons"])) for p in posts[2:]] == [
        ("Not sent", "passive", 0), ("Both, or neither?", "passive", 4)]    # the line, and then the item's own card
    assert posts[3]["tag"] == item["tag"] and notification(ctx.db, item["tag"])["result"] == "sent"
    assert json.loads(meta_get(ctx.db, "ha_windows"))[posts[3]["group"]]["taken"] == 1   # it took no place
    assert works(ctx, posts[1]) == "nonce_invalid" and works(ctx, posts[3]) is True      # the phone ends with buttons
    step(30); step(3600)
    assert len(posts) == 4                                                  # once


def test_the_card_follows_a_stale_taps_line_after_a_repage_too(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    step(14400)
    with txn(ctx.db):
        stored = get_item(ctx.db, item["id"])
        put_item(ctx.db, {**stored, "marks": {**stored["marks"], "still_open": True}}, ctx.clock.now(), ctx.tag_key)
    step()                                                                  # the re-page's card stands
    assert len(posts) == 2 and works(ctx, posts[0]) == "nonce_invalid"
    with txn(ctx.db):
        assert ctx.notifier.line_then_card(item["tag"], "not_sent", ctx.clock.now()) is True
    step()
    assert [(p["level"], len(p["buttons"])) for p in posts[2:]] == [("passive", 0), ("passive", 4)]
    assert works(ctx, posts[3], "2") is True


def test_a_line_over_no_card_whose_buttons_worked_brings_no_card_back(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):                                                       # a line stands already: no button works
        ctx.notifier.send_line(item["tag"], "not_sent", ctx.clock.now())
    step()
    with txn(ctx.db):
        assert ctx.notifier.line_then_card(item["tag"], "changed", ctx.clock.now()) is False
    step()
    assert [p["body"] for p in posts[1:]] == ["Not sent", "Not sent: the question changed"]
    positron = poll(ctx, item_id="qna:aaaaaaaaaaaa", positron=True)
    left = poll(ctx, item_id="qna:bbbbbbbbbbbb"); ha_due(ctx)
    n = len(posts)
    with txn(ctx.db):                                                       # Later and Open: no nonce to lose
        assert ctx.notifier.line_then_card(positron["tag"], "not_sent", ctx.clock.now()) is False
    with txn(ctx.db):                                                       # an item out of the stream gets no card
        moved = {**get_item(ctx.db, left["id"]), "state": "sending"}
        put_item(ctx.db, {**moved, "stream": stream_of(moved)}, ctx.clock.now(), ctx.tag_key)
        assert ctx.notifier.line_then_card(left["tag"], "not_sent", ctx.clock.now()) is False
    step()
    assert [len(p["buttons"]) for p in posts[n:]] == [0, 0]                 # the two lines, and no card behind either
    with pytest.raises(ValueError):                                         # refused as `send_line` refuses
        ctx.notifier.line_then_card(item["tag"], "no_such_line", ctx.clock.now())


# Round R of the fix wave, R2: a second line under the tag before the first one's card is posted keeps that card
# queued behind it. After the first line the tag's nonces are void and its row still `sent`, so no card "works" any
# more: the one on its way is what the second line would otherwise drop.

def test_a_second_line_before_the_first_ones_card_is_posted_keeps_the_card_behind_it(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):                                                       # two late taps of one card within a step
        assert ctx.notifier.line_then_card(item["tag"], "not_sent", ctx.clock.now()) is True
    assert notification(ctx.db, item["tag"])["result"] == "sent" and not card_works(ctx.db, item["tag"])
    with txn(ctx.db):
        assert ctx.notifier.line_then_card(item["tag"], "changed", ctx.clock.now()) is True
    assert [(row["what"], row["level"]) for row in ctx.notifier.sender.queued()] == [
        ("replacement", None), ("replacement", None), ("item", "passive")]
    step()
    assert [(p["body"].split("\n")[0], p["level"], len(p["buttons"])) for p in posts[1:]] == [
        ("Not sent", "passive", 0), ("Not sent: the question changed", "passive", 0),
        (posts[0]["body"].split("\n")[0], "passive", 4)]                    # the two lines, and then the item's card
    assert notification(ctx.db, item["tag"])["result"] == "sent" and works(ctx, posts[3]) is True
    step(30); step(3600)
    assert len(posts) == 4                                                  # once


def test_a_line_keeps_a_queued_card_at_the_level_of_its_place(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    step(14400)
    with txn(ctx.db):                                                       # a re-page's card, queued and not yet posted
        ctx.notifier.sender.enqueue(item["tag"], "item", ctx.clock.now(), level="active")
        assert ctx.notifier.line_then_card(item["tag"], "not_sent", ctx.clock.now()) is True
    step()
    assert [(p["level"], len(p["buttons"])) for p in posts[1:]] == [("passive", 0), ("active", 4)]


def test_a_line_over_a_line_on_its_way_brings_no_card(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = notified(ctx)
    with txn(ctx.db):                                                       # an outcome's line, not yet posted: the row
        ctx.notifier.send_line(item["tag"], "not_sent", ctx.clock.now())    # is still `sent`, and no nonce is unused
    with txn(ctx.db):
        assert ctx.notifier.line_then_card(item["tag"], "changed", ctx.clock.now()) is False
    step(); step(30)
    assert [(p["body"], p["buttons"]) for p in posts[1:]] == [("Not sent", []), ("Not sent: the question changed", [])]
    with txn(ctx.db):                                                       # nor is a card on its way one that is queued
        moved = {**get_item(ctx.db, item["id"]), "state": "sending"}        # for an item that has left the stream
        put_item(ctx.db, {**moved, "stream": stream_of(moved)}, ctx.clock.now(), ctx.tag_key)
        ctx.notifier.sender.enqueue(item["tag"], "item", ctx.clock.now(), level="passive")
        assert ctx.notifier.line_then_card(item["tag"], "not_sent", ctx.clock.now()) is False
