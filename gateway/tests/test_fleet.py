# gateway/tests/test_fleet.py
# The fleet collector (C3.7, CC-51): the snapshot of `GET /v1/fleet`, what each of its values is made of, and exactly
# what moves `fleet_rev`.
import asyncio
import copy
import hashlib
import json
import logging
from dataclasses import replace
from pathlib import Path
import pytest
import agent_inbox.fleet
from agent_inbox.api.app import build_app
from agent_inbox.clock import parse_ts, ts
from agent_inbox.engine import Engine
from agent_inbox.fleet import PERIODS, PURPOSE_MOST, FleetCollector, content_of
from agent_inbox.lifecycle import close, mark_read
from agent_inbox.readers import agentmail
from agent_inbox.readers import catalog as catalog_reader
from agent_inbox.readers.catalog import Catalog
from agent_inbox.readers.run import TextResult
from agent_inbox.readers.scanstate import Page, PassResult, StateView, parse_pass
from agent_inbox.sources import Snapshot
from agent_inbox.store import get_item, open_items, put_item
from tests.fakes import FIXTURES, FakeSources
from tests.helpers import (ARES, CHANNELS_TEXT, CONTRACTS, CTX_NOW, DIRECTOR, LEDGER, NIX, PI, POSITRON, client_for,
                           contract_blocks, enrol, example_fleet, fake_runner, fake_text_runner, feed, make_ctx,
                           open_ids, run, session_item, signed, until)
from tests.test_reads import ANDORIA, NIX_ROW, director_row, listed_catalog

TOKEN = "ghp_" + "A1b2C3d4" * 5  # a GitHub token's shape, which the sanitizer masks as `ghp_⟨masked 44⟩C3d4`

def get(ctx, c, d, path, query="", scalar=1):
    return signed(c, "GET", path, query=query, keyid=d + ".sig", scalar=scalar, created=int(ctx.clock.now()))

def body_of(ctx):
    return ctx.fleet.refresh(ctx.clock.now())

def relist(ex, session_id, **changes):
    """hera listed again, the row of `session_id` changed."""
    ex.deck[("list",)] = [{**row, **changes} if row["id"] == session_id else row for row in ex.deck[("list",)]]
    run(ex.ctx.catalog.refresh_local())

def session_of(body, session_id):
    return next(row for row in body["sessions"] if row["id"] == session_id)

def test_the_collector_serves_c3_7s_first_example(tmp_path):                    # ruling 22: the vector the app's fixture is
    ex = example_fleet(tmp_path); ctx = ex.ctx; d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await (await get(ctx, c, d, "/v1/fleet")).json()
    body, example = run(go()), json.loads(contract_blocks("3.7")[2])
    assert {**body, "fleet_rev": example["fleet_rev"]} == example and body["fleet_rev"] >= 1
    assert list(body) == ["fleet_rev", "at", "sources", "hosts", "sessions", "conductors", "topics"]
    assert all(list(row) == list(example["sessions"][0]) for row in body["sessions"])      # the keys in C3.7's order
    assert list(body["conductors"][1]) == list(example["conductors"][1])
    assert [row["id"] for row in body["sessions"]] == [ARES, POSITRON, DIRECTOR, NIX, LEDGER, PI]

APP_VECTOR = Path(__file__).resolve().parents[2] / "app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/fleet-full.json"
# The app's vector as the app's branch holds it (work/app-3, where its commit 96a3c69 last wrote fleet-full.json): the
# SHA-256 of its JSON, keys sorted, no white space, ASCII (`canonical_sha256`). It stands for the file while the app's
# dashboard is not in this tree, so that the test below can fail here (M30 of the dashboard's whole-branch review): a
# change to C3.7's first example fails it until the app's vector has moved with it, and this digest after the vector.
# Moved once since, in this tree, with the example: each Session gained `"goal": null` (CC-142). The web client's
# copy of the vector, web/test/fixtures/wire/fleet-full.json, is that file byte for byte (web/test/fixtures.test.ts).
APP_VECTOR_SHA256 = "2c96ea74542248119963043197b2987cbd525b2993884a4a3432735faac5f6f7"

def canonical_sha256(doc):
    return hashlib.sha256(json.dumps(doc, sort_keys=True, separators=(",", ":")).encode("ascii")).hexdigest()

def test_the_apps_vector_is_this_example_five_days_back():                      # ruling 22: one vector for both
    moved = json.loads(contract_blocks("3.7")[2].replace("2026-11-12", "2026-11-07").replace("2026-11-11", "2026-11-06"))
    assert canonical_sha256(moved) == APP_VECTOR_SHA256                          # in any tree: nothing here is skipped
    if APP_VECTOR.exists():                                                      # and by the file itself once it is here
        vector = json.loads(APP_VECTOR.read_text(encoding="utf-8"))
        assert vector == moved and canonical_sha256(vector) == APP_VECTOR_SHA256

def test_the_digest_of_a_vector_is_of_its_values_and_not_of_its_layout():
    assert canonical_sha256({"b": [1, "é"], "a": None}) == canonical_sha256(json.loads('{"a": null,\n "b": [1, "\\u00e9"]}'))
    assert canonical_sha256({"a": 1}) != canonical_sha256({"a": 2}) and len(APP_VECTOR_SHA256) == 64

def test_the_contracts_blocks_are_read_by_their_section_in_order():
    blocks = contract_blocks("3.7")
    assert len(blocks) == 4 and list(json.loads(blocks[0])) == ["sessions", "at"] and "{…}" in blocks[1]
    assert list(json.loads(blocks[3])) == ["session", "said", "said_at", "doing", "last_response", "as_of", "at"]
    assert contract_blocks("3.8") == []                                          # a section's own blocks, not the next's

def test_the_periods_the_cap_and_the_directors_name_are_c3_7s():
    assert PERIODS == {"conductors": 30, "stewards": 10, "channels": 60, "mail_doctor": 300}
    assert (PURPOSE_MOST, agent_inbox.fleet.DIRECTOR) == (500, "director")

def test_activity_elapsed_and_an_unchanged_listing_move_no_revision(tmp_path):   # Review Focus 2
    ex = example_fleet(tmp_path); ctx = ex.ctx; first = body_of(ctx)["fleet_rev"]
    ctx.clock.advance(5); relist(ex, ARES); relist(ex, ARES, last_activity_at="2026-11-12T22:20:09Z")
    relist(ex, POSITRON, background_work={"kind": "workflow", "task": "t", "step": 4, "steps": 5, "elapsed": "7m"})
    relist(ex, POSITRON, background_work={"kind": "workflow", "task": "t", "step": 5, "steps": 5, "elapsed": "8m12s"})
    for read in (ctx.catalog.refresh_remotes, ctx.catalog.refresh_conductors, ctx.fleet.mail.refresh_channels, ctx.fleet.mail.refresh_doctor):
        run(read())
    feed(ctx); after = body_of(ctx)
    assert after["fleet_rev"] == first and after["at"] == "2026-11-12T22:20:10.000Z"
    assert after["hosts"][0]["as_of"] == "2026-11-12T22:20:10.000Z" and after["sessions"][0]["last_activity_at"] == "2026-11-12T22:20:09.000Z"
    assert {name: source["as_of"] for name, source in after["sources"].items()} == dict.fromkeys(
        PERIODS, "2026-11-12T22:20:10.000Z")                                     # every source read again, and none moved it

def test_exactly_what_moves_fleet_rev(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx; first = body_of(ctx)["fleet_rev"]
    def status_file(line):
        (ctx.cfg.conductor_dir / "nix-steward" / "STATUS").write_text(line + "\n"); feed(ctx)
    def remote_down(name):
        ex.deck[("remote", "sessions", name)] = {"sessions": [], "errors": [{"name": name, "error": "ssh: timed out"}]}
        run(ctx.catalog.refresh_remotes())
    def mail(call, reply):
        ex.mail[call] = reply; run(getattr(ctx.fleet.mail, "refresh_" + call)())
    moves = [
        lambda: relist(ex, ARES, title="ares-pipeline-2"),                                       # a title
        lambda: relist(ex, POSITRON, status="waiting", substate="idle-at-empty-prompt"),         # a word and its reason
        lambda: relist(ex, ARES, archived=True),                                                 # a session gone from the rows
        lambda: put_item(ctx.db, {**get_item(ctx.db, "stq:nix-steward:nix-4"), "stream": None, "state": "answered"},
                         ctx.clock.now(), ctx.tag_key),                                          # an item closed
        lambda: status_file("20261112T222000Z tick=15 open=5 active=2 waiting-john=0 last-post=20261112T220012Z doorbell=ok"),
        lambda: mail("channels", CHANNELS_TEXT.replace("12 post(s)", "13 post(s)")),             # a post on a topic
        lambda: mail("doctor", TextResult(1, "finding: paused: p exists, so this host sends nothing and rings no doorbell\n", False)),
        lambda: remote_down("andoria-08")]                                                       # a host's reach
    for n, move in enumerate(moves, 1):
        move()
        assert body_of(ctx)["fleet_rev"] == first + n == body_of(ctx)["fleet_rev"]
    body = body_of(ctx)
    assert (body["hosts"][0]["listed"], body["hosts"][0]["archived"], body["hosts"][0]["mail_paused"]) == (3, 3, True)
    assert (body["hosts"][1]["reachable"], session_of(body, LEDGER)["status"]) == (False, "unreachable")
    assert session_of(body, NIX)["reason"] == {"code": "at_prompt", "text": "at its prompt"}     # nothing waits on John now

def test_a_move_wakes_the_bus_and_a_build_that_moves_nothing_does_not(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx; woken = []
    ctx.bus.notify = lambda: woken.append(ctx.fleet.rev)
    first = body_of(ctx)["fleet_rev"]; ctx.clock.advance(5); body_of(ctx)
    assert woken == [first]                                                      # the items and the mail, since the feed
    relist(ex, ARES, title="ares-pipeline-2"); body_of(ctx); body_of(ctx)
    assert woken == [first, first + 1]

def test_time_alone_moves_it_only_at_a_stale_steward_and_a_limits_reset(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx
    relist(ex, POSITRON, status="waiting", substate="usage-limit")
    feed(ctx, StateView(0, None, {}, {}, {"local/positron-eval-harness": (parse_ts("2026-11-13T00:00:00.000Z"),)}))
    def at(stamp):
        ctx.clock.t = parse_ts(stamp); body = body_of(ctx)
        return (body["fleet_rev"], next(r for r in body["sessions"] if r["id"] == POSITRON)["reason"]["text"],
                body["conductors"][1]["steward"]["stale"])
    first, text, stale = at("2026-11-12T22:40:59.000Z")
    assert (text, stale) == ("usage limit, resets 16:00", False)
    assert at("2026-11-12T22:41:00.500Z") == (first + 1, "usage limit, resets 16:00", True)       # its second tick lapsed
    assert at("2026-11-12T23:59:59.000Z") == (first + 1, "usage limit, resets 16:00", True)
    assert at("2026-11-13T00:00:01.000Z") == (first + 2, "usage limit", True)                     # the reset time passed

def test_a_time_boundary_that_falls_inside_a_tick_moves_the_revision_once(tmp_path):   # M6 and M26 of the review
    # The steward's STATUS, stamped 22:11:00Z with a tick of 15 minutes, is stale after 22:41:00Z. A tick begins a tenth
    # of a second before that and ends seven tenths later; a read lands between. Every build is at the clock's time, the
    # tick's too, whose own time is its stewards' `as_of` alone: so the word turns once, and never back.
    ex = example_fleet(tmp_path); ctx = ex.ctx
    def read():
        body = body_of(ctx)
        return body["fleet_rev"], body["conductors"][1]["steward"]["stale"], session_of(body, NIX)["reason"]["code"]
    put_item(ctx.db, {**get_item(ctx.db, "stq:nix-steward:nix-4"), "stream": None, "state": "answered"},
             ctx.clock.now(), ctx.tag_key)
    (ctx.cfg.conductor_dir / "nix-steward" / "STATUS").write_text(
        "20261112T221100Z tick=15 open=6 active=2 waiting-john=0 last-post=20261112T220012Z doorbell=ok\n")
    ctx.clock.t = began = parse_ts("2026-11-12T22:40:59.900Z"); feed(ctx)
    first, stale, code = read(); assert (stale, code) == (False, "at_prompt")
    tick = Snapshot(began, [], "ok", ([], []), None, False, run(ctx.sources.stewards()), ctx.catalog.sessions(), ctx.catalog.hosts())
    ctx.clock.t = parse_ts("2026-11-12T22:41:00.500Z"); assert read() == (first + 1, True, "status_old")   # the read
    ctx.clock.t = parse_ts("2026-11-12T22:41:00.600Z"); ctx.fleet.feed(tick)                               # the tick's end
    assert ctx.fleet.rev == first + 1 and read() == (first + 1, True, "status_old")
    assert body_of(ctx)["sources"]["stewards"]["as_of"] == "2026-11-12T22:40:59.900Z"                      # as of its start
    ctx.clock.t = parse_ts("2026-11-12T22:41:04.900Z"); feed(ctx)                                          # the next tick
    assert ctx.fleet.rev == first + 1 and read() == (first + 1, True, "status_old")

def test_a_failed_channels_read_never_empties_the_topics(tmp_path):              # Review Focus 1
    ex = example_fleet(tmp_path); ctx = ex.ctx; before = body_of(ctx)
    ctx.clock.advance(60); ex.mail["channels"] = TextResult(0, "agent-mail 9: channels\n", False)
    run(ctx.fleet.mail.refresh_channels()); after = body_of(ctx)
    assert after["topics"] == before["topics"] != [] and after["sources"]["channels"] == before["sources"]["channels"]
    assert after["fleet_rev"] == before["fleet_rev"] and ctx.fleet.mail.channels_status(ctx.clock.now()) == "unreadable"

def test_a_purpose_is_cut_at_500_and_what_a_steward_or_agent_mail_wrote_is_sanitized(tmp_path):   # CC-24, C3.7
    ex = example_fleet(tmp_path); ctx = ex.ctx; token = TOKEN
    (ctx.cfg.conductor_dir / "nix-steward" / "TOPIC.md").write_text("# +nix-config\n\n## Purpose\n" + "p" * 600 + "\n")
    feed(ctx); assert body_of(ctx)["conductors"][1]["steward"]["purpose"] == "p" * 499 + "…"
    (ctx.cfg.conductor_dir / "nix-steward" / "TOPIC.md").write_text(f"# +nix-config\n\n## Purpose\nPins {token}\n")
    feed(ctx); assert body_of(ctx)["conductors"][1]["steward"]["purpose"] == "Pins ghp_⟨masked 44⟩C3d4"
    # a credential across the cap (M34 of the review): sanitized, then cut, so that no half of it is left unmasked
    (ctx.cfg.conductor_dir / "nix-steward" / "TOPIC.md").write_text(f"# +nix-config\n\n## Purpose\n{'p' * 479} {token}\n")
    feed(ctx); assert body_of(ctx)["conductors"][1]["steward"]["purpose"] == "p" * 479 + " ghp_⟨masked 44⟩C3d4"
    ex.mail["channels"] = CHANNELS_TEXT.replace("Fleet-wide notices; every host reads them", "notes " + token).replace(
        "ares-1", token)
    run(ctx.fleet.mail.refresh_channels()); topics = body_of(ctx)["topics"]
    assert topics[0]["purpose"] == "notes ghp_⟨masked 44⟩C3d4" and topics[1]["subscribers"][0] == "ghp_⟨masked 44⟩C3d4"

def test_what_agent_deck_lists_of_a_session_is_sanitized(tmp_path):              # C3.7; §12.2 item 2
    ex = example_fleet(tmp_path)
    relist(ex, ARES, title="ares\u200b " + TOKEN, tool="cl\x1b[31maude", group="my\u202e-sessions",
           conductor_name="ops " + TOKEN)
    row = session_of(body_of(ex.ctx), ARES)
    assert (row["title"], row["tool"], row["group"], row["positron"]) == (
        "ares ghp_⟨masked 44⟩C3d4", "cl[31maude", "my-sessions", False)
    assert (row["role"], row["conductor"]) == ("conductor", "ops ghp_⟨masked 44⟩C3d4")

def test_roles_and_the_conductors_that_are_neither(tmp_path):                    # ruling 6
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    ops = {"id": "aaaa0001-1794000001", "title": "conductor-ops", "group": "conductor", "tool": "claude",
           "status": "waiting", "conductor_name": "ops"}
    second = director_row(title="conductor-director-2", session_id="aaaa0002-1794000002")
    ctx.catalog = listed_catalog(ctx, [{"name": "director"}, NIX_ROW, {"name": "ops"}], director_row(), second, ops)
    body = body_of(ctx)
    assert {row["id"]: (row["role"], row["conductor"]) for row in body["sessions"]} == {
        ARES: (None, None), POSITRON: (None, None), NIX: ("steward", "nix-steward"),
        "0d1e2c3f-1793990000": ("director", "director"), "aaaa0002-1794000002": ("conductor", "director"),
        "aaaa0001-1794000001": ("conductor", "ops")}
    assert [c["name"] for c in body["conductors"]] == ["director", "nix-steward"]          # `ops` is no Conductor
    ctx.catalog = listed_catalog(ctx, [{"name": "director"}, NIX_ROW], director_row(), enabled=False)
    body = body_of(ctx)
    assert [c["session_id"] for c in body["conductors"]] == [None, None]                   # not enabled: no session
    assert sorted(str(row["role"]) for row in body["sessions"]) == ["None", "None", "director", "steward"]

def test_a_remotes_row_has_no_role_whatever_it_names(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    rows = json.loads((FIXTURES / "catalog_list.json").read_text())
    named = {**rows[0], "id": ANDORIA, "conductor_name": "director"}             # no remote's row carries one (C3.7)
    replies = {("list",): rows, ("remote", "list"): [{"name": "andoria-08"}],
               ("remote", "sessions", "andoria-08"): {"sessions": [named], "errors": []},
               ("conductor", "status"): {"conductors": [{"name": "director"}]}}
    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(replies, []))
    for read in (ctx.catalog.refresh_local, ctx.catalog.refresh_remotes, ctx.catalog.refresh_conductors):
        run(read())
    body = body_of(ctx); remote = session_of(body, ANDORIA)
    assert (remote["host"], remote["role"], remote["conductor"]) == ("andoria-08", None, None)
    assert [(c["name"], c["session_id"]) for c in body["conductors"]] == [("director", None)]
    assert [(h["host"], h["period_s"], h["listed"], h["mail_paused"]) for h in body["hosts"]] == [
        ("hera", 10, 3, None), ("andoria-08", 60, 1, None)]                      # no doctor read yet: hera's mark is null

def test_hera_is_the_first_host_from_the_first_snapshot(tmp_path):                # M29 of the review; C3.7 `hosts`
    # The app's header takes `hosts[0]` for hera. Before hera's first listing has returned, a remote's round may have:
    # hera's row is served all the same, not yet reached, since the collector was made, with no listing and no session.
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    rows = json.loads((FIXTURES / "catalog_list.json").read_text())
    replies = {("list",): rows, ("remote", "list"): [{"name": "andoria-08"}],
               ("remote", "sessions", "andoria-08"): {"sessions": [{**rows[0], "id": ANDORIA}], "errors": []}}
    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(replies, []))
    unlisted = {"host": "hera", "reachable": False, "since": "2026-11-07T22:20:10.000Z", "as_of": None, "period_s": 10,
                "listed": 0, "archived": 0, "mail_paused": None}
    assert body_of(ctx)["hosts"] == [unlisted]                                   # no round yet
    ctx.clock.advance(1); run(ctx.catalog.refresh_remotes()); body = body_of(ctx)
    assert [host["host"] for host in body["hosts"]] == ["hera", "andoria-08"] and body["hosts"][0] == unlisted
    assert [row["id"] for row in body["sessions"]] == [ANDORIA]
    ctx.clock.advance(1); run(ctx.catalog.refresh_local()); body = body_of(ctx)
    assert [host["host"] for host in body["hosts"]] == ["hera", "andoria-08"]
    assert body["hosts"][0] == {**unlisted, "reachable": True, "since": "2026-11-07T22:20:12.000Z",
                                "as_of": "2026-11-07T22:20:12.000Z", "listed": 3}
    ctx.catalog = None; assert body_of(ctx)["hosts"] == []                       # with no catalog there is no host to name

def test_the_snapshot_holds_no_said_doing_or_response_and_a_positron_title_whole(tmp_path):   # C1.6, ruling 5
    ex = example_fleet(tmp_path); body = body_of(ex.ctx); text = json.dumps(body)
    # each as a key: the example's own reason code `background_workflow` holds the last one's letters
    assert not any(key in text for key in ('"said"', '"doing"', '"last_response"', '"substate_detail"', '"background_work"'))
    assert "substate" not in text and '"background_workflow"' in text
    assert "ledger-check" not in text                                            # a remote's detail is no part of it
    positron = next(row for row in body["sessions"] if row["id"] == POSITRON)
    assert (positron["title"], positron["positron"]) == ("positron-eval-harness", True)
    relist(ex, ARES, group=None)
    assert next(row for row in body_of(ex.ctx)["sessions"] if row["id"] == ARES)["positron"] is True   # one it cannot place

def test_open_items_are_the_open_ones_oldest_first_and_a_notice_never_asks(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx
    session_item(ctx, "page:" + "a" * 32, "notice", "page", POSITRON, "2026-11-12T22:10:00.000Z", stream="rest",
                 native_kind="error")
    feed(ctx, StateView(0, stall_pass(ctx.clock.now()), {}, {}, {}))            # the scanner's pass lists its stall (J92: no item)
    session_item(ctx, "qna:bbbbbbbbbbbb", "poll", "menu", ARES, "2026-11-12T22:01:00.000Z", state="sending")
    session_item(ctx, "qna:cccccccccccc", "poll", "menu", ARES, "2026-11-12T22:00:00.000Z", state="answered")
    rows = {row["id"]: row for row in body_of(ctx)["sessions"]}
    assert rows[ARES]["open_items"] == ["qna:bbbbbbbbbbbb", "qna:2b3b5c56de32"]            # oldest since first; the answered one gone
    assert rows[ARES]["reason"] == {"code": "waiting_on_you", "text": "1 waiting on you"}  # the one in flight asks no more
    assert (rows[POSITRON]["status"], rows[POSITRON]["reason"]["text"], rows[POSITRON]["open_items"]) == (
        "stale", "no pane progress for 30 min", ["page:" + "a" * 32])
    assert rows[ARES]["chat_id"] is None and rows[DIRECTOR]["chat_id"] == "chat:" + DIRECTOR
    session_item(ctx, "qna:aaaaaaaaaaaa", "poll", "menu", ARES, "2026-11-12T22:01:00.000Z", stream="rest")
    feed(ctx, StateView(0, stall_pass(ctx.clock.now()), {},
                        {"local/positron-eval-harness": parse_ts("2026-11-12T21:50:00.000Z")}, {}))
    rows = {row["id"]: row for row in body_of(ctx)["sessions"]}
    assert rows[ARES]["open_items"] == ["qna:aaaaaaaaaaaa", "qna:bbbbbbbbbbbb", "qna:2b3b5c56de32"]   # a tie goes by the id
    assert rows[ARES]["reason"]["text"] == "2 waiting on you"
    assert rows[POSITRON]["reason"] == {"code": "no_progress", "text": "no pane progress since 13:50"}   # state.json's

# RR3 of the first runs on the development gateway: for some seconds after an answer was recorded the session read
# `menu open, not yet in the inbox`, its card closed while hera's last listing still showed the menu.

def closed_at(ctx, item_id, state, code, t, **args):
    """The stored item `item_id` closed in `state` for the reason `code` at `t`, with the clock there."""
    ctx.clock.t = t
    return put_item(ctx.db, close(get_item(ctx.db, item_id), state, code, t, ctx.cfg.tz, **args), t, ctx.tag_key)

MENU_OPEN = ("needs_you", "menu_open", "menu open, not yet in the inbox")

def reads(ctx, session_id):
    row = session_of(body_of(ctx), session_id)
    return row["status"], row["reason"]["code"], row["reason"]["text"]

@pytest.mark.parametrize("state, code, args", [("answered", "answered", {"key": "1", "secs": 2}),
                                               ("resolved_elsewhere", "answered_in_pane", {})])
def test_a_menu_whose_card_closed_after_the_listing_is_passed_over_until_the_next_listing(tmp_path, state, code, args):
    ex = example_fleet(tmp_path); ctx = ex.ctx
    listed = ctx.clock.now()
    relist(ex, ARES, substate="interactive-menu")                               # hera's listing shows its menu, the example's poll
    assert reads(ctx, ARES) == ("needs_you", "waiting_on_you", "1 waiting on you")
    closed_at(ctx, "qna:2b3b5c56de32", state, code, listed + 2, **args)         # answered, or in its pane, 2 s after that listing
    assert session_of(body_of(ctx), ARES)["as_of"] == ts(listed)                # which is still the row's
    assert reads(ctx, ARES) == ("idle", "at_prompt", "at its prompt")           # the menu it shows is the card's: C3.8 without that row
    ctx.clock.t = listed + 5
    relist(ex, ARES, substate="interactive-menu")                               # listed again after the close, and a menu still: another
    assert reads(ctx, ARES) == MENU_OPEN
    relist(ex, ARES, substate="idle-at-empty-prompt")
    assert reads(ctx, ARES) == ("idle", "at_prompt", "at its prompt")

def test_only_a_card_of_the_session_closed_after_its_listing_passes_the_menu_over(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx
    session_item(ctx, "qna:cccccccccccc", "poll", "menu", POSITRON, "2026-11-12T22:00:00.000Z", stream="rest")
    session_item(ctx, "page:" + "b" * 32, "notice", "page", ARES, "2026-11-12T22:00:00.000Z", stream="rest")
    closed_at(ctx, "qna:2b3b5c56de32", "answered", "answered", ctx.clock.now() + 1, key="1", secs=2)   # its card closed, and then
    listed = ctx.clock.t = ctx.clock.now() + 1
    relist(ex, ARES, substate="interactive-menu")                               # a listing after the close shows a menu: not that card's
    assert reads(ctx, ARES) == MENU_OPEN
    closed_at(ctx, "qna:cccccccccccc", "answered", "answered", listed + 2, key="1", secs=2)            # another session's card
    closed_at(ctx, "page:" + "b" * 32, "cleared", "cleared", listed + 2)        # and a notice of its own: neither is its card
    assert reads(ctx, ARES) == MENU_OPEN
    session_item(ctx, "qna:dddddddddddd", "poll", "menu", ARES, "2026-11-12T22:00:00.000Z", stream="rest")
    put_item(ctx.db, mark_read(get_item(ctx.db, "qna:dddddddddddd"), listed + 3, ctx.cfg.tz, noise=False)[0], listed + 3, ctx.tag_key)
    assert reads(ctx, ARES) == MENU_OPEN                                        # marked read is no close: its menu stands in the pane

def stall_pass(at, *, where="local/positron-eval-harness", owner=POSITRON, kind="stall", session_ids=None):
    """The scanner's last pass, ended at `at`, whose one page is a `kind` at `where`, its owner `owner`."""
    page = Page("5" * 64, "page:" + "5" * 32, where, "hera", kind, "No meaningful pane progress for the policy threshold.",
                owner, None, None, owner)
    ids = {where: owner} if session_ids is None and owner else (session_ids or {})
    return PassResult(at - 30, at, (page,), frozenset(), frozenset(), frozenset(), ids)

@pytest.mark.parametrize("item_id,native_kind", [
    ("page:" + "a" * 32, "stall"),                                              # J92: not even an item of kind `stall`, were one stored
    ("page:" + "a" * 32, "error"), ("page:" + "a" * 32, "steward"), ("page:" + "a" * 32, "question"),
    ("page:" + "a" * 32, None), ("menu:" + "a" * 32, "stall")])
def test_no_item_reads_stale_whatever_its_native_kind(tmp_path, item_id, native_kind):   # C3.8 row 6; F4
    ex = example_fleet(tmp_path); ctx = ex.ctx
    before = session_of(body_of(ctx), POSITRON)
    assert (before["status"], before["reason"]["code"]) == ("working", "turn_running")   # a session no higher row reads
    session_item(ctx, item_id, "notice", "page", POSITRON, "2026-11-12T22:10:00.000Z", stream="rest", native_kind=native_kind)
    row = session_of(body_of(ctx), POSITRON)
    assert (row["status"], row["reason"]["code"]) == ("working", "turn_running") and row["open_items"] == [item_id]

def test_a_stall_of_the_scanners_last_pass_reads_stale_with_no_item_at_all(tmp_path):   # C3.8 row 6; J92
    ex = example_fleet(tmp_path); ctx = ex.ctx; now = ctx.clock.now()
    def read(state):
        feed(ctx, state); row = session_of(body_of(ctx), POSITRON)
        return row["status"], row["reason"]["code"], row["open_items"]
    assert read(StateView(0, stall_pass(now), {}, {}, {})) == ("stale", "no_progress", [])
    assert read(StateView(0, stall_pass(now), {}, {POSITRON_WHERE: now - 1800}, {})) == ("stale", "no_progress", [])
    assert read(StateView(0, stall_pass(now), {}, {POSITRON_WHERE: now + 1}, {}))[:2] == ("working", "turn_running")   # its pane moved since
    assert read(StateView(0, stall_pass(now, kind="error"), {}, {}, {}))[:2] == ("working", "turn_running")           # any other page
    assert read(StateView(0, stall_pass(now, owner=ARES, where="local/ares-pipeline"), {}, {}, {}))[:2] == ("working", "turn_running")
    assert read(StateView(0, stall_pass(now, owner="", session_ids={}), {}, {}, {}))[:2] == ("stale", "no_progress")   # by its place alone
    assert read(StateView(0, None, {}, {}, {}))[:2] == ("working", "turn_running")                                    # with no pass, no stall
    fixture = json.loads((Path(__file__).parent / "fixtures" / "state_pass.json").read_text())["last_full_monitor_pass"]
    raw = {**fixture, "questions": [], "errors": [], "steward_alerts": [],
           "stalled_sessions": [{"where": POSITRON_WHERE, "unchanged_seconds": 1900}],
           "session_ids": {POSITRON_WHERE: POSITRON, "local/ares-pipeline": ARES}}
    assert read(StateView(0, parse_pass(raw, "America/Los_Angeles"), {}, {}, {}))[:2] == ("stale", "no_progress")       # as the scanner writes it
    assert session_of(body_of(ctx), ARES)["status"] != "stale"
    assert not any(item["id"].startswith("page:") for item in open_items(ctx.db))                                     # and nothing was stored

def test_a_stewards_session_reads_its_conductors_steward_fields(tmp_path):      # C3.8 rows 5 and 6
    ex = example_fleet(tmp_path); ctx = ex.ctx; nix = ctx.cfg.conductor_dir / "nix-steward"
    put_item(ctx.db, {**get_item(ctx.db, "stq:nix-steward:nix-4"), "stream": None, "state": "answered"},
             ctx.clock.now(), ctx.tag_key)
    def read():
        feed(ctx); body = body_of(ctx); row = session_of(body, NIX)
        return row["status"], row["reason"], body["conductors"][1]["steward"]
    (nix / "STATUS").write_text("20261112T214900Z tick=15 open=6 active=2 waiting-john=0 last-post=none doorbell=silent\n")
    status, reason, steward = read()
    assert (status, reason) == ("stale", {"code": "status_old", "text": "no STATUS since 21:49Z"})
    assert steward == {"status": {"at": "2026-11-12T21:49:00.000Z", "tick": 15, "open": 6, "active": 2, "waiting_john": 0,
                                  "last_post_at": None, "doorbell": "missing"},
                       "stale": True, "paused_since": None, "open_questions": [], "purpose": steward["purpose"]}
    (nix / "steward-state.json").write_text('{"text_version": 1, "paused": "20261112T220000Z"}')
    status, reason, steward = read()
    assert (status, reason) == ("paused", {"code": "paused", "text": "paused since 22:00Z"})   # S4, ahead of Stale
    assert (steward["paused_since"], steward["stale"]) == ("2026-11-12T22:00:00.000Z", True)
    (nix / "STATUS").write_text("half a line")                                   # caught mid-rewrite: no STATUS
    (nix / "steward-state.json").write_text('{"text_version": 1}')
    status, reason, steward = read()
    assert (status, steward["status"], steward["stale"]) == ("idle", None, False)

# No time that a reader hands on fails a build (F2 and M25 of the dashboard's whole-branch review). The readers keep
# no time that C0.3 cannot carry (`clock.carried`); the collector holds to that by itself, so that whatever a reader
# hands it, the row is served without the time, and every other row whole. Each vector fails `clock.ts`.

UNPRINTABLE = [1e18, -1e18, float("nan"), float("inf"), 253402300799.9996, -62135600400.0]
STALL = "page:" + "a" * 32
POSITRON_WHERE = "local/positron-eval-harness"

def nix_fed(ctx, state=None, **changed):
    """A tick's feed (`helpers.feed`) whose nix-steward is the one read now with `changed`: fields of its STATUS
    (`stamp`, `last_post`, `waiting_john`), of its state (`paused_since`), or of its files."""
    files = dict(run(ctx.sources.stewards())); nix = files["nix-steward"]
    status = {key: changed.pop(key) for key in ("stamp", "last_post", "waiting_john") if key in changed}
    held = {key: changed.pop(key) for key in ("paused_since",) if key in changed}
    files["nix-steward"] = replace(nix, status=replace(nix.status, **status), state=replace(nix.state, **held), **changed)
    ctx.fleet.feed(Snapshot(ctx.clock.now(), [], "ok", ([], []), state, False, files, ctx.catalog.sessions(), ctx.catalog.hosts()))

def _listed_activity(ex, t):
    ex.handed["a time"] = t; relist(ex, ARES, last_activity_at="a time")
def _channel_post(ex, t):
    ex.handed["20261111T170244Z"] = t; run(ex.ctx.fleet.mail.refresh_channels())
def _answered(ex):                                                              # nothing of the steward's waits on John
    put_item(ex.ctx.db, {**get_item(ex.ctx.db, "stq:nix-steward:nix-4"), "stream": None, "state": "answered"},
             ex.ctx.clock.now(), ex.ctx.tag_key)
def _stalled(ex):
    feed(ex.ctx, StateView(0, stall_pass(parse_ts("2026-11-12T22:10:00.000Z")), {}, {}, {}))
def _limited(ex):
    relist(ex, POSITRON, status="waiting", substate="usage-limit")
def _steward(body):
    return body["conductors"][1]["steward"]

# Each place a reader hands a time on: what is set up once; a time that shows; how the time is handed on; and what
# the snapshot that showed it reads without it.
PLACES = {
    "agent-deck's last_activity_at": (None, "2026-11-12T22:00:00.000Z", _listed_activity,
                                      lambda body: session_of(body, ARES).update(last_activity_at=None)),
    "STATUS's stamp": (None, "2026-11-12T22:00:00.000Z", lambda ex, t: nix_fed(ex.ctx, stamp=t),
                       lambda body: _steward(body).update(status=None)),                   # out of its form (C3.7)
    # the same stamp where the session's word prints it (row 6's `no STATUS since {hhmm}`): nothing asked of John,
    # and a STATUS old enough to be stale, so that the word turns on the stamp (R5 of the residual round)
    "STATUS's stamp, in its session's word": (
        _answered, "2026-11-12T21:00:00.000Z", lambda ex, t: nix_fed(ex.ctx, stamp=t, waiting_john=0),
        lambda body: (_steward(body).update(status=None, stale=False),
                      session_of(body, NIX).update(status="idle", reason={"code": "at_prompt", "text": "at its prompt"}))),
    "STATUS's last-post": (None, "2026-11-12T22:00:00.000Z", lambda ex, t: nix_fed(ex.ctx, last_post=t),
                           lambda body: _steward(body)["status"].update(last_post_at=None)),
    "steward-state.json's paused": (
        _answered, "2026-11-12T22:00:00.000Z", lambda ex, t: nix_fed(ex.ctx, paused_since=t, waiting_john=0),
        lambda body: (_steward(body).update(paused_since=None),                             # no pause is known: not Paused
                      session_of(body, NIX).update(status="idle", reason={"code": "at_prompt", "text": "at its prompt"}))),
    "state.json's last_change_epoch": (
        _stalled, "2026-11-12T22:00:00.000Z",
        lambda ex, t: feed(ex.ctx, StateView(0, stall_pass(parse_ts("2026-11-12T22:10:00.000Z")), {}, {POSITRON_WHERE: t}, {})),
        lambda body: session_of(body, POSITRON).update(                                     # row 6's second line (M25)
            reason={"code": "no_progress", "text": "no pane progress for 30 min"})),
    "state.json's scheduled_for": (
        _limited, "2026-11-13T00:00:00.000Z", lambda ex, t: feed(ex.ctx, StateView(0, None, {}, {}, {POSITRON_WHERE: (t,)})),
        lambda body: session_of(body, POSITRON).update(reason={"code": "usage_limit", "text": "usage limit"})),
    "agent-mail's last post": (None, "2026-11-11T17:02:44.000Z", _channel_post,
                               lambda body: body["topics"][0].update(last_post_at=None))}

@pytest.mark.parametrize("bad", UNPRINTABLE)
@pytest.mark.parametrize("place", list(PLACES))
def test_a_time_c0_3_cannot_carry_is_left_out_of_its_row_and_fails_no_build(tmp_path, monkeypatch, place, bad):
    ready, good, hand_on, without = PLACES[place]
    ex = example_fleet(tmp_path); ctx = ex.ctx; d = enrol(ctx); ex.handed = handed = {}
    listed, stamped = catalog_reader.parse_time, agentmail._stamp_time   # the two readers that are run here hand on what the test names
    monkeypatch.setattr(catalog_reader, "parse_time", lambda text: handed[text] if text in handed else listed(text))
    monkeypatch.setattr(agentmail, "_stamp_time", lambda text: handed[text] if text in handed else stamped(text))
    if ready is not None:
        ready(ex)
    async def served():
        async with client_for(build_app(ctx)) as c:
            read = [await get(ctx, c, d, path) for path in ("/v1/fleet", f"/v1/sessions/{ARES}", f"/v1/sessions/{POSITRON}",
                                                            f"/v1/sessions/{NIX}", "/v1/stewards/nix-steward")]
            assert [r.status for r in read] == [200] * 5
            return [await r.json() for r in read]
    hand_on(ex, parse_ts(good)); shown = run(served())[0]
    wanted = copy.deepcopy(shown); without(wanted)
    assert wanted != shown                                                       # the time showed, in its row
    hand_on(ex, bad); body, ares, positron, nix, steward = run(served())
    assert {**body, "fleet_rev": 0} == {**wanted, "fleet_rev": 0}                # the row without it; every other row whole
    assert [ares["session"], positron["session"], nix["session"]] == [session_of(body, one) for one in (ARES, POSITRON, NIX)]
    assert steward["conductor"] == body["conductors"][1]

def test_the_reviews_three_times_at_the_calendars_edge_leave_every_call_at_200(tmp_path):   # F2's own vectors
    # Through the readers themselves, each written as a steward or agent-deck would write it: a STATUS stamped in the
    # last second of 9999 with a fraction, a pause whose offset takes it past 9999, a row last active before year 1.
    ex = example_fleet(tmp_path); ctx = ex.ctx; d = enrol(ctx); nix = ctx.cfg.conductor_dir / "nix-steward"
    (nix / "STATUS").write_text("99991231T235959.999999Z tick=15 open=6 active=2 waiting-john=1 last-post=20261112T220012Z doorbell=ok\n")
    (nix / "steward-state.json").write_text('{"text_version": 1, "paused": "9999-12-31T23:59:59-08:00"}')
    relist(ex, ARES, last_activity_at="0001-01-01T00:00:00+01:00"); feed(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            read = [await get(ctx, c, d, path) for path in ("/v1/fleet", f"/v1/sessions/{ARES}", f"/v1/sessions/{NIX}",
                                                            "/v1/stewards/nix-steward")]
            assert [r.status for r in read] == [200] * 4
            return await read[0].json()
    body = run(go()); steward = body["conductors"][1]["steward"]
    assert (steward["status"], steward["stale"], steward["paused_since"]) == (None, False, None)
    assert session_of(body, ARES)["last_activity_at"] is None and session_of(body, ARES)["status"] == "needs_you"
    assert [row["id"] for row in body["sessions"]] == [ARES, POSITRON, DIRECTOR, NIX, LEDGER, PI]   # every row served

def test_a_topics_steward_is_the_first_by_name_whose_open_topic_it_is(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx; conductor = ctx.cfg.conductor_dir
    def named(*names):
        ex.deck[("conductor", "status")] = {"enabled": True, "conductors": [{"name": name} for name in names]}
        run(ctx.catalog.refresh_conductors())
    for name in ("fleet-steward", "ares-steward"):
        (conductor / name).mkdir(); (conductor / name / "TOPIC.md").write_text("# +fleet\n")
    named("director", "nix-steward", "fleet-steward", "ares-steward"); feed(ctx)
    assert [topic["steward"] for topic in body_of(ctx)["topics"]] == ["ares-steward", "nix-steward"]
    (conductor / "nix-steward" / "steward-state.json").write_text('{"text_version": 1, "closed": true}'); feed(ctx)
    assert [topic["steward"] for topic in body_of(ctx)["topics"]] == ["ares-steward", None]   # a closed topic has none

def test_a_topic_names_no_steward_that_is_no_conductor_of_the_snapshot(tmp_path):   # M27 of the review
    # a steward's directory left behind with its topic open, which `conductor status` names no more: GET /v1/stewards/{name}
    # would answer `not_a_steward` for it, so no Topic names it
    ex = example_fleet(tmp_path); ctx = ex.ctx; conductor = ctx.cfg.conductor_dir
    def named(*names):
        ex.deck[("conductor", "status")] = {"enabled": True, "conductors": [{"name": name} for name in names]}
        run(ctx.catalog.refresh_conductors())
    def read():
        body = body_of(ctx)
        assert all(topic["steward"] is None or topic["steward"] in [c["name"] for c in body["conductors"]] for topic in body["topics"])
        return [topic["steward"] for topic in body["topics"]]
    for name in ("fleet-steward", "ares-steward"):
        (conductor / name).mkdir(); (conductor / name / "TOPIC.md").write_text("# +fleet\n")
    named("director", "nix-steward", "fleet-steward"); feed(ctx)
    assert read() == ["fleet-steward", "nix-steward"]                           # ares-steward, first by name, is not named
    named("director"); assert read() == [None, None]
    named("director", "nix-steward"); assert read() == [None, "nix-steward"]
    async def detail():
        async with client_for(build_app(ctx)) as c:
            return (await get(ctx, c, d, "/v1/stewards/fleet-steward")).status
    d = enrol(ctx); assert run(detail()) == 404

def test_a_conductor_names_no_session_that_the_snapshot_leaves_out(tmp_path):    # M20 of the review
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); second = "aaaa0002-1794000002"
    def read(*rows):
        ctx.catalog = listed_catalog(ctx, [{"name": "director"}, NIX_ROW], *rows); body = body_of(ctx)
        listed = [row["id"] for row in body["sessions"]]
        assert all(c["session_id"] is None or c["session_id"] in listed for c in body["conductors"])
        director = body["conductors"][0]
        return (director["session_id"], director["title"], director["running"], director["chat_id"]), {
            row["id"]: row["role"] for row in body["sessions"] if row["conductor"] == "director"}
    assert read(director_row()) == (("0d1e2c3f-1793990000", "conductor-director", True, "chat:0d1e2c3f-1793990000"),
                                    {"0d1e2c3f-1793990000": "director"})
    archived = {**director_row(), "archived": True}
    assert read(archived) == ((None, "director", False, None), {})              # its only session archived: not running
    # An archived session that is not stopped, listed ahead of a live one, is still the pick of the one evidence rule,
    # where the conductor route would type: the Conductor names neither, and the live one is a conductor's session.
    assert read(archived, director_row(session_id=second)) == ((None, "director", False, None), {second: "conductor"})
    # A stopped one, archived or not, is passed over by that rule for the live one.
    assert read({**archived, "status": "stopped"}, director_row(session_id=second)) == (
        (second, "conductor-director", True, "chat:" + second), {second: "director"})

def test_a_conductors_chat_id_is_the_id_its_chat_has_or_would_have_and_its_sessions_a_chat_the_store_holds(tmp_path):
    # M24 of the review: the two rows of one session can differ, and C3.2 says what each means
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); director = "0d1e2c3f-1793990000"; chat = "chat:" + director
    ctx.catalog = listed_catalog(ctx, [{"name": "director"}], director_row())
    def ids():
        body = body_of(ctx)
        return body["conductors"][0]["chat_id"], session_of(body, director)["chat_id"]
    assert ids() == (chat, None)                                                # nobody has opened it: the store holds none
    session_item(ctx, chat, "chat", "conductor", director, "2026-11-07T21:00:00.000Z")
    assert ids() == (chat, chat)
    ctx.catalog = listed_catalog(ctx, [{"name": "director"}], director_row(), enabled=False)
    assert ids() == (None, chat)                                                # not enabled: no Conductor names a session
    (cc22,) = [line for line in CONTRACTS.read_text(encoding="utf-8").split("\n") if line.startswith("- **`GET /v1/fleet`** (CC-22)")]
    assert "A Conductor's `chat_id` is `chat:<session_id>` whether or not the store holds that chat" in cc22
    assert "its Session's `chat_id` (C3.7) is that id only once the store holds the chat" in cc22
    (row,) = [line for line in CONTRACTS.read_text(encoding="utf-8").split("\n") if line.startswith("| `chat_id` | string | yes |")]
    assert "`chat:<session>` when the store holds that chat, else `null`" in row and "C3.2" in row

def test_a_row_is_the_snapshots_and_none_for_one_not_listed(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx; now = ctx.clock.now(); body = body_of(ctx)
    async def go():
        assert await ctx.fleet.session_row(ARES, now) == body["sessions"][0]
        assert await ctx.fleet.session_row(PI, now) == body["sessions"][5]       # an unreachable host's, as last listed
        assert await ctx.fleet.session_row("aaaaaaa1-1794000001", now) is None   # an archived one
        assert await ctx.fleet.session_row("ffffffff-1794000000", now) is None
        assert await ctx.fleet.conductor_row("nix-steward", now) == body["conductors"][1]
        assert await ctx.fleet.conductor_row("ares-steward", now) is None
    run(go())

def test_before_the_first_tick_a_read_reads_the_stewards_itself_and_then_serves_the_ticks(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); scans = []; scan = ctx.sources.stewards
    async def counted():
        scans.append(ctx.clock.now()); return await scan()
    ctx.sources.stewards = counted
    body = run(ctx.fleet.snapshot(CTX_NOW))
    assert (body["conductors"][0]["text_version"], body["sources"]["stewards"]) == (1, {"period_s": 10, "as_of": "2026-11-07T22:20:10.000Z"})
    feed(ctx); ctx.clock.advance(4)
    (ctx.cfg.conductor_dir / "nix-steward" / "steward-state.json").write_text('{"text_version": 2}')
    body = run(ctx.fleet.snapshot(ctx.clock.now()))                              # the tick's read stands until the next
    assert (body["conductors"][0]["text_version"], body["sources"]["stewards"]["as_of"]) == (1, "2026-11-07T22:20:10.000Z")
    assert scans == [CTX_NOW, CTX_NOW]                                           # its own, then the feed's: none since
    ctx.clock.advance(1); feed(ctx)
    assert run(ctx.fleet.snapshot(ctx.clock.now()))["conductors"][0]["text_version"] == 2

def test_before_the_first_tick_each_read_takes_the_stewards_anew(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); sources = ctx.sources
    def read():
        body = run(ctx.fleet.snapshot(ctx.clock.now()))
        return body["conductors"][0]["text_version"], body["sources"]["stewards"]["as_of"]
    assert read() == (1, "2026-11-07T22:20:10.000Z")
    ctx.sources = None                                                           # no sources: none read, and none kept
    assert read() == (None, None)
    ctx.sources = sources; ctx.clock.advance(3)
    assert read() == (1, "2026-11-07T22:20:13.000Z")

def test_the_engine_feeds_the_collector_at_the_end_of_each_tick(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    engine = Engine(ctx, FakeSources(now=CTX_NOW, sessions=ctx.catalog.sessions(), hosts=ctx.catalog.hosts()))
    assert ctx.fleet.rev == 0
    run(engine.tick())
    assert ctx.fleet.rev == 1 and body_of(ctx)["sources"]["stewards"]["as_of"] == "2026-11-07T22:20:10.000Z"

def test_every_tick_feeds_the_collector_and_a_tick_that_changes_a_stewards_files_moves_the_revision(tmp_path):   # F5
    # The tick's feed is the one thing that hands the collector the stewards' files between reads (ruling 23): the
    # first tick's, the second's, whose files changed, and the third's, which changes nothing.
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    sources = FakeSources(now=CTX_NOW, sessions=ctx.catalog.sessions(), hosts=ctx.catalog.hosts())
    engine = Engine(ctx, sources); woken, fed, feed_it, notify = [], [], ctx.fleet.feed, ctx.bus.notify
    def counted():
        woken.append(ctx.fleet.rev); notify()
    def feeding(snap):
        before = len(woken); feed_it(snap); fed.append((snap.now, ctx.fleet.rev, len(woken) - before))
    ctx.bus.notify = counted; ctx.fleet.feed = feeding
    def steward():
        return ctx.fleet.refresh(ctx.clock.now())["conductors"][0]["steward"]
    run(engine.tick())
    assert fed == [(CTX_NOW, 1, 1)] and steward()["status"]["tick"] == 15
    nix = sources.steward_files["nix-steward"]
    sources.steward_files = {"nix-steward": replace(nix, status=replace(nix.status, open=9))}   # STATUS rewritten
    sources.now = CTX_NOW + 5; ctx.clock.advance(5); run(engine.tick())
    assert fed[1:] == [(CTX_NOW + 5, 2, 1)]                                      # fed again: the revision moved, the bus woken
    assert steward()["status"]["open"] == 9 and ctx.fleet.rev == 2               # and a read after it finds nothing newer
    assert body_of(ctx)["sources"]["stewards"]["as_of"] == "2026-11-07T22:20:15.000Z"
    sources.now = CTX_NOW + 10; ctx.clock.advance(5); run(engine.tick())
    assert fed[2:] == [(CTX_NOW + 10, 2, 0)]                                     # fed still; nothing moved, no word
    assert body_of(ctx)["sources"]["stewards"]["as_of"] == "2026-11-07T22:20:20.000Z"

def test_the_ticks_feed_comes_after_every_item_of_the_tick_is_written(tmp_path):   # F5: its place in the tick
    # The first tick registers the steward's question. The build that tick fed already holds it, among its session's
    # open items and its steward's open questions: a read after the tick, with no tick between, moves nothing.
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    sources = FakeSources(now=CTX_NOW, sessions=ctx.catalog.sessions(), hosts=ctx.catalog.hosts())
    engine = Engine(ctx, sources); at_feed, feed_it = [], ctx.fleet.feed
    def feeding(snap):
        at_feed.append(open_ids(ctx)); feed_it(snap)
    ctx.fleet.feed = feeding
    run(engine.tick())
    assert at_feed == [open_ids(ctx)] and "stq:nix-steward:nix-4" in at_feed[0]  # nothing of the tick is written after it
    assert ctx.fleet.rev == 1
    body = body_of(ctx)
    assert body["fleet_rev"] == 1                                                # the tick's build was whole
    assert session_of(body, NIX)["open_items"] == ["stq:nix-steward:nix-4"]
    assert body["conductors"][0]["steward"]["open_questions"] == ["stq:nix-steward:nix-4"]
    # The next tick finds the question gone from the ledger and withdraws it: the build it fed no longer holds it.
    nix = sources.steward_files["nix-steward"]
    sources.steward_files = {"nix-steward": replace(nix, ledger=replace(nix.ledger, questions=()))}
    sources.now = CTX_NOW + 5; ctx.clock.advance(5); run(engine.tick())
    assert at_feed[1] == open_ids(ctx) and "stq:nix-steward:nix-4" not in at_feed[1]
    rev = ctx.fleet.rev; body = body_of(ctx)
    assert (rev, body["fleet_rev"], body["conductors"][0]["steward"]["open_questions"]) == (2, 2, [])

def test_a_feed_that_fails_is_logged_by_its_class_and_the_tick_ends(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    engine = Engine(ctx, FakeSources(now=CTX_NOW, sessions=ctx.catalog.sessions(), hosts=ctx.catalog.hosts()))
    def broken(snap):
        raise RuntimeError("conductor-nix-steward said so")
    ctx.fleet.feed = broken
    run(engine.tick())
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [{key: value for key, value in event.items() if key != "at"} for event in events
            if event["event"] == "engine.fleet_failed"] == [{"event": "engine.fleet_failed", "error": "runtimeerror"}]
    assert "said so" not in caplog.text
    ctx.fleet = None                                                             # a context with no collector feeds none
    run(engine.tick())

def test_build_app_gives_a_context_with_no_collector_one_and_keeps_the_one_it_has(tmp_path):
    ctx = make_ctx(tmp_path); ctx.fleet = None
    build_app(ctx)
    made = ctx.fleet
    assert isinstance(made, FleetCollector) and made.rev == 0
    build_app(ctx)
    assert ctx.fleet is made

def test_content_of_leaves_out_exactly_what_the_revision_ignores(tmp_path):
    body = body_of(example_fleet(tmp_path).ctx); content = content_of(body)
    assert list(content) == ["sources", "hosts", "sessions", "conductors", "topics"]
    assert content["sources"]["channels"] == {"period_s": 60, "truncated": False}
    assert "as_of" not in content["hosts"][0] and not {"as_of", "last_activity_at"} & set(content["sessions"][0])
    assert content["hosts"][0]["since"] == body["hosts"][0]["since"] and body["sessions"][0]["as_of"] is not None   # the body untouched
    assert set(body["sessions"][0]) - set(content["sessions"][0]) == {"as_of", "last_activity_at"}
    assert (content["conductors"], content["topics"]) == (body["conductors"], body["topics"])


# The collector's loop (C3.7; the dashboard's Task 9): agent-mail's two calls, each on its period and each followed by
# a build, until the stop.

def test_the_collectors_loop_reads_both_at_once_and_builds_after_each(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; stop = asyncio.Event()
    ctx.run_text = fake_text_runner({"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}, calls)
    async def go():
        loop = asyncio.create_task(ctx.fleet.run(stop))
        await until(lambda: len(calls) == 2 and ctx.fleet.rev == 2, timeout=60)   # a build after each: the topics, the mark
        assert sorted(argv[1] for argv, _, _ in calls) == ["channels", "doctor"]
        assert all(argv == [ctx.cfg.agent_mail, argv[1]] and timeout == 15 for argv, timeout, _ in calls)
        body = ctx.fleet.refresh(ctx.clock.now())
        assert [t["channel"] for t in body["topics"]] == ["fleet", "nix-config"]
        assert body["hosts"][0]["mail_paused"] is False and body["fleet_rev"] == 2
        stop.set(); await asyncio.wait_for(loop, 60)
    run(go())

def failures(caplog):
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    return [{key: value for key, value in event.items() if key != "at"} for event in events
            if event["event"] == "fleet.refresh_failed"]

def test_a_round_of_the_loop_that_fails_is_logged_by_its_class_and_tried_again(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setitem(PERIODS, "channels", 0.01)                               # the next round at once
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; stop = asyncio.Event()
    answer = fake_text_runner({"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}, calls)
    async def failing_once(argv, **more):
        if argv[1] == "channels" and not any(call[0][1] == "channels" for call in calls):
            calls.append((list(argv), None, None))
            raise RuntimeError("boom: secret")
        return await answer(argv, **more)
    ctx.run_text = failing_once
    async def go():
        loop = asyncio.create_task(ctx.fleet.run(stop))
        await until(lambda: ctx.fleet.mail.channels() and ctx.fleet.mail.paused() is False, timeout=60)
        stop.set(); await asyncio.wait_for(loop, 60)
    run(go())
    assert failures(caplog) == [{"event": "fleet.refresh_failed", "source": "channels", "error": "runtimeerror"}]
    assert "boom" not in caplog.text and "secret" not in caplog.text
    assert [argv[1] for argv, _, _ in calls].count("channels") >= 2              # the round after the failed one read it
    now = ctx.clock.now()
    assert (ctx.fleet.mail.channels_status(now), ctx.fleet.mail.doctor_status(now)) == ("ok", "ok")

def test_a_build_that_fails_is_the_rounds_failure_and_ends_no_loop(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setitem(PERIODS, "mail_doctor", 0.01)
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; stop = asyncio.Event(); built = []
    ctx.run_text = fake_text_runner({"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}, calls)
    refresh = ctx.fleet.refresh
    def breaking_once(now):
        built.append(now)
        if len(built) == 1:
            raise ValueError("positron-eval-harness said so")
        return refresh(now)
    ctx.fleet.refresh = breaking_once
    async def go():
        loop = asyncio.create_task(ctx.fleet.run(stop))
        await until(lambda: ctx.fleet.rev >= 1 and len(built) >= 3, timeout=60)
        assert not loop.done()
        stop.set(); await asyncio.wait_for(loop, 60)
    run(go())
    (failure,) = failures(caplog)                                                # whichever round built first
    assert failure["error"] == "valueerror" and failure["source"] in ("channels", "mail_doctor")
    assert "said so" not in caplog.text and all(now == ctx.clock.now() for now in built)   # each build at the clock's time

def looping(tmp_path, monkeypatch):
    """A fixture-fleet context whose two agent-mail reads each take 20 ms, and the waits its collector's loop asks for
    between rounds: `fleet._sleep` in place of the loop's sleep records each as `(seconds asked, the loop's time)` and
    then never returns, so that a round is run once and the test's own waits, which sleep by asyncio's, go on."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); asked = []; answer = fake_text_runner(
        {"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}, [])
    async def slow(argv, **more):
        await asyncio.sleep(0.02)
        return await answer(argv, **more)
    async def recorded(seconds):
        asked.append((seconds, asyncio.get_running_loop().time())); await asyncio.Event().wait()
    ctx.run_text = slow; monkeypatch.setattr(agent_inbox.fleet, "_sleep", recorded)
    return ctx, asked

def test_between_its_reads_the_loop_waits_out_what_is_left_of_sixty_and_of_three_hundred_seconds(tmp_path, monkeypatch):
    # F6 of the review; C3.7 'What the gateway runs of agent-mail'. Each bound is by the test's own measure of the time
    # that passed, so that no load breaks it: a round that began after `began` and asked at `then` ran for no longer
    # than `then - began`, and for longer than nothing.
    ctx, asked = looping(tmp_path, monkeypatch); stop = asyncio.Event()
    async def go():
        began = asyncio.get_running_loop().time(); loop = asyncio.create_task(ctx.fleet.run(stop))
        await until(lambda: len(asked) == 2, timeout=60)
        for (seconds, then), period in zip(sorted(asked), (60, 300)):          # the topics' round, then the doctor's
            assert period - (then - began) <= seconds < period
        assert ctx.fleet.rev == 2 and len(asked) == 2                            # one round of each, and then the wait
        stop.set(); await asyncio.wait_for(loop, 60)
    run(go())

def test_a_round_that_outlasts_its_period_is_followed_at_once(tmp_path, monkeypatch):   # F6: never a wait below nothing
    monkeypatch.setitem(PERIODS, "channels", 0); monkeypatch.setitem(PERIODS, "mail_doctor", 0)
    ctx, asked = looping(tmp_path, monkeypatch); stop = asyncio.Event()
    async def go():
        loop = asyncio.create_task(ctx.fleet.run(stop))
        await until(lambda: len(asked) == 2, timeout=60)
        assert [seconds for seconds, _ in asked] == [0.0, 0.0]                   # each read took 20 ms of a period of none
        stop.set(); await asyncio.wait_for(loop, 60)
    run(go())

def test_the_loop_reads_each_again_on_its_period_until_the_stop(tmp_path, monkeypatch):
    # the periods are shortened here, so that rounds follow one another; what the loop waits is the two tests' above
    monkeypatch.setitem(PERIODS, "channels", 0.01); monkeypatch.setitem(PERIODS, "mail_doctor", 0.01)
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; stop = asyncio.Event()
    ctx.run_text = fake_text_runner({"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}, calls)
    read = lambda call: [argv[1] for argv, _, _ in calls].count(call)
    async def go():
        loop = asyncio.create_task(ctx.fleet.run(stop))
        await until(lambda: read("channels") >= 3 and read("doctor") >= 3, timeout=60)
        stop.set(); await asyncio.wait_for(loop, 60)
        assert asyncio.all_tasks() == {asyncio.current_task()}                   # neither round outlives the loop
        assert {argv[1] for argv, _, _ in calls} == {"channels", "doctor"}       # and nothing else was ever run
    run(go())

def test_the_stop_cancels_a_read_in_flight_and_closes_the_said_reads(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); stop = asyncio.Event(); never = asyncio.Event()
    begun, cancelled = [], []
    async def hung_mail(argv, *, timeout, env=None):
        begun.append(argv[1])
        try:
            await never.wait()
        except asyncio.CancelledError:
            cancelled.append(argv[1])
            raise
    async def hung_deck(argv, *, stdin=None, timeout, env=None):
        begun.append("session output")
        try:
            await never.wait()
        except asyncio.CancelledError:
            cancelled.append("session output")
            raise
    ctx.run_text = hung_mail; ctx.run = hung_deck
    async def go():
        loop = asyncio.create_task(ctx.fleet.run(stop))
        await ctx.fleet.said.ensure([ctx.catalog.session(ARES)], fresh_s=60.0, wait_s=0.01)
        await until(lambda: len(begun) == 3, timeout=60)
        assert ctx.fleet.said.in_flight() == 1 and not loop.done()
        stop.set(); await asyncio.wait_for(loop, 60)
        assert sorted(cancelled) == ["channels", "doctor", "session output"] and ctx.fleet.said.in_flight() == 0
    run(go())
