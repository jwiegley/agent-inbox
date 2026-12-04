# gateway/tests/test_health.py
import json
from datetime import date
from agent_inbox.health import Notices, Health, reconcile_day
from agent_inbox.readers.scanstate import Receipt
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.store import get_item
from agent_inbox.cli import main
from tests.fakes import FakeSources
from tests.helpers import run, make_ctx, router_row, open_ids

T0 = 1794090010.0

def test_episodes_open_update_and_clear(tmp_path):
    ctx = make_ctx(tmp_path)
    n = Notices(ctx)
    first = n.open("scanner-silent", T0)
    assert (first["id"], first["ask"], first["time_sensitive"]["value"]) == (
        "pipe:scanner-silent:1", "Scanner has not completed a pass for 5 min", True)
    assert n.open("scanner-silent", T0 + 60)["id"] == "pipe:scanner-silent:1"
    n.clear("scanner-silent", T0 + 120)
    assert get_item(ctx.db, "pipe:scanner-silent:1")["state"] == "cleared"
    assert n.open("scanner-silent", T0 + 600)["id"] == "pipe:scanner-silent:2"
    host = n.open("host-clio", T0, host="clio", n=11)
    assert (host["id"], host["ask"]) == ("pipe:host-clio:1", "clio unreachable 15 min with 11 open items")

def test_reconciliation_counts_and_notice(tmp_path):
    receipts = {"k1": Receipt("k1", "question", "local/ares-pipeline", "2b3b5c56de32", None, T0),
                "43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae":
                    Receipt("43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae", "stall", "local/ares-pipeline", None, None, T0),
                "e" * 64: Receipt("e" * 64, "error", "local/x", None, None, T0)}
    got = reconcile_day(receipts, {"qna:2b3b5c56de32", "page:43d7c292c192d038f8dc63e7bc0d86d9"}, {"2b3b5c56de32": "qna:2b3b5c56de32"},
                        {}, {"f" * 64}, 1, date(2026, 11, 7), "America/Los_Angeles")
    assert got == {"date": "2026-11-07", "discord_pages": 3, "app_items": 2, "missing": 1, "app_only": 1, "missed_menus": 1}

def test_unsigned_app_answer_raises_a_notice(tmp_path):
    ctx = make_ctx(tmp_path)
    ghost = router_row(id="eeeeeeeeeeee", status="recorded", reply="app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10")
    h = Health(ctx)
    run(h.evaluate(FakeSources(now=T0, router_rows=[RouterRow(**ghost)], stewards={}).snapshot_now(), T0))
    (item,) = [i for i in open_ids(ctx) if i.startswith("pipe:answer-unsigned:")]
    assert get_item(ctx.db, item)["ask"].startswith("An answer was recorded in your")

def test_snapshot_shape(tmp_path):
    ctx = make_ctx(tmp_path)
    snap = Health(ctx).snapshot(T0)
    assert set(snap) == {"at", "gateway", "scanner", "hosts", "sources", "unread_sessions", "writes", "router_copy",
                         "notifier", "executors", "builds", "reconciliation", "auto_approve", "web", "proxy"}
    assert snap["notifier"]["state"] == "off" and snap["writes"]["kill_switch"] is False

def test_report_command(tmp_path, capsys):
    ctx = make_ctx(tmp_path)
    assert main(["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "report", "--json"]) == 0
    # amended for phase 2D: the decision-89 signal's section, `steward_lines` (C8.11)
    assert {"resolve_times", "prose_waits", "noise", "missed_menus", "risk", "reconciliation", "steward_lines"} <= set(json.loads(capsys.readouterr().out))


# The brief's five tests end here. The ones below cover the rest of the notices, the checks, the snapshot, the
# reconciliation and the report.

import dataclasses
import hashlib
import logging
import types
import re
import sqlite3
from datetime import datetime
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.bus import Bus
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.health import DAY_KEY, NOTIFIER_OFF, RECONCILE_FROM, gateway_commit, measurements
from agent_inbox.lifecycle import close, mark_read, stream_of
from agent_inbox.limits import UNTRIPPED, make_kill_switch
from agent_inbox.model import blank_item, blank_message
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.routercopy import COPY_KEY, NO_COPY, CopyGuard
from agent_inbox.store import meta_get, meta_set, prune, put_item, put_message, txn
from tests.fakes import FIXTURES
from tests.helpers import (BUNDLE_ID, WEB_ORIGIN, ApprovedCopy, as_loopback, contract_blocks, enrol,
                           fake_runner)

TZ = "America/Los_Angeles"
DAY = 86400.0
MIDNIGHT = T0 + 34790  # 2026-11-08 00:00 in hera's zone, the first local midnight after T0 (14:20:10)
PASS = parse_pass(json.loads((FIXTURES / "state_pass.json").read_text())["last_full_monitor_pass"], TZ)  # T0 - 5
UUID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"
CHAT = "chat:48d63b54-1793914207"


class CountingBus(Bus):
    def __init__(self):
        super().__init__()
        self.words = 0

    def notify(self):
        self.words += 1
        super().notify()


class Copy:
    """A router copy's guard whose C10.1 status the test sets."""

    def __init__(self, **status):
        self.state = {**NO_COPY, "commit": "0" * 40, "approved_at": ts(T0), **status}

    def status(self):
        return dict(self.state)


def stored(ctx, item_id, *, kind="poll", source="menu", host="hera", since=T0, state="open", **fields):
    made = blank_item(item_id, kind, source, host)
    made.update(since=ts(since), ask="Ship it?", state=state, **fields)
    made["stream"] = stream_of(made)
    return put_item(ctx.db, made, since, ctx.tag_key)


def closed(ctx, item_id, since, left, **fields):
    return put_item(ctx.db, close(stored(ctx, item_id, since=since, **fields), "answered", "answered_on_discord", left,
                                  TZ), left, ctx.tag_key)


def check(health, now, **fields):
    """One run of every check over a snapshot of `fields` taken at `now`: no steward, and a pass that has just
    completed, so that the scanner is not silent, unless the test gives others."""
    fresh = StateView(1, dataclasses.replace(PASS, completed_at=now), {}, {})
    run(health.evaluate(FakeSources(now=now, **{"stewards": {}, "state": fresh, **fields}).snapshot_now(), now))


def notices(ctx):
    return {item_id: get_item(ctx.db, item_id)["ask"] for item_id in open_ids(ctx) if item_id.startswith("pipe:")}


def events(caplog):
    return [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]


def floats(value):
    if isinstance(value, float):
        return [value]
    parts = value.values() if isinstance(value, dict) else value if isinstance(value, list) else ()
    return [found for part in parts for found in floats(part)]


# The notices.

def test_a_notice_is_in_the_stream_and_each_write_but_no_other_wakes_the_streams(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.bus = CountingBus()
    n = Notices(ctx)
    first = n.open("host-clio", T0, host="clio", n=11)
    assert (first["state"], first["stream"], first["since"], ctx.bus.words) == ("open", "rest", ts(T0), 1)
    assert n.open("host-clio", T0 + 5, host="clio", n=11) == first and ctx.bus.words == 1  # nothing changed
    moved = Notices(ctx).open("host-clio", T0 + 10, host="clio", n=12)  # another instance sees the same episode
    assert (moved["id"], moved["ask"], moved["since"], moved["rev"]) == (
        "pipe:host-clio:1", "clio unreachable 15 min with 12 open items", ts(T0), first["rev"] + 1)
    assert ctx.bus.words == 2
    n.clear("host-clio", T0 + 130)
    cleared = get_item(ctx.db, "pipe:host-clio:1")
    assert (cleared["state"], cleared["stream"], cleared["reason"]) == (
        "cleared", None, {"code": "cleared", "text": "Running again 14:22", "at": ts(T0 + 130)})
    n.clear("host-clio", T0 + 135)
    assert ctx.bus.words == 3 and n.open_checks() == set()


def test_a_notice_marked_read_keeps_its_reason_when_its_condition_clears(tmp_path):
    ctx = make_ctx(tmp_path)
    n = Notices(ctx)
    item = n.open("breaker", T0, cause="digest")
    put_item(ctx.db, mark_read(item, T0 + 5, TZ, noise=False)[0], T0 + 5, ctx.tag_key)
    assert n.open("breaker", T0 + 10, cause="rate-minute")["state"] == "marked_read"  # its ask kept up to date
    n.clear("breaker", T0 + 20)
    item = get_item(ctx.db, "pipe:breaker:1")
    assert (item["state"], item["reason"]["text"], item["ask"]) == (
        "marked_read", "Marked read", "Answers paused: the breaker tripped (rate-minute)")
    assert n.open("breaker", T0 + 30, cause="digest")["id"] == "pipe:breaker:2"


def test_each_event_is_a_notice_of_its_own_that_stays_until_john_reads_it(tmp_path):
    ctx = make_ctx(tmp_path)
    n = Notices(ctx)
    n.once("not-applied", T0, q_id="nix-4", key="A")
    n.once("not-applied", T0 + 5, q_id="nix-5", key="B")
    n.clear("not-applied", T0 + 10)
    assert notices(ctx) == {"pipe:not-applied:1": "Default applied after your answer: nix-4, your A was not applied",
                            "pipe:not-applied:2": "Default applied after your answer: nix-5, your B was not applied"}
    assert get_item(ctx.db, "pipe:not-applied:2")["time_sensitive"] == {"value": True, "how": "health"}


def test_a_condition_settled_ends_its_episode_and_leaves_its_notice_until_john_reads_it(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.bus = CountingBus()
    n = Notices(ctx)
    raised = n.open("reconcile", T0, n=1)
    settled = n.settle("reconcile", T0 + 60, n=2)  # its ask brought up to date, its since and its state kept
    assert (settled["id"], settled["ask"], settled["since"], settled["state"], settled["stream"]) == (
        "pipe:reconcile:1", "Reconciliation: 2 pages reached Discord but not the app", raised["since"], "open", "rest")
    assert (n.open_checks(), n.opened_at("reconcile"), ctx.bus.words) == (set(), None, 2)
    n.clear("reconcile", T0 + 120)  # no episode is open: the notice stays
    assert notices(ctx) == {"pipe:reconcile:1": "Reconciliation: 2 pages reached Discord but not the app"}
    assert n.open("reconcile", T0 + 180, n=1)["id"] == "pipe:reconcile:2" and n.opened_at("reconcile") == T0 + 180
    put_item(ctx.db, mark_read(get_item(ctx.db, "pipe:reconcile:2"), T0 + 185, TZ, noise=False)[0], T0 + 185,
             ctx.tag_key)
    assert n.settle("reconcile", T0 + 190, n=1)["state"] == "marked_read"  # one John read stays read
    assert n.settle("reconcile", T0 + 200, n=3)["id"] == "pipe:reconcile:3"  # with none open, an event's notice
    assert n.open_checks() == set() and list(notices(ctx)) == ["pipe:reconcile:1", "pipe:reconcile:3"]
    with pytest.raises(KeyError):
        n.settle("reconcile", T0 + 210)  # its number missing


def test_a_check_outside_c11_8_or_whose_id_is_not_c0_5s_writes_nothing(tmp_path):
    ctx = make_ctx(tmp_path)
    n = Notices(ctx)
    with pytest.raises(KeyError):
        n.open("no-such-check", T0)
    with pytest.raises(ValueError):
        n.open("host-Clio.lan", T0, host="Clio.lan", n=1)
    with pytest.raises(KeyError):
        n.once("not-applied", T0, q_id="nix-4")  # its key missing
    assert (open_ids(ctx), ctx.db.execute("SELECT COUNT(*) FROM checks").fetchone()[0]) == ([], 0)


def test_what_a_notice_quotes_is_sanitized_when_it_is_raised_and_when_it_is_kept_up_to_date(tmp_path):
    ctx = make_ctx(tmp_path)
    n = Notices(ctx)
    assert n.open("breaker", T0, cause="\x1b[31mdigest\x1b[0m\u200b")["ask"] == (
        "Answers paused: the breaker tripped (digest)")
    assert n.open("breaker", T0, cause="roster\u202e")["ask"] == "Answers paused: the breaker tripped (roster)"


# The checks.

def test_the_scanner_is_silent_five_minutes_after_its_last_pass_or_the_gateways_start_with_none(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)  # started at T0, the context's clock
    check(h, T0 + 299, state=None)
    assert notices(ctx) == {}
    check(h, T0 + 300, state=None)
    assert notices(ctx) == {"pipe:scanner-silent:1": "Scanner has not completed a pass for 5 min"}
    fresh = StateView(2, dataclasses.replace(PASS, completed_at=T0 + 400), {}, {})
    check(h, T0 + 401, state=fresh)
    assert notices(ctx) == {} and get_item(ctx.db, "pipe:scanner-silent:1")["reason"]["text"] == "Running again 14:26"
    check(h, T0 + 699, state=fresh)
    assert notices(ctx) == {}
    check(h, T0 + 700, state=fresh)
    assert list(notices(ctx)) == ["pipe:scanner-silent:2"]


def test_a_host_unreachable_fifteen_minutes_with_rows_in_the_stream_has_a_notice_until_it_is_listed_again(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    stored(ctx, "qna:" + "c" * 12, host="clio")
    down = {"hera": HostState(True, T0, T0), "clio": HostState(False, T0, None),
            "andoria-08": HostState(False, T0, None)}
    check(h, T0 + 899, hosts=down)
    assert notices(ctx) == {}
    check(h, T0 + 900, hosts=down)  # andoria-08 has no rows in the stream
    assert notices(ctx) == {"pipe:host-clio:1": "clio unreachable 15 min with 1 open items"}
    stored(ctx, "qna:" + "d" * 12, host="clio")
    check(h, T0 + 905, hosts=down)
    assert notices(ctx) == {"pipe:host-clio:1": "clio unreachable 15 min with 2 open items"}
    check(h, T0 + 910, hosts={"hera": HostState(True, T0, T0)})  # a catalog that has not listed clio says nothing
    assert list(notices(ctx)) == ["pipe:host-clio:1"]
    restarted = Health(ctx)  # whose catalog first tried clio at its start: the notice raised stands, kept up to date
    stored(ctx, "qna:" + "e" * 12, host="clio")
    check(restarted, T0 + 1001, hosts={"clio": HostState(False, T0 + 1000, None)})
    assert notices(ctx) == {"pipe:host-clio:1": "clio unreachable 15 min with 3 open items"}
    check(restarted, T0 + 1005, hosts={"clio": HostState(True, T0 + 1005, T0 + 1005)})
    assert notices(ctx) == {} and get_item(ctx.db, "pipe:host-clio:1")["state"] == "cleared"


def test_a_host_whose_pi_sessions_ssh_cannot_read_has_one_notice_from_five_minutes_on_until_a_read_is_got(tmp_path):
    # The reader of Pi's session files (C8.13) says which hosts' rounds are failing, and since when: one episode a
    # host on the Health page, and not a line a round.
    ctx = make_ctx(tmp_path)
    failing = {"clio": T0}
    ctx.pinative = types.SimpleNamespace(failing=lambda: dict(failing))
    h = Health(ctx)
    check(h, T0 + 299)
    assert notices(ctx) == {}                                   # a round or two that fail raise nothing
    check(h, T0 + 300)
    assert notices(ctx) == {"pipe:pi-unread-clio:1": "Pi and Claude sessions on clio unread since 14:20: ssh failed"}
    notice = get_item(ctx.db, "pipe:pi-unread-clio:1")
    assert notice["time_sensitive"] == {"value": False, "how": None} and notice["kind"] == "notice"
    for dt in (330, 600, 3 * 86400):                            # one notice, however long, and it never expires open
        check(h, T0 + dt)
    assert list(notices(ctx)) == ["pipe:pi-unread-clio:1"] and get_item(ctx.db, "pipe:pi-unread-clio:1")["rev"] == 1
    failing["andoria-08"] = T0 + 3 * 86400                       # another host has its own
    check(h, T0 + 3 * 86400 + 400)
    assert sorted(notices(ctx)) == ["pipe:pi-unread-andoria-08:1", "pipe:pi-unread-clio:1"]
    del failing["clio"]                                          # a read of clio was got
    check(h, T0 + 3 * 86400 + 405)
    assert list(notices(ctx)) == ["pipe:pi-unread-andoria-08:1"]
    cleared = get_item(ctx.db, "pipe:pi-unread-clio:1")
    assert (cleared["state"], cleared["reason"]["text"].split()[0]) == ("cleared", "Running")
    failing["clio"] = T0 + 4 * 86400                             # and when it fails again, that is a new episode
    check(h, T0 + 4 * 86400 + 300)
    assert sorted(notices(ctx)) == ["pipe:pi-unread-andoria-08:1", "pipe:pi-unread-clio:2"]


def test_with_no_reader_nothing_is_said_and_a_host_that_names_no_id_is_logged_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0 + 900)
    assert ctx.pinative is None and notices(ctx) == {}
    ctx.pinative = types.SimpleNamespace(failing=lambda: {"Clio.lan": T0})
    check(h, T0 + 900)
    check(h, T0 + 905)
    assert notices(ctx) == {} and [e["event"] for e in events(caplog)] == ["health.host_unnamed"]
    ctx.pinative = types.SimpleNamespace(failing=lambda: 1 / 0)   # a reader that fails stops no other check
    check(h, T0 + 910)
    assert "health.check_failed" in [e["event"] for e in events(caplog)]


def test_a_host_whose_check_makes_no_c0_5_id_is_logged_and_has_no_notice(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    stored(ctx, "qna:" + "c" * 12, host="Clio.lan")
    check(Health(ctx), T0 + 900, hosts={"Clio.lan": HostState(False, T0, None)})
    assert notices(ctx) == {} and [{key: e[key] for key in ("event", "host")} for e in events(caplog)] == [
        {"event": "health.host_unnamed", "host": {"len": 8, "sha256": hashlib.sha256(b"Clio.lan").hexdigest()}}]


def test_router_drift_while_the_guard_reports_drift_or_a_path_is_paused_and_router_changed_while_commits_since(
        tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.copy = Copy(commits_since=3, files_changed=2)
    h = Health(ctx)
    check(h, T0)
    assert notices(ctx) == {"pipe:router-changed:1": "Router changed: 2 files, 3 commits · Review"}
    changed = get_item(ctx.db, "pipe:router-changed:1")
    assert (changed["notice_action"], changed["time_sensitive"]) == ("review-router", {"value": False, "how": None})
    for path in ("discussion", "router"):
        ctx.switches.pause_path(path, "router_drift", T0)
    check(h, T0 + 5)
    # amended for the coordinator's ruling of 2026-12-02 (J99): the notice says what it is and what to do, where it
    # read `Router store changed: answers paused on router, discussion until you approve the refresh`
    assert notices(ctx)["pipe:router-drift:1"] == (
        "The director's router copy on hera is not approved, so cards and replies to a discussion are answered at "
        "the terminal. To approve it, at hera's terminal: agent-inbox approve-router")
    ctx.switches.resume_path("router")
    ctx.switches.resume_path("discussion")
    ctx.copy.state.update(drift=True)  # a reading of drift whose pause the guard has not settled yet
    check(h, T0 + 10)
    assert notices(ctx)["pipe:router-drift:1"] == (
        "The director's router copy on hera is not approved, so cards are answered at the terminal. "
        "To approve it, at hera's terminal: agent-inbox approve-router")
    ctx.copy.state.update(drift=False, commits_since=0, files_changed=0)
    check(h, T0 + 15)
    assert notices(ctx) == {}
    assert [get_item(ctx.db, i)["state"] for i in ("pipe:router-changed:1", "pipe:router-drift:1")] == ["cleared"] * 2


def test_before_the_first_approval_the_drift_notice_names_every_path_paused_though_drift_is_false(tmp_path):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    ctx.copy = CopyGuard(ctx.db, ctx.cfg, ctx.switches, run=fake_runner({}, []))
    assert ctx.copy.check_files(T0) is False
    assert (ctx.copy.status()["commit"], ctx.copy.status()["drift"]) == (None, False)
    # Task 2 of the dialog plan: no copy carries no capability (C8.9, C10.1)
    assert Health(ctx).snapshot(T0)["router_copy"]["capabilities"] == {"r1": False, "r2": False, "r6": False,
                                                                        "r8": False, "no_then_chat": False,
                                                                        "handover": False}
    check(Health(ctx), T0)
    assert notices(ctx) == {"pipe:router-drift:1": (
        "The director's router copy on hera is not approved, so cards, declared polls and replies to a discussion "
        "are answered at the terminal. To approve it, at hera's terminal: agent-inbox approve-router")}


def test_the_breaker_notice_is_raised_at_the_trip_and_cleared_once_the_breaker_is_reset(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    ctx.attach_health(h)
    for _ in range(3):
        ctx.switches.note_digest_mismatch(T0)
    assert notices(ctx) == {"pipe:breaker:1": "Answers paused: the breaker tripped (digest)"}  # before any check
    check(h, T0 + 5)
    assert list(notices(ctx)) == ["pipe:breaker:1"]
    ctx.switches.reset_breaker(T0 + 10, by="terminal")
    check(h, T0 + 15)
    assert notices(ctx) == {} and get_item(ctx.db, "pipe:breaker:1")["state"] == "cleared"


def test_a_trip_rolled_back_with_its_request_leaves_no_notice_and_one_that_cannot_be_written_fails_no_trip(
        tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    ctx.attach_health(h)
    with pytest.raises(RuntimeError), txn(ctx.db):
        for _ in range(3):
            ctx.switches.note_digest_mismatch(T0)
        raise RuntimeError("the request failed after the trip")
    assert (ctx.switches.breaker()["tripped"], open_ids(ctx), Notices(ctx).open_checks()) == (False, [], set())

    def refused(*args, **kwargs):
        raise sqlite3.OperationalError("database is locked")
    monkeypatch.setattr(h.notices, "open", refused)
    for _ in range(3):
        ctx.switches.note_digest_mismatch(T0 + 1)
    assert ctx.switches.breaker()["tripped"] and open_ids(ctx) == []
    assert [{key: e[key] for key in ("event", "check", "error")} for e in events(caplog)] == [
        {"event": "health.notice_failed", "check": "breaker", "error": "operationalerror"}]


def test_an_app_answer_that_the_audit_accepted_is_signed_and_every_other_app_row_raises_a_notice_once(tmp_path):
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)  # the iPhone
    accepted, refused = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", UUID
    # Amended for the coordinator's ruling on Task 36 (in 40c): an answer signs only the reply on its own row's item,
    # so each record names the row its reply is on.
    for answer_id, verdict, extra, row_id in ((accepted, "accepted", {"replayed": False}, "aaaaaaaaaaaa"),
                                              (refused, "refused", {}, "bbbbbbbbbbbb")):
        append_audit(ctx.db, audit_body("answer", T0, device_id=device, answer_id=answer_id,
                                        target="qna:" + row_id, path="screen", verdict=verdict, **extra), T0)
    # amended for F6 of the whole-branch review: the gateway applied the accepted answer's hold, as R1's call needs
    append_audit(ctx.db, audit_body("hold-apply", T0, device_id=device, hold_id=UUID, hold_op="answer",
                                    target="qna:aaaaaaaaaaaa", targets=None, answer_id=accepted), T0)
    rows = [RouterRow(**router_row(id=row_id, status="recorded", reply=reply)) for row_id, reply in (
        ("aaaaaaaaaaaa", f"app:{device}:screen:{accepted}"), ("bbbbbbbbbbbb", f"app:{device}:swipe:{refused}"),
        ("cccccccccccc", f"app:ha:watch:{UUID}"), ("dddddddddddd", "app:not-c8-2"),
        ("eeeeeeeeeeee", "1435990000000000000"), ("ffffffffffff", None))]
    h = Health(ctx)
    check(h, T0, router_rows=rows)
    assert notices(ctx) == {
        "pipe:answer-unsigned:1": "An answer was recorded in your iPhone's name that it did not send",
        "pipe:answer-unsigned:2": "An answer was recorded in your Watch's name that it did not send",
        "pipe:answer-unsigned:3": "An answer was recorded in your app's name that it did not send"}
    check(h, T0 + 5, router_rows=rows)  # each row once
    check(h, T0 + 10, router_rows=None)  # a store that could not be read
    later = RouterRow(**router_row(id="999999999999", status="recorded", reply=f"app:7c1e2b9a40d3:screen:{UUID}"))
    check(h, T0 + 15, router_rows=[*rows, later])
    assert len(notices(ctx)) == 4 and notices(ctx)["pipe:answer-unsigned:4"] == (
        "An answer was recorded in your device 7c1e2b9a40d3's name that it did not send")


def test_an_active_device_with_no_pair_confirm_record_is_unseen_until_it_is_revoked(tmp_path):
    ctx = make_ctx(tmp_path)
    enrol(ctx)
    for device_id, name, created in (("bbbbbbbbbbbb", "Rogue", T0), ("cccccccccccc", "Old", T0 - 366 * DAY)):
        ctx.db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, "
                       "roster_key, comparison_code, created_at, paired_at, approved_by) "
                       "VALUES (?, ?, 'ios', 'secure-enclave', 'active', '[]', ?, ?, NULL, ?, ?, 'terminal')",
                       (device_id, name, device_id.encode(), name.encode(), created, created))
    h = Health(ctx)
    check(h, T0)  # a row that says its device was enrolled over a year ago is named all the same
    assert notices(ctx) == {"pipe:roster-unseen:1": "A device you did not approve is enrolled: Rogue, Old"}
    ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = 'bbbbbbbbbbbb'")
    check(h, T0 + 5)
    assert notices(ctx) == {"pipe:roster-unseen:1": "A device you did not approve is enrolled: Old"}
    ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = 'cccccccccccc'")
    check(h, T0 + 10)
    assert notices(ctx) == {} and get_item(ctx.db, "pipe:roster-unseen:1")["state"] == "cleared"


def test_a_device_paired_and_a_build_approved_over_a_year_ago_stay_seen_and_approved_through_the_prune(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.clock.t = T0 - 400 * DAY
    phone = enrol(ctx)
    ctx.db.execute("UPDATE devices SET build = ? WHERE device_id = ?",
                   (json.dumps({"commit": "a" * 40, "profile_expires_at": None}), phone))
    append_audit(ctx.db, audit_body("build-approve", T0 - 400 * DAY, commit="a" * 40, by="terminal",
                                    verdict="accepted"), T0 - 400 * DAY)
    ctx.clock.t = T0
    prune(ctx.db, T0)
    assert [row["op"] for row in ctx.db.execute("SELECT op FROM audit ORDER BY seq")] == ["pair-confirm",
                                                                                         "build-approve"]
    h = Health(ctx)
    check(h, T0)
    assert notices(ctx) == {} and h.snapshot(T0)["builds"][0]["approved"] is True


def test_a_check_that_fails_is_logged_and_keeps_no_other_from_its_turn(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    ctx.copy = Copy(commits_since=1, files_changed=1)
    h = Health(ctx)

    def broken(snap, now):
        raise RuntimeError("no")
    monkeypatch.setattr(h, "_scanner_silent", broken)
    check(h, T0 + 600)
    assert list(notices(ctx)) == ["pipe:router-changed:1"]
    assert [{key: e[key] for key in ("event", "check", "error")} for e in events(caplog)] == [
        {"event": "health.check_failed", "check": "scanner-silent", "error": "runtimeerror"}]


def test_the_context_takes_its_snapshot_and_its_notices_from_attach_health(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    ctx.attach_health(h)
    assert ctx.health_checks is h and ctx.switches.on_trip == h.breaker_tripped
    ctx.clock.advance(30)
    assert ctx.health() == h.snapshot(T0 + 30)
    ctx.raise_notice("not-applied", q_id="nix-4", key="A")
    assert notices(ctx) == {"pipe:not-applied:1": "Default applied after your answer: nix-4, your A was not applied"}
    assert get_item(ctx.db, "pipe:not-applied:1")["since"] == ts(T0 + 30)


def test_the_engine_runs_the_checks_at_each_tick_once_the_context_has_them(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    ghost = router_row(id="eeeeeeeeeeee", status="recorded", reply=f"app:7c1e2b9a40d3:screen:{UUID}")
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[RouterRow(**ghost)], stewards={}))
    run(engine.tick())
    assert open_ids(ctx) == []
    h = Health(ctx)
    ctx.attach_health(h)
    ctx.bus = CountingBus()
    run(engine.tick())
    assert open_ids(ctx) == ["pipe:answer-unsigned:1"] and ctx.bus.words >= 1

    async def broken(snap, now):
        raise RuntimeError("no")
    monkeypatch.setattr(h, "evaluate", broken)
    assert run(engine.tick()).created == 0
    assert [e["error"] for e in events(caplog) if e["event"] == "engine.health_failed"] == ["runtimeerror"]


# The snapshot.

def test_the_snapshot_emits_every_key_of_c10_1_with_null_where_nothing_is_known_yet(tmp_path):
    ctx = make_ctx(tmp_path)
    snap = Health(ctx).snapshot(T0)
    assert list(snap) == ["at", "gateway", "scanner", "hosts", "sources", "unread_sessions", "writes", "router_copy",
                          "notifier", "executors", "builds", "reconciliation", "auto_approve", "web", "proxy"]
    assert snap["unread_sessions"] == []                                                 # no reader, and so none
    assert list(snap) == list(json.loads(contract_blocks("10.1")[0]))                    # C10.1's keys, in its order
    assert snap["auto_approve"] == json.loads(contract_blocks("10.1")[0])["auto_approve"]   # off, and never set
    assert (snap["at"], snap["gateway"]) == (ts(T0), {"env": "prod", "commit": None, "started_at": ts(T0)})
    assert snap["scanner"] == {"last_pass_at": None, "last_pass_ok": None, "silent_s": None, "hosts_ok": [],
                               "hosts_failed": []}
    assert snap["hosts"] == [] and snap["sources"] == {
        "router_store": "unreadable", "discussion_store": "unreadable", "state_json": "unreadable",
        "catalog": "unreadable", "stewards": "unreadable",
        "channels": "unreadable", "mail_doctor": "unreadable", "session_output": "ok"}   # the dashboard's Task 9
    assert snap["writes"] == {"enabled": True, "kill_switch": False, "breaker": UNTRIPPED, "paused": []}
    assert snap["router_copy"] == ApprovedCopy().status() and snap["notifier"] == NOTIFIER_OFF
    # Task 2 of the dialog plan: make_ctx's copy carries the slice-1 copy's markers, R1 and R2 (C8.9)
    assert snap["router_copy"]["capabilities"] == {"r1": True, "r2": True, "r6": False, "r8": False,
                                                   "no_then_chat": False, "handover": False}
    ctx.copy = None  # a context with no guard: C10.1's router_copy before any approval
    assert Health(ctx).snapshot(T0)["router_copy"]["capabilities"] == {"r1": False, "r2": False, "r6": False,
                                                                        "r8": False, "no_then_chat": False,
                                                                        "handover": False}
    assert snap["executors"] == {"router": 0, "discussion": 0, "conductor": 0}
    assert (snap["builds"], snap["reconciliation"]) == ([], None) and floats(snap) == []
    assert (snap["web"], snap["proxy"]) == (None, None)                 # the web mode's two keys, in `addresses` mode


# The web mode's two keys (C10.1, C0.7), and the gateway's commit from its environment.

def test_the_snapshot_names_the_web_bundle_its_origin_and_the_proxys_state(tmp_path):
    ctx = as_loopback(make_ctx(tmp_path / "web"))
    assert Health(ctx).snapshot(T0)["web"] == {"bundle": None, "origin": WEB_ORIGIN}     # before the app is built
    build_app(ctx)
    snap = Health(ctx).snapshot(T0)
    assert list(snap)[-2:] == ["web", "proxy"]
    assert (snap["web"], snap["proxy"]) == ({"bundle": BUNDLE_ID, "origin": WEB_ORIGIN}, "ok")
    ctx.unforwarded = True
    assert Health(ctx).snapshot(T0)["proxy"] == "no_forwarded_address"
    dev = as_loopback(make_ctx(tmp_path / "dev", "dev"))
    (dev.cfg.web_root / "build.json").unlink()
    build_app(dev)
    assert Health(dev).snapshot(T0)["web"] == {"bundle": None, "origin": "http://127.0.0.1:7444"}
    native = Health(make_ctx(tmp_path / "native")).snapshot(T0)
    assert (native["web"], native["proxy"]) == (None, None)


def test_the_gateways_commit_is_its_environments_when_that_is_40_hex_and_gits_otherwise(monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    def read(value):
        if value is None:
            monkeypatch.delenv("AGENT_INBOX_COMMIT", raising=False)
        else:
            monkeypatch.setenv("AGENT_INBOX_COMMIT", value)
        gateway_commit.cache_clear()
        return gateway_commit()
    def ignored():
        events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
        return [e for e in events if e["event"] == "health.commit_ignored"]
    try:
        from_git = read(None)                                     # unset: git's answer, as today (None off a checkout)
        assert from_git is None or re.fullmatch("[0-9a-f]{40}", from_git)
        assert read("0123456789abcdef0123456789abcdef01234567") == "0123456789abcdef0123456789abcdef01234567"
        assert ignored() == []
        for n, bad in enumerate(("", "dev", "0123456789ABCDEF0123456789ABCDEF01234567", "a" * 39, "a" * 41,
                                 "a" * 40 + "\n", " " + "a" * 40), 1):
            assert read(bad) == from_git, repr(bad)               # malformed: ignored, and git's answer stands
            assert len(ignored()) == n and set(ignored()[-1]) == {"at", "event"}     # once a read, the value never
        assert gateway_commit() == from_git and len(ignored()) == 7                  # cached: no second line
    finally:
        monkeypatch.delenv("AGENT_INBOX_COMMIT", raising=False)
        gateway_commit.cache_clear()


def test_a_commit_set_in_the_environment_asks_git_nothing(monkeypatch):
    # The whole-branch review's pin: a packaged gateway is no checkout, and a read that asked git first and then
    # preferred the variable would give every answer of the test above.
    asked = []
    def git(repo, rev):
        asked.append(rev)
        return "f" * 40
    monkeypatch.setattr(health_module, "resolve_commit", git)
    try:
        monkeypatch.setenv("AGENT_INBOX_COMMIT", "0123456789abcdef0123456789abcdef01234567")
        gateway_commit.cache_clear()
        assert (gateway_commit(), asked) == ("0123456789abcdef0123456789abcdef01234567", [])
        monkeypatch.setenv("AGENT_INBOX_COMMIT", "dev")            # the control: one that is ignored does ask git
        gateway_commit.cache_clear()
        assert (gateway_commit(), asked) == ("f" * 40, ["HEAD"])
    finally:
        monkeypatch.delenv("AGENT_INBOX_COMMIT", raising=False)
        gateway_commit.cache_clear()


def test_the_snapshot_reads_the_scanner_the_sources_and_the_hosts(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    ctx.catalog.set_hosts({"hera": HostState(True, T0, T0), "clio": HostState(False, T0 - 60, None)})
    stored(ctx, "qna:" + "c" * 12, host="clio")
    stored(ctx, "qna:" + "d" * 12, host="clio", blocking={"value": True, "how": "modal", "blocks": None})
    h = Health(ctx)
    nix = FakeSources(now=T0).steward_files["nix-steward"]
    check(h, T0 + 130, state=StateView(1, PASS, {}, {}), router_source="locked", state_source="stale",
          stewards={"nix-steward": dataclasses.replace(nix, ledger=None)})
    got = h.snapshot(T0 + 130)
    assert got["gateway"]["commit"] == gateway_commit()
    assert got["scanner"] == {"last_pass_at": "2026-11-07T22:20:05.000Z", "last_pass_ok": False, "silent_s": 120,
                              "hosts_ok": ["andoria-08", "hera"], "hosts_failed": ["clio"]}
    assert got["sources"] == {"router_store": "locked", "discussion_store": "ok", "state_json": "stale",
                              "catalog": "ok", "stewards": "unreadable",
                              "channels": "unreadable", "mail_doctor": "unreadable", "session_output": "ok"}
    assert got["hosts"] == [
        {"host": "hera", "reachable": True, "since": ts(T0), "open_items": 0, "blocking_items": 0},
        {"host": "clio", "reachable": False, "since": ts(T0 - 60), "open_items": 2, "blocking_items": 1}]
    check(h, T0 + 135, stewards={"nix-steward": nix})
    assert h.snapshot(T0 + 135)["sources"]["stewards"] == "ok" and floats(h.snapshot(T0 + 135)) == []


# The fleet's three sources (C10.1; the dashboard's Task 9), after `stewards` and in the vocabulary's order.

from agent_inbox.readers.run import RunResult, TextResult
from agent_inbox.vocab import FLEET_SOURCES
from tests.helpers import CHANNELS_TEXT, fake_text_runner

def test_the_fleets_three_sources_follow_their_readers(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); h = Health(ctx); replies = {"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}
    ctx.run_text = fake_text_runner(replies, [])
    assert list(h.snapshot(T0)["sources"]) == ["router_store", "discussion_store", "state_json", "catalog", "stewards",
                                               "channels", "mail_doctor", "session_output"]
    run(ctx.fleet.mail.refresh_channels()); run(ctx.fleet.mail.refresh_doctor())
    now = ctx.clock.now(); sources = lambda t: {k: h.snapshot(t)["sources"][k] for k in FLEET_SOURCES}
    assert sources(now) == {"channels": "ok", "mail_doctor": "ok", "session_output": "ok"}
    assert sources(now + 181) == {"channels": "stale", "mail_doctor": "ok", "session_output": "ok"}
    replies["doctor"] = TextResult(2, "", False); run(ctx.fleet.mail.refresh_doctor())
    assert sources(now)["mail_doctor"] == "unreadable"
    ctx.fleet = None; assert sources(now) == {"channels": "unreadable", "mail_doctor": "unreadable", "session_output": "ok"}

def test_session_output_is_unreadable_while_heras_last_three_reads_failed(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); h = Health(ctx)
    ctx.run = fake_runner({("session", "output"): RunResult(1, None, 0, "0" * 64, False)}, [])
    hera = list(ctx.catalog.sessions().values())
    run(ctx.fleet.said.ensure(hera, fresh_s=60.0))                              # three sessions of hera's, each read failing
    assert len(hera) == 3 and h.snapshot(T0)["sources"]["session_output"] == "unreadable"
    assert list(h.snapshot(T0)["sources"])[-3:] == list(FLEET_SOURCES)
    run(ctx.fleet.said.aclose())


def test_the_snapshot_reports_the_switches_the_executors_and_the_builds(tmp_path):
    ctx = make_ctx(tmp_path)
    iphone, ipad = enrol(ctx), enrol(ctx, 3, 4)
    ctx.db.execute("UPDATE devices SET build = ? WHERE device_id = ?",
                   (json.dumps({"commit": "a" * 40, "profile_expires_at": ts(T0 + 7 * DAY)}), ipad))
    append_audit(ctx.db, audit_body("build-approve", T0, commit="a" * 40, by="terminal", verdict="accepted"), T0)
    make_kill_switch(ctx.cfg)
    ctx.switches.pause_path("conductor", "router_drift", T0)
    stored(ctx, "qna:" + "a" * 12, state="sending")
    for text in ("by the discussion", "by the conductor route"):
        message = {**blank_message(CHAT, None, "john", ts(T0)), "text": text, "delivery": {"state": "sending"}}
        kept = put_message(ctx.db, message, T0, f"turn:{text}", False)
    ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, op, prompt, state) "
                   "VALUES ('s1', '48d63b54-1793914207', ?, ?, 'message', 'x', 'sending')", (CHAT, kept["message_id"]))
    got = Health(ctx).snapshot(T0)
    assert got["writes"] == {"enabled": False, "kill_switch": True, "breaker": UNTRIPPED,
                             "paused": [{"path": "conductor", "cause": "router_drift", "since": ts(T0)}]}
    assert got["executors"] == {"router": 1, "discussion": 1, "conductor": 1}
    assert got["builds"] == [
        {"device_id": iphone, "name": "iPhone", "commit": "dev", "profile_expires_at": None, "approved": False,
         "last_refresh": None},
        {"device_id": ipad, "name": "iPad", "commit": "a" * 40, "profile_expires_at": ts(T0 + 7 * DAY),
         "approved": True, "last_refresh": None}]
    dev = make_ctx(tmp_path / "dev", "dev")
    enrol(dev)
    assert Health(dev).snapshot(T0)["builds"][0]["approved"] is True  # a development build, on the development gateway


def test_the_snapshot_changes_with_what_it_reports_and_not_with_the_clock_alone(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0, state=StateView(1, PASS, {}, {}))  # the pass completed at T0 - 5

    def without_at(now):
        return {key: value for key, value in h.snapshot(now).items() if key != "at"}
    assert without_at(T0 + 10) == without_at(T0 + 54)
    assert without_at(T0 + 55)["scanner"]["silent_s"] == 60


# The reconciliation.

def receipt(key, kind="error", question_id=None, discussion_id=None, sent_at=T0 + 30):
    return Receipt(key, kind, "local/x", question_id, discussion_id, sent_at)


def test_a_day_is_reconciled_by_the_local_date_its_receipts_were_sent(tmp_path):
    midnight = datetime(2026, 11, 8, tzinfo=ZoneInfo(TZ)).timestamp()
    receipts = {"a" * 64: receipt("a" * 64, sent_at=midnight - 1), "b" * 64: receipt("b" * 64, sent_at=midnight),
                "c" * 64: receipt("c" * 64, discussion_id="d-1", sent_at=midnight + 5),
                "d" * 64: receipt("d" * 64, kind="question", sent_at=midnight + 6)}
    items = {"page:" + "b" * 32, CHAT, "stq:nix-steward:nix-4"}
    assert reconcile_day(receipts, items, {}, {"d-1": CHAT}, {"a" * 64, "e" * 64}, 2, date(2026, 11, 8), TZ,
                         page_items={"d" * 64: "stq:nix-steward:nix-4"}) == {
        "date": "2026-11-08", "discord_pages": 3, "app_items": 3, "missing": 0, "app_only": 1, "missed_menus": 2}
    assert reconcile_day(receipts, items, {}, {}, set(), 0, date(2026, 11, 7), TZ)["discord_pages"] == 1


def test_the_reconciliation_runs_on_a_new_state_and_raises_its_notice_while_pages_are_missing(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0)  # the first check: receipts count from here
    assert meta_get(ctx.db, RECONCILE_FROM) == repr(T0)
    key = "a" * 64
    view = StateView(1, PASS, {key: receipt(key)}, {})
    check(h, T0 + 60, state=view, state_changed=True)
    day = {"date": "2026-11-07", "discord_pages": 1, "app_items": 0, "missing": 1, "app_only": 0, "missed_menus": 0}
    assert notices(ctx) == {"pipe:reconcile:1": "Reconciliation: 1 pages reached Discord but not the app"}
    assert json.loads(meta_get(ctx.db, DAY_KEY + "2026-11-07")) == day == h.snapshot(T0 + 60)["reconciliation"]
    native = {**blank_item("page:x", "notice", "page")["native"], "dedupe_key": key}
    stored(ctx, "page:" + key[:32], kind="notice", source="page", since=T0 + 62, native=native)
    check(h, T0 + 65, state=view)  # no new state.json: nothing is reconciled
    assert "pipe:reconcile:1" in notices(ctx)
    check(h, T0 + 70, state=view, state_changed=True)
    assert notices(ctx) == {} and h.snapshot(T0 + 70)["reconciliation"] == {**day, "app_items": 1, "missing": 0}


def test_receipts_sent_before_the_first_check_are_never_the_apps_to_hold(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0 + 100)
    early, late = "a" * 64, "b" * 64
    native = {**blank_item("page:x", "notice", "page")["native"], "dedupe_key": early}
    stored(ctx, "page:" + early[:32], kind="notice", source="page", since=T0 + 100, native=native)
    view = StateView(1, PASS, {early: receipt(early, sent_at=T0 + 30), late: receipt(late, sent_at=T0 + 130)}, {})
    check(h, T0 + 140, state=view, state_changed=True)
    assert h.snapshot(T0 + 140)["reconciliation"] == {
        "date": "2026-11-07", "discord_pages": 1, "app_items": 0, "missing": 1, "app_only": 0, "missed_menus": 0}


def test_the_day_that_ended_is_reconciled_once_more_at_the_first_check_after_midnight(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0)
    key = "a" * 64
    view = StateView(1, PASS, {key: receipt(key)}, {})
    check(h, T0 + 60, state=view, state_changed=True)
    native = {**blank_item("page:x", "notice", "page")["native"], "dedupe_key": key}
    stored(ctx, "page:" + key[:32], kind="notice", source="page", since=T0 + 3600, native=native)
    stored(ctx, "menu:48d63b54-1793914207", since=T0 + 3700)
    check(h, MIDNIGHT + 5, state=view)
    assert json.loads(meta_get(ctx.db, DAY_KEY + "2026-11-07")) == {
        "date": "2026-11-07", "discord_pages": 1, "app_items": 1, "missing": 0, "app_only": 0, "missed_menus": 1}
    today = {"date": "2026-11-08", "discord_pages": 0, "app_items": 0, "missing": 0, "app_only": 0, "missed_menus": 0}
    assert json.loads(meta_get(ctx.db, DAY_KEY + "2026-11-08")) == today == h.snapshot(MIDNIGHT + 5)["reconciliation"]
    assert [item_id for item_id in open_ids(ctx) if item_id.startswith("pipe:reconcile:")] == []


def page_item(ctx, key, since):
    native = {**blank_item("page:x", "notice", "page")["native"], "dedupe_key": key}
    return stored(ctx, "page:" + key[:32], kind="notice", source="page", since=since, native=native)


def reconciles(ctx):
    """The open `reconcile` notices, by id: the views of these tests keep one pass, so the scanner falls silent."""
    return {item_id: ask for item_id, ask in notices(ctx).items() if item_id.startswith("pipe:reconcile:")}


def test_a_day_that_ends_with_pages_still_missing_leaves_its_notice_until_john_reads_it(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0)
    lost, later = "a" * 64, "b" * 64
    view = StateView(1, PASS, {lost: receipt(lost, sent_at=MIDNIGHT - 600)}, {})  # Discord took it at 23:50
    check(h, MIDNIGHT - 590, state=view, state_changed=True)
    first = "Reconciliation: 1 pages reached Discord but not the app"
    assert reconciles(ctx) == {"pipe:reconcile:1": first}
    check(h, MIDNIGHT + 5, state=view)  # the day is reconciled no more, so its count is final
    assert reconciles(ctx) == {"pipe:reconcile:1": first} and get_item(ctx.db, "pipe:reconcile:1")["state"] == "open"
    assert "reconcile" not in h.notices.open_checks()
    assert json.loads(meta_get(ctx.db, DAY_KEY + "2026-11-07"))["missing"] == 1
    assert h.snapshot(MIDNIGHT + 5)["reconciliation"]["missing"] == 0
    view = StateView(1, PASS, {**view.receipts, later: receipt(later, sent_at=MIDNIGHT + 60)}, {})
    check(h, MIDNIGHT + 70, state=view, state_changed=True)  # a page missing the next day is a notice of its own
    assert reconciles(ctx) == {"pipe:reconcile:1": first, "pipe:reconcile:2": first}
    page_item(ctx, later, MIDNIGHT + 80)
    check(h, MIDNIGHT + 90, state=view, state_changed=True)  # and only its own condition clears it
    assert reconciles(ctx) == {"pipe:reconcile:1": first}
    assert get_item(ctx.db, "pipe:reconcile:2")["state"] == "cleared"


def test_a_page_of_the_day_that_ended_first_read_after_its_midnight_raises_a_notice_of_its_own(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0)
    key = "a" * 64
    view = StateView(1, PASS, {key: receipt(key, sent_at=MIDNIGHT - 1)}, {})
    check(h, MIDNIGHT + 5, state=view, state_changed=True)
    assert reconciles(ctx) == {"pipe:reconcile:1": "Reconciliation: 1 pages reached Discord but not the app"}
    assert "reconcile" not in h.notices.open_checks() and h.snapshot(MIDNIGHT + 5)["reconciliation"]["missing"] == 0
    check(h, MIDNIGHT + 10, state=view, state_changed=True)
    assert list(reconciles(ctx)) == ["pipe:reconcile:1"]


def test_an_episode_raised_before_a_restart_that_missed_its_midnight_has_its_day_reconciled_once_more(tmp_path):
    ctx = make_ctx(tmp_path)
    check(Health(ctx), T0)
    lost, found = "a" * 64, "b" * 64
    view = StateView(1, PASS, {lost: receipt(lost)}, {})
    check(Health(ctx), T0 + 60, state=view, state_changed=True)
    check(Health(ctx), MIDNIGHT + 3600, state=view)  # a gateway started the next day, its midnight missed
    assert list(reconciles(ctx)) == ["pipe:reconcile:1"] and "reconcile" not in Notices(ctx).open_checks()
    view = StateView(1, PASS, {**view.receipts, found: receipt(found, sent_at=MIDNIGHT + 3700)}, {})
    check(Health(ctx), MIDNIGHT + 3710, state=view, state_changed=True)
    assert list(reconciles(ctx)) == ["pipe:reconcile:1", "pipe:reconcile:2"]
    page_item(ctx, found, MIDNIGHT + 3720)  # its page reaches the app after the gateway's last reconciliation
    check(Health(ctx), MIDNIGHT + DAY + 60, state=view)  # and it starts again the day after
    assert list(reconciles(ctx)) == ["pipe:reconcile:1"]
    assert get_item(ctx.db, "pipe:reconcile:2")["reason"]["code"] == "cleared"
    assert json.loads(meta_get(ctx.db, DAY_KEY + "2026-11-08"))["missing"] == 0


def test_a_forms_middle_tab_a_stewards_q_line_and_a_discussion_count_as_their_items(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0)
    form = stored(ctx, "qna:" + "a" * 12, native={**blank_item("qna:x", "poll", "menu")["native"],
                                                  "router_id": "a" * 12})
    for step in ("b" * 12, "c" * 12):  # the form moves on, its item naming only its current step
        form = put_item(ctx.db, {**form, "native": {**form["native"], "router_id": step}}, T0, ctx.tag_key)
    steward = stored(ctx, "stq:nix-steward:nix-4", native={**form["native"], "router_id": None, "dedupe_key": "k" * 64})
    put_item(ctx.db, {**steward, "native": {**steward["native"], "dedupe_key": "m" * 64}}, T0, ctx.tag_key)
    stored(ctx, CHAT, kind="chat", source="discussion", native={**form["native"], "router_id": None,
                                                              "discussion_ids": ["d-1"]})
    receipts = {**{c * 64: receipt(c * 64, kind="question", question_id=c * 12) for c in "abc"},
                **{c * 64: receipt(c * 64, kind="question") for c in "km"},
                "d" * 64: receipt("d" * 64, kind="question", discussion_id="d-1"),
                "f" * 64: receipt("f" * 64, kind="question", question_id="f" * 12)}
    check(h, T0 + 60, state=StateView(1, PASS, receipts, {}), state_changed=True)
    assert h.snapshot(T0 + 60)["reconciliation"] == {
        "date": "2026-11-07", "discord_pages": 7, "app_items": 6, "missing": 1, "app_only": 0, "missed_menus": 0}


# The report.

def test_the_resolve_times_by_source_of_the_items_closed_in_the_window(tmp_path):
    ctx = make_ctx(tmp_path)
    now = T0 + DAY
    for n, wait in enumerate((600, 60, 900, 120), 1):
        closed(ctx, f"qna:{n:012x}", T0, T0 + wait)
    closed(ctx, f"qna:{9:012x}", T0, T0 + 30, source="review")
    closed(ctx, f"qna:{10:012x}", T0 - 20 * DAY, T0 - 20 * DAY + 5)  # left before the window
    stored(ctx, f"qna:{11:012x}")  # still open
    assert measurements(ctx.db, TZ, now, 14)["resolve_times"] == {
        "menu": {"count": 4, "median_s": 120, "p90_s": 900}, "review": {"count": 1, "median_s": 30, "p90_s": 30}}


def test_the_waits_at_idle_prose_questions_the_noise_and_the_missed_menus(tmp_path):
    ctx = make_ctx(tmp_path)
    now = T0 + DAY
    closed(ctx, "page:" + "a" * 32, T0, T0 + 900, kind="chat", source="page")
    stored(ctx, "page:" + "b" * 32, kind="chat", source="page")
    stored(ctx, "page:" + "c" * 32, kind="notice", source="page")
    for at in (now - 3600, now - 20 * DAY):
        ctx.db.execute("INSERT INTO noise VALUES (?, NULL, 'local/x', '7c1e2b9a40d3', ?)", ("page:" + "a" * 32, at))
    stored(ctx, "menu:48d63b54-1793914207", since=T0)
    stored(ctx, "menu:98b49bcc-1792520694", since=now - 20 * DAY)
    got = measurements(ctx.db, TZ, now, 14)
    assert got["prose_waits"] == {"count": 1, "median_s": 900, "p90_s": 900, "waiting": 1}
    assert (got["noise"], got["missed_menus"]) == ({"count": 1}, 1)


def test_the_risk_rules_that_fired_and_the_protected_share_of_the_items_that_ask(tmp_path):
    ctx = make_ctx(tmp_path)
    for n, (level, rule) in enumerate((("protected", "vocab:git push"), ("protected", "vocab:git push"),
                                       ("protected", "vocab:rm -rf"), ("risky", "permission-dialog"),
                                       ("routine", None), ("routine", None)), 1):
        stored(ctx, f"qna:{n:012x}", risk={"level": level, "rule": rule, "context_word": None})
    stored(ctx, "pipe:breaker:1", kind="notice", source="pipeline")
    assert measurements(ctx.db, TZ, T0 + DAY, 14)["risk"] == {
        "items": 6, "protected": 3, "risky": 1, "share_protected": "50%",
        "by_rule": {"vocab:git push": 2, "permission-dialog": 1, "vocab:rm -rf": 1}}


def test_the_reconciliation_of_each_kept_day_in_the_window(tmp_path):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        for day in ("2026-10-01", "2026-11-07", "2026-11-08"):
            meta_set(ctx.db, DAY_KEY + day, json.dumps({"date": day, "discord_pages": 1}))
    assert [d["date"] for d in measurements(ctx.db, TZ, MIDNIGHT + DAY, 14)["reconciliation"]] == [
        "2026-11-07", "2026-11-08"]


def test_the_report_prints_counts_and_times_and_never_a_title(tmp_path, capsys, monkeypatch):
    ctx = make_ctx(tmp_path)
    secret = {**blank_item("qna:x", "poll", "menu")["asker"], "title": "Secret Positron work"}
    closed(ctx, "qna:" + "a" * 12, T0, T0 + 60, positron=True, asker=secret,
           risk={"level": "protected", "rule": "vocab:git push", "context_word": None})
    with txn(ctx.db):
        meta_set(ctx.db, DAY_KEY + "2026-11-07", json.dumps({"date": "2026-11-07", "discord_pages": 142,
                                                             "app_items": 141, "missing": 1, "app_only": 0,
                                                             "missed_menus": 1}))
    monkeypatch.setattr("agent_inbox.cli.time", SimpleNamespace(time=lambda: T0 + DAY))
    argv = ["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "report"]
    assert main(argv) == 0
    out = capsys.readouterr().out
    assert out.splitlines() == [
        "Resolve times of the items closed in the last 14 days, by source:",
        "      1 menu: median 60 s, p90 60 s",
        "Waits at idle prose questions: 0 ended (median -, p90 -), 0 still waiting",
        "Not a question reports: 0",
        "Menus the scanner missed: 0",
        "Risk: 100% protected, 1 of 1 items, 0 risky",
        "      1 vocab:git push",
        "Reconciliation, by day:",
        ("  2026-11-07: Discord pages 142 · in the app 141 · missing 1 · in the app only 0 · "
         "menus not read by the scanner 1"),
        # amended for phase 2D: the decision-89 signal's line, last (C8.11)
        "Steward lines: 0 from 0 stewards · missed 0 · paged twice 0 · undecided 0"]
    assert main([*argv, "--json", "--days", "1"]) == 0
    out = capsys.readouterr().out
    assert "Secret" not in out and json.loads(out)["resolve_times"]["menu"]["count"] == 1


def test_the_report_says_when_the_store_cannot_be_read_and_makes_none(tmp_path, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "10.6.0.1"\n')
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "report"]) == 1
    assert capsys.readouterr().err.startswith(f"cannot read {tmp_path / 'inbox.sqlite3'}: ")
    assert not (tmp_path / "inbox.sqlite3").exists()
    with pytest.raises(SystemExit) as exit_:
        main(["--env", "prod", "--state-dir", str(tmp_path), "report", "--days", "-1"])
    assert exit_.value.code == 2


# Task 40c: the coordinator's rulings on Task 36. An `app:` reply is signed only by an answer accepted for its own
# row's item and not undone since; the replies checked and the day the reconciliation is on are kept in `meta`, so that
# a restart raises nothing twice and a day that ended while the gateway was down is reconciled at the next check; and
# the ended day's settlement and the day's advance are one transaction.

from agent_inbox import health as health_module
from agent_inbox.health import CHECKED_KEY, RECONCILED_DAY

COPIED, CANCELLED, DROPPED, STEP = ("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e",
                                    "2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f", "3d4e5f6a-7b8c-4d9e-8f1a-2b3c4d5e6f7a")


def answered(ctx, device, answer_id, target):
    """The `answer` record of an answer the app's call accepted for `target`, as `api.writes._accept` writes it."""
    append_audit(ctx.db, audit_body("answer", T0, device_id=device, answer_id=answer_id, target=target, path="screen",
                                    verdict="accepted", replayed=False), T0)


def hold_ended(ctx, op, device, answer_id, target, **fields):
    """The record of the answer's hold ended untaken, `hold-cancel` or `hold-drop`, as `Holds._record` writes it."""
    append_audit(ctx.db, audit_body(op, T0, device_id=device, hold_id=UUID, hold_op="answer", target=target,
                                    targets=None, answer_id=answer_id, **fields), T0)


def unsigned(ctx):
    return sorted(item_id for item_id in notices(ctx) if item_id.startswith("pipe:answer-unsigned:"))


def test_an_app_reply_is_signed_only_by_an_answer_accepted_for_its_rows_item_and_not_undone_since(tmp_path):
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    # Amended for F6 of the whole-branch review: each answer that signs was applied after its accepted record.
    answered(ctx, device, COPIED, "qna:aaaaaaaaaaaa")
    applied(ctx, device, COPIED, "qna:aaaaaaaaaaaa")
    answered(ctx, device, CANCELLED, "qna:bbbbbbbbbbbb")
    hold_ended(ctx, "hold-cancel", device, CANCELLED, "qna:bbbbbbbbbbbb", verdict="accepted", replayed=False)
    answered(ctx, device, CANCELLED, "qna:bbbbbbbbbbbb")  # its replay after the undo signs nothing again
    answered(ctx, device, DROPPED, "qna:cccccccccccc")
    hold_ended(ctx, "hold-drop", device, DROPPED, "qna:cccccccccccc", code="restart")
    form = stored(ctx, "qna:dddddddddddd", native={**blank_item("qna:x", "poll", "menu")["native"],
                                                   "router_id": "dddddddddddd"})
    put_item(ctx.db, {**form, "native": {**form["native"], "router_id": "eeeeeeeeeeee"}}, T0, ctx.tag_key)
    answered(ctx, device, STEP, "qna:dddddddddddd")  # the form's answer, typed at its current step's row
    applied(ctx, device, STEP, "qna:dddddddddddd", "router-call")
    rows = [RouterRow(**router_row(id=row_id, status="recorded", reply=f"app:{device}:screen:{answer_id}"))
            for row_id, answer_id in (("aaaaaaaaaaaa", COPIED), ("ffffffffffff", COPIED), ("bbbbbbbbbbbb", CANCELLED),
                                      ("cccccccccccc", DROPPED), ("eeeeeeeeeeee", STEP))]
    check(Health(ctx), T0, router_rows=rows)
    # the reply copied onto another row, the one whose answer John undid, and the one the gateway dropped unsent
    assert unsigned(ctx) == ["pipe:answer-unsigned:1", "pipe:answer-unsigned:2", "pipe:answer-unsigned:3"]
    assert set(notices(ctx).values()) == {"An answer was recorded in your iPhone's name that it did not send"}


def test_a_restart_raises_nothing_twice_for_a_reply_already_checked_and_the_pairs_kept_follow_the_rows(tmp_path):
    ctx = make_ctx(tmp_path)
    ghost = RouterRow(**router_row(id="eeeeeeeeeeee", status="recorded", reply=f"app:7c1e2b9a40d3:screen:{UUID}"))
    other = RouterRow(**router_row(id="ffffffffffff", status="recorded", reply=f"app:7c1e2b9a40d3:swipe:{UUID}"))
    check(Health(ctx), T0, router_rows=[ghost, other])
    assert unsigned(ctx) == ["pipe:answer-unsigned:1", "pipe:answer-unsigned:2"]
    check(Health(ctx), T0 + 5, router_rows=[ghost, other])  # a restart: the pairs checked are the store's
    assert unsigned(ctx) == ["pipe:answer-unsigned:1", "pipe:answer-unsigned:2"]
    check(Health(ctx), T0 + 10, router_rows=[ghost])  # a row that left the rows read is forgotten
    assert json.loads(meta_get(ctx.db, CHECKED_KEY)) == [["eeeeeeeeeeee", ghost.reply]]
    check(Health(ctx), T0 + 15, router_rows=None)  # a store that could not be read changes nothing
    assert json.loads(meta_get(ctx.db, CHECKED_KEY)) == [["eeeeeeeeeeee", ghost.reply]]


def test_a_day_that_ended_while_no_health_ran_is_reconciled_at_the_next_check(tmp_path):
    ctx = make_ctx(tmp_path)
    check(Health(ctx), T0)  # the gateway's last check of 2026-11-07 finds nothing missing, and it stops
    assert meta_get(ctx.db, RECONCILED_DAY) == "2026-11-07"
    lost = "a" * 64
    view = StateView(1, PASS, {lost: receipt(lost, sent_at=MIDNIGHT - 600)}, {})  # Discord took a page at 23:50
    check(Health(ctx), MIDNIGHT + 3600, state=view, state_changed=True)  # a gateway started the next day
    assert reconciles(ctx) == {"pipe:reconcile:1": "Reconciliation: 1 pages reached Discord but not the app"}
    assert json.loads(meta_get(ctx.db, DAY_KEY + "2026-11-07"))["missing"] == 1
    assert meta_get(ctx.db, RECONCILED_DAY) == "2026-11-08"
    check(Health(ctx), MIDNIGHT + 3700, state=view, state_changed=True)  # and once only
    assert list(reconciles(ctx)) == ["pipe:reconcile:1"]


def test_the_ended_days_settlement_and_the_days_advance_commit_together(tmp_path, monkeypatch):
    # The reviewer's N2: today's reconciliation failing after the ended day's settlement leaves the next check
    # nothing of that day to settle again, and no second notice of it.
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0)
    lost = "a" * 64
    view = StateView(1, PASS, {lost: receipt(lost, sent_at=MIDNIGHT - 600)}, {})
    real, failed = health_module._reconciled, []

    def fails_once_for_today(db, state, day, tz):
        if day.isoformat() == "2026-11-08" and not failed:
            failed.append(day)
            raise sqlite3.OperationalError("database is locked")
        return real(db, state, day, tz)
    monkeypatch.setattr(health_module, "_reconciled", fails_once_for_today)
    check(h, MIDNIGHT + 5, state=view, state_changed=True)
    assert failed and list(reconciles(ctx)) == ["pipe:reconcile:1"]
    check(h, MIDNIGHT + 10, state=view)
    assert list(reconciles(ctx)) == ["pipe:reconcile:1"]
    assert h.snapshot(MIDNIGHT + 10)["reconciliation"]["date"] == "2026-11-08"  # today's, once it could be made


# Task 40c, the notices: a host's notice clears once its rows leave the stream; a host that makes no id is logged once
# a process; a notice cleared under a pending Mark read is given back cleared by an Undo; and the steward Q-line pages
# that the app holds as `stq:` items count in the day's `app_only` (§12.10).

def test_a_hosts_notice_clears_once_its_rows_leave_the_stream_though_it_stays_unreachable(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    row = stored(ctx, "qna:" + "c" * 12, host="clio")
    down = {"clio": HostState(False, T0, None)}
    check(h, T0 + 900, hosts=down)
    assert notices(ctx) == {"pipe:host-clio:1": "clio unreachable 15 min with 1 open items"}
    put_item(ctx.db, close(row, "answered", "answered_on_discord", T0 + 905, TZ), T0 + 905, ctx.tag_key)
    check(h, T0 + 910, hosts=down)
    assert notices(ctx) == {} and get_item(ctx.db, "pipe:host-clio:1")["state"] == "cleared"
    stored(ctx, "qna:" + "d" * 12, host="clio")
    check(h, T0 + 915, hosts=down)  # rows again, long unreachable: a new episode
    assert notices(ctx) == {"pipe:host-clio:2": "clio unreachable 15 min with 1 open items"}


def test_a_host_whose_check_makes_no_id_is_logged_once_a_process(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    stored(ctx, "qna:" + "c" * 12, host="Clio.lan")
    h = Health(ctx)
    for now in (T0 + 900, T0 + 905, T0 + 910):
        check(h, now, hosts={"Clio.lan": HostState(False, T0, None)})
    assert [e["event"] for e in events(caplog)] == ["health.host_unnamed"]


def test_a_notice_cleared_under_a_pending_mark_read_is_cleared_and_an_undo_leaves_it_so(tmp_path):
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    n = Notices(ctx)
    item = n.open("breaker", T0, cause="digest")
    hold = ctx.holds.place(device, "read", item["id"], 3000, T0, note="read",
                           prior_state={item["id"]: {"state": item["state"], "reason": item["reason"]}})
    put_item(ctx.db, {**item, "state": "held", "reason": None, "stream": None}, T0, ctx.tag_key)  # as Mark read holds it
    n.clear("breaker", T0 + 60)
    cleared = get_item(ctx.db, item["id"])
    assert (cleared["state"], cleared["stream"], cleared["reason"]["text"]) == ("cleared", None, "Running again 14:21")
    (prior,) = ctx.db.execute("SELECT prior_state FROM holds WHERE hold_id = ?", (hold["hold_id"],)).fetchone()
    assert json.loads(prior) == {item["id"]: {"state": "cleared", "reason": cleared["reason"]}}
    ctx.holds.cancel(hold["hold_id"], device, T0 + 61)  # John's Undo
    assert (get_item(ctx.db, item["id"])["state"], notices(ctx)) == ("cleared", {})


def test_a_steward_q_line_page_the_app_holds_and_discord_never_confirmed_counts_in_app_only(tmp_path):
    ctx = make_ctx(tmp_path)
    h = Health(ctx)
    check(h, T0)
    native = {**blank_item("stq:x", "poll", "steward")["native"], "steward": "nix-steward", "q_id": "nix-4"}
    question = stored(ctx, "stq:nix-steward:nix-4", source="steward", since=T0 + 10,
                      native={**native, "dedupe_key": "k" * 64})
    put_item(ctx.db, {**question, "native": {**question["native"], "dedupe_key": "m" * 64}}, T0 + 20, ctx.tag_key)
    confirmed = {"k" * 64: receipt("k" * 64, kind="question", sent_at=T0 + 15)}  # Discord confirmed the first page
    check(h, T0 + 60, state=StateView(1, PASS, confirmed, {}), state_changed=True)
    assert h.snapshot(T0 + 60)["reconciliation"] == {
        "date": "2026-11-07", "discord_pages": 1, "app_items": 1, "missing": 0, "app_only": 1, "missed_menus": 0}


# Task 40c, the snapshot's cost (the coordinator's ruling on Task 36): what the snapshot reads of the store at every
# sync and every stream round reads an index, the audit's by its op, or is served from the engine's last tick: the
# executors' writes, the messages' scan among them, and the hosts' rows of the stream.

def test_the_snapshot_serves_the_executors_and_the_hosts_rows_from_the_last_tick(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    ctx.catalog.set_hosts({"clio": HostState(False, T0 - 60, None)})
    h = Health(ctx)
    stored(ctx, "qna:" + "a" * 12, state="sending")
    first = h.snapshot(T0)  # before any tick, read for itself
    assert (first["executors"]["router"], first["hosts"][0]["open_items"]) == (1, 0)
    check(h, T0)
    stored(ctx, "qna:" + "b" * 12, state="sending")
    stored(ctx, "qna:" + "c" * 12, host="clio")
    message = {**blank_message(CHAT, None, "john", ts(T0)), "text": "Go on.", "delivery": {"state": "sending"}}
    put_message(ctx.db, message, T0, "turn:go-on", False)
    between = h.snapshot(T0 + 1)
    assert between["executors"] == {"router": 1, "discussion": 0, "conductor": 0}  # the last tick's
    assert between["hosts"][0]["open_items"] == 0
    check(h, T0 + 5)
    after = h.snapshot(T0 + 5)
    assert after["executors"] == {"router": 2, "discussion": 1, "conductor": 0}
    assert after["hosts"][0]["open_items"] == 1


def test_the_reports_days_are_one_to_3650_and_any_other_is_a_usage_error(tmp_path, capsys):
    # The coordinator's ruling on Task 36 (in 40c): a count that reaches back past year 1 is refused before anything
    # is read, as a usage error, never a traceback.
    ctx = make_ctx(tmp_path)
    argv = ["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "report", "--json"]
    for days in ("1", "3650"):
        assert main([*argv, "--days", days]) == 0 and json.loads(capsys.readouterr().out)["noise"] == {"count": 0}
    for days in ("100000", "0", "3651"):
        with pytest.raises(SystemExit) as exit_:
            main([*argv, "--days", days])
        err = capsys.readouterr().err
        assert exit_.value.code == 2 and "Traceback" not in err
        assert [line for line in err.splitlines() if "error:" in line] == [
            f"agent-inbox report: error: argument --days: must be 1 to 3650, not {days}"]


# F6 of the whole-branch review (standing.md's F7 at health.py:720; the coordinator's ruling, with the verifier's
# amended fix): an `app:` reply is signed only when, after the first accepted `answer` record of its device and id, the
# gateway applied that answer, a `hold-apply` or `calling` record of it following, and no `hold-cancel` or `hold-drop`
# came after that record. No call of R1 comes before the apply, so a reply seen while its answer is still held is one
# that no call of the gateway's wrote: it is unsigned at once, and no premature signature is kept.

def applied(ctx, device, answer_id, target, op="hold-apply"):
    """The record of the answer's hold applied, `hold-apply` as `Holds._record` writes it, or its call of R1 begun,
    `router-call` with the status `calling` as the router executor writes it."""
    fields = ({"hold_id": UUID, "hold_op": "answer", "targets": None} if op == "hold-apply"
              else {"question_id": target.removeprefix("qna:"), "status": "calling", "reason": None})
    append_audit(ctx.db, audit_body(op, T0, device_id=device, answer_id=answer_id, target=target, **fields), T0)


def test_a_forged_reply_naming_an_answer_still_held_is_unsigned_at_once_and_its_undo_raises_no_second(tmp_path):
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    answered(ctx, device, COPIED, "qna:aaaaaaaaaaaa")  # John's answer, its hold still pending: nothing applied yet
    rows = [RouterRow(**router_row(id="aaaaaaaaaaaa", status="recorded", reply=f"app:{device}:screen:{COPIED}"))]
    h = Health(ctx)
    check(h, T0, router_rows=rows)
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]
    hold_ended(ctx, "hold-cancel", device, COPIED, "qna:aaaaaaaaaaaa", verdict="accepted", replayed=False)  # his Undo
    check(h, T0 + 5, router_rows=rows)
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]  # one notice of the one forgery


@pytest.mark.parametrize("op", ["hold-apply", "router-call"])
def test_an_answer_the_gateway_applied_signs_its_reply_and_one_applied_then_dropped_signs_none(tmp_path, op):
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    answered(ctx, device, COPIED, "qna:aaaaaaaaaaaa")
    applied(ctx, device, COPIED, "qna:aaaaaaaaaaaa", op)  # the apply, or the call of R1 that follows it
    answered(ctx, device, DROPPED, "qna:bbbbbbbbbbbb")
    applied(ctx, device, DROPPED, "qna:bbbbbbbbbbbb")
    hold_ended(ctx, "hold-drop", device, DROPPED, "qna:bbbbbbbbbbbb", code="not_sent")  # its applier sent nothing
    rows = [RouterRow(**router_row(id=row_id, status="recorded", reply=f"app:{device}:screen:{answer_id}"))
            for row_id, answer_id in (("aaaaaaaaaaaa", COPIED), ("bbbbbbbbbbbb", DROPPED))]
    check(Health(ctx), T0, router_rows=rows)
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]  # the dropped one's alone


# M15 of the whole-branch review (the coordinator's ruling): a gateway down across several midnights reconciles every
# day from the one it was on to yesterday, the seven before today at most, in one transaction, with one notice that
# carries the gap's total.

def test_a_gateway_down_across_midnights_reconciles_each_day_between_with_one_notice_of_their_total(tmp_path):
    ctx = make_ctx(tmp_path)
    check(Health(ctx), T0)  # its last check, of 2026-11-07, finds nothing missing, and it stops
    lost = {c * 64: receipt(c * 64, sent_at=sent) for c, sent in (("a", MIDNIGHT - 600), ("b", MIDNIGHT + 3600),
                                                                   ("c", MIDNIGHT + DAY + 3600))}
    view = StateView(1, PASS, lost, {})  # Discord took a page each day, 11-07, 11-08 and 11-09, none of them the app's
    check(Health(ctx), MIDNIGHT + 2 * DAY + 60, state=view, state_changed=True)  # a gateway started on 11-10
    assert [json.loads(meta_get(ctx.db, DAY_KEY + day))["missing"] for day in ("2026-11-07", "2026-11-08",
                                                                               "2026-11-09")] == [1, 1, 1]
    assert reconciles(ctx) == {"pipe:reconcile:1": "Reconciliation: 3 pages reached Discord but not the app"}
    assert meta_get(ctx.db, RECONCILED_DAY) == "2026-11-10"

def test_the_days_between_are_reconciled_seven_before_today_at_most(tmp_path):
    ctx = make_ctx(tmp_path)
    check(Health(ctx), T0)  # 2026-11-07
    view = StateView(1, PASS, {"a" * 64: receipt("a" * 64, sent_at=MIDNIGHT + 9 * DAY + 60)}, {})  # on 11-17
    check(Health(ctx), MIDNIGHT + 12 * DAY + 60, state=view, state_changed=True)  # back on 11-20
    kept = [row["key"].removeprefix(DAY_KEY) for row in ctx.db.execute(
        "SELECT key FROM meta WHERE key LIKE ? ORDER BY key", (DAY_KEY + "%",))]
    assert kept == ["2026-11-07", "2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17",
                    "2026-11-18", "2026-11-19", "2026-11-20"]  # 11-07 by its own check; 11-08 to 11-12 lie past seven
    assert reconciles(ctx) == {"pipe:reconcile:1": "Reconciliation: 1 pages reached Discord but not the app"}


# 40c's ruling: the first showing of a steward's Q-line page is looked for within the reconciliation's window alone,
# RECONCILE_DAYS before the day, never in every event the log keeps; a page shown before the window counts on the day
# of its first showing within it, as one whose first event the compaction took does (accepted).

def test_a_pages_first_showing_is_looked_for_within_the_reconciliations_window(tmp_path):
    ctx = make_ctx(tmp_path)
    native = {**blank_item("stq:x", "poll", "steward")["native"], "steward": "nix-steward", "q_id": "nix-4"}
    early = stored(ctx, "stq:nix-steward:nix-4", source="steward", since=T0 - 8 * DAY,
                   native={**native, "dedupe_key": "k" * 64})  # first shown eight days before the day
    put_item(ctx.db, {**early, "ask": "Ship it now?"}, T0, ctx.tag_key)  # and shown again on it
    recent = stored(ctx, "stq:nix-steward:nix-5", source="steward", since=T0 - 6 * DAY,
                    native={**native, "q_id": "nix-5", "dedupe_key": "m" * 64})  # first shown within the window
    put_item(ctx.db, {**recent, "ask": "Ship it later?"}, T0, ctx.tag_key)
    start, end = health_module._day_bounds(date(2026, 11, 7), TZ)
    assert health_module._held_first_in(ctx.db, start, end) == {"k" * 64}


# F6's extras (the residual round's ruling on the final fix wave's re-review of slice B, with standing F7's verifier):
# a reply is signed only when the option that the router keyed for its row is the answer's own choice, and never by an
# answer whose call of R1 was a replay, since the gateway calls R1 a second time only after a `publishing` refusal,
# which writes no reply; and a pair is judged again later, not kept, while its row has keyed no option yet or its
# answer's newest call of R1 has no outcome recorded.

def given(ctx, device, answer_id, target, choice="1"):
    """The answer's row of `answers`, the option it chose in its payload, as `api.writes._accept` writes it."""
    ctx.db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, "
                   "payload, signature, created_at) VALUES (?, ?, 'answer', ?, ?, NULL, 'held', '{}', ?, NULL, ?)",
                   (device, answer_id, target, "0" * 64, json.dumps({"choice": choice}), T0))


def heard(ctx, device, answer_id, target, *, replayed=False, status="recorded"):
    """The outcome's record of the answer's call of R1, as the router executor writes it once R1 has answered."""
    append_audit(ctx.db, audit_body("router-call", T0, device_id=device, answer_id=answer_id, target=target,
                                    question_id=target.removeprefix("qna:"), status=status, reason=None,
                                    replayed=replayed), T0)


def applied_and_called(ctx, device, answer_id, target, choice="1", **outcome):
    """An answer accepted, its hold applied and R1 called for it, as a legitimate answer leaves the audit; with
    `outcome`, R1's reply heard (`heard`), else the call still at work."""
    answered(ctx, device, answer_id, target)
    given(ctx, device, answer_id, target, choice)
    applied(ctx, device, answer_id, target)
    applied(ctx, device, answer_id, target, "router-call")
    if outcome:
        heard(ctx, device, answer_id, target, **outcome)


def recorded_row(device, answer_id, choice, row_id="aaaaaaaaaaaa"):
    """The router's row `row_id` recorded under the app's reply of `device`'s answer, `choice` the option it keyed."""
    return RouterRow(**router_row(id=row_id, status="recorded", reply=f"app:{device}:screen:{answer_id}",
                                  choice=choice))


def kept_pairs(ctx):
    value = meta_get(ctx.db, CHECKED_KEY)
    return [] if value is None else json.loads(value)


@pytest.mark.parametrize("keyed,replayed,raised", [(1, False, False), (2, False, True), (1, True, True),
                                                   (2, True, True)])
def test_a_reply_is_signed_only_by_its_answers_own_choice_and_never_by_a_replay(tmp_path, keyed, replayed, raised):
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    applied_and_called(ctx, device, COPIED, "qna:aaaaaaaaaaaa", choice="1", replayed=replayed)
    row = recorded_row(device, COPIED, keyed)
    check(Health(ctx), T0, router_rows=[row])
    assert unsigned(ctx) == (["pipe:answer-unsigned:1"] if raised else [])
    assert kept_pairs(ctx) == [[row.id, row.reply]]  # judged once and for all, signed or not


def test_a_pair_is_judged_again_while_its_row_keyed_no_option_or_its_call_has_no_outcome(tmp_path):
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    applied_and_called(ctx, device, COPIED, "qna:aaaaaaaaaaaa", choice="1")  # R1 at work, the row claimed
    h = Health(ctx)
    check(h, T0, router_rows=[recorded_row(device, COPIED, None)])  # no option keyed yet
    check(h, T0 + 5, router_rows=[recorded_row(device, COPIED, 1)])  # the option keyed, the call still at work
    assert (unsigned(ctx), kept_pairs(ctx)) == ([], [])
    heard(ctx, device, COPIED, "qna:aaaaaaaaaaaa", replayed=True)  # R1 replayed it: another process wrote it first
    check(h, T0 + 10, router_rows=[recorded_row(device, COPIED, 1)])
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]
    assert kept_pairs(ctx) == [["aaaaaaaaaaaa", f"app:{device}:screen:{COPIED}"]]


def test_a_reply_whose_keyed_option_is_not_the_answers_is_unsigned_while_its_call_is_still_at_work(tmp_path):
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    applied_and_called(ctx, device, COPIED, "qna:aaaaaaaaaaaa", choice="1")
    check(Health(ctx), T0, router_rows=[recorded_row(device, COPIED, 2)])  # a forger's 2 in John's name
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"] and len(kept_pairs(ctx)) == 1


def test_a_reply_keyed_by_r1_for_an_answer_that_left_no_option_and_no_outcome_is_never_raised(tmp_path):
    # R1 claimed the row and failed before it keyed an option, `unconfirmed`: no submission, so the row keys none, and
    # the pair is judged at each check and never raised, nor kept.
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    applied_and_called(ctx, device, COPIED, "qna:aaaaaaaaaaaa", choice="1", status="unconfirmed")
    h = Health(ctx)
    for at in (T0, T0 + 5, T0 + 10):
        check(h, at, router_rows=[recorded_row(device, COPIED, None)])
    assert (unsigned(ctx), kept_pairs(ctx)) == ([], [])


# The notifier's own health (C10.1's `notifier`; the notifier plan's Task 7).

from tests.helpers import ha_ctx

def test_the_snapshots_notifier_is_the_notifiers_own(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    ctx.attach_health(Health(ctx))
    assert ctx.health()["notifier"] == {"state": "ok", "since": None, "sent_today": 0, "limit": 500, "mode": "normal",
                                        "device": "iPhone", "push": {"state": "off", "devices": 0}}
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 312}))
    assert ctx.health()["notifier"]["mode"] == "summaries" and ctx.health()["notifier"]["sent_today"] == 312
    ctx.notifier.sender.note_failed_report(ctx.clock.now() - 5)
    ctx.notifier.sender.check_down(ctx.clock.now())
    assert ctx.health()["notifier"] == {"state": "down", "since": ts(ctx.clock.now() - 5), "sent_today": 312,
                                        "limit": 500, "mode": "summaries", "device": "iPhone",
                                        "push": {"state": "off", "devices": 0}}
    plain = make_ctx(tmp_path / "plain")
    plain.attach_health(Health(plain))
    assert plain.health()["notifier"] == {"state": "off", "since": None, "sent_today": 0, "limit": 500,
                                          "mode": "normal", "device": None, "push": {"state": "off", "devices": 0}}


# Phase 2D, Task 1: a held page's receipt (C8.10).

def test_a_held_receipt_reconciles_with_its_page(tmp_path):
    ctx = make_ctx(tmp_path); h = Health(ctx); check(h, T0)
    key = "a" * 64
    page = page_item(ctx, key, T0 + 10)
    put_item(ctx.db, {**page, "native": {**page["native"], "kind": "held"}}, T0 + 10, ctx.tag_key)
    check(h, T0 + 60, state=StateView(1, PASS, {key: receipt(key, kind="held")}, {}), state_changed=True)
    day = h.snapshot(T0 + 60)["reconciliation"]
    assert (day["discord_pages"], day["app_items"], day["missing"], day["app_only"]) == (1, 1, 0, 0)   # by its key, as any page's (C8.10)


# Phase 2D, Task 8: the page that a declared question's `ask:` item took (C8.12, "One wait, one row"; C10.1).

def test_a_receipt_for_the_page_an_ask_item_took_reconciles_with_it(tmp_path):
    ctx = make_ctx(tmp_path); h = Health(ctx); check(h, T0)
    key = "a" * 64
    native = {**blank_item("ask:x", "poll", "declared")["native"], "dedupe_key": key, "location": "local/ares-pipeline", "kind": "question"}
    stored(ctx, "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", source="declared", since=T0 + 10, native=native)
    check(h, T0 + 60, state=StateView(1, PASS, {key: receipt(key, kind="question")}, {}), state_changed=True)
    day = h.snapshot(T0 + 60)["reconciliation"]
    assert (day["discord_pages"], day["missing"], day["app_only"]) == (1, 0, 0) and notices(ctx) == {}    # no `reconcile` notice

def test_a_page_that_an_ask_item_showed_before_its_newest_is_the_items_still(tmp_path):
    ctx = make_ctx(tmp_path); h = Health(ctx); check(h, T0)
    old, new = "a" * 64, "b" * 64
    native = {**blank_item("ask:x", "poll", "declared")["native"], "dedupe_key": old, "location": "local/ares-pipeline", "kind": "question"}
    item = stored(ctx, "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", source="declared", since=T0 + 10, native=native)
    put_item(ctx.db, {**item, "native": {**native, "dedupe_key": new}}, T0 + 20, ctx.tag_key)    # a newer page of the question took its place
    check(h, T0 + 60, state=StateView(1, PASS, {old: receipt(old, kind="question")}, {}), state_changed=True)
    day = h.snapshot(T0 + 60)["reconciliation"]
    assert (day["discord_pages"], day["missing"], day["app_only"]) == (1, 0, 1) and notices(ctx) == {}    # `new` is the app's alone so far
