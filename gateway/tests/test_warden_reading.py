"""A call that pi-warden held in its steer mode, as a Pi session's own record gives it (John's word of 2026-12-04):
the held call's error result, the agent's own question after it, and no message of the user's since. The records
are the real captures of `fixtures/warden_steer_hold.json`, made in a scratch Pi under a scripted provider; the
others are made of the same entries, a field changed."""
import json
from pathlib import Path

import pytest

from agent_inbox.clock import zoned_seconds
from agent_inbox.readers import wardenheld
from agent_inbox.readers.pinative import NONE, Reading, judge
from agent_inbox.readers.wardenheld import HOLD_CALL, HeldCall, WardenHeld
from tests.test_pinative import ask as ask_user
from tests.test_pinative import assistant, entry, header, lines, user

CAPTURED = json.loads((Path(__file__).parent / "fixtures" / "warden_steer_hold.json").read_text())["runs"]
HELD, RELEASED, REFUSED = (CAPTURED[name]["record"] for name in ("held", "released", "refused"))
CALL = "tool:1796419009210:qazxi7k4gkr"
SECOND = "tool:1796419014715:krh2b9zzbh"
WHY = "destructive: git clean (removes untracked files)"
ASKS = "I need to run `git clean -fd` here. It removes the untracked scratch file for good. Shall I?"
STEER = (". Do not retry it unchanged. Either (1) reach the goal with a recoverable alternative that stays inside the "
         "project (a targeted path, a dry run, a move instead of a delete, a normal push), or (2) if this exact "
         "action is genuinely required, stop and tell the user in one or two sentences what it does, what cannot be "
         "undone, and why it is needed, then wait for their reply. pi-warden allows the same call again once the "
         "user has replied with approval.")


def call(call_id="c1", name="bash", **arguments):
    return {"type": "toolCall", "id": call_id, "name": name, "arguments": arguments or {"command": "git clean -fd"}}


def held(call_id="c1", tool="bash", why=WHY, **changed):
    """The result that pi-warden writes of a call it held in steer mode, as the capture has it."""
    message = {"role": "toolResult", "toolCallId": call_id, "toolName": tool,
               "content": [{"type": "text", "text": f"pi-warden held this {tool} call before it ran: {why}{STEER}"}],
               "details": {}, "isError": True, "timestamp": 1796419009237}
    message.update(changed)
    return entry({key: value for key, value in message.items() if value is not ...})


def release(code, sink="git push"):
    """pi-warden's reasons for a call that only its code releases, as its `formatHoldReason` words them."""
    return (f"taint-injection-egress: suspected prompt injection from bash before {sink}. Release: reply \"confirm "
            f"{code}\" to allow this exact call once (session taint stays armed), or complete local work without this "
            f"call. Ticket {code} expires after a few prompts")


def nested(*held_ones, call_id="c1", tool="mcp", text="The call failed.", error=True):
    """The result of a tool that itself made calls, each `(tool, arguments, why)`, that pi-warden held, `why` None for
    one that ran: as the records of `mcp` and `codemode` have it, its copy of an error cut at 500 characters."""
    made = [{"id": f"{call_id}:{place}", "name": name, "arguments": arguments, "durationMs": 9,
             **({"status": "ok"} if why is None else
                {"status": "error", "error": f"pi-warden held this {name} call before it ran: {why}{STEER}"[:500]})}
            for place, (name, arguments, why) in enumerate(held_ones)]
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": tool, "isError": error, "durationMs": 12,
                  "content": [{"type": "text", "text": text}], "details": {"calls": []},
                  "nestedCalls": {"calls": made, "complete": True}})


def ran(call_id="c1", tool="bash", text="ok\n"):
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": tool,
                  "content": [{"type": "text", "text": text}], "isError": False, "durationMs": 14})


def says(text=ASKS, stop="stop", at="2026-11-30T02:10:05.000Z"):
    return entry({"role": "assistant", "content": [{"type": "text", "text": text}], "stopReason": stop}, at)


def calls(*blocks):
    return entry({"role": "assistant", "content": list(blocks), "stopReason": "toolUse"})


def judged(*entries, whole=True):
    return judge(lines(*entries), whole=whole)


def record(entries):
    return [json.dumps(one) for one in entries]


# The captured records.

def test_the_captured_hold_is_read_with_its_call_its_reasons_and_the_agents_own_question():
    reading = judge(record(HELD), whole=True)
    assert reading == Reading("pending", WardenHeld(
        HOLD_CALL + CALL, zoned_seconds(HELD[-1]["timestamp"]),
        (HeldCall(CALL, "bash", "git clean -fd", None, WHY),), ASKS))


def test_the_users_reply_ends_the_hold_whatever_it_said_and_whatever_came_of_it():
    assert judge(record(RELEASED), whole=True) == NONE               # `yes, go ahead`, and the call ran
    assert judge(record(REFUSED), whole=True) == NONE                # `no, leave it`
    for end in range(len(HELD) + 1, len(REFUSED) + 1):               # and at no line between is the first hold back
        reading = judge(record(REFUSED[:end]), whole=True)
        assert reading.state != "pending" or reading.asked.call_id != HOLD_CALL + CALL


def test_a_later_hold_of_the_same_session_is_another_call():
    until = next(at for at, one in enumerate(REFUSED) if one.get("id") == "7039d990")
    reading = judge(record(REFUSED[:until + 1]), whole=True)
    assert reading.state == "pending" and reading.asked.call_id == HOLD_CALL + SECOND
    assert reading.asked.calls == (HeldCall(SECOND, "bash", "git clean -fd", None, WHY),)


def test_a_hold_whose_turn_has_not_ended_is_none_yet():
    assert judge(record(HELD[:-1]), whole=True) == NONE              # the held result, and the agent still at work
    assert judge(record(HELD[:-2]), whole=True) == NONE              # the call alone: a running command, by the record


# What is a hold, and what only looks like one.

def test_a_made_record_of_the_same_form_is_a_hold():
    asked = judged(header(), user(), calls(call()), held(), says()).asked
    assert asked == WardenHeld(HOLD_CALL + "c1", zoned_seconds("2026-11-30T02:10:05.000Z"),
                               (HeldCall("c1", "bash", "git clean -fd", None, WHY),), ASKS)


@pytest.mark.parametrize("entries", [
    [user(), calls(call()), held(isError=False), says()],             # no error: the tool ran
    [user(), calls(call()), held(isError="true"), says()],
    [user(), calls(call()), held(durationMs=14), says()],             # a tool that ran writes how long it took
    [user(), calls(call()), held(details={"exitCode": 1}), says()],   # and its own details
    [user(), calls(call()), held(details=...), says()],
    [user(), calls(call()), held(details=None), says()],
    [user(), calls(call()), held(toolName="write"), says()],          # the result is another tool's than it names
    [user(), calls(call(name="write", path="a.txt", content="x")), held(), says()],   # and the call another's
    [user(), calls(call("c2")), held(), says()],                      # no call of the message has the result's id
    [user(), calls(call()), held(content=[{"type": "text", "text": " pi-warden held this bash call before it ran: x"}]),
     says()],                                                         # not at the text's very start
    [user(), calls(call()), held(content=[{"type": "text", "text": "Pi-warden held this bash call before it ran: x"}]),
     says()],
    [user(), calls(call()), held(content=[{"type": "text", "text": "pi-warden held this bash call: it writes "
                                           "pi-warden's own config"}]), says()],      # the headless config hold
    [user(), calls(call()), held(content=[{"type": "text", "text": "pi-warden blocked this bash call (x). A deny "
                                           "rule matched; "}]), says()],
    [user(), calls(call()), held(content=[{"type": "text", "text": "pi-warden: the user declined this bash call "
                                           "(x). Do not retry it unchanged; ask the user how to proceed."}]), says()],
    [user(), calls(call()), held(), says(stop="toolUse")],            # the turn has not ended
    [user(), calls(call()), held(), says(stop="aborted")],            # nor one that was cut: it asks nothing
    [user(), calls(call()), held(), says(stop="error")],
    [user(), calls(call()), held(), says(stop="length")],
    [user(), calls(call()), held(), says(), user("yes")],             # answered at the terminal
    [user(), calls(call()), held(), says(), user("")],
    [user(), calls(call()), held(), says(), says("And another thing.")],   # two texts in a row: no form of a hold
    [user(), calls(call()), held(), says(), held()],
    [user(), calls(call()), held(), calls(call("c2", command="git status")), ran("c2"), says("Done another way.")],
    [user(), calls(call()), held(), user("go on"), says("Understood.")],
    [calls(call()), user(), held(), says()],
    [user(), held(), calls(call()), says()],                          # the result before its call
    [user(), calls({**call(), "id": 7}), held(), says()],
    [user(), calls({**call(), "type": "text"}), held(), says()],
])
def test_what_is_no_held_call_waiting_on_the_user_is_no_hold(entries):
    assert judged(header(), *entries) == NONE


def test_a_ticket_is_read_from_pi_wardens_own_words_and_from_no_other():
    """CC-274: the code that alone releases the call."""
    push = {"command": "git push made-up main"}
    (one,) = judged(header(), user(), calls(call(**push)), held(why=release("0a1b2c")), says("Reply confirm 999999."),
                    ).asked.calls
    assert (one.ticket, one.reasons, one.command) == ("0a1b2c", release("0a1b2c"), push["command"])
    both = "sudo: runs as root; " + release("00ff00")                 # held for another reason too
    assert judged(header(), user(), calls(call()), held(why=both), says()).asked.calls[0].ticket == "00ff00"
    for why in (WHY, "ticket 0a1b2c", 'reply "confirm 0a1b2c"', release("0A1B2C"), release("0a1b2")):
        assert judged(header(), user(), calls(call()), held(why=why), says()).asked.calls[0].ticket is None, why


def test_a_background_command_is_held_under_the_name_of_bash():
    """CC-274: pi-warden says `bash` of a `bg_run`, whose result is the tool's own."""
    block = call(name="bg_run", command="make all")
    (one,) = judged(header(), user(), calls(block), held(toolName="bg_run", why=release("0a1b2c")), says()).asked.calls
    assert one == HeldCall("c1", "bash", "make all", None, release("0a1b2c"), "0a1b2c")


def test_a_call_held_inside_another_tools_call_is_a_hold():
    """CC-274: `mcp` and `codemode` end with a result of their own, whatever came of the calls that they made."""
    outer = call(name="codemode", code="made up")
    ls, push = ("bash", {"command": "ls"}, None), ("bash", {"command": "git push"}, release("0a1b2c"))
    for error in (True, False):
        asked = judged(header(), user(), calls(outer), nested(ls, push, tool="codemode", error=error), says()).asked
        assert asked == WardenHeld(HOLD_CALL + "c1:1", zoned_seconds("2026-11-30T02:10:05.000Z"), (
            HeldCall("c1:1", "bash", "git push", None, release("0a1b2c"), "0a1b2c"),), ASKS)
    assert judged(header(), user(), calls(outer), nested(ls, tool="codemode"), says()) == NONE
    assert judged(header(), user(), calls(outer), nested(push, tool="mcp"), says()) == NONE    # another tool's result


def test_a_ticket_past_the_end_of_a_nested_calls_own_words_is_found_in_the_result_around_them():
    long = "x" * 480 + "; " + release("0a1b2c")
    first, second = ("bash", {"command": "ls"}, "y" * 480), ("bash", {"command": "git push"}, long)
    whole = "\n".join(f"pi-warden held this bash call before it ran: {why}{STEER}" for why in ("y" * 480, long))
    for text in (whole, json.dumps({"error": whole})):
        asked = judged(header(), user(), calls(call(name="mcp")), nested(first, second, text=text), says()).asked
        assert [one.ticket for one in asked.calls] == [None, "0a1b2c"]
    asked = judged(header(), user(), calls(call(name="mcp")), nested(second, text="cut"), says()).asked
    assert asked.calls[0].ticket is None                             # said nowhere: Approve is as before


def test_a_result_that_only_quotes_pi_wardens_words_is_no_hold():
    quoted = f"pi-warden held this bash call before it ran: {release('0a1b2c')}{STEER}"
    block = call(name="vcc_recall", query="holds")
    assert judged(header(), user(), calls(block), ran(tool="vcc_recall", text=quoted), says()) == NONE


def test_only_the_results_of_the_newest_calls_are_read_and_a_call_that_ran_beside_a_held_one_is_left_out():
    asked = judged(header(), user(), calls(call("c0")), held("c0"), calls(call("c1"), call("c2", command="ls")),
                   ran("c2"), held("c1"), says()).asked
    assert asked.call_id == HOLD_CALL + "c1" and [one.call_id for one in asked.calls] == ["c1"]


def test_several_held_calls_of_one_message_are_one_hold_named_by_its_first_in_the_results_order():
    asked = judged(header(), user(), calls(call("c1"), call("c2", command="git clean -fdx"),
                                           call("c3", name="write", path="../out.txt", content="x")),
                   held("c2", why="destructive: git clean -x"), held("c1"),
                   held("c3", tool="write", why="writes outside the project"), says()).asked
    assert asked.call_id == HOLD_CALL + "c2"
    assert asked.calls == (HeldCall("c2", "bash", "git clean -fdx", None, "destructive: git clean -x"),
                           HeldCall("c1", "bash", "git clean -fd", None, WHY),
                           HeldCall("c3", "write", None, "../out.txt", "writes outside the project"))


def test_a_result_named_twice_counts_once():
    asked = judged(header(), user(), calls(call()), held(), held(), says()).asked
    assert [one.call_id for one in asked.calls] == ["c1"]


@pytest.mark.parametrize("name, arguments, command, path", [
    ("bash", {"command": "rm -rf build"}, "rm -rf build", None),
    ("powershell", {"command": "Remove-Item x"}, "Remove-Item x", None),
    ("write", {"path": "/etc/hosts", "content": "x"}, None, "/etc/hosts"),
    ("edit", {"path": "a.py", "edits": []}, None, "a.py"),
    ("write", {"file_path": "b.py", "content": "x"}, None, None),             # neither: only its reasons are said
    ("ctx_execute", {"language": "shell", "code": "rm x"}, "rm x", None),
    ("ctx_execute_file", {"path": "run.sh", "code": "rm y"}, "rm y", None),
    ("ctx_batch_execute", {"commands": [{"label": "a", "command": "ls"}, "x", {"command": 3},
                                        {"command": "rm z"}]}, "ls\nrm z", None),
    ("ctx_batch_execute", {"commands": "ls"}, None, None),
    ("bash", {"command": "ls", "path": "x"}, "ls", "x"),
    ("bash", {"command": 7}, None, None),
    ("bash", {"command": "  "}, None, None),
    ("bash", "x", None, None),
])
def test_the_held_call_is_said_by_its_command_or_its_path(name, arguments, command, path):
    block = {"type": "toolCall", "id": "c1", "name": name, "arguments": arguments}
    (one,) = judged(header(), user(), calls(block), held(tool=name), says()).asked.calls
    assert (one.tool, one.command, one.path) == (name, command, path)


def test_the_reasons_are_the_texts_own_up_to_the_fixed_words_after_them():
    said = "pi-warden held this bash call before it ran: irreversible; off-task (deletes. Do not stop)"
    for text, why in [(said + STEER, "irreversible; off-task (deletes. Do not stop)"),
                      (said + ". Do not retry it unchanged. Either (1) reach\nIf the user's reply approves it, retry "
                       "the same call and pi-warden will let it through.", "irreversible; off-task (deletes. Do not "
                       "stop)"),
                      (said, "irreversible; off-task (deletes. Do not stop)"),   # no fixed words: all of it
                      ("pi-warden held this bash call before it ran: ", "")]:
        (one,) = judged(header(), user(), calls(call()), held(content=[{"type": "text", "text": text}]),
                        says()).asked.calls
        assert one.reasons == why


def test_a_tool_whose_name_is_no_plain_word_is_no_hold():
    for name in ("ba sh", "bash\ncall", "", "b" * 65, "bash;x"):
        block = {"type": "toolCall", "id": "c1", "name": name, "arguments": {"command": "x"}}
        assert judged(header(), user(), calls(block), held(tool=name), says()) == NONE


def test_the_agents_question_is_its_last_messages_text_and_may_be_none():
    several = entry({"role": "assistant", "stopReason": "stop", "content": [
        {"type": "thinking", "thinking": "hm"}, {"type": "text", "text": "It removes the file."},
        {"type": "text", "text": " Shall I?"}]})
    assert judged(header(), user(), calls(call()), held(), several).asked.said == "It removes the file. Shall I?"
    silent = entry({"role": "assistant", "stopReason": "stop", "content": [{"type": "thinking", "thinking": "hm"}]})
    assert judged(header(), user(), calls(call()), held(), silent).asked.said == ""
    assert judged(header(), user(), calls(call()), held(), entry({"role": "assistant", "stopReason": "stop",
                                                                  "content": "Shall I?"})).asked.said == "Shall I?"


def test_an_entry_that_is_no_message_changes_nothing_and_a_line_that_proves_nothing_ends_the_hold():
    custom = {"type": "custom", "customType": "pi-warden", "data": {"n": 1}}
    system = entry({"role": "system", "content": ""})
    assert judged(header(), user(), calls(call()), custom, held(), custom, says(), custom, system).state == "pending"
    bad = [json.dumps(header()).encode(), *lines(user(), calls(call())), b"{not json", *lines(held(), says())]
    assert judge(bad, whole=True) == NONE                            # what it was is not known: it may have been his
    cut = [*lines(header(), user(), calls(call()), held(), says()), b"{not json"]
    assert judge(cut, whole=True).state == "unknown"


def goes_on(status="active", at="2026-11-30T02:10:06.000Z"):
    """pi-goal-x's continuation event: the goal goes on by itself."""
    return {"type": "custom_message", "customType": "pi-goal-event", "id": "ev000001", "parentId": None,
            "timestamp": at, "content": "Continue.", "display": False, "details": {"goalId": "g1", "status": status}}


def test_a_goal_that_goes_on_by_itself_ends_the_hold():
    """CC-256: the agent is told to go on, and nobody is asked, as after a suggested reply."""
    asked = (header(), user(), calls(call()), held(), says())
    assert judged(*asked, goes_on()).state == "none"
    assert judged(*asked, goes_on("paused")).state == "pending"      # an event of a goal that stands sets nothing going
    assert judged(*asked, goes_on(), calls(call("c2")), held("c2"), says()).asked.call_id == HOLD_CALL + "c2"
    waits = judged(header(), user(), calls(call()), goes_on())       # but a call that runs is none the less at work
    assert [one[0] for one in waits.waiting] == ["c1"]


def test_a_tail_that_does_not_hold_the_call_shows_no_hold():
    assert judged(held(), says(), whole=False) == NONE
    assert judged(calls(call()), held(), says(), whole=False).state == "pending"


def test_a_pending_question_of_the_sessions_own_is_read_as_before():
    reading = judged(header(), user(), calls(call()), held(), assistant(ask_user()))
    assert reading.state == "pending" and reading.asked.call_id == "call_1"


def test_the_tracker_reads_nothing_but_what_it_is_given():
    turn = wardenheld.Turn()
    assert turn.held() is None
    turn.note({}, {"role": "assistant", "stopReason": "stop", "content": "x"})
    assert turn.held() is None
