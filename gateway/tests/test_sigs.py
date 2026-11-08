# gateway/tests/test_sigs.py
import hashlib
import pytest
from agent_inbox.sigs import (EMPTY_DIGEST, content_digest, parse_sig_headers, signature_base, verify_raw,
                              point_from_b64url, check_created, nonce_fresh)
from agent_inbox.store import open_store
from agent_inbox.vocab import GatewayError
from tests.helpers import point_of, sign_headers
import base64
from agent_inbox.sigs import check_digest
from tests.helpers import TEST_SCALARS


@pytest.fixture(autouse=True)
def stores_closed_after_each_test(monkeypatch):
    """Close every store a test opens once the test ends, pass or fail, as test_store.py does: a connection the
    garbage collector closes at no fixed time fails whichever test runs then under `-W error`. The tests call
    `open_store` as written; for each test the name is bound to a wrapper that keeps what the real one returns."""
    opened = []
    real = open_store

    def open_and_keep(path):
        db = real(path)
        opened.append(db)
        return db

    monkeypatch.setitem(globals(), "open_store", open_and_keep)
    yield
    for db in opened:
        db.close()


S1_BODY = (b'{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,'
           b'"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",'
           b'"given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}')
S1 = {"Content-Digest": "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:",
      "Signature-Input": 'inbox=("@method" "@path" "@query" "content-digest");created=1794090005;'
                         'keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
      "Signature": "inbox=:3EpWDarkw3uWk4rHluHZqR5CD/s49oF+em/UBgQDQew40tiAne2zwdooZkazK16UX8bqL1v3GxzdLiKnHznAAw==:"}

def test_s1_vector_verifies():
    assert len(S1_BODY) == 250 and content_digest(S1_BODY) == S1["Content-Digest"]
    p = parse_sig_headers(S1)
    assert (p.keyid, p.created, p.nonce) == ("7c1e2b9a40d3.sig", 1794090005, "NmkxjQ3gLBio8-S9irAVuQ")
    base = signature_base("POST", "/v1/items/qna:2b3b5c56de32/answer", "", p.digest, p.params)
    assert len(base) == 285
    assert hashlib.sha256(base).hexdigest() == "4ccabcd09319bf1d7c909b039e424635a5f34fdc0186944d0e2ce8543d30bbfa"
    assert verify_raw(point_of(1), p.signature, base) and not verify_raw(point_of(1), p.signature, base + b"x")

def test_empty_body_digest():
    assert content_digest(b"") == EMPTY_DIGEST

@pytest.mark.parametrize("value", [
    'inbox=("@method" "@path" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
    'inbox=("@method" "@path" "@query" "content-digest");keyid="7c1e2b9a40d3.sig";created=1794090005;nonce="NmkxjQ3gLBio8-S9irAVuQ"',
    'inbox=("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="short"',
])
def test_header_grammar_is_strict(value):
    with pytest.raises(GatewayError) as e:
        parse_sig_headers({**S1, "Signature-Input": value})
    assert e.value.code == "signature_malformed"

def test_missing_header_and_stale_clock():
    with pytest.raises(GatewayError) as e:
        parse_sig_headers({k: v for k, v in S1.items() if k != "Signature"})
    assert e.value.code == "signature_missing"
    check_created(1794090005, 1794090065.0)
    with pytest.raises(GatewayError) as e:
        check_created(1794090005, 1794090066.0)
    assert e.value.code == "signature_stale"

def test_query_is_covered_and_helper_round_trips():
    h = sign_headers("GET", "/v1/sync", "after=0&limit=500", b"", "7c1e2b9a40d3.sig", 1, 1794090005,
                     "NmkxjQ3gLBio8-S9irAVuQ")
    p = parse_sig_headers(h)
    base = signature_base("GET", "/v1/sync", "after=0&limit=500", p.digest, p.params)
    assert b'"@query": ?after=0&limit=500\n' in base and verify_raw(point_of(1), p.signature, base)

def test_points():
    assert point_from_b64url("BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU") == point_of(1)
    with pytest.raises(GatewayError) as e:
        point_from_b64url("BA" + "A" * 85)
    assert e.value.code == "malformed_key"

def test_nonce_cache(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    assert nonce_fresh(db, "7c1e2b9a40d3.sig", "NmkxjQ3gLBio8-S9irAVuQ", 1794090005.0)
    assert not nonce_fresh(db, "7c1e2b9a40d3.sig", "NmkxjQ3gLBio8-S9irAVuQ", 1794090100.0)
    assert nonce_fresh(db, "7c1e2b9a40d3.roster", "NmkxjQ3gLBio8-S9irAVuQ", 1794090100.0)


# Beyond the brief's tests: the rest of what this task produces, and the strict edges of C4.1, C4.3 and RFC 9421.

S1_PATH = "/v1/items/qna:2b3b5c56de32/answer"
S1_PARAMS = S1["Signature-Input"].removeprefix("inbox=")
S1_KEY = "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"


def test_check_digest_takes_only_the_body_s_own_digest_as_spelled():
    check_digest(S1["Content-Digest"], S1_BODY)
    check_digest(EMPTY_DIGEST, b"")
    padding_bit_set = S1["Content-Digest"].replace("1zY=:", "1zZ=:")
    assert base64.b64decode(padding_bit_set[9:-1]) == base64.b64decode(S1["Content-Digest"][9:-1])
    for header, body in ((S1["Content-Digest"], S1_BODY + b" "), (EMPTY_DIGEST, S1_BODY), (padding_bit_set, S1_BODY)):
        with pytest.raises(GatewayError) as e:
            check_digest(header, body)
        assert e.value.code == "content_digest_mismatch"


def test_the_test_scalars_give_c12s_points():
    s1_key = bytes.fromhex("046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2"
                           "964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")
    p1_roster = point_from_b64url("BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0E"
                                  "ApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E")
    p1_leaf = bytes.fromhex("045ecbe4d1a6330a44c8f7ef951d4bf165e6c6b721efada985fb41661bc6e7fd6c"
                            "8734640c4998ff7e374b06ce1a64a2ecd82ab036384fb83d9a79b127a27d5032")
    assert [point_of(scalar) for scalar in TEST_SCALARS] == [s1_key, p1_roster, p1_leaf]


def test_the_helper_writes_s1_s_headers_and_a_signature_that_verifies():
    h = sign_headers("POST", S1_PATH, "", S1_BODY, "7c1e2b9a40d3.sig", 1, 1794090005, "NmkxjQ3gLBio8-S9irAVuQ")
    assert set(h) == set(S1)
    assert (h["Content-Digest"], h["Signature-Input"]) == (S1["Content-Digest"], S1["Signature-Input"])
    p = parse_sig_headers(h)
    assert verify_raw(point_of(1), p.signature, signature_base("POST", S1_PATH, "", p.digest, p.params))


def test_created_is_checked_within_60_s_either_side():
    check_created(1794090005, 1794089945.0)
    for now in (1794089944.0, 1794090065.5):
        with pytest.raises(GatewayError) as e:
            check_created(1794090005, now)
        assert e.value.code == "signature_stale"


def test_headers_are_read_in_any_case_and_whole():
    p = parse_sig_headers({name.lower(): value for name, value in S1.items()})
    assert p == parse_sig_headers({name.upper(): value for name, value in S1.items()})
    assert (p.params, p.digest) == (S1_PARAMS, S1["Content-Digest"])
    assert p.signature == base64.b64decode(S1["Signature"].removeprefix("inbox=:").removesuffix(":"))
    assert len(p.signature) == 64


@pytest.mark.parametrize("headers", [
    {**S1, "Signature": S1["Signature"].replace("==:", "=:")},
    {**S1, "Content-Digest": S1["Content-Digest"].replace("sha-256=", "sha-512=")},
    {**S1, "Signature-Input": S1["Signature-Input"] + "\n"},
    {**S1, "signature-input": S1["Signature-Input"].replace("NmkxjQ3gLBio8-S9irAVuQ", "A" * 22)},
], ids=["signature", "content-digest", "trailing-newline", "given-twice"])
def test_each_header_is_matched_whole_and_comes_once(headers):
    with pytest.raises(GatewayError) as e:
        parse_sig_headers(headers)
    assert e.value.code == "signature_malformed"


@pytest.mark.parametrize("path, query", [
    ("/v1/items/qna:2b3b5c56de32/café", ""),
    ("/v1/sync", "after=0&q=café"),
    ("/v1/sync\udcff", ""),  # a byte that is not UTF-8, as aiohttp's pure-Python parser passes it on
], ids=["path", "query", "undecodable-byte"])
def test_a_request_target_outside_ascii_has_no_base(path, query):
    with pytest.raises(GatewayError) as e:
        signature_base("GET", path, query, EMPTY_DIGEST, S1_PARAMS)
    assert e.value.code == "signature_invalid"


@pytest.mark.parametrize("text", [
    S1_KEY[:-1] + "V", "Am" + S1_KEY[2:], S1_KEY[:12] + "+" + S1_KEY[13:], S1_KEY + "=", None, 87,
], ids=["padding-bit-set", "compressed-prefix", "standard-alphabet", "padded", "null", "number"])
def test_a_key_is_text_with_one_spelling(text):
    with pytest.raises(GatewayError) as e:
        point_from_b64url(text)
    assert e.value.code == "malformed_key"


def test_verify_raw_takes_exactly_64_bytes():
    p = parse_sig_headers(S1)
    base = signature_base("POST", S1_PATH, "", p.digest, p.params)
    for signature in (p.signature[:32] + b"\x00" + p.signature[32:], p.signature[:63]):
        assert not verify_raw(point_of(1), signature, base)


def test_a_nonce_is_fresh_again_600_s_after_it_was_seen(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    keyid, nonce, t = "7c1e2b9a40d3.sig", "NmkxjQ3gLBio8-S9irAVuQ", 1794090005.0
    assert nonce_fresh(db, keyid, nonce, t)
    assert not nonce_fresh(db, keyid, nonce, t + 600)
    assert nonce_fresh(db, keyid, nonce, t + 600.5)
    assert not nonce_fresh(db, keyid, nonce, t + 601)
