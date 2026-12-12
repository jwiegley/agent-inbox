# gateway/tests/test_pairing.py
import pytest
from agent_inbox.config import load_config
from agent_inbox.store import open_store
from agent_inbox.pairing import (pair_urls, issue_pair_code, begin_pairing, confirm_pairing, revoke_device,
                                 expire_pending, lookup_key)
from agent_inbox.vocab import GatewayError
from tests.helpers import point_of, b64url
import hashlib, io, json, os, re, shutil, sqlite3, subprocess, sys, threading, time, types
from pathlib import Path
from agent_inbox import cli
from agent_inbox.audit import verify_chain
from agent_inbox.cli import main
from agent_inbox.config import StatePaths
from agent_inbox.server import serve_lock
from agent_inbox.clock import FakeClock
from agent_inbox.pairing import PAIR_CODE_TTL_S, PENDING_TTL_S, KeyRef, code_used_by, device_json, roster
from agent_inbox.sanitize import sanitize
from agent_inbox.store import events_after
from agent_inbox.store import txn
from tests.helpers import BUNDLE_ID, HA_SECRET_SHA256, WEB_ORIGIN, enrol, ha_ctx, ha_due, poll, run, web_toml


# Every store a test opens is closed when it ends (conftest's `stores_closed`; the whole-branch review's M64).
pytestmark = pytest.mark.usefixtures("stores_closed")


SIG = b64url(point_of(1))
T0 = 1794090000.0

def setup(tmp_path, env="prod"):
    (tmp_path / "gateway.toml").write_text(web_toml(tmp_path, origin=env == "prod"))
    return open_store(tmp_path / "inbox.sqlite3"), load_config(env, state_dir=tmp_path)

def web_body(code, sig=SIG, origin=WEB_ORIGIN, **kw):
    return {"code": code, "name": None, "platform": "web", "key_storage": "webcrypto", "roster_guard": "none",
            "sig_key": sig, "roster_key": None, "origin": origin, "build": None, "rekey": None, **kw}

def code_of(e):
    return e.value.code

def test_vectors():
    assert SIG == "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"

def test_code_is_single_use_and_expires(tmp_path):
    db, cfg = setup(tmp_path)
    t = issue_pair_code(db, cfg, T0, name="iPhone")
    begin_pairing(db, cfg, web_body(t.code), "pair:" + SIG, T0 + 10)
    s4 = b64url(point_of(4))
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, web_body(t.code, s4), "pair:" + s4, T0 + 11)
    assert code_of(e) == "pair_code_invalid"
    late = issue_pair_code(db, cfg, T0, name="iPhone")
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, web_body(late.code, s4), "pair:" + s4, T0 + 301)
    assert code_of(e) == "pair_code_invalid"

def test_pending_devices_expire(tmp_path):
    db, cfg = setup(tmp_path)
    begin_pairing(db, cfg, web_body(issue_pair_code(db, cfg, T0, name="iPhone").code), "pair:" + SIG, T0)
    assert expire_pending(db, T0 + 600) == 0 and expire_pending(db, T0 + 601) == 1


# Beyond the brief's tests.

def sha(data):
    return hashlib.sha256(data).hexdigest()


def pair(db, cfg, key=1, at=T0, name="iPhone", **kw):
    """A browser's POST /v1/pair with the key whose private scalar is `key`, signed as the page signs it and carrying
    a code issued at `at` under `name`: C6.2's 202 body."""
    s = b64url(point_of(key))
    code = issue_pair_code(db, cfg, at, name=name).code
    return begin_pairing(db, cfg, web_body(code, s, cfg.origin, **kw), "pair:" + s, at)


def enrolled(db, cfg, key=1, at=T0):
    """An active device: paired, and confirmed at the terminal. Returns its id."""
    device_id = pair(db, cfg, key, at)["device_id"]
    confirm_pairing(db, device_id, at)
    return device_id


def refusal(call, *args):
    """The refusal that `call(*args)` raises."""
    with pytest.raises(GatewayError) as e:
        call(*args)
    return e.value


def tables(db):
    """Every table that pairing writes, row by row."""
    return {name: [tuple(row) for row in db.execute(f"SELECT * FROM {name} ORDER BY rowid")]
            for name in ("devices", "enrolled_keys", "pair_codes", "events", "audit")}


def test_a_code_is_random_lives_5_minutes_and_is_kept_only_as_its_hash(tmp_path):
    db, cfg = setup(tmp_path)
    assert (PAIR_CODE_TTL_S, PENDING_TTL_S) == (300, 600)
    t = issue_pair_code(db, cfg, T0)
    assert re.fullmatch(r"[A-Za-z0-9_-]{22}", t.code) and issue_pair_code(db, cfg, T0).code != t.code
    assert (t.urls, t.expires_at) == (pair_urls(cfg, t.code), T0 + 300)
    row = db.execute("SELECT * FROM pair_codes WHERE code_sha256 = ?", (sha(t.code.encode()),)).fetchone()
    assert (row["expires_at"], row["rekey"], row["used_at"], row["device_id"]) == (T0 + 300, None, None, None)
    stored = b"".join(path.read_bytes() for path in tmp_path.glob("inbox.sqlite3*"))
    assert sha(t.code.encode()).encode() in stored
    assert t.code.encode() not in stored


def test_each_change_is_one_roster_event_then_one_audit_record(tmp_path):
    db, cfg = setup(tmp_path)
    first = pair(db, cfg, 1, T0)["device_id"]
    confirm_pairing(db, first, T0 + 1)
    second = pair(db, cfg, 4, T0 + 2)["device_id"]
    confirm_pairing(db, second, T0 + 3)
    revoke_device(db, first, T0 + 5)
    events = events_after(db, 0, 100)
    seen = [(e["type"], e["at"], e["data"]["device_id"], e["data"]["state"], e["data"]["awaiting"]) for e in events]
    assert seen == [
        ("roster", "2026-11-07T22:20:00.000Z", first, "pending", ["terminal"]),
        ("roster", "2026-11-07T22:20:01.000Z", first, "active", []),
        ("roster", "2026-11-07T22:20:02.000Z", second, "pending", ["terminal"]),
        ("roster", "2026-11-07T22:20:03.000Z", second, "active", []),
        ("roster", "2026-11-07T22:20:05.000Z", first, "revoked", [])]
    assert [e["data"] for e in events[-2:]] == roster(db)[::-1]
    records = [(row["op"], row["device_id"], json.loads(row["body"]))
               for row in db.execute("SELECT op, device_id, body FROM audit ORDER BY seq")]
    assert [(op, device) for op, device, _ in records] == [
        ("pair-begin", first), ("pair-confirm", first), ("pair-begin", second), ("pair-confirm", second),
        ("device-revoke", first)]
    # The coordinator's ruling on Task 12 (P1): the record of a roster call's change names its verdict, `accepted`,
    # with the request's signature or without it. The terminal's confirmation is no roster call, and names none.
    assert records[0][2] == {"op": "pair-begin", "at": "2026-11-07T22:20:00.000Z", "seq": 1, "device_id": first,
                             "keyid": "pair:" + SIG, "rekey": None, "platform": "web", "key_storage": "webcrypto",
                             "roster_guard": "none", "sig_key_sha256": sha(point_of(1)), "roster_key_sha256": None,
                             "verdict": "accepted"}
    assert [body for _, _, body in records[1:2] + records[3:]] == [
        {"op": "pair-confirm", "at": "2026-11-07T22:20:01.000Z", "seq": 2, "device_id": first, "by": "terminal",
         "state": "active"},
        {"op": "pair-confirm", "at": "2026-11-07T22:20:03.000Z", "seq": 4, "device_id": second, "by": "terminal",
         "state": "active"},
        {"op": "device-revoke", "at": "2026-11-07T22:20:05.000Z", "seq": 5, "device_id": first,
         "by": "terminal", "verdict": "accepted"}]
    assert verify_chain(db) == (True, None, 5)


def test_the_roster_lists_every_device_in_c65s_shape_in_the_order_they_paired(tmp_path):
    db, cfg = setup(tmp_path)
    first = pair(db, cfg, 1, T0)["device_id"]
    assert roster(db) == [{"device_id": first, "name": "iPhone", "platform": "web", "key_storage": "webcrypto",
                           "roster_guard": "none",
                           "state": "pending", "awaiting": ["terminal"], "paired_at": None, "revoked_at": None,
                           "approved_by": None, "sig_key_sha256": sha(point_of(1)),
                           "roster_key_sha256": None,
                           "build": None, "rekey_pending": False}]
    confirm_pairing(db, first, T0 + 20)
    build = {"commit": BUNDLE_ID, "profile_expires_at": None}
    second = pair(db, cfg, 4, T0 + 30, name="iPad", build=build)["device_id"]
    revoke_device(db, first, T0 + 40)
    devices = roster(db)
    assert [d["device_id"] for d in devices] == [first, second]
    assert list(devices[0]) == ["device_id", "name", "platform", "key_storage", "roster_guard", "state", "awaiting",
                                "paired_at", "revoked_at", "approved_by", "sig_key_sha256", "roster_key_sha256",
                                "build", "rekey_pending"]
    assert {k: devices[0][k] for k in ("state", "awaiting", "paired_at", "revoked_at", "approved_by")} == {
        "state": "revoked", "awaiting": [], "paired_at": "2026-11-07T22:20:20.000Z",
        "revoked_at": "2026-11-07T22:20:40.000Z", "approved_by": "terminal"}
    assert (devices[1]["name"], devices[1]["build"]) == ("iPad", build)
    assert devices == [device_json(row) for row in db.execute("SELECT * FROM devices ORDER BY rowid")]


def test_a_code_is_spent_only_by_the_pairing_it_starts(tmp_path):
    db, cfg = setup(tmp_path)
    t = issue_pair_code(db, cfg, T0, name="iPhone")
    request = web_body(t.code)
    assert refusal(begin_pairing, db, cfg, request, "pair:" + b64url(point_of(4)), T0 + 1).code == "signature_invalid"
    assert code_used_by(db, t.code) is None
    r = begin_pairing(db, cfg, request, "pair:" + SIG, T0 + 2)
    row = db.execute("SELECT used_at, device_id FROM pair_codes").fetchone()
    assert (row["used_at"], row["device_id"]) == (T0 + 2, r["device_id"])
    assert code_used_by(db, t.code) == (r["device_id"], r["comparison_code"])


def test_a_code_must_be_one_issued_unused_unexpired_and_for_a_pairing(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, 1)
    s6 = b64url(point_of(6))
    plain, for_first = (issue_pair_code(db, cfg, T0, name="iPad") for _ in range(2))
    # a code that the retired native app's rekey was issued, as its row names the device
    db.execute("UPDATE pair_codes SET rekey = ? WHERE code_sha256 = ?", (first, sha(for_first.code.encode())))

    def attempt(code):
        return refusal(begin_pairing, db, cfg, web_body(code, s6), "pair:" + s6, T0 + 10).code

    for code in ("AAAAAAAAAAAAAAAAAAAAAA", plain.code + "\n", plain.code[:-1], None, 7, [plain.code]):
        assert attempt(code) == "pair_code_invalid"
    assert attempt(for_first.code) == "pair_code_invalid"  # a rekey's code, to pair
    assert begin_pairing(db, cfg, web_body(plain.code, s6), "pair:" + s6, T0 + 300)["state"] == "pending"


def test_the_checks_run_in_order_and_the_first_to_fail_refuses(tmp_path):
    db, cfg = setup(tmp_path)
    enrolled(db, cfg, 1)
    s9 = b64url(point_of(9))
    request = web_body("AAAAAAAAAAAAAAAAAAAAAA", "not a key", platform="ios")
    assert refusal(begin_pairing, db, cfg, request, "pair:" + s9, T0).code == "malformed"
    for field, value, code in (("platform", "web", "pair_code_invalid"),
                               ("code", issue_pair_code(db, cfg, T0, name="iPad").code, "malformed_key"),
                               ("sig_key", SIG, "signature_invalid")):
        request[field] = value
        assert refusal(begin_pairing, db, cfg, request, "pair:" + s9, T0).code == code
    assert refusal(begin_pairing, db, cfg, request, "pair:" + SIG, T0).code == "key_reused"
    request["sig_key"] = s9
    assert begin_pairing(db, cfg, request, "pair:" + s9, T0)["state"] == "pending"


@pytest.mark.parametrize("change", [
    {"platform": "android"}, {"platform": None},
    {"key_storage": "keychain"}, {"key_storage": None}, {"build": "dev"},
    {"build": {"commit": 7, "profile_expires_at": None}}, {"build": {"commit": "abc123", "profile_expires_at": None}},
    {"build": {"profile_expires_at": None}}, {"build": {"commit": BUNDLE_ID, "profile_expires_at": "2026-11-14"}},
    {"build": {"commit": BUNDLE_ID, "profile_expires_at": 1794090000}},
    {"platform": "Web"}, {"roster_guard": "watch"}, {"roster_guard": "None"}, {"roster_guard": 1}],
    ids=["an unknown platform",
         "no platform", "an unknown key storage", "no key storage", "a build that is not an object",
         "a number for a commit", "a short commit", "no commit", "a date for an expiry", "a number for an expiry",
         "a platform in the wrong case", "an unknown roster guard", "a roster guard in the wrong case",
         "a number for a roster guard"])
def test_a_body_out_of_c62s_shape_is_malformed(tmp_path, change):
    db, cfg = setup(tmp_path)
    request = {**web_body(issue_pair_code(db, cfg, T0, name="iPhone").code), **change}
    assert refusal(begin_pairing, db, cfg, request, "pair:" + SIG, T0).code == "malformed"


def test_a_row_of_the_native_app_is_shown_as_it_is_kept_and_no_guard_reads_as_biometry(tmp_path):
    # The store may hold devices that the retired native app paired: another platform, a roster key and, from before
    # the store's version 6, no guard.
    db, cfg = setup(tmp_path)
    device = enrolled(db, cfg, 1)
    db.execute("UPDATE devices SET platform = 'ios', key_storage = 'secure-enclave', roster_guard = NULL, "
               "roster_key = ? WHERE device_id = ?", (point_of(2), device))
    (shown,) = roster(db)
    assert (shown["platform"], shown["key_storage"], shown["roster_guard"], shown["roster_key_sha256"]) == (
        "ios", "secure-enclave", "biometry", sha(point_of(2)))
    assert lookup_key(db, device + ".roster") is None and lookup_key(db, device + ".sig").state == "active"


def test_a_missing_key_reads_as_null_and_an_unknown_one_is_left_out(tmp_path):
    db, cfg = setup(tmp_path)
    request = web_body(issue_pair_code(db, cfg, T0, name="iPhone").code)
    for key in ("build", "rekey", "name", "roster_key"):
        del request[key]
    begin_pairing(db, cfg, {**request, "colour": "blue"}, "pair:" + SIG, T0)
    build = {"commit": BUNDLE_ID, "profile_expires_at": None}
    pair(db, cfg, 4, T0, build={**build, "xcode": "27.2"})
    assert [d["build"] for d in roster(db)] == [None, build]
    assert refusal(begin_pairing, db, cfg, [request], "pair:" + SIG, T0).code == "malformed"


def test_a_device_name_is_kept_as_the_sanitizer_leaves_it(tmp_path):
    db, cfg = setup(tmp_path)
    raw = "John\u2019s\u202e iPhone\r\n\x1b[31m"
    pair(db, cfg, name=raw)
    assert roster(db)[0]["name"] == sanitize(raw) == "John\u2019s iPhone\n[31m"


def test_no_key_is_enrolled_twice_whatever_became_of_its_device(tmp_path):
    db, cfg = setup(tmp_path)
    pair(db, cfg, 1, T0)
    assert refusal(pair, db, cfg, 1, T0).code == "key_reused"  # a pending device's key
    assert expire_pending(db, T0 + 601) == 1 and refusal(pair, db, cfg, 1, T0 + 601).code == "key_reused"
    revoked = enrolled(db, cfg, 6, T0 + 601)
    revoke_device(db, revoked, T0 + 602)
    assert refusal(pair, db, cfg, 6, T0 + 602).code == "key_reused"
    enrolled(db, cfg, 8, T0 + 602)
    assert refusal(pair, db, cfg, 8, T0 + 603).code == "key_reused"  # an active device's


def test_the_signer_holds_the_sig_key_the_body_names(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, 1)
    s6 = b64url(point_of(6))
    for keyid in ("pair:" + b64url(point_of(8)), first + ".sig"):  # another new key, a device's
        request = web_body(issue_pair_code(db, cfg, T0, name="iPad").code, s6)
        assert refusal(begin_pairing, db, cfg, request, keyid, T0).code == "signature_invalid"


def test_the_terminal_confirms_only_a_device_that_awaits_it(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, 1)
    second = pair(db, cfg, 4)["device_id"]
    db.execute("UPDATE devices SET awaiting = '[\"device\"]' WHERE device_id = ?", (second,))  # the native app's wait
    third = enrolled(db, cfg, 6)
    revoke_device(db, third, T0)
    for device in (first, second, third, "ffffffffffff"):  # active, awaiting another, revoked, unknown
        assert refusal(confirm_pairing, db, device, T0).code == "not_pending"


def test_revocation(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, 1)
    waiting = pair(db, cfg, 6)["device_id"]
    assert refusal(revoke_device, db, "ffffffffffff", T0).code == "not_found"
    revoked = revoke_device(db, waiting, T0 + 10)  # a pending device too
    assert (revoked["state"], revoked["awaiting"], revoked["revoked_at"]) == ("revoked", [], "2026-11-07T22:20:10.000Z")
    assert lookup_key(db, waiting + ".sig").state == "revoked"
    written = tables(db)
    assert revoke_device(db, waiting, T0 + 20) == revoked and tables(db) == written  # again: no change
    assert revoke_device(db, first, T0 + 30)["state"] == "revoked"
    assert lookup_key(db, first + ".sig").state == "revoked"


def test_lookup_key_names_a_device_key_or_a_new_one(tmp_path):
    db, cfg = setup(tmp_path)
    device = pair(db, cfg, 1)["device_id"]
    assert lookup_key(db, device + ".sig") == KeyRef(device, "sig", point_of(1), "pending", ["terminal"])
    assert lookup_key(db, "pair:" + b64url(point_of(4))) == KeyRef(None, "pair", point_of(4), None, [])
    for keyid in ("", device, device + ".enc", device + ".roster", "ABCDEF012345.sig", "ffffffffffff.sig",
                  device + ".sig\n", "x" + device + ".sig"):
        assert lookup_key(db, keyid) is None
    for keyid in ("pair:", "pair:" + SIG[:-1], "pair:" + "A" * 87):
        assert refusal(lookup_key, db, keyid).code == "malformed_key"


def test_expire_pending_drops_pending_devices_alone_10_minutes_after_their_post(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, 1, T0)
    revoked = pair(db, cfg, 3, T0)["device_id"]
    revoke_device(db, revoked, T0)
    pair(db, cfg, 5, T0 + 100)
    pair(db, cfg, 7, T0 + 200)
    assert [expire_pending(db, T0 + t) for t in (700, 701, 800, 801)] == [0, 1, 0, 1]
    assert [d["device_id"] for d in roster(db)] == [first, revoked]


def test_a_refusal_writes_nothing(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, 1)
    codes = [issue_pair_code(db, cfg, T0, name="iPad").code for _ in range(2)]
    before = tables(db)
    for call, *args in (
            (begin_pairing, db, cfg, web_body(codes[0]), "pair:" + SIG, T0),
            (begin_pairing, db, cfg, web_body(codes[1], b64url(point_of(6))), "pair:" + SIG, T0),
            (confirm_pairing, db, first, T0), (revoke_device, db, "ffffffffffff", T0)):
        refusal(call, *args)
    assert tables(db) == before


def configured(tmp_path, env="prod"):
    """The configuration `setup` makes, for a test that takes its store from the `store` fixture."""
    (tmp_path / "gateway.toml").write_text(web_toml(tmp_path, origin=env == "prod"))
    return load_config(env, state_dir=tmp_path)


def a_change_of_each_kind(db, cfg, op):
    """A call that makes one change §12.9 records, `op`, and the device it changes, the state having been readied."""
    if op == "pair-begin":
        code = issue_pair_code(db, cfg, T0, name="iPhone").code
        return lambda: begin_pairing(db, cfg, web_body(code), "pair:" + SIG, T0)["device_id"]
    if op == "pair-confirm":
        device = pair(db, cfg, 1)["device_id"]
        return lambda: confirm_pairing(db, device, T0)["device_id"]
    first = enrolled(db, cfg, 1)
    return lambda: revoke_device(db, first, T0)["device_id"]


@pytest.mark.parametrize("op,state", [("pair-begin", "pending"), ("pair-confirm", "active"),
                                      ("device-revoke", "revoked")])
def test_a_change_and_its_audit_record_are_written_together_or_not_at_all(store, tmp_path, op, state):
    # The coordinator's ruling on Tasks 6 and 10: each change writes its roster event and its audit record inside
    # its own transaction. An audit insert that fails, as on a full disk, leaves no change behind, and the call
    # made again writes both.
    change = a_change_of_each_kind(store, configured(tmp_path), op)
    before = tables(store)
    store.execute("CREATE TEMP TRIGGER audit_insert_fails BEFORE INSERT ON audit "
                  "BEGIN SELECT RAISE(ABORT, 'the audit insert failed'); END")
    with pytest.raises(sqlite3.IntegrityError):
        change()
    assert tables(store) == before and not store.in_transaction
    store.execute("DROP TRIGGER audit_insert_fails")
    device = change()
    row = store.execute("SELECT * FROM devices WHERE device_id = ?", (device,)).fetchone()
    newest = store.execute("SELECT op, device_id FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
    assert (row["state"], newest["op"], newest["device_id"], verify_chain(store)[0]) == (state, op, device, True)
    assert events_after(store, 0, 100)[-1]["data"] == device_json(row)


# `agent-inbox pair` and `agent-inbox revoke`.

class FakeFactor:
    """Hera's factor as a test gives it: its answers in turn, and each reason it was asked with."""

    name = "fake"

    def __init__(self, *answers):
        self.answers, self.reasons = list(answers), []

    def confirm(self, reason):
        self.reasons.append(reason)
        return self.answers.pop(0)


def qrencode_on_path(tmp_path, monkeypatch, script):
    """Make the PATH one directory, holding a `qrencode` that runs `script`, or nothing when `script` is None."""
    path = tmp_path / "path"
    path.mkdir()
    if script is not None:
        (path / "qrencode").write_text("#!/bin/sh\n" + script + "\n")
        (path / "qrencode").chmod(0o755)
    monkeypatch.setenv("PATH", str(path))


def browser(db, cfg, scalar=1, origin=WEB_ORIGIN):
    """A browser that opens the link `agent-inbox pair` printed and posts its one new key (C6.2). It keeps the 202
    body as `accepted`."""
    def post(url, now):
        key = b64url(point_of(scalar))
        post.accepted = begin_pairing(db, cfg, web_body(url.partition("#")[2], key, origin), "pair:" + key, now)
    return post


def at_hera(tmp_path, monkeypatch, capsys, argv, factor, typed="", device=None, device_at=0, slept=None,
            link="https://"):
    """Run `agent-inbox ARGV` on the state in `tmp_path`, with `factor` for hera's factor, `typed` (text, or a file to
    read it from) on stdin and a clock that stands at T0 and moves only while the command sleeps, each sleep noted in
    `slept`. At its first sleep from `T0 + device_at` on, `device(url, now)` opens the link printed so far: the first
    printed line that begins with `link`, production's origin unless a test gives its own.
    Returns the exit status, stdout and stderr."""
    clock, seen = FakeClock(T0), []

    def sleep(seconds):
        if slept is not None:
            slept.append(seconds)
        if device is not None and not seen and clock.now() >= T0 + device_at:
            seen.append(capsys.readouterr())
            device(next(line for line in seen[0].out.splitlines() if line.startswith(link)), clock.now())
        clock.advance(seconds)

    # Amended for the coordinator's ruling on Task 10d: `pair` hands factor_for the recorder of a refused helper.
    monkeypatch.setattr(cli, "factor_for", lambda cfg, on_mismatch=None: factor)
    monkeypatch.setattr(cli, "time", types.SimpleNamespace(time=clock.now, sleep=sleep))
    monkeypatch.setattr(sys, "stdin", io.StringIO(typed) if isinstance(typed, str) else typed)
    with serve_lock(StatePaths.of(state_dir=tmp_path)):  # a gateway serves the state (amended for F17 of the review)
        status = main(["--state-dir", str(tmp_path), *argv])
    printed = [*seen, capsys.readouterr()]
    return status, "".join(part.out for part in printed), "".join(part.err for part in printed)


@pytest.mark.parametrize("script", [None, 'printf "half a code"; exit 1'], ids=["absent", "failing"])
def test_pair_prints_the_link_on_its_own_line_whatever_qrencode_does(tmp_path, monkeypatch, capsys, script):
    db, cfg = setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, script)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPad"], FakeFactor(True, True),
                               "y\n", browser(db, cfg))
    assert status == 0 and out.splitlines()[0].startswith("https://inbox.hera.lan/pair#")
    assert "half a code" not in out and err == "qrencode could not draw the QR code: open the link on the device\n"


@pytest.mark.skipif(shutil.which("qrencode") is None, reason="needs qrencode, which hera has")
def test_pair_draws_the_qr_code_with_qrencode(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], FakeFactor(True, True),
                               "y\n", browser(db, cfg))
    lines = out.splitlines()
    link = next(i for i, line in enumerate(lines) if line.startswith("https://"))
    assert (status, err) == (0, "") and link > 10 and all(line.startswith("\x1b[") for line in lines[:link])


# F17 of the whole-branch review (the coordinator's ruling): `pair` asks for nothing, and issues no code, while no
# gateway serves its state directory, whose request from the device reaches the store only through the gateway's
# listener: it says so in one line, before the factor, rather than waiting out the code.
@pytest.mark.parametrize("env,how", [("prod", "its LaunchAgent or agent-inbox serve"),
                                     ("dev", "agent-inbox --env dev serve")])
@pytest.mark.parametrize("left", [False, True], ids=["no lock file", "a stopped gateway's lock file"])
def test_pair_refuses_before_the_factor_while_no_gateway_serves_its_state(tmp_path, monkeypatch, capsys, env, how,
                                                                         left):
    db, cfg = setup(tmp_path, env)
    if left:
        (tmp_path / "serve.lock").touch(mode=0o600)
    monkeypatch.setattr(cli, "factor_for", lambda cfg, on_mismatch=None: pytest.fail("the factor was asked for"))
    assert main(["--env", env, "--state-dir", str(tmp_path), "pair", "--name", "iPhone"]) == 1
    assert capsys.readouterr() == ("", f"no gateway serves {tmp_path}: start it first, with {how}\n")
    assert db.execute("SELECT COUNT(*) FROM pair_codes").fetchone()[0] == 0


def test_pair_issues_and_shows_no_code_without_heras_factor(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    factor = FakeFactor(False)
    assert at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], factor) == (
        1, "", "hera's factor was not given: nothing paired\n")
    assert factor.reasons == ["Pair iPhone with the agent inbox"]
    assert db.execute("SELECT COUNT(*) FROM pair_codes").fetchone()[0] == 0


@pytest.mark.parametrize("typed", ["y\n", "Y\n", "yes\n", " Yes \n"])
def test_pair_takes_y_or_yes(tmp_path, monkeypatch, capsys, typed):
    db, cfg = setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    status, _, _ = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], FakeFactor(True, True), typed,
                           browser(db, cfg))
    assert status == 0 and roster(db)[0]["state"] == "active"


@pytest.mark.parametrize("typed,answers", [("n\n", [True]), ("\n", [True]), ("", [True]), ("yes please\n", [True]),
                                           ("y\n", [True, False])],
                         ids=["n", "enter", "end of input", "something else", "y without the factor"])
def test_pair_leaves_the_device_pending_without_a_y_and_the_factor_again(tmp_path, monkeypatch, capsys, typed,
                                                                          answers):
    db, cfg = setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    factor, device = FakeFactor(*answers), browser(db, cfg)
    status, _, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], factor, typed, device)
    device_id = device.accepted["device_id"]
    assert (status, err) == (1, f"hera's factor was not given: {device_id} stays pending\n" if len(answers) == 2 else
                             f"not confirmed: {device_id} stays pending until it is dropped\n")
    assert factor.reasons == ["Pair iPhone with the agent inbox"] * len(answers)
    assert lookup_key(db, device_id + ".sig").awaiting == ["terminal"]


def test_pair_gives_up_once_the_code_expires_unused(tmp_path, monkeypatch, capsys):
    setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    factor, slept = FakeFactor(True), []
    status, _, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], factor, slept=slept)
    assert (status, err, len(factor.reasons)) == (1, "the code expired: run agent-inbox pair again\n", 1)
    assert slept == [1] * 301  # a look at T0, one a second to T0 + 300, and a last one once the code has expired


def test_pair_sees_a_device_that_posted_in_the_codes_last_second(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    status, _, _ = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], FakeFactor(True, True), "y\n",
                           browser(db, cfg), device_at=300)
    assert status == 0 and roster(db)[0]["state"] == "active"


def test_pair_prints_the_refusal_when_the_device_went_before_john_answered(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    device = browser(db, cfg)

    class RevokedWhileJohnReads(io.StringIO):
        def readline(self, *args):
            revoke_device(db, device.accepted["device_id"], T0)
            return "y\n"

    status, _, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], FakeFactor(True, True),
                             RevokedWhileJohnReads(), device)
    assert (status, err) == (1, "That device is not waiting for approval.\n")


def test_revoke_at_hera_takes_no_factor(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, 1)
    monkeypatch.setattr(cli, "factor_for", lambda cfg: pytest.fail("revoke asked for hera's factor"))
    assert main(["--state-dir", str(tmp_path), "revoke", first]) == 0
    assert capsys.readouterr() == (f"revoked {first}\n", "")
    # The coordinator's ruling on Task 12 (P1): the terminal's revocation names its verdict, `accepted`, and keeps
    # no signature, having none. Its `at` is the terminal's clock.
    (record,) = db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
    assert ({name: value for name, value in json.loads(record).items() if name != "at"},
            lookup_key(db, first + ".sig").state) == (
        {"op": "device-revoke", "seq": 3, "device_id": first, "by": "terminal", "verdict": "accepted"}, "revoked")
    assert main(["--state-dir", str(tmp_path), "revoke", "ffffffffffff"]) == 1
    assert capsys.readouterr() == ("", "no device ffffffffffff\n")


def test_devices_lists_the_roster_and_writes_nothing(tmp_path, monkeypatch, capsys):
    # rulings-2c.md, 12: `ha_iphone` names a device by its id, which only `agent-inbox pair` printed until now.
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, 1)
    second = pair(db, cfg, 4, name="iPad of John")["device_id"]  # confirmed by nobody: pending
    monkeypatch.setattr(cli, "factor_for", lambda cfg: pytest.fail("devices asked for hera's factor"))
    before = tables(db)  # the audit's records among them
    assert main(["--state-dir", str(tmp_path), "devices"]) == 0
    out, err = capsys.readouterr()
    assert (out.splitlines(), err) == ([f"{first}  active  web  iPhone", f"{second}  pending  web  iPad of John"], "")
    assert tables(db) == before
    assert main(["--state-dir", str(tmp_path), "revoke", first]) == 0 and capsys.readouterr()
    assert main(["--state-dir", str(tmp_path), "devices"]) == 0
    assert capsys.readouterr().out.splitlines()[0] == f"{first}  revoked  web  iPhone"  # it keeps its line


def test_devices_prints_nothing_for_an_empty_roster_and_one_tab_free_line_a_device(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    opened = []

    def open_and_note(path, *names):
        opened.append(open_store(path, *names))
        return opened[-1]

    monkeypatch.setattr(cli, "open_store", open_and_note)
    assert main(["--state-dir", str(tmp_path), "devices"]) == 0
    assert capsys.readouterr() == ("", "")
    # A name is kept as the sanitizer leaves it, which keeps a line break and a tab: the line shows each run of
    # whitespace as one space, as the terminal's confirmation does (`pair_confirm_prompt`).
    device = pair(db, cfg, name="John\u2019s\tiPad\r\nmini ")["device_id"]
    assert main(["--state-dir", str(tmp_path), "devices"]) == 0
    assert capsys.readouterr() == (f"{device}  pending  web  John\u2019s iPad mini\n", "")
    assert len(opened) == 2
    for store in opened:  # each run closes the store it opened
        with pytest.raises(sqlite3.ProgrammingError):
            store.execute("SELECT 1")


def test_devices_reads_no_gateway_toml_and_so_runs_whatever_the_notifiers_keys_hold(tmp_path, capsys):
    # M1 of the notifier's whole-branch review, as ruled: John runs `devices` to find the id that `ha_iphone` takes,
    # so it must run while the keys he already knows are written and that one is not. It takes the state directory
    # alone, as the kill switch's commands do.
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, 1)
    base = (tmp_path / "gateway.toml").read_text()
    four = f'ha_host = "192.168.1.21"\nha_secret_sha256 = "{HA_SECRET_SHA256}"\nha_user_id = "u"\nha_watch_id = ""\n'
    before = tables(db)
    for text in (base + four, base + four + 'ha_iphone = "the id to find"\n', base + "ha_webhook_http = true\n",
                 "neither TOML [ nor", None):
        if text is None:
            (tmp_path / "gateway.toml").unlink()
        else:
            (tmp_path / "gateway.toml").write_text(text)
        assert main(["--state-dir", str(tmp_path), "devices"]) == 0, text
        assert capsys.readouterr() == (f"{first}  active  web  iPhone\n", "")
    assert tables(db) == before
    # the same four keys still stop a command that reads gateway.toml
    (tmp_path / "gateway.toml").write_text(base + four)
    assert main(["--state-dir", str(tmp_path), "audit", "verify"]) == 2
    assert capsys.readouterr() == ("", "agent-inbox: gateway.toml: ha_iphone is required with the other ha_ keys\n")


def test_devices_makes_no_store_where_there_is_none_and_reads_no_other_environments(tmp_path, capsys):
    # With no gateway.toml to stand in its way, a state directory misnamed must not gain a store: nothing is made.
    absent = tmp_path / "mistyped"
    assert main(["--state-dir", str(absent), "devices"]) == 2
    assert capsys.readouterr() == ("", f"agent-inbox: no store at {absent / 'inbox.sqlite3'}\n")
    assert not absent.exists()
    absent.mkdir()
    assert main(["--env", "dev", "--state-dir", str(absent), "devices"]) == 2
    assert capsys.readouterr() == ("", f"agent-inbox: no store at {absent / 'inbox.sqlite3'}\n")
    assert list(absent.iterdir()) == []
    # a store of the other environment is refused in one line, as every command that reads gateway.toml refuses it
    open_store(absent / "inbox.sqlite3", "dev").close()
    assert main(["--env", "prod", "--state-dir", str(absent), "devices"]) == 2
    out, err = capsys.readouterr()
    assert out == "" and err == (f"agent-inbox: the store {absent / 'inbox.sqlite3'} is the dev gateway's, not the "
                                 "prod gateway's: give --env dev, or the prod gateway's own --state-dir\n")
    assert main(["--env", "dev", "--state-dir", str(absent), "devices"]) == 0
    assert capsys.readouterr() == ("", "")


def test_pair_and_revoke_close_the_store_they_open(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    opened = []

    def open_and_note(path, *names):  # amended for M29 of the whole-branch review: the opener names its environment
        opened.append(open_store(path, *names))
        return opened[-1]

    monkeypatch.setattr(cli, "open_store", open_and_note)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], FakeFactor(False))
    at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], FakeFactor(True, True), "y\n",
            browser(db, cfg))
    main(["--state-dir", str(tmp_path), "revoke", "ffffffffffff"])
    assert len(opened) == 3
    for store in opened:
        with pytest.raises(sqlite3.ProgrammingError):
            store.execute("SELECT 1")


@pytest.mark.skipif(not (Path(__file__).resolve().parents[1] / ".venv/bin/python").exists(),
                    reason="the wrapper runs the venv's interpreter")
def test_pair_end_to_end_through_a_pipe_with_the_device_in_another_process(tmp_path):
    """`agent-inbox pair` as the wrapper runs it, on the development gateway (whose factor is none), its output a pipe
    rather than a terminal, which Python buffers unless PYTHONUNBUFFERED says otherwise: the link shows before the
    wait, and the device's request, written by another process, is seen within a second or so."""
    db, cfg = setup(tmp_path, "dev")
    wrapper = Path(__file__).resolve().parents[1] / "bin" / "agent-inbox"
    argv = [str(wrapper), "--env", "dev", "--state-dir", str(tmp_path), "pair", "--name", "Mac Chrome"]
    env = {name: value for name, value in os.environ.items() if name != "PYTHONUNBUFFERED"}
    serving = serve_lock(StatePaths.of("dev", tmp_path))  # a gateway serves the state (amended for F17 of the review)
    with serving, subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   text=True, env=env) as process:
        watchdog = threading.Timer(20, process.kill)  # a link that never shows ends the run, not the suite
        watchdog.start()
        try:
            url = next(line.rstrip("\n") for line in process.stdout if line.startswith(cfg.origin + "/pair#"))
            request = web_body(url.partition("#")[2], origin=cfg.origin)
            accepted = begin_pairing(db, cfg, request, "pair:" + SIG, time.time())
            out, _ = process.communicate("y\n", timeout=20)
        finally:
            watchdog.cancel()
            if process.poll() is None:
                process.kill()
    shown = accepted["comparison_code"]
    assert process.returncode == 0
    assert out.endswith(f"Confirm on Mac Chrome (web, no roster key): {shown[:3]} {shown[3:]} matches? [y/N] "
                        f"paired {accepted['device_id']}\n")
    assert lookup_key(db, accepted["device_id"] + ".sig").state == "active"


# The notifier plan's Task 12 (C7.5, C7.7, C7.9): revoking the iPhone that `ha_iphone` names voids every unused nonce
# and drops what the queue holds, in the revoking transaction; no other device's revocation touches either.

def nonce_states(db):
    return {r["state"] for r in db.execute("SELECT state FROM ha_nonces")}


def test_revoking_the_iphone_voids_every_nonce_and_stops_the_notifier(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    ipad = enrol(ctx, 3)
    item = poll(ctx); run(ctx.notifier.step()); ctx.clock.t += 20; run(ctx.notifier.step())
    with txn(ctx.db):
        ctx.notifier.sender.enqueue(item["tag"], "item", ctx.clock.now(), level="passive")
        ctx.notifier.sender.enqueue("52594a91128aeb51", "summary", ctx.clock.now())
        ctx.notifier.sender.enqueue("52594a91128aeb51", "clear", ctx.clock.now())
    revoke_device(ctx.db, ipad, ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"unused"}   # no other device's
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 3
    revoke_device(ctx.db, ctx.cfg.ha.iphone, ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 0
    records = [json.loads(r["body"]) for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify' ORDER BY seq")]
    assert [(r["what"], r["result"]) for r in records] == [("item", "sent"), ("item", "dropped"), ("summary", "dropped"),
                                                           ("clear", "dropped")]     # each body dropped is a record
    n = len(posts)
    poll(ctx, item_id="qna:aaaaaaaaaaaa"); run(ctx.notifier.step()); ctx.clock.t += 30; run(ctx.notifier.step())
    assert len(posts) == n and ctx.notifier.health(ctx.clock.now())["state"] == "off"
    written = tables(ctx.db)
    revoke_device(ctx.db, ctx.cfg.ha.iphone, ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    assert tables(ctx.db) == written                                        # revoked already: nothing is written


def test_a_revocation_that_names_no_iphone_and_one_that_fails_touch_no_nonce_and_no_queue(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    iphone = ctx.cfg.ha.iphone
    poll(ctx); ha_due(ctx)
    with txn(ctx.db):
        ctx.notifier.sender.enqueue("52594a91128aeb51", "summary", ctx.clock.now())
    # the revocation and what it voids and drops are one transaction: a drop that fails leaves all as it was
    monkeypatch.setattr("agent_inbox.notify.sender.drop_queue", lambda *args: 1 / 0)
    with pytest.raises(ZeroDivisionError):
        revoke_device(ctx.db, iphone, ctx.clock.now(), ha_iphone=iphone)
    assert nonce_states(ctx.db) == {"unused"} and len(ctx.notifier.sender.queued()) == 1 and ctx.notifier.on()
    revoke_device(ctx.db, iphone, ctx.clock.now())              # with no configuration: none named
    assert nonce_states(ctx.db) == {"unused"} and len(ctx.notifier.sender.queued()) == 1 and not ctx.notifier.on()


def test_the_cli_revoke_passes_the_iphone(tmp_path, capsys):
    state = tmp_path / "cli"
    ctx, posts = ha_ctx(state)
    iphone, ipad = ctx.cfg.ha.iphone, enrol(ctx, 3)
    poll(ctx); ha_due(ctx)                                                  # a card, whose buttons hold nonces
    with (state / "gateway.toml").open("a") as toml:                        # the five keys, as gateway.toml has them
        toml.write(f'ha_host = "127.0.0.1"\nha_secret_sha256 = "{HA_SECRET_SHA256}"\nha_user_id = "devuser"\n'
                   f'ha_watch_id = "dev-watch"\nha_iphone = "{iphone}"\n')
    assert main(["--env", "dev", "--state-dir", str(state), "revoke", ipad]) == 0
    assert nonce_states(ctx.db) == {"unused"}                               # no other device's revocation
    assert main(["--env", "dev", "--state-dir", str(state), "revoke", iphone]) == 0
    assert nonce_states(ctx.db) == {"void"} and capsys.readouterr().out == f"revoked {ipad}\nrevoked {iphone}\n"


def test_revoke_says_what_pairs_offer_says_when_the_device_is_the_one_ha_iphone_names(tmp_path, capsys):
    # M3 of the notifications' whole-branch review: one act, revoking the notifier's device at the terminal, had two
    # answers, `pair`'s offer saying that Home Assistant's path is off and `revoke` saying nothing.
    ctx, posts = ha_ctx(tmp_path)
    iphone, ipad = ctx.cfg.ha.iphone, enrol(ctx, 3)
    with (tmp_path / "gateway.toml").open("a") as toml:                     # the five keys, as gateway.toml has them
        toml.write(f'ha_host = "127.0.0.1"\nha_secret_sha256 = "{HA_SECRET_SHA256}"\nha_user_id = "devuser"\n'
                   f'ha_watch_id = "dev-watch"\nha_iphone = "{iphone}"\n')
    capsys.readouterr()
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "revoke", ipad]) == 0
    assert capsys.readouterr() == (f"revoked {ipad}\n", "")                # any other device: the one line, on stdout
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "revoke", iphone]) == 0
    assert capsys.readouterr() == (f"revoked {iphone}\n", f"{iphone} was ha_iphone in gateway.toml: Home Assistant's "
                                   "notifications are off until that key names an active device\n")
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "revoke", "ffffffffffff"]) == 1
    assert capsys.readouterr() == ("", "no device ffffffffffff\n")
