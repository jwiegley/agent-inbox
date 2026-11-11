"""Request signatures (C4, design §13.4): the three headers' strict grammar, the signature base, ECDSA on P-256 with
raw `r ‖ s` signatures, the window for `created` and the nonce cache.

The gateway checks a signed request in C4.3's order and stops at the first failure: the header grammar
(`parse_sig_headers`), `created` (`check_created`), the key, the body's digest (`check_digest`), the signature over
the base (`signature_base`, `verify_raw`), and last the nonce (`nonce_fresh`), so that only a verified request takes
a place in the cache. Nothing here logs: no nonce or signature ever appears in a log (design §12.9).
"""
import base64
import hashlib
import re
import sqlite3
from collections.abc import Mapping
from dataclasses import dataclass

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from agent_inbox.store import NONCES_KEPT_S
from agent_inbox.vocab import GatewayError

# The Content-Digest of no body, which every GET and every DELETE carries (C4.1).
EMPTY_DIGEST = "sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:"
CREATED_WINDOW_S = 60  # C4.3: `created` within ±60 s of the gateway's clock

# C4.1's three patterns, verbatim. `fullmatch` makes each exact, where `$` alone would let a trailing newline through.
_SIGNATURE_INPUT = re.compile(r'^inbox=\("@method" "@path" "@query" "content-digest"\);created=([0-9]{10});'
                              r'keyid="([A-Za-z0-9._:-]{1,120})";nonce="([A-Za-z0-9_-]{22})"$')
_SIGNATURE = re.compile(r"^inbox=:([A-Za-z0-9+/]{86}==):$")
_CONTENT_DIGEST = re.compile(r"^sha-256=:([A-Za-z0-9+/]{43}=):$")
_HEADERS = ("content-digest", "signature-input", "signature")  # C4.1's three, by their names in lowercase
_POINT = re.compile(r"[A-Za-z0-9_-]{87}")  # 65 bytes in base64url without padding


@dataclass(frozen=True)
class ParsedSig:
    """A request's three signature headers, as `parse_sig_headers` reads them."""
    keyid: str
    created: int  # Unix seconds
    nonce: str
    params: str  # the Signature-Input value after `inbox=`, byte for byte: the base's last line (C4.2)
    signature: bytes  # 64 raw bytes, r ‖ s
    digest: str  # the Content-Digest value whole, `sha-256=:…:`


def content_digest(body: bytes) -> str:
    """The Content-Digest value of `body`: the SHA-256 of its bytes in standard base64 with padding (C4.1)."""
    return f"sha-256=:{base64.b64encode(hashlib.sha256(body).digest()).decode('ascii')}:"


def check_digest(header: str, body: bytes) -> None:
    """Refuse a body whose digest, recomputed over its raw bytes, is not `header`, the Content-Digest value as sent
    (C4.3): `content_digest_mismatch`."""
    if header != content_digest(body):
        raise GatewayError("content_digest_mismatch")


def parse_sig_headers(headers: Mapping[str, str]) -> ParsedSig:
    """Read a request's three signature headers, whose names match in any case. A header absent is
    `signature_missing`; one given more than once, or whose value misses C4.1's pattern, is `signature_malformed`,
    since C4.1's headers each hold one member. The clock, the key, the digest and the signature are checked
    afterwards, in C4.3's order."""
    given: dict[str, list[str]] = {name: [] for name in _HEADERS}
    for name, value in headers.items():  # an aiohttp request's headers yield a repeated header once per value
        if name.lower() in given:
            given[name.lower()].append(value)
    if not all(given.values()):
        raise GatewayError("signature_missing")
    if any(len(values) > 1 for values in given.values()):
        raise GatewayError("signature_malformed")
    digest, signature_input, signature = (values[0] for values in given.values())
    params = _SIGNATURE_INPUT.fullmatch(signature_input)
    raw = _SIGNATURE.fullmatch(signature)
    if _CONTENT_DIGEST.fullmatch(digest) is None or params is None or raw is None:
        raise GatewayError("signature_malformed")
    created, keyid, nonce = params.groups()
    return ParsedSig(keyid=keyid, created=int(created), nonce=nonce, params=signature_input.removeprefix("inbox="),
                     signature=base64.b64decode(raw[1]), digest=digest)


def check_created(created: int, now: float) -> None:
    """Refuse a `created` more than 60 s before or after `now`: `signature_stale` (C4.3)."""
    if abs(now - created) > CREATED_WINDOW_S:
        raise GatewayError("signature_stale")


def signature_base(method: str, raw_path: str, raw_query: str, digest: str, params: str) -> bytes:
    """C4.2's signature base: five lines joined by LF, with none after the last. `raw_path` and `raw_query` are the
    request target as sent, percent-encoding and all, the query without its `?`; `digest` is the Content-Digest
    value and `params` the Signature-Input value after `inbox=`.

    A base must be ASCII (RFC 9421 §2.5), so a request target with any other character has none and its signature
    cannot verify: `signature_invalid`. aiohttp's C parser refuses such a target with 400 before any handler runs,
    but its pure-Python parser passes it on, an undecodable byte as a lone surrogate."""
    base = "\n".join((f'"@method": {method}', f'"@path": {raw_path}', f'"@query": ?{raw_query}',
                      f'"content-digest": {digest}', f'"@signature-params": {params}'))
    if not base.isascii():
        raise GatewayError("signature_invalid")
    return base.encode("ascii")


def verify_raw(point: bytes, signature: bytes, data: bytes) -> bool:
    """Whether `signature`, a raw `r ‖ s` of exactly 64 bytes, is the ECDSA signature over the SHA-256 of `data` by
    the P-256 key whose 65-byte uncompressed point is `point`: C4.1's `ecdsa-p256-sha256`. `point` is a key the
    gateway enrolled, so one that is not on the curve is a ValueError rather than a refusal."""
    if len(signature) != 64:  # else r ‖ 00 ‖ s, split after 32 bytes, would verify as r ‖ s
        return False
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)
    der = encode_dss_signature(int.from_bytes(signature[:32], "big"), int.from_bytes(signature[32:], "big"))
    try:
        key.verify(der, data, ec.ECDSA(hashes.SHA256()))
    except InvalidSignature:
        return False
    return True


def point_from_b64url(text: str) -> bytes:
    """The 65-byte point that `text` spells in base64url without padding, as a pairing's keys and its `pair:` key id
    carry it (C0.5, C6.2). Anything else is `malformed_key`: a value that is not text (it comes from a request body),
    a point not on P-256 (65 bytes can only be an uncompressed one, 04 ‖ x ‖ y), and a second spelling of a point,
    with a padding bit set, so that a key has one key id."""
    if not isinstance(text, str) or _POINT.fullmatch(text) is None:
        raise GatewayError("malformed_key")
    point = base64.urlsafe_b64decode(text + "=")
    if base64.urlsafe_b64encode(point).rstrip(b"=") != text.encode("ascii"):
        raise GatewayError("malformed_key")
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)
    except ValueError:
        raise GatewayError("malformed_key") from None
    return point


def nonce_fresh(db: sqlite3.Connection, keyid: str, nonce: str, now: float) -> bool:
    """Put `(keyid, nonce)` in the nonce cache and say whether it was fresh: True the first time in 600 s, False for
    a replay within them (C4.3). Call it only once the request's signature has verified, so that unsigned junk
    cannot fill the cache. An entry older than 600 s counts as gone, as `store.prune` deletes it, whether or not a
    prune has run. One statement, so it may run inside a transaction or outside one."""
    cursor = db.execute("INSERT INTO seen_nonces (keyid, nonce, seen_at) VALUES (?, ?, ?) "
                        "ON CONFLICT (keyid, nonce) DO UPDATE SET seen_at = excluded.seen_at WHERE seen_at < ?",
                        (keyid, nonce, now, now - NONCES_KEPT_S))
    return cursor.rowcount == 1  # 0 when the entry was live, so the conflict changed nothing
