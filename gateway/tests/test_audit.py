# gateway/tests/test_audit.py
from agent_inbox.store import open_store
from agent_inbox.audit import chain_link, append_audit, audit_body, verify_chain, audit_summaries, approvals
from agent_inbox.cli import main
import sqlite3
import pytest
from agent_inbox import cli
from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.store import meta_get, meta_set, prune, txn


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


T0 = 1794090000.0

def test_a1_vector(tmp_path):
    assert chain_link("0" * 64, "2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13") == \
        "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862"
    db = open_store(tmp_path / "inbox.sqlite3")
    assert append_audit(db, {"op": "pair"}, T0) == (1, "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862")
    assert append_audit(db, {"op": "answer"}, T0 + 1) == (2, "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b")
    assert verify_chain(db) == (True, None, 2)

def test_a_rewritten_record_is_a_break(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    append_audit(db, {"op": "pair"}, T0); append_audit(db, {"op": "answer"}, T0)
    db.execute("""UPDATE audit SET body='{"op":"pair","seq":1,"x":1}' WHERE seq=1""")
    assert verify_chain(db) == (False, 1, 2)

def test_summaries_carry_answer_ids(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    append_audit(db, audit_body("answer", T0, device_id="7c1e2b9a40d3",
                                answer_id="0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", verdict="accepted"), T0)
    s = audit_summaries(db, after=0)
    assert (s["head"], s["more"]) == (1, False)
    assert s["base"] == {"seq": 0, "hash": "0" * 64}
    rec = s["records"][0]
    assert (rec["seq"], rec["op"], rec["device_id"], rec["answer_id"], rec["message_id"]) == (
        1, "answer", "7c1e2b9a40d3", "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", None)
    assert approvals(db, "router-approve") == []

def test_cli_audit_verify(tmp_path, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    db = open_store(tmp_path / "inbox.sqlite3"); append_audit(db, {"op": "pair"}, T0); db.close()
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "audit", "verify"]) == 0
    assert capsys.readouterr().out.strip() == "ok 1 records"


# Beyond the brief.

ZERO = "0" * 64
DAY = 86400.0
DEVICE = "7c1e2b9a40d3"
ANSWER = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
MESSAGE = "5b0c7e1a-9d2f-4c3b-8e6a-1f2d3c4b5a69"
COMMIT_A, COMMIT_B = "5c7dd70" + "1" * 33, "9ee41da" + "2" * 33


def three_records(db):
    """A pairing, an answer and a router approval, in the shapes the later tasks append."""
    append_audit(db, audit_body("pair-confirm", T0, device_id=DEVICE), T0)
    append_audit(db, audit_body("answer", T0 + 1, device_id=DEVICE, answer_id=ANSWER, path="screen",
                                verdict="accepted"), T0 + 1)
    append_audit(db, audit_body("router-approve", T0 + 2, commit=COMMIT_A, by="terminal"), T0 + 2)


def test_a_record_keeps_its_body_and_seq_hashed_and_linked(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    body = audit_body("answer", T0, device_id=DEVICE, answer_id=ANSWER, verdict="accepted")
    assert body == {"op": "answer", "at": "2026-11-07T22:20:00.000Z", "device_id": DEVICE, "answer_id": ANSWER,
                    "verdict": "accepted"}
    text = canonical_json({**body, "seq": 1})
    assert append_audit(db, body, T0 + 1) == (1, chain_link(ZERO, sha256_hex(text)))
    assert dict(db.execute("SELECT * FROM audit").fetchone()) == {
        "seq": 1, "at": "2026-11-07T22:20:01.000Z", "op": "answer", "device_id": DEVICE, "answer_id": ANSWER,
        "message_id": None, "body": text.decode("utf-8"), "body_sha256": sha256_hex(text),
        "hash": chain_link(ZERO, sha256_hex(text))}
    assert "seq" not in body  # the caller's dict is left as it was
    append_audit(db, audit_body("send", T0 + 2, device_id=DEVICE, message_id=MESSAGE), T0 + 2)
    assert db.execute("SELECT message_id FROM audit WHERE seq = 2").fetchone()[0] == MESSAGE


def test_a_body_keeps_the_key_id_and_the_three_headers_of_the_request_that_made_it_whole():
    # The coordinator's ruling on Task 12 (P1): so that a write from the app can be verified again off hera (§12.9).
    sig = {"keyid": DEVICE + ".roster", "signature": "inbox=:" + "A" * 86 + "==:",
           "signature_input": 'inbox=("@method" "@path" "@query" "content-digest");created=1794090000;'
                              f'keyid="{DEVICE}.roster";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
           "content_digest": "sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:"}
    plain = {"op": "device-revoke", "at": "2026-11-07T22:20:00.000Z", "device_id": DEVICE, "by": "device:" + DEVICE}
    assert audit_body("device-revoke", T0, request_sig={**sig, "path": "/v1/x"}, device_id=DEVICE,
                      by="device:" + DEVICE) == {**plain, **sig}  # the four, and nothing else of it
    assert audit_body("device-revoke", T0, request_sig=None, device_id=DEVICE, by="device:" + DEVICE) == plain
    for name in sig:  # a signature short of any of the four is a bug, not a record without it
        with pytest.raises(KeyError):
            audit_body("device-revoke", T0, request_sig={k: v for k, v in sig.items() if k != name})


@pytest.mark.parametrize("prev,body_sha256", [
    ("0" * 63, ZERO), (ZERO, "0" * 65), ("A" * 64, ZERO), (ZERO, "A" * 64), (ZERO, "g" * 64),
    ("00" * 31 + "  ", ZERO), (ZERO, "00" * 31 + "  ")],
    ids=["short", "long", "uppercase", "uppercase digest", "not hex", "31 bytes and spaces",
         "a digest of 31 bytes and spaces"])
def test_a_link_takes_two_sha256_values_in_lowercase_hex(prev, body_sha256):
    with pytest.raises(ValueError):
        chain_link(prev, body_sha256)


def test_after_a_prune_the_numbering_and_the_links_go_on_from_the_base(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    _, h1 = append_audit(db, {"op": "pair"}, T0)
    _, h2 = append_audit(db, {"op": "answer"}, T0 + 200 * DAY)
    prune(db, T0 + 366 * DAY)                                  # the first record is over a year old
    assert verify_chain(db) == (True, None, 1)
    s = audit_summaries(db, after=0)
    assert (s["base"], s["head"], [r["seq"] for r in s["records"]]) == ({"seq": 1, "hash": h1}, 2, [2])
    third = canonical_json({"op": "answer", "seq": 3})
    _, h3 = append_audit(db, {"op": "answer"}, T0 + 366 * DAY)
    assert h3 == chain_link(h2, sha256_hex(third))             # the newest record, above the base, comes first
    prune(db, T0 + 800 * DAY)                                  # and now the other two: the audit is empty
    assert verify_chain(db) == (True, None, 0)
    assert audit_summaries(db, after=0) == {"records": [], "head": 3, "more": False, "base": {"seq": 3, "hash": h3}}
    fourth = canonical_json({"op": "pair", "seq": 4})
    assert append_audit(db, {"op": "pair"}, T0 + 800 * DAY) == (4, chain_link(h3, sha256_hex(fourth)))
    assert verify_chain(db) == (True, None, 1)
    assert audit_summaries(db, after=3)["head"] == 4


def test_the_numbering_follows_the_larger_of_the_newest_record_and_the_base(tmp_path):
    # The coordinator's ruling: max(MAX(audit.seq), meta.audit_base_seq) + 1, linked from that one's hash, and
    # from the base's on a tie. A store never holds a record at or below its base, so the base is set by hand.
    db = open_store(tmp_path / "inbox.sqlite3")
    append_audit(db, {"op": "pair"}, T0)
    meta_set(db, "audit_base_seq", "1"); meta_set(db, "audit_base_hash", "1" * 64)
    second = canonical_json({"op": "answer", "seq": 2})
    assert append_audit(db, {"op": "answer"}, T0) == (2, chain_link("1" * 64, sha256_hex(second)))
    meta_set(db, "audit_base_seq", "5")
    sixth = canonical_json({"op": "answer", "seq": 6})
    assert append_audit(db, {"op": "answer"}, T0) == (6, chain_link("1" * 64, sha256_hex(sixth)))


def traced(db, call) -> list[str]:
    """The SQL statements `call` executes on `db`, in order."""
    statements = []
    db.set_trace_callback(statements.append)
    try:
        call()
    finally:
        db.set_trace_callback(None)
    return statements


def test_an_append_and_a_verify_each_read_in_one_transaction(tmp_path):
    # The append reads the newest record in the transaction that writes the next one, so two writers never link
    # from the same record; the verify reads the base and the records in one, so a prune between is no break.
    db = open_store(tmp_path / "inbox.sqlite3")
    append_audit(db, {"op": "pair"}, T0)
    for call in (lambda: append_audit(db, {"op": "answer"}, T0), lambda: verify_chain(db)):
        statements = traced(db, call)
        assert (statements[0], statements[-1]) == ("BEGIN IMMEDIATE", "COMMIT")
        inside = statements[1:-1]
        assert any("FROM meta" in s for s in inside) and any("FROM audit" in s for s in inside)
        assert "BEGIN IMMEDIATE" not in inside and "COMMIT" not in inside


def rewrite_body_and_digest(db):
    """Rewrite the answer's body and its digest together, leaving its link as it was."""
    db.execute("UPDATE audit SET body = replace(body, 'screen', 'swipe') WHERE seq = 2")
    (body,) = db.execute("SELECT body FROM audit WHERE seq = 2").fetchone()
    db.execute("UPDATE audit SET body_sha256 = ? WHERE seq = 2", (sha256_hex(body.encode("utf-8")),))


def append_with_a_gap(db):
    """Write a record linked from the third and whole, but numbered 5, as append_audit never would."""
    (prev,) = db.execute("SELECT hash FROM audit WHERE seq = 3").fetchone()
    text = canonical_json({"op": "pair", "seq": 5})
    digest = sha256_hex(text)
    db.execute("INSERT INTO audit (seq, at, op, body, body_sha256, hash) VALUES (5, '', 'pair', ?, ?, ?)",
               (text.decode("utf-8"), digest, chain_link(prev, digest)))


def rewrite_newest_whole(db, body: bytes):
    """Rewrite the newest record's body, its digest and its link together, so that only what the body says can
    show the rewrite."""
    (prev,) = db.execute("SELECT hash FROM audit WHERE seq = 2").fetchone()
    digest = sha256_hex(body)
    db.execute("UPDATE audit SET body = ?, body_sha256 = ?, hash = ? WHERE seq = 3",
               (body.decode("utf-8"), digest, chain_link(prev, digest)))


REWRITES = {
    "a body": (["UPDATE audit SET body = replace(body, 'screen', 'swipe') WHERE seq = 2"], 2, 3),
    "a body that is no text": (["UPDATE audit SET body = X'FF' WHERE seq = 2"], 2, 3),
    "a body's digest": ([f"UPDATE audit SET body_sha256 = '{'1' * 64}' WHERE seq = 2"], 2, 3),
    "a body and its digest": (rewrite_body_and_digest, 2, 3),
    "a link": ([f"UPDATE audit SET hash = '{'1' * 64}' WHERE seq = 2"], 2, 3),
    "an op": (["UPDATE audit SET op = 'build-approve' WHERE seq = 3"], 3, 3),
    "a device": (["UPDATE audit SET device_id = NULL WHERE seq = 2"], 2, 3),
    "an answer id": (["UPDATE audit SET answer_id = replace(answer_id, '0f8e', '0f8f') WHERE seq = 2"], 2, 3),
    "a message id": ([f"UPDATE audit SET message_id = '{MESSAGE}' WHERE seq = 1"], 1, 3),
    "a record removed": (["DELETE FROM audit WHERE seq = 2"], 3, 2),
    "a record renumbered": (["UPDATE audit SET seq = 4 WHERE seq = 3"], 4, 3),
    "a record appended past a gap": (append_with_a_gap, 5, 4),
    "two records, the first reported": (["UPDATE audit SET op = 'pair' WHERE seq = 3",
                                         "UPDATE audit SET op = 'pair' WHERE seq = 2"], 2, 3),
    "the base": ([f"INSERT INTO meta (key, value) VALUES ('audit_base_hash', '{'1' * 64}')"], 1, 3),
    "a base that is no hash": (["INSERT INTO meta (key, value) VALUES ('audit_base_hash', 'none')"], 1, 3),
    "the newest, whole, as no JSON": (lambda db: rewrite_newest_whole(db, b"not json"), 3, 3),
    "the newest, whole, as no object": (lambda db: rewrite_newest_whole(db, b'["router-approve"]'), 3, 3),
    "the newest, whole, with another seq": (
        lambda db: rewrite_newest_whole(db, canonical_json({"op": "router-approve", "seq": 4})), 3, 3),
}


@pytest.mark.parametrize("rewrite", REWRITES)
def test_verify_finds_each_kind_of_rewrite_and_counts_every_record(tmp_path, rewrite):
    db = open_store(tmp_path / "inbox.sqlite3")
    three_records(db)
    assert verify_chain(db) == (True, None, 3)
    change, broken, count = REWRITES[rewrite]
    if callable(change):
        change(db)
    else:
        for statement in change:
            db.execute(statement)
    assert verify_chain(db) == (False, broken, count)


def test_an_empty_audit_is_whole(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    assert verify_chain(db) == (True, None, 0)
    assert audit_summaries(db, after=0) == {"records": [], "head": 0, "more": False, "base": {"seq": 0, "hash": ZERO}}


def test_summaries_page_from_the_device_checkpoint(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    hashes = [append_audit(db, audit_body("pair-begin", T0 + n, device_id=DEVICE), T0 + n)[1] for n in range(5)]
    s = audit_summaries(db, after=1, limit=2)
    assert ([r["seq"] for r in s["records"]], s["head"], s["more"]) == ([2, 3], 5, True)
    second = canonical_json({"op": "pair-begin", "at": "2026-11-07T22:20:01.000Z", "device_id": DEVICE, "seq": 2})
    assert list(s["records"][0].items()) == [
        ("seq", 2), ("body_sha256", sha256_hex(second)), ("hash", hashes[1]), ("op", "pair-begin"),
        ("device_id", DEVICE), ("answer_id", None), ("message_id", None)]
    s = audit_summaries(db, after=3, limit=2)
    assert ([r["seq"] for r in s["records"]], s["more"]) == ([4, 5], False)
    assert audit_summaries(db, after=5) == {"records": [], "head": 5, "more": False, "base": {"seq": 0, "hash": ZERO}}


def test_summaries_hold_at_most_a_thousand(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    # Rows written straight in: the summaries read the columns, and no link is checked here.
    db.executemany("INSERT INTO audit (seq, at, op, body, body_sha256, hash) VALUES (?, '', 'pair', '{}', ?, ?)",
                   [(seq, ZERO, ZERO) for seq in range(1, 1002)])
    s = audit_summaries(db, after=0)
    assert (len(s["records"]), s["records"][-1]["seq"], s["head"], s["more"]) == (1000, 1000, 1001, True)
    assert [r["seq"] for r in audit_summaries(db, after=1000)["records"]] == [1001]


def test_approvals_are_the_bodies_of_one_kind_oldest_first(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    first = audit_body("router-approve", T0, commit=COMMIT_A, by="terminal")
    append_audit(db, first, T0)
    append_audit(db, audit_body("build-approve", T0 + 1, commit=COMMIT_B, by="terminal"), T0 + 1)
    append_audit(db, audit_body("answer", T0 + 2, device_id=DEVICE, answer_id=ANSWER, verdict="accepted"), T0 + 2)
    second = audit_body("router-approve", T0 + 3, commit=COMMIT_B, by="device:" + DEVICE)
    append_audit(db, second, T0 + 3)
    assert approvals(db, "router-approve") == [{**first, "seq": 1}, {**second, "seq": 4}]
    assert [body["commit"] for body in approvals(db, "build-approve")] == [COMMIT_B]
    with pytest.raises(ValueError):
        approvals(db, "answer")


def test_two_connections_extend_one_chain(tmp_path):
    first, second = open_store(tmp_path / "inbox.sqlite3"), open_store(tmp_path / "inbox.sqlite3")
    assert [append_audit(db, {"op": "pair"}, T0)[0] for db in (first, second, first, second)] == [1, 2, 3, 4]
    assert verify_chain(first) == (True, None, 4)


def test_a_body_with_a_float_appends_nothing(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    with pytest.raises(TypeError):
        append_audit(db, {"op": "answer", "hold_ms": 1.5}, T0)
    assert append_audit(db, {"op": "pair"}, T0)[0] == 1 and verify_chain(db) == (True, None, 1)


@pytest.mark.parametrize("body", [
    {"device_id": DEVICE}, {"op": 1}, {"op": "answer", "device_id": 7}, {"op": "answer", "answer_id": True},
    {"op": "answer", "message_id": [MESSAGE]}],
    ids=["no op", "a number for op", "a number for a device", "a boolean answer id", "a list for a message id"])
def test_an_op_or_an_id_that_is_not_text_is_refused(tmp_path, body):
    db = open_store(tmp_path / "inbox.sqlite3")
    with pytest.raises(TypeError):
        append_audit(db, body, T0)
    assert verify_chain(db) == (True, None, 0)


def test_a_change_and_its_audit_record_commit_or_roll_back_together(store):
    # The coordinator's ruling on Tasks 6 and 10: append_audit joins the transaction a caller has open, so a
    # change that §12.9 records is never committed without its record, nor the record without the change.
    with pytest.raises(KeyError):
        with txn(store):
            meta_set(store, "revoked", DEVICE)
            append_audit(store, audit_body("device-revoke", T0, device_id=DEVICE, by="terminal"), T0)
            raise KeyError("after the append")
    assert meta_get(store, "revoked") is None and verify_chain(store) == (True, None, 0)
    with txn(store):
        meta_set(store, "revoked", DEVICE)
        seq, _ = append_audit(store, audit_body("device-revoke", T0, device_id=DEVICE, by="terminal"), T0)
    assert (seq, meta_get(store, "revoked"), verify_chain(store)) == (1, DEVICE, (True, None, 1))
    assert append_audit(store, {"op": "pair"}, T0)[0] == 2  # and with no transaction open, it opens its own


def test_cli_audit_verify_names_the_first_break(tmp_path, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    db = open_store(tmp_path / "inbox.sqlite3")
    three_records(db)
    db.execute("UPDATE audit SET body = replace(body, 'screen', 'swipe') WHERE seq = 2")
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "audit", "verify"]) == 1
    assert capsys.readouterr().out == "broken at 2\n"


def test_cli_audit_verify_leaves_no_store_open(tmp_path, monkeypatch, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    db = open_store(tmp_path / "inbox.sqlite3")
    append_audit(db, {"op": "pair"}, T0)
    verified = []

    def open_and_note(path):
        verified.append(open_store(path))
        return verified[-1]

    monkeypatch.setattr(cli, "open_store", open_and_note)
    argv = ["--env", "dev", "--state-dir", str(tmp_path), "audit", "verify"]
    assert main(argv) == 0
    db.execute("UPDATE audit SET body = '{}' WHERE seq = 1")
    assert main(argv) == 1
    assert capsys.readouterr().out == "ok 1 records\nbroken at 1\n"
    for store in verified:  # closed, whichever way the check went
        with pytest.raises(sqlite3.ProgrammingError):
            store.execute("SELECT 1")


# Task 36, its review: the records that prune keeps whatever their age (the coordinator's ruling on Task 10) stay below
# the base, out of the links, and the verify checks each whole.

def kept_below_the_base(db):
    """An active device's pairing confirmed and an answer of its, both over a year old, and a young pairing, then a
    prune: the answer's record goes and is the base, the confirmation stays below it, and the young record links from
    the base."""
    db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, roster_key, "
               "created_at) VALUES (?, 'iPhone', 'ios', 'secure-enclave', 'active', '[]', X'01', X'02', ?)",
               (DEVICE, T0))
    old = T0 - 400 * DAY
    append_audit(db, audit_body("pair-confirm", old, device_id=DEVICE, by="terminal", state="active"), old)
    append_audit(db, audit_body("answer", old, device_id=DEVICE, answer_id=ANSWER, verdict="accepted"), old)
    append_audit(db, {"op": "pair"}, T0)
    prune(db, T0)


def test_a_record_kept_below_the_base_is_checked_whole_but_unlinked(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    kept_below_the_base(db)
    assert [r[0] for r in db.execute("SELECT seq FROM audit ORDER BY seq")] == [1, 3]
    assert meta_get(db, "audit_base_seq") == "2" and verify_chain(db) == (True, None, 2)
    db.execute("UPDATE audit SET body = replace(body, 'terminal', 'device') WHERE seq = 1")
    assert verify_chain(db) == (False, 1, 2)


def test_a_record_below_the_base_of_a_kind_prune_never_keeps_is_a_break(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    three_records(db)
    (second,) = db.execute("SELECT hash FROM audit WHERE seq = 2").fetchone()
    meta_set(db, "audit_base_seq", "2"); meta_set(db, "audit_base_hash", second)  # the base raised by hand
    assert verify_chain(db) == (False, 2, 3)  # the pairing's confirmation is of a kind kept, whole; the answer is not
    assert [r["seq"] for r in audit_summaries(db, after=0)["records"]] == [3]
