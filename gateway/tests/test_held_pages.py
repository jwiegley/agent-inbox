# gateway/tests/test_held_pages.py
"""The scanner's held keys (phase 2D, Task 1; contracts C8.10, C1.5, C1.8 rule 6): a key the scanner withheld is a
`page:` notice whose `native.kind` is `held`, keyed as the scanner keys it, which stands while the pass's
`recovery_holds` carries its hold and clears with `Hold ended {time}` on a pass that proves the hold over."""
import dataclasses
import re

import pytest

from agent_inbox.engine import Engine
from agent_inbox.lifecycle import mark_read
from agent_inbox.notify.policy import level_of
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers import scanstate
from agent_inbox.readers.scanstate import StateView, dedupe_key, parse_pass
from agent_inbox.shape.pages import form_of, page_form, shape_page
from agent_inbox.store import due_returns, get_item, put_item, set_return_at
from agent_inbox.withdrawal import asks
from tests.fakes import FakeSources
from tests.helpers import make_ctx, run

# Test helpers
from tests.test_engine_withdraw import ARES, RAW, SESSIONS, T0, TZ     # the fixture pass and sessions; T0 is 1794090010.0

SINCE = "2026-11-07T14:10:00"
REASON = "composer holds a draft"
DETAIL = REASON + "; answer or recover it in the session."
HOLD = {"where": "local/ares-pipeline", "key": "Continue", "detail": DETAIL, "since": SINCE}
HOLDS = {"local/ares-pipeline|Continue": {"reason": REASON, "since": SINCE}}

def held_pass(held_keys=(HOLD,), recovery_holds=HOLDS, **over):
    """The fixture pass with nothing paged but `held_keys`: its one steward alert, its stall and its errors emptied too."""
    raw = {**RAW, "questions": [], "stalled_sessions": [], "steward_alerts": [], "errors": [],
           "held_keys": list(held_keys), **over}
    if recovery_holds is not None:
        raw["recovery_holds"] = recovery_holds
    return raw

def stamp(n, s=0):
    """The scanner's naive local time at minute 20 + n, second s: every such pass begins after the fixture's (14:12:08)."""
    return "2026-11-07T14:%02d:%02d" % (20 + n, s)

def tick_pass(engine, raw):
    """One tick over `raw` as a new pass, the engine's k-th, 5 s after the one before."""
    k = engine.passes = getattr(engine, "passes", 0) + 1
    engine.sources = FakeSources(now=T0 + 5 * k, sessions=SESSIONS, hosts={"hera": HostState(True, 0.0, T0)},
                                 state=StateView(k, parse_pass(raw, TZ), {}, {}), state_changed=True)
    run(engine.tick())

def ticked(tmp_path, *passes):
    """A context and an engine that has taken each of `passes`, one tick each."""
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=T0))
    for raw in passes:
        tick_pass(engine, raw)
    return ctx, engine

def page_ids(ctx):
    """The ids of the stored `page:` items whose `native.kind` is `held`, oldest first: no other page counts here."""
    rows = ctx.db.execute("SELECT id FROM items WHERE id >= 'page:' AND id < 'page;' "
                          "AND json_extract(data, '$.native.kind') = 'held' ORDER BY seq")
    return [row["id"] for row in rows]

def only_page(ctx):
    (item_id,) = page_ids(ctx)
    return item_id

def test_the_tail_of_a_held_keys_detail_is_the_scanners():
    assert scanstate.HOLD_TAIL == "; answer or recover it in the session." and DETAIL == REASON + scanstate.HOLD_TAIL

def test_a_held_key_is_a_page_keyed_as_the_scanner_keys_it():
    p = parse_pass(held_pass(), TZ)
    identity = RAW["session_ids"]["local/ares-pipeline"]
    key = dedupe_key(identity, {"where": "local/ares-pipeline", "kind": "held", "detail": DETAIL, "since": SINCE})
    assert [(page.kind, page.key, page.detail, page.item_id) for page in p.pages] == [("held", key, DETAIL, "page:" + key[:32])]
    assert p.holds == frozenset({key})

def test_held_pages_stand_between_the_steward_alerts_and_the_errors():
    raw = held_pass(steward_alerts=[{"where": "steward", "kind": "steward", "detail": "x"}],
                    errors=[{"where": "local/ares-pipeline/attach", "error": "y"}])
    assert [page.kind for page in parse_pass(raw, TZ).pages] == ["steward", "held", "error"]

@pytest.mark.parametrize("bad", ["x", [1], [{"where": "local/a", "detail": DETAIL}], [{**HOLD, "since": 5}],
                                 [{**HOLD, "detail": None}], [{**HOLD, "where": 7}]])
def test_a_held_keys_out_of_form_makes_the_pass_unreadable(bad):
    with pytest.raises(ValueError):
        parse_pass(held_pass(held_keys=bad), TZ)

def test_a_pass_with_no_held_keys_and_no_recovery_holds_reads_as_none_of_either():
    p = parse_pass({key: value for key, value in RAW.items() if key not in ("held_keys", "recovery_holds")}, TZ)
    assert p.holds == frozenset() and all(page.kind != "held" for page in p.pages)

@pytest.mark.parametrize("bad", [[], "x", {"local/a|Continue": "x"}, {"local/a|Continue": {"reason": REASON}},
                                 {"local/a|Continue": {"reason": 1, "since": SINCE}}])
def test_a_recovery_holds_out_of_form_reads_the_rest_and_knows_no_hold(bad):
    p = parse_pass(held_pass(recovery_holds=bad), TZ)
    assert p.holds is None and [page.kind for page in p.pages] == ["held"]

def test_a_settling_hold_and_one_not_paged_are_holds_all_the_same():
    quiet = {"local/ares-pipeline|Continue": {"reason": REASON, "since": SINCE, "settling": True}}
    p = parse_pass(held_pass(held_keys=(), recovery_holds=quiet), TZ)
    assert p.pages == () and len(p.holds) == 1

def test_a_held_page_is_shaped_as_a_notice_whatever_its_session_shows():
    # `shape_page` itself: the notice form, as a stall takes it, the kind kept, and its session's chat where the
    # catalog lists the session; a menu open in the session makes no poll of it, and no session leaves it no Chat
    (page,) = parse_pass(held_pass(), TZ).pages
    ares = SESSIONS[ARES]
    in_menu = dataclasses.replace(ares, substate="interactive-menu")
    for session, via in ((ares, "conductor"), (in_menu, "conductor"), (None, None)):
        assert form_of(page, session) == "notice"
        item = shape_page(page, session=session, positron_hosts=(), first_seen=T0)
        assert (item["id"], item["kind"], item["source"], page_form(item)) == (page.item_id, "notice", "page", "notice")
        assert (item["ask"], item["native"]["kind"], item["marks"]["needs_pane"]) == (DETAIL, "held", None)
        assert (item["blocking"]["value"], item["time_sensitive"]["value"], item["risk"]["level"]) == (False, False, "routine")
        chat = item["escapes"]["chat"]
        assert chat is None if via is None else (chat["enabled"], chat["via"]) == (True, via)
    bound = shape_page(page, session=ares, positron_hosts=(), first_seen=T0, bound=True)
    assert bound["escapes"]["chat"]["via"] == "discussion"

def test_the_item_is_a_notice_that_blocks_nothing(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())            # one tick over a FakeSources whose state is the pass, changed
    item = get_item(ctx.db, only_page(ctx))
    assert (item["kind"], item["source"], item["native"]["kind"], item["native"]["location"]) == ("notice", "page", "held", "local/ares-pipeline")
    assert item["ask"] == DETAIL and item["asker"]["session_id"] == ARES and item["native"]["dedupe_key"] == parse_pass(held_pass(), TZ).pages[0].key
    assert item["blocking"] == {"value": False, "how": None, "blocks": None} and item["time_sensitive"] == {"value": False, "how": None}
    assert item["escapes"]["chat"]["enabled"] is True and level_of(item) is None    # its session's chat; it never notifies (C7.8)
    assert asks(item) is False                 # it holds no session's place, and makes none Needs you or Stale (C3.8)

def test_the_same_hold_through_ten_passes_is_one_item_and_a_later_hold_another(tmp_path):
    ctx, engine = ticked(tmp_path, *[held_pass(timestamp=stamp(n), completed_at=stamp(n, 30)) for n in range(10)])
    assert len(page_ids(ctx)) == 1
    later = {**HOLD, "since": "2026-11-07T15:00:00"}
    tick_pass(engine, held_pass(held_keys=(later,), recovery_holds={"local/ares-pipeline|Continue": {"reason": REASON, "since": later["since"]}},
                                timestamp=stamp(11), completed_at=stamp(11, 30)))
    assert len(page_ids(ctx)) == 2

def test_it_stands_while_its_hold_does_and_clears_with_hold_ended(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())
    item_id = only_page(ctx)
    tick_pass(engine, held_pass(held_keys=(), timestamp=stamp(1), completed_at=stamp(1, 30)))   # carried, not paged
    assert get_item(ctx.db, item_id)["state"] == "open"
    tick_pass(engine, held_pass(held_keys=(), recovery_holds={}, timestamp=stamp(2), completed_at=stamp(2, 30)))
    item = get_item(ctx.db, item_id)
    assert (item["state"], item["reason"]["code"]) == ("cleared", "cleared") and re.fullmatch(r"Hold ended [0-2][0-9]:[0-5][0-9]", item["reason"]["text"])

def test_a_recovery_holds_out_of_form_clears_no_held_page(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())
    tick_pass(engine, held_pass(held_keys=(), recovery_holds=[], timestamp=stamp(1), completed_at=stamp(1, 30)))
    assert get_item(ctx.db, only_page(ctx))["state"] == "open"

def test_a_pass_that_did_not_read_the_location_cleanly_clears_nothing(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())
    item_id = only_page(ctx)                               # taken once: each pass below adds an error's page of its own
    for n, errors in enumerate(([{"where": "local/ares-pipeline/direct-capture", "error": "x"}],
                                [{"where": "local_scan", "error": "x"}]), start=1):
        tick_pass(engine, held_pass(held_keys=(), recovery_holds={}, errors=errors, timestamp=stamp(n), completed_at=stamp(n, 30)))
        assert get_item(ctx.db, item_id)["state"] == "open"

def test_a_changed_reason_ends_the_hold_of_the_old_page(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())
    old = only_page(ctx)
    other = {"local/ares-pipeline|Continue": {"reason": "a menu is open", "since": SINCE}}
    tick_pass(engine, held_pass(held_keys=(), recovery_holds=other, timestamp=stamp(1), completed_at=stamp(1, 30)))
    assert get_item(ctx.db, old)["state"] == "cleared"

def test_a_held_page_that_the_pass_lists_stands_though_no_recovery_hold_derives_its_key(tmp_path):
    # the scanner's tail reworded in `held_keys` alone: the formula of C8.10 no longer gives the page's key (M12)
    drifted = {**HOLD, "detail": REASON + "; answer or recover it in the pane."}
    assert parse_pass(held_pass(held_keys=(drifted,)), TZ).pages[0].key not in parse_pass(held_pass(held_keys=(drifted,)), TZ).holds
    ctx, engine = ticked(tmp_path, held_pass(held_keys=(drifted,)))
    item_id = only_page(ctx)
    assert get_item(ctx.db, item_id)["state"] == "open"    # listed by the pass that would have cleared it: it stands
    tick_pass(engine, held_pass(held_keys=(drifted,), timestamp=stamp(1), completed_at=stamp(1, 30)))
    assert get_item(ctx.db, item_id)["state"] == "open" and page_ids(ctx) == [item_id]
    tick_pass(engine, held_pass(held_keys=(), timestamp=stamp(2), completed_at=stamp(2, 30)))   # listed no more, no hold its own
    item = get_item(ctx.db, item_id)
    assert (item["state"], item["reason"]["code"]) == ("cleared", "cleared") and item["reason"]["text"].startswith("Hold ended ")

def test_a_marked_read_held_page_returns_only_while_its_hold_stands(tmp_path):
    # Rule 8's `_held_open`. A notice schedules no return (`lifecycle.mark_read`), so one is forced, as
    # tests/test_engine_withdraw.py's `marked` forces one: True while the latest pass's holds carry the page's key,
    # False once they do not, None, the return left waiting, while `recovery_holds` is out of its form. A page that the
    # pass lists is held open by that alone, whatever its `recovery_holds` say, as rule 6 reads it (M12).
    for case, holds, state in (("stands", HOLDS, "open"), ("ended", {}, "marked_read"), ("unreadable", [], "marked_read"),
                               ("listed", {}, "open"), ("listed_unreadable", [], "open")):
        ctx, engine = ticked(tmp_path / case, held_pass())
        item = get_item(ctx.db, only_page(ctx))
        read, _ = mark_read(item, T0 + 6, TZ, noise=False)
        put_item(ctx.db, read, T0 + 6, ctx.tag_key); set_return_at(ctx.db, item["id"], T0 + 7)
        tick_pass(engine, held_pass(held_keys=(HOLD,) if case.startswith("listed") else (), recovery_holds=holds,
                                    timestamp=stamp(1), completed_at=stamp(1, 30)))
        assert get_item(ctx.db, item["id"])["state"] == state, case
        assert due_returns(ctx.db, T0 + 99) == ([item["id"]] if case == "unreadable" else []), case
