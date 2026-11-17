"""Web push's cryptography, with the `cryptography` library alone (C7.10; CC-88; the design of 2026-11-16, 10.2),
under its two RFCs: RFC 8291, by which a message is encrypted to one browser's subscription, so that the push service
that carries it reads none of it, and RFC 8292 (VAPID), by which that service knows who sends it.

`encrypt` makes RFC 8291's message body: one record of the `aes128gcm` content encoding (RFC 8188), under a P-256 key
and a salt that are made for that message and used for no other. `check_keys` says whether a subscription's two keys
are ones that a message can be encrypted to, and `b64u` and `unb64u` are the base64url in which a browser gives them.
`Vapid` holds the gateway's VAPID key and makes RFC 8292's `Authorization` header for a push service, its token
signed ES256 here, with no JWT library.

This module reads no store and logs nothing. A ValueError it raises says what was out of form, and never holds a key,
a secret or any part of a text.
"""
import base64
import json
import re
import secrets

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

RECORD_SIZE = 4096  # the header's record size, and the most that a push service takes as a message (RFC 8291, 4)
SALT_LEN = 16
POINT_LEN = 65  # a P-256 point uncompressed: 04, x and y
AUTH_LEN = 16  # a subscription's authentication secret
# What one record holds under a push service's 4,096 bytes: less 86 of header (the salt, 4 of record size, 1 of the
# key id's length and the sender's 65-byte point), 1 of delimiter and 16 of AES-GCM's tag.
PLAINTEXT_MOST = 3993
TOKEN_LIFE_S = 43200  # a VAPID token's `exp` is 12 hours after its making; RFC 8292, 2, allows 24 at most
TOKEN_REUSE_S = 3600  # one token is given to its audience for an hour, and then another is made

_LAST_RECORD = b"\x02"  # RFC 8188's delimiter of a message's last record, which a message of one record ends with
_B64U = re.compile(r"[A-Za-z0-9_-]*")


def b64u(data: bytes) -> str:
    """`data` in base64url without padding (RFC 4648, 5), as a `PushSubscription` spells its keys."""
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def unb64u(text: str) -> bytes:
    """The bytes that `text` spells in base64url without padding, read strictly: a ValueError for a character
    outside the alphabet, a `=` among them, for a length that no bytes give, and for a text that does not encode
    back to itself, a second spelling with a padding bit set, so that every value has one text. `text` is a str:
    whether a value of a request's body is one is the caller's to ask first."""
    if _B64U.fullmatch(text) is None or len(text) % 4 == 1:
        raise ValueError("not base64url without padding")
    data = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    if b64u(data) != text:
        raise ValueError("not base64url without padding")
    return data


def _browser_key(p256dh: bytes) -> ec.EllipticCurvePublicKey:
    """The public key that `p256dh` is: exactly 65 bytes that begin 04 and are a point on P-256, the uncompressed
    form in which a browser gives a subscription's key. Anything else is a ValueError, a compressed point too."""
    if len(p256dh) != POINT_LEN or p256dh[0] != 0x04:
        raise ValueError("p256dh is not a P-256 point in its 65 uncompressed bytes")
    try:
        return ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), p256dh)
    except ValueError:  # not on the curve
        raise ValueError("p256dh is not a point on P-256") from None


def check_keys(p256dh: bytes, auth: bytes) -> None:
    """Refuse a subscription's keys that no message can be encrypted to (RFC 8291, 3.1 and 3.2): a ValueError unless
    `p256dh` is 65 bytes, begins 04 and is a point on P-256, and `auth` is 16 bytes."""
    _browser_key(p256dh)
    if len(auth) != AUTH_LEN:
        raise ValueError("auth is not 16 bytes")


def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    """HKDF with SHA-256 (RFC 5869), extract and expand: `length` bytes from `ikm` under `salt` and `info`."""
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def encrypt(plaintext: bytes, p256dh: bytes, auth: bytes, *, salt: bytes | None = None,
            key: ec.EllipticCurvePrivateKey | None = None) -> bytes:
    """The message body of RFC 8291 for `plaintext`, to the subscription whose keys are `p256dh` and `auth`: one
    `aes128gcm` record after its header, which is the salt, the record size 4096 and the sender's public key as the
    key id. The sender's key and the salt are the message's own: with neither given, a fresh P-256 key and 16 fresh
    random bytes each time, and `salt` and `key` are given by the known-answer test alone, since a pair used twice
    would encrypt two messages under one key and nonce. A ValueError for keys that `check_keys` refuses, and for a
    plaintext over `PLAINTEXT_MOST`, which one record of 4,096 bytes does not hold.

        shared  = ECDH(sender's private key, p256dh)
        ikm     = HKDF(salt = auth, ikm = shared, info = "WebPush: info" 00 p256dh sender_public, 32 bytes)
        cek     = HKDF(salt = salt, ikm = ikm, info = "Content-Encoding: aes128gcm" 00, 16 bytes)
        nonce   = HKDF(salt = salt, ikm = ikm, info = "Content-Encoding: nonce" 00, 12 bytes)
        record  = AES-128-GCM(cek, nonce, plaintext 02, no associated data)
        message = salt (16) | 4096 in 4 bytes, big-endian | 65 in 1 byte | sender_public (65) | record
    """
    check_keys(p256dh, auth)
    if len(plaintext) > PLAINTEXT_MOST:
        raise ValueError(f"the plaintext is over the {PLAINTEXT_MOST} bytes that one record holds")
    salt = secrets.token_bytes(SALT_LEN) if salt is None else salt
    key = ec.generate_private_key(ec.SECP256R1()) if key is None else key
    sender_public = key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    shared = key.exchange(ec.ECDH(), _browser_key(p256dh))
    ikm = _hkdf(auth, shared, b"WebPush: info\x00" + p256dh + sender_public, 32)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    record = AESGCM(cek).encrypt(nonce, plaintext + _LAST_RECORD, None)
    return salt + RECORD_SIZE.to_bytes(4, "big") + bytes([POINT_LEN]) + sender_public + record


def _compact(value: dict) -> bytes:
    """`value` as compact JSON, its keys in the order they were given: the form of a token's header and claims."""
    return json.dumps(value, separators=(",", ":")).encode("ascii")


class Vapid:
    """The gateway's VAPID key and what it says to a push service (RFC 8292; C7.10): `public_b64`, the key's public
    point, 65 uncompressed bytes in 87 characters of base64url, which a browser subscribes under, and
    `authorization`, the header by which a push service knows that a message is this sender's. `contact` is the
    token's `sub`, `push_contact`. What a push service learns from it is that contact and the public key. One token
    is kept for each audience, so what is kept grows with the push services that are sent to and with nothing else.
    `repr` shows the public key's first eight characters, and nothing here shows the private key."""

    def __init__(self, key: ec.EllipticCurvePrivateKey, contact: str) -> None:
        """Hold `key` and `contact`, and spell the public point once."""
        self._key = key
        self._contact = contact
        self.public_b64 = b64u(key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint))
        self._tokens: dict[str, tuple[float, str]] = {}  # an audience's token, and when it was made

    def __repr__(self) -> str:
        """The public key's first eight characters: enough to tell two keys apart in a log, and none of the
        private key."""
        return f"Vapid({self.public_b64[:8]}...)"

    def _token(self, audience: str, now: float) -> str:
        """A token for `audience` made at `now`: RFC 7515's compact form, `b64u(header).b64u(claims).b64u(signature)`,
        the header `{"typ":"JWT","alg":"ES256"}`, the claims `aud`, `exp` (`TOKEN_LIFE_S` after `now`'s whole
        second) and `sub` in that order, and the signature ECDSA P-256 over SHA-256 of the first two parts joined by
        `.`, as `r || s` of 32 bytes each (RFC 7518, 3.4), not the DER that the library signs in."""
        head = b64u(_compact({"typ": "JWT", "alg": "ES256"}))
        claims = b64u(_compact({"aud": audience, "exp": int(now) + TOKEN_LIFE_S, "sub": self._contact}))
        r, s = decode_dss_signature(self._key.sign(f"{head}.{claims}".encode("ascii"), ec.ECDSA(hashes.SHA256())))
        return f"{head}.{claims}.{b64u(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"

    def authorization(self, audience: str, now: float) -> str:
        """The `Authorization` header's value for a push to `audience`, the endpoint's origin, at `now`:
        `vapid t=<token>, k=<public_b64>` (RFC 8292, 3). The audience's token is the one made for it last, given
        again until `TOKEN_REUSE_S` have passed since it was made; a new one is made then, and also where `now` is
        before that making, a clock that stepped back, since such a token's age is not known."""
        kept = self._tokens.get(audience)
        if kept is None or not 0 <= now - kept[0] < TOKEN_REUSE_S:
            kept = self._tokens[audience] = (now, self._token(audience, now))
        return f"vapid t={kept[1]}, k={self.public_b64}"
