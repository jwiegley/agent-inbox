"""The sender (C7.9; CC-65): the queue the store keeps, its retries, the day's count, and the two notices that say a
post did not go, `ha-down` and `ha-unsent`. Nothing here opens a socket: `post` is a coroutine of the test's own, which
takes a body or refuses it as the webhook call would, and time is the context's clock."""
import json
import logging

import pytest

from agent_inbox.clock import ts
from agent_inbox.notify.sender import Composed, Sender, drop_queue
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.store import get_item, meta_set, notification, txn
from tests.helpers import CTX_NOW, make_ctx, poll, run

SUMMARY_TAG = "52594a91128aeb51"  # the summary's tag under the test key (C7.1)


def rig(tmp_path):
    """What each test stands on: a context, D1's item stored in it, a `compose` that makes a small body for any row
    and notes in `made` what it was asked for, and two `post` coroutines, `accept`, which appends the body it was
    given, decoded, to `posts`, and `refuse`, which raises as a webhook that cannot be reached does."""
    ctx = make_ctx(tmp_path)
    item = poll(ctx)
    made, posts = [], []

    def compose(row, now):
        made.append(row["what"])
        return Composed({"v": 1, "op": "clear" if row["what"] == "clear" else "notify", "tag": row["tag"],
                         "level": row["level"] or "passive", "buttons": []},
                        ("h" * 64,), item["id"], item["display_digest"])

    async def accept(body):
        posts.append(json.loads(body))

    async def refuse(body):
        raise NotAccepted("connect")

    return ctx, item, made, posts, compose, accept, refuse


def pumping(ctx, sender):
    """`at(dt)`: the clock set `dt` seconds past CTX_NOW, and one pump of `sender` at that time; what the pump
    returned."""
    def at(dt):
        ctx.clock.t = CTX_NOW + dt
        return run(sender.pump(ctx.clock.now()))
    return at


def records(ctx):
    """The `ha-notify` records of the audit, oldest first."""
    return [json.loads(r["body"]) for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify' ORDER BY seq")]


def test_a_refused_post_is_composed_again_after_5_10_20_40_then_every_60_s(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, refuse)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    tried = []
    for dt in range(0, 260):
        before = len(made)
        at(dt)
        if len(made) > before:
            tried.append(dt)
    assert tried == [0, 5, 15, 35, 75, 135, 195, 255]                      # 5, 10, 20, 40, then every 60 s
    row = sender.queued()[0]
    assert (row["attempts"], row["first_failed_at"]) == (8, CTX_NOW) and sender.sent_today(ctx.clock.now()) == 0
    assert notification(ctx.db, item["tag"]) is None                       # nothing accepted, nothing recorded

def test_an_accepted_body_writes_the_row_the_items_notified_the_count_and_one_audit_record(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, accept)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    assert at(0) == 1 and sender.queued() == [] and len(posts) == 1
    row = notification(ctx.db, item["tag"])
    assert (row["level"], row["count"], row["result"], row["first_at"], row["last_at"], row["display_digest"]) == (
        "active", 1, "sent", CTX_NOW, CTX_NOW, item["display_digest"])
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "sent"
    assert sender.sent_today(CTX_NOW) == 1
    record = json.loads(ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify'").fetchone()["body"])
    assert {name: record[name] for name in ("tag", "what", "level", "nonces", "result")} == {
        "tag": item["tag"], "what": "item", "level": "active", "nonces": ["h" * 64], "result": "sent"}
    with txn(ctx.db):
        sender.enqueue(item["tag"], "replacement", CTX_NOW + 1, line={"code": "not_sent", "args": {}})
        sender.enqueue(item["tag"], "clear", CTX_NOW + 1)
    assert at(1) == 2 and [p["op"] for p in posts] == ["notify", "notify", "clear"]     # in the order wanted
    row = notification(ctx.db, item["tag"])
    assert (row["result"], row["count"], row["cleared_at"], row["level"], row["buttons"]) == ("cleared", 2, CTX_NOW + 1,
                                                                                            "passive", "[]")
    assert sender.sent_today(CTX_NOW + 1) == 2                             # the replacement counts, the clear does not
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "cleared"  # each change to the row is the item's too
    assert [(r["what"], r["level"], r["result"], r["device_id"]) for r in records(ctx)] == [
        ("item", "active", "sent", None), ("replacement", "passive", "sent", None), ("clear", None, "sent", None)]

def test_a_row_no_longer_wanted_is_dropped_unposted_and_audited(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, lambda row, now: None, accept)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    assert at(0) == 0 and posts == [] and sender.queued() == []
    sender.compose = compose
    with txn(ctx.db):                                                      # nothing was ever accepted under the tag
        sender.enqueue(item["tag"], "replacement", CTX_NOW, line={"code": "not_sent", "args": {}})
        sender.enqueue(item["tag"], "clear", CTX_NOW)
    assert at(1) == 0 and posts == [] and sender.queued() == []
    results = [json.loads(r["body"])["result"] for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify'")]
    assert results == ["dropped", "dropped", "dropped"]
    assert made == [] and sender.sent_today(ctx.clock.now()) == 0          # and nothing was composed for the two

def test_enqueue_keeps_one_body_a_tag_and_no_text_of_an_item_in_the_queue(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, accept)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
        sender.enqueue(item["tag"], "item", CTX_NOW + 1, level="passive")            # a newer body takes its place
        sender.enqueue("52594a91128aeb51", "summary", CTX_NOW + 1)
        sender.enqueue("52594a91128aeb51", "summary", CTX_NOW + 2)
    assert [(r["what"], r["level"]) for r in sender.queued()] == [("item", "passive"), ("summary", None)]
    with txn(ctx.db):
        sender.enqueue(item["tag"], "replacement", CTX_NOW + 3, line={"code": "withdrawn", "args": {}})
    assert [r["what"] for r in sender.queued()] == ["summary", "replacement"]
    # (that no nonce is in the store is shown where bodies are composed and refused: tests/test_policy.py's
    # test_the_composed_body_issues_its_nonces_at_the_attempt_and_voids_the_tags_earlier_ones)
    dump = "\n".join(ctx.db.iterdump())
    assert item["ask"] not in dump.split("CREATE TABLE ha_queue")[1].split("CREATE")[0]
    assert [r["name"] for r in ctx.db.execute("PRAGMA table_info(ha_queue)")] == [
        "id", "tag", "what", "level", "line", "wanted_at", "attempts", "next_at", "first_failed_at"]
    assert [(r["what"], r["result"]) for r in records(ctx)] == [("item", "dropped")]   # the card the line removed
    with pytest.raises(ValueError):
        sender.enqueue(item["tag"], "card", CTX_NOW + 4)                   # no such thing to post

def test_ha_down_opens_at_120_s_of_unaccepted_posts_and_clears_on_the_first_accepted_post(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    told = []
    sender = Sender(ctx, compose, refuse, on_outage=told.append)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="time-sensitive")
    for dt in (0, 5, 15, 35, 75, 119):
        at(dt); sender.check_down(ctx.clock.now())
    assert not sender.outage() and sender.down_since(ctx.clock.now()) is None and told == []
    at(120); sender.check_down(ctx.clock.now())
    assert sender.outage() and sender.down_since(ctx.clock.now()) == CTX_NOW and told == [CTX_NOW + 120]
    notice = get_item(ctx.db, "pipe:ha-down:1")
    assert notice["ask"] == "Notifications down: Home Assistant unreachable since 14:20" and notice["stream"] is not None
    at(135); sender.check_down(ctx.clock.now())
    assert told == [CTX_NOW + 120]                                          # once an episode
    sender.post = accept
    at(195); sender.check_down(ctx.clock.now())
    assert not sender.outage() and sender.outage_ended_at() == CTX_NOW + 195 and sender.down_since(ctx.clock.now()) is None
    cleared = get_item(ctx.db, "pipe:ha-down:1")
    assert (cleared["state"], cleared["reason"]["text"]) == ("cleared", "Running again 14:23")

def test_a_failed_notify_report_holds_ha_down_for_600_s(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, accept)
    sender.note_failed_report(CTX_NOW)
    sender.check_down(CTX_NOW + 1)
    assert sender.down_since(CTX_NOW + 1) == CTX_NOW and not sender.outage()   # a report is no outage of C7.8's
    sender.check_down(CTX_NOW + 599)
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "open"
    sender.check_down(CTX_NOW + 600)
    assert sender.down_since(CTX_NOW + 600) is None and get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared"

def test_a_restart_with_unsent_rows_raises_ha_unsent_once_and_keeps_the_days_count(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    first = Sender(ctx, compose, accept)
    with txn(ctx.db):
        first.enqueue(item["tag"], "item", CTX_NOW, level="active")
    run(first.pump(CTX_NOW))                                                 # one accepted before the stop
    with txn(ctx.db):
        first.enqueue(item["tag"], "item", CTX_NOW + 1, level="passive")
        first.enqueue("0" * 16, "clear", CTX_NOW + 1)
    told = []
    again = Sender(ctx, compose, accept, on_outage=told.append)             # the gateway starts again
    assert again.at_start(CTX_NOW + 50) == 1 and again.outage() and told == [CTX_NOW + 50]
    assert get_item(ctx.db, "pipe:ha-unsent:1")["ask"] == "Gateway restarted with 1 unsent notifications"
    assert again.sent_today(CTX_NOW + 50) == 1
    assert again.down_since(CTX_NOW + 50) is None                           # an outage of C7.8's, and no `ha-down`
    assert Sender(ctx, compose, accept).at_start(CTX_NOW + 60) == 1 and get_item(ctx.db, "pipe:ha-unsent:2") is not None
    with txn(ctx.db):
        again.drop()
    assert Sender(ctx, compose, accept).at_start(CTX_NOW + 70) == 0 and get_item(ctx.db, "pipe:ha-unsent:3") is None

@pytest.mark.parametrize("n, mode", [(0, "normal"), (299, "normal"), (300, "summaries"), (449, "summaries"),
                                     (450, "health_only"), (500, "health_only")])
def test_the_mode_follows_the_days_count_which_begins_again_at_midnight_utc(tmp_path, n, mode):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, accept)
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": n}))
    assert (sender.sent_today(CTX_NOW), sender.mode(CTX_NOW)) == (n, mode)
    assert (sender.sent_today(CTX_NOW + 5990), sender.mode(CTX_NOW + 5990)) == (0, "normal")   # 2026-11-08T00:00:00Z

def test_a_refused_head_holds_the_rows_behind_it_and_a_start_tries_every_row_at_once(tmp_path):
    ctx, item, made, posts, _, accept, refuse = rig(tmp_path)

    def compose(row, now):                                                  # the summary's body is no item's
        made.append(row["what"])
        return Composed({"v": 1, "op": "notify", "tag": row["tag"], "level": row["level"] or "active", "buttons": []},
                        (), item["id"] if row["what"] == "item" else None)

    sender = Sender(ctx, compose, refuse)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="passive")
        sender.enqueue(SUMMARY_TAG, "summary", CTX_NOW)
    assert at(0) == 0 and made == ["item"]                                  # posts go in order: the summary waits
    sender.post = accept
    assert at(4) == 0 and posts == []                                       # and the card's next attempt is not due
    assert Sender(ctx, compose, accept).at_start(CTX_NOW + 4) == 2          # the gateway starts again
    assert at(4) == 2 and [p["tag"] for p in posts] == [item["tag"], SUMMARY_TAG] and not sender.outage()
    summary = notification(ctx.db, SUMMARY_TAG)
    assert (summary["item_id"], summary["level"], summary["count"], summary["result"], summary["first_at"]) == (
        None, "active", 1, "sent", CTX_NOW + 4)

def test_a_card_that_takes_a_queued_cards_place_keeps_its_place_and_its_run_of_failures(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, refuse)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
        sender.enqueue(SUMMARY_TAG, "summary", CTX_NOW)
    at(0)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW + 3, level="passive")
    assert [tuple(r)[1:] for r in sender.queued()] == [
        (item["tag"], "item", "passive", None, CTX_NOW, 1, CTX_NOW + 5, CTX_NOW),
        (SUMMARY_TAG, "summary", None, None, CTX_NOW, 0, CTX_NOW, None)]
    assert records(ctx) == []                                               # nothing was dropped

def test_drop_removes_the_rows_of_a_tag_or_of_a_kind_and_audits_each(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, accept)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
        sender.enqueue(SUMMARY_TAG, "summary", CTX_NOW)
        sender.enqueue(SUMMARY_TAG, "clear", CTX_NOW)
        assert [r["what"] for r in sender.drop(what="summary")] == ["summary"]
        assert sender.drop(tag=item["tag"], what="clear") == []
        assert [r["what"] for r in drop_queue(ctx.db, CTX_NOW + 9, tag=item["tag"])] == ["item"]
    assert [r["what"] for r in sender.queued()] == ["clear"] and sender.queued("item") == []
    assert [(r["tag"], r["what"], r["level"], r["nonces"], r["result"], r["device_id"], r["at"])
            for r in records(ctx)] == [(SUMMARY_TAG, "summary", None, [], "dropped", None, ts(CTX_NOW)),
                                       (item["tag"], "item", "active", [], "dropped", None, ts(CTX_NOW + 9))]
    assert posts == [] and made == [] and sender.sent_today(CTX_NOW) == 0

def test_a_body_accepted_while_its_row_was_dropped_is_recorded_as_sent(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)

    async def accept_as_the_queue_is_dropped(body):                          # as a revocation in mid-post does
        with txn(ctx.db):
            sender.drop()
        await accept(body)

    sender = Sender(ctx, compose, accept_as_the_queue_is_dropped)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    assert pumping(ctx, sender)(0) == 1 and sender.queued() == []
    assert notification(ctx.db, item["tag"])["result"] == "sent" and sender.sent_today(CTX_NOW) == 1
    assert [r["result"] for r in records(ctx)] == ["dropped", "sent"]

def test_ha_downs_time_is_the_failure_or_the_report_that_opened_it(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    told = []
    sender = Sender(ctx, compose, refuse, on_outage=told.append)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="time-sensitive")
    at(0)
    sender.note_failed_report(CTX_NOW + 60)                                  # a report opens it, before the 120 s
    at(120)
    assert sender.outage() and told == [CTX_NOW + 120] and sender.down_since(CTX_NOW + 120) == CTX_NOW + 60
    sender.note_failed_report(CTX_NOW + 400)                                 # a later report holds it, moves nothing
    assert sender.down_since(CTX_NOW + 700) == CTX_NOW + 60                  # the first report's 600 s are over
    sender.post = accept
    assert at(800) == 1 and not sender.outage()
    sender.check_down(CTX_NOW + 800)
    assert sender.down_since(CTX_NOW + 999) == CTX_NOW + 60                  # held to the later report's own 600 s
    assert get_item(ctx.db, "pipe:ha-down:1")["ask"] == "Notifications down: Home Assistant unreachable since 14:21"
    assert sender.down_since(CTX_NOW + 1000) is None
    sender.note_failed_report(CTX_NOW + 1000)
    assert sender.down_since(CTX_NOW + 1000) == CTX_NOW + 1000               # the next episode, by its own report

def test_a_start_keeps_an_open_ha_down_and_its_time(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, refuse)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="time-sensitive")
    at(0); at(120)
    told = []
    again = Sender(ctx, compose, refuse, on_outage=told.append)             # the gateway starts again, still unreached
    assert again.at_start(CTX_NOW + 130) == 1 and told == [CTX_NOW + 130]
    assert again.outage() and again.down_since(CTX_NOW + 130) == CTX_NOW
    assert run(again.pump(CTX_NOW + 130)) == 0 and told == [CTX_NOW + 130]   # the episode is open: it opens once

def test_an_outage_opens_with_what_on_outage_does_or_not_at_all(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    told = []

    def failing(now):
        told.append(now)
        raise RuntimeError("the policy's own failure")

    sender = Sender(ctx, compose, refuse, on_outage=failing)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    at(0)
    with pytest.raises(RuntimeError):
        at(120)
    assert not sender.outage() and sender.down_since(ctx.clock.now()) is None
    sender.on_outage = told.append
    at(121)                                                                 # the next pump opens it, and tells again
    assert sender.outage() and sender.down_since(ctx.clock.now()) == CTX_NOW and told == [CTX_NOW + 120, CTX_NOW + 121]

def test_a_card_sent_again_keeps_its_first_time_and_is_no_longer_cleared(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, accept)
    at = pumping(ctx, sender)
    for dt, what in enumerate(("item", "clear", "item")):
        with txn(ctx.db):
            sender.enqueue(item["tag"], what, CTX_NOW + dt, level=None if what == "clear" else "passive")
        assert at(dt) == 1
    row = notification(ctx.db, item["tag"])
    assert (row["first_at"], row["last_at"], row["count"], row["result"], row["cleared_at"], row["item_id"]) == (
        CTX_NOW, CTX_NOW + 2, 2, "sent", None, item["id"])
    assert sender.sent_today(CTX_NOW + 2) == 2

def test_a_refused_post_logs_the_tag_what_it_was_and_the_cause_and_nothing_else(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, refuse)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    pumping(ctx, sender)(0)
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert [{name: value for name, value in line.items() if name != "at"}
            for line in lines if line["event"].startswith("ha.")] == [
        {"event": "ha.post_failed", "tag": item["tag"], "what": "item", "cause": "connect"}]


# The fix wave of the whole-branch review (F6, M3, M5): what an attempt came to is stamped when it ended; an attempt
# that an error ends is one not accepted; a body accepted and not recorded is never posted again; and an outage with
# nothing left queued ends.

def lines(caplog, prefix="ha."):
    """The log lines whose event begins with `prefix`, oldest first, each without its time."""
    found = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return [{name: value for name, value in line.items() if name != "at"}
            for line in found if line["event"].startswith(prefix)]


def test_what_a_post_came_to_is_stamped_when_the_post_ended_not_when_the_step_began(tmp_path):
    ctx, item, made, posts, _, accept, refuse = rig(tmp_path)
    composed_at = []

    def compose(row, now):
        composed_at.append(now)
        return Composed({"v": 1, "op": "notify", "tag": row["tag"], "level": row["level"] or "active", "buttons": []},
                        (), item["id"] if row["what"] == "item" else None)

    async def times_out(body):                                              # the call's whole 10 s, and no reply
        ctx.clock.t += 10
        raise NotAccepted("timeout")

    async def slow(body):
        ctx.clock.t += 10
        await accept(body)

    sender = Sender(ctx, compose, times_out)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
        sender.enqueue(SUMMARY_TAG, "summary", CTX_NOW)
    assert run(sender.pump(CTX_NOW)) == 0
    head = sender.queued()[0]
    assert (head["first_failed_at"], head["next_at"]) == (CTX_NOW + 10, CTX_NOW + 15)   # 5 s from the refusal
    assert run(sender.pump(CTX_NOW + 14)) == 0 and len(composed_at) == 1    # what is due is judged by the step's time
    sender.post = slow
    ctx.clock.t = CTX_NOW + 15
    assert run(sender.pump(CTX_NOW + 15)) == 2
    assert composed_at[1:] == [CTX_NOW + 15, CTX_NOW + 25]                  # the second body, made after the first post
    assert [notification(ctx.db, tag)["last_at"] for tag in (item["tag"], SUMMARY_TAG)] == [CTX_NOW + 25, CTX_NOW + 35]
    assert [r["at"] for r in records(ctx)] == [ts(CTX_NOW + 25), ts(CTX_NOW + 35)]


def test_a_body_whose_making_fails_is_an_attempt_not_accepted_counted_backed_off_and_said(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)

    def failing(row, now):
        made.append(row["what"])
        if row["what"] == "item":
            raise KeyError("the text of an error is never logged")
        return compose(row, now)

    sender = Sender(ctx, failing, accept)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
        sender.enqueue(SUMMARY_TAG, "summary", CTX_NOW)
    tried = []
    for dt in range(0, 121):
        before = len(made)
        assert at(dt) == 0
        sender.check_down(ctx.clock.now())
        if len(made) > before:
            tried.append(dt)
    assert tried == [0, 5, 15, 35, 75] and made == ["item"] * 5             # C7.9's waits; the row behind it waits
    row = sender.queued()[0]
    assert (row["attempts"], row["first_failed_at"]) == (5, CTX_NOW) and posts == []
    assert sender.outage() and sender.down_since(ctx.clock.now()) == CTX_NOW   # and at 120 s the outage is said
    assert get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None
    assert lines(caplog) == [{"event": "ha.post_failed", "tag": item["tag"], "what": "item", "cause": "error",
                              "error": "keyerror"}] * 5


def test_a_post_that_raises_anything_else_is_an_attempt_not_accepted(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)

    async def breaks(body):
        raise UnicodeError("a class the webhook's call was never to raise")

    sender = Sender(ctx, compose, breaks)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    assert at(0) == 0 and at(1) == 0 and made == ["item"]
    row = sender.queued()[0]
    assert (row["attempts"], row["next_at"], row["first_failed_at"]) == (1, CTX_NOW + 5, CTX_NOW)
    assert lines(caplog) == [{"event": "ha.post_failed", "tag": item["tag"], "what": "item", "cause": "error",
                              "error": "unicodeerror"}]


def test_a_body_accepted_and_not_recorded_is_never_posted_again_and_its_record_is_tried_alone(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, item, made, posts, _, accept, refuse = rig(tmp_path)

    def compose(row, now):                                                  # the summary's body is no item's
        made.append(row["what"])
        return Composed({"v": 1, "op": "notify", "tag": row["tag"], "level": row["level"] or "active", "buttons": []},
                        (), item["id"] if row["what"] == "item" else None)

    sender = Sender(ctx, compose, accept)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
        sender.enqueue(SUMMARY_TAG, "summary", CTX_NOW)
    ctx.db.execute("PRAGMA query_only = ON")                                # the store takes no write: full, or locked
    try:
        went = [at(dt) for dt in range(0, 15)]
    finally:
        ctx.db.execute("PRAGMA query_only = OFF")
    assert went == [0] * 15 and len(posts) == 1 and made == ["item"]        # posted once, and nothing behind it
    assert sender.sent_today(ctx.clock.now()) == 0
    assert notification(ctx.db, item["tag"]) is None and len(sender.queued()) == 2
    assert lines(caplog) == [{"event": "ha.record_failed", "tag": item["tag"], "what": "item",
                              "error": "operationalerror"}] * 2             # at 0 and, 5 s on, at 5: the next is at 15
    assert at(15) == 2                                                      # the record, then the row behind it
    assert [p["tag"] for p in posts] == [item["tag"], SUMMARY_TAG] and sender.queued() == []
    row = notification(ctx.db, item["tag"])
    assert (row["count"], row["first_at"], row["last_at"]) == (1, CTX_NOW, CTX_NOW)   # when it was accepted
    assert sender.sent_today(ctx.clock.now()) == 2
    assert [(r["what"], r["result"], r["at"]) for r in records(ctx)] == [("item", "sent", ts(CTX_NOW)),
                                                                         ("summary", "sent", ts(CTX_NOW + 15))]


def test_a_refusal_the_store_cannot_keep_is_backed_off_all_the_same(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, refuse)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    ctx.db.execute("PRAGMA query_only = ON")
    try:
        tried = []
        for dt in range(0, 20):
            before = len(made)
            at(dt)
            if len(made) > before:
                tried.append(dt)
    finally:
        ctx.db.execute("PRAGMA query_only = OFF")
    assert tried == [0, 5, 15]                                              # not at every step: the waits, in memory
    assert sender.queued()[0]["attempts"] == 0                              # the row is as the store last took it
    at(35)
    assert sender.queued()[0]["attempts"] == 1 and made == ["item"] * 4     # and the store, back, counts from there


def test_an_outage_ends_when_nothing_is_left_queued_though_no_post_was_accepted(tmp_path):
    ctx, item, made, posts, compose, accept, refuse = rig(tmp_path)
    sender = Sender(ctx, compose, refuse)
    at = pumping(ctx, sender)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="time-sensitive")
    for dt in (0, 5, 15, 35, 75, 120):
        at(dt); sender.check_down(ctx.clock.now())
    assert sender.outage() and get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None
    sender.compose = lambda row, now: None                                  # its item has left the stream meanwhile
    at(135); sender.check_down(ctx.clock.now())
    assert sender.queued() == [] and posts == []                            # dropped unposted: none is unaccepted now
    assert not sender.outage() and sender.outage_ended_at() == CTX_NOW + 135
    assert sender.down_since(ctx.clock.now()) is None
    cleared = get_item(ctx.db, "pipe:ha-down:1")
    assert (cleared["state"], cleared["reason"]["text"]) == ("cleared", "Running again 14:22")
    again = Sender(ctx, compose, accept)                                    # and a start's outage ends the same way
    with txn(ctx.db):
        again.enqueue(item["tag"], "item", CTX_NOW + 200, level="active")
    assert again.at_start(CTX_NOW + 200) == 1 and again.outage()
    again.compose = lambda row, now: None
    ctx.clock.t = CTX_NOW + 201
    assert run(again.pump(CTX_NOW + 201)) == 0 and not again.outage() and again.outage_ended_at() == CTX_NOW + 201
