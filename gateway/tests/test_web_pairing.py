import hashlib
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.canonical import sha256_hex
from agent_inbox.clock import ts
from agent_inbox.health import Health
from agent_inbox.pairing import (awaiting_terminal, begin_pairing, build_report, comparison_code, comparison_code_v2,
                                 confirm_pairing, issue_pair_code, lookup_key, pair_url, pair_urls, roster)
from agent_inbox.store import open_store
from agent_inbox.vocab import GatewayError, pair_confirm_prompt
from tests.helpers import (BUNDLE_ID, CTX_NOW, WEB_ORIGIN, as_loopback, b64url, client_for, enrol_web, make_ctx,
                           open_ids, point_of, run, signed)
from tests.test_pairing import PIN, ROSTER, SIG, T0, body

# Every store this module opens by its own `open_store` is closed when the test ends (conftest's `stores_closed`). A
# native context here is `make_ctx`'s, never `tests.test_pairing.setup`'s, whose store that fixture would not close.
pytestmark = pytest.mark.usefixtures("stores_closed")

CODE = "day6-mTEWr8OgGabwfPAjg"            # C12's, P1's and P2's
STAGING = "https://inbox-dev.vulcan.lan"
NOW = int(CTX_NOW)


def staged(tmp_path):
    """A development context fronted by staging: its two origins, staging's first."""
    return as_loopback(make_ctx(tmp_path, "dev"), origin=STAGING, origins=(STAGING, "http://127.0.0.1:7444"))


def test_vector_p2_is_the_comparison_code_of_a_web_pairing():
    assert comparison_code_v2(CODE, SIG, "https://inbox.vulcan.lan") == "170315"
    text = f"agent-inbox pair v2\n{CODE}\n{SIG}\nhttps://inbox.vulcan.lan"
    assert hashlib.sha256(text.encode()).hexdigest() == (
        "843dc0438dbd430ba918ffbe6356449b615404a73286b42fd06ce438ce46ab14")


def test_the_comparison_code_binds_the_origin_the_key_and_the_code():                       # Review Focus 4
    assert comparison_code_v2(CODE, SIG, STAGING) == "684802"
    assert comparison_code_v2(CODE, SIG, "http://127.0.0.1:7444") == "734394"
    assert comparison_code_v2(CODE, SIG, "https://evil.example") == "352013"
    assert comparison_code_v2(CODE, SIG, "https://inbox.vulcan.lan/") == "177922"           # no text is trimmed
    assert comparison_code_v2(CODE, b64url(point_of(4)), "https://inbox.vulcan.lan") == "969690"
    assert comparison_code_v2("A" * 22, SIG, "https://inbox.vulcan.lan") == "772575"
    assert comparison_code(CODE, SIG, ROSTER, PIN) == "239620"                              # v1 stands as it was


def test_the_web_link_is_the_origin_then_pair_with_the_code_in_the_fragment(tmp_path):
    prod = as_loopback(make_ctx(tmp_path / "prod"))
    assert pair_urls(prod.cfg, CODE, None, 1794090300) == (f"https://inbox.vulcan.lan/pair#{CODE}",)
    dev = staged(tmp_path / "dev")
    assert pair_urls(dev.cfg, CODE, None, 1794090300) == (f"{STAGING}/pair#{CODE}",
                                                          f"http://127.0.0.1:7444/pair#{CODE}")
    native = make_ctx(tmp_path / "native")
    assert pair_urls(native.cfg, CODE, PIN, 1794090300) == (pair_url(native.cfg, CODE, PIN, 1794090300),)


def test_a_code_keeps_the_terminals_name_and_its_ticket_every_link(tmp_path):
    ctx = staged(tmp_path / "dev")
    ticket = issue_pair_code(ctx.db, ctx.cfg, None, T0, name="Phone Safari")
    assert ticket.urls == pair_urls(ctx.cfg, ticket.code, None, int(T0) + 300) and ticket.url == ticket.urls[0]
    assert ctx.db.execute("SELECT name FROM pair_codes").fetchone()["name"] == "Phone Safari"
    native = make_ctx(tmp_path / "native")
    plain = issue_pair_code(native.db, native.cfg, PIN, T0)
    assert plain.urls == (plain.url,) and native.db.execute("SELECT name FROM pair_codes").fetchone()["name"] is None


def web_body(code, sig=SIG, origin=WEB_ORIGIN, **kw):
    return {"code": code, "name": None, "platform": "web", "key_storage": "webcrypto", "roster_guard": "none",
            "sig_key": sig, "roster_key": None, "origin": origin, "build": None, "rekey": None, **kw}


def code_for(ctx, name="Phone Safari"):
    return issue_pair_code(ctx.db, ctx.cfg, None, T0, name=name).code


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


def test_a_browser_pairs_as_a_web_device_named_at_the_terminal_and_awaits_the_terminal_alone(tmp_path):
    ctx = as_loopback(make_ctx(tmp_path))
    first = enrol_web(ctx, 1, "Mac Chrome")                       # an active device is there: the next awaits no device
    code, key = code_for(ctx), b64url(point_of(4))
    r = begin_pairing(ctx.db, ctx.cfg, web_body(code, key), "pair:" + key, None, T0 + 10)
    assert (r["state"], r["awaiting"], r["gateway"], r["env"]) == ("pending", ["terminal"], "hera", "prod")
    assert r["comparison_code"] == comparison_code_v2(code, key, WEB_ORIGIN)
    assert awaiting_terminal(ctx.db, r["device_id"]) == ("Phone Safari", "web", "none", None)
    assert confirm_pairing(ctx.db, r["device_id"], T0 + 20) == {
        "device_id": r["device_id"], "name": "Phone Safari", "platform": "web", "key_storage": "webcrypto",
        "roster_guard": "none", "state": "active", "awaiting": [], "paired_at": ts(T0 + 20), "revoked_at": None,
        "approved_by": "terminal", "sig_key_sha256": sha256_hex(point_of(4)), "roster_key_sha256": None,
        "build": None, "rekey_pending": False}
    assert lookup_key(ctx.db, r["device_id"] + ".sig").state == "active"
    assert lookup_key(ctx.db, r["device_id"] + ".roster") is None and lookup_key(ctx.db, first + ".roster") is None
    assert ctx.db.execute("SELECT COUNT(*) FROM enrolled_keys").fetchone()[0] == 2    # one key a device


@pytest.mark.parametrize("change", [
    {"name": "Phone"}, {"roster_key": ROSTER}, {"key_storage": "software"}, {"key_storage": "secure-enclave"},
    {"roster_guard": "biometry"}, {"roster_guard": None}, {"rekey": "7c1e2b9a40d3"},
    {"build": {"commit": "dev", "profile_expires_at": None}},
    {"build": {"commit": "a" * 40, "profile_expires_at": None}},
    {"origin": None}, {"origin": 7}, {"origin": "https://evil.example"}, {"origin": WEB_ORIGIN + "/"},
    {"origin": "http://127.0.0.1:7443"}, {"origin": WEB_ORIGIN.upper()}])
def test_a_web_body_that_carries_anything_of_a_native_device_or_another_origin_is_malformed(tmp_path, change):
    # Review Focus 3
    ctx = as_loopback(make_ctx(tmp_path))
    code = code_for(ctx)
    with pytest.raises(GatewayError) as refusal:
        begin_pairing(ctx.db, ctx.cfg, web_body(code, **change), "pair:" + SIG, None, T0 + 10)
    assert refusal.value.code == "malformed" and roster(ctx.db) == []
    begin_pairing(ctx.db, ctx.cfg, web_body(code), "pair:" + SIG, None, T0 + 11)      # the refusal spent no code


@pytest.mark.parametrize("change", [
    {"key_storage": "webcrypto"}, {"roster_guard": "none"}, {"platform": "web"},
    {"platform": "web", "key_storage": "webcrypto", "roster_guard": "none", "roster_key": None, "name": None,
     "origin": WEB_ORIGIN, "build": None}])
def test_the_addresses_mode_takes_nothing_of_a_web_device(tmp_path, change):                 # Review Focus 3
    ctx = make_ctx(tmp_path)                                                   # the native mode
    code = issue_pair_code(ctx.db, ctx.cfg, PIN, T0, name="Phone Safari").code
    with pytest.raises(GatewayError) as refusal:
        begin_pairing(ctx.db, ctx.cfg, body(code, **change), "pair:" + SIG, PIN, T0 + 10)
    assert refusal.value.code == "malformed"
    assert begin_pairing(ctx.db, ctx.cfg, body(code), "pair:" + SIG, PIN, T0 + 11)["state"] == "pending"   # as ever


@pytest.mark.parametrize("platform", ["ios", "ipados", "macos", "simulator"])
def test_the_loopback_mode_takes_no_native_device(tmp_path, platform):                       # Review Focus 3
    ctx = as_loopback(make_ctx(tmp_path, "dev"))
    with pytest.raises(GatewayError) as refusal:
        begin_pairing(ctx.db, ctx.cfg, body(code_for(ctx), platform=platform, key_storage="software"),
                      "pair:" + SIG, None, T0 + 10)
    assert refusal.value.code == "malformed" and roster(ctx.db) == []


def test_the_development_gateway_takes_a_pairing_by_either_of_its_origins_and_each_shows_its_own_code(tmp_path):
    # Review Focus 4
    ctx = staged(tmp_path)
    for scalar, origin in ((1, STAGING), (4, "http://127.0.0.1:7444")):
        code, key = code_for(ctx, "pw-0"), b64url(point_of(scalar))
        r = begin_pairing(ctx.db, ctx.cfg, web_body(code, key, origin), "pair:" + key, None, T0 + 10)
        assert r["comparison_code"] == comparison_code_v2(code, key, origin)   # each origin's own (Task 9's vectors)
    assert [device["state"] for device in roster(ctx.db)] == ["pending", "pending"]


def test_the_checks_of_a_web_pairing_in_their_order(tmp_path):
    ctx = as_loopback(make_ctx(tmp_path))
    def code_of(body, keyid="pair:" + SIG, at=T0 + 10):
        with pytest.raises(GatewayError) as refusal:
            begin_pairing(ctx.db, ctx.cfg, body, keyid, None, at)
        return refusal.value.code
    unnamed = issue_pair_code(ctx.db, ctx.cfg, None, T0).code                 # a code issued with no name
    assert code_of(web_body(unnamed)) == "pair_code_invalid"
    assert code_of(web_body("A" * 22)) == "pair_code_invalid"
    assert code_of(web_body(code_for(ctx)), at=T0 + 301) == "pair_code_invalid"
    assert code_of(web_body(code_for(ctx), "A" * 87)) == "malformed_key"
    assert code_of(web_body(code_for(ctx)), "pair:" + b64url(point_of(4))) == "signature_invalid"
    enrol_web(ctx, 1)
    assert code_of(web_body(code_for(ctx))) == "key_reused"                   # scalar 1's key is a device's already


def test_a_code_whose_name_keeps_nothing_visible_pairs_no_browser_and_a_name_is_kept_as_sanitize_leaves_it(tmp_path):
    # the implementer's, beside the brief's: a blank name is no name, as a native body's own is none
    ctx = as_loopback(make_ctx(tmp_path))
    for blank in ("", "  ", "\x1b"):
        with pytest.raises(GatewayError) as refusal:
            begin_pairing(ctx.db, ctx.cfg, web_body(code_for(ctx, blank)), "pair:" + SIG, None, T0 + 10)
        assert refusal.value.code == "pair_code_invalid" and roster(ctx.db) == []
    r = begin_pairing(ctx.db, ctx.cfg, web_body(code_for(ctx, "Phone\x07 Safari")), "pair:" + SIG, None, T0 + 10)
    assert awaiting_terminal(ctx.db, r["device_id"])[0] == "Phone Safari"


def test_a_web_device_signs_no_roster_call(tmp_path):                                         # Review Focus 3
    ctx = as_loopback(make_ctx(tmp_path))
    d = enrol_web(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path in (f"/v1/devices/{d}/approve", f"/v1/devices/{d}/revoke", "/v1/breaker/reset"):
                r = await signed(c, "POST", path, keyid=d + ".sig", scalar=1, created=NOW, body=b"{}")
                assert await refused(r) == (403, "roster_required")
                r = await signed(c, "POST", path, keyid=d + ".roster", scalar=1, created=NOW, body=b"{}")
                assert await refused(r) == (401, "unknown_key")
    run(go())


def test_the_terminals_question_for_a_web_device_names_no_roster_key():
    assert pair_confirm_prompt("239620", "Phone  Safari", "web", "none") == (
        "Confirm on Phone Safari (web, no roster key): 239 620 matches? [y/N] ")
    assert pair_confirm_prompt("239620", "iPhone", "ios", "biometry") == (
        "Confirm on iPhone (ios, roster key: Face ID): 239 620 matches? [y/N] ")


def test_a_web_devices_build_is_its_bundles_id_alone():
    report = {"commit": BUNDLE_ID, "profile_expires_at": None}
    assert build_report(report, web=True) == report and build_report(None, web=True) is None
    for bad in ({"commit": "dev"}, {"commit": "a" * 40}, {"commit": BUNDLE_ID.upper()}, {"commit": BUNDLE_ID + "0"},
                {"commit": BUNDLE_ID, "profile_expires_at": "2027-01-01T00:00:00.000Z"}, BUNDLE_ID):
        with pytest.raises(GatewayError):
            build_report(bad, web=True)
    with pytest.raises(GatewayError):
        build_report(report)                                                  # 64 hex is no native device's build


def test_a_browser_pairs_over_http_syncs_once_confirmed_and_its_bundle_raises_no_notice(tmp_path):
    ctx = as_loopback(make_ctx(tmp_path))
    code = issue_pair_code(ctx.db, ctx.cfg, None, CTX_NOW, name="Phone Safari").code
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
    assert not [item for item in open_ids(ctx) if item.startswith("pipe:build-unapproved")]
    assert Health(ctx).snapshot(CTX_NOW)["builds"] == []
