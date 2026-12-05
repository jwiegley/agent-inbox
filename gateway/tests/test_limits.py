# gateway/tests/test_limits.py
import stat
import pytest
from agent_inbox.config import load_config
from agent_inbox.store import open_store
from agent_inbox.limits import Switches, TokenBucket
from agent_inbox.vocab import GatewayError
from agent_inbox.cli import main
import json, os, sqlite3
import errno
import subprocess
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from agent_inbox import cli, config, limits, server, sigs
from agent_inbox.api import app as api
from agent_inbox.audit import append_audit, verify_chain
from agent_inbox.clock import ts
from agent_inbox.limits import BUCKETS_MOST, AddressLimiter, ReadPacer, make_kill_switch
from agent_inbox.store import meta_get, meta_set
from agent_inbox.vocab import error_body
from tests.test_pairing import FakeFactor

T0 = 1794090000.0

def make(tmp_path, store):
    # The coordinator's ruling on Task 10c: the store is the `store` fixture's, at cfg.store_path, closed when the
    # test ends, rather than one opened here and left to the garbage collector under -W error.
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    return Switches(store, cfg), cfg

def refused(fn, *a, **kw):  # amended for the coordinator's ruling on Task 11: reset_breaker takes `by`
    with pytest.raises(GatewayError) as e:
        fn(*a, **kw)
    return e.value.code

def test_bucket_15_a_minute_bursts_of_5():
    b = TokenBucket(15, 5)
    assert all(b.take(T0) for _ in range(5)) and not b.take(T0) and b.take(T0 + 4)

def test_the_numbers_are_those_of_john_answering_fast():
    # CC-146 (John's J168, J81): a man who walks his list at an answer a second, a list of pi-warden's approvals
    # and permission prompts among them, on a page that reads beside him, sometimes from two devices behind one
    # address. The breaker's hour stands above twenty minutes of its minute, or it would undo the raise.
    assert (limits.TYPED_PER_MINUTE, limits.TYPED_BURST) == (60, 30)
    assert (limits.RISKY_PER_MINUTE, limits.RISKY_BURST) == (30, 15)
    assert (limits.BREAKER_MINUTE_MAX, limits.BREAKER_HOUR_MAX) == (120, 1200)
    assert limits.BREAKER_HOUR_MAX >= 10 * limits.BREAKER_MINUTE_MAX
    assert (config.ADDRESS_PER_MINUTE, config.ADDRESS_PER_MINUTE // limits.ADDRESS_BURST_PART) == (1200, 240)
    assert (limits.DEVICE_PER_MINUTE, limits.DEVICE_BURST, limits.READS_PER_MINUTE) == (600, 120, 30)   # as they were
    assert api.PRE_AUTH_IN_FLIGHT == 4 and sigs.CREATED_WINDOW_S == 60


def test_device_and_risky_limits(tmp_path, store):
    s, _ = make(tmp_path, store)
    for _ in range(30):
        s.take_typed("7c1e2b9a40d3", False, T0)
    assert refused(s.take_typed, "7c1e2b9a40d3", False, T0) == "device_rate"
    for _ in range(15):
        s.take_typed("aaaaaaaaaaaa", True, T0)
    assert refused(s.take_typed, "aaaaaaaaaaaa", True, T0 + 1) == "device_rate"

def test_breaker_over_120_a_minute_and_reset(tmp_path, store):
    tripped = []
    s, _ = make(tmp_path, store)
    s.on_trip = lambda cause, now: tripped.append(cause)
    for i in range(121):
        s.take_typed(f"{i:012x}", False, T0)
    assert s.breaker()["tripped"] is True and tripped == ["rate-minute"]
    assert refused(s.check_writes, T0) == "breaker_tripped"
    # Amended for the coordinator's ruling on Task 11: a reset names who cleared the breaker.
    assert s.reset_breaker(T0 + 1, by=BY) == {"tripped": False, "since": None, "cause": None}
    assert refused(s.reset_breaker, T0 + 2, by=BY) == "breaker_not_tripped"

def test_three_digest_mismatches_in_ten_minutes(tmp_path, store):
    s, _ = make(tmp_path, store)
    s.note_digest_mismatch(T0); s.note_digest_mismatch(T0 + 300)
    assert not s.breaker()["tripped"]
    s.note_digest_mismatch(T0 + 599)
    assert s.breaker()["cause"] == "digest"

def test_kill_switch_paths_and_targets(tmp_path, store):
    s, cfg = make(tmp_path, store)
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "disable"]) == 0
    assert stat.S_IMODE(cfg.kill_switch_path.stat().st_mode) == 0o600
    assert refused(s.check_writes, T0) == "writes_disabled"
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "enable"]) == 0
    s.pause_path("router", "router_drift", T0)
    assert refused(s.check_writes, T0, "router") == "router_drift"
    s.check_writes(T0, "conductor")
    for t in (T0, T0 + 60, T0 + 120):
        s.note_refusal("48d63b54-1793914207", t)
    assert s.target_paused("48d63b54-1793914207", T0 + 121)
    assert not s.target_paused("48d63b54-1793914207", T0 + 721)


# The brief's five tests end here. The ones below cover the rest of the switches' interface.

SESSION, OTHER_SESSION = "48d63b54-1793914207", "c3d4e5f6-1794010000"
BY = "7c1e2b9a40d3"  # the device that clears the breaker, which its record names
ARGV = ["--env", "dev"]


def no_audit(db, body, now):
    raise sqlite3.OperationalError("disk I/O error")


def audit_bodies(db):
    return [json.loads(row["body"]) for row in db.execute("SELECT body FROM audit ORDER BY seq")]


def trip_by_roster(s, at=T0):
    for t in (at, at + 1, at + 2):
        s.note_roster_failure(t)


# The buckets

def test_a_bucket_holds_at_most_its_burst():
    b = TokenBucket(15, 5)
    assert all(b.take(T0) for _ in range(5)) and not b.take(T0)
    assert all(b.take(T0 + 3600) for _ in range(5)) and not b.take(T0 + 3600)  # an idle hour earns only the burst


def test_a_bucket_earns_a_token_every_60_over_per_minute_seconds():
    b = TokenBucket(2, 2)
    assert b.take(T0) and b.take(T0)
    assert not b.take(T0 + 29.999) and b.take(T0 + 30) and not b.take(T0 + 30)


def test_a_refused_take_spends_nothing():
    b = TokenBucket(15, 5)
    for _ in range(5):
        b.take(T0)
    assert not any(b.take(T0 + 3.999) for _ in range(10)) and b.take(T0 + 4)


def test_a_clock_that_steps_back_neither_earns_nor_costs():
    b = TokenBucket(15, 5)
    for _ in range(5):
        b.take(T0)
    assert not b.take(T0 - 3600)  # an hour back: nothing earned for it
    assert b.take(T0 - 3596)      # and nothing owed: a token 4 s on


def test_addresses_have_a_bucket_each_of_1200_a_minute_bursts_of_240():
    a = AddressLimiter()
    assert all(a.take("192.168.1.30", T0) for _ in range(240)) and not a.take("192.168.1.30", T0)
    assert a.take("10.6.0.2", T0)
    assert not a.take("192.168.1.30", T0 + 0.049) and a.take("192.168.1.30", T0 + 0.05)


def test_the_address_limit_is_the_number_it_is_given(tmp_path):
    # Task 6 of the parity plan (C3.1's Caps): the limit by address is the configuration's `address_per_minute`, 1200
    # in production and by default, with bursts of a fifth of it; a development gateway's gateway.toml may give
    # another, as the end-to-end run's does, and the gateway's one context is made with it.
    def cfg_of(text):
        (tmp_path / "gateway.toml").write_text(f'listen = "loopback"\nconductor_dir = "{tmp_path / "c"}"\n' + text)
        return load_config("dev", state_dir=tmp_path)
    usual = AddressLimiter.of(cfg_of(""))
    assert (usual.per_minute, usual.burst) == (1200, 240)
    given = AddressLimiter.of(cfg_of("address_per_minute = 3000\n"))
    assert (given.per_minute, given.burst) == (3000, 600)
    assert all(given.take("127.0.0.1", T0) for _ in range(600)) and not given.take("127.0.0.1", T0)
    assert not given.take("127.0.0.1", T0 + 0.019) and given.take("127.0.0.1", T0 + 0.02)   # 50 a second
    odd = AddressLimiter.of(cfg_of("address_per_minute = 64\n"))
    assert (odd.per_minute, odd.burst) == (64, 12)                                           # a fifth, in whole requests
    ctx = server.build_context(cfg_of("address_per_minute = 3000\n"))
    try:
        assert (ctx.addresses.per_minute, ctx.addresses.burst) == (3000, 600)
    finally:
        ctx.db.close()


def test_the_address_buckets_stay_bounded_by_dropping_those_that_are_full_again():
    limiter = AddressLimiter()
    for i in range(BUCKETS_MOST + 1):                       # each has spent one, so none is full and none is dropped
        assert limiter.take(f"10.{i // 62500}.{i // 250 % 250}.{i % 250}", 1000.0)
    assert len(limiter._buckets) == BUCKETS_MOST + 1
    assert limiter.take("192.168.1.78", 1061.0)             # a minute on, every earlier bucket is full again
    assert list(limiter._buckets) == ["192.168.1.78"]
    assert all(limiter.take("10.0.0.0", 1061.0) for _ in range(240)) and not limiter.take("10.0.0.0", 1061.0)


# The paced reads (C3.2; the dashboard's Task 10): the on-screen read's budget, the fourth, and the details', the fifth

def paced(take, *a):
    """The refusal of a paced read: its code, its args and its `retry_after_s`."""
    with pytest.raises(GatewayError) as e:
        take(*a)
    return e.value.code, e.value.args_, e.value.retry_after_s


@pytest.mark.parametrize("name", ["take_onscreen_read", "take_detail_read"])
def test_a_fleet_reads_budget_takes_30_at_once_and_refills_at_30_a_minute(name):
    pacer = ReadPacer(); take = getattr(pacer, name)
    for _ in range(30):
        take("7c1e2b9a40d3", T0)
    assert paced(take, "7c1e2b9a40d3", T0) == ("rate_limited", {"n": 2}, 2)        # whole seconds, in both
    take("aaaaaaaaaaaa", T0)                                                       # each device its own
    assert paced(take, "7c1e2b9a40d3", T0 + 0.5) == ("rate_limited", {"n": 2}, 2)
    for _ in range(10):                                                            # a refusal spends nothing
        assert paced(take, "7c1e2b9a40d3", T0 + 1.999) == ("rate_limited", {"n": 1}, 1)
    take("7c1e2b9a40d3", T0 + 2)                                                   # one more every 2 s
    assert paced(take, "7c1e2b9a40d3", T0 + 2)[0] == "rate_limited"
    for _ in range(30):                                                            # a minute's worth after a minute,
        take("7c1e2b9a40d3", T0 + 62)
    assert paced(take, "7c1e2b9a40d3", T0 + 62) == ("rate_limited", {"n": 2}, 2)
    for _ in range(30):                                                            # and no more than that after an idle hour
        take("7c1e2b9a40d3", T0 + 3662)
    assert paced(take, "7c1e2b9a40d3", T0 + 3662) == ("rate_limited", {"n": 2}, 2)


def test_the_onscreen_read_the_details_and_the_item_reads_spend_nothing_of_one_another():
    pacer = ReadPacer()
    takes = (pacer.take_onscreen_read, pacer.take_detail_read, pacer.take_item_read)
    for take in takes:                                                             # each its own 30, whatever the others took
        for _ in range(30):
            take("7c1e2b9a40d3", T0)
    assert [paced(take, "7c1e2b9a40d3", T0)[0] for take in takes] == ["rate_limited"] * 3
    pacer.take_history_page("7c1e2b9a40d3", T0); pacer.take_pane_read("7c1e2b9a40d3", T0)   # nor of the other two budgets


# The device limits

def test_a_risky_answer_refused_spends_no_typed_token(tmp_path, store):
    s, _ = make(tmp_path, store)
    for _ in range(15):
        s.take_typed("7c1e2b9a40d3", True, T0)  # 15 of the 30, and all the risky ones
    assert refused(s.take_typed, "7c1e2b9a40d3", True, T0) == "device_rate"
    for _ in range(15):
        s.take_typed("7c1e2b9a40d3", False, T0)  # the other 15 typed tokens, all still there
    assert refused(s.take_typed, "7c1e2b9a40d3", False, T0) == "device_rate"


def test_a_typed_refusal_spends_no_risky_token(tmp_path, store):
    s, _ = make(tmp_path, store)
    for _ in range(30):
        s.take_typed("7c1e2b9a40d3", False, T0)
    assert refused(s.take_typed, "7c1e2b9a40d3", True, T0) == "device_rate"
    assert "7c1e2b9a40d3" not in s._risky or s._risky["7c1e2b9a40d3"].full(T0)   # no risky token went with the refusal
    s.take_typed("7c1e2b9a40d3", True, T0 + 1)  # a typed token earned, and a risky one of the fifteen
    assert s._risky["7c1e2b9a40d3"]._level == (limits.RISKY_BURST - 1) * limits.MS_PER_MINUTE
    assert refused(s.take_typed, "7c1e2b9a40d3", True, T0 + 1) == "device_rate"  # the typed one is spent again


def test_a_device_earns_a_typed_token_every_second_and_a_risky_one_every_2_s(tmp_path, store):
    s, _ = make(tmp_path, store)
    for _ in range(30):
        s.take_typed("7c1e2b9a40d3", False, T0)
    assert refused(s.take_typed, "7c1e2b9a40d3", False, T0 + 0.999) == "device_rate"
    s.take_typed("7c1e2b9a40d3", False, T0 + 1)
    for _ in range(15):
        s.take_typed("aaaaaaaaaaaa", True, T0)
    assert refused(s.take_typed, "aaaaaaaaaaaa", True, T0 + 1.999) == "device_rate"
    s.take_typed("aaaaaaaaaaaa", True, T0 + 2)


def test_a_list_walked_at_an_answer_a_second(tmp_path, store):
    # John's pace (J168). Plain answers at one a second are never refused: the bucket earns as fast as he spends.
    # Risky ones, pi-warden's approvals and permission prompts, earn one every 2 s on fifteen: twenty-nine in a row
    # at a second each are taken and the thirtieth is not; from then on one every 2 s.
    s, _ = make(tmp_path, store)
    for second in range(29):
        s.take_typed("aaaaaaaaaaaa", False, T0 + second)             # another device beside him, at the same pace
        s.take_typed("7c1e2b9a40d3", True, T0 + second)
    assert refused(s.take_typed, "7c1e2b9a40d3", True, T0 + 29) == "device_rate"
    s.take_typed("7c1e2b9a40d3", False, T0 + 29)                     # a plain answer is taken all the same
    s.take_typed("7c1e2b9a40d3", True, T0 + 30)
    assert refused(s.take_typed, "7c1e2b9a40d3", True, T0 + 31) == "device_rate"
    s.take_typed("7c1e2b9a40d3", True, T0 + 32)
    for second in range(33, 633):
        s.take_typed("aaaaaaaaaaaa", False, T0 + second)             # ten minutes of plain answers, one a second
    assert s.breaker()["tripped"] is False


def test_a_refused_operation_does_not_count_toward_the_breaker(tmp_path, store):
    s, _ = make(tmp_path, store)
    for _ in range(40):  # 30 taken, 10 refused
        try:
            s.take_typed("7c1e2b9a40d3", False, T0)
        except GatewayError:
            pass
    for i in range(90):
        s.take_typed(f"{i:012x}", False, T0)
    assert s.breaker()["tripped"] is False
    s.take_typed("ffffffffffff", False, T0)  # the 121st taken
    assert s.breaker()["cause"] == "rate-minute"


def test_a_risky_answer_counts_once_toward_the_breaker(tmp_path, store):
    s, _ = make(tmp_path, store)
    for i in range(120):
        s.take_typed(f"{i:012x}", True, T0)
    assert s.breaker()["tripped"] is False


# The breaker

@pytest.mark.parametrize("later, tripped", [(59.999, True), (60, False)])
def test_the_minute_is_any_60_s(tmp_path, store, later, tripped):
    s, _ = make(tmp_path, store)
    for i in range(120):
        s.take_typed(f"{i:012x}", False, T0)
    assert s.breaker()["tripped"] is False
    s.take_typed("ffffffffffff", False, T0 + later)
    assert s.breaker()["tripped"] is tripped


def test_more_than_1200_in_an_hour_trip_the_breaker(tmp_path, store):
    told = []
    s, _ = make(tmp_path, store)
    s.on_trip = lambda cause, now: told.append((cause, now))
    for i in range(1200):  # one every 3 s: never more than 20 in a minute
        s.take_typed(f"{i:012x}", False, T0 + 3 * i)
    assert s.breaker()["tripped"] is False
    s.take_typed("ffffffffffff", False, T0 + 3598)
    assert s.breaker() == {"tripped": True, "since": ts(T0 + 3598), "cause": "rate-hour"}
    assert told == [("rate-hour", T0 + 3598)]


def test_the_hour_is_any_3600_s(tmp_path, store):
    s, _ = make(tmp_path, store)
    for i in range(1200):
        s.take_typed(f"{i:012x}", False, T0 + 3 * i)
    s.take_typed("ffffffffffff", False, T0 + 3600)  # the first has left the hour: 1200 within it
    assert s.breaker()["tripped"] is False
    s.take_typed("fffffffffffe", False, T0 + 3600)  # the second has not: 1201
    assert s.breaker()["cause"] == "rate-hour"


def test_roster_failures_trip_the_breaker_at_the_third_within_600_s(tmp_path, store):
    told = []
    s, _ = make(tmp_path, store)
    s.on_trip = lambda cause, now: told.append((cause, now))
    for t in (T0, T0 + 300, T0 + 600):  # the first and the third are 600 s apart
        s.note_roster_failure(t)
    assert s.breaker()["tripped"] is False
    s.note_roster_failure(T0 + 899.999)
    assert s.breaker() == {"tripped": True, "since": ts(T0 + 899.999), "cause": "roster"}
    assert told == [("roster", T0 + 899.999)]


def test_roster_failures_and_digest_mismatches_are_counted_apart(tmp_path, store):
    s, _ = make(tmp_path, store)
    s.note_roster_failure(T0); s.note_roster_failure(T0 + 1)
    s.note_digest_mismatch(T0 + 2); s.note_digest_mismatch(T0 + 3)
    assert s.breaker()["tripped"] is False


def test_digest_mismatches_600_s_apart_leave_the_breaker_alone(tmp_path, store):
    s, _ = make(tmp_path, store)
    for t in (T0, T0 + 300, T0 + 600):
        s.note_digest_mismatch(t)
    assert s.breaker() == {"tripped": False, "since": None, "cause": None}


def test_three_refused_ha_answers_in_ten_minutes_trip_the_breaker(tmp_path, store):
    told = []
    s, _ = make(tmp_path, store)
    s.on_trip = lambda cause, now: told.append((cause, now))
    for t in (T0, T0 + 300, T0 + 601):  # the first and the third are more than 600 s apart
        s.note_ha_refusal(t)
    assert s.breaker() == {"tripped": False, "since": None, "cause": None}
    s.note_roster_failure(T0 + 602); s.note_digest_mismatch(T0 + 603)  # each counted apart from it
    assert s.breaker()["tripped"] is False
    s.note_ha_refusal(T0 + 899)  # 300, 601 and 899: three within 600 s
    assert s.breaker() == {"tripped": True, "since": ts(T0 + 899), "cause": "ha-refused"}
    assert told == [("ha-refused", T0 + 899)] and refused(s.check_writes, T0 + 899) == "breaker_tripped"
    s.reset_breaker(T0 + 900, by="terminal")
    s.note_ha_refusal(T0 + 901)  # the refusals that tripped it do not trip it again at once
    assert s.breaker()["tripped"] is False
    again, _ = make(tmp_path, store)
    for t in (T0, T0 + 300, T0 + 599):
        again.note_ha_refusal(t)
    assert again.breaker() == {"tripped": True, "since": ts(T0 + 599), "cause": "ha-refused"}


def test_a_tripped_breaker_keeps_its_first_cause_and_is_told_once(tmp_path, store):
    told = []
    s, _ = make(tmp_path, store)
    s.on_trip = lambda cause, now: told.append(cause)
    for t in (T0, T0 + 1, T0 + 2):
        s.note_digest_mismatch(t)
    trip_by_roster(s, T0 + 3)
    for i in range(40):
        s.take_typed(f"{i:012x}", False, T0 + 6)
    assert s.breaker() == {"tripped": True, "since": ts(T0 + 2), "cause": "digest"} and told == ["digest"]
    assert [body.get("cause") for body in audit_bodies(store)] == ["digest"]


def test_on_trip_is_told_once_the_trip_is_committed(tmp_path, store):
    s, cfg = make(tmp_path, store)
    with closing(open_store(cfg.store_path)) as other:  # it reads only what is committed
        seen = []
        s.on_trip = lambda cause, now: seen.append(Switches(other, cfg).breaker())
        trip_by_roster(s)
    assert seen == [{"tripped": True, "since": ts(T0 + 2), "cause": "roster"}]


def test_a_trip_and_a_reset_are_audited(tmp_path, store):
    # The coordinator's ruling on Task 12 (P1): the reset, a roster call, names its verdict, `accepted`. The trip is
    # the gateway's own change, which no request asked for, and names none.
    s, _ = make(tmp_path, store)
    for t in (T0, T0 + 300, T0 + 599):
        s.note_digest_mismatch(t)
    s.reset_breaker(T0 + 700, by=BY)
    assert audit_bodies(store) == [{"op": "breaker", "at": ts(T0 + 599), "tripped": True, "cause": "digest", "seq": 1},
                                   {"op": "breaker", "at": ts(T0 + 700), "tripped": False, "by": BY,
                                    "verdict": "accepted", "seq": 2}]
    assert verify_chain(store) == (True, None, 2)


def test_a_resets_record_names_the_device_that_cleared_the_breaker_or_the_terminal(tmp_path, store):
    # The coordinator's ruling on Task 11 (switches' records): the reset's record names who cleared the breaker; and,
    # by the ruling on Task 12 (P1), its verdict, `accepted`, the terminal's reset included.
    s, _ = make(tmp_path, store)
    trip_by_roster(s)
    s.reset_breaker(T0 + 3, by="7c1e2b9a40d3")
    trip_by_roster(s, T0 + 4)
    s.reset_breaker(T0 + 7, by="terminal")
    assert [(body["at"], body["by"], body["verdict"]) for body in audit_bodies(store) if body["tripped"] is False] == [
        (ts(T0 + 3), "7c1e2b9a40d3", "accepted"), (ts(T0 + 7), "terminal", "accepted")]
    trip_by_roster(s, T0 + 8)
    written = audit_bodies(store)
    for by in ("device:7c1e2b9a40d3", "7C1E2B9A40D3", "7c1e2b9a40d", "Terminal", ""):  # neither a device's id nor it
        with pytest.raises(ValueError):
            s.reset_breaker(T0 + 11, by=by)
    assert s.breaker()["tripped"] is True and audit_bodies(store) == written


def test_a_trip_whose_record_fails_is_neither_kept_nor_told(tmp_path, store, monkeypatch):
    told = []
    s, _ = make(tmp_path, store)
    s.on_trip = lambda cause, now: told.append(cause)
    monkeypatch.setattr(limits, "append_audit", no_audit)
    s.note_digest_mismatch(T0); s.note_digest_mismatch(T0 + 1)
    with pytest.raises(sqlite3.OperationalError):
        s.note_digest_mismatch(T0 + 2)
    assert (s.breaker()["tripped"], told, meta_get(store, "breaker"), store.in_transaction) == (False, [], None, False)
    monkeypatch.undo()
    s.note_digest_mismatch(T0 + 3)  # three within 600 s still: it trips once its record can be written
    assert (s.breaker()["cause"], told) == ("digest", ["digest"])


def test_the_breaker_holds_across_a_restart(tmp_path, store):
    s, cfg = make(tmp_path, store)
    trip_by_roster(s)
    with closing(open_store(cfg.store_path)) as db:
        again = Switches(db, cfg)  # a gateway started afresh, with no counts in memory
        assert again.breaker() == {"tripped": True, "since": ts(T0 + 2), "cause": "roster"}
        assert refused(again.check_writes, T0 + 3) == "breaker_tripped"
        assert again.reset_breaker(T0 + 4, by=BY) == {"tripped": False, "since": None, "cause": None}
    assert s.breaker()["tripped"] is False


def test_a_reset_starts_the_counts_again(tmp_path, store):
    s, _ = make(tmp_path, store)
    for i in range(121):
        s.take_typed(f"{i:012x}", False, T0)
    for t in (T0, T0 + 1):
        s.note_roster_failure(t); s.note_digest_mismatch(t)
    s.reset_breaker(T0 + 2, by=BY)
    s.take_typed("ffffffffffff", False, T0 + 3)  # the 122nd within the minute, but the first since the reset
    s.note_roster_failure(T0 + 3); s.note_digest_mismatch(T0 + 3)  # and the third of each, the first since it
    for i in range(119):
        s.take_typed(f"{i + 1000:012x}", False, T0 + 4)
    assert s.breaker()["tripped"] is False
    s.take_typed("fffffffffffe", False, T0 + 4)  # the 121st since the reset
    assert s.breaker()["cause"] == "rate-minute"


def test_a_reset_of_an_untripped_breaker_writes_nothing(tmp_path, store):
    s, _ = make(tmp_path, store)
    assert refused(s.reset_breaker, T0, by=BY) == "breaker_not_tripped"
    assert (audit_bodies(store), meta_get(store, "breaker")) == ([], None)


def test_a_reset_leaves_the_kill_switch_set(tmp_path, store):
    s, cfg = make(tmp_path, store)
    trip_by_roster(s)
    make_kill_switch(cfg)
    s.reset_breaker(T0 + 4, by=BY)
    assert s.kill_switch_on() and refused(s.check_writes, T0 + 5) == "writes_disabled"


# The terminal's reset, `agent-inbox breaker reset`, and the gateway that follows it

def native_cfg(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "10.6.0.1"\n')
    return load_config("prod", state_dir=tmp_path)


def test_breaker_reset_at_the_terminal_takes_the_factor_and_is_recorded_as_the_terminals(tmp_path, monkeypatch, capsys):
    cfg = native_cfg(tmp_path)
    with closing(open_store(cfg.store_path, "prod")) as db:
        switches = Switches(db, cfg)
        for _ in range(3):
            switches.note_ha_refusal(T0)                                  # the trip that only the terminal now clears
    factor = FakeFactor(False, True)
    monkeypatch.setattr(cli, "factor_for", lambda cfg, on_mismatch=None: factor)
    argv = ["--state-dir", str(tmp_path), "breaker", "reset"]
    assert main(argv) == 1
    assert capsys.readouterr() == ("", "hera's factor was not given: the breaker stays tripped\n")
    assert main(argv) == 0
    assert capsys.readouterr() == (f"breaker reset: tripped since {ts(T0)} for ha-refused\n", "")
    assert main(argv) == 1                                                # clear already: the factor is not asked
    assert capsys.readouterr() == ("", "The breaker is not tripped.\n")
    assert factor.reasons == ["Reset the agent inbox's breaker"] * 2
    with closing(open_store(cfg.store_path, "prod")) as db:
        row = db.execute("SELECT body FROM audit WHERE op = 'breaker' ORDER BY seq DESC").fetchone()
        last = json.loads(row["body"])
        assert (last["tripped"], last["by"], last["verdict"]) == (False, "terminal", "accepted") and "keyid" not in last
        assert Switches(db, cfg).breaker() == {"tripped": False, "since": None, "cause": None}


def test_a_reset_made_by_another_process_starts_the_gateways_counts_again(tmp_path, store):
    cfg = native_cfg(tmp_path)
    gateway = Switches(store, cfg)
    for i in range(121):                                                  # 121 devices, one typed operation each
        gateway.take_typed(f"{i:012x}", False, T0)
    assert gateway.breaker()["tripped"]
    with closing(open_store(cfg.store_path)) as terminal:                 # the terminal's own connection and switches
        Switches(terminal, cfg).reset_breaker(T0 + 1, by="terminal")
    assert not gateway.breaker()["tripped"]
    gateway.take_typed("7c1e2b9a40d3", False, T0 + 2)
    assert not gateway.breaker()["tripped"]                               # the 31 behind the trip are forgotten


CLEAR = '{"tripped":false,"since":null,"cause":null}'                     # `meta.breaker` once a reset has cleared it


def terminal_reset(cfg, at):
    """The terminal's reset at `at`, on a connection and switches of its own, as another process makes it."""
    with closing(open_store(cfg.store_path)) as terminal:
        return Switches(terminal, cfg).reset_breaker(at, by="terminal")


def test_the_gateway_follows_the_terminals_reset_though_it_never_read_the_breaker_tripped(tmp_path, store):
    # The parked finding of Task 15: `_trip` reads the breaker before it writes the trip, so a gateway that read
    # nothing between its own trip and the terminal's reset never saw the breaker tripped.
    cfg = native_cfg(tmp_path)
    gateway = Switches(store, cfg)
    for i in range(121):
        gateway.take_typed(f"{i:012x}", False, T0)                        # the 121st trips it; nothing reads it after
    terminal_reset(cfg, T0 + 1)
    gateway.check_writes(T0 + 2)                                          # a write's check, then its operation
    gateway.take_typed("7c1e2b9a40d3", False, T0 + 2)
    assert meta_get(store, "breaker") == CLEAR and not gateway.breaker()["tripped"]


@pytest.mark.parametrize("note", ["note_ha_refusal", "note_roster_failure", "note_digest_mismatch"])
@pytest.mark.parametrize("read_between", [False, True])
def test_a_strike_after_the_terminals_reset_does_not_trip_the_breaker_at_once(tmp_path, store, note, read_between):
    # A strike is counted with no check of the writes before it, so the reset is followed where the count is taken.
    cfg = native_cfg(tmp_path)
    gateway = Switches(store, cfg)
    for _ in range(3):
        getattr(gateway, note)(T0)
    if read_between:
        assert gateway.breaker()["tripped"]
    terminal_reset(cfg, T0 + 1)
    getattr(gateway, note)(T0 + 2)                                        # the first strike since the reset
    assert meta_get(store, "breaker") == CLEAR
    getattr(gateway, note)(T0 + 3)
    assert not gateway.breaker()["tripped"]
    getattr(gateway, note)(T0 + 4)                                        # and the third since it trips as ever
    assert gateway.breaker()["tripped"]


def test_the_gateway_follows_two_resets_in_a_row(tmp_path, store):
    cfg = native_cfg(tmp_path)
    gateway = Switches(store, cfg)
    for at in (T0, T0 + 10):                                              # each trip by 121 operations, read by no one
        for i in range(121):
            gateway.take_typed(f"{i:012x}", False, at)
        terminal_reset(cfg, at + 1)
    assert refused(terminal_reset, cfg, T0 + 12) == "breaker_not_tripped"
    gateway.take_typed("7c1e2b9a40d3", False, T0 + 13)
    for i in range(119):
        gateway.take_typed(f"{i + 1000:012x}", False, T0 + 14)
    assert not gateway.breaker()["tripped"]                               # 120 since the second reset
    gateway.take_typed("fffffffffffe", False, T0 + 14)
    assert gateway.breaker()["cause"] == "rate-minute"                    # and the 121st since it


def test_a_reset_when_nothing_was_tripped_changes_nothing_the_next_operation_sees(tmp_path, store):
    cfg = native_cfg(tmp_path)
    gateway = Switches(store, cfg)
    for i in range(120):
        gateway.take_typed(f"{i:012x}", False, T0)
    gateway.note_ha_refusal(T0); gateway.note_ha_refusal(T0)
    before = [tuple(row) for row in store.execute("SELECT key, value FROM meta ORDER BY key")]
    assert refused(terminal_reset, cfg, T0 + 1) == "breaker_not_tripped"
    assert [tuple(row) for row in store.execute("SELECT key, value FROM meta ORDER BY key")] == before
    assert not gateway.breaker()["tripped"]                               # a read, and the counts are kept through it
    gateway.check_writes(T0 + 2)
    gateway.note_ha_refusal(T0 + 2)                                       # the third strike within 600 s
    assert gateway.breaker()["cause"] == "ha-refused"


def test_a_gateway_started_after_a_reset_follows_none(tmp_path, store):
    cfg = native_cfg(tmp_path)
    first = Switches(store, cfg)
    trip_by_roster(first)
    terminal_reset(cfg, T0 + 3)
    with closing(open_store(cfg.store_path)) as db:
        started = Switches(db, cfg)                                       # it reads the resets made before its start
        for i in range(120):
            started.take_typed(f"{i:012x}", False, T0 + 4)
        assert not started.breaker()["tripped"]
        started.take_typed("7c1e2b9a40d3", False, T0 + 4)                 # its 121st: no earlier reset forgets its 120
        assert started.breaker()["cause"] == "rate-minute"


# The order of the switches, and the lines they refuse with

def test_the_switches_refuse_in_their_order(tmp_path, store):
    s, cfg = make(tmp_path, store)
    s.check_writes(T0, "router")
    s.pause_path("router", "router_drift", T0)
    trip_by_roster(s)
    cfg.kill_switch_path.write_text("")
    assert refused(s.check_writes, T0 + 3, "router") == "writes_disabled"
    cfg.kill_switch_path.unlink()
    assert refused(s.check_writes, T0 + 3, "router") == "breaker_tripped"
    s.reset_breaker(T0 + 3, by=BY)
    assert refused(s.check_writes, T0 + 3, "router") == "router_drift"
    s.check_writes(T0 + 3)  # a write on none of the paths is not held by a paused one


def test_each_refusal_takes_its_line(tmp_path, store):
    s, cfg = make(tmp_path, store)
    lines = []

    def line_of(fn, *a, **kw):
        with pytest.raises(GatewayError) as e:
            fn(*a, **kw)
        status, body = error_body(e.value, "America/Los_Angeles")
        lines.append((status, body["error"]["code"], body["error"]["reason"], body["error"]["args"]))

    line_of(s.reset_breaker, T0, by=BY)
    for _ in range(30):
        s.take_typed("7c1e2b9a40d3", False, T0)
    line_of(s.take_typed, "7c1e2b9a40d3", False, T0)
    s.pause_path("discussion", "router_drift", T0)
    line_of(s.check_writes, T0, "discussion")
    trip_by_roster(s)
    line_of(s.check_writes, T0 + 3)
    cfg.kill_switch_path.write_text("")
    line_of(s.check_writes, T0 + 3)
    assert lines == [
        (409, "breaker_not_tripped", "The breaker is not tripped.", {}),
        (429, "device_rate", "Too many answers in a minute: wait a moment.", {}),
        (503, "router_drift", "This cannot be sent from the inbox: the director's router is not approved on hera. Use the session's terminal.", {"path": "discussion"}),
        (503, "breaker_tripped", "Answers paused: too many in a short time. Clear it from a paired device's roster.",
         {}),
        (503, "writes_disabled", "Answers are switched off on hera. Switch them on at hera's terminal: agent-inbox enable.", {})]


# The paused paths

def test_paused_paths_take_c10_1s_shape_and_order_and_hold_across_a_restart(tmp_path, store):
    s, cfg = make(tmp_path, store)
    assert s.paused() == []
    s.pause_path("conductor", "router_drift", T0)
    s.pause_path("router", "router_drift", T0 + 1)
    s.pause_path("conductor", "router_drift", T0 + 2)  # paused already: its pause began at T0
    assert s.paused() == [{"path": "router", "cause": "router_drift", "since": ts(T0 + 1)},
                          {"path": "conductor", "cause": "router_drift", "since": ts(T0)}]
    with closing(open_store(cfg.store_path)) as db:
        assert Switches(db, cfg).paused() == s.paused()
    s.resume_path("router"); s.resume_path("discussion")  # one not paused stays as it is
    assert s.paused() == [{"path": "conductor", "cause": "router_drift", "since": ts(T0)}]
    s.check_writes(T0 + 3, "router")
    assert refused(s.check_writes, T0 + 3, "conductor") == "router_drift"


@pytest.mark.parametrize("call", [
    lambda s: s.pause_path("routers", "router_drift", T0),
    lambda s: s.pause_path("router", "drift", T0),
    lambda s: s.resume_path("Router"),
    lambda s: s.check_writes(T0, "chat"),
])
def test_a_path_or_a_cause_c10_1_does_not_name_is_a_value_error(tmp_path, store, call):
    s, _ = make(tmp_path, store)
    with pytest.raises(ValueError):
        call(s)
    assert s.paused() == []


# The sessions paused after refusals

def test_three_refusals_within_600_s_pause_answers_to_that_session_alone(tmp_path, store):
    s, _ = make(tmp_path, store)
    s.note_refusal(SESSION, T0); s.note_refusal(SESSION, T0 + 60)
    s.note_refusal(OTHER_SESSION, T0 + 60)
    assert not s.target_paused(SESSION, T0 + 61)
    s.note_refusal(SESSION, T0 + 120)
    assert s.target_paused(SESSION, T0 + 120) and s.target_paused(SESSION, T0 + 719.999)
    assert not s.target_paused(SESSION, T0 + 720) and not s.target_paused(OTHER_SESSION, T0 + 121)


def test_refusals_600_s_apart_pause_nothing(tmp_path, store):
    s, _ = make(tmp_path, store)
    for t in (T0, T0 + 300, T0 + 600):
        s.note_refusal(SESSION, t)
    assert not s.target_paused(SESSION, T0 + 600)


def test_a_refusal_that_makes_three_again_pauses_from_itself_and_one_that_does_not_cuts_nothing_short(tmp_path, store):
    s, _ = make(tmp_path, store)
    for t in (T0, T0 + 60, T0 + 120):  # paused until T0 + 720
        s.note_refusal(SESSION, t)
    s.note_refusal(SESSION, T0 + 700)  # with T0 + 60 and T0 + 120, not three within 600 s
    assert s.target_paused(SESSION, T0 + 719) and not s.target_paused(SESSION, T0 + 720)
    s.note_refusal(SESSION, T0 + 710)  # T0 + 120, T0 + 700 and T0 + 710 are
    assert s.target_paused(SESSION, T0 + 1309) and not s.target_paused(SESSION, T0 + 1310)


# The kill switch

def test_the_kill_switch_is_anything_at_its_path_looked_at_afresh(tmp_path, store):
    s, cfg = make(tmp_path, store)
    assert not s.kill_switch_on()
    cfg.kill_switch_path.write_text("")  # set by hand
    assert s.kill_switch_on()
    cfg.kill_switch_path.unlink()
    assert not s.kill_switch_on()
    os.symlink(tmp_path / "nowhere", cfg.kill_switch_path)  # a link to nothing counts too
    assert s.kill_switch_on()


@pytest.mark.skipif(os.geteuid() == 0, reason="root looks into any directory")
def test_a_kill_switch_that_cannot_be_looked_at_counts_as_set(tmp_path, store):
    s, _ = make(tmp_path, store)
    tmp_path.chmod(0o600)  # the state directory cannot be searched
    try:
        assert s.kill_switch_on()
    finally:
        tmp_path.chmod(0o700)


def test_disable_and_enable_record_each_change_and_only_a_change(tmp_path, store, capsys):
    s, _ = make(tmp_path, store)
    argv = [*ARGV, "--state-dir", str(tmp_path)]
    assert main([*argv, "disable"]) == 0 and main([*argv, "disable"]) == 0
    assert s.kill_switch_on()
    assert main([*argv, "enable"]) == 0 and main([*argv, "enable"]) == 0
    assert not s.kill_switch_on()
    assert capsys.readouterr() == ("kill switch on: every write is refused until agent-inbox enable\n"
                                   "the kill switch was already on\nkill switch off\n"
                                   "the kill switch was already off\n", "")
    assert [(body["op"], body["on"]) for body in audit_bodies(store)] == [("kill-switch", True), ("kill-switch", False)]
    assert verify_chain(store) == (True, None, 2)


def test_the_kill_switch_is_made_0600_whatever_the_umask(tmp_path, store):
    s, cfg = make(tmp_path, store)
    old = os.umask(0o277)
    try:
        assert make_kill_switch(cfg) is True
    finally:
        os.umask(old)
    assert stat.S_IMODE(cfg.kill_switch_path.stat().st_mode) == 0o600
    assert make_kill_switch(cfg) is False and audit_bodies(store) == []  # on already; and the store is the CLI's


# The kill switch's record: set first and recorded after, recorded first and cleared after, so a failure leaves it on

def fail_at_commit(db):
    """Make the next audit record fail at COMMIT, where SQLite in WAL mode reports a full disk: a foreign key
    checked only at COMMIT, which a trigger on the audit breaks."""
    db.executescript("CREATE TABLE parent (id INTEGER PRIMARY KEY);"
                     "CREATE TABLE child (parent INTEGER REFERENCES parent (id) DEFERRABLE INITIALLY DEFERRED);"
                     "CREATE TRIGGER fail_at_commit AFTER INSERT ON audit BEGIN INSERT INTO child VALUES (1); END;")


RECORD_FAILURES = {  # how the record fails, with the store open beside the command, and the line's account of it
    "append": (lambda store, monkeypatch: monkeypatch.setattr(cli, "append_audit", no_audit), "disk I/O error"),
    "commit": (lambda store, monkeypatch: fail_at_commit(store), "FOREIGN KEY constraint failed"),
    # amended for work/mac: version 6 adds roster_guard
    # amended for phase 2C: version 7 adds the notifier's tables
    # amended for phase 2D: version 8 adds steward_lines, and version 9 declarations
    # amended for the web plan: version 10 adds pair_codes.name
    # amended for web push: version 11 adds the three push tables
    # amended for the parity pass's Task 8: version 12 adds audit.write_id
    "version": (lambda store, monkeypatch: meta_set(store, "schema_version", "0"),
                "the store has schema version 0; this gateway reads version 12"),
}


@pytest.mark.parametrize("failure", RECORD_FAILURES)
def test_disable_sets_the_switch_though_its_record_cannot_be_written(tmp_path, store, monkeypatch, capsys, failure):
    s, cfg = make(tmp_path, store)
    break_record, why = RECORD_FAILURES[failure]
    break_record(store, monkeypatch)
    assert main([*ARGV, "--state-dir", str(tmp_path), "disable"]) == 1
    assert capsys.readouterr() == ("kill switch on: every write is refused until agent-inbox enable\n",
                                   f"the kill switch is on at {cfg.kill_switch_path}, but its record could not be "
                                   f"written to {cfg.store_path}: {why}\n")
    assert stat.S_IMODE(cfg.kill_switch_path.stat().st_mode) == 0o600 and audit_bodies(store) == []
    assert refused(s.check_writes, T0) == "writes_disabled"


@pytest.mark.parametrize("failure", RECORD_FAILURES)
def test_enable_leaves_the_switch_on_when_its_record_cannot_be_written(tmp_path, store, monkeypatch, capsys, failure):
    s, cfg = make(tmp_path, store)
    assert make_kill_switch(cfg)
    break_record, why = RECORD_FAILURES[failure]
    break_record(store, monkeypatch)
    assert main([*ARGV, "--state-dir", str(tmp_path), "enable"]) == 1
    assert capsys.readouterr() == ("", f"cannot clear the kill switch at {cfg.kill_switch_path}: its record could "
                                       f"not be written to {cfg.store_path}: {why}\n")
    assert s.kill_switch_on() and audit_bodies(store) == []
    assert refused(s.check_writes, T0) == "writes_disabled"


def test_the_switch_is_set_and_kept_on_when_the_store_cannot_be_opened(tmp_path, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    cfg.store_path.mkdir()  # where the store belongs, something open_store cannot open
    argv = [*ARGV, "--state-dir", str(tmp_path)]
    assert main([*argv, "disable"]) == 1 and main([*argv, "enable"]) == 1
    assert cfg.kill_switch_path.is_file()
    unwritten = f"its record could not be written to {cfg.store_path}: Is a directory"
    assert capsys.readouterr() == ("kill switch on: every write is refused until agent-inbox enable\n",
                                   f"the kill switch is on at {cfg.kill_switch_path}, but {unwritten}\n"
                                   f"cannot clear the kill switch at {cfg.kill_switch_path}: {unwritten}\n")


@pytest.mark.skipif(not (Path(__file__).resolve().parents[1] / ".venv/bin/python").exists(),
                    reason="the wrapper runs the venv's interpreter")
def test_disable_through_a_pipe_says_the_switch_is_on_before_the_store_is_tried(tmp_path):
    """`agent-inbox disable` as the wrapper runs it, its output and its errors one pipe, which Python buffers unless
    PYTHONUNBUFFERED says otherwise: the line that the switch is on comes first, as it would before a wait for the
    store's lock."""
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    (tmp_path / "inbox.sqlite3").mkdir()  # a store that cannot be opened
    wrapper = Path(__file__).resolve().parents[1] / "bin" / "agent-inbox"
    env = {name: value for name, value in os.environ.items() if name != "PYTHONUNBUFFERED"}
    done = subprocess.run([str(wrapper), "--env", "dev", "--state-dir", str(tmp_path), "disable"], env=env,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=60)
    assert (done.returncode, done.stdout) == (
        1, "kill switch on: every write is refused until agent-inbox enable\n"
           f"the kill switch is on at {tmp_path / 'WRITES-DISABLED'}, but its record could not be written to "
           f"{tmp_path / 'inbox.sqlite3'}: Is a directory\n")


def test_disable_makes_the_file_before_it_opens_the_store(tmp_path, store, monkeypatch):
    s, cfg = make(tmp_path, store)
    on_when_opened = []

    def note_and_open(path, *names):  # amended for M29 of the whole-branch review: the opener names its environment
        on_when_opened.append(s.kill_switch_on())
        return open_store(path, *names)

    monkeypatch.setattr(cli, "open_store", note_and_open)
    monkeypatch.setattr(cli, "time", SimpleNamespace(time=lambda: T0))
    assert main([*ARGV, "--state-dir", str(tmp_path), "disable"]) == 0
    assert on_when_opened == [True]
    assert audit_bodies(store) == [{"op": "kill-switch", "at": ts(T0), "on": True, "seq": 1}]


def test_enable_commits_its_record_before_it_removes_the_file(tmp_path, store, monkeypatch):
    s, cfg = make(tmp_path, store)
    make_kill_switch(cfg)
    committed_when_removed = []
    unlink = Path.unlink

    def note_and_unlink(path, missing_ok=False):
        if path == cfg.kill_switch_path:  # the store fixture's connection reads only what is committed
            committed_when_removed.append([(body["op"], body["on"]) for body in audit_bodies(store)])
        unlink(path, missing_ok=missing_ok)

    monkeypatch.setattr(Path, "unlink", note_and_unlink)
    monkeypatch.setattr(cli, "time", SimpleNamespace(time=lambda: T0))
    assert main([*ARGV, "--state-dir", str(tmp_path), "enable"]) == 0
    assert committed_when_removed == [[("kill-switch", False)]] and not s.kill_switch_on()
    assert audit_bodies(store) == [{"op": "kill-switch", "at": ts(T0), "on": False, "seq": 1}]


def test_enable_takes_a_file_gone_meanwhile_as_removed(tmp_path, store, monkeypatch, capsys):
    s, cfg = make(tmp_path, store)
    make_kill_switch(cfg)

    def removed_by_hand_meanwhile(db, body, now):
        cfg.kill_switch_path.unlink()  # John's rm, while enable writes its record
        return append_audit(db, body, now)

    monkeypatch.setattr(cli, "append_audit", removed_by_hand_meanwhile)
    assert main([*ARGV, "--state-dir", str(tmp_path), "enable"]) == 0
    assert capsys.readouterr() == ("kill switch off\n", "")
    assert [(body["op"], body["on"]) for body in audit_bodies(store)] == [("kill-switch", False)]


@pytest.mark.skipif(not hasattr(os, "chflags"), reason="no file flags on this system")
def test_enable_whose_removal_fails_after_its_record_says_so_and_leaves_the_switch_on(tmp_path, store, capsys):
    s, cfg = make(tmp_path, store)
    make_kill_switch(cfg)
    argv = [*ARGV, "--state-dir", str(tmp_path)]
    os.chflags(cfg.kill_switch_path, stat.UF_IMMUTABLE)  # a file nothing removes while the flag stands
    try:
        assert main([*argv, "enable"]) == 1 and s.kill_switch_on()
    finally:
        os.chflags(cfg.kill_switch_path, 0)
    assert capsys.readouterr() == ("", f"cannot clear the kill switch: {cfg.kill_switch_path}: Operation not "
                                       "permitted; its clearing is recorded, but writes stay refused until the file "
                                       "is gone\n")
    assert [(body["op"], body["on"]) for body in audit_bodies(store)] == [("kill-switch", False)]
    assert main([*argv, "enable"]) == 0 and not s.kill_switch_on()  # once the file can go; each clearing on record
    assert [(body["op"], body["on"]) for body in audit_bodies(store)] == [("kill-switch", False)] * 2


@pytest.mark.skipif(os.geteuid() == 0, reason="root writes into any directory")
def test_disable_that_cannot_make_the_file_says_so_and_records_nothing(tmp_path, store, capsys):
    s, cfg = make(tmp_path, store)
    tmp_path.chmod(0o500)  # the state directory, gateway.toml in it, can be read but not written
    try:
        assert main([*ARGV, "--state-dir", str(tmp_path), "disable"]) == 1
    finally:
        tmp_path.chmod(0o700)
    assert capsys.readouterr() == ("", f"cannot set the kill switch: {cfg.kill_switch_path}: Permission denied\n")
    assert not s.kill_switch_on() and audit_bodies(store) == []


def test_enable_refuses_a_directory_at_the_path_and_records_nothing(tmp_path, store, capsys):
    s, cfg = make(tmp_path, store)
    cfg.kill_switch_path.mkdir()  # the switch set by hand, as anything at the path sets it, with no file to remove
    assert main([*ARGV, "--state-dir", str(tmp_path), "enable"]) == 1
    assert capsys.readouterr() == ("", f"cannot clear the kill switch: {cfg.kill_switch_path}: is a directory, "
                                       "which enable does not remove\n")
    assert s.kill_switch_on() and audit_bodies(store) == []


def test_enable_that_cannot_look_at_the_path_records_nothing(tmp_path, store, monkeypatch, capsys):
    s, cfg = make(tmp_path, store)
    make_kill_switch(cfg)
    lstat = Path.lstat

    def denied(path):
        if path == cfg.kill_switch_path:
            raise PermissionError(errno.EACCES, os.strerror(errno.EACCES), str(path))
        return lstat(path)

    monkeypatch.setattr(Path, "lstat", denied)
    assert main([*ARGV, "--state-dir", str(tmp_path), "enable"]) == 1
    monkeypatch.undo()
    assert capsys.readouterr() == ("", f"cannot clear the kill switch: {cfg.kill_switch_path}: Permission denied\n")
    assert s.kill_switch_on() and audit_bodies(store) == []


def test_disable_and_enable_close_the_store_they_open(tmp_path, monkeypatch, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    opened = []

    def open_and_note(path, *names):  # amended for M29 of the whole-branch review: the opener names its environment
        opened.append(open_store(path, *names))
        return opened[-1]

    monkeypatch.setattr(cli, "open_store", open_and_note)
    argv = [*ARGV, "--state-dir", str(tmp_path)]
    assert main([*argv, "disable"]) == 0
    with monkeypatch.context() as failing:
        failing.setattr(cli, "append_audit", no_audit)
        assert main([*argv, "enable"]) == 1  # its record fails, and the switch stays on
        (tmp_path / "WRITES-DISABLED").unlink()
        assert main([*argv, "disable"]) == 1  # this one's too, and the switch is on all the same
    assert main([*argv, "enable"]) == 0
    assert len(opened) == 4
    for db in opened:  # closed, whichever way the command went
        with pytest.raises(sqlite3.ProgrammingError):
            db.execute("SELECT 1")
