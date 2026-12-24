"""Every send into a Pi session goes by the gateway's own way, whatever the approved copy says (the coordinator's
ruling of 2026-12-04; CC-138). The copy's way takes a session's identity and its baseline from the director's
launcher, which knows no Pi session and can deliver nothing to Pi's composer: with a copy approved, John's chat
message to a Pi session and his answer to a call that pi-warden held were each refused `session_changed` with
nothing typed, for as long as the copy stood. So a copy that allows the path sends nothing into a Pi session
itself; the gateway's own way carries it, under its own guards. What the path refuses it still refuses: the kill
switch and the breaker stop every send, and a write that only a copy carries waits for one. A session of another
tool, and a conductor's own session, go as they went."""
import dataclasses
import json

import pytest

from agent_inbox.executors import conductor, native
from agent_inbox.executors.conductor import send
from agent_inbox.readers.wardenheld import SEND_OP
from agent_inbox.store import get_item
from tests.helpers import fake_runner, kept_as, run
from tests.test_conductor_route import NOW, SENT, STEWARD_CHAT, launched, rows, setup
from tests.test_conductor_route import SID as STEWARD
from tests.test_conductor_route import sends as agent_deck_sends
from tests.test_conductor_route import steward_session
from tests.test_native_answer import answer, receipt
from tests.test_own_way_mid_call import WORDS, dialog_standing
from tests.test_piasks import PI, SID
from tests.test_warden_answer import ID, made, state
from tests.test_warden_item import APPROVE

CHAT = f"chat:{SID}"


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 3)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)


def approved(tmp_path, **more):
    """A Pi session at its prompt after a call that pi-warden held, its item made, with the direct route's copy
    approved and its path allowed: `(ctx, deck, item)`. The deck answers a read of the record, a look at the pane
    and agent-deck's send, and any call of the director's launcher is its failure."""
    return made(tmp_path, paused=False, **more)


def own(ctx):
    """The sends' rows, each as its state, its op and whether its baseline is the own way's."""
    return [(row["state"], row["op"], json.loads(row["baseline"] or "{}").get(conductor._OWN_WAY))
            for row in ctx.db.execute("SELECT state, op, baseline FROM conductor_sends ORDER BY rowid")]


# With the copy approved.

def test_his_chat_message_to_a_pi_session_is_typed_by_the_own_way_while_a_copy_is_approved(tmp_path):
    ctx, deck, _ = approved(tmp_path)
    got = run(send(ctx, PI, "Leave it; do this instead.", chat_id=CHAT, op="message"))
    assert (got["state"], got["code"]) == ("sent", None) and deck.sent == ["Leave it; do this instead."]
    assert own(ctx) == [("sent", "message", True)]
    (argv,) = [argv for argv, _ in deck.calls if "send" in argv]
    assert argv == conductor.send_argv(ctx.cfg, PI, guarded=False)   # and nothing of the director's was run


def test_the_holds_approve_is_delivered_by_the_own_way_while_a_copy_is_approved(tmp_path):
    ctx, deck, item = approved(tmp_path)
    status, _ = answer(ctx, item, "1")
    assert status == 202 and deck.sent == [APPROVE]
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None)
    assert state(ctx) == ("answered", None, "answered") and own(ctx) == [("sent", SEND_OP, True)]


def test_a_remote_pi_sessions_send_goes_by_the_own_way_too(tmp_path):
    ctx, deck, item = approved(tmp_path, far=True)
    answer(ctx, item, "1")
    assert deck.sent == [APPROVE] and receipt(ctx)["state"] == "recorded" and own(ctx) == [("sent", SEND_OP, True)]


def test_a_write_that_only_a_copy_carries_goes_into_a_pi_session_by_the_own_way_once_a_copy_allows_it(tmp_path):
    # A declared poll's label: no copy, no send, as ever; with a copy, the gateway's own way and never the copy's
    ctx, deck, _ = made(tmp_path)                                    # the path paused, as with no copy approved
    got = run(send(ctx, PI, "Yes", chat_id=CHAT, op="answer", item_id="ask:d-1"))
    assert (got["state"], got["code"]) == ("refused", "router_drift") and deck.sent == []
    ctx, deck, _ = approved(tmp_path / "approved")
    got = run(send(ctx, PI, "Yes", chat_id=CHAT, op="answer", item_id="ask:d-1"))
    assert got["state"] == "sent" and deck.sent == ["Yes"] and own(ctx) == [("sent", "answer", True)]


def test_the_records_check_holds_every_such_send_back_from_a_session_in_the_middle_of_a_call(tmp_path):
    # pi-warden's dialog standing, before the reader has kept it: with the copy approved too, nothing is typed, not
    # even his own words, which go into a session's work where its editor takes the keys (CC-235)
    for at, (op, item_id, code) in enumerate((("message", None, "menu"), ("answer", "ask:d-1", "working"))):
        ctx, session, pane, sent = dialog_standing(tmp_path / str(at), 1, paused=False)
        got = run(send(ctx, session, WORDS, chat_id=CHAT, op=op, item_id=item_id))
        assert (got["state"], got["code"]) == ("refused", code), op
        assert sent == [] and pane.keys == [] and pane.open


# What the path refuses, it refuses still.

@pytest.mark.parametrize("op", ["message", SEND_OP])
def test_the_kill_switch_stops_a_send_into_a_pi_session(tmp_path, op):
    ctx, deck, _ = approved(tmp_path)
    ctx.cfg.kill_switch_path.touch()
    got = run(send(ctx, PI, "Leave it.", chat_id=CHAT, op=op))
    assert (got["state"], got["code"]) == ("refused", "not_sent") and deck.sent == [] and deck.calls == []


def test_the_kill_switch_stops_the_holds_approve_and_the_answer_is_kept(tmp_path):
    ctx, deck, item = approved(tmp_path)
    ctx.cfg.kill_switch_path.touch()
    status, body = answer(ctx, item, "1")
    assert deck.sent == [] and get_item(ctx.db, ID)["state"] != "answered"
    if status == 202:                                                # taken before the switch was read: kept
        assert state(ctx) == kept_as(receipt(ctx), "unbegun")


def test_the_breaker_stops_a_send_into_a_pi_session(tmp_path):
    ctx, deck, _ = approved(tmp_path)
    ctx.switches._trip("digest_mismatch", float(NOW))
    got = run(send(ctx, PI, "Leave it.", chat_id=CHAT, op="message"))
    assert (got["state"], got["code"]) == ("refused", "not_sent") and deck.sent == []


# A session of another tool, and a conductor's own.

def test_a_claude_sessions_send_still_takes_the_copys_way(tmp_path):
    ctx, _ = setup(tmp_path)
    plain = next(one for one in ctx.catalog.sessions().values()
                 if one.tool == "claude" and one.status == "waiting" and conductor.conductor_name_of(one) is None)
    ctx.run = fake_runner({("session", "send"): SENT, "transcript": {"outcome": "pending", "state": {"cursor": 1}},
                           "identity": {"session": plain.id, "tool": "claude"}}, ctx.calls)
    got = run(send(ctx, plain, "Status?", chat_id=f"chat:{plain.id}", op="message"))
    assert got["state"] == "sent" and launched(ctx, "identity") != []
    assert [json.loads(row["baseline"]).get(conductor._OWN_WAY) for row in rows(ctx)] == [None]
    assert "--require-input-prompt" in agent_deck_sends(ctx)[0][0]


def test_the_kill_switch_stops_a_claude_sessions_send_as_before(tmp_path):
    ctx, _ = setup(tmp_path)
    ctx.cfg.kill_switch_path.touch()
    got = run(send(ctx, steward_session(ctx), "Status?", chat_id=STEWARD_CHAT, op="message"))
    assert (got["state"], got["code"]) == ("refused", "not_sent") and ctx.calls == []


def test_a_conductors_own_session_goes_as_it_went_whatever_its_tool(tmp_path):
    ctx, _ = setup(tmp_path)
    assert conductor.conductor_name_of(steward_session(ctx)) is not None
    ctx.catalog._local[STEWARD] = dataclasses.replace(ctx.catalog._local[STEWARD], tool="pi")
    got = run(send(ctx, steward_session(ctx), "Status?", chat_id=STEWARD_CHAT, op="message"))
    assert got["state"] == "sent" and launched(ctx, "identity") != []
    assert [json.loads(row["baseline"]).get(conductor._OWN_WAY) for row in rows(ctx)] == [None]
