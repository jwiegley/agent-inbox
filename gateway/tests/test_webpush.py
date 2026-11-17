import base64

import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from agent_inbox.notify import webpush
from agent_inbox.notify.webpush import PLAINTEXT_MOST, b64u, check_keys, encrypt, unb64u

# RFC 8291, Appendix A: published values, checked with the cryptography library when this plan was written.
PLAINTEXT = b"When I grow up, I want to be a watermelon"
AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
AS_PUBLIC = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
UA_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
UA_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
SALT = "DGv6ra1nlYgDCS1FRnbzlw"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
MESSAGE = ("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK"
           "6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")


def raw(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def key_of(text):
    return ec.derive_private_key(int.from_bytes(raw(text), "big"), ec.SECP256R1())


def test_rfc_8291s_appendix_a_is_the_known_answer():
    made = encrypt(PLAINTEXT, raw(UA_PUBLIC), raw(AUTH), salt=raw(SALT), key=key_of(AS_PRIVATE))
    assert made == raw(MESSAGE) and b64u(made) == MESSAGE and len(made) == 144
    assert (made[:16], made[16:20], made[20], made[21:86]) == (raw(SALT), (4096).to_bytes(4, "big"), 65, raw(AS_PUBLIC))


def test_each_message_has_a_salt_and_a_key_of_its_own():
    first, second = (encrypt(PLAINTEXT, raw(UA_PUBLIC), raw(AUTH)) for _ in range(2))
    assert len(first) == len(second) == 144
    assert first[:16] != second[:16] and first[21:86] != second[21:86] and first[86:] != second[86:]
    for message in (first, second):
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), message[21:86])      # a point on the curve


def test_one_record_holds_3993_bytes_and_no_more():
    assert PLAINTEXT_MOST == 3993
    assert len(encrypt(b"", raw(UA_PUBLIC), raw(AUTH))) == 103
    assert len(encrypt(b"x" * 3993, raw(UA_PUBLIC), raw(AUTH))) == 4096
    with pytest.raises(ValueError):
        encrypt(b"x" * 3994, raw(UA_PUBLIC), raw(AUTH))


@pytest.mark.parametrize("p256dh, auth", [
    (raw(UA_PUBLIC)[:64], raw(AUTH)), (raw(UA_PUBLIC) + b"\x00", raw(AUTH)), (b"\x04" + b"\x01" * 64, raw(AUTH)),
    (b"\x02" + raw(UA_PUBLIC)[1:33], raw(AUTH)),            # the same point compressed: not what a browser gives
    (b"", raw(AUTH)), (raw(UA_PUBLIC), raw(AUTH)[:15]), (raw(UA_PUBLIC), raw(AUTH) + b"\x00"), (raw(UA_PUBLIC), b"")])
def test_a_key_that_is_no_uncompressed_point_or_an_auth_that_is_not_16_bytes_is_refused(p256dh, auth):
    with pytest.raises(ValueError):
        check_keys(p256dh, auth)
    with pytest.raises(ValueError):
        encrypt(PLAINTEXT, p256dh, auth)
    check_keys(raw(UA_PUBLIC), raw(AUTH))


def test_base64url_is_read_strictly():
    assert unb64u(SALT) == raw(SALT) and b64u(raw(SALT)) == SALT and unb64u("") == b""
    for text in (SALT + "=", SALT[:-1] + "+", SALT[:-1] + "/", SALT + " ", SALT[:-1] + "x", "A"):
        with pytest.raises(ValueError):
            unb64u(text)
