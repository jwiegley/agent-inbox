# gateway/tests/test_app.py
import json
from agent_inbox.config import load_config
from agent_inbox.clock import FakeClock
from agent_inbox.context import Context
from agent_inbox.limits import Switches, AddressLimiter
from agent_inbox.pairing import issue_pair_code, confirm_pairing, revoke_device
from agent_inbox.api.app import build_app
from tests.helpers import run, client_for, signed, point_of, b64url, enrol
import asyncio
import dataclasses
import errno
import logging
import socket
from types import SimpleNamespace
import aiohttp
import pytest
from yarl import URL
from agent_inbox.api import app as api_app
from agent_inbox.api.app import DEVICE, KEYID, SIG_HEADERS, check_bindable, json_body, json_response, start_listeners
from agent_inbox.canonical import sha256_hex
from agent_inbox.ids import new_token
from agent_inbox.logrule import setup_logging
from agent_inbox.pairing import lookup_key, roster
from agent_inbox.sigs import parse_sig_headers
from agent_inbox.vocab import GatewayError
from tests.helpers import WEB_ORIGIN, enrol_web, forwarded, sign_headers, web_toml

NOW = 1794090005
PRESENT = b'{"foreground": true, "touched_at": null}'  # a body that `POST /v1/presence` takes, and answers 204

def app_ctx(tmp_path, store):
    # Named apart from tests.helpers.make_ctx, which it is not (the whole-branch review's M64).
    # The coordinator's ruling on Task 10c: the store is the `store` fixture's, at cfg.store_path, closed when the
    # test ends, rather than one opened here and left to the garbage collector under -W error.
    (tmp_path / "gateway.toml").write_text(web_toml(tmp_path))
    cfg = load_config("prod", state_dir=tmp_path)
    db = store
    return Context(cfg=cfg, db=db, clock=FakeClock(float(NOW)), tag_key=bytes(range(32)),
                   switches=Switches(db, cfg), addresses=AddressLimiter())

def test_auth_order_and_key_types(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await c.post("/v1/ha/answer", data=b"{}")  # with no configuration for the notifier (C7.6)
            assert r.status == 404 and (await r.json())["error"]["code"] == "not_found"
            r = await c.post("/v1/presence", data=PRESENT)
            assert r.status == 401 and (await r.json())["error"]["code"] == "signature_missing"
            r = await signed(c, "POST", "/v1/presence", keyid=d + ".sig", scalar=1, created=NOW, body=PRESENT)
            assert r.status == 204
            r = await signed(c, "POST", "/v1/presence", keyid=d + ".sig", scalar=1, created=NOW - 61, body=PRESENT)
            assert (await r.json())["error"]["code"] == "signature_stale"
            for keyid in ("ffffffffffff.sig", d + ".roster"):  # no such device, and a key id that names no key
                r = await signed(c, "POST", "/v1/presence", keyid=keyid, scalar=1, created=NOW, body=PRESENT)
                assert (await r.json())["error"]["code"] == "unknown_key"
            r = await signed(c, "POST", "/v1/presence", keyid=d + ".sig", scalar=3, created=NOW, body=PRESENT)
            assert (await r.json())["error"]["code"] == "signature_invalid"
            r1 = await signed(c, "POST", "/v1/presence", keyid=d + ".sig", scalar=1, created=NOW,
                              body=PRESENT, nonce="AAAAAAAAAAAAAAAAAAAAAA")
            r2 = await signed(c, "POST", "/v1/presence", keyid=d + ".sig", scalar=1, created=NOW,
                              body=PRESENT, nonce="AAAAAAAAAAAAAAAAAAAAAA")
            assert r1.status == 204 and (await r2.json())["error"]["code"] == "nonce_replayed"
            r = await signed(c, "POST", "/v1/presence", keyid=d + ".sig", scalar=1, created=NOW,
                             body=b"x" * (64 * 1024 + 1))
            assert (r.status, (await r.json())["error"]["code"]) == (413, "too_large")
    run(go())

def test_pairing_over_http_and_a_revoked_devices_call(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    first = enrol(ctx)
    body = pair_body(issue_pair_code(ctx.db, ctx.cfg, NOW, name="iPad").code, 4)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/pair", keyid="pair:" + b64url(point_of(4)), scalar=4, created=NOW,
                             body=body)
            assert r.status == 202
            second = (await r.json())["device_id"]
            confirm_pairing(ctx.db, second, NOW)
            r = await signed(c, "POST", "/v1/presence", keyid=second + ".sig", scalar=4, created=NOW, body=PRESENT)
            assert r.status == 204
            revoke_device(ctx.db, first, NOW)
            r = await signed(c, "POST", "/v1/presence", keyid=first + ".sig", scalar=1, created=NOW, body=PRESENT)
            assert (r.status, (await r.json())["error"]["code"]) == (403, "device_revoked")
    run(go())

# Beyond the brief's two: each check of the three middlewares, the helpers a handler uses and the listener.

SINCE = "2026-11-07T22:20:05.000Z"  # ts(NOW)

def pair_body(code, sig, origin=WEB_ORIGIN):
    return json.dumps({"code": code, "name": None, "platform": "web", "key_storage": "webcrypto",
                       "roster_guard": "none", "sig_key": b64url(point_of(sig)), "roster_key": None,
                       "origin": origin, "build": None, "rekey": None}).encode()

def second_device(ctx, sig=4):
    """A second device, paired after `enrol`'s first, which the terminal has not confirmed."""
    return enrol_web(ctx, sig, "iPad", confirm=False)

def with_routes(ctx, *routes):
    """The gateway's app with test routes added, each of which the middlewares guard as they guard any call."""
    app = build_app(ctx)
    for method, path, handler in routes:
        app.router.add_route(method, path, handler)
    return app

async def refused(r):
    body = await r.json()
    return r.status, body["error"]["code"]

async def chunks(*parts):
    for part in parts:
        yield part

async def status_line(c, data):
    """The status line that the client's server answers to `data`, sent as it stands on a connection of its own."""
    reader, writer = await asyncio.open_connection(c.host, c.port)
    try:
        writer.write(data)
        return await reader.readline()
    finally:
        writer.close()
        await writer.wait_closed()

def test_the_request_line_and_headers_take_at_most_8_kib_before_any_signature(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    async def go():
        async with client_for(build_app(ctx)) as c:
            def request(pad):
                return (f"POST /v1/presence HTTP/1.1\r\nHost: {c.host}:{c.port}\r\nContent-Length: 0\r\n"
                        f"X-Pad: {'a' * pad}\r\n\r\n").encode()
            at_cap = 8192 - len(request(0))
            assert len(request(at_cap)) == 8192
            assert (await status_line(c, request(at_cap))).split()[1] == b"401"  # on to the signature: missing
            assert (await status_line(c, request(at_cap + 1))).split()[1] == b"413"
            many = {f"X-Pad-{i}": "a" * 1000 for i in range(9)}  # each line short, 9 KiB in all
            r = await c.post("/v1/presence", data=b"{}", headers=many)
            assert await refused(r) == (413, "too_large")
    run(go())

def test_bodies_take_at_most_64_kib_and_a_pairing_4_kib_however_they_are_sent(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await c.post("/v1/presence", data=b"x" * (64 * 1024))
            assert await refused(r) == (401, "signature_missing")
            r = await c.post("/v1/presence", data=b"x" * (64 * 1024 + 1))
            assert await refused(r) == (413, "too_large")
            assert await refused(await c.post("/v1/pair", data=b"x" * 4096)) == (401, "signature_missing")
            assert await refused(await c.post("/v1/pair", data=b"x" * 4097)) == (413, "too_large")
            # a body in chunks gives no length, so the cap counts what is read
            r = await c.post("/v1/presence", data=chunks(b"x" * 40000, b"x" * 40000))
            assert await refused(r) == (413, "too_large")
            r = await c.post("/v1/pair", data=chunks(b"x" * 4000, b"x" * 97))
            assert await refused(r) == (413, "too_large")
            # and what is read whole is what the digest covers
            headers = sign_headers("POST", "/v1/presence", "", PRESENT, d + ".sig", 1, NOW, new_token())
            r = await c.post("/v1/presence", data=chunks(PRESENT[:9], PRESENT[9:]), headers=headers)
            assert r.status == 204
    run(go())

def test_requests_per_address_are_limited_before_any_signature(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    ctx.addresses = AddressLimiter(20, 2)  # a request every 3 s, bursts of 2
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(2):
                assert await refused(await c.post("/v1/presence", data=b"{}")) == (401, "signature_missing")
            r = await c.post("/v1/presence", data=b"{}")
            assert (r.status, (await r.json())["error"]) == (429, {
                "code": "rate_limited", "reason": "Too many requests: wait 3 s.", "args": {"n": 3}, "retry_after_s": 3})
            r = await c.post("/v1/ha/answer", data=b"{}")  # the limit comes before Home Assistant's paths too
            assert await refused(r) == (429, "rate_limited") and "notified" not in await r.json()
            r = await c.post("/v1/presence", data=b"x" * (64 * 1024 + 1))  # and after the size caps
            assert await refused(r) == (413, "too_large")
            ctx.clock.advance(3)
            assert await refused(await c.post("/v1/presence", data=b"{}")) == (401, "signature_missing")
    run(go())

def test_home_assistants_calls_are_not_found_with_no_configuration_even_when_signed(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path in ("/v1/ha/answer", "/v1/ha/report"):
                r = await signed(c, "POST", path, keyid=d + ".sig", scalar=1, created=NOW, body=b"{}")
                assert (r.status, await r.json()) == (404, {"error": {
                    "code": "not_found", "reason": "Item not found.", "args": {}, "retry_after_s": None}})
    run(go())

def test_a_call_no_route_takes_is_a_sig_call_then_not_found(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refused(await c.get("/v1/nothing-here")) == (401, "signature_missing")
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=1, created=NOW)
            assert await refused(r) == (404, "not_found")
            r = await signed(c, "GET", "/v1/presence", keyid=d + ".sig", scalar=1, created=NOW)  # no GET there
            assert await refused(r) == (404, "not_found")
    run(go())

def test_each_call_takes_its_one_key_type(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    s4 = b64url(point_of(4))
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = pair_body(issue_pair_code(ctx.db, ctx.cfg, NOW, name="iPad").code, 4)
            # a device's key signs no other key's pairing: the body's new key signs it
            r = await signed(c, "POST", "/v1/pair", keyid=d + ".sig", scalar=1, created=NOW, body=body)
            assert await refused(r) == (401, "signature_invalid")
            # a pair: key id names no enrolled device's key, so it signs POST /v1/pair and nothing else
            for method, path in (("POST", "/v1/presence"), ("GET", "/v1/nothing-here")):
                r = await signed(c, method, path, keyid="pair:" + s4, scalar=4, created=NOW)
                assert await refused(r) == (401, "unknown_key")
            r = await signed(c, "POST", "/v1/pair", keyid="pair:" + "A" * 87, scalar=4, created=NOW, body=body)
            assert await refused(r) == (422, "malformed_key")
    run(go())

def test_a_digest_that_differs_and_a_signature_over_another_target_are_refused(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            headers = sign_headers("POST", "/v1/presence", "", b"{}", d + ".sig", 1, NOW, new_token())
            r = await c.post("/v1/presence", data=b"{ }", headers=headers)
            assert await refused(r) == (401, "content_digest_mismatch")
            # the base is the target as sent: the raw path, percent-encoding and all, and the raw query
            r = await signed(c, "GET", "/v1/items/qna%3A2b3b5c56de32", keyid=d + ".sig", scalar=1, created=NOW,
                             query="ids=qna:1,qna:2&q=a%20b")
            assert await refused(r) == (404, "not_found")
            headers = sign_headers("GET", "/v1/nothing-here", "after=0", b"", d + ".sig", 1, NOW, new_token())
            r = await c.get(URL("/v1/nothing-here?after=1", encoded=True), headers=headers)
            assert await refused(r) == (401, "signature_invalid")
            headers = sign_headers("GET", "/v1/nothing-here", "", b"", d + ".sig", 1, NOW, new_token())
            r = await c.get("/v1/nothing-else", headers=headers)
            assert await refused(r) == (401, "signature_invalid")
            # a header given twice reaches the check that each comes once
            twice = [*headers.items(), ("Signature", headers["Signature"])]
            r = await c.get("/v1/nothing-here", headers=twice)
            assert await refused(r) == (401, "signature_malformed")
    run(go())

def test_only_a_verified_request_takes_a_place_in_the_nonce_cache(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            nonce = "NmkxjQ3gLBio8-S9irAVuQ"
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=3, created=NOW, nonce=nonce)
            assert await refused(r) == (401, "signature_invalid")
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=1, created=NOW, nonce=nonce)
            assert await refused(r) == (404, "not_found")
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=1, created=NOW, nonce=nonce)
            assert await refused(r) == (401, "nonce_replayed")
    run(go())

def test_a_signature_over_a_target_outside_ascii_is_invalid(tmp_path, store):
    # aiohttp's C parser refuses such a target with its own 400 before any middleware runs, so the request here is a
    # stand-in carrying only what the check reads, as the pure-Python parser would pass it on.
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    key = lookup_key(ctx.db, d + ".sig")
    sig = parse_sig_headers(sign_headers("POST", "/v1/presence", "", b"{}", d + ".sig", 1, NOW, new_token()))
    def target(path):
        return SimpleNamespace(method="POST", rel_url=SimpleNamespace(raw_path=path, raw_query_string=""))
    api_app._verify(target("/v1/presence"), sig, key)  # the same signature verifies as sent
    with pytest.raises(GatewayError) as e:
        api_app._verify(target("/v1/pr" + chr(0xe9) + "sence"), sig, key)
    assert e.value.code == "signature_invalid"

def test_a_pending_device_signs_only_the_sync_poll_and_hears_what_it_awaits(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    enrol(ctx)
    second = second_device(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            # any other call is refused at its key, before its signature is checked
            for scalar in (4, 9):
                r = await signed(c, "POST", "/v1/presence", keyid=second + ".sig", scalar=scalar, created=NOW,
                                 body=PRESENT)
                assert (r.status, (await r.json())["error"]) == (403, {
                    "code": "device_pending", "reason": "Confirm the code on hera.",
                    "args": {"awaiting": ["terminal"]}, "retry_after_s": None})
            # GET /v1/sync is checked whole, then answers device_pending until the device is active (C6.3)
            r = await signed(c, "GET", "/v1/sync", keyid=second + ".sig", scalar=9, created=NOW, query="after=0")
            assert await refused(r) == (401, "signature_invalid")
            nonce = new_token()
            r = await signed(c, "GET", "/v1/sync", keyid=second + ".sig", scalar=4, created=NOW, query="after=0",
                             nonce=nonce)
            assert (await r.json())["error"]["args"] == {"awaiting": ["terminal"]}
            r = await signed(c, "GET", "/v1/sync", keyid=second + ".sig", scalar=4, created=NOW, query="after=0",
                             nonce=nonce)
            assert await refused(r) == (401, "nonce_replayed")
    run(go())

def test_a_revoked_device_is_refused_on_every_call_whatever_its_signature(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    enrol(ctx)
    second = enrol(ctx, 4)
    revoke_device(ctx.db, second, NOW)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for scalar in (4, 9):  # refused at its key, whatever its signature
                r = await signed(c, "GET", "/v1/sync", keyid=second + ".sig", scalar=scalar, created=NOW)
                assert await refused(r) == (403, "device_revoked")
    run(go())

# The coordinator's ruling on Task 12 (P1): the record of a pairing keeps the key id that signed it and its three
# signature headers whole, as received, so that the call can be verified again off hera, and names its verdict:
# `accepted` in the record of the change, and `refused`, with the refusal's code, in the record of a call that its
# handler refuses. A refusal before authentication is not recorded.

def newest_record(db):
    (body,) = db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
    return json.loads(body)

def count_records(db):
    return db.execute("SELECT COUNT(*) FROM audit").fetchone()[0]

async def post_signed(c, path, body, keyid, scalar):
    """POST `body` to `path` as hera's nginx hands it on, signed by the key whose private scalar is `scalar`, and
    return the response and what the record of the call keeps of it: the key id and the three headers as they were
    sent."""
    headers = sign_headers("POST", path, "", body, keyid, scalar, NOW, new_token())
    r = await c.post(path, data=body, headers={**headers, **forwarded("192.168.1.50")})
    return r, {"keyid": keyid, "signature": headers["Signature"], "signature_input": headers["Signature-Input"],
               "content_digest": headers["Content-Digest"]}

def test_the_record_of_a_pairing_keeps_its_signature_whole_and_names_its_verdict(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    enrol(ctx)  # records 1 and 2
    async def go():
        async with client_for(build_app(ctx)) as c:
            code = issue_pair_code(ctx.db, ctx.cfg, NOW, name="iPad").code
            r, sig = await post_signed(c, "/v1/pair", pair_body(code, 4), "pair:" + b64url(point_of(4)), 4)
            second = (await r.json())["device_id"]
            assert (r.status, newest_record(store)) == (202, {
                "op": "pair-begin", "at": SINCE, "seq": 3, "device_id": second, "rekey": None, "platform": "web",
                "key_storage": "webcrypto", "roster_guard": "none", "sig_key_sha256": sha256_hex(point_of(4)),
                "roster_key_sha256": None, "verdict": "accepted", **sig})
    run(go())

def test_a_handlers_refusal_is_recorded_when_an_enrolled_device_signed_the_call_and_only_then(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    first = enrol(ctx)
    unissued = "AAAAAAAAAAAAAAAAAAAAAA"
    async def go():
        async with client_for(build_app(ctx)) as c:
            written = count_records(store)
            r, sig = await post_signed(c, "/v1/pair", pair_body(unissued, 6), first + ".sig", 1)
            assert (r.status, newest_record(store)) == (401, {
                "at": SINCE, "seq": written + 1, "verdict": "refused", "op": "pair-begin", "device_id": first,
                "code": "pair_code_invalid", **sig})
            written = count_records(store)
            # a new device's pairing under its pair: key, which vouches for no one, and the middleware's refusals
            r, _ = await post_signed(c, "/v1/pair", pair_body(unissued, 7), "pair:" + b64url(point_of(7)), 7)
            assert await refused(r) == (401, "pair_code_invalid")
            r, _ = await post_signed(c, "/v1/presence", PRESENT, first + ".sig", 3)
            assert await refused(r) == (401, "signature_invalid")
            assert count_records(store) == written
    run(go())

def test_a_refused_pairing_that_no_enrolled_device_signed_is_logged_once_and_never_recorded(tmp_path, store, caplog):
    # The coordinator's ruling on Task 15c: a pair: key vouches for no one, so its refusal writes no audit record (each
    # would live a year in a chain every device syncs); it is logged once, as pair.refused with its code alone.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = app_ctx(tmp_path, store)
    first = enrol(ctx)
    unissued, key = "AAAAAAAAAAAAAAAAAAAAAA", b64url(point_of(7))
    async def go():
        async with client_for(build_app(ctx)) as c:
            written = count_records(store)
            r, _ = await post_signed(c, "/v1/pair", pair_body(unissued, 7), "pair:" + key, 7)
            assert await refused(r) == (401, "pair_code_invalid") and count_records(store) == written
            events = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
            assert [{name: value for name, value in event.items() if name != "at"} for event in events] == [
                {"event": "pair.refused", "code": "pair_code_invalid"}]
            assert key not in caplog.text and unissued not in caplog.text
            caplog.clear()
            # A refusal of a pairing that an enrolled device signed is recorded in the audit and not logged.
            r, _ = await post_signed(c, "/v1/pair", pair_body(unissued, 6), first + ".sig", 1)
            assert await refused(r) == (401, "pair_code_invalid") and count_records(store) == written + 1
            assert [record for record in caplog.records if record.name == "agent_inbox"] == []
    run(go())

def test_a_body_is_a_json_object_of_integers_in_utf_8(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def taken(request):
        json_body(request)
        return json_response({})
    async def go():
        async with client_for(with_routes(ctx, ("POST", "/v1/taken", taken))) as c:
            for body in (b"", b"[]", b'"x"', b"{", b'{"a": 1.5}', b'{"a": 1e3}', b'{"a": NaN}', b'{"a": -Infinity}',
                         b"\xef\xbb\xbf{}", b'{"a": "\xff"}'):
                r = await signed(c, "POST", "/v1/taken", keyid=d + ".sig", scalar=1, created=NOW, body=body)
                assert await refused(r) == (400, "malformed"), body
            for path in ("/v1/presence", "/v1/pair"):  # each call parses first
                r = await signed(c, "POST", path, keyid=d + ".sig", scalar=1, created=NOW, body=b"[]")
                assert await refused(r) == (400, "malformed"), path
            r = await signed(c, "POST", "/v1/taken", keyid=d + ".sig", scalar=1, created=NOW,
                             body='{"a": [1, -2, 9007199254740991], "b": "café", "c": null}'.encode())
            assert r.status == 200
    run(go())

def test_a_handler_finds_the_signer_and_its_headers(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def echo(request):
        return json_response({"keyid": request[KEYID], "device": request[DEVICE], "headers": request[SIG_HEADERS],
                              "body": json_body(request)})
    async def go():
        async with client_for(with_routes(ctx, ("POST", "/v1/echo", echo))) as c:
            body = '{"word": "João’s"}'.encode()
            headers = sign_headers("POST", "/v1/echo", "", body, d + ".sig", 1, NOW, new_token())
            r = await c.post("/v1/echo", data=body, headers=headers)
            raw = await r.read()
            assert "João’s".encode() in raw and b"\\u" not in raw  # C0.2: non-ASCII written as it is
            seen = json.loads(raw)
            assert (seen["keyid"], seen["device"], seen["body"]) == (d + ".sig", roster(ctx.db)[0], json.loads(body))
            assert seen["headers"] == {"content_digest": headers["Content-Digest"],
                                       "signature_input": headers["Signature-Input"],
                                       "signature": headers["Signature"]}
            assert r.headers["Content-Type"] == "application/json; charset=utf-8"
    run(go())

def test_refusals_name_a_winning_device_and_keep_a_positron_items_words_out_of_args(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    winner = {"by": "app", "device_id": d, "via": None, "choice": "1", "at": "2026-11-07T22:19:58.000Z"}
    async def answered(request):
        positron = request.query["positron"] == "1"
        raise GatewayError("already_answered", {"winner": winner}, key="1", default="hold", positron=positron)
    async def go():
        async with client_for(with_routes(ctx, ("POST", "/v1/answered", answered))) as c:
            r = await signed(c, "POST", "/v1/answered", keyid=d + ".sig", scalar=1, created=NOW, query="positron=1")
            assert (r.status, await r.json()) == (409, {
                "error": {"code": "already_answered", "reason": "Already answered on iPhone: 1.",
                          "args": {"key": "1", "positron": True}, "retry_after_s": None},
                "winner": winner})
            r = await signed(c, "POST", "/v1/answered", keyid=d + ".sig", scalar=1, created=NOW, query="positron=0")
            assert (await r.json())["error"]["args"] == {"key": "1", "default": "hold", "positron": False}
    run(go())

def test_any_other_fault_is_internal_and_logs_only_its_class(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    setup_logging(tmp_path / "gateway.log")
    async def fails(request):
        raise RuntimeError("Push the fix to ares-pipeline?")
    async def unknown_code(request):
        raise GatewayError("no_such_code", detail="Push the fix to ares-pipeline?")
    internal = {"error": {"code": "internal", "reason": "Gateway error: nothing sent.", "args": {},
                          "retry_after_s": None}}
    async def go():
        async with client_for(with_routes(ctx, ("POST", "/v1/fails", fails),
                                          ("POST", "/v1/unknown-code", unknown_code))) as c:
            for path in ("/v1/fails", "/v1/unknown-code"):
                r, _ = await post_signed(c, path, b"{}", d + ".sig", 1)
                assert (r.status, await r.json()) == (500, internal)
    run(go())
    raw = (tmp_path / "gateway.log").read_text()
    lines = [json.loads(line) for line in raw.splitlines()]
    write = [line for line in lines if line["event"] == "api.write_refused"]   # each write's own line (CC-145)
    lines = [line for line in lines if line["event"] != "api.write_refused"]
    assert [(line["event"], line["error"]) for line in lines] == [("api.internal", "runtimeerror"),
                                                                    ("api.internal", "keyerror")]
    assert all(set(line) == {"at", "event", "error"} for line in lines) and "Push" not in raw
    assert [(line["op"], line["status"], line["code"], line["device"]) for line in write] == [
        ("post.fails", 500, "internal", d), ("post.unknown-code", 500, "internal", d)]   # the code that was answered

def test_the_listener_serves_plain_http_on_the_loopback_address_with_no_access_log(tmp_path, store, caplog,
                                                                                    monkeypatch):
    ctx = app_ctx(tmp_path, store)
    cfg = dataclasses.replace(ctx.cfg, port=0)  # a free port
    monkeypatch.setattr(logging.getLogger("aiohttp.access"), "disabled", False)  # whatever setup_logging did
    caplog.set_level(logging.INFO, logger="aiohttp.access")
    async def go():
        listeners = await start_listeners(build_app(ctx), cfg)
        try:
            ((address, port),) = listeners.runner.addresses
            async with aiohttp.ClientSession() as session:
                async with session.post(f"http://127.0.0.1:{port}/v1/presence", data=b"{}") as r:
                    assert await refused(r) == (401, "signature_missing")
        finally:
            await listeners.cleanup()
        assert address == "127.0.0.1"
        async with client_for(build_app(ctx)) as c:  # the test server keeps aiohttp's access log, as a control
            await c.post("/v1/presence", data=b"{}")
    run(go())
    assert [record.name for record in caplog.records if record.name == "aiohttp.access"] == ["aiohttp.access"]


# The listener (C0.1, CC-1, CC-76): one, plain HTTP, on 127.0.0.1, named `loopback`.

def test_the_loopback_address_that_cannot_be_bound_fails_the_precheck_by_its_own_name(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    with socket.socket() as other:  # another process's listener, on the port the gateway is configured to take
        other.bind(("127.0.0.1", 0))
        other.listen()
        port = other.getsockname()[1]
        with pytest.raises(OSError) as refused:
            check_bindable(dataclasses.replace(ctx.cfg, port=port))
        assert refused.value.errno == errno.EADDRINUSE
        assert str(refused.value.strerror).startswith("hera's loopback address cannot be bound (loopback 127.0.0.1: ")
    check_bindable(dataclasses.replace(ctx.cfg, port=port))  # free again


def test_a_loopback_listener_whose_port_is_held_is_logged_by_its_name_and_serves_plain_http_once_bound(tmp_path, store):
    # The retry (M25 and M69): the one listener, `loopback`, is logged by that name while its port is held and once
    # it is bound, and then answers in plain HTTP.
    ctx = app_ctx(tmp_path, store)
    setup_logging(tmp_path / "gateway.log")
    other = socket.socket()  # another process's listener, on the port the gateway is configured to take
    other.bind(("127.0.0.1", 0))
    other.listen()
    port = other.getsockname()[1]
    cfg = dataclasses.replace(ctx.cfg, port=port)
    async def go():
        try:
            listeners = await start_listeners(build_app(ctx), cfg)
        finally:
            other.close()  # the port free
        try:
            assert (listeners.missing, listeners.runner.addresses) == (["loopback"], [])
            await listeners.retry()
            assert (listeners.missing, listeners.runner.addresses) == ([], [("127.0.0.1", port)])
            async with aiohttp.ClientSession() as session:
                # The request as hera's nginx hands it on (C0.7, CC-77): one with no forwarded address would be logged
                # too, as `proxy.no_forwarded_address`, this gateway being production's.
                async with session.post(f"http://127.0.0.1:{port}/v1/presence", data=b"{}",
                                        headers=forwarded("192.168.1.50")) as r:
                    assert await refused(r) == (401, "signature_missing")
        finally:
            await listeners.cleanup()
    run(go())
    lines = map(json.loads, (tmp_path / "gateway.log").read_text().splitlines())
    lines = [line for line in lines if line["event"] != "api.write_refused"]   # a refused write's own line (CC-145)
    assert [(line["event"], line.get("listener"), line.get("error")) for line in lines] == [
        ("server.listener_failed", "loopback", "eaddrinuse"), ("server.listening", "loopback", None)]


# M38 of the whole-branch review (the coordinator's ruling): what a request may take before authentication is bounded.
# Its body is read within PRE_AUTH_READ_S of its head, or the connection is closed with no answer; its head arrives
# within as long of the connection's opening or of its last response, aiohttp's keep-alive timer being the one bound
# that a head has; and a source address has at most PRE_AUTH_IN_FLIGHT requests whose bodies are still being read, one
# more being `rate_limited`.

def slow_head(c):
    """The head of a request to the test server `c` that states 40 bytes of body."""
    return (f"POST /v1/presence HTTP/1.1\r\nHost: {c.server.host}:{c.server.port}\r\n"
            "Content-Type: application/json\r\nContent-Length: 40\r\n\r\n")


async def until(condition, timeout=5.0):
    async with asyncio.timeout(timeout):
        while not condition():
            await asyncio.sleep(0.01)


async def closed_after(reader):
    """How long the server took to close a connection, and what it wrote first: nothing, for one closed unanswered."""
    loop = asyncio.get_running_loop()
    start = loop.time()
    got = await asyncio.wait_for(reader.read(), 5)
    return got, loop.time() - start


def test_a_body_that_trickles_past_the_bound_is_closed_with_no_answer(tmp_path, store, monkeypatch):
    monkeypatch.setattr(api_app, "PRE_AUTH_READ_S", 0.5)
    ctx = app_ctx(tmp_path, store)
    app = build_app(ctx)
    async def go():
        async with client_for(app) as c:
            reader, writer = await asyncio.open_connection(c.server.host, c.server.port)
            writer.write(slow_head(c).encode() + b"{")  # 1 byte of its 40, the rest never sent
            await writer.drain()
            got = await closed_after(reader)
            writer.close()
            await until(lambda: not app[api_app.IN_FLIGHT])
            return got
    got, elapsed = run(go())
    assert got == b"" and 0.4 < elapsed < 2.5


def test_a_head_that_trickles_past_the_bound_is_closed(tmp_path, store, monkeypatch):
    monkeypatch.setattr(api_app, "PRE_AUTH_READ_S", 0.5)
    ctx = app_ctx(tmp_path, store)
    async def go():
        async with client_for(build_app(ctx)) as c:
            reader, writer = await asyncio.open_connection(c.server.host, c.server.port)
            writer.write(b"POST /v1/presence HTTP/1.1\r\nHost: x\r\n")  # a head with no end
            await writer.drain()
            got = await closed_after(reader)
            writer.close()
            return got
    got, elapsed = run(go())
    assert got == b"" and elapsed < 2.5


def test_an_address_with_requests_in_flight_before_authentication_is_refused_one_more(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    app = build_app(ctx)
    async def go():
        async with client_for(app) as c:
            held = []
            for _ in range(api_app.PRE_AUTH_IN_FLIGHT):
                reader, writer = await asyncio.open_connection(c.server.host, c.server.port)
                writer.write(slow_head(c).encode())
                await writer.drain()
                held.append(writer)
            await until(lambda: app[api_app.IN_FLIGHT]["127.0.0.1"] == api_app.PRE_AUTH_IN_FLIGHT)
            r = await c.post("/v1/presence", data=b"{}")
            one_more = (r.status, (await r.json())["error"])
            for writer in held:
                writer.close()
            await until(lambda: not app[api_app.IN_FLIGHT])
            return one_more, await refused(await c.post("/v1/presence", data=b"{}"))
    one_more, after = run(go())
    assert one_more == (429, {"code": "rate_limited", "reason": "Too many requests: wait 1 s.", "args": {"n": 1},
                              "retry_after_s": 1})
    assert after == (401, "signature_missing")
