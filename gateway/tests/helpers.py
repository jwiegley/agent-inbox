"""Helpers the test modules share. Each name is added by the task that first needs it and reused, never redefined."""
import asyncio
import base64

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from agent_inbox.sigs import content_digest, signature_base


def run(coro):
    """Drive a coroutine to its result: there is no pytest-asyncio, so async code is tested through this."""
    return asyncio.run(coro)


# C12's test keys, the private scalars 1, 2 and 3, which must never be used for anything but tests. Scalar 1 signs
# vector S1 and is P1's sig_key, 2 is P1's roster_key, and 3 is P1's leaf key.
TEST_SCALARS = (1, 2, 3)


def point_of(scalar: int) -> bytes:
    """The 65-byte uncompressed point of the P-256 key whose private scalar is `scalar`."""
    key = ec.derive_private_key(scalar, ec.SECP256R1())
    return key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)


def b64url(point: bytes) -> str:
    """`point` in base64url without padding, as a pairing's keys and its `pair:` key id carry it (C0.5, C6.2)."""
    return base64.urlsafe_b64encode(point).rstrip(b"=").decode("ascii")


def sign_headers(method: str, path: str, query: str, body: bytes, keyid: str, scalar: int, created: int,
                 nonce: str) -> dict[str, str]:
    """The three headers of C4.1 for a request signed as the app signs it, by the key whose private scalar is
    `scalar`. `path` and `query` are the request target as sent, the query without its `?`; `created` and `nonce`
    are the caller's. ECDSA here is randomized, so two calls with the same arguments give two signatures, each of
    which verifies."""
    digest = content_digest(body)
    params = f'("@method" "@path" "@query" "content-digest");created={created};keyid="{keyid}";nonce="{nonce}"'
    key = ec.derive_private_key(scalar, ec.SECP256R1())
    r, s = decode_dss_signature(key.sign(signature_base(method, path, query, digest, params),
                                         ec.ECDSA(hashes.SHA256())))
    signature = base64.b64encode(r.to_bytes(32, "big") + s.to_bytes(32, "big")).decode("ascii")
    return {"Content-Digest": digest, "Signature-Input": f"inbox={params}", "Signature": f"inbox=:{signature}:"}
