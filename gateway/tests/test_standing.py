"""What a Pi session's record last asked its user to type, and how long that stands (`readers.standing`; CC-274, John's
J281): through the turns that begin by themselves, a goal's checkpoint, a mail, a background command's end, until his
own word, a newer request, or the work going on without him. Every word, code and command here is made up."""
import dataclasses

import pytest

from agent_inbox import suggested
from agent_inbox.readers.standing import confirmed
from agent_inbox.readers.wardenheld import HOLD_CALL, WardenHeld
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


def boxed(cancelled, answer="x"):
    """A box of `ask_user` that he answered with `answer`, or cancelled."""
    return [assistant(ask_user()), entry({"role": "toolResult", "toolCallId": "call_1", "toolName": "ask_user",
                                          "isError": False,
                                          "content": [{"type": "text", "text": f"User answered: {answer}"}],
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


@pytest.mark.parametrize("asked", [[says(ASK)], [calls(call()), held(), says()], [*push(1, A), says()]])
def test_the_agents_other_work_ends_no_request(asked):
    """A record of 2026-12-26: `still awaits typed approval`, after more than ten calls of other work."""
    assert read(*asked, *worked(40), says("The rest is done.")).asked == read(*asked).asked


def test_a_held_call_that_ran_ends_its_hold_and_one_of_two_does_not():
    two = [calls(call("c1", command="rm a"), call("c2", command="rm b")), held("c1"), held("c2"), says()]
    first, second = ([calls(call(f"d{one}", command=f"rm {one}")), ran(f"d{one}")] for one in "ab")
    assert read(*two, by_itself(), *first, says("One went.")).asked == read(*two).asked
    assert read(*two, by_itself(), *first, *second, says("Both went.")).state == "none"
    again = [calls(call("e", command="rm a")), held("e")]
    assert read(*two, by_itself(), *first, *again, *second, says("Held again.")).state == "pending"


def test_the_goals_own_calls_and_a_box_are_no_work_of_the_agents():
    looks = [one for n in range(12) for one in (calls(call(f"l{n}", name="get_goal")), ran(f"l{n}", tool="get_goal"))]
    assert offers(read(says(ASK), *looks, says("Still waiting."))) == [WORDS]


@pytest.mark.parametrize("asked", [[says(ASK)], [*push(1, A), says()]])
def test_his_own_word_ends_it(asked):
    assert read(*asked, user("Not now."), says("Understood.")).state == "none"
    assert read(*asked, *boxed(False, "No, leave it."), says("Understood.")).state == "none"  # his answer in a box
    assert read(*asked, *boxed(True), says("The box was cancelled.")).asked == read(*asked).asked
    standing = read(*asked, assistant(ask_user()))
    assert (standing.asked.call_id, standing.standing) == ("call_1", read(*asked).asked)  # the box goes first


def test_an_answer_in_a_box_ends_every_request_but_a_ticket_which_none_releases():
    for asked, stands in (([says(ASK)], False), ([calls(call()), held(), says()], False),
                          ([*push(1, A), says()], True)):
        assert (read(*asked, *boxed(False, "Type it in the chat"), says("Waiting.")).state == "pending") is stands
    # asked in the hold's own turn, before that turn's end
    reading = read(*push(1, A), *boxed(False, "I'll type it in the chat"), says("Waiting for it."))
    assert offers(reading) == [f"confirm {A}"]
    assert read(*push(1, A), *boxed(False, "Cancel the push"), says("Left unrun.")).state == "none"
    assert read(*push(1, A), *boxed(False, suggested.TELLS), says("Waiting.")).state == "none"  # words are on their way


def test_a_completed_goal_ends_it_and_a_refused_update_does_not():
    assert read(says(ASK), *goal(status="complete"), says("All done.")).state == "none"
    assert read(says(ASK), *goal(status="complete", error=True), says("Not yet.")).state == "pending"


def test_a_newer_request_takes_its_place():
    reading = read(says(ASK), by_itself(), says("Please reply `approve the other push`."))
    assert offers(reading) == ["approve the other push"] and not reading.stood


def test_the_same_replies_told_again_are_the_same_request_but_for_the_goals_resume():
    """Else each mail's turn would close the poll, bring another and undo his Stay blocked."""
    first, again = {**says(ASK), "id": "a0000001"}, {**says(f"Still waiting. {ASK}"), "id": "a0000002"}
    told = read(first, by_itself(), again)
    assert told.asked == read(first).asked and not told.stood
    hold = [calls(call()), held(), says(ASK)]  # a hold of no ticket, whose Approve is those words
    assert read(*hold, by_itself(), again).asked == read(*hold).asked
    resume = {**says("Please reply `/goal-resume`."), "id": "a0000003"}
    assert read(resume, by_itself(), {**resume, "id": "a0000004"}).asked.call_id.endswith("4")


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


@pytest.mark.parametrize("verb", ["approve", "commit", "I approve the made-up push,"])
def test_a_reply_with_a_tickets_code_names_the_ticket_whatever_its_verb(verb):
    asks = says(f"Please reply `{verb} {A}`.")
    for work in (worked(1), [says(), by_itself()]):
        reading = read(*push(1, A), *work, asks)
        assert isinstance(reading.asked, WardenHeld) and offers(reading) == [f"confirm {A}"]
    used = [*push(1, A), says(), user(f"confirm {A}"), calls(call("c2", command=f"git push r{A}")), ran("c2")]
    assert read(*used, asks).state == "none"


def test_a_reply_without_the_code_stands_beside_the_tickets_and_never_alone():
    """pi-warden's `tryConsumeRuling`: no other approval releases the call."""
    asked = [*push(1, A), says(f"Reply confirm {A}."), by_itself(), *worked(1)]
    asks = says(ASK)
    both = read(*asked, asks)
    assert offers(both) == [WORDS, f"confirm {A}"]
    assert offers(read(*asked, asks, by_itself(), says("Reply `approve the other push`."))) == [
        "approve the other push", f"confirm {A}"]
    assert read(*asked, asks, by_itself(), says(ASK)).asked == both.asked
    assert offers(read(*asked, says("Then send `/goal-resume`."))) == [f"confirm {A}"]


@pytest.mark.parametrize("his, said", [
    ("No. Leave that call unrun.", f"Understood, it stays held. If you change your mind, reply `confirm {A}`."),
    ("No. Leave that call unrun.", f"Left unrun. It still needs `confirm {A}` to go."),
    (f"confirm {A}", f"Received `confirm {A}`. The push runs once the goal resumes."),
    ("What is it?", f"I will not wait for confirm {A} any longer."),
    ("What is it?", f"A push. If you want it, reply confirm {A}.")])
def test_a_ticket_that_he_declined_or_used_or_that_is_only_told_of_is_not_offered_again(his, said):
    assert read(*push(1, A), says(), user(his), says(said)).state == "none"


def test_a_ticket_that_he_asked_about_or_whose_call_was_held_again_is_offered():
    asks = says(f"It pushes one commit. Waiting for `confirm {A}`.")
    assert offers(read(*push(1, A), says(), user("What is it?"), asks)) == [f"confirm {A}"]
    again = [user(f"confirm {A}"), *push(2, A), *worked(1), asks]
    assert offers(read(*push(1, A), says(), *again)) == [f"confirm {A}"]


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
    for action in ('John either types a chat reply such as "approve the made-up push", or stops it.',
                   'John sends in chat: "approve the made-up push"'):
        assert offers(read(*goal(suggested_action=action))) == [WORDS]
        assert read(says(action)).state == "none"  # in a message it may tell what he did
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
