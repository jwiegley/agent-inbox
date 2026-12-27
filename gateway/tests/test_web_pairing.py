import hashlib
import json

import pytest

from agent_inbox import ids
from agent_inbox.api.app import build_app
from agent_inbox.canonical import sha256_hex
from agent_inbox.clock import ts
from agent_inbox.config import load_config
from agent_inbox.pairing import (awaiting_terminal, begin_pairing, build_report, comparison_code_v2, confirm_pairing,
                                 issue_pair_code, lookup_key, pair_urls, roster)
from agent_inbox.store import open_store
from agent_inbox.vocab import GatewayError, pair_confirm_prompt
from tests.helpers import (BUNDLE_ID, CTX_NOW, HA_SECRET_SHA256, WEB_ORIGIN, with_config, b64url, client_for,
                           enrol_web, make_ctx, point_of, run, signed)
from tests.test_pairing import SIG, T0, FakeFactor, at_hera, browser, qrencode_on_path, web_body

# Every store this module opens by its own `open_store` is closed when the test ends (conftest's `stores_closed`).
pytestmark = pytest.mark.usefixtures("stores_closed")

CODE = "day6-mTEWr8OgGabwfPAjg"            # C12's, P1's and P2's
STAGING = "https://inbox-dev.hera.lan"
NOW = int(CTX_NOW)


def staged(tmp_path):
    """A development context fronted by staging: its two origins, staging's first."""
    return with_config(make_ctx(tmp_path, "dev"), origin=STAGING, origins=(STAGING, "http://127.0.0.1:7444"))


def test_vector_p2_is_the_comparison_code_of_a_web_pairing():
    assert comparison_code_v2(CODE, SIG, "https://inbox.hera.lan") == "648943"
    text = f"agent-inbox pair v2\n{CODE}\n{SIG}\nhttps://inbox.hera.lan"
    assert len(text.encode()) == 153 and hashlib.sha256(text.encode()).hexdigest() == (
        "d3c0152d27db812f9af38b6a4a565ee01e6f4333970f21d0f0b954d6ea3ddd2a")
    # P2 as it stood until 2026-11-18, under the origin that production then had: C12 keeps its code beside the
    # vector, for an implementation that still holds it.
    assert comparison_code_v2(CODE, SIG, "https://inbox.vulcan.lan") == "170315"


def test_the_comparison_code_binds_the_origin_the_key_and_the_code():                       # Review Focus 4
    assert comparison_code_v2(CODE, SIG, STAGING) == "996768"
    assert comparison_code_v2(CODE, SIG, "http://127.0.0.1:7444") == "734394"
    assert comparison_code_v2(CODE, SIG, "https://evil.example") == "352013"
    assert comparison_code_v2(CODE, SIG, "https://inbox.hera.lan/") == "028755"             # no text is trimmed
    assert comparison_code_v2(CODE, b64url(point_of(4)), "https://inbox.hera.lan") == "637086"
    assert comparison_code_v2("A" * 22, SIG, "https://inbox.hera.lan") == "659989"


def test_the_web_link_is_the_origin_then_pair_with_the_code_in_the_fragment(tmp_path):
    prod = make_ctx(tmp_path / "prod")
    assert pair_urls(prod.cfg, CODE) == (f"https://inbox.hera.lan/pair#{CODE}",)
    dev = staged(tmp_path / "dev")
    assert pair_urls(dev.cfg, CODE) == (f"{STAGING}/pair#{CODE}", f"http://127.0.0.1:7444/pair#{CODE}")


def test_a_code_keeps_the_terminals_name_and_its_ticket_every_link(tmp_path):
    ctx = staged(tmp_path / "dev")
    ticket = issue_pair_code(ctx.db, ctx.cfg, T0, name="Phone Safari")
    assert ticket.urls == pair_urls(ctx.cfg, ticket.code)
    assert ctx.db.execute("SELECT name FROM pair_codes").fetchone()["name"] == "Phone Safari"
    unnamed = make_ctx(tmp_path / "unnamed")
    issue_pair_code(unnamed.db, unnamed.cfg, T0)
    assert unnamed.db.execute("SELECT name FROM pair_codes").fetchone()["name"] is None


def code_for(ctx, name="Phone Safari"):
    return issue_pair_code(ctx.db, ctx.cfg, T0, name=name).code


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


def test_a_browser_pairs_as_a_web_device_named_at_the_terminal_and_awaits_the_terminal_alone(tmp_path):
    ctx = make_ctx(tmp_path)
    first = enrol_web(ctx, 1, "Mac Chrome")                       # an active device is there: the next awaits no device
    code, key = code_for(ctx), b64url(point_of(4))
    r = begin_pairing(ctx.db, ctx.cfg, web_body(code, key), "pair:" + key, T0 + 10)
    assert (r["state"], r["awaiting"], r["gateway"], r["env"]) == ("pending", ["terminal"], "hera", "prod")
    assert r["comparison_code"] == comparison_code_v2(code, key, WEB_ORIGIN)
    assert awaiting_terminal(ctx.db, r["device_id"]) == "Phone Safari"
    assert confirm_pairing(ctx.db, r["device_id"], T0 + 20) == {
        "device_id": r["device_id"], "name": "Phone Safari", "platform": "web", "key_storage": "webcrypto",
        "roster_guard": "none", "state": "active", "awaiting": [], "paired_at": ts(T0 + 20), "revoked_at": None,
        "approved_by": "terminal", "sig_key_sha256": sha256_hex(point_of(4)), "roster_key_sha256": None,
        "build": None, "rekey_pending": False}
    assert lookup_key(ctx.db, r["device_id"] + ".sig").state == "active"
    assert lookup_key(ctx.db, r["device_id"] + ".roster") is None and lookup_key(ctx.db, first + ".roster") is None
    assert ctx.db.execute("SELECT COUNT(*) FROM enrolled_keys").fetchone()[0] == 2    # one key a device


@pytest.mark.parametrize("change", [
    {"name": "Phone"}, {"roster_key": b64url(point_of(2))}, {"key_storage": "software"},
    {"key_storage": "secure-enclave"}, {"roster_guard": "biometry"}, {"roster_guard": None}, {"rekey": "7c1e2b9a40d3"},
    {"build": {"commit": "dev", "profile_expires_at": None}},
    {"build": {"commit": "a" * 40, "profile_expires_at": None}},
    {"origin": None}, {"origin": 7}, {"origin": "https://evil.example"}, {"origin": WEB_ORIGIN + "/"},
    {"origin": "http://127.0.0.1:7443"}, {"origin": WEB_ORIGIN.upper()}])
def test_a_web_body_that_carries_anything_of_a_native_device_or_another_origin_is_malformed(tmp_path, change):
    # Review Focus 3
    ctx = make_ctx(tmp_path)
    code = code_for(ctx)
    with pytest.raises(GatewayError) as refusal:
        begin_pairing(ctx.db, ctx.cfg, web_body(code, **change), "pair:" + SIG, T0 + 10)
    assert refusal.value.code == "malformed" and roster(ctx.db) == []
    begin_pairing(ctx.db, ctx.cfg, web_body(code), "pair:" + SIG, T0 + 11)      # the refusal spent no code


def native_body(code, **kw):
    """C6.2's body as the retired native app posted it."""
    return {"code": code, "name": "iPhone", "platform": "ios", "model": "iPhone17,1", "os": "26.2",
            "key_storage": "secure-enclave", "sig_key": SIG, "roster_key": b64url(point_of(2)),
            "build": {"commit": "dev", "profile_expires_at": None}, "rekey": None, **kw}


@pytest.mark.parametrize("platform", ["ios", "ipados", "macos", "simulator"])
def test_the_loopback_mode_takes_no_native_device(tmp_path, platform):                       # Review Focus 3
    ctx = make_ctx(tmp_path, "dev")
    with pytest.raises(GatewayError) as refusal:
        begin_pairing(ctx.db, ctx.cfg, native_body(code_for(ctx), platform=platform, key_storage="software"),
                      "pair:" + SIG, T0 + 10)
    assert refusal.value.code == "malformed" and roster(ctx.db) == []


def test_the_development_gateway_takes_a_pairing_by_either_of_its_origins_and_each_shows_its_own_code(tmp_path):
    # Review Focus 4
    ctx = staged(tmp_path)
    for scalar, origin in ((1, STAGING), (4, "http://127.0.0.1:7444")):
        code, key = code_for(ctx, "pw-0"), b64url(point_of(scalar))
        r = begin_pairing(ctx.db, ctx.cfg, web_body(code, key, origin), "pair:" + key, T0 + 10)
        assert r["comparison_code"] == comparison_code_v2(code, key, origin)   # each origin's own (Task 9's vectors)
    assert [device["state"] for device in roster(ctx.db)] == ["pending", "pending"]


def test_the_checks_of_a_web_pairing_in_their_order(tmp_path):
    ctx = make_ctx(tmp_path)
    def code_of(body, keyid="pair:" + SIG, at=T0 + 10):
        with pytest.raises(GatewayError) as refusal:
            begin_pairing(ctx.db, ctx.cfg, body, keyid, at)
        return refusal.value.code
    unnamed = issue_pair_code(ctx.db, ctx.cfg, T0).code                 # a code issued with no name
    assert code_of(web_body(unnamed)) == "pair_code_invalid"
    assert code_of(web_body("A" * 22)) == "pair_code_invalid"
    assert code_of(web_body(code_for(ctx)), at=T0 + 301) == "pair_code_invalid"
    assert code_of(web_body(code_for(ctx), "A" * 87)) == "malformed_key"
    assert code_of(web_body(code_for(ctx)), "pair:" + b64url(point_of(4))) == "signature_invalid"
    enrol_web(ctx, 1)
    assert code_of(web_body(code_for(ctx))) == "key_reused"                   # scalar 1's key is a device's already


def test_a_code_whose_name_keeps_nothing_visible_pairs_no_browser_and_a_name_is_kept_as_sanitize_leaves_it(tmp_path):
    # the implementer's, beside the brief's: a blank name is no name
    ctx = make_ctx(tmp_path)
    for blank in ("", "  ", "\x1b"):
        with pytest.raises(GatewayError) as refusal:
            begin_pairing(ctx.db, ctx.cfg, web_body(code_for(ctx, blank)), "pair:" + SIG, T0 + 10)
        assert refusal.value.code == "pair_code_invalid" and roster(ctx.db) == []
    r = begin_pairing(ctx.db, ctx.cfg, web_body(code_for(ctx, "Phone\x07 Safari")), "pair:" + SIG, T0 + 10)
    assert awaiting_terminal(ctx.db, r["device_id"]) == "Phone Safari"


def test_a_device_refused_by_the_breaker_is_told_of_the_terminals_reset(tmp_path):
    web_line = "Answers paused: too many in a short time. Reset it at hera's terminal: agent-inbox breaker reset."
    async def refresh(ctx, device):
        for _ in range(3):
            ctx.switches.note_ha_refusal(ctx.clock.now())
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/stewards/nix-steward/digest", keyid=device + ".sig", scalar=1, created=NOW,
                             body=json.dumps({"hold_ms": 3000}).encode())
            return r.status, (await r.json())["error"]
    ctx = make_ctx(tmp_path / "web")
    assert run(refresh(ctx, enrol_web(ctx))) == (503, {"code": "breaker_tripped", "reason": web_line, "args": {},
                                                       "retry_after_s": None})


def test_the_terminals_question_for_a_web_device_names_no_roster_key():
    assert pair_confirm_prompt("239620", "Phone  Safari") == (
        "Confirm on Phone Safari (web, no roster key): 239 620 matches? [y/N] ")


def test_a_web_devices_build_is_its_bundles_id_alone():
    report = {"commit": BUNDLE_ID, "profile_expires_at": None}
    assert build_report(report) == report and build_report(None) is None
    for bad in ({"commit": "dev"}, {"commit": "a" * 40}, {"commit": BUNDLE_ID.upper()}, {"commit": BUNDLE_ID + "0"},
                {"commit": BUNDLE_ID, "profile_expires_at": "2027-01-01T00:00:00.000Z"}, BUNDLE_ID):
        with pytest.raises(GatewayError):
            build_report(bad)


def test_a_browser_pairs_over_http_and_syncs_once_confirmed(tmp_path):
    ctx = make_ctx(tmp_path)
    code = issue_pair_code(ctx.db, ctx.cfg, CTX_NOW, name="Phone Safari").code
    raw = json.dumps(web_body(code, build={"commit": BUNDLE_ID, "profile_expires_at": None})).encode()
    def sync(c, d, build):
        return signed(c, "GET", "/v1/sync", query="after=0&limit=500&audit_after=0&" + build, keyid=d + ".sig",
                      scalar=1, created=NOW)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/pair", keyid="pair:" + SIG, scalar=1, created=NOW, body=raw)
            accepted = await r.json()
            assert r.status == 202 and accepted["comparison_code"] == comparison_code_v2(code, SIG, WEB_ORIGIN)
            d = accepted["device_id"]
            assert await refused(await sync(c, d, "build=" + BUNDLE_ID)) == (403, "device_pending")
            confirm_pairing(ctx.db, d, CTX_NOW)
            r = await sync(c, d, "build=" + BUNDLE_ID)
            assert r.status == 200
            assert (await r.json())["roster"][0]["build"] == {"commit": BUNDLE_ID, "profile_expires_at": None}
            for build in ("build=dev", "build=" + "a" * 40, "build=" + BUNDLE_ID.upper(), "x=1",
                          f"build={BUNDLE_ID}&profile_expires=2027-01-01T00:00:00.000Z"):
                assert await refused(await sync(c, d, build)) == (400, "malformed"), build
    run(go())


# `agent-inbox pair` in the web mode (C6.1; the design of 2026-11-16, 5.2 and 5.3).

PROD_TOML = ('listen = "loopback"\norigin = "https://inbox.hera.lan"\nweb_root = "/srv/inbox-web"\n'
             'forwarders = ["192.168.1.2"]\n')


def web_setup(tmp_path, text=PROD_TOML, env="prod"):
    (tmp_path / "gateway.toml").write_text(text)
    return open_store(tmp_path / "inbox.sqlite3"), load_config(env, state_dir=tmp_path)


def paired(tmp_path, monkeypatch, capsys, db, cfg, scalar, typed="y\n", name="Phone Safari"):
    device = browser(db, cfg, scalar)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", name], FakeFactor(True, True), typed,
                               device, link="https://")
    return device.accepted["device_id"], status, out, err


def test_pair_prints_the_web_link_on_its_own_line_and_asks_with_no_roster_key(tmp_path, monkeypatch, capsys):
    db, cfg = web_setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR[%s]\\n" "$*"')
    factor, device = FakeFactor(True, True), browser(db, cfg)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "Phone  Safari"], factor, "y\n",
                               device, link="https://")
    url = out.splitlines()[1]
    code = url.partition("#")[2]
    shown = comparison_code_v2(code, SIG, WEB_ORIGIN)
    assert url == f"https://inbox.hera.lan/pair#{code}" and ids.NONCE.fullmatch(code)
    assert out.splitlines() == [
        f"QR[-t ANSIUTF8 -o - {url}]", url,
        f"Confirm on Phone Safari (web, no roster key): {shown[:3]} {shown[3:]} matches? [y/N] "
        f"paired {device.accepted['device_id']}"]
    assert (status, err, factor.reasons) == (0, "", ["Pair Phone Safari with the agent inbox"] * 2)
    assert roster(db)[0]["name"] == "Phone Safari"


def test_a_fronted_development_gateway_prints_both_links_stagings_first(tmp_path, monkeypatch, capsys):
    db, cfg = web_setup(tmp_path, f'listen = "loopback"\norigin = "{STAGING}"\nforwarders = ["192.168.1.2"]\n', "dev")
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR[%s]\\n" "$*"')
    device = browser(db, cfg, origin="http://127.0.0.1:7444")          # the browser on hera opens the second link
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["--env", "dev", "pair", "--name", "pw-0"],
                               FakeFactor(True, True), "y\n", device, link="http://127.0.0.1:7444/pair#")
    lines = out.splitlines()
    code = lines[1].partition("#")[2]
    shown = comparison_code_v2(code, SIG, "http://127.0.0.1:7444")
    assert lines == [f"QR[-t ANSIUTF8 -o - {STAGING}/pair#{code}]", f"{STAGING}/pair#{code}",
                     f"http://127.0.0.1:7444/pair#{code}",
                     f"Confirm on pw-0 (web, no roster key): {shown[:3]} {shown[3:]} matches? [y/N] "
                     f"paired {device.accepted['device_id']}"]
    assert (status, err) == (0, "")


def test_pair_offers_to_revoke_an_active_web_device_of_the_same_name(tmp_path, monkeypatch, capsys):
    db, cfg = web_setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    old, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 1)
    other, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 4, name="Mac Chrome")
    since = roster(db)[0]["paired_at"]
    new, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 5, typed="y\ny\n")
    assert (status, err) == (0, "")
    assert out.endswith(f"paired {new}\nRevoke the older Phone Safari ({old}, paired {since})? [y/N] revoked {old}\n")
    assert {d["device_id"]: d["state"] for d in roster(db)} == {old: "revoked", other: "active", new: "active"}
    # the end of input is a no; a revoked entry and another name are never offered
    newer, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 6)
    assert status == 0 and out.count("Revoke the older") == 1 and f"({new}, paired " in out
    assert {d["device_id"]: d["state"] for d in roster(db)}[new] == "active" and "revoked" not in out


def test_each_older_entry_of_the_name_is_asked_about_oldest_first_and_only_a_yes_revokes(tmp_path, monkeypatch, capsys):
    # the implementer's, beside the brief's: "for each other device", in the roster's order where they were paired at
    # one time, as these were by the test's clock
    db, cfg = web_setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    first, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 1)
    second, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 4, typed="y\nn\n")          # the first is left
    since = roster(db)[0]["paired_at"]
    third, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 5, typed="y\nno\n YES \n")
    assert (status, err) == (0, "")
    assert out.endswith(f"paired {third}\nRevoke the older Phone Safari ({first}, paired {since})? [y/N] "
                        f"Revoke the older Phone Safari ({second}, paired {since})? [y/N] revoked {second}\n")
    assert {d["device_id"]: d["state"] for d in roster(db)} == {first: "active", second: "revoked", third: "active"}


def test_a_name_with_nothing_visible_is_refused_before_the_factor(tmp_path, monkeypatch, capsys):
    web_setup(tmp_path)
    factor = FakeFactor()
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", " \t "], factor, link="https://")
    assert (status, out, err, factor.reasons) == (1, "", "--name must hold something visible\n", [])


def test_a_name_past_64_characters_is_refused_before_the_factor_and_one_of_64_is_kept_whole(tmp_path, monkeypatch,
                                                                                           capsys):
    # The whole-branch review: the name rides in the roster of every sync, and had no bound. It is counted as it is
    # kept, sanitized and folded.
    db, cfg = web_setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    for name in ("N" * 65, "N" * 40 + " " + "M" * 24, "N" * 4000):
        factor = FakeFactor()
        status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", name], factor, link="https://")
        assert (status, out, err, factor.reasons) == (1, "", "--name must be at most 64 characters\n", [])
    assert db.execute("SELECT COUNT(*) FROM pair_codes").fetchone()[0] == 0
    kept = "N" * 31 + " " + "M" * 32                                    # 64 once its white space is folded
    device, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 1,
                                      name="  " + "N" * 31 + " \t  " + "M" * 32 + " ")
    assert (status, err, len(kept)) == (0, "", 64) and roster(db)[0]["name"] == kept


def test_revoking_the_older_entry_says_when_it_was_the_notifiers_device(tmp_path, monkeypatch, capsys):
    db, cfg = web_setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    old, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 1)
    # gateway.toml names the first device as the notifier's, the five keys in their forms (C7.6)
    (tmp_path / "gateway.toml").write_text(
        PROD_TOML + f'ha_host = "192.168.1.20"\nha_secret_sha256 = "{HA_SECRET_SHA256}"\nha_user_id = "devuser"\n'
                    f'ha_watch_id = "dev-watch"\nha_iphone = "{old}"\n')
    db.execute("INSERT INTO ha_nonces (hash, item_id, tag, choice, kind, auth, destructive, display_digest, issued_at, "
               "expires_at, state) VALUES ('h', 'qna:aaaaaaaaaaaa', 't', 'a', 'answer', 0, 0, 'd', ?, ?, 'unused')",
               (T0, T0 + 600))
    new, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 4, typed="y\ny\n")
    assert (status, err) == (0, f"{old} was ha_iphone in gateway.toml: Home Assistant's notifications are off until "
                                "that key names an active device\n")
    assert out.endswith(f"revoked {old}\n")
    assert {d["device_id"]: d["state"] for d in roster(db)} == {old: "revoked", new: "active"}
    # the revocation was told which device is the notifier's: its nonces went with it (C7.7)
    assert [row["state"] for row in db.execute("SELECT state FROM ha_nonces")] == ["void"]


# A store that the retired native app paired a device in keeps that device's row.

def test_the_revoke_offer_never_offers_a_native_device_of_the_same_name(tmp_path, monkeypatch, capsys):
    # The predicate `platform == "web"` of the offer is the whole guarantee: a native device took its name from its
    # own body, so one may bear a browser's name.
    db, cfg = web_setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    phone, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 4)
    db.execute("UPDATE devices SET platform = 'ios' WHERE device_id = ?", (phone,))
    old, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 1)
    since = roster(db)[1]["paired_at"]
    new, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 6, typed="y\ny\ny\n")
    assert (status, err) == (0, "")
    assert out.count("Revoke the older") == 1                           # the older browser, and never the native device
    assert out.endswith(f"paired {new}\nRevoke the older Phone Safari ({old}, paired {since})? [y/N] revoked {old}\n")
    assert {d["device_id"]: (d["platform"], d["state"]) for d in roster(db)} == {
        phone: ("ios", "active"), old: ("web", "revoked"), new: ("web", "active")}
