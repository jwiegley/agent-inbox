import asyncio
import json
import re
import shutil
import socket
import stat
from contextlib import suppress

import aiohttp
import pytest
from aiohttp.test_utils import TestServer
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from agent_inbox.cli import main
from agent_inbox.config import load_config, new_vapid_key_text, vapid_key_of
from agent_inbox.devfleet import fakepush
from agent_inbox.devfleet.fleet import FleetError
from agent_inbox.notify import webpush
from tests.helpers import CTX_NOW, PUSH_CONTACT, a_vapid, make_ctx, run
from tests.test_fakeha import free_port
from tests.test_webpush import AUTH, MESSAGE, PLAINTEXT, UA_PRIVATE, UA_PUBLIC, key_of, raw

HOME = "http://127.0.0.1:7446"
PAYLOAD = {"v": 1, "kind": "test", "tag": "0123456789abcdef", "title": "Agent inbox", "body": "x", "level": "active",
           "path": "/stream", "badge": 0, "at": "2026-11-07T22:20:10.000Z"}


def dev(tmp_path):
    return make_ctx(tmp_path, "dev").cfg


def sealed(sub, vapid, payload=PAYLOAD, now=CTX_NOW, audience=HOME, **over):
    """What the gateway sends to `sub` for `payload`: the encrypted body, and its headers with `over` applied."""
    body = webpush.encrypt(json.dumps(payload).encode(), webpush.unb64u(sub["p256dh"]), webpush.unb64u(sub["auth"]))
    headers = {"TTL": "86400", "Topic": payload["tag"], "Urgency": "high", "Content-Encoding": "aes128gcm",
               "Authorization": vapid.authorization(audience, now), **over}
    return body, {name: value for name, value in headers.items() if value is not None}


def token_of(sub):
    return sub["endpoint"].rpartition("/")[2]


def told(cfg):
    last = fakepush.calls(cfg)[-1]
    return last["status"], last["problem"], last["payload"]


def test_a_subscription_is_the_fakes_own_and_its_private_half_stays_in_the_state_directory(tmp_path):
    cfg = dev(tmp_path)
    sub = fakepush.new_subscription(cfg)
    assert list(sub) == ["endpoint", "p256dh", "auth"] and (len(sub["p256dh"]), len(sub["auth"])) == (87, 22)
    assert re.fullmatch(r"http://127\.0\.0\.1:7446/push/[A-Za-z0-9_-]{22}", sub["endpoint"])
    webpush.check_keys(webpush.unb64u(sub["p256dh"]), webpush.unb64u(sub["auth"]))
    kept = cfg.state_dir / fakepush.KEYS
    assert stat.S_IMODE(kept.stat().st_mode) == 0o600 and stat.S_IMODE(kept.parent.stat().st_mode) == 0o700
    assert fakepush.new_subscription(cfg, port=50123)["endpoint"].startswith("http://127.0.0.1:50123/push/")
    assert len(json.loads(kept.read_text())) == 2
    for port in (0, 65536):
        with pytest.raises(FleetError, match="1 to 65535"):
            fakepush.new_subscription(cfg, port=port)
    assert len(json.loads(kept.read_text())) == 2           # and nothing was kept for an endpoint of no port
    shutil.rmtree(cfg.state_dir / "fleet")                  # what `dev-fleet reset` removes
    assert fakepush.calls(cfg) == []
    with pytest.raises(FleetError, match="--env dev"):
        fakepush.new_subscription(make_ctx(tmp_path / "prod").cfg)


def test_the_fake_opens_what_it_is_sent_records_it_without_the_token_and_answers_201(tmp_path):
    cfg, vapid = dev(tmp_path), a_vapid()
    sub = fakepush.new_subscription(cfg)
    body, headers = sealed(sub, vapid)
    assert fakepush.take(cfg, token_of(sub), headers, body, audience=HOME, now=CTX_NOW) == (201, {})
    (call,) = fakepush.calls(cfg)
    assert {key: call[key] for key in call if key != "at"} == {
        "token": token_of(sub), "status": 201, "ttl": 86400, "topic": PAYLOAD["tag"], "urgency": "high",
        "vapid": "ok", "payload": PAYLOAD, "problem": None}
    written = (cfg.state_dir / fakepush.RECORD).read_text()
    assert "vapid t=" not in written and headers["Authorization"].split("t=")[1].split(",")[0] not in written


@pytest.mark.parametrize("status, retry, headers", [(201, None, {}), (404, None, {}), (410, None, {}),
                                                    (429, 30, {"Retry-After": "30"}), (429, None, {})])
def test_the_fake_answers_what_it_was_told_to(tmp_path, status, retry, headers):
    cfg, vapid = dev(tmp_path), a_vapid()
    sub = fakepush.new_subscription(cfg)
    fakepush.answer_with(cfg, status, retry)
    for _ in range(2):                                      # until it is told otherwise
        assert fakepush.take(cfg, token_of(sub), *reversed(sealed(sub, vapid)), audience=HOME, now=CTX_NOW) == (
            status, headers)
    assert told(cfg) == (status, None, PAYLOAD)             # it opened the body whatever it then answered
    fakepush.answer_with(cfg, 201)
    assert fakepush.take(cfg, token_of(sub), *reversed(sealed(sub, vapid)), audience=HOME, now=CTX_NOW)[0] == 201
    with pytest.raises(FleetError):
        fakepush.answer_with(cfg, 500)


def test_the_fake_refuses_what_no_push_service_would_take(tmp_path):
    cfg, vapid = dev(tmp_path), a_vapid()
    sub, other = fakepush.new_subscription(cfg), fakepush.new_subscription(cfg)
    def answer(body, headers, token=None, now=CTX_NOW):
        status, _ = fakepush.take(cfg, token or token_of(sub), headers, body, audience=HOME, now=now)
        assert told(cfg) == (status, told(cfg)[1], None)    # nothing of a refused call is kept as a payload
        return status, told(cfg)[1]
    body, headers = sealed(sub, vapid)
    assert answer(body, headers, token="A" * 22) == (404, "token")
    assert answer(*sealed(sub, vapid, **{"Content-Encoding": "aesgcm"})) == (400, "encoding")
    assert answer(*sealed(sub, vapid, TTL=None)) == (400, "encoding")
    assert answer(*sealed(sub, vapid, TTL="soon")) == (400, "encoding")
    assert answer(*sealed(sub, vapid, Authorization=None)) == (403, "vapid")
    assert answer(*sealed(sub, vapid, audience="https://fcm.googleapis.com")) == (403, "vapid")
    assert answer(body, headers, now=CTX_NOW + 43201) == (403, "vapid")                    # the token has run out
    stolen = headers["Authorization"].replace(vapid.public_b64, a_vapid().public_b64)
    assert answer(body, {**headers, "Authorization": stolen}) == (403, "vapid")            # another key's `k`
    assert answer(sealed(other, vapid)[0], headers) == (400, "decrypt")                    # sealed for another browser
    blob = webpush.encrypt(b"[1]", webpush.unb64u(sub["p256dh"]), webpush.unb64u(sub["auth"]))
    assert answer(blob, headers) == (400, "payload")


def test_decrypt_opens_rfc_8291s_own_message_and_nothing_else(monkeypatch):
    message, key, auth = raw(MESSAGE), key_of(UA_PRIVATE), raw(AUTH)     # Appendix A, from the browser's side
    assert fakepush.decrypt(message, key, auth) == PLAINTEXT
    for changed in (b"", message[:20], message[:85], message[:102],      # shorter than a header and one record
                    message[:20] + b"\x40" + message[21:],                # a key id of 64 bytes
                    message[:21] + b"\x04" + b"\x01" * 64 + message[86:],  # a key id that is no point on P-256
                    message[:21] + b"\x02" + message[22:],                # nor an uncompressed one
                    message[:16] + (57).to_bytes(4, "big") + message[20:],   # a record size its 58 bytes pass
                    message[:-1] + bytes([message[-1] ^ 1]),             # changed on its way
                    message[:15] + bytes([message[15] ^ 1]) + message[16:]):     # another salt
        with pytest.raises(ValueError):
            fakepush.decrypt(changed, key, auth)
    with pytest.raises(ValueError):
        fakepush.decrypt(message, key, auth[:-1] + b"\x00")              # another subscription's secret
    monkeypatch.setattr(webpush, "_LAST_RECORD", b"\x02\x00\x00\x00")   # a sender that pads, as RFC 8188 lets it
    assert fakepush.decrypt(webpush.encrypt(PLAINTEXT, raw(UA_PUBLIC), auth), key, auth) == PLAINTEXT
    for delimiter in (b"", b"\x01", b"\x00"):                            # no last record's delimiter
        monkeypatch.setattr(webpush, "_LAST_RECORD", delimiter)
        with pytest.raises(ValueError):
            fakepush.decrypt(webpush.encrypt(PLAINTEXT, raw(UA_PUBLIC), auth), key, auth)


def test_a_token_is_held_to_rfc_8292s_header_its_claims_and_its_one_form(tmp_path):
    cfg, key = dev(tmp_path), vapid_key_of(new_vapid_key_text())
    sub, vapid = fakepush.new_subscription(cfg), webpush.Vapid(key, PUSH_CONTACT)
    body, headers = sealed(sub, vapid)
    def answer(authorization, now=CTX_NOW):
        fakepush.take(cfg, token_of(sub), {**headers, "Authorization": authorization}, body, audience=HOME, now=now)
        last = fakepush.calls(cfg)[-1]
        return last["status"], last["vapid"], last["problem"]
    def token(claims, header=None):
        """A token that `key` signed, whatever it says: `header` and `claims` as RFC 7515's compact form."""
        head, said = (webpush.b64u(json.dumps(part, separators=(",", ":")).encode())
                      for part in (header or {"typ": "JWT", "alg": "ES256"}, claims))
        r, s = decode_dss_signature(key.sign(f"{head}.{said}".encode(), ec.ECDSA(hashes.SHA256())))
        signature = webpush.b64u(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
        return f"vapid t={head}.{said}.{signature}, k={vapid.public_b64}"
    good = {"aud": HOME, "exp": int(CTX_NOW) + 60, "sub": PUSH_CONTACT}
    taken, refused = (201, "ok", None), (403, "refused", "vapid")
    assert answer(headers["Authorization"]) == taken and answer(token(good)) == taken
    assert answer(headers["Authorization"], now=CTX_NOW - 43200) == taken        # `exp` 86,400 s on: the most
    assert answer(headers["Authorization"], now=CTX_NOW - 43201) == refused      # and a second more
    assert answer(token(good | {"exp": int(CTX_NOW)})) == refused                # not after now
    assert answer(token(good | {"sub": "https://example.invalid/contact"})) == taken
    for claims in (good | {"sub": "ftp://example.invalid"}, good | {"sub": None}, good | {"exp": str(good["exp"])},
                   good | {"exp": True}, good | {"aud": [HOME]}, good | {"aud": HOME + "/"}, [good]):
        assert answer(token(claims)) == refused
    for header in ({"typ": "JWT", "alg": "none"}, {"alg": "ES256"}, {"typ": "JWT", "alg": "ES256", "kid": "1"}):
        assert answer(token(good, header)) == refused                            # signed, and no ES256 JWT's header
    t, k = token(good).removeprefix("vapid t=").split(", k=")
    for authorization in (f"vapid k={k}, t={t}", f"Vapid t={t}, k={k}", f"vapid t={t},k={k}", f"WebPush {t}",
                          f"vapid t={t}, k={k[:-1]}", f"vapid t={t[:-1]}, k={k}", f"vapid t={t}x, k={k}", "",
                          f"vapid t={t}, k={k}, x=1", f"Bearer vapid t={t}, k={k}", f"vapid t={t}, k={k} "):
        assert answer(authorization) == refused
    written = (cfg.state_dir / fakepush.RECORD).read_text()
    assert t not in written and k not in written and "vapid t=" not in written


def test_a_ttl_is_whole_seconds_alone_and_only_a_429_carries_a_retry_after(tmp_path):
    cfg, vapid = dev(tmp_path), a_vapid()
    sub = fakepush.new_subscription(cfg)
    def answer(**over):
        got = fakepush.take(cfg, token_of(sub), *reversed(sealed(sub, vapid, **over)), audience=HOME, now=CTX_NOW)
        return got, fakepush.calls(cfg)[-1]["ttl"], told(cfg)[1]
    for ttl, number in (("0", 0), ("60", 60), ("0060", 60), ("4294967295", 4294967295)):
        assert answer(TTL=ttl) == ((201, {}), number, None)
    for ttl in ("", "-1", "+60", "1.5", " 60", "60 ", "6 0", "0x3c", "\u0663", "\u00b2", "1" * 11, "1" * 5000):
        assert answer(TTL=ttl) == ((400, {}), None, "encoding")
    for status in (201, 404, 410):
        fakepush.answer_with(cfg, status, 30)               # kept, and sent with a 429 alone
        assert answer() == ((status, {}), 86400, None)
        assert json.loads((cfg.state_dir / fakepush.ANSWER).read_text()) == {"status": status, "retry_after": 30}
    fakepush.answer_with(cfg, 429, 0)
    assert answer() == ((429, {"Retry-After": "0"}), 86400, None)
    assert stat.S_IMODE((cfg.state_dir / fakepush.ANSWER).stat().st_mode) == 0o600
    assert stat.S_IMODE((cfg.state_dir / fakepush.RECORD).stat().st_mode) == 0o600


def test_the_served_fake_takes_a_post_to_its_one_route(tmp_path):
    cfg, vapid = dev(tmp_path), a_vapid()
    async def go():
        async with TestServer(fakepush.app(cfg)) as served, aiohttp.ClientSession() as http:
            home = f"http://127.0.0.1:{served.port}"
            sub = fakepush.new_subscription(cfg, port=served.port)
            body, headers = sealed(sub, vapid, audience=home, now=fakepush.time.time())
            async with http.get(sub["endpoint"]) as reply:
                assert reply.status == 405                  # POST alone
            async with http.post(home + "/elsewhere", data=body, headers=headers) as reply:
                assert reply.status == 404
            async with http.post(sub["endpoint"], data=body, headers=headers) as reply:
                return reply.status
    assert run(go()) == 201 and told(cfg) == (201, None, PAYLOAD) and len(fakepush.calls(cfg)) == 1


def test_serving_listens_on_the_fakes_port_until_it_is_cancelled(tmp_path, monkeypatch):
    cfg, vapid = dev(tmp_path), a_vapid()
    monkeypatch.setattr(fakepush, "PORT", free_port())      # not 7446, which a running fleet may hold
    home = f"http://127.0.0.1:{fakepush.PORT}"
    sub = fakepush.new_subscription(cfg, port=fakepush.PORT)
    body, headers = sealed(sub, vapid, audience=home, now=fakepush.time.time())

    async def go():
        serving = asyncio.create_task(fakepush.serve(cfg))
        try:
            async with aiohttp.ClientSession() as http:
                for _ in range(6000):                       # until it listens: a positive wait
                    assert not serving.done(), serving.exception()
                    with suppress(aiohttp.ClientConnectionError):
                        async with http.post(sub["endpoint"], data=body, headers=headers) as reply:
                            return reply.status
                    await asyncio.sleep(0.01)
        finally:
            serving.cancel()
            with suppress(asyncio.CancelledError):
                await serving
    assert run(go()) == 201 and told(cfg) == (201, None, PAYLOAD) and len(fakepush.calls(cfg)) == 1
    with socket.socket() as again:                          # and its port is free once it has stopped
        again.bind(("127.0.0.1", fakepush.PORT))


def test_serve_listens_on_the_port_it_is_given(tmp_path):
    cfg, vapid, port = dev(tmp_path), a_vapid(), free_port()
    assert port != fakepush.PORT                            # a port of the test's own: the module's stands as it is
    home = f"http://127.0.0.1:{port}"
    sub = fakepush.new_subscription(cfg, port=port)
    body, headers = sealed(sub, vapid, audience=home, now=fakepush.time.time())

    async def go():
        serving = asyncio.create_task(fakepush.serve(cfg, port))
        try:
            async with aiohttp.ClientSession() as http:
                for _ in range(6000):                       # until it listens: a positive wait
                    assert not serving.done(), serving.exception()
                    with suppress(aiohttp.ClientConnectionError):
                        async with http.post(sub["endpoint"], data=body, headers=headers) as reply:
                            return reply.status
                    await asyncio.sleep(0.01)
        finally:
            serving.cancel()
            with suppress(asyncio.CancelledError):
                await serving
    assert run(go()) == 201 and told(cfg) == (201, None, PAYLOAD) and len(fakepush.calls(cfg)) == 1
    with socket.socket() as again:                          # and that port is free once it has stopped
        again.bind(("127.0.0.1", port))
    for no_port in (0, 65536):                              # a port that no listener has is refused, and nothing served
        with pytest.raises(FleetError, match="1 to 65535"):
            run(fakepush.serve(cfg, no_port))
    assert len(fakepush.calls(cfg)) == 1


ENTRIES = [fakepush.new_subscription, fakepush.calls, fakepush.app, lambda cfg: fakepush.answer_with(cfg, 201),
           lambda cfg: fakepush.take(cfg, "A" * 22, {}, b"", audience=HOME, now=CTX_NOW),
           lambda cfg: run(fakepush.serve(cfg))]


@pytest.mark.parametrize("entry", ENTRIES)
def test_every_entry_of_the_fake_refuses_productions_configuration_and_writes_nothing(tmp_path, entry):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    with pytest.raises(FleetError, match="--env dev"):
        entry(load_config("prod", state_dir=tmp_path))
    assert [path.name for path in tmp_path.iterdir()] == ["gateway.toml"]


def test_the_push_command_makes_a_subscription_sets_the_answer_and_prints_the_record(tmp_path, capsys, monkeypatch):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    command = ["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "push"]
    assert main([*command, "--new"]) == 0
    sub = json.loads(capsys.readouterr().out)
    assert list(sub) == ["endpoint", "p256dh", "auth"] and ":7446/push/" in sub["endpoint"]
    assert main([*command, "--new", "--port", "50123"]) == 0 and ":50123/push/" in capsys.readouterr().out
    assert main([*command, "--answer", "429", "--retry-after", "30"]) == 0 and capsys.readouterr().out == ""
    assert json.loads((tmp_path / fakepush.ANSWER).read_text()) == {"status": 429, "retry_after": 30}
    assert main([*command, "--calls"]) == 0 and capsys.readouterr().out == ""              # nothing was sent yet
    for words, why in ((["--new", "--calls"], "takes one of --new, --answer and --calls"),
                       (["--retry-after", "3"], "--retry-after goes with --answer")):
        assert main([*command, *words]) == 1
        said = capsys.readouterr()
        assert why in said.err and said.out == ""
    with pytest.raises(SystemExit):
        main([*command, "--answer", "500"])                 # argparse's own: not one of the four
    served = []
    async def serve(cfg, port=None):
        served.append(cfg.state_dir)
        raise KeyboardInterrupt
    monkeypatch.setattr(fakepush, "serve", serve)
    assert main(command) == 0 and served == [tmp_path]
    (tmp_path / "prod").mkdir()
    (tmp_path / "prod" / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    assert main(["--env", "prod", "--state-dir", str(tmp_path / "prod"), "dev-fleet", "push", "--new"]) == 1
    assert "--env dev" in capsys.readouterr().err


def push_command(tmp_path, monkeypatch):
    """`dev-fleet push` on a development state directory of the test's own, its serving stubbed: the command's
    words, and the list that takes each start's state directory and the port it was given, None for none."""
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    served = []

    async def serve(cfg, port=None):
        served.append((cfg.state_dir, port))
        raise KeyboardInterrupt                             # Ctrl-C

    monkeypatch.setattr(fakepush, "serve", serve)
    return ["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "push"], served


def test_port_without_new_serves_there(tmp_path, capsys, monkeypatch):
    command, served = push_command(tmp_path, monkeypatch)
    port = free_port()
    assert main([*command, "--port", str(port)]) == 0 and served == [(tmp_path, port)]
    said = capsys.readouterr()
    assert (said.out, said.err) == ("", "")
    assert main(command) == 0 and served[1:] == [(tmp_path, None)]     # and with no port given, on the fake's own
    assert not (tmp_path / "fleet").exists()                # no subscription was made: --port alone is not --new


def test_port_with_answer_or_calls_is_refused(tmp_path, capsys, monkeypatch):
    command, served = push_command(tmp_path, monkeypatch)
    for words in (["--answer", "429", "--port", "50123"], ["--calls", "--port", "50123"],
                  ["--answer", "429", "--retry-after", "30", "--port", "50123"]):
        assert main([*command, *words]) == 1
        said = capsys.readouterr()
        assert said.err == "dev-fleet push: --port goes with --new\n" and said.out == ""
    assert served == [] and not (tmp_path / fakepush.ANSWER).exists()  # nothing served, and no answer set
