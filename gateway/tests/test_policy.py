"""The notifier's loop and the policy's first part (design §9.1, §9.2, §12.11; C7.7, C7.8; CC-64): which items notify,
the 20 s debounce, presence, what turning the notifier on does to what waited, and the notifier's health. Each test
stands on `ha_ctx`: a development context of the fixture fleet with an enrolled iPhone and a notifier whose posts are
recorded in `posts`, and time is the context's clock, moved by `step`."""
import asyncio
import json
import logging
from dataclasses import replace
from functools import partial

from agent_inbox.clock import ts
from agent_inbox.health import NOTIFIER_OFF, Notices
from agent_inbox.lifecycle import close
from agent_inbox.notify.notifier import Notifier
from agent_inbox.notify.policy import DEBOUNCE_S, PRESENCE_S, level_of, present
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.store import get_item, meta_get, put_item, txn
from tests.helpers import ARES, contract_blocks, ha_burst, ha_ctx, ha_due, ha_step, poll, run, until

D1 = json.loads(contract_blocks("1.7")[0])


async def refuse(body):
    raise NotAccepted("connect")


def test_which_items_notify():
    d1 = json.loads(contract_blocks("1.7")[0])
    assert level_of(d1) == "blocking"
    assert level_of({**d1, "blocking": {"value": False, "how": None, "blocks": None}}) is None
    assert level_of({**d1, "kind": "notice"}) is None and level_of({**d1, "kind": "chat"}) == "blocking"
    assert level_of({**d1, "stream": None}) is None
    health = {**d1, "kind": "notice", "blocking": {"value": False, "how": None, "blocks": None},
              "time_sensitive": {"value": True, "how": "health"}}
    assert level_of({**health, "id": "pipe:scanner-silent:1"}) == "time-sensitive"
    assert level_of({**health, "id": "pipe:ha-refused:2"}) == "time-sensitive"
    assert level_of({**health, "id": "pipe:ha-down:3"}) is None             # it cannot carry word of its own failure


def test_an_item_notifies_20_s_after_the_store_first_holds_it(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step(); step(19)
    assert posts == [] and ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "waiting"
    step(1)
    assert len(posts) == 1 and posts[0]["tag"] == item["tag"] and posts[0]["level"] == "active"
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "sent"
    step(60); step(3600)
    assert len(posts) == 1                                                  # an item notifies once


def test_an_item_that_resolves_within_20_s_never_notifies(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step(); step(19)
    with txn(ctx.db):
        put_item(ctx.db, close(item, "resolved_elsewhere", "answered_in_pane", ctx.clock.now(), ctx.cfg.tz), ctx.clock.now(),
                 ctx.tag_key)
    step(1); step(30)
    assert posts == [] and get_item(ctx.db, item["id"])["notified"] is None and ctx.notifier.sender.queued() == []


def test_presence_holds_a_blocking_item_and_never_a_time_sensitive_one(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx, asker={**D1["asker"], "session_id": ARES})
    touched = lambda dt: {"foreground": True, "touched_at": ts(ctx.clock.now() + dt)}
    ctx.presence["7c1e2b9a40d3"] = touched(0)
    step(); step(20)
    assert posts == [] and ctx.db.execute("SELECT held FROM ha_arrivals").fetchone()["held"] == 1
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2)                    # a time-sensitive notice, John still present
    ctx.presence["7c1e2b9a40d3"] = touched(0)
    step(); step(20)
    assert [p["level"] for p in posts] == ["time-sensitive"]
    step(41)                                                                # 61 s after the touch: presence has lapsed
    assert [p["tag"] for p in posts][-1] == item["tag"] and len(posts) == 2
    assert present(ctx, item, ctx.clock.now()) is False
    ctx.presence["7c1e2b9a40d3"] = {"foreground": False, "touched_at": ts(ctx.clock.now())}
    assert present(ctx, item, ctx.clock.now()) is False                     # an app left open does not count


def test_a_viewer_at_the_items_session_is_presence(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    item = poll(ctx, asker={**D1["asker"], "session_id": ARES})
    session = ctx.catalog.session(ARES)
    monkeypatch.setattr(ctx.catalog, "session", lambda sid: replace(session, viewer_activity=(ctx.clock.now() - 59,)))
    assert present(ctx, item, ctx.clock.now()) and not present(ctx, item, ctx.clock.now() + 2)


def test_nothing_already_in_the_stream_notifies_when_the_notifier_turns_on(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = 'ha_on_since'")       # as at a first start with the keys written
    old = poll(ctx)
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    step(); step(30)
    assert posts == [] and meta_get(ctx.db, "ha_on_since") is not None
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_arrivals")} == {"settled"}
    new = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    step(); step(20)
    assert [p["tag"] for p in posts] == [new["tag"]] and get_item(ctx.db, old["id"])["notified"] is None


def test_a_debounce_that_ran_out_while_the_gateway_was_stopped_falls_due_at_the_start(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step(); step(5)
    again = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)   # a restart: the store is all it has
    ctx.notifier = again
    ctx.clock.t += 600
    again.at_start(ctx.clock.now())
    run(again.step())
    assert [p["tag"] for p in posts] == [item["tag"]]
    assert get_item(ctx.db, "pipe:ha-unsent:1") is None                     # a pending debounce is no row of the queue


def test_the_notifier_is_off_while_the_iphone_is_not_an_active_ios_device(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    poll(ctx)
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
    step(); step(30)
    assert not ctx.notifier.on() and posts == [] and ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals").fetchone()[0] == 0
    assert meta_get(ctx.db, "ha_on_since") is None
    assert ctx.notifier.health(ctx.clock.now()) == {"state": "off", "since": None, "sent_today": 0, "limit": 500,
                                                    "mode": "normal"}
    prod, _ = ha_ctx(tmp_path / "prod", env="prod")
    with txn(prod.db):
        prod.db.execute("UPDATE devices SET platform = 'simulator' WHERE device_id = ?", (prod.cfg.ha.iphone,))
    assert not prod.notifier.on()                                           # production takes `ios` alone


def test_the_composed_body_issues_its_nonces_at_the_attempt_and_voids_the_tags_earlier_ones(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    ctx.notifier.sender.post = refuse
    step(); step(20); step(5)                                               # two attempts, two bodies
    rows = ctx.db.execute("SELECT state, COUNT(*) AS n FROM ha_nonces WHERE tag = ? GROUP BY state", (item["tag"],))
    assert {r["state"]: r["n"] for r in rows} == {"void": 3, "unused": 3}


def test_ha_ctx_lets_the_launcher_be_called(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    assert ctx.cfg.tmux_tmpdir.is_dir()                                     # else call_launcher runs nothing in development
    prod, _ = ha_ctx(tmp_path / "prod", env="prod")
    assert prod.cfg.tmux_tmpdir is None                                     # production has none to make


def test_a_waiting_row_from_before_the_notifier_went_off_never_falls_due(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    poll(ctx)
    step()
    assert ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "waiting"
    def iphone(state):
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET state = ? WHERE device_id = ?", (state, ctx.cfg.ha.iphone))
    iphone("revoked"); step()                                               # off: the moment it was on is forgotten
    assert meta_get(ctx.db, "ha_on_since") is None
    iphone("active"); step(); step(30)                                      # on again: what waited never falls due
    assert posts == [] and ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "settled"


# Beyond the brief: the rest of the arrivals' rules, the notices in the loop, the step while the notifier is off, the
# composer's drop, the loop itself, and the helpers `ha_due` and `ha_burst`.

def arrivals(ctx):
    """The rows of `ha_arrivals` as `{item_id: (state, held)}`."""
    return {r["item_id"]: (r["state"], r["held"]) for r in ctx.db.execute("SELECT * FROM ha_arrivals")}


def records(ctx):
    """The `ha-notify` records of the audit as `(tag, result, nonces)`, oldest first."""
    rows = ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify' ORDER BY seq")
    return [(body["tag"], body["result"], len(body["nonces"])) for body in (json.loads(r["body"]) for r in rows)]


def test_the_numbers_are_c7_8s():
    assert (DEBOUNCE_S, PRESENCE_S, Notifier.STEP_S) == (20.0, 60.0, 1.0)


def test_items_that_fall_due_together_are_posted_in_the_order_of_their_since_then_their_id(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    late = poll(ctx, item_id="qna:000000000009", since=ts(ctx.clock.now() - 10))
    early = poll(ctx, item_id="qna:00000000000a", since=ts(ctx.clock.now() - 30))  # stored second, asked first
    ha_due(ctx)
    assert [p["tag"] for p in posts] == [early["tag"], late["tag"]]
    del posts[:]
    burst = ha_burst(ctx, 3, start=0x20)                                    # one `since`: the ids decide
    assert [(item["id"], item["asker"]["session_id"]) for item in burst] == [
        ("qna:000000000020", ARES), ("qna:000000000021", ARES), ("qna:000000000022", ARES)]
    ha_due(ctx)
    assert [p["tag"] for p in posts] == [item["tag"] for item in burst]


def test_the_20_s_run_from_the_moment_an_item_is_first_one_that_notifies(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    quiet = poll(ctx, blocking={"value": False, "how": None, "blocks": None})
    step(); step(100)
    assert arrivals(ctx) == {} and posts == []                              # in the stream, and not one that notifies
    with txn(ctx.db):
        put_item(ctx.db, {**quiet, "blocking": D1["blocking"]}, ctx.clock.now(), ctx.tag_key)
    step(); step(19)
    assert arrivals(ctx) == {quiet["id"]: ("waiting", 0)} and posts == []
    step(1)
    assert [p["tag"] for p in posts] == [quiet["tag"]]


def test_a_waiting_item_that_notifies_no_longer_is_settled_with_nothing_sent(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step(); step(5)
    with txn(ctx.db):
        put_item(ctx.db, {**item, "blocking": {"value": False, "how": None, "blocks": None}}, ctx.clock.now(),
                 ctx.tag_key)
    step()
    assert arrivals(ctx) == {item["id"]: ("settled", 0)}
    with txn(ctx.db):
        put_item(ctx.db, {**item, "blocking": D1["blocking"]}, ctx.clock.now(), ctx.tag_key)
    step(); step(60)
    assert posts == [] and ctx.notifier.sender.queued() == []               # its one arrival is spent


def test_an_item_that_comes_back_into_the_stream_gets_nothing_more(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    ha_due(ctx)
    assert len(posts) == 1
    notified = get_item(ctx.db, item["id"])
    with txn(ctx.db):
        put_item(ctx.db, close(notified, "marked_read", "marked_read", ctx.clock.now(), ctx.cfg.tz), ctx.clock.now(),
                 ctx.tag_key)
    step(5)
    with txn(ctx.db):                                                       # Mark read's 4 hours are over
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "open", "stream": "blocking", "reason": None},
                 ctx.clock.now(), ctx.tag_key)
    step(); step(60)
    assert get_item(ctx.db, item["id"])["stream"] == "blocking" and len(posts) == 1


def test_a_touch_ahead_of_the_clock_and_a_report_without_a_touch_are_no_presence(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    item = poll(ctx)
    now = ctx.clock.now()
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": ts(now + 59)}
    assert present(ctx, item, now)                                          # a clock a little ahead is a touch still
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": ts(now + 60)}
    assert not present(ctx, item, now)                                      # a bad clock holds nothing back for good
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": None}
    assert not present(ctx, item, now)
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": ts(now - 59.999)}
    assert present(ctx, {**item, "asker": {**item["asker"], "session_id": None}}, now)  # the app, whatever the session
    ctx.catalog = None
    assert present(ctx, item, now)


def test_an_ha_down_notice_is_never_noted_or_sent_and_the_other_notices_are(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    ctx.notifier.sender.note_failed_report(ctx.clock.now())
    step()                                                                  # the step's upkeep opens `ha-down`
    down = get_item(ctx.db, "pipe:ha-down:1")
    assert down["stream"] is not None and down["time_sensitive"]["value"] is True
    assert ctx.notifier.health(ctx.clock.now())["state"] == "down"
    unsent = Notices(ctx).once("ha-unsent", ctx.clock.now(), n=2)
    step(); step(20)
    assert arrivals(ctx) == {unsent["id"]: ("settled", 0)}
    assert [(p["tag"], p["level"]) for p in posts] == [(unsent["tag"], "time-sensitive")]
    step(580)                                                               # 600 s after the report: the episode ends
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared"
    assert ctx.notifier.health(ctx.clock.now())["state"] == "ok"


def test_a_step_that_is_off_keeps_ha_down_up_to_date_and_the_health_stays_off(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
    ctx.notifier.sender.note_failed_report(ctx.clock.now())
    step()
    assert get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None         # a report's `ha-down` opens while off too
    assert ctx.notifier.health(ctx.clock.now()) == NOTIFIER_OFF and arrivals(ctx) == {}
    step(600)
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared" and posts == []


def test_the_notifier_is_off_with_no_configuration_and_for_a_device_the_roster_lacks(tmp_path):
    ctx, posts = ha_ctx(tmp_path, iphone="0123456789ab")                    # no device of the roster
    assert not ctx.notifier.on()
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=ctx.db.execute("SELECT device_id FROM devices")
                                          .fetchone()["device_id"]))
    assert ctx.notifier.on()
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET platform = 'simulator'")
    assert ctx.notifier.on()                                                # development takes the Simulator's iPhone
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET platform = 'ipados'")
    assert not ctx.notifier.on()
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET platform = 'ios', state = 'pending'")
    assert not ctx.notifier.on()
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'active'")
    ctx.cfg = replace(ctx.cfg, ha=None)
    assert not ctx.notifier.on() and ctx.notifier.health(ctx.clock.now()) == NOTIFIER_OFF


def test_a_queued_notification_whose_item_has_left_the_stream_is_dropped_with_no_nonce_issued(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    ctx.notifier.sender.post = refuse
    step(); step(20)                                                        # due, composed once, refused
    assert records(ctx) == [] and ctx.db.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 3
    with txn(ctx.db):
        put_item(ctx.db, close(item, "resolved_elsewhere", "answered_in_pane", ctx.clock.now(), ctx.cfg.tz),
                 ctx.clock.now(), ctx.tag_key)
    step(5)
    assert ctx.notifier.sender.queued() == [] and records(ctx) == [(item["tag"], "dropped", 0)]
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 3  # none for a body that was not made
    assert get_item(ctx.db, item["id"])["notified"] is None


def test_an_accepted_body_is_audited_with_the_hashes_of_the_nonces_it_carries(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    item = poll(ctx)
    ha_due(ctx)
    (record,) = [json.loads(r["body"]) for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify'")]
    kept = {r["hash"] for r in ctx.db.execute("SELECT hash FROM ha_nonces WHERE tag = ? AND state = 'unused'",
                                              (item["tag"],))}
    assert set(record["nonces"]) == kept and len(kept) == 3 and record["result"] == "sent"
    assert get_item(ctx.db, item["id"])["notified"]["buttons"] == ["1", "2", "3", "open"]


def test_without_a_post_of_its_own_the_notifier_posts_to_its_webhook(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    called = []

    async def post(hook, ha, body):
        called.append((hook, ha, body))

    monkeypatch.setattr("agent_inbox.notify.webhook.post", post)
    run(Notifier(ctx, ctx.notifier.hook).sender.post(b"{}"))
    assert called == [(ctx.notifier.hook, ctx.cfg.ha, b"{}")] and posts == []


def test_the_loop_steps_at_each_word_on_the_bus_and_goes_on_after_a_step_that_fails(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts = ha_ctx(tmp_path)
    notifier = ctx.notifier
    notifier.STEP_S = 3600.0                                                # so that only a word, or the stop, ends a wait
    steps, whole_step = [], notifier.step

    async def step(now=None):
        steps.append(ctx.clock.now())
        if len(steps) == 2:
            raise RuntimeError("the text of an error is never logged")
        await whole_step(now)

    notifier.step = step

    async def at_each_word(done):
        """Say a word on the bus at each look, until `done()`."""
        await until(lambda: ctx.bus.notify() or done(), timeout=60)

    async def main():
        stop = asyncio.Event()
        loop = asyncio.create_task(notifier.run(stop))
        await until(lambda: len(steps) == 1, timeout=60)                    # the first step waits for nothing
        item = poll(ctx)
        await at_each_word(lambda: len(steps) >= 2)                         # the step that fails
        await at_each_word(lambda: arrivals(ctx) == {item["id"]: ("waiting", 0)})  # and the next one runs
        stop.set()
        await asyncio.wait_for(loop, 60)

    run(main())
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    failed = [{k: v for k, v in line.items() if k != "at"} for line in lines if line["event"] == "notifier.step_failed"]
    assert failed == [{"event": "notifier.step_failed", "error": "runtimeerror"}]


def test_the_stop_ends_the_loops_wait_at_once(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    ctx.notifier.STEP_S = 3600.0
    steps, whole_step = [], ctx.notifier.step

    async def step(now=None):
        await whole_step(now)
        steps.append(ctx.clock.now())

    ctx.notifier.step = step

    async def main():
        stop = asyncio.Event()
        loop = asyncio.create_task(ctx.notifier.run(stop))
        await until(lambda: steps, timeout=60)                              # its first step done, it waits: no word comes
        stop.set()
        await asyncio.wait_for(loop, 60)                                    # with 3,600 s of its wait left

    run(main())
    assert len(steps) == 1
