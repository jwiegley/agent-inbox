"""Web push's cryptography, with the `cryptography` library alone (C7.10; CC-88; the design of 2026-11-16, 10.2),
under its two RFCs: RFC 8291, by which a message is encrypted to one browser's subscription, so that the push service
that carries it reads none of it, and RFC 8292 (VAPID), by which that service knows who sends it.

`encrypt` makes RFC 8291's message body: one record of the `aes128gcm` content encoding (RFC 8188), under a P-256 key
and a salt that are made for that message and used for no other. `check_keys` says whether a subscription's two keys
are ones that a message can be encrypted to, and `b64u` and `unb64u` are the base64url in which a browser gives them.

This module reads no store and logs nothing. A ValueError it raises says what was out of form, and never holds a key,
a secret or any part of a text.
"""
import base64
import re
import secrets

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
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
