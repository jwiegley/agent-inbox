"""The development fleet's fake push service (the design of 2026-11-16, section 11; C4.6, CC-92), so that web push
runs end to end on the development gateway, its encryption and its token read from the receiving side, and no real
push service is ever called from development.

- **Its subscriptions** (`new_subscription`) are its own, in the shape a browser's `PushSubscription` has: an
  endpoint on the fake, `http://127.0.0.1:<port>/push/<token>`, which a development gateway takes (C7.10's Hosts),
  and the two keys a message is encrypted to. A test stubs a browser's `PushManager.subscribe` with one.
- **Its port** is `PORT`, or the one it is given (`serve`, `dev-fleet push --port`): a subscription names the port
  it was made for, and the fake opens it on whatever port it is served.
- **Its three files**, under `<state>/fleet/push/`, each mode 0600 in a directory 0700, each written by this module
  alone: `subscriptions.json`, by token the private key and the `auth` of each subscription it has made, so that it
  can open what is sent to one; `answer.json`, `{"status", "retry_after"}`, what it answers from now on
  (`answer_with`); and `calls.jsonl`, its record. The private keys are those of test subscriptions, which no browser
  holds; they and the record exist only in a development state directory, and `dev-fleet reset` removes all three
  with the fleet's other files.
- **A call** (`take`) is judged as a push service judges one, in one order: the token, the content encoding and the
  TTL, the VAPID token (RFC 8292), verified under the key it names, and then, as no push service can, the body,
  opened with the subscription's own keys (`decrypt`, RFC 8291 from the receiving side) and read as the payload.
  What passes is answered as it was told to answer, 201 until it is told otherwise.
- **Its record** (`calls`), one line for each call, holds each payload in the clear, and the subscription's token,
  which is the fake's own. It holds no `Authorization` value: of the VAPID token it says `ok` or `refused`.
- **What is written here by hand**, from the two RFCs, with the `cryptography` library alone: the receiving side's
  two derivations and the token's check. They share with the sender (`notify.webpush`) only its base64url and its
  three sizes, so that a derivation that is wrong on either side opens nothing.
- **With no socket** (`poster`), it stands in for the gateway's one call, `pushcall.send`: the call is handed to
  `take` as the route hands it, at a clock's time, and its answer comes back as the call's own `Answer`.

It is development's alone: every entry refuses a production configuration (`fleet._development`), and it is reached
only from `dev-fleet push` and the tests."""
import asyncio
import json
import os
import re
import secrets
import time
from collections.abc import Awaitable, Callable, Mapping
from pathlib import Path

from aiohttp import web
from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from agent_inbox.clock import Clock, ts
from agent_inbox.config import Config, replace_file
from agent_inbox.devfleet import fleet
from agent_inbox.devfleet.fleet import FleetError
from agent_inbox.notify.pushcall import Answer, Endpoint, answered
from agent_inbox.notify.webpush import AUTH_LEN, POINT_LEN, SALT_LEN, b64u, unb64u

PORT = 7446  # the fake's one listener where it is given no other, on hera's loopback alone (C4.6)
RECORD = Path("fleet") / "push" / "calls.jsonl"  # under the state directory, as the two below
KEYS = Path("fleet") / "push" / "subscriptions.json"
ANSWER = Path("fleet") / "push" / "answer.json"
ANSWERS = (201, 404, 410, 429)  # what it can be told to answer: taken, gone twice over, and slow down
PROBLEMS = {"token": 404, "encoding": 400, "vapid": 403, "decrypt": 400, "payload": 400}  # a refusal's word and status

_PORT_MOST = 65535
_TOKEN_BYTES = 16  # a subscription's token: 22 characters of base64url
_HEADER_LEN = SALT_LEN + 4 + 1 + POINT_LEN  # the salt, the record size, the key id's length and the sender's point
_TAG_LEN = 16  # AES-GCM's
_SIGNATURE_LEN = 64  # ES256's `r || s`
_EXP_MOST_S = 86400  # a VAPID token's `exp` is at most 24 hours on (RFC 8292, 2)
# RFC 8030's `TTL`: a whole number of seconds, with no sign, no fraction and no space; ten digits hold any that a
# push service keeps a message for, and a longer run is read as none.
_TTL = re.compile(r"[0-9]{1,10}")
_VAPID = re.compile(r"vapid t=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+), k=([A-Za-z0-9_-]+)")
# What follows an endpoint's audience where it names the fake's route: `/push/<token>`, and a query or none.
_ROUTE = re.compile(r"/push/([^/?]+)(?:\?.*)?")


def _directory(cfg: Config) -> Path:
    """`<state>/fleet/push`, made mode 0700 where it is absent, and `fleet/` so where no fleet has made it yet."""
    path = cfg.state_dir / KEYS.parent
    for directory in (path.parent, path):
        directory.mkdir(mode=0o700, exist_ok=True)
    return path


def _read(cfg: Config, name: Path) -> dict | None:
    """The object that the file `name` of the fake's holds, None while there is no such file."""
    try:
        return json.loads((cfg.state_dir / name).read_text(encoding="ascii"))
    except FileNotFoundError:
        return None


def _write(cfg: Config, name: Path, value: dict) -> None:
    """Make `value` the file `name` of the fake's, mode 0600, whole or not at all (`config.replace_file`)."""
    _directory(cfg)
    replace_file(cfg.state_dir / name, (json.dumps(value) + "\n").encode("ascii"), 0o600)


def _point(key: ec.EllipticCurvePrivateKey) -> bytes:
    """`key`'s public point in its 65 uncompressed bytes."""
    return key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)


def _a_port(port: int) -> int:
    """`port`, where it is one that a listener can have and an endpoint can name, 1 to 65535; a FleetError for any
    other."""
    if not 1 <= port <= _PORT_MOST:
        raise FleetError(f"a port is 1 to {_PORT_MOST}, not {port}")
    return port


def new_subscription(cfg: Config, *, port: int = PORT) -> dict:
    """A subscription of the fake's own, as a browser's `PushSubscription` gives one: `{"endpoint", "p256dh",
    "auth"}`, the endpoint `http://127.0.0.1:<port>/push/<token>` with a token of 22 random characters of base64url,
    `p256dh` a new P-256 key's public point in 87 characters and `auth` 16 random bytes in 22. The key's private
    half and the `auth` are kept in `KEYS` under the token, so that the fake opens what is sent to it, on whatever
    port it is then served. A FleetError for a port that is not 1 to 65535, which no endpoint names."""
    fleet._development(cfg)
    _a_port(port)
    key, auth = ec.generate_private_key(ec.SECP256R1()), secrets.token_bytes(AUTH_LEN)
    token = b64u(secrets.token_bytes(_TOKEN_BYTES))
    kept = _read(cfg, KEYS) or {}
    kept[token] = {"key": b64u(key.private_numbers().private_value.to_bytes(32, "big")), "auth": b64u(auth)}
    _write(cfg, KEYS, kept)
    return {"endpoint": f"http://127.0.0.1:{port}/push/{token}", "p256dh": b64u(_point(key)), "auth": b64u(auth)}


def answer_with(cfg: Config, status: int, retry_after: int | None = None) -> None:
    """What the fake answers from now on to a call it has no problem with, kept in `ANSWER` until it is told
    otherwise: `status`, one of `ANSWERS`, any other a FleetError; and `retry_after`, the seconds that a 429 then
    carries as its `Retry-After`, None for a 429 without the header. No other status carries it."""
    fleet._development(cfg)
    if status not in ANSWERS:
        raise FleetError(f"the fake push service answers {', '.join(map(str, ANSWERS[:-1]))} or {ANSWERS[-1]}, "
                         f"not {status}")
    _write(cfg, ANSWER, {"status": status, "retry_after": retry_after})


def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    """HKDF with SHA-256 (RFC 5869): `length` bytes from `ikm` under `salt` and `info`."""
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def decrypt(message: bytes, key: ec.EllipticCurvePrivateKey, auth: bytes) -> bytes:
    """The plaintext of `message`, RFC 8291's message body, opened as the browser whose subscription holds `key`'s
    public point and `auth` opens it: the receiving side of `webpush.encrypt`. The salt, the record size and the
    sender's public key are read from the header, the message's first 86 bytes; the two derivations are the
    sender's, made with the receiver's private key; and the plaintext is returned without its delimiter, 02, and
    the zero padding that may follow it.

        shared = ECDH(key, sender_public)
        ikm    = HKDF(salt = auth, ikm = shared, info = "WebPush: info" 00 receiver_public sender_public, 32 bytes)
        cek    = HKDF(salt = salt, ikm = ikm, info = "Content-Encoding: aes128gcm" 00, 16 bytes)
        nonce  = HKDF(salt = salt, ikm = ikm, info = "Content-Encoding: nonce" 00, 12 bytes)

    A ValueError for a message it cannot open: one shorter than a header, a tag and a delimiter, a key id that is
    not 65 bytes or no point on P-256, more than the one record that a push message is, a record that the key does
    not open, sealed for another subscription or changed on its way, and a plaintext that does not end with the
    delimiter of a last record."""
    if len(message) < _HEADER_LEN + 1 + _TAG_LEN:
        raise ValueError("the message is shorter than a header and one record")
    salt, record_size = message[:SALT_LEN], int.from_bytes(message[SALT_LEN:SALT_LEN + 4], "big")
    id_len, sender_public, record = message[SALT_LEN + 4], message[SALT_LEN + 5:_HEADER_LEN], message[_HEADER_LEN:]
    if id_len != POINT_LEN or sender_public[0] != 0x04:
        raise ValueError("the key id is not a P-256 point in its 65 uncompressed bytes")
    if len(record) > record_size:
        raise ValueError("the message is more than one record")
    try:
        shared = key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), sender_public))
    except ValueError:  # not on the curve
        raise ValueError("the key id is not a point on P-256") from None
    ikm = _hkdf(auth, shared, b"WebPush: info\x00" + _point(key) + sender_public, 32)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    try:
        padded = AESGCM(cek).decrypt(nonce, record, None)
    except InvalidTag:
        raise ValueError("the record does not open under these keys") from None
    plaintext = padded.rstrip(b"\x00")
    if not plaintext.endswith(b"\x02"):
        raise ValueError("the record does not end as a message's last")
    return plaintext[:-1]


def _verified(authorization: str | None, audience: str, now: float) -> bool:
    """Whether `authorization` is RFC 8292's header for a push to `audience` at `now`: `vapid t=<jwt>, k=<key>` in
    that form, where `k` is a P-256 point in 87 characters of base64url; the token's signature, ES256 as `r || s`,
    verifies under `k`; its header is `{"typ": "JWT", "alg": "ES256"}`; and its claims hold `aud` equal to
    `audience`, a number `exp` after `now` and at most 86,400 s on, and a `sub` that begins `mailto:` or `https:`.
    Whose key `k` is, is not asked: the fake holds no VAPID key of anyone's."""
    found = _VAPID.fullmatch(authorization or "")
    if found is None:
        return False
    head, claims, signature, k = found.groups()
    try:
        point, signed = unb64u(k), unb64u(signature)
        if len(point) != POINT_LEN or point[0] != 0x04 or len(signed) != _SIGNATURE_LEN:
            return False
        r, s = int.from_bytes(signed[:32], "big"), int.from_bytes(signed[32:], "big")
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point).verify(
            encode_dss_signature(r, s), f"{head}.{claims}".encode("ascii"), ec.ECDSA(hashes.SHA256()))
        header, said = json.loads(unb64u(head)), json.loads(unb64u(claims))
    except (ValueError, RecursionError, InvalidSignature):
        return False
    if header != {"typ": "JWT", "alg": "ES256"} or not isinstance(said, dict):
        return False
    exp, sub = said.get("exp"), said.get("sub")
    return (said.get("aud") == audience and isinstance(exp, (int, float)) and now < exp <= now + _EXP_MOST_S
            and isinstance(sub, str) and sub.startswith(("mailto:", "https:")))


def _payload(plaintext: bytes) -> dict | None:
    """The JSON object that `plaintext` is, None where it is none."""
    try:
        value = json.loads(plaintext)
    except (ValueError, RecursionError):
        return None
    return value if isinstance(value, dict) else None


def _record(cfg: Config, entry: dict) -> None:
    """Add `entry` to the fake's record as one line of `RECORD`, the file mode 0600 since it holds payloads in the
    clear."""
    path = _directory(cfg) / RECORD.name
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600), "wb") as file:
        file.write((json.dumps(entry) + "\n").encode("ascii"))  # one write: a reader finds whole lines


def take(cfg: Config, token: str, headers: Mapping[str, str], body: bytes, *, audience: str,
         now: float) -> tuple[int, dict[str, str]]:
    """One call to `/push/<token>`, with `headers` and `body`, judged, recorded and answered: the status and the
    response's headers. `audience` is the origin the fake is served on, which a token's `aud` must name, and `now`
    the time the token is judged at. The first of these that holds is the call's problem, and its answer:

    - `token`, 404: a token that `KEYS` does not hold, no subscription of the fake's;
    - `encoding`, 400: a `Content-Encoding` other than `aes128gcm`, or a `TTL` that is absent or no whole number,
      one to ten digits and nothing else;
    - `vapid`, 403: an `Authorization` that does not verify for `audience` at `now` (`_verified`);
    - `decrypt`, 400: a body that the token's keys do not open (`decrypt`);
    - `payload`, 400: a plaintext that is no JSON object.

    A call with none is answered as `answer_with` last said, 201 before it said anything, a 429 with its
    `Retry-After` where it was given one; its body was opened and its payload recorded whatever that answer is.
    The record's line is `{"at", "token", "status", "ttl", "topic", "urgency", "vapid", "payload", "problem"}`:
    `ttl` the header as a number, None for one out of form; `topic` and `urgency` the headers as they came, None
    where absent; `vapid` `ok` or `refused`, judged for every call, whatever its problem; `payload` the object,
    None for a call with a problem; and `problem` its word, or None. No `Authorization` value is recorded."""
    fleet._development(cfg)
    kept = (_read(cfg, KEYS) or {}).get(token)
    ttl = headers.get("TTL")
    ttl = int(ttl) if ttl is not None and _TTL.fullmatch(ttl) else None
    vapid = _verified(headers.get("Authorization"), audience, now)
    problem, payload, answer = None, None, {}
    if kept is None:
        problem = "token"
    elif headers.get("Content-Encoding") != "aes128gcm" or ttl is None:
        problem = "encoding"
    elif not vapid:
        problem = "vapid"
    else:
        try:
            key = ec.derive_private_key(int.from_bytes(unb64u(kept["key"]), "big"), ec.SECP256R1())
            payload = _payload(decrypt(body, key, unb64u(kept["auth"])))
        except ValueError:
            problem = "decrypt"
        else:
            problem = "payload" if payload is None else None
    if problem is None:
        told = _read(cfg, ANSWER) or {"status": 201, "retry_after": None}
        status = told["status"]
        if status == 429 and told["retry_after"] is not None:
            answer = {"Retry-After": str(told["retry_after"])}
    else:
        status = PROBLEMS[problem]
    _record(cfg, {"at": ts(now), "token": token, "status": status, "ttl": ttl, "topic": headers.get("Topic"),
                  "urgency": headers.get("Urgency"), "vapid": "ok" if vapid else "refused", "payload": payload,
                  "problem": problem})
    return status, answer


def calls(cfg: Config) -> list[dict]:
    """The fake's record, oldest first; `[]` while there is none, as after `dev-fleet reset`."""
    fleet._development(cfg)
    try:
        text = (cfg.state_dir / RECORD).read_text(encoding="ascii")
    except FileNotFoundError:
        return []
    return [json.loads(line) for line in text.splitlines()]


def app(cfg: Config) -> web.Application:
    """The fake's one route, `POST /push/{token}`: each call is given to `take` with the audience
    `http://127.0.0.1:<port>`, the port being the one the call arrived on, read from the connection and not from
    the request's `Host`, and with the wall clock; the response is `take`'s status and headers, with no body. Any
    other method there is aiohttp's 405 and any other path its 404, neither recorded."""
    fleet._development(cfg)

    async def push(request: web.Request) -> web.Response:
        """One call to the route, judged, recorded and answered by `take`."""
        port = request.transport.get_extra_info("sockname")[1]
        status, headers = take(cfg, request.match_info["token"], request.headers, await request.read(),
                               audience=f"http://127.0.0.1:{port}", now=time.time())
        return web.Response(status=status, headers=headers)

    served = web.Application()
    served.router.add_post("/push/{token}", push)
    return served


def poster(cfg: Config, clock: Clock) -> Callable[[Endpoint, bytes, Mapping[str, str]], Awaitable[Answer]]:
    """`pushcall.send`'s stand-in with no socket: a call that takes what `send` takes and answers as the fake served
    at the endpoint's own origin would. A call to `/push/<token>` is handed to `take`, with the endpoint's audience
    for the fake's and `clock`'s time for the moment the token is judged at, so it is judged and recorded as any
    other, and its status and `Retry-After` come back as `send` gives them (`pushcall.answered`). An endpoint of
    any other path is the route's 404, and is not recorded, so that nothing of an address that is not the fake's
    reaches the record."""
    fleet._development(cfg)

    async def post(endpoint: Endpoint, body: bytes, headers: Mapping[str, str]) -> Answer:
        """One call to `endpoint`, judged, recorded and answered by `take`."""
        found = _ROUTE.fullmatch(endpoint.url.removeprefix(endpoint.audience))
        if found is None:
            return Answer(404)
        return answered(*take(cfg, found[1], headers, body, audience=endpoint.audience, now=clock.now()))

    return post


async def serve(cfg: Config, port: int | None = None) -> None:
    """Serve the fake on 127.0.0.1's `port` until cancelled, as `dev-fleet push` does until Ctrl-C: the port it is
    given, or with none the module's `PORT` as it stands at the call. A FleetError, with nothing served, for a port
    that is not 1 to 65535."""
    fleet._development(cfg)
    listen = _a_port(PORT if port is None else port)
    runner = web.AppRunner(app(cfg))
    await runner.setup()
    try:
        await web.TCPSite(runner, "127.0.0.1", listen).start()
        await asyncio.Event().wait()
    finally:
        await runner.cleanup()
