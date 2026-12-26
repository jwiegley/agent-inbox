"""Every send goes by the gateway's own way, a copy approved or not (CC-138 for a Pi session, which the director's
launcher knows nothing of; CC-271 for every other): John's chat message and his answer to a call that pi-warden held
are typed by agent-deck with nothing of the director's, under the own way's guards. The kill switch and the breaker
stop every send."""
import json

import pytest

from agent_inbox.executors import conductor, native
from agent_inbox.executors.conductor import send
from agent_inbox.readers.wardenheld import SEND_OP
from agent_inbox.store import get_item
from tests.helpers import kept_as, run
from tests.test_conductor_route import NOW, STEWARD_CHAT, launched, rows, setup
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
    return made(tmp_path, **more)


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


def test_a_declared_polls_label_goes_into_a_pi_session_by_the_own_way(tmp_path):
    ctx, deck, _ = approved(tmp_path)
    got = run(send(ctx, PI, "Yes", chat_id=CHAT, op="answer", item_id="ask:d-1"))
    assert got["state"] == "sent" and deck.sent == ["Yes"] and own(ctx) == [("sent", "answer", True)]


def test_the_records_check_holds_every_such_send_back_from_a_session_in_the_middle_of_a_call(tmp_path):
    # pi-warden's dialog standing, before the reader has kept it: with the copy approved too, nothing is typed, not
    # even his own words, which go into a session's work where its editor takes the keys (CC-235)
    for at, (op, item_id, code) in enumerate((("message", None, "menu"), ("answer", "ask:d-1", "working"))):
        ctx, session, pane, sent = dialog_standing(tmp_path / str(at), 1)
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

def test_a_claude_sessions_send_and_a_conductors_own_go_by_the_own_way_too(tmp_path):
    ctx, _ = setup(tmp_path)
    plain = next(one for one in ctx.catalog.sessions().values()
                 if one.tool == "claude" and one.status == "waiting" and conductor.conductor_name_of(one) is None)
    for one in (plain, steward_session(ctx)):
        assert run(send(ctx, one, "Status?", chat_id=f"chat:{one.id}", op="message"))["state"] == "sent"
    assert launched(ctx, "identity") == [] and launched(ctx, "transcript") == []   # nothing of the director's was run
    assert [json.loads(row["baseline"])[conductor._OWN_WAY] for row in rows(ctx)] == [True, True]
    assert all("--require-input-prompt" in argv for argv, _ in agent_deck_sends(ctx))


def test_the_kill_switch_stops_a_claude_sessions_send_as_before(tmp_path):
    ctx, _ = setup(tmp_path)
    ctx.cfg.kill_switch_path.touch()
    got = run(send(ctx, steward_session(ctx), "Status?", chat_id=STEWARD_CHAT, op="message"))
    assert (got["state"], got["code"]) == ("refused", "not_sent") and ctx.calls == []
