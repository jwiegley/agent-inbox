# gateway/tests/test_pairing.py
import pytest
from agent_inbox.config import load_config
from agent_inbox.store import open_store
from agent_inbox.pairing import (pair_url, issue_pair_code, comparison_code, begin_pairing, confirm_pairing,
                                 approve_device, revoke_device, expire_pending, lookup_key)
from agent_inbox.vocab import GatewayError, pair_confirm_prompt
from tests.helpers import point_of, b64url
import hashlib, io, json, os, re, shutil, sqlite3, subprocess, sys, threading, time, types, urllib.parse
from pathlib import Path
from agent_inbox import cli
from agent_inbox.audit import verify_chain
from agent_inbox.cli import main
from agent_inbox.config import StatePaths
from agent_inbox.server import serve_lock
from agent_inbox.clock import FakeClock
from agent_inbox.pairing import (PAIR_CODE_TTL_S, PENDING_TTL_S, KeyRef, build_report, code_used_by, device_json,
                                 rekey_pending, roster)
from agent_inbox.sanitize import sanitize
from agent_inbox.store import events_after
from agent_inbox.tlsid import ensure_tls, leaf_pin
from agent_inbox.api.app import build_app
from agent_inbox.store import txn
from tests.helpers import HA_SECRET_SHA256, client_for, enrol, enrol_native, ha_ctx, ha_due, poll, run, signed


# Every store a test opens is closed when it ends (conftest's `stores_closed`; the whole-branch review's M64).
pytestmark = pytest.mark.usefixtures("stores_closed")


PIN = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
SIG, ROSTER = b64url(point_of(1)), b64url(point_of(2))
T0 = 1794090000.0

def setup(tmp_path, env="prod"):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    return open_store(tmp_path / "inbox.sqlite3"), load_config(env, state_dir=tmp_path)

def body(code, sig=SIG, roster=ROSTER, **kw):
    return {"code": code, "name": "iPhone", "platform": "ios", "model": "iPhone17,1", "os": "26.2",
            "key_storage": "secure-enclave", "sig_key": sig, "roster_key": roster,
            "build": {"commit": "dev", "profile_expires_at": None}, "rekey": None, **kw}

def code_of(e):
    return e.value.code

def test_vectors():
    assert SIG == "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"
    assert comparison_code("day6-mTEWr8OgGabwfPAjg", SIG, ROSTER, PIN) == "239620"

def test_pair_url(tmp_path):
    _, cfg = setup(tmp_path)
    assert pair_url(cfg, "day6-mTEWr8OgGabwfPAjg", PIN, 1794090300) == (
        "agentinbox://pair?v=1&env=prod&gw=hera&code=day6-mTEWr8OgGabwfPAjg"
        "&lan=192.168.1.20:7443&wg=10.6.0.1:7443&pin=" + PIN + "&exp=1794090300")

def test_first_device_pairs_after_the_terminal_confirms(tmp_path):
    db, cfg = setup(tmp_path)
    t = issue_pair_code(db, cfg, PIN, T0)
    r = begin_pairing(db, cfg, body(t.code), "pair:" + SIG, PIN, T0 + 10)
    assert (r["state"], r["awaiting"], r["gateway"], r["env"]) == ("pending", ["terminal"], "hera", "prod")
    assert r["comparison_code"] == comparison_code(t.code, SIG, ROSTER, PIN)
    assert lookup_key(db, r["device_id"] + ".sig").state == "pending"
    dev = confirm_pairing(db, r["device_id"], T0 + 20)
    assert (dev["state"], dev["awaiting"], dev["approved_by"]) == ("active", [], "terminal")
    assert lookup_key(db, r["device_id"] + ".roster").point == point_of(2)

def test_code_is_single_use_and_expires(tmp_path):
    db, cfg = setup(tmp_path)
    t = issue_pair_code(db, cfg, PIN, T0)
    begin_pairing(db, cfg, body(t.code), "pair:" + SIG, PIN, T0 + 10)
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, body(t.code, b64url(point_of(4)), b64url(point_of(5))), "pair:" + b64url(point_of(4)), PIN, T0 + 11)
    assert code_of(e) == "pair_code_invalid"
    late = issue_pair_code(db, cfg, PIN, T0)
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, body(late.code, b64url(point_of(4)), b64url(point_of(5))), "pair:" + b64url(point_of(4)), PIN, T0 + 301)
    assert code_of(e) == "pair_code_invalid"

@pytest.mark.parametrize("field,value,code", [("key_storage", "software", "software_key_refused"),
                                               ("platform", "simulator", "simulator_refused")])
def test_production_refuses_what_development_accepts(tmp_path, field, value, code):
    db, cfg = setup(tmp_path)
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code, **{field: value}), "pair:" + SIG, PIN, T0 + 1)
    assert code_of(e) == code
    (tmp_path / "dev").mkdir()
    db2, dev = setup(tmp_path / "dev", env="dev")
    assert begin_pairing(db2, dev, body(issue_pair_code(db2, dev, PIN, T0).code, **{field: value}),
                         "pair:" + SIG, PIN, T0 + 1)["state"] == "pending"

@pytest.mark.parametrize("env", ["prod", "dev"])
def test_a_mac_pairs_in_both_environments_with_its_enclave_keys(tmp_path, env):
    db, cfg = setup(tmp_path, env=env)
    t = issue_pair_code(db, cfg, PIN, T0)
    r = begin_pairing(db, cfg, body(t.code, platform="macos", model="Mac16,10", os="26.2", roster_guard="companion"),
                      "pair:" + SIG, PIN, T0 + 1)
    assert (r["state"], r["env"]) == ("pending", env)
    dev = confirm_pairing(db, r["device_id"], T0 + 2)
    assert (dev["platform"], dev["key_storage"], dev["roster_guard"], dev["state"]) == (
        "macos", "secure-enclave", "companion", "active")

def test_second_device_reuse_approval_and_revocation(tmp_path):
    db, cfg = setup(tmp_path)
    first = begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code), "pair:" + SIG, PIN, T0 + 1)["device_id"]
    confirm_pairing(db, first, T0 + 2)
    with pytest.raises(GatewayError) as e:
        begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code), "pair:" + SIG, PIN, T0 + 3)
    assert code_of(e) == "key_reused"
    s4, r5 = b64url(point_of(4)), b64url(point_of(5))
    second = begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code, s4, r5, name="iPad", platform="ipados"),
                           "pair:" + s4, PIN, T0 + 4)
    assert second["awaiting"] == ["terminal", "device"]
    assert confirm_pairing(db, second["device_id"], T0 + 5)["awaiting"] == ["device"]
    dev = approve_device(db, second["device_id"], first, T0 + 6)
    assert (dev["state"], dev["approved_by"]) == ("active", "device:" + first)
    with pytest.raises(GatewayError) as e:
        revoke_device(db, first, "device:" + first, T0 + 7)
    assert code_of(e) == "self_revoke"
    assert revoke_device(db, first, "terminal", T0 + 8)["state"] == "revoked"
    assert lookup_key(db, first + ".sig").state == "revoked"

def test_rekey_is_pending_until_the_terminal_confirms(tmp_path):
    db, cfg = setup(tmp_path)
    first = begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code), "pair:" + SIG, PIN, T0 + 1)["device_id"]
    confirm_pairing(db, first, T0 + 2)
    r6 = b64url(point_of(6))
    t = issue_pair_code(db, cfg, PIN, T0 + 3, rekey=first)
    r = begin_pairing(db, cfg, body(t.code, SIG, r6, rekey=first), first + ".sig", PIN, T0 + 4)
    assert (r["device_id"], r["state"], r["awaiting"]) == (first, "pending", ["terminal"])
    assert r["comparison_code"] == comparison_code(t.code, SIG, r6, PIN)
    # Amended for ruling S110-8 as the coordinator amended it (Task 10, P1): the rekey is pending, never the device,
    # which stays active with its old roster key until the terminal confirms the new one.
    assert lookup_key(db, first + ".sig").state == "active" and lookup_key(db, first + ".roster").point == point_of(2)
    assert rekey_pending(db, first)
    dev = confirm_pairing(db, first, T0 + 5)
    assert (dev["state"], dev["awaiting"]) == ("active", [])
    assert lookup_key(db, first + ".roster").point == point_of(6)

def test_pending_devices_expire(tmp_path):
    db, cfg = setup(tmp_path)
    begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code), "pair:" + SIG, PIN, T0)
    assert expire_pending(db, T0 + 600) == 0 and expire_pending(db, T0 + 601) == 1


# Beyond the brief's tests.

def sha(data):
    return hashlib.sha256(data).hexdigest()


def pair(db, cfg, keys=(1, 2), at=T0, **kw):
    """A new device's POST /v1/pair with the keys whose private scalars are `keys` (sig, roster), signed as the app
    signs it and carrying a code issued at `at`: C6.2's 202 body."""
    s, r = (b64url(point_of(scalar)) for scalar in keys)
    return begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, at).code, s, r, **kw), "pair:" + s, PIN, at)


def enrolled(db, cfg, keys=(1, 2), at=T0):
    """An active device: paired, confirmed at the terminal and, when it must be (C6.4), approved by the first active
    device. Returns its id."""
    approver = next((d["device_id"] for d in roster(db) if d["state"] == "active"), None)
    device_id = pair(db, cfg, keys, at)["device_id"]
    if confirm_pairing(db, device_id, at)["state"] == "pending":
        approve_device(db, device_id, approver, at)
    return device_id


def rekey(db, cfg, device_id, keys, at, keyid=None, **kw):
    """A rekey of `device_id` (C6.4): a rekey code for it, and a POST carrying the keys whose private scalars are
    `keys` (its sig key, then the new roster key), signed `<device>.sig` unless `keyid` says otherwise."""
    s, r = (b64url(point_of(scalar)) for scalar in keys)
    code = issue_pair_code(db, cfg, PIN, at, rekey=device_id).code
    return begin_pairing(db, cfg, body(code, s, r, rekey=device_id, **kw), keyid or device_id + ".sig", PIN, at)


def refusal(call, *args):
    """The refusal that `call(*args)` raises."""
    with pytest.raises(GatewayError) as e:
        call(*args)
    return e.value


def tables(db):
    """Every table that pairing writes, row by row."""
    return {name: [tuple(row) for row in db.execute(f"SELECT * FROM {name} ORDER BY rowid")]
            for name in ("devices", "enrolled_keys", "pair_codes", "events", "audit")}


def test_a_comparison_code_keeps_its_leading_zeros():
    # The first 8 bytes of this input's SHA-256 are 0x95edef99df797ac4, 10803554525290003140 as an integer.
    assert comparison_code("day6-mTEWr8OgGabwfPAfF", SIG, ROSTER, PIN) == "003140"


def test_a_code_is_random_lives_5_minutes_and_is_kept_only_as_its_hash(tmp_path):
    db, cfg = setup(tmp_path)
    assert (PAIR_CODE_TTL_S, PENDING_TTL_S) == (300, 600)
    t = issue_pair_code(db, cfg, PIN, T0)
    assert re.fullmatch(r"[A-Za-z0-9_-]{22}", t.code) and issue_pair_code(db, cfg, PIN, T0).code != t.code
    assert (t.url, t.expires_at, t.rekey) == (pair_url(cfg, t.code, PIN, 1794090300), T0 + 300, None)
    row = db.execute("SELECT * FROM pair_codes WHERE code_sha256 = ?", (sha(t.code.encode()),)).fetchone()
    assert (row["expires_at"], row["rekey"], row["used_at"], row["device_id"]) == (T0 + 300, None, None, None)
    late = issue_pair_code(db, cfg, PIN, T0 + 0.5, rekey="7c1e2b9a40d3")  # `exp` is a whole second, never later
    assert (late.rekey, late.expires_at, late.url.endswith("&exp=1794090300")) == ("7c1e2b9a40d3", T0 + 300.5, True)
    stored = b"".join(path.read_bytes() for path in tmp_path.glob("inbox.sqlite3*"))
    assert sha(t.code.encode()).encode() in stored
    assert t.code.encode() not in stored and late.code.encode() not in stored


def test_the_link_spells_any_gateway_name_and_port_as_a_url_must(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\nname = "hera & co"\nport = 7450\n')
    url = pair_url(load_config("dev", state_dir=tmp_path), "day6-mTEWr8OgGabwfPAjg", PIN, 1794090300)
    assert url == ("agentinbox://pair?v=1&env=dev&gw=hera%20%26%20co&code=day6-mTEWr8OgGabwfPAjg"
                   "&lan=192.168.1.20:7450&wg=10.6.0.1:7450&pin=" + PIN + "&exp=1794090300")
    assert urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)["gw"] == ["hera & co"]


def test_each_change_is_one_roster_event_then_one_audit_record(tmp_path):
    db, cfg = setup(tmp_path)
    first = begin_pairing(db, cfg, body(issue_pair_code(db, cfg, PIN, T0).code), "pair:" + SIG, PIN, T0)["device_id"]
    confirm_pairing(db, first, T0 + 1)
    second = pair(db, cfg, (4, 5), T0 + 2)["device_id"]
    confirm_pairing(db, second, T0 + 3)
    approve_device(db, second, first, T0 + 4)
    revoke_device(db, first, "device:" + second, T0 + 5)
    events = events_after(db, 0, 100)
    seen = [(e["type"], e["at"], e["data"]["device_id"], e["data"]["state"], e["data"]["awaiting"]) for e in events]
    assert seen == [
        ("roster", "2026-11-07T22:20:00.000Z", first, "pending", ["terminal"]),
        ("roster", "2026-11-07T22:20:01.000Z", first, "active", []),
        ("roster", "2026-11-07T22:20:02.000Z", second, "pending", ["terminal", "device"]),
        ("roster", "2026-11-07T22:20:03.000Z", second, "pending", ["device"]),
        ("roster", "2026-11-07T22:20:04.000Z", second, "active", []),
        ("roster", "2026-11-07T22:20:05.000Z", first, "revoked", [])]
    assert [e["data"] for e in events[-2:]] == roster(db)[::-1]
    records = [(row["op"], row["device_id"], json.loads(row["body"]))
               for row in db.execute("SELECT op, device_id, body FROM audit ORDER BY seq")]
    assert [(op, device) for op, device, _ in records] == [
        ("pair-begin", first), ("pair-confirm", first), ("pair-begin", second), ("pair-confirm", second),
        ("device-approve", second), ("device-revoke", first)]
    # The coordinator's ruling on Task 12 (P1): the record of a roster call's change names its verdict, `accepted`,
    # with the request's signature or without it. The terminal's confirmation is no roster call, and names none.
    assert records[0][2] == {"op": "pair-begin", "at": "2026-11-07T22:20:00.000Z", "seq": 1, "device_id": first,
                             "keyid": "pair:" + SIG, "rekey": None, "platform": "ios", "key_storage": "secure-enclave",
                             "roster_guard": "biometry",  # amended for work/mac: C6.5's roster_guard
                             "sig_key_sha256": sha(point_of(1)), "roster_key_sha256": sha(point_of(2)),
                             "verdict": "accepted"}
    assert [body for _, _, body in records[1:2] + records[3:]] == [
        {"op": "pair-confirm", "at": "2026-11-07T22:20:01.000Z", "seq": 2, "device_id": first, "by": "terminal",
         "state": "active"},
        {"op": "pair-confirm", "at": "2026-11-07T22:20:03.000Z", "seq": 4, "device_id": second, "by": "terminal",
         "state": "pending"},
        {"op": "device-approve", "at": "2026-11-07T22:20:04.000Z", "seq": 5, "device_id": second,
         "by": "device:" + first, "verdict": "accepted"},
        {"op": "device-revoke", "at": "2026-11-07T22:20:05.000Z", "seq": 6, "device_id": first,
         "by": "device:" + second, "verdict": "accepted"}]
    assert verify_chain(db) == (True, None, 6)


def test_the_roster_lists_every_device_in_c65s_shape_in_the_order_they_paired(tmp_path):
    db, cfg = setup(tmp_path)
    first = pair(db, cfg, (1, 2), T0)["device_id"]
    # amended for M2 and M47 of the whole-branch review (the coordinator's ruling): rekey_pending, last
    assert roster(db) == [{"device_id": first, "name": "iPhone", "platform": "ios", "key_storage": "secure-enclave",
                           "roster_guard": "biometry",  # amended for work/mac: C6.5's roster_guard
                           "state": "pending", "awaiting": ["terminal"], "paired_at": None, "revoked_at": None,
                           "approved_by": None, "sig_key_sha256": sha(point_of(1)),
                           "roster_key_sha256": sha(point_of(2)),
                           "build": {"commit": "dev", "profile_expires_at": None}, "rekey_pending": False}]
    confirm_pairing(db, first, T0 + 20)
    build = {"commit": "a" * 40, "profile_expires_at": "2026-11-14T22:20:00.000Z"}
    second = pair(db, cfg, (4, 5), T0 + 30, name="iPad", platform="ipados", build=build)["device_id"]
    revoke_device(db, first, "terminal", T0 + 40)
    devices = roster(db)
    assert [d["device_id"] for d in devices] == [first, second]
    # amended for M2 and M47 of the whole-branch review (the coordinator's ruling): C6.5's rekey_pending, last
    # amended for work/mac: C6.5's roster_guard
    assert list(devices[0]) == ["device_id", "name", "platform", "key_storage", "roster_guard", "state", "awaiting",
                                "paired_at", "revoked_at", "approved_by", "sig_key_sha256", "roster_key_sha256",
                                "build", "rekey_pending"]
    assert {k: devices[0][k] for k in ("state", "awaiting", "paired_at", "revoked_at", "approved_by")} == {
        "state": "revoked", "awaiting": [], "paired_at": "2026-11-07T22:20:20.000Z",
        "revoked_at": "2026-11-07T22:20:40.000Z", "approved_by": "terminal"}
    assert (devices[1]["name"], devices[1]["platform"], devices[1]["build"]) == ("iPad", "ipados", build)
    assert devices == [device_json(db, row) for row in db.execute("SELECT * FROM devices ORDER BY rowid")]


def test_a_new_device_awaits_a_device_only_while_one_is_active(tmp_path):
    db, cfg = setup(tmp_path)
    first = pair(db, cfg, (1, 2), T0)["device_id"]
    assert pair(db, cfg, (3, 4), T0)["awaiting"] == ["terminal"]  # the first is pending, not active
    confirm_pairing(db, first, T0)
    assert pair(db, cfg, (5, 6), T0)["awaiting"] == ["terminal", "device"]
    revoke_device(db, first, "terminal", T0)
    assert pair(db, cfg, (7, 8), T0)["awaiting"] == ["terminal"]


def test_a_code_is_spent_only_by_the_pairing_it_starts(tmp_path):
    db, cfg = setup(tmp_path)
    t = issue_pair_code(db, cfg, PIN, T0)
    request = body(t.code, key_storage="software")
    assert refusal(begin_pairing, db, cfg, request, "pair:" + SIG, PIN, T0 + 1).code == "software_key_refused"
    assert code_used_by(db, t.code) is None
    r = begin_pairing(db, cfg, body(t.code), "pair:" + SIG, PIN, T0 + 2)
    row = db.execute("SELECT used_at, device_id FROM pair_codes").fetchone()
    assert (row["used_at"], row["device_id"]) == (T0 + 2, r["device_id"])
    assert code_used_by(db, t.code) == (r["device_id"], r["comparison_code"])


def test_a_code_must_be_one_issued_unused_unexpired_and_for_this_kind_of_call(tmp_path):
    db, cfg = setup(tmp_path)
    first, second = enrolled(db, cfg, (1, 2)), enrolled(db, cfg, (4, 5))
    s6, r7 = b64url(point_of(6)), b64url(point_of(7))
    plain, for_first = issue_pair_code(db, cfg, PIN, T0), issue_pair_code(db, cfg, PIN, T0, rekey=first)

    def attempt(code, keyid="pair:" + s6, **kw):
        return refusal(begin_pairing, db, cfg, body(code, s6, r7, **kw), keyid, PIN, T0 + 10).code

    for code in ("AAAAAAAAAAAAAAAAAAAAAA", plain.code + "\n", plain.code[:-1], None, 7, [plain.code]):
        assert attempt(code) == "pair_code_invalid"
    assert attempt(for_first.code) == "pair_code_invalid"  # a rekey's code, to pair
    assert attempt(plain.code, keyid=first + ".sig", rekey=first) == "pair_code_invalid"  # a pairing's, to rekey
    assert attempt(for_first.code, keyid=second + ".sig", rekey=second) == "pair_code_invalid"  # another's rekey
    assert begin_pairing(db, cfg, body(plain.code, s6, r7), "pair:" + s6, PIN, T0 + 300)["state"] == "pending"


def test_the_checks_run_in_order_and_the_first_to_fail_refuses(tmp_path):
    db, cfg = setup(tmp_path)
    enrolled(db, cfg, (1, 2))
    s9 = b64url(point_of(9))
    request = body("AAAAAAAAAAAAAAAAAAAAAA", "not a key", b64url(point_of(10)), name=None,
                   key_storage="software", platform="simulator")
    assert refusal(begin_pairing, db, cfg, request, "pair:" + s9, PIN, T0).code == "malformed"
    for field, value, code in (("name", "iPhone", "pair_code_invalid"),
                               ("code", issue_pair_code(db, cfg, PIN, T0).code, "software_key_refused"),
                               ("key_storage", "secure-enclave", "simulator_refused"),
                               ("platform", "ios", "malformed_key"),
                               ("sig_key", SIG, "signature_invalid")):
        request[field] = value
        assert refusal(begin_pairing, db, cfg, request, "pair:" + s9, PIN, T0).code == code
    assert refusal(begin_pairing, db, cfg, request, "pair:" + SIG, PIN, T0).code == "key_reused"
    request["sig_key"] = s9
    assert begin_pairing(db, cfg, request, "pair:" + s9, PIN, T0)["state"] == "pending"


@pytest.mark.parametrize("change", [
    {"name": None}, {"name": 7}, {"name": ""}, {"name": " \t"}, {"name": "\u200b\u2066"}, {"platform": "android"},
    {"platform": None},
    {"key_storage": "keychain"}, {"key_storage": None}, {"build": "dev"},
    {"build": {"commit": 7, "profile_expires_at": None}}, {"build": {"commit": "abc123", "profile_expires_at": None}},
    {"build": {"profile_expires_at": None}}, {"build": {"commit": "dev", "profile_expires_at": "2026-11-14"}},
    {"build": {"commit": "dev", "profile_expires_at": 1794090000}},
    {"platform": "macOS"}, {"roster_guard": "watch"}, {"roster_guard": "Biometry"}, {"roster_guard": 1}],
    ids=["no name", "a number for a name", "an empty name", "a blank name", "a name of nothing visible",
         "an unknown platform",
         "no platform", "an unknown key storage", "no key storage", "a build that is not an object",
         "a number for a commit", "a short commit", "no commit", "a date for an expiry", "a number for an expiry",
         "a platform in the wrong case", "an unknown roster guard", "a roster guard in the wrong case",
         "a number for a roster guard"])
def test_a_body_out_of_c62s_shape_is_malformed(tmp_path, change):
    db, cfg = setup(tmp_path)
    request = {**body(issue_pair_code(db, cfg, PIN, T0).code), **change}
    assert refusal(begin_pairing, db, cfg, request, "pair:" + SIG, PIN, T0).code == "malformed"


def test_production_refuses_a_mac_with_software_keys(tmp_path):
    db, cfg = setup(tmp_path)
    request = body(issue_pair_code(db, cfg, PIN, T0).code, platform="macos", key_storage="software")
    assert refusal(begin_pairing, db, cfg, request, "pair:" + SIG, PIN, T0).code == "software_key_refused"


@pytest.mark.parametrize("given,kept", [(None, "biometry"), ("biometry", "biometry"), ("companion", "companion"),
                                        ("user-presence", "user-presence"), ("absent", "biometry")])
def test_the_roster_guard_is_kept_as_declared_and_none_reads_as_biometry(tmp_path, given, kept):
    db, cfg = setup(tmp_path)
    request = body(issue_pair_code(db, cfg, PIN, T0).code)
    if given == "absent":
        request.pop("roster_guard", None)
    else:
        request["roster_guard"] = given
    device_id = begin_pairing(db, cfg, request, "pair:" + SIG, PIN, T0 + 1)["device_id"]
    assert [d["roster_guard"] for d in roster(db) if d["device_id"] == device_id] == [kept]


def audit_bodies(db, op):
    return [json.loads(row[0]) for row in db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))]


def test_a_rekey_takes_its_roster_guard_with_its_key_once_the_terminal_confirms(tmp_path):
    db, cfg = setup(tmp_path)
    first = pair(db, cfg, (1, 2), T0, platform="macos", roster_guard="companion")["device_id"]
    assert audit_bodies(db, "pair-begin")[-1]["roster_guard"] == "companion"  # a Mac's declared guard is recorded
    confirm_pairing(db, first, T0 + 5)
    t = issue_pair_code(db, cfg, PIN, T0 + 10, rekey=first)
    begin_pairing(db, cfg, body(t.code, roster=b64url(point_of(3)), platform="macos", rekey=first,
                                roster_guard="user-presence"), first + ".sig", PIN, T0 + 11)
    assert audit_bodies(db, "pair-begin")[-1]["roster_guard"] == "user-presence"
    assert roster(db)[0]["roster_guard"] == "companion"
    confirm_pairing(db, first, T0 + 12)
    assert roster(db)[0]["roster_guard"] == "user-presence"
    assert audit_bodies(db, "pair-confirm")[-1]["roster_guard"] == "user-presence"


def test_a_dropped_or_overtaken_rekey_leaves_the_device_its_guard(tmp_path):
    db, cfg = setup(tmp_path)
    first = pair(db, cfg, (1, 2), T0, platform="macos", roster_guard="companion")["device_id"]
    confirm_pairing(db, first, T0 + 5)
    rekey(db, cfg, first, (1, 3), T0 + 11, platform="macos", roster_guard="user-presence")
    assert expire_pending(db, T0 + 11 + PENDING_TTL_S + 1) == 1  # dropped 10 minutes after its post
    assert roster(db)[0]["roster_guard"] == "companion" and not rekey_pending(db, first)
    at = T0 + 11 + PENDING_TTL_S + 10
    rekey(db, cfg, first, (1, 4), at, platform="macos", roster_guard="user-presence")
    rekey(db, cfg, first, (1, 5), at + 1, platform="macos", roster_guard="companion")  # overtakes the first
    confirm_pairing(db, first, at + 2)
    assert roster(db)[0]["roster_guard"] == "companion"
    assert lookup_key(db, first + ".roster").point == point_of(5)


def test_build_report_is_the_one_reading_of_c65s_build_for_pairing_and_the_sync():
    # The sync reads the query's build and profile_expires through it as the body's build, so a missing commit there,
    # the query's missing build, is malformed as here.
    build = {"commit": "a" * 40, "profile_expires_at": "2026-11-14T22:20:00.000Z"}
    assert build_report(None) is None and build_report({**build, "xcode": "27.2"}) == build
    assert build_report({"commit": "dev"}) == {"commit": "dev", "profile_expires_at": None}
    for bad in ("dev", [build], {"commit": None, "profile_expires_at": None}, {"commit": "DEV"}, {"commit": "A" * 40},
                {"commit": "a" * 39}, {"commit": "dev", "profile_expires_at": "2026-11-14"},
                {"commit": "dev", "profile_expires_at": 1794090000}):
        assert refusal(build_report, bad).code == "malformed"


def test_a_missing_key_reads_as_null_and_an_unknown_one_is_left_out(tmp_path):
    db, cfg = setup(tmp_path)
    request = body(issue_pair_code(db, cfg, PIN, T0).code)
    for key in ("build", "rekey", "model", "os"):
        del request[key]
    begin_pairing(db, cfg, {**request, "colour": "blue"}, "pair:" + SIG, PIN, T0)
    build = {"commit": "a" * 40, "profile_expires_at": "2026-11-14T22:20:00.000Z"}
    pair(db, cfg, (4, 5), T0, build={**build, "xcode": "27.2"})
    assert [d["build"] for d in roster(db)] == [None, build]
    assert refusal(begin_pairing, db, cfg, [request], "pair:" + SIG, PIN, T0).code == "malformed"


def test_a_device_name_is_kept_as_the_sanitizer_leaves_it(tmp_path):
    db, cfg = setup(tmp_path)
    raw = "John\u2019s\u202e iPhone\r\n\x1b[31m"
    pair(db, cfg, name=raw)
    assert roster(db)[0]["name"] == sanitize(raw) == "John\u2019s iPhone\n[31m"


def test_no_key_is_enrolled_twice_whatever_became_of_its_device(tmp_path):
    db, cfg = setup(tmp_path)
    pair(db, cfg, (1, 2), T0)
    for keys in ((2, 3), (3, 1), (4, 4)):  # a pending device's keys, in either role, and one key in both roles
        assert refusal(pair, db, cfg, keys, T0).code == "key_reused"
    assert expire_pending(db, T0 + 601) == 1 and refusal(pair, db, cfg, (1, 5), T0 + 601).code == "key_reused"
    revoked = enrolled(db, cfg, (6, 7), T0 + 601)
    revoke_device(db, revoked, "terminal", T0 + 602)
    assert refusal(pair, db, cfg, (8, 7), T0 + 602).code == "key_reused"
    active = enrolled(db, cfg, (8, 9), T0 + 602)
    for new in (8, 9, 7, 2):  # its own sig and roster keys, a revoked device's, a dropped device's
        assert refusal(rekey, db, cfg, active, (8, new), T0 + 603).code == "key_reused"


def test_a_rekey_changes_the_roster_key_alone_and_only_once_the_terminal_confirms(tmp_path):
    # Amended for ruling S110-8 as the coordinator amended it (Task 10, P1): until the terminal confirms, the device
    # is as it was, so no roster event; then its roster key alone changes, in one event.
    db, cfg = setup(tmp_path)
    first, second = enrolled(db, cfg, (1, 2), T0), enrolled(db, cfg, (4, 5), T0)
    before, seen = roster(db), len(events_after(db, 0, 100))
    rekey(db, cfg, first, (1, 6), T0 + 10, name="Another name", build=None)
    # Amended for M2 and M47 of the whole-branch review (the coordinator's ruling): the POST changes the device's
    # rekey_pending alone, which one roster event says; the rest of the device is as it was until the terminal confirms.
    waiting = {**before[0], "rekey_pending": True}
    assert roster(db) == [waiting, before[1]] and [e["data"] for e in events_after(db, seen, 100)] == [waiting]
    seen += 1
    assert [d["device_id"] for d in roster(db)] == [first, second]
    assert lookup_key(db, first + ".roster") == KeyRef(first, "roster", point_of(2), "active", [])
    assert refusal(pair, db, cfg, (7, 6), T0 + 11).code == "key_reused"  # the new key is enrolled from its POST
    after = confirm_pairing(db, first, T0 + 20)
    assert after == {**before[0], "roster_key_sha256": sha(point_of(6))} and roster(db) == [after, before[1]]
    assert [e["data"] for e in events_after(db, seen, 100)] == [after]
    assert lookup_key(db, first + ".roster") == KeyRef(first, "roster", point_of(6), "active", [])
    assert refusal(pair, db, cfg, (7, 2), T0 + 21).code == "key_reused"  # the key it replaced never returns


def test_an_unconfirmed_rekey_is_dropped_10_minutes_after_its_own_post(tmp_path):
    # Amended for ruling S110-8 as the coordinator amended it (Task 10, P1): only the rekey is dropped; the device
    # stays active with the roster key it had.
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2), T0)
    before = roster(db)
    rekey(db, cfg, first, (1, 3), T0 + 5000)
    assert expire_pending(db, T0 + 5600) == 0 and rekey_pending(db, first)
    assert expire_pending(db, T0 + 5601) == 1 and not rekey_pending(db, first) and roster(db) == before
    assert lookup_key(db, first + ".roster") == KeyRef(first, "roster", point_of(2), "active", [])
    assert refusal(confirm_pairing, db, first, T0 + 5602).code == "not_pending"
    assert refusal(pair, db, cfg, (4, 3), T0 + 5602).code == "key_reused"  # the dropped key never returns


# The coordinator's ruling on Task 10 (P1), which amends S110-8: a rekey never sets the device pending. It goes on
# signing with its sig key; its roster calls are refused roster_required while the rekey awaits the terminal, as its
# old roster key died with the Face ID enrolment; the pending rekey is its code's own pair_codes row.

def test_a_device_whose_rekey_is_pending_stays_active_but_makes_no_roster_call(store, tmp_path):
    cfg = configured(tmp_path)
    first, second = enrolled(store, cfg, (1, 2)), enrolled(store, cfg, (4, 5))
    waiting = pair(store, cfg, (6, 7))["device_id"]
    confirm_pairing(store, waiting, T0)  # it awaits an enrolled device's approval now
    code, r8 = issue_pair_code(store, cfg, PIN, T0 + 1, rekey=first).code, b64url(point_of(8))
    begin_pairing(store, cfg, body(code, SIG, r8, rekey=first), first + ".sig", PIN, T0 + 2)
    assert lookup_key(store, first + ".sig") == KeyRef(first, "sig", point_of(1), "active", [])  # its sync is accepted
    assert (rekey_pending(store, first), rekey_pending(store, second)) == (True, False)
    for call, *args in ((approve_device, store, waiting, first, T0 + 3),
                        (revoke_device, store, second, "device:" + first, T0 + 3)):
        assert refusal(call, *args).code == "roster_required"
    assert code_used_by(store, code) == (first, comparison_code(code, SIG, r8, PIN))
    confirm_pairing(store, first, T0 + 4)
    assert lookup_key(store, first + ".roster").point == point_of(8) and not rekey_pending(store, first)
    (record,) = store.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
    assert json.loads(record) == {"op": "pair-confirm", "at": "2026-11-07T22:20:04.000Z", "seq": 9, "device_id": first,
                                  "by": "terminal", "state": "active", "roster_key_sha256": sha(point_of(8)),
                                  "roster_guard": "biometry"}  # amended for work/mac: C6.5's roster_guard
    assert store.execute("SELECT 1 FROM pair_codes WHERE code_sha256 = ?", (sha(code.encode()),)).fetchone() is None
    assert approve_device(store, waiting, first, T0 + 5)["approved_by"] == "device:" + first  # roster calls again


def test_a_later_rekey_takes_the_place_of_one_still_pending(store, tmp_path):
    cfg = configured(tmp_path)
    first = enrolled(store, cfg, (1, 2))
    earlier, later = (issue_pair_code(store, cfg, PIN, T0, rekey=first).code for _ in range(2))
    begin_pairing(store, cfg, body(earlier, SIG, b64url(point_of(3)), rekey=first), first + ".sig", PIN, T0 + 1)
    shown = begin_pairing(store, cfg, body(later, SIG, b64url(point_of(4)), rekey=first), first + ".sig", PIN,
                          T0 + 2)["comparison_code"]
    assert (code_used_by(store, earlier), code_used_by(store, later)) == (None, (first, shown))
    confirm_pairing(store, first, T0 + 3)
    assert lookup_key(store, first + ".roster").point == point_of(4) and not rekey_pending(store, first)
    assert expire_pending(store, T0 + 1000) == 0  # nothing is left to drop
    assert refusal(rekey, store, cfg, first, (1, 3), T0 + 4).code == "key_reused"  # the earlier key never returns


def test_the_rekey_of_a_device_revoked_while_it_waited_is_never_confirmed(store, tmp_path):
    cfg = configured(tmp_path)
    first = enrolled(store, cfg, (1, 2))
    rekey(store, cfg, first, (1, 3), T0)
    revoke_device(store, first, "terminal", T0 + 1)
    assert refusal(confirm_pairing, store, first, T0 + 2).code == "not_pending"
    assert lookup_key(store, first + ".roster") == KeyRef(first, "roster", point_of(2), "revoked", [])


def test_a_rekey_is_for_an_active_device_alone(tmp_path):
    db, cfg = setup(tmp_path)
    device = pair(db, cfg, (1, 2), T0)["device_id"]
    e = refusal(rekey, db, cfg, device, (1, 3), T0)
    assert (e.code, e.args_) == ("device_pending", {"awaiting": ["terminal"]})
    confirm_pairing(db, device, T0)
    revoke_device(db, device, "terminal", T0)
    assert refusal(rekey, db, cfg, device, (1, 3), T0).code == "device_revoked"
    assert refusal(rekey, db, cfg, "ffffffffffff", (4, 5), T0).code == "unknown_key"


def test_the_signer_holds_the_sig_key_the_body_names(tmp_path):
    db, cfg = setup(tmp_path)
    first, second = enrolled(db, cfg, (1, 2)), enrolled(db, cfg, (4, 5))
    s6, r7 = b64url(point_of(6)), b64url(point_of(7))
    for keyid in ("pair:" + b64url(point_of(8)), first + ".sig", first + ".roster"):  # another new key, a device's
        request = body(issue_pair_code(db, cfg, PIN, T0).code, s6, r7)
        assert refusal(begin_pairing, db, cfg, request, keyid, PIN, T0).code == "signature_invalid"
    for keys, keyid in (((1, 6), "pair:" + SIG), ((1, 6), second + ".sig"), ((1, 6), first + ".roster"),
                        ((4, 6), None)):  # the last names the second device's sig key as the first's
        assert refusal(rekey, db, cfg, first, keys, T0, keyid).code == "signature_invalid"


def test_the_terminal_confirms_only_a_device_that_awaits_it(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2))
    second = pair(db, cfg, (4, 5))["device_id"]
    confirm_pairing(db, second, T0)
    third = enrolled(db, cfg, (6, 7))
    revoke_device(db, third, "terminal", T0)
    for device in (first, second, third, "ffffffffffff"):  # active, confirmed already, revoked, unknown
        assert refusal(confirm_pairing, db, device, T0).code == "not_pending"


def test_an_active_device_approves_a_device_the_terminal_has_confirmed(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2))
    gone = enrolled(db, cfg, (4, 5))
    revoke_device(db, gone, "terminal", T0)
    waiting = pair(db, cfg, (6, 7))["device_id"]
    assert refusal(approve_device, db, waiting, first, T0).code == "not_pending"  # the terminal comes first (C6.4)
    confirm_pairing(db, waiting, T0)
    for approver, code in ((waiting, "device_pending"), (gone, "device_revoked"), ("ffffffffffff", "unknown_key")):
        assert refusal(approve_device, db, waiting, approver, T0).code == code
    for device in (first, gone, "ffffffffffff"):
        assert refusal(approve_device, db, device, first, T0).code == "not_pending"
    assert approve_device(db, waiting, first, T0)["approved_by"] == "device:" + first


def test_revocation(tmp_path):
    db, cfg = setup(tmp_path)
    first, second = enrolled(db, cfg, (1, 2)), enrolled(db, cfg, (4, 5))
    waiting = pair(db, cfg, (6, 7))["device_id"]
    assert refusal(revoke_device, db, "ffffffffffff", "terminal", T0).code == "not_found"
    for by, code in (("device:" + waiting, "device_pending"), ("device:ffffffffffff", "unknown_key")):
        assert refusal(revoke_device, db, second, by, T0).code == code
    revoked = revoke_device(db, waiting, "device:" + second, T0 + 10)  # a pending device too
    assert (revoked["state"], revoked["awaiting"], revoked["revoked_at"]) == ("revoked", [], "2026-11-07T22:20:10.000Z")
    assert lookup_key(db, waiting + ".roster").state == "revoked"
    written = tables(db)
    assert revoke_device(db, waiting, "terminal", T0 + 20) == revoked and tables(db) == written  # again: no change
    revoke_device(db, second, "terminal", T0 + 30)
    assert refusal(revoke_device, db, first, "device:" + second, T0 + 40).code == "device_revoked"
    for by in ("hera", "Terminal", "device:", "device:ABCDEF012345", second):
        with pytest.raises(ValueError):
            revoke_device(db, first, by, T0)


def test_lookup_key_names_a_device_key_or_a_new_one(tmp_path):
    db, cfg = setup(tmp_path)
    device = pair(db, cfg, (1, 2))["device_id"]
    assert lookup_key(db, device + ".sig") == KeyRef(device, "sig", point_of(1), "pending", ["terminal"])
    assert lookup_key(db, device + ".roster") == KeyRef(device, "roster", point_of(2), "pending", ["terminal"])
    assert lookup_key(db, "pair:" + b64url(point_of(4))) == KeyRef(None, "pair", point_of(4), None, [])
    for keyid in ("", device, device + ".enc", "ABCDEF012345.sig", "ffffffffffff.sig", device + ".sig\n",
                  "x" + device + ".sig"):
        assert lookup_key(db, keyid) is None
    for keyid in ("pair:", "pair:" + SIG[:-1], "pair:" + "A" * 87):
        assert refusal(lookup_key, db, keyid).code == "malformed_key"


def test_expire_pending_drops_pending_devices_alone_10_minutes_after_their_post(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2), T0)
    revoked = pair(db, cfg, (3, 4), T0)["device_id"]
    revoke_device(db, revoked, "terminal", T0)
    confirmed = pair(db, cfg, (5, 6), T0 + 100)["device_id"]
    confirm_pairing(db, confirmed, T0 + 100)  # it awaits a device now
    pair(db, cfg, (7, 8), T0 + 200)
    assert [expire_pending(db, T0 + t) for t in (700, 701, 800, 801)] == [0, 1, 0, 1]
    assert [d["device_id"] for d in roster(db)] == [first, revoked]


def test_a_refusal_writes_nothing(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2))
    waiting = pair(db, cfg, (4, 5))["device_id"]
    codes = [issue_pair_code(db, cfg, PIN, T0).code for _ in range(2)]
    for_first = issue_pair_code(db, cfg, PIN, T0, rekey=first).code
    before = tables(db)
    for call, *args in (
            (begin_pairing, db, cfg, body(codes[0]), "pair:" + SIG, PIN, T0),
            (begin_pairing, db, cfg, body(codes[1], b64url(point_of(6)), b64url(point_of(7))), "pair:" + SIG, PIN, T0),
            (begin_pairing, db, cfg, body(for_first, SIG, ROSTER, rekey=first), first + ".sig", PIN, T0),
            (confirm_pairing, db, first, T0), (approve_device, db, waiting, first, T0),
            (revoke_device, db, first, "device:" + first, T0), (revoke_device, db, "ffffffffffff", "terminal", T0)):
        refusal(call, *args)
    assert tables(db) == before


def configured(tmp_path, env="prod"):
    """The configuration `setup` makes, for a test that takes its store from the `store` fixture."""
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    return load_config(env, state_dir=tmp_path)


def a_change_of_each_kind(db, cfg, op):
    """A call that makes one change §12.9 records, `op`, and the device it changes, the state having been readied."""
    if op == "pair-begin":
        code = issue_pair_code(db, cfg, PIN, T0).code
        return lambda: begin_pairing(db, cfg, body(code), "pair:" + SIG, PIN, T0)["device_id"]
    if op == "pair-confirm":
        device = pair(db, cfg, (1, 2))["device_id"]
        return lambda: confirm_pairing(db, device, T0)["device_id"]
    first = enrolled(db, cfg, (1, 2))
    if op == "device-approve":
        second = pair(db, cfg, (4, 5))["device_id"]
        confirm_pairing(db, second, T0)
        return lambda: approve_device(db, second, first, T0)["device_id"]
    return lambda: revoke_device(db, first, "terminal", T0)["device_id"]


@pytest.mark.parametrize("op,state", [("pair-begin", "pending"), ("pair-confirm", "active"),
                                      ("device-approve", "active"), ("device-revoke", "revoked")])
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
    assert events_after(store, 0, 100)[-1]["data"] == device_json(store, row)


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


def scanning_device(db, cfg, keys=(1, 2), rekey=None, keyid=None, **kw):
    """A device that scans the link `agent-inbox pair` printed and posts the keys whose private scalars are `keys`
    (C6.2), with `rekey` for a rekey (C6.4) and the body's other fields from `kw`. It keeps the 202 body it got as
    `accepted`."""
    def post(url, now):
        fields = {name: values[0] for name, values in urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).items()}
        s, r = (b64url(point_of(scalar)) for scalar in keys)
        post.accepted = begin_pairing(db, cfg, body(fields["code"], s, r, rekey=rekey, **kw), keyid or "pair:" + s,
                                      fields["pin"], now)
    return post


def at_hera(tmp_path, monkeypatch, capsys, argv, factor, typed="", device=None, device_at=0, slept=None,
            link="agentinbox://"):
    """Run `agent-inbox ARGV` on the state in `tmp_path`, with `factor` for hera's factor, `typed` (text, or a file to
    read it from) on stdin and a clock that stands at T0 and moves only while the command sleeps, each sleep noted in
    `slept`. At its first sleep from `T0 + device_at` on, `device(url, now)` scans the link printed so far: the first
    printed line that begins with `link`, the native link's scheme unless a test of the web mode gives its own.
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


@pytest.mark.parametrize("env", ["prod", "dev"])
def test_pair_shows_the_qr_code_then_the_link_and_confirms_after_the_factor_again(tmp_path, monkeypatch, capsys, env):
    db, cfg = setup(tmp_path, env)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR[%s]\\n" "$*"')
    factor, device = FakeFactor(True, True), scanning_device(db, cfg)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["--env", env, "pair", "--name", "iPhone"], factor,
                               "y\n", device)
    url = out.splitlines()[1]
    code = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)["code"][0]
    pin = leaf_pin(ensure_tls(cfg.tls_dir, (cfg.lan, cfg.wg), T0))
    shown = comparison_code(code, SIG, ROSTER, pin)
    assert url == pair_url(cfg, code, pin, 1794090300)
    assert out.splitlines() == [f"QR[-t ANSIUTF8 -o - {url}]", url,
                                f"Confirm on iPhone (ios, roster key: Face ID): {shown[:3]} {shown[3:]} matches? "
                                f"[y/N] paired {device.accepted['device_id']}"]
    assert (status, err, factor.reasons) == (0, "", ["Pair iPhone with the agent inbox"] * 2)
    assert (roster(db)[0]["state"], roster(db)[0]["approved_by"]) == ("active", "terminal")


@pytest.mark.parametrize("script", [None, 'printf "half a code"; exit 1'], ids=["absent", "failing"])
def test_pair_prints_the_link_on_its_own_line_whatever_qrencode_does(tmp_path, monkeypatch, capsys, script):
    db, cfg = setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, script)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPad"], FakeFactor(True, True),
                               "y\n", scanning_device(db, cfg))
    assert status == 0 and out.splitlines()[0].startswith("agentinbox://pair?v=1&env=prod&gw=hera&code=")
    assert "half a code" not in out and err == "qrencode could not draw the QR code: open the link on the device\n"


@pytest.mark.skipif(shutil.which("qrencode") is None, reason="needs qrencode, which hera has")
def test_pair_draws_the_qr_code_with_qrencode(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], FakeFactor(True, True),
                               "y\n", scanning_device(db, cfg))
    lines = out.splitlines()
    link = next(i for i, line in enumerate(lines) if line.startswith("agentinbox://"))
    assert (status, err) == (0, "") and link > 10 and all(line.startswith("\x1b[") for line in lines[:link])


# F17 of the whole-branch review (the coordinator's ruling): `pair` asks for nothing, and issues no code, while no
# gateway serves its state directory, whose request from the device reaches the store only through the gateway's
# listeners: it says so in one line, after the rekey's check and before the factor, rather than waiting out the code.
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
                           scanning_device(db, cfg))
    assert status == 0 and roster(db)[0]["state"] == "active"


@pytest.mark.parametrize("typed,answers", [("n\n", [True]), ("\n", [True]), ("", [True]), ("yes please\n", [True]),
                                           ("y\n", [True, False])],
                         ids=["n", "enter", "end of input", "something else", "y without the factor"])
def test_pair_leaves_the_device_pending_without_a_y_and_the_factor_again(tmp_path, monkeypatch, capsys, typed,
                                                                          answers):
    db, cfg = setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    factor, device = FakeFactor(*answers), scanning_device(db, cfg)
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
                           scanning_device(db, cfg), device_at=300)
    assert status == 0 and roster(db)[0]["state"] == "active"


def test_pair_prints_the_refusal_when_the_device_went_before_john_answered(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    device = scanning_device(db, cfg)

    class RevokedWhileJohnReads(io.StringIO):
        def readline(self, *args):
            revoke_device(db, device.accepted["device_id"], "terminal", T0)
            return "y\n"

    status, _, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone"], FakeFactor(True, True),
                             RevokedWhileJohnReads(), device)
    assert (status, err) == (1, "That device is not waiting for approval.\n")


def test_pair_rekey_registers_the_new_roster_key_once_the_terminal_confirms(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2))
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    device = scanning_device(db, cfg, (1, 6), rekey=first, keyid=first + ".sig")
    factor = FakeFactor(True, True)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone", "--rekey", first], factor,
                               "y\n", device)
    fields = urllib.parse.parse_qs(urllib.parse.urlsplit(out.splitlines()[1]).query)
    shown = comparison_code(fields["code"][0], SIG, b64url(point_of(6)), fields["pin"][0])
    assert (status, err) == (0, "") and out.endswith(f"{shown[:3]} {shown[3:]} matches? [y/N] paired {first}\n")
    assert lookup_key(db, first + ".roster") == KeyRef(first, "roster", point_of(6), "active", [])
    assert factor.reasons == ["Pair iPhone with the agent inbox"] * 2


def test_pair_names_the_device_and_a_rekeys_weaker_guard_before_john_confirms(tmp_path, monkeypatch, capsys):
    # The terminal confirms a pairing or a rekey that no other device approves: the prompt names the device as it named
    # itself, its platform and the guard its roster key takes, and the guard a rekey replaces when it changes it.
    db, cfg = setup(tmp_path)
    first = pair(db, cfg, (1, 2), T0, name="Mac\nConfirm", platform="macos", roster_guard="companion")["device_id"]
    confirm_pairing(db, first, T0 + 1)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    device = scanning_device(db, cfg, (1, 6), rekey=first, keyid=first + ".sig", platform="macos",
                             roster_guard="user-presence", name="Mac")
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "Mac", "--rekey", first],
                               FakeFactor(True, True), "y\n", device)
    assert (status, err) == (0, "")
    assert "Confirm on Mac Confirm (macos, roster key: login password, was Apple Watch): " in out
    assert roster(db)[0]["roster_guard"] == "user-presence"


def test_the_prompts_guard_words():
    assert pair_confirm_prompt("239620", "iPhone", "ios", "biometry") == (
        "Confirm on iPhone (ios, roster key: Face ID): 239 620 matches? [y/N] ")
    assert pair_confirm_prompt("239620", "hera", "macos", "biometry", "biometry") == (
        "Confirm on hera (macos, roster key: Touch ID): 239 620 matches? [y/N] ")
    assert pair_confirm_prompt("239620", "hera", "macos", "companion", "biometry") == (
        "Confirm on hera (macos, roster key: Apple Watch, was Touch ID): 239 620 matches? [y/N] ")


@pytest.mark.parametrize("which", ["unknown", "pending", "revoked"])
def test_pair_rekey_refuses_a_device_not_active_before_asking_the_factor(tmp_path, monkeypatch, capsys, which):
    db, cfg = setup(tmp_path)
    pending = pair(db, cfg, (1, 2))["device_id"]
    revoked = pair(db, cfg, (3, 4))["device_id"]
    revoke_device(db, revoked, "terminal", T0)
    device_id = {"unknown": "ffffffffffff", "pending": pending, "revoked": revoked}[which]
    factor, codes = FakeFactor(), tables(db)["pair_codes"]
    assert at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPhone", "--rekey", device_id], factor) == (
        1, "", f"no active device {device_id} to rekey\n")
    assert factor.reasons == [] and tables(db)["pair_codes"] == codes


@pytest.mark.parametrize("typed,answers,why", [("n\n", [True], "not confirmed"),
                                               ("y\n", [True, False], "hera's factor was not given")],
                         ids=["n", "y without the factor"])
def test_pair_rekey_runs_again_once_an_unconfirmed_rekey_is_dropped(store, tmp_path, monkeypatch, capsys, typed,
                                                                     answers, why):
    # The coordinator's ruling on Task 10 (P1): an unconfirmed rekey leaves the device active with its old roster key,
    # and `agent-inbox pair --rekey` may be run again.
    cfg = configured(tmp_path)
    first = enrolled(store, cfg, (1, 2))
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    argv = ["pair", "--name", "iPhone", "--rekey", first]
    status, _, err = at_hera(tmp_path, monkeypatch, capsys, argv, FakeFactor(*answers), typed,
                             scanning_device(store, cfg, (1, 6), rekey=first, keyid=first + ".sig"))
    assert (status, err) == (1, f"{why}: {first} keeps its old roster key\n")
    assert lookup_key(store, first + ".roster") == KeyRef(first, "roster", point_of(2), "active", [])
    assert rekey_pending(store, first) and expire_pending(store, T0 + PENDING_TTL_S + 1) == 1
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, argv, FakeFactor(True, True), "y\n",
                               scanning_device(store, cfg, (1, 7), rekey=first, keyid=first + ".sig"))
    assert (status, err, out.endswith(f"[y/N] paired {first}\n")) == (0, "", True)
    assert lookup_key(store, first + ".roster") == KeyRef(first, "roster", point_of(7), "active", [])


def test_pair_leaves_a_second_device_to_an_enrolled_devices_approval(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    enrolled(db, cfg, (1, 2))
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR\\n"')
    device = scanning_device(db, cfg, (4, 5))
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "iPad"], FakeFactor(True, True),
                               "y\n", device)
    second = device.accepted["device_id"]
    # amended for F17 of the whole-branch review: the line gives the approval's window, C6.4's 10 minutes
    assert (status, err) == (0, "") and out.endswith(f"[y/N] confirmed {second}: approve it from an enrolled device "
                                                     "within 10 minutes of its request\n")
    assert lookup_key(db, second + ".sig").awaiting == ["device"]


def test_revoke_at_hera_takes_no_factor(tmp_path, monkeypatch, capsys):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2))
    monkeypatch.setattr(cli, "factor_for", lambda cfg: pytest.fail("revoke asked for hera's factor"))
    assert main(["--state-dir", str(tmp_path), "revoke", first]) == 0
    assert capsys.readouterr() == (f"revoked {first}\n", "")
    # The coordinator's ruling on Task 12 (P1): the terminal's revocation names its verdict, `accepted`, as a
    # device's does, and keeps no signature, having none. Its `at` is the terminal's clock.
    (record,) = db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
    assert ({name: value for name, value in json.loads(record).items() if name != "at"},
            lookup_key(db, first + ".sig").state) == (
        {"op": "device-revoke", "seq": 3, "device_id": first, "by": "terminal", "verdict": "accepted"}, "revoked")
    assert main(["--state-dir", str(tmp_path), "revoke", "ffffffffffff"]) == 1
    assert capsys.readouterr() == ("", "no device ffffffffffff\n")


def test_devices_lists_the_roster_and_writes_nothing(tmp_path, monkeypatch, capsys):
    # rulings-2c.md, 12: `ha_iphone` names a device by its id, which only `agent-inbox pair` printed until now.
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2))
    second = pair(db, cfg, (4, 5), name="iPad of John")["device_id"]  # confirmed by nobody: pending
    monkeypatch.setattr(cli, "factor_for", lambda cfg: pytest.fail("devices asked for hera's factor"))
    before = tables(db)  # the audit's records among them
    assert main(["--state-dir", str(tmp_path), "devices"]) == 0
    out, err = capsys.readouterr()
    assert (out.splitlines(), err) == ([f"{first}  active  ios  iPhone", f"{second}  pending  ios  iPad of John"], "")
    assert tables(db) == before
    assert main(["--state-dir", str(tmp_path), "revoke", first]) == 0 and capsys.readouterr()
    assert main(["--state-dir", str(tmp_path), "devices"]) == 0
    assert capsys.readouterr().out.splitlines()[0] == f"{first}  revoked  ios  iPhone"  # it keeps its line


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
    device = pair(db, cfg, name="John’s\tiPad\r\nmini ", platform="ipados")["device_id"]
    assert main(["--state-dir", str(tmp_path), "devices"]) == 0
    assert capsys.readouterr() == (f"{device}  pending  ipados  John’s iPad mini\n", "")
    assert len(opened) == 2
    for store in opened:  # each run closes the store it opened
        with pytest.raises(sqlite3.ProgrammingError):
            store.execute("SELECT 1")


def test_devices_reads_no_gateway_toml_and_so_runs_whatever_the_notifiers_keys_hold(tmp_path, capsys):
    # M1 of the notifier's whole-branch review, as ruled: John runs `devices` to find the id that `ha_iphone` takes,
    # so it must run while the keys he already knows are written and that one is not. It takes the state directory
    # alone, as the kill switch's commands do.
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2))
    base = 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n'
    four = f'ha_host = "192.168.1.21"\nha_secret_sha256 = "{HA_SECRET_SHA256}"\nha_user_id = "u"\nha_watch_id = ""\n'
    before = tables(db)
    for text in (base + four, base + four + 'ha_iphone = "the id to find"\n', base + "ha_webhook_http = true\n",
                 "neither TOML [ nor", None):
        if text is None:
            (tmp_path / "gateway.toml").unlink()
        else:
            (tmp_path / "gateway.toml").write_text(text)
        assert main(["--state-dir", str(tmp_path), "devices"]) == 0, text
        assert capsys.readouterr() == (f"{first}  active  ios  iPhone\n", "")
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
            scanning_device(db, cfg))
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
    argv = [str(wrapper), "--env", "dev", "--state-dir", str(tmp_path), "pair", "--name", "Simulator"]
    env = {name: value for name, value in os.environ.items() if name != "PYTHONUNBUFFERED"}
    serving = serve_lock(StatePaths.of("dev", tmp_path))  # a gateway serves the state (amended for F17 of the review)
    with serving, subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   text=True, env=env) as process:
        watchdog = threading.Timer(20, process.kill)  # a link that never shows ends the run, not the suite
        watchdog.start()
        try:
            url = next(line.rstrip("\n") for line in process.stdout if line.startswith("agentinbox://"))
            fields = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).items()}
            request = body(fields["code"], name="Simulator", platform="simulator", key_storage="software")
            accepted = begin_pairing(db, cfg, request, "pair:" + SIG, fields["pin"], time.time())
            out, _ = process.communicate("y\n", timeout=20)
        finally:
            watchdog.cancel()
            if process.poll() is None:
                process.kill()
    shown = accepted["comparison_code"]
    assert process.returncode == 0
    assert out.endswith(f"Confirm on Simulator (simulator, roster key: Face ID): {shown[:3]} {shown[3:]} matches? [y/N] "
                        f"paired {accepted['device_id']}\n")
    assert lookup_key(db, accepted["device_id"] + ".sig").state == "active"



# M2 and M47 of the whole-branch review (the coordinator's ruling): the Device is built in one place, with C6.5's
# rekey_pending, for every roster event, the roster, sync's roster and the approve and revoke responses; and a rekey's
# POST and its drop 10 minutes later, which change only rekey_pending, are each a roster event, as its confirmation is.

def test_a_rekey_is_a_roster_event_at_its_post_its_confirmation_and_its_drop(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2), T0)
    def last_event():
        return events_after(db, 0, 1000)[-1]["data"]
    rekey(db, cfg, first, (1, 3), T0 + 10)
    assert (last_event()["rekey_pending"], last_event()["roster_key_sha256"]) == (True, sha(point_of(2)))
    confirmed = confirm_pairing(db, first, T0 + 20)
    assert last_event() == confirmed and (confirmed["rekey_pending"], confirmed["roster_key_sha256"]) == (
        False, sha(point_of(3)))
    rekey(db, cfg, first, (1, 4), T0 + 30)
    assert last_event()["rekey_pending"] is True
    seen = len(events_after(db, 0, 1000))
    assert expire_pending(db, T0 + 30 + PENDING_TTL_S + 1) == 1
    (dropped,) = [event["data"] for event in events_after(db, seen, 1000)]
    assert dropped == {**confirmed, "rekey_pending": False} and roster(db) == [dropped]


def test_the_approve_and_revoke_responses_carry_rekey_pending(tmp_path):
    db, cfg = setup(tmp_path)
    first = enrolled(db, cfg, (1, 2), T0)
    second = pair(db, cfg, (4, 5), T0)["device_id"]
    confirm_pairing(db, second, T0)
    approved = approve_device(db, second, first, T0 + 1)
    assert approved["rekey_pending"] is False and approved == roster(db)[1]
    rekey(db, cfg, second, (4, 6), T0 + 2)
    revoked = revoke_device(db, second, f"device:{first}", T0 + 3)
    assert (revoked["state"], revoked["rekey_pending"]) == ("revoked", True)
    assert revoke_device(db, second, "terminal", T0 + 4) == revoked  # revoked already: returned as it is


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
    revoke_device(ctx.db, ipad, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"unused"}   # no other device's
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 3
    revoke_device(ctx.db, ctx.cfg.ha.iphone, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 0
    records = [json.loads(r["body"]) for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify' ORDER BY seq")]
    assert [(r["what"], r["result"]) for r in records] == [("item", "sent"), ("item", "dropped"), ("summary", "dropped"),
                                                           ("clear", "dropped")]     # each body dropped is a record
    n = len(posts)
    poll(ctx, item_id="qna:aaaaaaaaaaaa"); run(ctx.notifier.step()); ctx.clock.t += 30; run(ctx.notifier.step())
    assert len(posts) == n and ctx.notifier.health(ctx.clock.now())["state"] == "off"
    written = tables(ctx.db)
    revoke_device(ctx.db, ctx.cfg.ha.iphone, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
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
        revoke_device(ctx.db, iphone, "terminal", ctx.clock.now(), ha_iphone=iphone)
    assert nonce_states(ctx.db) == {"unused"} and len(ctx.notifier.sender.queued()) == 1 and ctx.notifier.on()
    revoke_device(ctx.db, iphone, "terminal", ctx.clock.now())              # with no configuration: none named
    assert nonce_states(ctx.db) == {"unused"} and len(ctx.notifier.sender.queued()) == 1 and not ctx.notifier.on()


def test_the_api_and_the_cli_revoke_pass_the_iphone(tmp_path, capsys):
    ctx, posts = ha_ctx(tmp_path / "api", listen="addresses")
    iphone, ipad = ctx.cfg.ha.iphone, enrol_native(ctx, 3, 4)
    poll(ctx); ha_due(ctx)                                                  # a card, whose buttons hold nonces
    assert nonce_states(ctx.db) == {"unused"}

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/devices/{iphone}/revoke", keyid=ipad + ".roster", scalar=4,
                             created=int(ctx.clock.now()), body=b'{"confirmed": true}')
            assert (r.status, (await r.json())["device"]["state"]) == (200, "revoked")
    run(go())
    assert nonce_states(ctx.db) == {"void"}

    state = tmp_path / "cli"
    ctx, posts = ha_ctx(state)
    iphone, ipad = ctx.cfg.ha.iphone, enrol(ctx, 3)
    poll(ctx); ha_due(ctx)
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
