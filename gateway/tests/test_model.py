# gateway/tests/test_model.py
import base64
import copy
import json
from pathlib import Path
import pytest
from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox import ids
from agent_inbox.model import (CLOSED_STATES, ITEM_KEYS, blank_item, blank_message, option, display_digest,
                               display_doc, group_of, snapshot, summary_group, summary_tag, tag_of, withhold,
                               withhold_message)

FIX = Path(__file__).parent / "fixtures"

def test_digest_vectors_d1_to_d3():
    for vector in json.loads((FIX / "digest_vectors.json").read_text()):
        assert sha256_hex(canonical_json(vector["input"])) == vector["sha256"]
    assert len(canonical_json(json.loads((FIX / "digest_vectors.json").read_text())[0]["input"])) == 497

def test_item_d1_digest_from_the_item():
    item = json.loads((FIX / "item_d1.json").read_text())
    assert display_digest(item) == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    assert display_doc(item)["router"] == {"row_id": "2b3b5c56de32", "question_index": 0,
        "fingerprint": "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5"}

def test_steward_item_digest_d2():
    item = blank_item("stq:nix-steward:nix-4", "poll", "steward")
    item["ask"] = "pin nixpkgs to 24.11"
    item["options"] = [option("A", "pin"), option("B", "follow unstable")]
    item["asker"].update(session_id="5e6f7a8b-1794003600", title="nix-steward")
    assert display_digest(item) == "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53"

def test_canonical_json_refuses_floats():
    with pytest.raises(TypeError):
        canonical_json({"a": 1.5})

def test_tag_vector():
    assert tag_of("qna:2b3b5c56de32", bytes(range(32))) == "4eb450bb3e22b520"
    assert tag_of("stq:nix-steward:nix-4", bytes(range(32))) == "d0172d2111a9abf3"

def test_blank_item_emits_every_key():
    item = blank_item("chat:48d63b54-1793914207", "chat", "discussion")
    assert tuple(item) == ITEM_KEYS and len(ITEM_KEYS) == 36  # J90: `about`; CC-179: `select`
    assert item["escapes"] == {"reply": None, "chat": None, "more": None, "drop": None}
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert item["native"]["discussion_ids"] == [] and item["state"] == "open"
    assert item["marks"] == {"needs_pane": None, "still_open": False, "reread_at": None,
                             "rereading": False, "returned": False}

def test_snapshot_withholds_positron_text_and_keeps_digest():
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(positron=True, command={"text": "git push", "warning": None, "clipped": False})
    item["risk"] = {"level": "protected", "rule": "vocab:push", "context_word": "push"}
    snap = snapshot(item)
    assert snap["withheld"] is True and snap["context"] is None
    assert (snap["ask"], snap["options"], snap["default"], snap["command"]) == (None, None, None, None)
    assert snap["asker"]["title"] is None and snap["native"]["location"] is None
    assert snap["risk"] == {"level": "protected", "rule": None, "context_word": None}
    assert snap["display_digest"] == item["display_digest"] and snap["tag"] == item["tag"]
    with pytest.raises(ValueError):
        display_doc(snap)

def test_identifier_patterns():
    assert ids.UUID4.fullmatch(ids.new_uuid())
    assert ids.ITEM_ID.fullmatch("chat:48d63b54-1793914207")
    assert ids.ITEM_ID.fullmatch("pipe:host-clio:2")
    assert not ids.ITEM_ID.fullmatch("qna:2B3B5C56DE32")
    assert ids.NONCE.fullmatch(ids.new_token()) and ids.DEVICE_ID.fullmatch(ids.new_device_id())

# Beyond the brief's eight: the interfaces they leave untouched, and the rules they pin only through one vector.

def d1():
    return json.loads((FIX / "item_d1.json").read_text())

def test_canonical_json_follows_c52():
    assert canonical_json({"b": 1, "a": 2, "B": 3, "_": 4}) == b'{"B":3,"_":4,"a":2,"b":1}'  # by UTF-8 byte, no spaces
    assert canonical_json([0, -7, 2**53 - 1, True, False, None, {}, []]) == (
        b"[0,-7,9007199254740991,true,false,null,{},[]]")
    words = '"\\\b\t\n\f\r\x00\x01\x1f/\x7f\u2028é\U0001d538'
    assert canonical_json(words) == (
        b'"' + b'\\"' + b"\\\\"                         # " and \ are escaped
        + b"\\b\\t\\n\\f\\r" + b"\\u0000\\u0001\\u001f"  # the short escapes, then other controls as \u00xx
        + b"/\x7f"                                      # / and U+007F are not escaped
        + "\u2028é\U0001d538".encode("utf-8") + b'"')   # everything beyond ASCII is written literally

@pytest.mark.parametrize("doc", [1.5, 1.0, float("nan"), float("inf"), [1.5], (2, 1.5), {"a": {"b": [{"c": 1.0}]}},
                                 {"a": (0.5,)}], ids=repr)
def test_canonical_json_refuses_a_float_wherever_it_hides(doc):
    with pytest.raises(TypeError):
        canonical_json(doc)

def test_canonical_json_refuses_text_that_is_not_utf8():
    with pytest.raises(UnicodeEncodeError):  # C0.4: no lone surrogates
        canonical_json({"ask": "half a pair \ud835"})

def test_pipe_checks_are_the_seventeen_checks_of_c05():
    assert ids.PIPE_CHECKS == ("scanner-silent", "host-<host>", "router-drift", "router-changed", "refresh-failed",
                               "build-unapproved", "reconcile", "answer-unsigned", "not-applied", "breaker",
                               "roster-unseen", "ha-down", "ha-limit", "ha-refused", "ha-unsent", "push-down",
                               "pi-unread-<host>", "not-delivered")
    for check in ids.PIPE_CHECKS:  # each, with a host named, makes an id C0.5 accepts
        assert ids.ITEM_ID.fullmatch("pipe:" + check.replace("<host>", "andoria-08") + ":1"), check

def test_new_ids_are_random_and_shaped_as_c05_says():
    tokens = [ids.new_token() for _ in range(64)]
    assert len(set(tokens)) == 64 and all(len(t) == 22 and ids.NONCE.fullmatch(t) for t in tokens)
    assert all(len(base64.urlsafe_b64decode(t + "==")) == 16 for t in tokens)  # 128 bits, unpadded
    devices = [ids.new_device_id() for _ in range(64)]
    assert len(set(devices)) == 64 and all(ids.DEVICE_ID.fullmatch(d) for d in devices)
    uuids = [ids.new_uuid() for _ in range(64)]
    assert len(set(uuids)) == 64 and all(ids.UUID4.fullmatch(u) for u in uuids)

def test_item_keys_are_c11_in_the_order_c17_prints_them():
    # C1.7's example, and its copy that the web client's tests hold to this file byte for byte, are from before
    # `select` (CC-179): a key that an item lacks reads as null (C0.2)
    assert tuple(d1()) == tuple(key for key in ITEM_KEYS if key != "select")
    assert ITEM_KEYS[ITEM_KEYS.index("options") + 1] == "select"

def test_blank_item_fills_in_what_c11_and_c12_say():
    item = blank_item("qna:2b3b5c56de32", "poll", "menu", host="clio")
    assert (item["id"], item["kind"], item["source"], item["shape"]) == ("qna:2b3b5c56de32", "poll", "menu", "derived")
    assert (item["seq"], item["rev"], item["positron"], item["withheld"], item["state"]) == (0, 0, False, False, "open")
    assert (item["options"], item["display_digest"], item["tag"]) == ([], "", "")
    assert item["asker"] == {"session_id": None, "title": None, "tool": None, "host": "clio", "group": None,
                             "conductor": None, "steward": None, "topic": None}
    assert item["blocking"] == {"value": False, "how": None, "blocks": None}
    assert item["time_sensitive"] == {"value": False, "how": None}
    # Amended for the coordinator's ruling on Task 26 (in 30c): `kind`, a page's, is a key of every item's native.
    assert item["native"] == {"router_id": None, "router_status": None, "question_index": None, "tool_use_id": None,
                              "steward": None, "q_id": None, "discussion_ids": [], "request_id": None,
                              "dedupe_key": None, "location": None, "kind": None}
    for key in ("since", "ask", "context", "context_format", "deadline", "default", "command", "fingerprint", "form",
                "chat", "stream", "reason", "answer", "notice_action", "notified"):
        assert item[key] is None, key  # what the source does not know stays null
    assert blank_item("qna:2b3b5c56de32", "poll", "menu")["asker"]["host"] == "hera"

def test_blank_items_share_nothing():
    a = blank_item("qna:2b3b5c56de32", "poll", "menu")
    b = blank_item("qna:9f3c0d1e2a4b", "yesno", "permission")
    a["options"].append(option("1", "Yes"))
    a["native"]["discussion_ids"].append("0f1e2d3c4b5a69788796a5b4")
    a["asker"]["title"] = "ares-pipeline"
    a["escapes"]["reply"] = {"enabled": True, "via": "router-text", "reason": None}
    a["marks"]["still_open"] = True
    a["blocking"]["value"] = True
    assert b["options"] == [] and b["native"]["discussion_ids"] == [] and b["asker"]["title"] is None
    assert b["escapes"]["reply"] is None and b["marks"]["still_open"] is False and b["blocking"]["value"] is False

def test_option_has_the_keys_of_c12_in_order():
    assert option("A", "pin") == {"key": "A", "label": "pin", "description": None, "recommended": False,
                                  "enabled": True, "disabled_reason": None}
    gated = option("1", None, "One line.", True, False, "Answer at the terminal: ares-pipeline on hera")
    assert list(gated) == ["key", "label", "description", "recommended", "enabled", "disabled_reason"]
    assert (gated["label"], gated["description"], gated["recommended"], gated["enabled"], gated["disabled_reason"]) == (
        None, "One line.", True, False, "Answer at the terminal: ares-pipeline on hera")

def test_blank_message_emits_every_key_of_c22():
    at = "2026-11-07T22:20:05.123Z"
    message = blank_message("chat:48d63b54-1793914207", "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "john", at)
    assert list(message) == ["chat_id", "message_id", "seq", "rev", "from", "via", "device_id", "at", "text", "format",
                             "ask", "binding", "divider", "after_other_input", "delivery", "withheld"]
    assert (message["chat_id"], message["message_id"], message["from"], message["at"]) == (
        "chat:48d63b54-1793914207", "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "john", at)
    assert (message["seq"], message["rev"], message["after_other_input"], message["withheld"]) == (0, 0, False, False)
    for key in ("via", "device_id", "text", "ask", "binding", "divider", "delivery"):
        assert message[key] is None, key
    # §7.2: the agent's messages are rendered as Markdown, John's and the muted lines as they were typed.
    chat_id = "chat:48d63b54-1793914207"
    assert [blank_message(chat_id, None, sender, at)["format"] for sender in ("agent", "john", "other")] == [
        "markdown", "plain", "plain"]
    assert blank_message(chat_id, None, "agent", at)["message_id"] is None  # the store gives it m-<seq>

def test_display_doc_of_a_permission_dialog_is_d3_whatever_else_the_item_carries():
    vector = json.loads((FIX / "digest_vectors.json").read_text())[2]
    want = vector["input"]
    item = blank_item("qna:9f3c0d1e2a4b", "yesno", "permission", host="andoria-08")
    item.update(ask=want["ask"], fingerprint=want["router"]["fingerprint"],
                context="the whole context", deadline="2026-11-08T17:00:00.000Z",
                options=[option(o["key"], o["label"], "A description.", o["key"] == "1", o["key"] == "1",
                                None if o["key"] == "1" else "Answer at the terminal: ares-pipeline on hera") for o in want["options"]],
                command={**want["command"], "clipped": True})
    item["asker"].update(session_id=want["asker"]["session_id"], title=want["asker"]["title"], tool="claude")
    item["native"].update(router_id=want["router"]["row_id"], question_index=want["router"]["question_index"])
    assert display_doc(item) == want  # no description, mark, `clipped` or other field gets in
    assert display_digest(item) == vector["sha256"]

def test_digest_covers_what_c51_names_and_nothing_else():
    item = d1()
    base = display_digest(item)

    def digest_after(change):
        edited = copy.deepcopy(item)
        change(edited)
        return display_digest(edited)

    covered = {
        "id": lambda i: i.update(id="qna:9f3c0d1e2a4b"),
        "kind": lambda i: i.update(kind="yesno"),
        "ask": lambda i: i.update(ask="Write both?"),
        "a label": lambda i: i["options"][2].update(label="Neither"),
        "a key": lambda i: i["options"][0].update(key="9"),
        "the order": lambda i: i["options"].reverse(),
        "an option less": lambda i: i["options"].pop(),
        "a command": lambda i: i.update(command={"text": "ls", "warning": None}),
        "the session": lambda i: i["asker"].update(session_id="0a1b2c3d-1794000001"),
        "the title": lambda i: i["asker"].update(title="other-session"),
        "the host": lambda i: i["asker"].update(host="clio"),
        "the row": lambda i: i["native"].update(router_id="9f3c0d1e2a4b"),
        "the question": lambda i: i["native"].update(question_index=1),
        "the fingerprint": lambda i: i.update(fingerprint="0" * 64),
    }
    for name, change in covered.items():
        assert digest_after(change) != base, name
    ignored = {
        "context": lambda i: i.update(context="other words", context_format="plain"),
        "option extras": lambda i: i["options"][0].update(description="New.", recommended=False, enabled=False,
                                                          disabled_reason="Answer at the terminal: ares-pipeline on hera"),
        "deadline and default": lambda i: i.update(deadline="2026-11-08T17:00:00.000Z",
                                                    default={"text": "hold", "by_text": "17:00Z"}),
        "risk": lambda i: i.update(risk={"level": "protected", "rule": "vocab:push", "context_word": "push"}),
        "escapes": lambda i: i["escapes"].update(reply={"enabled": True, "via": "router-text", "reason": None}),
        "blocking and time-sensitive": lambda i: i.update(blocking={"value": False, "how": None, "blocks": None},
                                                          time_sensitive={"value": True, "how": "health"}),
        "the item's own bookkeeping": lambda i: i.update(seq=9, rev=9, state="answered", stream=None, tag="0" * 16,
                                                         since="2026-11-07T23:00:00.000Z", display_digest="0" * 64),
        "asker extras": lambda i: i["asker"].update(tool="codex", group="Positron", conductor="a-conductor",
                                                    steward="a-steward", topic="a-topic"),
        "native extras": lambda i: i["native"].update(router_status="answered", tool_use_id="toolu_other",
                                                      location="local/other"),
        "marks": lambda i: i["marks"].update(needs_pane="Answer at the terminal", still_open=True),
    }
    for name, change in ignored.items():
        assert digest_after(change) == base, name

def test_a_chats_digest_binds_its_discussion():
    chat = blank_item("chat:48d63b54-1793914207", "chat", "discussion")
    chat["asker"].update(session_id="48d63b54-1793914207", title="ingest-worker-3")
    chat["chat"] = {"session_id": "48d63b54-1793914207", "route": "discussion", "binding": "0f1e2d3c4b5a69788796a5b4",
                    "turn": "john", "parked": False, "live_line": None, "quick_replies": [], "last_agent_at": None}
    doc = display_doc(chat)
    assert (doc["v"], doc["id"], doc["kind"], doc["ask"], doc["options"], doc["command"], doc["router"],
            doc["binding"]) == (1, "chat:48d63b54-1793914207", "chat", None, [], None, None, "0f1e2d3c4b5a69788796a5b4")
    assert doc["asker"] == {"session_id": "48d63b54-1793914207", "title": "ingest-worker-3", "host": "hera"}
    other = copy.deepcopy(chat)
    other["chat"]["binding"] = "1f1e2d3c4b5a69788796a5b4"
    assert display_digest(other) != display_digest(chat)

def test_a_withheld_item_has_no_digest_to_compute():
    withheld = snapshot({**d1(), "positron": True})
    assert withheld["withheld"] is True
    with pytest.raises(ValueError):
        display_digest(withheld)
    with pytest.raises(ValueError):
        display_doc({**d1(), "withheld": True})  # the flag alone is enough

def wordy_item():
    """An item whose every field of C1.6's text set holds words, with the sub-objects that d1 leaves null."""
    item = d1()
    item["default"] = {"text": "hold", "by_text": "17:00Z"}
    item["command"] = {"text": "git push", "warning": "Pushes to origin", "clipped": False}
    item["risk"] = {"level": "risky", "rule": "vocab:git push", "context_word": "push"}
    item["answer"] = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "app", "device_id": "7c1e2b9a40d3",
                      "via": None, "path": "text", "choice": None, "condition": "after the tests pass",
                      "text": "Do the first one", "given_at": "2026-11-07T22:20:05.123Z", "hold_id": None,
                      "due_at": None, "decision": None,
                      "receipt": {"state": "held", "code": None, "text": "Answered (text) · Undo",
                                  "at": "2026-11-07T22:20:05.123Z"}}
    item["chat"] = {"session_id": "0a1b2c3d-1794000000", "route": "discussion", "binding": "0f1e2d3c4b5a69788796a5b4",
                    "turn": "john", "parked": False, "live_line": "bash git status", "quick_replies": ["Yes", "No"],
                    "last_agent_at": "2026-11-07T22:08:10.000Z"}
    return item

def test_withhold_nulls_exactly_the_text_set_of_c16_and_leaves_the_item_alone():
    item = wordy_item()
    original = copy.deepcopy(item)
    withheld = withhold(item)
    assert item == original  # a copy: the stored item keeps its text
    expected = copy.deepcopy(original)
    expected["withheld"] = True
    for key in ("ask", "context", "options", "default", "command"):
        expected[key] = None  # `options` is null, not []
    expected["asker"]["title"] = None
    expected["risk"].update(rule=None, context_word=None)
    expected["native"]["location"] = None
    expected["answer"].update(text=None, condition=None)
    expected["chat"].update(live_line=None, quick_replies=[])
    assert withheld == expected  # all else stands: ids, hashes and the fields that are not words

def test_withhold_copes_with_an_item_that_has_no_answer_chat_command_or_default_and_is_idempotent():
    item = d1()
    withheld = withhold(item)
    assert withheld["withheld"] is True and withheld["ask"] is None and withheld["options"] is None
    assert (withheld["answer"], withheld["chat"], withheld["command"], withheld["default"]) == (None, None, None, None)
    assert withhold(withheld) == withheld

def test_withhold_message_nulls_text_and_ask_and_nothing_else():
    message = blank_message("chat:48d63b54-1793914207", "m-12", "agent", "2026-11-07T22:20:05.123Z")
    message.update(text="Done. Shall I push?", ask="Shall I push?", binding="0f1e2d3c4b5a69788796a5b4",
                   delivery={"state": "replied", "wait": None, "line": "Replied 14:20", "hold_id": None, "due_at": None,
                             "saved_at": None, "sent_at": None, "replied_at": "2026-11-07T22:20:05.123Z",
                             "resend": False})
    original = copy.deepcopy(message)
    withheld = withhold_message(message)
    assert message == original
    assert withheld == {**original, "text": None, "ask": None, "withheld": True}
    withheld["delivery"]["state"] = "saved"
    assert message["delivery"]["state"] == "replied"  # nothing is shared with the original

def test_snapshot_drops_the_context_and_leaves_a_personal_item_whole():
    item = d1()
    snap = snapshot(item)
    assert snap == {**item, "context": None} and snap["withheld"] is False
    assert item["context"].startswith("I compared")  # the item as stored keeps it
    snap["asker"]["title"] = "changed"
    assert item["asker"]["title"] == "ares-pipeline"  # a copy, not a view

def test_tag_is_sixteen_hex_characters_that_follow_the_key_and_the_id():
    tag = tag_of("qna:2b3b5c56de32", bytes(range(32)))
    assert ids.TAG.fullmatch(tag)
    assert tag_of("qna:2b3b5c56de32", bytes(32)) != tag and tag_of("qna:7d0e4b1c9a2f", bytes(range(32))) != tag

def test_h1s_derivations_for_the_test_key():
    key = bytes(range(32))
    assert tag_of("qna:2b3b5c56de32", key) == "4eb450bb3e22b520"
    assert group_of("0a1b2c3d-1794000000", key) == "f10774211135067e" and group_of(None, key) == "health"
    assert (summary_tag(key), summary_group(key)) == ("52594a91128aeb51", "8db04248183744a8")

def test_closed_states_are_the_six_of_c14():
    assert isinstance(CLOSED_STATES, frozenset)
    assert CLOSED_STATES == {"answered", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "cleared"}
