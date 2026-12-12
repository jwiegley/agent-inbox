"""The nonces of a notification's buttons (C7.5): issued at a body's composing, only their hashes stored, consumed
once by one conditional update, and voided by item, by tag or all at once."""
import hashlib
import logging

import pytest

from agent_inbox import ids
from agent_inbox.clock import ts
from agent_inbox.model import blank_item
from agent_inbox.notify import nonces
from agent_inbox.store import HA_NONCES_KEPT_S, put_item, txn
from agent_inbox.vocab import GatewayError

KEY = bytes(range(32))
NOW = 1794090010.0


def ITEM(store):
    """The stored D1 item: stored at the first call, and the stored item again at each later one."""
    return put_item(store, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0, KEY)


def test_the_numbers_are_c7_5s():
    assert (nonces.TTL_S, HA_NONCES_KEPT_S) == (86400.0, 2592000.0)

def test_a_nonce_is_22_base64url_characters_and_only_its_hash_is_stored(store):
    nonce = nonces.issue(store, ITEM(store), "1", "answer", auth=False, destructive=False, now=NOW)
    assert ids.NONCE.fullmatch(nonce)
    row = store.execute("SELECT * FROM ha_nonces").fetchone()
    assert row["hash"] == hashlib.sha256(nonce.encode()).hexdigest() == nonces.hash_of(nonce)
    assert (row["choice"], row["kind"], row["auth"], row["destructive"], row["state"]) == ("1", "answer", 0, 0, "unused")
    assert row["expires_at"] - row["issued_at"] == 86400.0 and row["issued_at"] == NOW
    assert nonce not in "\n".join(store.iterdump())                                 # nowhere in the store
    assert nonces.hash_of("IQ1fYFGJ1gIYLRsnaQhxhg") == "c7cd2db9b8d48ea609efbe3f971103d8e7ff8f18287bf2731d341e85045c3245"

def test_a_nonce_works_once_and_only_for_its_tag_and_choice(store):
    item = ITEM(store)
    nonce = nonces.issue(store, item, "1", "answer", auth=False, destructive=False, now=NOW)
    for tag, choice in (("0" * 16, "1"), (item["tag"], "2")):          # another tag, another choice: left as it was
        with pytest.raises(GatewayError) as refused:
            nonces.consume(store, nonce, tag, choice, NOW + 1)
        assert (refused.value.code, refused.value.extra) == ("nonce_invalid", {"notified": True})
    row = nonces.consume(store, nonce, item["tag"], "1", NOW + 1)
    assert (row["state"], row["item_id"], row["display_digest"]) == ("used", item["id"], item["display_digest"])
    with pytest.raises(GatewayError) as again:
        nonces.consume(store, nonce, item["tag"], "1", NOW + 2)
    assert again.value.code == "nonce_used"
    with pytest.raises(GatewayError) as unknown:
        nonces.consume(store, "A" * 22, item["tag"], "1", NOW + 2)
    assert unknown.value.code == "nonce_invalid"

def test_a_consumed_nonce_stays_spent_when_what_follows_is_refused(store):
    item = ITEM(store)
    nonce = nonces.issue(store, item, "1", "answer", auth=False, destructive=False, now=NOW)
    assert nonces.consume(store, nonce, item["tag"], "1", NOW + 1)["state"] == "used"   # H5, committed by itself
    with pytest.raises(GatewayError), txn(store):                       # a later check's transaction, rolled back
        store.execute("UPDATE ha_nonces SET choice = '2'")
        raise GatewayError("item_changed")
    row = store.execute("SELECT * FROM ha_nonces").fetchone()
    assert (row["state"], row["choice"]) == ("used", "1")              # C7.3: spent whatever follows
    with pytest.raises(GatewayError) as again:
        nonces.consume(store, nonce, item["tag"], "1", NOW + 2)
    assert again.value.code == "nonce_used"

def test_consume_is_refused_inside_a_callers_transaction_and_spends_nothing(store):
    item = ITEM(store)
    nonce = nonces.issue(store, item, "1", "answer", auth=False, destructive=False, now=NOW)
    with pytest.raises(RuntimeError) as refused, txn(store):            # the caller's rollback would un-spend it
        nonces.consume(store, nonce, item["tag"], "1", NOW + 1)
    assert nonce not in str(refused.value) and nonces.hash_of(nonce) not in str(refused.value)
    assert store.execute("SELECT state FROM ha_nonces").fetchone()["state"] == "unused"
    with pytest.raises(RuntimeError), txn(store):                       # and so is one that would name a refusal
        nonces.consume(store, "A" * 22, item["tag"], "1", NOW + 1)
    assert nonces.consume(store, nonce, item["tag"], "1", NOW + 2)["state"] == "used"   # outside one, it is taken

def test_an_unused_nonce_expires_at_24_hours_and_a_void_one_is_invalid(store):
    item = ITEM(store)
    late = nonces.issue(store, item, "1", "answer", auth=False, destructive=False, now=NOW)
    gone = nonces.issue(store, item, "2", "answer", auth=False, destructive=False, now=NOW)
    assert nonces.consume(store, nonces.issue(store, item, "3", "answer", auth=False, destructive=False, now=NOW),
                          item["tag"], "3", NOW + 86399)["state"] == "used"
    with pytest.raises(GatewayError) as expired:
        nonces.consume(store, late, item["tag"], "1", NOW + 86400)
    assert expired.value.code == "nonce_expired"
    assert nonces.void_item(store, item["id"]) == 2                      # the two still unused; the used one stays used
    with pytest.raises(GatewayError) as void:
        nonces.consume(store, gone, item["tag"], "2", NOW + 5)
    assert void.value.code == "nonce_invalid"

def test_voiding_by_tag_and_all(store):
    item = ITEM(store)
    unused = lambda: store.execute("SELECT COUNT(*) FROM ha_nonces WHERE state = 'unused'").fetchone()[0]
    for choice in ("1", "2"):
        nonces.issue(store, item, choice, "answer", auth=False, destructive=False, now=NOW)
    assert unused() == 2
    assert nonces.void_tag(store, item["tag"]) == 2 and nonces.void_tag(store, item["tag"]) == 0
    assert nonces.void_tag(store, "0" * 16) == 0                             # another tag's: none
    nonces.issue(store, item, "read", "read", auth=False, destructive=False, now=NOW)
    assert nonces.void_all(store) == 1 and unused() == 0

def test_no_log_line_holds_a_nonce(store, caplog):
    caplog.set_level(logging.INFO)
    nonce = nonces.issue(store, ITEM(store), "1", "answer", auth=False, destructive=False, now=NOW)
    with pytest.raises(GatewayError):
        nonces.consume(store, nonce, "0" * 16, "1", NOW)
    nonces.consume(store, nonce, ITEM(store)["tag"], "1", NOW)
    assert nonce not in caplog.text
