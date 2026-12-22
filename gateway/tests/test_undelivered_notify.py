"""What John is told when the tries of an answer end (the contracts' C8.21, C7.8, C7.2; CC-167): exactly one
notification for that question, the notice's where the notice was raised and sent, and else the question's own as
it comes back, with its line of the answer that was not delivered; and none again while the question merely
stands. Measured on the fixture: a Claude session's scripted dialog (`tests.test_claude_answer`), the gateway's
own engine, tries and notifier, Home Assistant's posts recorded and the fleet's fake push service."""
import dataclasses
import json

import pytest

from agent_inbox import redelivery
from agent_inbox.clock import ts
from agent_inbox.config import HaConfig, parse_webhook
from agent_inbox.notify import compose, policy
from agent_inbox.notify.notifier import Notifier
from agent_inbox.readers import claudenative
from agent_inbox.redelivery import NOTICE_AFTER_S
from agent_inbox.store import meta_set, txn
from tests.helpers import CTX_NOW, HA_SECRET_SHA256, ha_step, run
from tests.test_claude_answer import made, state
from tests.test_claudenative import SID, lines
from tests.test_native_answer import answer
from tests.test_redelivery import SCROLLED, notices, turn

LINE = f"Not delivered: {SCROLLED}"


def notifying(ctx):
    """`ctx` with its notifier on, as `tests.helpers.ha_ctx` makes one, and the list its posts are recorded in."""
    ha = HaConfig(host="127.0.0.1", secret_sha256=HA_SECRET_SHA256, user_id="devuser", watch_id="dev-watch",
                  iphone=ctx.device, webhook_pin=None, webhook_http=True)
    ctx.cfg = dataclasses.replace(ctx.cfg, ha=ha)
    with txn(ctx.db):
        meta_set(ctx.db, "ha_on_since", repr(CTX_NOW - 1))
        meta_set(ctx.db, "ha_on_device", ha.iphone)
    posts = []

    async def record(body):
        posts.append(json.loads(body))
    ctx.notifier = Notifier(ctx, parse_webhook("http://127.0.0.1:7445/api/webhook/" + "w" * 32), post=record)
    return posts


def read(ctx, pane):
    ctx.pinative.now = {SID: (claudenative.judge(lines(*pane.entries), whole=True), CTX_NOW)}
    ctx.sources.now = ctx.clock.now()                                # the tick is at the test's clock
    run(ctx.engine.tick())


def told(posts, tag):
    return [(post["op"], post.get("level"), (post.get("body") or "").split("\n")[0]) for post in posts
            if post["tag"] == tag]


def ended(tmp_path, monkeypatch, *, read_before=True):
    """A question that was notified once, then answered from the app, its answer's tries ended at once with the
    pane scrolled: `(ctx, pane, posts, tag)`, the posts so far taken out of the list."""
    monkeypatch.setattr(redelivery, "NOT_DELIVERED_FINAL", frozenset({"scrolled"}))
    ctx, pane, item = made(tmp_path)
    posts = notifying(ctx)
    ha_step(ctx)
    ha_step(ctx, 20)
    assert told(posts, item["tag"]) == [("notify", "active", "Which store shall the index use?")]
    del posts[:]
    pane.mode = "1"
    if not read_before:
        ctx.pinative.now = {}
    answer(ctx, item, "2")
    monkeypatch.setattr(redelivery, "NOT_DELIVERED_FINAL", frozenset())
    assert state(ctx) == ("undelivered", None, "not_delivered")
    ctx.presence.clear()                                             # he has put the phone down
    return ctx, pane, posts, item["tag"]


def test_a_question_that_comes_back_is_notified_once_with_its_line_and_no_notice_is(tmp_path, monkeypatch):
    ctx, pane, posts, tag = ended(tmp_path, monkeypatch)
    ha_step(ctx, 5)
    assert posts == [] and notices(ctx) == []                        # nothing at the tries' end by itself
    ha_step(ctx, policy.WINDOW_S)                                    # past its group's window: a first place again
    read(ctx, pane)
    assert state(ctx) == ("open", "blocking", None)
    ha_step(ctx)
    ha_step(ctx, 19)
    assert posts == []                                               # its 20 s, as any arrival's
    ha_step(ctx, 1)
    assert [post["tag"] for post in posts] == [tag]
    assert (posts[0]["op"], posts[0]["level"]) == ("notify", "active")
    assert posts[0]["body"].split("\n")[:2] == [LINE, "Which store shall the index use?"]
    assert [button["kind"] for button in posts[0]["buttons"]] == ["later", "open"]
    for dt in (5, 60, 3600):                                         # and none again while it merely stands
        read(ctx, pane)
        ha_step(ctx, dt)
    assert len(posts) == 1 and turn(ctx, NOTICE_AFTER_S) == [] and notices(ctx) == []
    ha_step(ctx, 60)
    assert len(posts) == 1


def test_a_return_inside_its_groups_window_takes_a_quiet_place_as_any_arrival_there_does(tmp_path, monkeypatch):
    ctx, pane, posts, tag = ended(tmp_path, monkeypatch)             # its own first card was three minutes ago at most
    read(ctx, pane)
    ha_step(ctx)
    ha_step(ctx, 20)
    assert [(op, level, first) for op, level, first in told(posts, tag)] == [("notify", "passive", LINE)]


def test_a_question_whose_notice_was_sent_is_not_notified_again_when_it_comes_back(tmp_path, monkeypatch):
    ctx, pane, posts, tag = ended(tmp_path, monkeypatch, read_before=False)
    assert turn(ctx, NOTICE_AFTER_S) == []                           # the question did not come back: its notice
    [notice] = notices(ctx)
    ha_step(ctx)
    ha_step(ctx, 20)
    assert told(posts, notice["tag"]) == [
        ("notify", "time-sensitive", f"Your answer 2 to claude-work was not delivered: {SCROLLED}")]
    read(ctx, pane)
    assert state(ctx) == ("open", "blocking", None) and notices(ctx) == []
    for dt in (5, 20, 60, 3600):
        ha_step(ctx, dt)
    assert told(posts, tag) == []                                    # the one notification was the notice's
    assert [op for op, _, _ in told(posts, notice["tag"])] == ["notify", "clear"]   # and its card went, no line (J261)


def test_a_notice_that_goes_before_it_fell_due_leaves_the_one_notification_to_the_question(tmp_path, monkeypatch):
    ctx, pane, posts, tag = ended(tmp_path, monkeypatch, read_before=False)
    assert turn(ctx, NOTICE_AFTER_S) == []
    [notice] = notices(ctx)
    ha_step(ctx)                                                     # seen, and waiting out its 20 s
    read(ctx, pane)                                                  # the question is back within them
    for dt in (5, 15, 20, 60):
        ha_step(ctx, dt)
    assert told(posts, notice["tag"]) == []
    assert [(op, first) for op, _, first in told(posts, tag)] == [("notify", LINE)]


def test_a_late_notice_that_was_sent_is_the_one_notification_too(tmp_path, monkeypatch):
    ctx, pane, posts, tag = ended(tmp_path, monkeypatch)
    assert turn(ctx, NOTICE_AFTER_S) == []                           # the question did not come back: its notice
    [notice] = notices(ctx)
    ha_step(ctx)
    ha_step(ctx, 20)
    assert [op for op, _, _ in told(posts, notice["tag"])] == ["notify"]
    read(ctx, pane)
    for dt in (5, 20, 60):
        ha_step(ctx, dt)
    assert state(ctx)[0] == "open" and told(posts, tag) == []


def test_presence_holds_the_returning_questions_notification_as_any_blocking_ones(tmp_path, monkeypatch):
    ctx, pane, posts, tag = ended(tmp_path, monkeypatch)
    read(ctx, pane)
    ctx.presence["a-device"] = {"foreground": True, "touched_at": ts(ctx.clock.now())}   # he is at the app
    ha_step(ctx)
    ha_step(ctx, 20)
    assert told(posts, tag) == []
    ctx.presence.clear()
    ha_step(ctx, 5)
    assert [op for op, _, _ in told(posts, tag)] == ["notify"]


def test_the_push_carrier_takes_the_same_one_decision(tmp_path):
    """Web push alone, no Home Assistant: a Pi question's own item, stored as its shaper makes it, and the tries'
    end and the return made by the store's own writers (`redelivery.keep`, `lifecycle.reopen`,
    `redelivery.returned`), since the scripted panes are production's and the fake push service development's."""
    from agent_inbox.lifecycle import reopen
    from agent_inbox.readers.pinative import Reading
    from agent_inbox.store import get_item, put_item
    from tests import test_piasks as pi
    from tests.helpers import push_ctx, pushes
    ctx, _, (browser,) = push_ctx(tmp_path)
    ctx.pinative = type("Reader", (), {"readings": lambda self: {pi.SID: (Reading("pending", pi.ASKED), CTX_NOW)}})()
    item = put_item(ctx.db, {**pi.shaped(), "stream": "blocking"}, ctx.clock.now(), ctx.tag_key)
    ha_step(ctx)
    ha_step(ctx, 20)
    assert [device for device, _ in pushes(ctx)] == [browser]       # the question's first card
    given = {"choice": "2", "text": None, "by": "app", "device_id": browser, "answer_id": "a-1", "hold_id": None,
             "due_at": None, "receipt": None}
    with txn(ctx.db):
        sending = put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "sending", "stream": None,
                                    "answer": given}, ctx.clock.now(), ctx.tag_key)
        redelivery.keep(ctx, sending, {"device_id": browser, "answer_id": "a-1"}, "at_terminal", ctx.clock.now())
    assert get_item(ctx.db, item["id"])["state"] == "undelivered"
    assert [one for one in ctx.db.execute("SELECT id FROM items WHERE id LIKE 'pipe:not-delivered:%'")] == []
    for dt in (5, 20, 60):
        ha_step(ctx, dt)
    assert len(pushes(ctx)) == 1                                     # nothing at the tries' end by itself
    back = put_item(ctx.db, reopen(get_item(ctx.db, item["id"])), ctx.clock.now(), ctx.tag_key)
    redelivery.returned(ctx, back, ctx.clock.now())
    ha_step(ctx)
    ha_step(ctx, 20)
    sent = [payload for _, payload in pushes(ctx)]
    assert len(sent) == 2 and "Not delivered: answer at the terminal" in json.dumps(sent[1])
    for dt in (60, 3600):
        ha_step(ctx, dt)
    assert len(pushes(ctx)) == 2                                     # and none again while it stands


# The body's first line.

def body(item):
    return compose._body(item, "America/Los_Angeles")


def receipted(item, state="undelivered", text=LINE, **more):
    return {**item, "answer": {"choice": "2", "receipt": {"state": state, "code": "scrolled", "text": text}}, **more}


def test_the_body_begins_with_the_line_of_an_answer_that_was_not_delivered_only_on_a_question_that_is_back(tmp_path):
    ctx, pane, item = made(tmp_path)
    plain = body(item)
    assert plain.split("\n")[0] == "Which store shall the index use?"
    assert body(receipted(item)) == LINE + "\n" + plain
    assert body(receipted(item, state="retrying")) == plain          # an answer still on its way says nothing here
    assert body(receipted(item, state="recorded")) == plain
    assert body(receipted(item, text=None)) == plain and body(receipted(item, text="")) == plain
    assert body({**receipted(item), "state": "undelivered"}) == plain  # nor a question that is not open
    assert body({**item, "answer": {"choice": "2", "receipt": None}}) == plain


@pytest.mark.parametrize("fits", [True, False])
def test_a_body_that_the_line_makes_too_long_falls_back_as_any_does(tmp_path, fits):
    ctx, pane, item = made(tmp_path)
    long = receipted(item, text="Not delivered: " + "x" * (40 if fits else 4000))
    post = compose.compose_item(long, level="active", key=ctx.tag_key, tz=ctx.cfg.tz, issue=lambda *a: "n" * 22,
                                origin=ctx.cfg.origin)
    assert post["body"].startswith("Not delivered: x") is fits
