"""What a Pi session's record last asked its user to type, and how long that stands (`readers.standing`; CC-274, John's
J281): through the turns that begin by themselves, a goal's checkpoint, a mail, a background command's end, until his
own word, a newer request, or the work going on without him. Every word, code and command here is made up."""
import dataclasses

import pytest

from agent_inbox import suggested
from agent_inbox.readers.standing import GOES_ON, confirmed
from agent_inbox.readers.wardenheld import HOLD_CALL
from agent_inbox.shape.wardenhold import approve_text
from tests.test_pinative import ask as ask_user
from tests.test_pinative import assistant, entry, header, user
from tests.test_warden_reading import call, calls, goes_on, held, judged, nested, ran, release, says

A, B, C = "0a1b2c", "00ff00", "c0ffee"
ASK = "Please reply `approve the made-up push`."
WORDS = "approve the made-up push"


def by_itself(kind="agent-mail"):
    """A `custom_message` that begins a turn by itself."""
    return {"type": "custom_message", "customType": kind, "id": "cm000001", "timestamp": "2026-11-30T02:11:00.000Z",
            "content": "New.", "display": True}


def push(n, code, **kept):
    """The held call `c<n>` of its own command, with the ticket `code`."""
    return calls(call(f"c{n}", command=f"git push r{code}")), held(f"c{n}", why=release(code), **kept)


def worked(steps, first=0):
    return [one for n in range(first, first + steps) for one in (calls(call(f"w{n}", command="ls")), ran(f"w{n}"))]


def goal(text="", status="paused", *, call_id="g1", error=False, **arguments):
    """An `update_goal` call with its text and arguments, and its result."""
    said = [{"type": "text", "text": text}] if text else []
    return (entry({"role": "assistant", "stopReason": "toolUse", "content": [*said, {
                "type": "toolCall", "id": call_id, "name": "update_goal", "arguments": {"status": status, **arguments}}]}),
            entry({"role": "toolResult", "toolCallId": call_id, "toolName": "update_goal", "isError": error,
                   "content": [{"type": "text", "text": "Goal updated."}],
                   "details": {"goal": {"id": "goal1", "status": status}}}))


def boxed(cancelled):
    """A box of `ask_user` that he answered, or cancelled."""
    return [assistant(ask_user()), entry({"role": "toolResult", "toolCallId": "call_1", "toolName": "ask_user",
                                          "isError": False, "content": [{"type": "text", "text": "User answered: x"}],
                                          "details": {"cancelled": cancelled}})]


def read(*entries):
    return judged(header(), user(), *entries)


def offers(reading):
    """What the buttons of the request send: a hold's Approve, or each reply; empty for none pending."""
    if reading.state != "pending":
        return []
    return list(reading.asked.replies) if isinstance(reading.asked, suggested.Suggested) else [approve_text(reading.asked)]


# A request stands.

@pytest.mark.parametrize("kind", ["agent-mail", "background-task-notification", "subagent-notify"])
def test_a_request_stands_through_a_turn_that_began_by_itself(kind):
    for asked, sends in (([says(ASK)], WORDS), ([*push(1, A), says()], f"confirm {A}")):
        first = read(*asked)
        during = read(*asked, by_itself(kind))
        assert (during.state, during.standing, during.rests, during.ended) == ("none", first.asked, False, None)
        during = read(*asked, by_itself(kind), *worked(1), calls(call("w9")))
        assert (during.state, during.standing) == ("none", first.asked) and during.waiting
        after = read(*asked, by_itself(kind), *worked(1), says("The mail is read."))
        assert (after.asked, after.stood, offers(after)) == (first.asked, True, [sends]) and after.standing is None


def test_the_word_of_a_goals_audit_begins_no_turn():
    reading = read(says(ASK), by_itself("pi-goal-audit-event"))
    assert reading.state == "pending" and reading.rests and reading.ended is not None


def test_a_checkpoint_and_a_call_with_no_text_leave_the_request_as_it_was():
    """The usual sequence of a goal: the request, the checkpoint at once, one `update_goal` that says nothing more."""
    asked = [*push(1, A), says(f"Please reply `confirm {A}`.")]
    reading = read(*asked, goes_on(), *goal(reason="Waiting."), goes_on(), says("Still waiting."))
    assert reading.asked == read(*asked).asked and not reading.stood


def test_a_request_without_a_ticket_ends_with_the_eleventh_call_and_one_with_a_ticket_does_not():
    for asked, stands in (([says(ASK)], False), ([calls(call()), held(), says()], False), ([*push(1, A), says()], True)):
        assert read(*asked, *worked(GOES_ON), says("Done so far.")).state == "pending"
        assert (read(*asked, *worked(GOES_ON + 1), says("Done so far.")).state == "pending") is stands


def test_the_goals_own_calls_and_a_box_are_no_work_of_the_agents():
    looks = [one for n in range(12) for one in (calls(call(f"l{n}", name="get_goal")), ran(f"l{n}", tool="get_goal"))]
    assert offers(read(says(ASK), *looks, says("Still waiting."))) == [WORDS]


@pytest.mark.parametrize("asked", [[says(ASK)], [*push(1, A), says()]])
def test_his_own_word_ends_it(asked):
    assert read(*asked, user("Not now."), says("Understood.")).state == "none"
    assert read(*asked, *boxed(False), says("Understood.")).state == "none"  # his answer in a box
    assert read(*asked, *boxed(True), says("The box was cancelled.")).asked == read(*asked).asked
    standing = read(*asked, assistant(ask_user()))
    assert (standing.asked.call_id, standing.standing) == ("call_1", read(*asked).asked)  # the box goes first


def test_a_completed_goal_ends_it_and_a_refused_update_does_not():
    assert read(says(ASK), *goal(status="complete"), says("All done.")).state == "none"
    assert read(says(ASK), *goal(status="complete", error=True), says("Not yet.")).state == "pending"


def test_a_newer_request_takes_its_place():
    reading = read(says(ASK), by_itself(), says("Please reply `approve the other push`."))
    assert offers(reading) == ["approve the other push"] and not reading.stood


def test_a_turn_that_ended_in_an_error_is_not_over_and_one_that_he_broke_off_is():
    broken = entry({"role": "assistant", "content": [], "stopReason": "aborted"})
    failed = entry({"role": "assistant", "content": [], "stopReason": "error"})
    assert read(says(ASK), by_itself(), broken).state == "pending"
    reading = read(says(ASK), by_itself(), failed)
    assert reading.state == "none" and reading.standing is not None


def test_a_request_for_the_goals_resume_ends_as_the_goal_goes_on():
    assert offers(read(says("Please reply `/goal-resume`."))) == ["/goal-resume"]
    assert read(says("Please reply `/goal-resume`."), goes_on(), says("Going on.")).state == "none"


# Tickets.

def test_the_codes_of_a_phrase_are_read_whatever_marks_stand_between():
    for said, codes in [(f"confirm {A}", [(A,)]), (f"Reply **`confirm {A} {B}`** now", [(A, B)]),
                        (f"Confirm `{A}`, `{B}`", [(A, B)]), (f"confirm {A} and {B}", [(A, B)]),
                        (f"confirm {A}\n2. /goal-resume", [(A,)]), (f"confirm {A}; then confirm {B}", [(A,), (B,)]),
                        (f"the code {A}", []), ("confirm that", []), (f"confirm {A}7", [])]:
        assert confirmed(said) == codes, said


def test_an_older_ticket_goes_with_the_last_steps_where_the_agent_names_them_together():
    older = [*push(1, A), says("One."), by_itself()]
    both = read(*older, *push(2, B), says(f"Please type `confirm {A} {B}`."))
    assert offers(both) == [f"confirm {B} {A}"] and [one.ticket for one in both.asked.calls] == [B, A]
    alone = read(*older, *push(2, B), says(f"Please type `confirm {B}`. The other, {A}, can wait."))
    assert offers(alone) == [f"confirm {B}"] and alone.asked.call_id == HOLD_CALL + "c2"


def test_a_ticket_that_the_agent_names_after_other_work_is_asked_about_and_one_that_it_does_not_name_is_not():
    went_on = [*push(1, A), *worked(2)]
    assert offers(read(*went_on, says(f"Waiting for confirm {A}."))) == [f"confirm {A}"]
    assert read(*went_on, says("Done another way.")).state == "none"


def test_a_ticket_that_was_used_or_has_expired_is_never_offered():
    used = [*push(1, A), says(), user(f"confirm {A}"), calls(call("c2", command=f"git push r{A}")), ran("c2")]
    expired = [*push(1, A), says(), user("One."), says("1"), user("Two."), says("2"), user("Three.")]
    for past in (used, expired):
        assert read(*past, says(f"Please reply `confirm {A}`.")).state == "none"
        assert offers(read(*past, *push(3, B), says(f"Please reply `confirm {A} {B}`."))) == [f"confirm {B}"]
    third = [*push(1, A), says(), user("One."), says("1"), user("Two.")]  # his next message is the third
    assert offers(read(*third, says(f"Please reply `confirm {A}`."))) == [f"confirm {A}"]


def test_a_ticket_that_stands_is_not_renewed_by_its_calls_being_held_again():
    """pi-warden's `registerPending`: the fourth message after the first hold ends it all the same."""
    third = [*push(1, A), says(), user("One."), says("1"), user("Two."), says("2"), user("Three.")]
    held_again = [*third, *push(2, A), says()]
    assert offers(read(*held_again)) == [f"confirm {A}"]  # the newest hold's own: nothing better can be sent
    went_on = [*held_again, *worked(2), *push(3, B), says(f"Please reply `confirm {A} {B}`.")]
    assert offers(read(*went_on)) == [f"confirm {B}"]
    anew = [*third, user("Four."), *push(2, A), *worked(2), *push(3, B), says(f"Please reply `confirm {A} {B}`.")]
    assert offers(read(*anew)) == [f"confirm {B} {A}"]  # it had gone, and holds anew


def test_a_call_that_ran_inside_another_ends_its_ticket():
    made = ("bash", {"command": "git push"}, release(A))
    done = ("bash", {"command": "git push"}, None)
    asked = [calls(call(name="codemode")), nested(made, tool="codemode"), says(f"Please reply `confirm {A}`.")]
    assert offers(read(*asked)) == [f"confirm {A}"]
    again = [calls(call("c2", name="codemode")), nested(done, call_id="c2", tool="codemode", error=False)]
    assert read(*asked, by_itself(), *again, says("It went.")).state == "none"


def test_a_call_held_again_with_his_code_says_so_and_one_held_again_by_itself_is_the_same_hold():
    first = read(*push(1, A), says())
    assert read(*push(1, A), says(), by_itself(), calls(call("c2", command=f"git push r{A}")),
                held("c2", why=release(A)), says("Held again.")).asked == first.asked
    again = read(*push(1, A), says(), user(f"confirm {A.upper()}"), calls(call("c2", command=f"git push r{A}")),
                 held("c2", why=release(A)), says("Held again."))
    assert again.asked.call_id == HOLD_CALL + "c2" and [one.again for one in again.asked.calls] == [True]
    assert not first.asked.calls[0].again


def test_several_replies_one_of_them_the_code_are_each_a_button():
    reading = read(*push(1, A), says(f"1. Reply `approve the made-up patch`.\n2. Reply `confirm {A}` to send the mail."))
    assert offers(reading) == ["approve the made-up patch", f"confirm {A}"]


def test_a_code_whose_hold_lies_before_the_lines_goes_with_the_reply_that_the_agent_told():
    asked = [*push(1, A), says(f"Please type exactly:\n\n`confirm {A} {C}`")]
    assert offers(read(*asked)) == [f"confirm {A} {C}"]
    later = read(*asked, goes_on(), says(f"Paused pending the release: `confirm {A} {C}`"))
    assert later.asked == read(*asked).asked


# A goal's own words.

def test_the_goals_own_words_are_read_where_the_message_beside_them_tells_no_reply():
    told = "Reply \"approve the made-up push\" in this session, then run /goal-resume."
    reading = read(*goal(suggested_action=told, reason="The push waits."))
    assert offers(reading) == [WORDS] and reading.asked.said == f"{told}\n\nThe push waits."
    assert offers(read(*goal("Paused.", reason=told))) == [WORDS]
    own = read(*goal("Please reply `approve this one`.", suggested_action=told))
    assert offers(own) == ["approve this one"] and own.asked.said == "Please reply `approve this one`."
    for nothing in (goal(), goal("Paused.", suggested_action="", reason=" "), goal(reason=7),
                    goal(suggested_action=told, status="active"), goal(suggested_action=told, error=True)):
        assert read(*nothing).state == "none"


def test_a_hold_its_prose_and_the_goals_reason_are_one_request():
    asked = [*push(1, A), says(f"Please reply `confirm {A}`.")]
    for more in ([goes_on(), *goal(reason=f"Awaiting confirm {A}.")], goal(suggested_action=f"Reply confirm {A}."),
                 [by_itself(), *worked(1), *goal(reason=f"Awaiting confirm {A}.")]):
        assert read(*asked, *more).asked == read(*asked).asked


def test_a_hold_that_the_goals_own_call_ends_is_asked_about_with_the_goals_words():
    for held_call in ([calls(call()), held()], push(1, A)):
        reading = read(*held_call, *goal(reason="The push waits for approval."))
        assert reading.asked.call_id == HOLD_CALL + "c1" and reading.asked.said == "The push waits for approval."


def test_a_hold_whose_agent_said_nothing_takes_the_words_that_come_later():
    silent = entry({"role": "assistant", "content": [], "stopReason": "stop"})
    first, later = read(*push(1, A), silent).asked, read(*push(1, A), silent, goes_on(), says("The push waits.")).asked
    assert first.said == "" and later == dataclasses.replace(first, said="The push waits.")
