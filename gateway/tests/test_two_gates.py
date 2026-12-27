"""One call of an agent's that passes two gates of pi-warden (CC-274; the loop of 2026-12-26): an outer `mcp` call and
the inner call that it makes, each with a ticket of its own. A release spends its ticket, and pi-warden looks for a code
in the newest message alone, so single codes open one gate and shut the other for ever: Approve sends both codes, and
Auto-approve sends a code once until John acts. `Gates` stands in for pi-warden 2.21.12, by its `taint.js`
(`noteUserPrompt`, `registerPending`, `tryConsumeRuling`). Every code, tool and word here is made up."""
import re

import pytest

from agent_inbox.readers.standing import confirmed
from agent_inbox.readers.wardenheld import WardenHeld
from agent_inbox.shape.wardenhold import AGAIN, DECLINED, approve_text, is_hold
from agent_inbox.store import get_item, open_items
from agent_inbox.suggested import replies
from tests import test_warden_answer as held_answer
from tests.test_pinative import header, user
from tests.test_native_answer import answer
from tests.test_standing import by_itself, offers, read, worked
from tests.test_suggested import said_pi
from tests.test_suggested_answer import made, no_waits, tick  # noqa: F401
from tests.test_warden_reading import call, calls, held, nested, ran, release, says

X, Y, Z = "0a1b2c", "00ff00", "c0ffee"  # the outer gate's code, the inner's, and another call's
OUTER, INNER = "mcp", "mcp__made_up__send"
MCP = {"tool": "made_up_send", "args": '{"to":"nobody"}'}
BOTH = f"Please reply with **both codes in one message**: `confirm {X} confirm {Y}`."


def outer(n, code=X):
    """The agent's call, held at its first gate."""
    return calls(call(f"c{n}", name=OUTER, **MCP)), held(f"c{n}", tool=OUTER, why=release(code, "MCP write"))


def inner(n, code=Y, *, own=False):
    """The same call, let through its first gate and held at the second: in `nestedCalls`, or in its result's words."""
    said = calls(call(f"c{n}", name=OUTER, **MCP))
    if own:
        return said, held(f"c{n}", tool=INNER, toolName=OUTER, why=release(code))
    return said, nested((INNER, {"to": "nobody"}, release(code, "MCP write")), call_id=f"c{n}", tool=OUTER)


def went(n):
    return calls(call(f"c{n}", name=OUTER, **MCP)), ran(f"c{n}", tool=OUTER)


# What Approve sends.

@pytest.mark.parametrize("own", [False, True])
@pytest.mark.parametrize("words", [
    "Shall I?", BOTH, f"Please reply `confirm {Y}`.", f"Please reply `confirm {X} {Y}`."])
def test_a_call_held_at_its_second_gate_is_sent_the_code_of_the_first_with_its_own(own, words):
    at = [*outer(1), says(), user(f"confirm {X}"), *inner(2, own=own), says(words)]
    reading = read(*at)
    assert offers(reading) == [f"confirm {X} {Y}"] and [one.ticket for one in reading.asked.calls] == [Y]
    # The spent ticket of the first gate is issued again as that gate holds the call again
    back = read(*at, user(f"confirm {X} {Y}"), *outer(3), says(words))
    assert offers(back) == [f"confirm {Y} {X}"] and back.asked.calls[0].again
    assert read(*at, user(f"confirm {X} {Y}"), *outer(3), says(), user(f"confirm {Y} {X}"), *went(4),
                says("Sent.")).state == "none"


def test_the_codes_that_the_agent_names_after_other_work_are_the_calls_two():
    at = [*outer(1), says(), user(f"confirm {X}"), *inner(2), calls(call("w", command="ls")), ran("w")]
    assert offers(read(*at, says(BOTH))) == [f"confirm {X} {Y}"]
    assert offers(read(*at, says(f"Waiting for `confirm {Y}`."))) == [f"confirm {X} {Y}"]


def test_a_reply_beside_the_hold_keeps_both_codes():
    at = [*outer(1), says(), user(f"confirm {X}"), *inner(2), says(), by_itself(), *worked(1),
          says("Reply `approve the patch`.")]
    assert offers(read(*at)) == ["approve the patch", f"confirm {X} {Y}"]
    assert offers(read(*at, by_itself(), says("Reply `approve the list`."))) == ["approve the list", f"confirm {X} {Y}"]


def test_only_the_codes_of_the_same_call_that_he_sent_and_that_have_not_expired_go_with_it():
    after = [says(), user(f"confirm {X}")]
    other = calls(call("c2", name=OUTER, tool="made_up_send", args="{}")), held("c2", tool=OUTER, why=release(Z))
    assert offers(read(*outer(1), *after, *other, says())) == [f"confirm {Z}"]           # another call of the agent's
    assert offers(read(*outer(1), says(), user("Try again."), *inner(2), says())) == [f"confirm {Y}"]  # never sent
    assert offers(read(*outer(1), says(), user(DECLINED[0]), *inner(2), says())) == [f"confirm {Y}"]
    assert offers(read(*outer(1), *after, *went(2), user("Again."), *inner(3), says())) == [f"confirm {Y}"]  # it ran
    third = [*outer(1), *after, says("One."), user("Two.")]
    assert offers(read(*third, *inner(2), says())) == [f"confirm {X} {Y}"]
    assert offers(read(*third, says("Two."), user("Three."), *inner(2), says())) == [f"confirm {Y}"]


def test_the_agents_own_form_is_read_as_two_codes():
    form = f"confirm {X} confirm {Y}"
    assert confirmed(BOTH) == [(X, Y)] and replies(f"Please reply `{form}`.") == (form,)
    assert replies(f"The call still needs `{form}`.") == (form,) and replies(f"Please reply {form}.") == (form,)
    assert confirmed(f"confirm {X}\nconfirm {Y}") == [(X,), (Y,)]  # two lines, which may be a choice


# Auto-approve.

class Gates:
    """pi-warden's two gates of the one call, and an agent that tries the call once in each turn of the user's."""

    def __init__(self, deck, *, tells=BOTH, shut=False):
        self.deck, self.tells, self.shut = deck, tells, shut
        self.turn, self.pending, self.ran, self.n = 0, {X: 0}, 0, 1
        deck.on_send = self.prompted

    def opens(self, code, prompt):
        """`tryConsumeRuling`, and `registerPending` where it does not: a ticket let go is spent."""
        if self.pending.get(code, self.turn) < self.turn and re.search(rf"\b{code}\b", prompt) and not self.shut:
            del self.pending[code]
            return True
        self.pending.setdefault(code, self.turn)
        return False

    def prompted(self, text):
        self.turn, self.n = self.turn + 1, self.n + 1
        self.pending = {code: turn for code, turn in self.pending.items() if self.turn - turn <= 3}
        if not self.opens(X, text):
            came = [*outer(self.n), said_pi(self.tells)]
        elif not self.opens(Y, text):
            came = [*inner(self.n), said_pi(self.tells)]
        else:
            self.ran += 1
            came = [*went(self.n), said_pi("Sent.")]
        self.deck.entries += [held_answer.typed(text), *came]


def loop(tmp_path, *, rounds=6, **kept):
    """The call held at its first gate, Auto-approve on with its second box, and `rounds` looks of the gateway's."""
    ctx, deck, _ = made(tmp_path, [header(), user("Send it."), said_pi("At work.")], auto=True, protected=True)
    gates = Gates(deck, **kept)
    deck.entries += [*outer(1), said_pi("The call is held. Shall I?")]
    deck.save()
    looks(ctx, rounds)
    return ctx, deck, gates


def looks(ctx, rounds=6):
    for _ in range(rounds):
        tick(ctx, 10)


def stands(ctx):
    (item,) = [one for one in open_items(ctx.db) if is_hold(one)]
    assert item["state"] == "open" and item["stream"] == "blocking" and item["answer"] is None
    assert [one["enabled"] for one in item["options"]] == [True, True] and item["context"].startswith(AGAIN)
    return item


@pytest.mark.parametrize("tells", [BOTH, "The call is held again. Shall I?"])
def test_auto_approve_sends_two_messages_the_second_with_both_codes_and_his_one_press_ends_it(tmp_path, tells):
    ctx, deck, gates = loop(tmp_path, tells=tells)
    assert deck.sent == [f"confirm {X}", f"confirm {X} {Y}"] and gates.ran == 0  # the first gate's ticket was spent
    item = stands(ctx)
    status, _ = answer(ctx, item, "1")
    assert status == 202 and deck.sent[2:] == [f"confirm {Y} {X}"] and gates.ran == 1
    looks(ctx)
    assert len(deck.sent) == 3 and get_item(ctx.db, item["id"])["state"] == "answered"


def test_a_second_message_that_finds_both_tickets_issued_runs_the_call_and_nothing_more_is_sent(tmp_path):
    ctx, deck, gates = loop(tmp_path, rounds=1)
    assert deck.sent == [f"confirm {X}"]
    gates.pending[X] = gates.turn  # the agent tried the call once more in that turn, which the record's tail has not
    looks(ctx)
    assert deck.sent == [f"confirm {X}", f"confirm {X} {Y}"] and gates.ran == 1
    assert not [one for one in open_items(ctx.db) if is_hold(one)]


def test_a_call_that_no_code_releases_is_his_after_one_message_and_after_each_act_of_his(tmp_path):
    ctx, deck, gates = loop(tmp_path, shut=True)
    assert deck.sent == [f"confirm {X}"]
    answer(ctx, stands(ctx), "1")
    assert deck.sent == [f"confirm {X}"] * 2
    looks(ctx)  # his press lets Auto-approve send it once more, as J267 has it for a suggested reply
    assert deck.sent == [f"confirm {X}"] * 3 and gates.ran == 0
    stands(ctx)


def test_a_hold_without_a_ticket_is_taken_as_before(tmp_path):
    ctx, deck, _ = made(tmp_path, [header(), user("Go on."), said_pi("At work.")], auto=True, protected=True)
    for n in (1, 2):
        deck.entries += [calls(call(f"c{n}")), held(f"c{n}"), said_pi("Shall I?")]
        deck.save()
        tick(ctx, 10)
        assert len(deck.sent) == n


def test_what_is_read_as_a_hold_is_one():
    assert isinstance(read(*inner(1), says()).asked, WardenHeld) and approve_text(read(*outer(1), says()).asked) == \
        f"confirm {X}"
