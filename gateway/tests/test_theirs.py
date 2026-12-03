"""What a conductor or a steward asks or says is counted nowhere and notified by nothing (John's word of
2026-12-03: "Just omit all conductor and steward messages altogether"; the contracts' C2.6 and C7.8). The page lists
no row for such an item (web/src/core/stream/model.ts, `said`), and here the gateway holds the same with no page at
all: the counts that sync and the event stream serve, the push's badge, Health's rows of a host, and every step of
the notifier, a card, a place, a re-page, a fresh card and the summary. The item itself is served as before, its
`stream` its state's, since the Fleet's own screens of a steward and a conductor list their questions by it."""
import json
from dataclasses import replace
from functools import partial

import pytest

from agent_inbox import health
from agent_inbox.api.reads import current_counts
from agent_inbox.lifecycle import SAID_SOURCES, SAID_SQL, counts, said, stream_of
from agent_inbox.model import blank_item
from agent_inbox.notify.policy import level_of, summarized
from agent_inbox.shape.chats import shape_conductor_chat, shape_session_chat
from agent_inbox.store import get_item, notification, open_items, put_item, txn
from tests.helpers import ARES, CTX_NOW, NIX, contract_blocks, ha_burst, ha_ctx, ha_due, ha_step, poll, \
    push_ctx, pushes, run

D1 = json.loads(contract_blocks("1.7")[0])
NOTHING = {"unread": 0, "blocking": 0, "rest": 0, "questions": 0, "chats": 0, "notices": 0, "badge": 0, "check": 0,
           "unreachable": {}}


def of(base=D1, **asker):
    """`base` with `asker` over its asker: whose it is."""
    return {**base, "asker": {**base["asker"], **asker}}


THEIRS = [
    pytest.param(of(conductor="director"), id="a conductor's own session asks"),
    pytest.param(of(conductor="nix-steward", steward="nix-steward"), id="a steward's own session asks"),
    pytest.param(of(steward="nix-steward"), id="its asker names a steward alone"),
    pytest.param({**D1, "id": "stq:nix-steward:nix-4", "source": "steward"}, id="a steward's question, by its source"),
    pytest.param(of({**D1, "kind": "chat", "id": "chat:" + NIX, "source": "conductor"}, conductor="nix-steward",
                    steward="nix-steward"), id="a steward's chat"),
    pytest.param(of({**D1, "kind": "notice", "blocking": {"value": False, "how": None, "blocks": None},
                     "time_sensitive": {"value": True, "how": "health"}}, conductor="director"),
                 id="a time-sensitive notice under a conductor's name"),
]
OTHERS = [
    pytest.param(D1, id="a session's question"),
    pytest.param({**D1, "kind": "chat", "id": "chat:" + ARES, "source": "discussion"}, id="a discussion's chat"),
    # C1.3's `conductor` is the wire's name for the gateway's direct route: every chat that no discussion made has
    # it, an ordinary session's prose question among them, and names no conductor by it.
    pytest.param({**D1, "kind": "chat", "id": "chat:" + ARES, "source": "conductor"},
                 id="an ordinary session's chat by the direct route"),
    pytest.param({**D1, "kind": "notice", "id": "pipe:scanner-silent:1", "source": "pipeline"}, id="a notice"),
]


@pytest.mark.parametrize("item", THEIRS)
def test_what_a_conductor_or_a_steward_asks_or_says_is_theirs(item):
    assert said(item)
    assert item["stream"] is not None                                # still served in its run: only not counted
    assert counts([item], set()) == NOTHING and counts([item], {item["asker"]["host"]}) == NOTHING
    assert counts([{**item, "state": "uncertain"}], set())["check"] == 0
    assert level_of(item) is None


@pytest.mark.parametrize("item", OTHERS)
def test_anything_else_is_counted_and_notifies_as_before(item):
    assert not said(item)
    assert counts([item], set())["unread"] == 1


def test_the_shapers_own_chats_are_told_apart_by_their_asker(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ordinary = shape_session_chat(ARES, ctx.catalog.session(ARES), host="hera", route="conductor", binding=None,
                                  positron_hosts=())
    director = shape_conductor_chat("director", replace(ctx.catalog.session(ARES), conductor_name="director"),
                                    steward=None)
    steward = shape_conductor_chat("nix-steward", ctx.catalog.session(NIX), steward=None)
    assert (ordinary["asker"]["conductor"], ordinary["asker"]["steward"]) == (None, None)
    assert (director["asker"]["conductor"], steward["asker"]["steward"]) == ("director", "nix-steward")
    assert ordinary["source"] == director["source"] == steward["source"] == "conductor"
    assert not said(ordinary) and said(director) and said(steward)
    assert "conductor" not in SAID_SOURCES


def test_the_counts_leave_them_out_of_every_number_and_keep_the_rest():
    mine = [D1, {**D1, "id": "qna:000000000002", "state": "uncertain"},
            of({**D1, "id": "qna:000000000003"}, host="clio"),
            {**D1, "id": "chat:" + ARES, "kind": "chat", "source": "conductor"}]
    theirs = [of({**D1, "id": "qna:00000000000a"}, conductor="director"),
              of({**D1, "id": "qna:00000000000b", "state": "uncertain"}, steward="nix-steward"),
              of({**D1, "id": "qna:00000000000c"}, host="clio", conductor="director"),
              {**D1, "id": "stq:nix-steward:nix-4", "source": "steward"},
              of({**D1, "id": "chat:" + NIX, "kind": "chat", "source": "conductor"}, steward="nix-steward")]
    alone = counts(mine, {"clio"})
    assert alone == {"unread": 4, "blocking": 4, "rest": 0, "questions": 3, "chats": 1, "notices": 0, "badge": 3,
                     "check": 1, "unreachable": {"clio": 1}}
    assert counts([*theirs, *mine, *theirs], {"clio"}) == alone


def stored(ctx, item):
    return put_item(ctx.db, {**item, "stream": stream_of(item)}, ctx.clock.now(), ctx.tag_key)


def test_the_stores_own_reading_of_theirs_is_the_same_rule(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    cases = [case.values[0] for case in (*THEIRS, *OTHERS)]
    for number, item in enumerate(cases):
        stored(ctx, {**item, "id": f"qna:{number:012x}"})
    rows = ctx.db.execute(f"SELECT items.data, {SAID_SQL} AS theirs FROM items ORDER BY items.id").fetchall()
    assert len(rows) == len(cases)
    assert [bool(row["theirs"]) for row in rows] == [said(json.loads(row["data"])) for row in rows]
    assert sum(bool(row["theirs"]) for row in rows) == len(THEIRS)


def test_sync_and_the_stream_serve_counts_without_them_and_the_items_as_they_stand(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    mine = poll(ctx)
    question = stored(ctx, {**D1, "id": "stq:nix-steward:nix-4", "source": "steward",
                            "asker": {**D1["asker"], "steward": "nix-steward", "conductor": "nix-steward"}})
    assert current_counts(ctx)["unread"] == 1 and current_counts(ctx)["questions"] == 1
    assert {item["id"] for item in open_items(ctx.db)} == {mine["id"], question["id"]}
    assert get_item(ctx.db, question["id"])["stream"] == "blocking"   # the Fleet's steward screen pins it by this
    assert health._open_by_host(ctx.db) == {"hera": (1, 1)}


def test_nothing_of_theirs_arrives_falls_due_or_is_posted(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    theirs = [stored(ctx, of({**D1, "id": "qna:00000000000a"}, conductor="director")),
              stored(ctx, {**D1, "id": "stq:nix-steward:nix-4", "source": "steward"}),
              stored(ctx, of({**D1, "id": "chat:" + NIX, "kind": "chat", "source": "conductor"},
                             steward="nix-steward", conductor="nix-steward"))]
    due(); step(60); step(3600)
    assert posts == []
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals").fetchone()[0] == 0
    assert all(get_item(ctx.db, item["id"])["notified"] is None for item in theirs)
    mine = poll(ctx)
    due()
    assert [post["tag"] for post in posts] == [mine["tag"]]            # a session's own still notifies


def test_one_of_theirs_that_waited_from_before_is_settled_with_nothing_sent(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step()                                                           # noted, waiting, as before this rule
    assert ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "waiting"
    stored(ctx, of(get_item(ctx.db, item["id"]), conductor="director"))   # its session is now known a conductor's
    step(20); step(60)
    assert posts == [] and ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "settled"


def carded(ctx, posts, due):
    """A session's question that has its card, and then turns out a steward's own: `(item, posts so far)`."""
    item = poll(ctx)
    due()
    assert len(posts) == 1 and notification(ctx.db, item["tag"])["result"] == "sent"
    return stored(ctx, of(get_item(ctx.db, item["id"]), steward="nix-steward", conductor="nix-steward"))


def test_a_card_of_theirs_that_stood_before_is_never_paged_again_or_made_fresh(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    item = carded(ctx, posts, due)
    step(14400)
    with txn(ctx.db):                                                # the steward's four-hour mark turns
        kept = get_item(ctx.db, item["id"])
        put_item(ctx.db, {**kept, "marks": {**kept["marks"], "still_open": True}}, ctx.clock.now(), ctx.tag_key)
    step(); step(60)
    assert len(posts) == 1
    with txn(ctx.db):                                                # and the item changes under its card
        kept = get_item(ctx.db, item["id"])
        put_item(ctx.db, {**kept, "ask": "Which lane now?"}, ctx.clock.now(), ctx.tag_key)
    step(); step(60)
    assert len(posts) == 1
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_nonces WHERE state = 'void'").fetchone()[0] == 0
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 0


def test_a_card_of_theirs_still_queued_is_dropped_unposted(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step()
    ctx.clock.t += 20
    from agent_inbox.notify import policy
    policy.fall_due(ctx, ctx.notifier.sender, ctx.clock.now())       # queued, and not yet posted
    assert [row["what"] for row in ctx.notifier.sender.queued()] == ["item"]
    stored(ctx, of(get_item(ctx.db, item["id"]), conductor="director"))
    step(); step(60)
    assert posts == [] and ctx.notifier.sender.queued() == []


def test_the_summary_counts_none_of_theirs_and_is_cleared_when_only_theirs_are_left(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    burst = ha_burst(ctx, 7)
    due()
    joined = [item for item in burst if get_item(ctx.db, item["id"])["notified"]["result"] == "summarized"]
    assert len(joined) == 2 and len(summarized(ctx.db)) == 2
    summary_tag = posts[-1]["tag"]
    assert posts[-1]["body"] == "2 blocking items from hera"
    stored(ctx, of(get_item(ctx.db, joined[0]["id"]), steward="nix-steward"))
    assert len(summarized(ctx.db)) == 1
    stored(ctx, of(get_item(ctx.db, joined[1]["id"]), conductor="director"))
    assert summarized(ctx.db) == []
    step()
    assert posts[-1] == {"v": 1, "op": "clear", "tag": summary_tag}


def test_a_push_carries_no_card_of_theirs_and_its_badge_counts_none(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender = ctx.notifier.push
    mine = poll(ctx)
    theirs = stored(ctx, of({**D1, "id": "qna:00000000000a"}, conductor="director"))
    with txn(ctx.db):
        sender.enqueue(mac, theirs["tag"], "item", CTX_NOW, level="active", decision=1)
        sender.enqueue(mac, mine["tag"], "item", CTX_NOW, level="active", decision=2)
    run(sender.pump(CTX_NOW))
    sent = pushes(ctx)
    assert [(device, body["tag"], body["badge"]) for device, body in sent] == [(mac, mine["tag"], 1)]
    assert sender.queued() == []


def test_a_push_devices_own_summary_counts_none_of_theirs(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender = ctx.notifier.push
    mine, other = poll(ctx), poll(ctx, item_id="qna:00000000000a")
    with txn(ctx.db):
        sender.join(mac, mine, CTX_NOW, decision=1, counts=False)
        sender.join(mac, other, CTX_NOW, decision=2, counts=False)
    assert len(sender._joined(mac)) == 2
    stored(ctx, of(get_item(ctx.db, other["id"]), conductor="director"))
    assert len(sender._joined(mac)) == 1
    stored(ctx, of(get_item(ctx.db, mine["id"]), steward="nix-steward"))
    assert sender._joined(mac) == []
