"""A Pi session's question behind a long line, or more than a tail behind (the contracts' C8.13; CC-157; John's
word of 2026-12-06 on the survey of the readers: "Pi long lines and far questions"). The reader takes a record's
last 262,144 bytes and parsed no line longer than 131,072: after such a line, and in a tail that showed no
assistant's or user's message, the reading was `unknown`, with no question, no waiting call for pi-warden's look
or the mid-call guard, and a word in Health only after five minutes. Measured on hera's ten Pi records on
2026-12-06, read-only and by structure alone: 151 assistant's messages longer than that (their thinking blocks;
147 called tools), 880 compaction entries and provider blobs, 517 windows of `unknown` after one of them, 17 of
those longer than five minutes; and 71 of 36,626 calling messages more than a tail behind the file's end before
their result came. None of 562 past questions was missed, the furthest 98 KB behind: this is for the next one.

Three rules. A long line is a doubt only where its first bytes say that it is a `message` (Pi writes an entry's
`type` first), or it names a goal draft's entry: any other is none of the conversation's and changes nothing.
A `message` is parsed up to MESSAGE_MOST. And where the lines read do not show the message whose results they
hold, no assistant's or user's message at all or a turn's end over results with no calls, the record is read
again from further back, the tail doubled up to STEP_MOST, on hera at the same read and on another host at the
next round. The entries are made in the forms of the captures; no test reads a real session's."""
import json

import pytest

from agent_inbox.executors import conductor
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import (LINE_MOST, MESSAGE_MOST, NONE, STEP_MOST, TAIL_BYTES, Reading, judge,
                                          read_local, read_record, remote_argv, remote_readings)
from agent_inbox.readers.wardenheld import WardenHeld
from tests.helpers import run
from tests.test_goal_earlier import record
from tests.test_goal_state import GOAL, live
from tests.test_goal_state import result as goal_result
from tests.test_pinative import (AT, CLIO, SHELLS, SID, answered, ask, assistant, entry, header, lines, part, pi,
                                 reader_of, remote_reader, result, script, user, write)
from tests.test_warden_reading import call, calls, held, ran, says

LONG = LINE_MOST + 1000


def compaction(n=LONG):
    return {"type": "compaction", "id": "k1", "parentId": None, "timestamp": AT, "summary": "x" * n}


def blob(n=LONG, kind="openai-codex-compat-native-response"):
    return {"type": "custom", "customType": kind, "id": "b1", "parentId": None, "timestamp": AT,
            "data": {"response": "x" * n}}


def nudge(n=LONG):
    return {"type": "custom_message", "customType": "pi-cymbal-nudge", "content": "x" * n, "display": False,
            "id": "n1", "parentId": None, "timestamp": AT}


def thought(n):
    return {"type": "thinking", "thinking": "x" * n, "thinkingSignature": "s"}


def forms(one):
    """The line of `one` as Pi writes it, with no space, and with spaces; each as bytes and as a remote's text."""
    for separators in ((",", ":"), None):
        line = json.dumps(one, separators=separators)
        assert len(line) > LINE_MOST
        yield line.encode()
        yield line


# A long line that is no message.

@pytest.mark.parametrize("one", [compaction(), blob(), nudge(), blob(kind="codemode-store"),
                                 {"type": "model_change", "note": "x" * LONG}], ids=lambda one: one["type"])
def test_a_long_line_that_is_no_message_changes_nothing(one):
    for line in forms(one):
        text = isinstance(line, str)
        asked = lines(assistant(ask()))
        asked = [each.decode() for each in asked] if text else asked
        after = judge([*asked, line], whole=True)
        assert after.state == "pending" and after.asked.call_id == "call_1"      # it was `unknown`, `bad-line`
        running = [json.dumps(calls(call())) if text else json.dumps(calls(call())).encode(), line]
        reading = judge(running, whole=True)
        assert reading == NONE and [each[0] for each in reading.waiting] == ["c1"]   # the call at work still shows
        assert judge([line], whole=False) == Reading("unknown", None, "no-message")  # it is no message either
        assert judge([line], whole=True) == NONE


def test_a_long_line_is_a_doubt_still_where_it_may_be_the_conversations_or_a_drafts():
    untyped = b"{" + b"x" * LINE_MOST
    late = json.dumps({"id": "k1", "type": "compaction", "summary": "x" * LONG}).encode()   # its type is not first
    odd = json.dumps({"type": 7, "summary": "x" * LONG}).encode()
    broken = b'{"type":"message","message":{"role":"toolResult","content":"' + b"x" * LONG   # a message, no JSON
    draft = json.dumps({"type": "custom", "customType": pinative.GOAL_ENTRY, "data": {"seed": "x" * LONG}}).encode()
    spaced = b'  {  "type" : "compaction", "summary": "' + b"x" * LONG + b'"}'
    short = b'{"type":"compaction" not json'                         # and a short line that cannot be read, as ever
    for bad in (untyped, late, odd, broken, draft, b"x" * LONG, b"[" + b"1," * LONG + b"1]", short):
        assert judge([*lines(assistant(ask())), bad], whole=True) == Reading("unknown", None, "bad-line"), bad[:30]
        assert judge([*lines(assistant(ask())), bad.decode()], whole=True).cause == "bad-line"
    assert judge([*lines(assistant(ask())), spaced], whole=True).state == "pending"    # white space about it apart
    huge = json.dumps(entry({"role": "assistant", "content": [thought(MESSAGE_MOST)], "stopReason": "stop"})).encode()
    assert len(huge) > MESSAGE_MOST and judge([*lines(assistant(ask())), huge], whole=True).cause == "bad-line"


def test_a_long_line_that_may_tell_of_a_goal_leaves_the_goal_unknown_and_the_question_standing():
    blocked = lines(goal_result())
    tails = json.dumps(live("x" * LONG)).encode()                    # a goal's own entry, too long to be read
    reading = judge([*blocked, *lines(assistant(ask())), tails], whole=True)
    assert reading.state == "pending" and reading.goal is None and reading.told is not None
    quiet = judge([*blocked, *lines(assistant(ask())), json.dumps(compaction()).encode()], whole=True)
    assert quiet.state == "pending" and quiet.goal.state == "blocked"            # none of a goal's: it stands


# A long message.

def test_a_long_assistants_message_is_read_with_its_question_and_its_calls():
    asking = entry({"role": "assistant", "content": [thought(60_000), thought(60_000), thought(60_000), ask()],
                    "stopReason": "toolUse"})
    for line in forms(asking):
        reading = judge([line], whole=False)
        assert reading.state == "pending" and reading.asked.call_id == "call_1"  # it was `unknown`, `bad-line`
    working = entry({"role": "assistant", "content": [thought(LONG), call()], "stopReason": "toolUse"})
    for line in forms(working):
        reading = judge([line], whole=False)
        assert reading == NONE and [each[0] for each in reading.waiting] == ["c1"]
        assert conductor._mid_call((reading, [line])) is True        # nothing of John's is typed into it
    most = entry({"role": "assistant", "content": [thought(MESSAGE_MOST - 2000), ask()], "stopReason": "toolUse"})
    assert LINE_MOST < len(json.dumps(most)) <= MESSAGE_MOST and judge(lines(most), whole=False).state == "pending"


def test_a_long_result_and_a_long_message_of_the_users_end_what_they_end():
    answer = entry({"role": "toolResult", "toolCallId": "call_1", "content": "x" * LINE_MOST})
    assert judge(lines(assistant(ask()), answer), whole=True) == NONE            # the call's own result, read
    other = entry({"role": "toolResult", "toolCallId": "c9", "content": "x" * LINE_MOST})
    assert judge(lines(assistant(ask()), other), whole=True).state == "pending"  # another call's: the question stands
    assert judge(lines(assistant(ask()), user("x" * LINE_MOST)), whole=True) == NONE
    told = judge(lines(goal_result(note="x" * LONG)), whole=True)                # and a goal's tool says its state
    assert told.goal.state == "blocked" and told.goal.goal_id == GOAL


# What the lines do not show.

def big(call_id, n=60_000):
    return ran(call_id, "read", "x" * n)


def reads(n):
    return [call(f"r{at}", "read", path="notes.md") for at in range(n)]


def test_lines_that_do_not_show_the_message_whose_results_they_hold_are_short():
    assert judge(lines(result()), whole=False).short is True         # no assistant's or user's message at all
    assert judge(lines(compaction(9)), whole=False).short is True and judge([], whole=False).short is True
    assert judge(lines(held(), says()), whole=False).short is True   # a turn's end over results with no calls
    assert judge(lines(held(), says()), whole=False) == NONE         # as it was read: no hold that can be said
    assert judge(lines(ran(), says()), whole=False).short is True
    for shown in (lines(calls(call()), held(), says()), lines(user()), lines(says()), lines(assistant(ask())),
                  lines(ran(), says(), user()), lines(ran(), says(), calls(call())), lines(ran(), calls(call())),
                  lines(calls(call()), ran(), says()),               # a turn that ended, all of it shown
                  lines(user(), ran())):                             # and results after a message of the user's
        assert judge(shown, whole=False).short is False, shown[-1][:60]
    for whole in (lines(result()), lines(held(), says()), []):       # a whole file hides nothing
        assert judge(whole, whole=True).short is False
    assert Reading("none", short=True) == NONE                       # no part of what a reading is compared by


def spied(monkeypatch):
    """The sizes of the tails that the reader takes, in their order."""
    taken, real = [], pinative._tail

    def tail(path, listed, back=None, most=TAIL_BYTES, kept=None):
        taken.append(most)
        return real(path, listed, back, most, kept)
    monkeypatch.setattr(pinative, "_tail", tail)
    return taken


def test_a_question_more_than_a_tail_behind_its_siblings_results_is_read_by_a_step_back(tmp_path, monkeypatch):
    asking = assistant(*reads(6), ask())
    path = write(tmp_path, raw=record(header(), user(), asking, *(big(f"r{at}") for at in range(6))))
    assert path.stat().st_size > TAIL_BYTES + 60_000
    taken = spied(monkeypatch)
    reading = read_local((tmp_path,), SID)[0]
    assert reading.state == "pending" and reading.asked.call_id == "call_1"      # it was `unknown`, `no-message`
    assert taken == [TAIL_BYTES, 2 * TAIL_BYTES]                     # one step: 524,288 bytes more, and no more
    reading, tail = read_record((tmp_path,), SID)
    assert reading.state == "pending" and pinative.result_of(tail, "call_1") is None
    assert any(b'"ask_user"' in line for line in tail)               # the lines are those that the reading was made of


def test_a_call_at_work_more_than_a_tail_behind_shows_as_waiting(tmp_path):
    working = assistant(*reads(6), call("c1"))
    write(tmp_path, raw=record(header(), user(), working, *(big(f"r{at}") for at in range(6))))
    reading, tail = read_record((tmp_path,), SID)
    assert reading == NONE and [each[0] for each in reading.waiting] == ["c1"]
    assert conductor._mid_call((reading, tail)) is True


def test_the_step_back_doubles_the_tail_and_ends_at_its_bound(tmp_path, monkeypatch):
    taken = spied(monkeypatch)
    filler = [big(f"r{at}", 100_000) for at in range(13)]            # 1.3 MB of results between
    write(tmp_path, raw=record(header(), user(), assistant(*reads(13), ask()), *filler))
    assert read_local((tmp_path,), SID)[0].state == "pending"
    assert taken == [TAIL_BYTES, 2 * TAIL_BYTES, 4 * TAIL_BYTES, 8 * TAIL_BYTES]
    del taken[:]
    far = [big(f"r{at}", 120_000) for at in range(72)]               # more than 8 MiB of them
    write(tmp_path, raw=record(header(), user(), assistant(ask()), *far))
    reading = read_local((tmp_path,), SID)[0]
    assert reading == Reading("unknown", None, "no-message")         # not found: as it was, and Health's to say
    assert taken == [TAIL_BYTES << n for n in range(6)] and taken[-1] == STEP_MOST == 8 * 1024 * 1024
    del taken[:]
    write(tmp_path, raw=record(header(), *(big(f"r{at}", 100_000) for at in range(4))))
    assert read_local((tmp_path,), SID)[0] == NONE and taken == [TAIL_BYTES, 2 * TAIL_BYTES]   # the whole file: no further


def test_an_ordinary_read_takes_its_tail_once(tmp_path, monkeypatch):
    taken = spied(monkeypatch)
    long = [user("x" * 60_000) for _ in range(6)]
    for entries, state in (([header(), *long, assistant(ask())], "pending"), ([header(), *long], "none"),
                           ([header(), user()], "none"), ([header()], "none"),
                           ([header(), *long, assistant(ask()), result(), assistant(call())], "none")):
        del taken[:]
        write(tmp_path, raw=record(*entries))
        assert read_local((tmp_path,), SID)[0].state == state and taken == [TAIL_BYTES], state
    del taken[:]
    write(tmp_path, raw=record(header(), *long, assistant(ask())) + b"not json\n")
    assert read_local((tmp_path,), SID)[0].cause == "bad-line" and taken == [TAIL_BYTES]   # no step cures it


def test_a_read_that_is_told_not_to_step_back_takes_its_tail_once(tmp_path, monkeypatch):
    taken = spied(monkeypatch)
    write(tmp_path, raw=record(header(), user(), assistant(*reads(6), ask()), *(big(f"r{at}") for at in range(6))))
    assert read_local((tmp_path,), SID, far=False)[0] == Reading("unknown", None, "no-message")
    assert taken == [TAIL_BYTES]


# A steer hold whose calling message lies before the tail.

def test_a_hold_whose_calling_message_lies_before_the_tail_is_read_by_a_step_back(tmp_path, monkeypatch):
    calling = calls(call("c1"), *reads(6))
    path = write(tmp_path, raw=record(header(), user(), calling, held("c1"), *(big(f"r{at}") for at in range(6)),
                                      says()))
    assert path.stat().st_size > TAIL_BYTES + 60_000
    assert read_local((tmp_path,), SID, far=False)[0] == NONE        # the tail alone: no hold, silently
    taken = spied(monkeypatch)
    reading = read_local((tmp_path,), SID)[0]
    assert reading.state == "pending" and isinstance(reading.asked, WardenHeld)
    assert reading.asked.calls[0].call_id == "c1" and taken == [TAIL_BYTES, 2 * TAIL_BYTES]
    assert conductor._mid_call((reading, [])) is False               # a hold is answered by typing: no call is at work


def test_a_turns_end_whose_calls_lie_beyond_the_bound_reads_none_as_before(tmp_path):
    far = [big(f"r{at}", 120_000) for at in range(72)]
    write(tmp_path, raw=record(header(), user(), calls(call("c1")), held("c1"), *far, says()))
    assert read_local((tmp_path,), SID)[0] == NONE                   # not `unknown`: a session at its prompt


# The reader.

def test_the_reader_steps_back_once_for_a_record_as_it_stands_and_again_when_it_changes(tmp_path, monkeypatch):
    far = [big(f"r{at}", 120_000) for at in range(72)]
    path = write(tmp_path, raw=record(header(), user(), assistant(ask()), *far))
    ctx, reader = reader_of([pi()], tmp_path)
    taken = spied(monkeypatch)
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == Reading("unknown", None, "no-message") and taken[-1] == STEP_MOST
    del taken[:]
    run(reader.refresh_local())                                      # the same file, read again as every `unknown` is
    assert reader.readings()[SID][0].cause == "no-message" and taken == [TAIL_BYTES]   # and not stepped through again
    with path.open("ab") as file:
        file.write(record(big("r99")))
    del taken[:]
    run(reader.refresh_local())
    assert taken[-1] == STEP_MOST                                    # it grew: looked through once more
    path.write_bytes(record(header(), user(), assistant(*reads(6), ask()), *(big(f"r{at}") for at in range(6))))
    run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "pending"
    assert [one["session_id"] for one in reader.unread_sessions(ctx.clock.now() + 9999)] == []


def test_a_read_that_failed_for_another_cause_is_no_step_back_made(tmp_path, monkeypatch):
    path = write(tmp_path, raw=record(header(), user(), assistant(*reads(6), ask()), *(big(f"r{at}") for at in range(6))))
    ctx, reader = reader_of([pi()], tmp_path)
    real, failed = pinative.read_local, []

    def once(roots, session_id, *found, **more):
        reading, identity = real(roots, session_id, *found, **more)
        if not failed:
            failed.append(more)
            return pinative.unknown("file-unreadable"), identity     # as where the file could not be opened that once
        return reading, identity
    monkeypatch.setattr(pinative, "read_local", once)
    run(reader.refresh_local())
    assert reader.readings()[SID][0].cause == "file-unreadable"
    run(reader.refresh_local())                                      # the same file: stepped back through all the same
    assert reader.readings()[SID][0].state == "pending" and path.exists()


def test_a_reading_that_stays_unknown_still_reaches_health(tmp_path):
    far = [big(f"r{at}", 120_000) for at in range(72)]
    write(tmp_path, raw=record(header(), user(), assistant(ask()), *far))
    ctx, reader = reader_of([pi()], tmp_path)
    run(reader.refresh_local())
    unread = reader.unread_sessions(ctx.clock.now() + pinative.UNREAD_AFTER_S)
    assert [(one["session_id"], one["cause"]) for one in unread] == [(SID, "unreadable")]


# A session of another host: the far side sends a longer tail at the next round.

SIZE = 9 * 1024 * 1024


def words(sent):
    return sent[-1][0][sent[-1][0].index("--") + 1:]


def test_a_remote_tail_that_is_short_is_asked_for_twice_as_long_at_the_next_round(tmp_path):
    short = part(big("r1"), size=SIZE)
    replies = {CLIO: {SID: short}}
    ctx, reader, sent = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0] == Reading("unknown", None, "no-message") and words(sent) == [SID]
    for want in (2 * TAIL_BYTES, 4 * TAIL_BYTES, 8 * TAIL_BYTES, 16 * TAIL_BYTES, STEP_MOST):
        replies[CLIO] = {SID: {**short, "tailed": want}}
        run(reader.refresh_remotes())
        assert words(sent) == [f"{SID}:~{want}"], want              # read in full, its tail that long
    run(reader.refresh_remotes())
    assert words(sent) == [SID]                                     # the bound was met: the plain tail, as before
    run(reader.refresh_remotes())
    assert words(sent) == [SID]                                     # and no second climb while the file is as it was
    replies[CLIO] = {SID: part(big("r2"), size=SIZE + 70_000)}       # it grew: once more
    run(reader.refresh_remotes())
    run(reader.refresh_remotes())
    assert words(sent) == [f"{SID}:~{2 * TAIL_BYTES}"]
    replies[CLIO] = {SID: {**part(assistant(ask()), big("r1"), big("r2"), size=SIZE + 70_000), "tailed": 2 * TAIL_BYTES}}
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0].state == "pending"
    replies[CLIO] = {SID: {"file": ["f.jsonl", ""], "state": "unchanged", "size": SIZE + 70_000}}
    run(reader.refresh_remotes())
    assert words(sent) == [f"{SID}:{SIZE + 70_000}"] and reader.readings()[SID][0].state == "pending"


def test_a_remote_hold_whose_calling_message_was_not_sent_is_read_at_the_next_round(tmp_path):
    replies = {CLIO: {SID: part(held("c1"), big("r1"), says(), size=SIZE)}}
    ctx, reader, sent = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0] == NONE
    replies[CLIO] = {SID: {**part(calls(call("c1"), *reads(1)), held("c1"), big("r1"), says(), size=SIZE),
                           "tailed": 2 * TAIL_BYTES}}
    run(reader.refresh_remotes())
    assert words(sent) == [f"{SID}:~{2 * TAIL_BYTES}"]
    assert isinstance(reader.readings()[SID][0].asked, WardenHeld)


def test_a_remote_part_is_whole_by_the_tail_that_the_far_side_says_it_took():
    longer = {**part(result(), size=2 * TAIL_BYTES), "tailed": 2 * TAIL_BYTES}
    assert remote_readings(answered({SID: longer}), {SID: None}, {})[SID][2] == NONE              # the whole file
    assert remote_readings(answered({SID: part(result(), size=2 * TAIL_BYTES)}), {SID: None}, {})[SID][2].state == "unknown"
    for odd in ("x", True, -1, None, 1.5, [1], float(2 * TAIL_BYTES), STEP_MOST + 1, TAIL_BYTES):   # out of its form: the plain tail's
        got = remote_readings(answered({SID: {**longer, "tailed": odd}}), {SID: None}, {})[SID][2]
        assert got.state == "unknown", odd


def test_the_command_names_a_longer_tail_only_in_its_form():
    argv = remote_argv("builder@clio", {SID: None}, None, {SID: "ad_x"}, tails={SID: 2 * TAIL_BYTES})
    assert argv[-1] == f"{SID}:~{2 * TAIL_BYTES}:=ad_x"
    assert remote_argv("builder@clio", {SID: None}, tails={SID: 2 * TAIL_BYTES})[-1] == f"{SID}:~{2 * TAIL_BYTES}"
    assert remote_argv("builder@clio", {SID: 7}, tails={})[-1] == f"{SID}:7"
    for odd in (TAIL_BYTES, STEP_MOST + 1, 0, -1, True, "524288", 1.5, None, float(2 * TAIL_BYTES)):
        assert remote_argv("builder@clio", {SID: None}, tails={SID: odd})[-1] == SID, odd


def test_a_longer_tail_is_counted_against_the_commands_output_room(tmp_path, monkeypatch):
    sessions = [pi(host="clio"), pi("2b3c4d5e-1794000700", host="clio")]
    replies = {CLIO: {SID: part(big("r1"), size=SIZE), "2b3c4d5e-1794000700": part(user(), size=SIZE)}}
    ctx, reader, sent = remote_reader(tmp_path, replies, sessions=sessions)
    run(reader.refresh_remotes())
    room = pinative.REMOTE_PI_BYTES + pinative.REMOTE_GOAL_BYTES + 2 * TAIL_BYTES     # one first read with a tail doubled
    monkeypatch.setattr(pinative, "REMOTE_OUTPUT_MOST", room + pinative.REMOTE_PI_BYTES - 1)
    run(reader.refresh_remotes())
    assert len(words(sent)) == 1                                    # no room for the other beside it: the next round's


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_sends_the_tail_as_long_as_it_is_asked_and_says_how_long(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    entries = [header(), user(), assistant(*reads(6), ask()), *(big(f"r{at}") for at in range(6))]
    path = write(root, raw=record(*entries))
    size = path.stat().st_size
    plain = script(shell, tmp_path, SID).data[SID]
    assert "tailed" not in plain and remote_readings(answered({SID: plain}), {SID: None}, {})[SID][2].cause == "no-message"
    got = script(shell, tmp_path, f"{SID}:~{2 * TAIL_BYTES}").data[SID]
    assert got["tailed"] == 2 * TAIL_BYTES and got["size"] == size and got["state"] == "read"
    assert remote_readings(answered({SID: got}), {SID: None}, {})[SID][2].state == "pending"
    whole = script(shell, tmp_path, f"{SID}:~{STEP_MOST}").data[SID]
    assert whole["tailed"] == STEP_MOST and len(whole["tail"]) == len(entries) + 1   # all of a shorter file
    for odd in ("~abc", "~1", f"~{STEP_MOST + 1}", "~", "~-5", "~524288x", "~99999999999999999999"):
        refused = script(shell, tmp_path, f"{SID}:{odd}").data[SID]
        assert "tailed" not in refused and refused["tail"] == plain["tail"], odd      # the plain tail, whatever is asked
    same = script(shell, tmp_path, f"{SID}:{size}~{2 * TAIL_BYTES}").data[SID]
    assert same["state"] == "unchanged"                              # a size given beside it is the size's to answer
    # A file longer than the tail asked for: that tail of it, without its first line, which is cut
    write(root, raw=record(header(), user(), assistant(*reads(13), ask()), *(big(f"r{at}") for at in range(13))))
    plain, twice, four = (script(shell, tmp_path, f"{SID}{word}").data[SID]
                          for word in ("", f":~{2 * TAIL_BYTES}", f":~{4 * TAIL_BYTES}"))
    assert (len(plain["tail"]), len(twice["tail"]), len(four["tail"])) == (4 + 1, 8 + 1, 16 + 1)
    assert remote_readings(answered({SID: twice}), {SID: None}, {})[SID][2].short is True
    assert remote_readings(answered({SID: four}), {SID: None}, {})[SID][2].state == "pending"
