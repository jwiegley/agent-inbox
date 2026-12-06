"""A Pi session's goal, read past its record's tail (the contracts' C8.26; CC-143). A tail, a record's last 262,144
bytes, is what a pending question is read from, and a goal's last word often lies before it: a goal that was
blocked and left so while its session went on, most of all. So what was last witnessed of a session stands through
the reads whose lines tell nothing of a goal, and the first read of a record looks through its last GOAL_BYTES for
the lines that may tell of one, the last GOAL_LINES of them, noted before the tail's own: on hera in the file as
it is read, and on another host by the one command, which prints them as `goal`. The entries are made in the
forms of the captures (`tests.test_goal_state`); no test reads a real session's."""
import json

import pytest

from agent_inbox.clock import parse_ts
from agent_inbox.readers import goalstate, pinative
from agent_inbox.readers.pinative import GOAL_BYTES, GOAL_LINES, GOAL_MOST, TAIL_BYTES, judge, read_local, remote_readings
from tests.helpers import run
from tests.test_goal_state import GOAL, OFF, RUNS, focus, live, result, upto
from tests.test_pinative import (CLIO, SHELLS, SID, T0, answered, ask, assistant, entry, header, lines, part, pi,
                                 reader_of, remote_reader, script, write)

OTHER = "another-goal"


def at(minutes):
    return f"2026-12-05T04:{minutes:02d}:00.000Z"


def secs(minutes):
    return parse_ts(at(minutes))


def user(text="Go on."):
    return entry({"role": "user", "content": text})


def event(minutes, goal_id=GOAL, **more):
    """A continuation event, as pi-goal-x writes one of a goal that goes on."""
    return {"type": "custom_message", "customType": goalstate.EVENT, "content": "", "display": False, "id": "c1",
            "parentId": None, "timestamp": at(minutes),
            "details": {"version": 3, "kind": "checkpoint", "goalId": goal_id, "status": "active", **more}}


BLOCKED = result(updatedAt=at(2))                                    # blocked by its agent, at 04:02
SAID = ("blocked", secs(2))


def said(goal):
    return None if goal is None else (goal.state, goal.since)


def filler(most=TAIL_BYTES + 4096, each=60_000):
    """Messages of the user's, more than a tail of them together, each short enough to be parsed."""
    return [user("x" * each) for _ in range(most // each + 1)]


def record(*entries):
    return b"".join(line + b"\n" for line in lines(*entries))


def exactly(total, each=50_000):
    """Messages of the user's that are `total` bytes together, their line feeds counted."""
    one = len(record(user("")))
    base = record(*[user("x" * each)] * ((total - 1000) // (each + one)))
    made = base + record(user("x" * (total - len(base) - one)))
    assert len(made) == total
    return made


def sized(total):
    """GOAL_LINES continuation events that are `total` bytes together, their line feeds counted."""
    bare = len(json.dumps(event(1, note="")))
    notes = [total // GOAL_LINES - 1 - bare] * (GOAL_LINES - 1)
    notes.append(total - GOAL_LINES - bare * GOAL_LINES - sum(notes))
    made = [event(1, note="x" * n) for n in notes]
    assert len(record(*made)) == total
    return made


def goals(reader):
    return {session_id: said(goal) for session_id, goal in reader.goals().items()}


# The lines that are taken from further back.

def test_the_lines_taken_are_the_last_few_that_may_tell_and_none_where_they_are_too_much_together():
    telling = lines(*(event(n) for n in range(GOAL_LINES + 3)))
    mixed = [line for one in telling for line in (one, *lines(user()))]
    assert pinative.goal_lines(mixed) == telling[-GOAL_LINES:]
    assert pinative.goal_lines(lines(user(), assistant(ask()))) == [] and pinative.goal_lines([]) == []
    most = lines(*sized(GOAL_MOST))
    assert pinative.goal_lines(most) == most                         # GOAL_MOST together, line feeds counted
    over = lines(*sized(GOAL_MOST + 1))
    assert pinative.goal_lines(over) == []                           # a byte more: nothing of them
    assert pinative.goal_lines([*telling, *over]) == []              # and never the older ones in their place
    assert pinative.goal_lines([*over, telling[0]]) == [*over[1:], telling[0]]   # the last few alone are counted


# The judge, given the lines from further back.

def test_the_lines_from_further_back_are_noted_before_the_tails_own():
    assert said(judge(lines(user()), whole=False, earlier=lines(BLOCKED)).goal) == SAID
    assert judge(lines(user()), whole=False).goal is None
    resumed = judge(lines(event(40)), whole=False, earlier=lines(BLOCKED))
    assert said(resumed.goal) == ("active", secs(40))                # the tail's is the newer, and a beginning
    assert said(judge(lines(event(40)), whole=False).goal) == ("active", None)   # alone it only stands
    pending = judge(lines(assistant(ask())), whole=False, earlier=lines(BLOCKED, assistant(ask("call_0"))))
    assert pending == judge(lines(assistant(ask())), whole=False) and pending.state == "pending"
    assert said(pending.goal) == SAID                                # only the goal is taken of them


def test_the_tails_own_lines_given_again_from_further_back_change_nothing_of_what_the_captures_say():
    for runs in (RUNS, OFF):
        for name in runs:
            entries = lines(*upto(runs, name))
            for held in (len(entries), 6, 3, 1):
                tail = entries[-held:]
                alone = judge(tail, whole=False)
                again = judge(tail, whole=False, earlier=pinative.goal_lines(tail))
                assert (again.goal, again.told) == (alone.goal, alone.told), (name, held)


def test_what_the_lines_told_goes_with_the_reading_apart_from_their_telling_nothing():
    assert judge(lines(user()), whole=True).told is None and pinative.NONE.told is None
    told = judge(lines(BLOCKED), whole=True).told
    assert said(told.goal) == SAID and told.focus is None
    assert judge(lines(BLOCKED, focus(None, "unfocused")), whole=True).told == goalstate.Told(None)
    assert judge(lines(focus(OTHER, "selected")), whole=True).told == goalstate.Told(None, OTHER)
    assert judge(lines(user()), whole=False, earlier=lines(focus(OTHER, "selected"))).told == goalstate.Told(None, OTHER)
    assert pinative.NONE == judge(lines(user(), BLOCKED), whole=True)   # no part of what a reading is compared by


def test_a_line_that_cannot_be_read_leaves_nothing_known_only_where_it_may_tell_of_a_goal():
    blocked = lines(BLOCKED)[0]
    long = b'{"type":"message","message":{"role":"user","content":"' + b"x" * pinative.LINE_MOST + b'"}}'
    for silent in (b'{"type": "message", not json', long, b"x" * (pinative.LINE_MOST + 1)):
        assert said(judge([blocked, silent], whole=True).goal) == SAID, silent[:40]       # it names no word of a goal's
        assert said(judge([silent], whole=False, earlier=[blocked]).goal) == SAID
    for telling in (blocked[:-1], blocked[:-2] + b"x" * pinative.LINE_MOST + b'"}',
                    b'{"type":"custom","customType":"pi-goal-focus", not json'):
        assert goalstate.may_tell(telling)
        assert judge([blocked, telling], whole=True).told == goalstate.Told(None), telling[:40]   # it may be the newest
        assert judge([lines(user())[0]], whole=False, earlier=[blocked, telling]).told == goalstate.Told(None)
        assert said(judge([telling, blocked], whole=True).goal) == SAID
    # A line that is read is told whatever its spelling: the pattern is for the lines that are not
    spelled = blocked.replace(b'"toolName"', b'"toolN\\u0061me"')
    assert not goalstate.may_tell(spelled) and said(judge([spelled], whole=True).goal) == SAID


# Hera's own record.

def test_a_first_read_looks_further_back_than_the_tail_for_the_goal(tmp_path):
    write(tmp_path, raw=record(header(), BLOCKED, *filler(), user()))
    assert read_local((tmp_path,), SID)[0].goal is None             # the tail alone holds no word of it
    reading = read_local((tmp_path,), SID, earlier=True)[0]
    assert reading == pinative.NONE and said(reading.goal) == SAID
    # A record no longer than its tail is read whole already
    write(tmp_path, raw=record(header(), BLOCKED, user()))
    assert said(read_local((tmp_path,), SID, earlier=True)[0].goal) == SAID
    assert said(read_local((tmp_path,), SID)[0].goal) == SAID


def test_the_look_further_back_ends_at_its_bound_and_takes_no_line_that_is_cut(tmp_path, monkeypatch):
    monkeypatch.setattr(pinative, "GOAL_BYTES", TAIL_BYTES + 200_000)
    old, near = result(status="paused", updatedAt=at(1)), BLOCKED
    back = filler(most=TAIL_BYTES + 200_000)                         # more than the look reaches
    write(tmp_path, raw=record(header(), old, *back, user()))
    assert read_local((tmp_path,), SID, earlier=True)[0].goal is None   # before the bound: not witnessed
    write(tmp_path, raw=record(header(), old, *back, near, *filler(most=TAIL_BYTES + 4096, each=50_000), user()))
    assert said(read_local((tmp_path,), SID, earlier=True)[0].goal) == SAID
    # The bound falls inside the one line that tells: cut, it is no line
    whole = record(header(), *filler(most=100_000), user())
    cut = json.dumps(BLOCKED).encode() + b"\n"
    rest = record(*filler(most=TAIL_BYTES + 150_000, each=50_000), user())
    write(tmp_path, raw=whole + cut + rest)
    for inside in (1, len(cut) // 2, len(cut) - 1, len(cut)):       # the last: from its first byte, which none can know
        monkeypatch.setattr(pinative, "GOAL_BYTES", len(rest) + inside)
        assert read_local((tmp_path,), SID, earlier=True)[0].goal is None, inside
    monkeypatch.setattr(pinative, "GOAL_BYTES", len(rest) + len(cut) + 1)   # from the line feed before it: whole
    assert said(read_local((tmp_path,), SID, earlier=True)[0].goal) == SAID


def test_a_line_that_the_tail_cuts_is_whole_in_the_look_further_back(tmp_path):
    # The word lies across the tail's first byte: the tail drops it as cut, and the look gives it whole
    base = record(*[user("x" * 50_000)] * 5)
    after = base + record(user("x" * (TAIL_BYTES - 200 - len(base) - len(record(user(""))))))
    assert len(after) == TAIL_BYTES - 200 and len(json.dumps(BLOCKED)) > 200
    write(tmp_path, raw=record(header(), *filler()) + record(BLOCKED) + after)
    assert read_local((tmp_path,), SID)[0].goal is None
    assert said(read_local((tmp_path,), SID, earlier=True)[0].goal) == SAID


def test_the_look_further_back_reads_no_further_than_the_size_the_file_had_when_it_was_opened(tmp_path, monkeypatch):
    path = write(tmp_path, raw=record(header(), BLOCKED, *filler(), user()))
    real = pinative.os.fstat

    def grown(fd):                                                   # the record goes on as it is being read
        status = real(fd)
        with path.open("ab") as file:
            file.write(record(event(50)))
        return status
    monkeypatch.setattr(pinative.os, "fstat", grown)
    reading = read_local((tmp_path,), SID, earlier=True)[0]
    monkeypatch.undo()
    assert said(reading.goal) == SAID                                # as of that size, as its tail is
    assert said(read_local((tmp_path,), SID)[0].goal) == ("active", None)   # and the next read's tail


# The reader: what it keeps, and when it looks further back.

def test_what_was_witnessed_stands_through_the_reads_that_tell_nothing_of_a_goal(tmp_path):
    path = write(tmp_path, entries=[header(), user(), BLOCKED])
    ctx, reader = reader_of([pi()], tmp_path)
    run(reader.refresh_local())
    assert goals(reader) == {SID: SAID}
    path.write_bytes(record(header(), user("And then?")))            # a tail that holds no word of the goal
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == pinative.NONE and goals(reader) == {SID: SAID}
    path.write_bytes(b"junk\n")                                      # a record that could not be read
    run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "unknown" and goals(reader) == {SID: SAID}
    path.write_bytes(record(header(), user(), live(f"[PI GOAL BLOCKED goalId={GOAL}]\nObjective: ...")))
    run(reader.refresh_local())
    assert goals(reader) == {SID: SAID}                              # shown as standing: since when it was known to begin
    path.write_bytes(record(header(), user(), focus(GOAL, "selected")))
    run(reader.refresh_local())
    assert goals(reader) == {SID: SAID}                              # the same goal chosen: as it was witnessed
    path.write_bytes(record(header(), user(), event(40)))
    run(reader.refresh_local())
    assert goals(reader) == {SID: ("active", None)}                  # resumed: the newer word
    path.write_bytes(record(header(), user(), focus(OTHER, "selected")))
    run(reader.refresh_local())
    assert goals(reader) == {}                                       # another goal chosen: nothing known of it
    path.write_bytes(record(header(), user(), BLOCKED, focus(None, "unfocused")))
    run(reader.refresh_local())
    assert goals(reader) == {}                                       # and a record that says that there is none


NEWER = "2026-12-01T02-00-00-000Z_0a0a0a0a-0000-4000-8000-000000000001.jsonl"


def test_what_stood_ends_when_the_sessions_record_becomes_another_file(tmp_path):
    # Pi's /new, a restart into a fresh session, a resume of another: a new record says nothing of a goal by
    # itself, and the old file's word is none of the new one's
    path = write(tmp_path, entries=[header(), user(), BLOCKED])
    ctx, reader = reader_of([pi()], tmp_path)
    run(reader.refresh_local())
    with path.open("ab") as file:
        file.write(record(user("And then?")))
    run(reader.refresh_local())
    assert goals(reader) == {SID: SAID}                              # the same file read again: it stands
    newer = write(tmp_path, name=NEWER, entries=[header(), user()], mtime=path.stat().st_mtime + 60)
    run(reader.refresh_local())
    assert goals(reader) == {} and reader.readings()[SID][0] == pinative.NONE
    with newer.open("ab") as file:
        file.write(record(event(40)))
    run(reader.refresh_local())
    assert goals(reader) == {SID: ("active", None)}                  # until that file says something
    # Unread between the two files: the old one's word stands while nothing is read, and ends with the new file
    for one in (path, newer):
        one.unlink()
    path = write(tmp_path, entries=[header(), user(), BLOCKED])
    run(reader.refresh_local())
    path.rename(tmp_path / "set-aside")                              # out of the directory, its inode still its own
    run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "unknown" and goals(reader) == {SID: SAID}
    write(tmp_path, name=NEWER, entries=[header(), user()])
    run(reader.refresh_local())
    assert goals(reader) == {}


def test_a_record_that_grew_by_more_than_a_tail_between_two_reads_is_looked_through_further_back_again(tmp_path,
                                                                                                    monkeypatch):
    path = write(tmp_path, entries=[header(), user(), BLOCKED])
    ctx, reader = reader_of([pi()], tmp_path)
    asked, real = [], pinative.read_local

    def reading(*args, **more):
        asked.append({key: value for key, value in more.items() if key != "far"})   # the step back apart (CC-157)
        return real(*args, **more)
    monkeypatch.setattr(pinative, "read_local", reading)
    run(reader.refresh_local())
    assert goals(reader) == {SID: SAID}
    grown = record(*filler(most=TAIL_BYTES - 70_000), user())        # less than a tail more: the tail holds it all
    assert TAIL_BYTES - 70_000 < len(grown) <= TAIL_BYTES
    with path.open("ab") as file:
        file.write(grown)
    run(reader.refresh_local())
    assert asked[1:] == [{}] and goals(reader) == {SID: SAID}
    # More than a tail written since: a resume and an unfocus lie where no tail read them
    with path.open("ab") as file:
        file.write(record(event(40), focus(None, "unfocused"), *filler(), user()))
    run(reader.refresh_local())
    assert asked[2:] == [{"earlier": True}] and goals(reader) == {}
    with path.open("ab") as file:                                    # a tail's length exactly: its tail holds it all
        file.write(exactly(TAIL_BYTES))
    run(reader.refresh_local())
    assert asked[3:] == [{}] and reader.readings()[SID][0] == pinative.NONE
    with path.open("ab") as file:                                    # and a byte more than that
        file.write(exactly(TAIL_BYTES + 1))
    run(reader.refresh_local())
    assert asked[4:] == [{"earlier": True}] and reader.readings()[SID][0] == pinative.NONE
    path.write_bytes(record(header(), *filler(), user()))            # a record that is shorter than it was: as a first
    run(reader.refresh_local())
    assert asked[5:] == [{"earlier": True}] and reader.readings()[SID][0] == pinative.NONE


def test_a_record_that_could_not_be_opened_is_looked_through_from_further_back_once_it_can(tmp_path, monkeypatch):
    path = write(tmp_path, raw=record(header(), BLOCKED, *filler(), user()))
    path.chmod(0)
    ctx, reader = reader_of([pi()], tmp_path)
    asked, real = [], pinative.read_local

    def reading(*args, **more):
        asked.append({key: value for key, value in more.items() if key != "far"})   # the step back apart (CC-157)
        return real(*args, **more)
    monkeypatch.setattr(pinative, "read_local", reading)
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == pinative.Reading("unknown", None, "file-unreadable") and goals(reader) == {}
    path.chmod(0o600)                                                # the same file, as long as it was: read at last
    run(reader.refresh_local())
    assert asked == [{"earlier": True}, {"earlier": True}] and goals(reader) == {SID: SAID}


def test_the_reader_looks_further_back_at_the_first_read_of_a_record_and_not_at_each(tmp_path, monkeypatch):
    path = write(tmp_path, raw=record(header(), BLOCKED, *filler(), user()))
    ctx, reader = reader_of([pi()], tmp_path)
    asked, real = [], pinative.read_local

    def reading(*args, **more):
        asked.append({key: value for key, value in more.items() if key != "far"})   # the step back apart (CC-157)
        return real(*args, **more)
    monkeypatch.setattr(pinative, "read_local", reading)
    run(reader.refresh_local())
    assert asked == [{"earlier": True}] and goals(reader) == {SID: SAID}
    with path.open("ab") as file:                                    # the record goes on: its tail alone
        file.write(record(user("And then?")))
    run(reader.refresh_local())
    assert asked == [{"earlier": True}, {}] and goals(reader) == {SID: SAID}
    # Another file is the session's record now: looked through from further back as the first was
    # (a little longer than the first, so that it is by the file alone that this is known)
    newer = write(tmp_path, name=NEWER, mtime=path.stat().st_mtime + 60,
                  raw=record(header(), result(status="paused", updatedAt=at(30)), *filler(), user("x" * 2000), user()))
    assert 0 < newer.stat().st_size - path.stat().st_size < TAIL_BYTES
    run(reader.refresh_local())
    assert asked[2:] == [{"earlier": True}] and goals(reader) == {SID: ("paused", secs(30))}
    # A record that is gone is read as it was before, and says so by its own cause
    for one in (path, newer):
        one.unlink()
    run(reader.refresh_local())
    assert asked[3:] == [{}] and reader.readings()[SID][0] == pinative.Reading("unknown", None, "no-file")
    ctx.catalog.listed = {}                                          # and a session listed no more is forgotten whole
    run(reader.refresh_local())
    assert reader.goals() == {} and reader._goal_file == {}


# Another host's record: the one command prints the lines, and the gateway judges them as hera's own.

def test_a_remote_parts_goal_lines_are_noted_before_its_tail_and_a_round_that_fails_leaves_what_stood(tmp_path):
    far = {**part(user(), size=TAIL_BYTES + 1), "goal": [json.dumps(BLOCKED), ""]}
    assert said(remote_readings(answered({SID: far}), {SID: None}, {})[SID][2].goal) == SAID
    plain = remote_readings(answered({SID: part(user(), size=TAIL_BYTES + 1)}), {SID: None}, {})[SID][2]
    assert plain.goal is None and plain.told is None
    for odd in ("x", 7, None, [7, ""], [json.dumps(BLOCKED)], {"a": 1}):   # a list out of its form: no line of it
        got = remote_readings(answered({SID: {**far, "goal": odd}}), {SID: None}, {})[SID][2]
        assert got == plain and got.told is None, odd
    replies = {CLIO: {SID: far}}
    ctx, reader, calls = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert goals(reader) == {SID: SAID}
    replies[CLIO] = {SID: {"file": ["f.jsonl", ""], "state": "unchanged", "size": TAIL_BYTES + 1}}
    run(reader.refresh_remotes())
    assert goals(reader) == {SID: SAID}
    replies[CLIO] = answered(None, code=255)                         # the host not reached: what was witnessed stands
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0].state == "unknown" and goals(reader) == {SID: SAID}
    replies[CLIO] = {SID: part(user(), size=TAIL_BYTES + 9)}         # read again, its tail silent of the goal
    run(reader.refresh_remotes())
    assert goals(reader) == {SID: SAID}
    replies[CLIO] = {SID: part(user(), event(40), size=TAIL_BYTES + 99)}
    run(reader.refresh_remotes())
    assert goals(reader) == {SID: ("active", None)}


def test_what_stood_of_a_remote_session_ends_when_its_record_becomes_another_file(tmp_path):
    replies = {CLIO: {SID: part(user(), BLOCKED)}}
    ctx, reader, calls = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    replies[CLIO] = {SID: part(user(), size=150)}                    # the same file, silent now: it stands
    run(reader.refresh_remotes())
    assert goals(reader) == {SID: SAID}
    replies[CLIO] = {SID: part(user(), size=20, name="g.jsonl")}     # another file is its record: the old word is not its
    run(reader.refresh_remotes())
    assert goals(reader) == {} and reader.readings()[SID][0] == pinative.NONE
    replies[CLIO] = {SID: part(user(), event(40), size=90, name="g.jsonl")}
    run(reader.refresh_remotes())
    assert goals(reader) == {SID: ("active", None)}
    # A round that failed between the two files: what stood stands while nothing is read, and ends with the new file
    replies[CLIO] = answered(None, code=255)
    run(reader.refresh_remotes())
    assert goals(reader) == {SID: ("active", None)}
    replies[CLIO] = {SID: part(user(), size=30, name="h.jsonl")}
    run(reader.refresh_remotes())
    assert goals(reader) == {}


def test_a_remote_record_that_grew_by_more_than_a_tail_or_became_another_file_is_read_as_a_first_at_the_next_round(
        tmp_path):
    replies = {CLIO: {SID: part(user(), BLOCKED, size=1000)}}
    ctx, reader, calls = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    replies[CLIO] = {SID: part(user(), size=1000 + TAIL_BYTES)}      # a tail's length more: its tail held it all
    run(reader.refresh_remotes())
    assert calls[1][0][10:] == [f"{SID}:1000"] and goals(reader) == {SID: SAID}
    grown = 1000 + 2 * TAIL_BYTES + 1                                # a byte more than a tail since: a gap no tail read
    replies[CLIO] = {SID: part(user(), size=grown)}
    run(reader.refresh_remotes())
    assert calls[2][0][10:] == [f"{SID}:{1000 + TAIL_BYTES}"] and goals(reader) == {SID: SAID}   # not known yet
    # So the next round names no size, and the far side looks further back as at a first read
    replies[CLIO] = {SID: {**part(user(), size=grown), "goal": [json.dumps(focus(None, "unfocused")), ""]}}
    run(reader.refresh_remotes())
    assert calls[3][0][10:] == [SID] and goals(reader) == {}
    run(reader.refresh_remotes())
    assert calls[4][0][10:] == [f"{SID}:{grown}"]                    # read as a first once: its size is named again
    replies[CLIO] = {SID: part(user(), size=grown - 1)}              # shorter than it was: as a first, at the next
    run(reader.refresh_remotes())
    run(reader.refresh_remotes())
    assert calls[6][0][10:] == [SID]
    run(reader.refresh_remotes())
    replies[CLIO] = {SID: part(user(), size=grown, name="g.jsonl")}  # another file: as a first, at the next
    run(reader.refresh_remotes())
    run(reader.refresh_remotes())
    assert calls[8][0][10:] == [f"{SID}:{grown - 1}"] and calls[9][0][10:] == [SID]


def test_a_claude_sessions_transcript_that_grew_by_more_than_a_tail_is_named_by_its_size_as_before(tmp_path):
    from tests import test_claudenative as far
    replies = {CLIO: {SID: far.part(far.prompt(), size=1000)}}
    ctx, reader, calls = far.remote_reader(tmp_path, replies, [far.claude(far.FAR, host="clio")])
    run(reader.refresh_remotes())
    replies[CLIO] = {SID: far.part(far.prompt(), size=1000 + 3 * TAIL_BYTES)}
    run(reader.refresh_remotes())
    run(reader.refresh_remotes())
    assert [word.split(":")[1] for call in calls for word in call[0][10:]] == ["", "1000", str(1000 + 3 * TAIL_BYTES)]


def test_a_first_read_counts_its_lines_from_further_back_against_the_commands_output_room(tmp_path, monkeypatch):
    first = pinative.REMOTE_PI_BYTES + pinative.REMOTE_GOAL_BYTES
    assert pinative.REMOTE_GOAL_BYTES >= 2 * GOAL_MOST               # as JSON strings, a byte at most two
    monkeypatch.setattr(pinative, "REMOTE_OUTPUT_MOST", 2 * first + pinative.REMOTE_PI_BYTES)
    ids = [f"{n}a2b3c4d-17940006{n}0" for n in range(1, 5)]
    document = {session_id: part(user()) for session_id in ids}
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: document}, [pi(one, host="clio") for one in ids])
    run(reader.refresh_remotes())
    assert [word.partition(":")[0] for word in calls[0][0][10:]] == ids[:2]   # two first reads, and no room for a third
    ctx.clock.t = T0 + 30
    run(reader.refresh_remotes())
    # The two not read yet, each with its look; and one whose size is named, which prints no such lines
    assert calls[1][0][10:] == [ids[2], ids[3], f"{ids[0]}:100"]


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_prints_the_lines_that_may_tell_of_a_goal_at_a_first_read_of_a_long_file(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    kinds = [*(result(tool=name, status="active", updatedAt=at(n)) for n, name in enumerate(sorted(goalstate.TOOLS))),
             event(20), focus(GOAL, "resumed"), live(f"[PI GOAL ACTIVE goalId={GOAL}]\nObjective: ...")]
    silent = [user(json.dumps(BLOCKED)), {"type": "custom", "name": goalstate.EVENT, "toolCall": "update_goal"},
              entry({"role": "assistant", "content": [{"type": "toolCall", "name": "update_goal"}]}),
              result(tool="bash"), {"type": "custom", "customType": "pi-goal-drafts"}]
    assert len(kinds) == len(goalstate.TOOLS) + 3 == 10
    # Each kind of line that may tell, half of them written as Pi writes them, with no space; and none of the others
    for telling in (kinds[:GOAL_LINES], kinds[-GOAL_LINES:]):
        mixed = [one for pair in zip(telling, silent * 2) for one in pair]
        written = [json.dumps(one, **({"separators": (",", ":")} if n % 4 < 2 else {})).encode()
                   for n, one in enumerate(mixed)]
        wanted = [line.decode() for line in written[::2]]
        tail = record(*filler(), user())
        path = write(root, raw=record(header()) + b"".join(line + b"\n" for line in written) + tail)
        before = sorted(str(one) for one in tmp_path.rglob("*"))
        got = script(shell, tmp_path, SID)
        assert got.code == 0 and sorted(str(one) for one in tmp_path.rglob("*")) == before
        assert got.data[SID]["goal"] == [*wanted, ""]
        assert wanted == [line.decode() for line in pinative.goal_lines(written)]     # as hera's own read takes them
        far, here = remote_readings(got, {SID: None}, {})[SID][2], read_local((root,), SID, earlier=True)[0]
        assert far.goal == here.goal and far.goal.state == "active" and far.told == here.told
    # One more that tells: the last few
    path.write_bytes(path.read_bytes()[:-len(tail)] + record(BLOCKED) + tail)
    got = script(shell, tmp_path, SID)
    assert got.data[SID]["goal"] == [*wanted[1:], json.dumps(BLOCKED), ""]
    assert said(remote_readings(got, {SID: None}, {})[SID][2].goal) == SAID \
        == said(read_local((root,), SID, earlier=True)[0].goal)
    # A file whose size the gateway names was read before: no look further back, changed or not
    size = path.stat().st_size
    assert "goal" not in script(shell, tmp_path, f"{SID}:{size}").data[SID]
    changed = script(shell, tmp_path, f"{SID}:{size - 1}").data[SID]
    assert changed["state"] == "read" and "goal" not in changed
    # And a file no longer than its tail is printed whole already
    write(root, raw=record(header(), BLOCKED, user()))
    short = script(shell, tmp_path, SID)
    assert "goal" not in short.data[SID] and said(remote_readings(short, {SID: None}, {})[SID][2].goal) == SAID


@pytest.mark.parametrize("shell", SHELLS)
def test_the_scripts_look_ends_at_its_bound_and_prints_nothing_of_lines_too_much_together(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    old = result(status="paused", updatedAt=at(1))
    back = filler(most=GOAL_BYTES, each=120_000)
    write(root, raw=record(header(), old, *back, user()))
    assert script(shell, tmp_path, SID).data[SID]["goal"] == [""]                 # before the bound: not printed
    write(root, raw=record(header(), old, *back, BLOCKED, *filler(), user()))
    assert script(shell, tmp_path, SID).data[SID]["goal"] == [json.dumps(BLOCKED), ""]
    # The look begins at the first byte of the one line that tells: dropped, since none can know that it is whole
    cut = record(BLOCKED)
    base = record(*[user("x" * 120_000)] * 60)
    rest = base + record(user("x" * (GOAL_BYTES - len(cut) - len(base) - len(record(user(""))))))
    assert len(cut + rest) == GOAL_BYTES
    write(root, raw=record(header(), user()) + cut + rest)
    assert script(shell, tmp_path, SID).data[SID]["goal"] == [""]
    assert read_local((root,), SID, earlier=True)[0].goal is None
    write(root, raw=record(header(), user()) + cut + rest[1:])                       # a byte nearer: whole
    assert script(shell, tmp_path, SID).data[SID]["goal"] == [json.dumps(BLOCKED), ""]
    # GOAL_MOST bytes of lines together are printed, and of a byte more none, nor the older ones in their place
    most = sized(GOAL_MOST)
    write(root, raw=record(header(), *most, *filler(), user()))
    assert script(shell, tmp_path, SID).data[SID]["goal"] == [*(json.dumps(one) for one in most), ""]
    write(root, raw=record(header(), BLOCKED, *sized(GOAL_MOST + 1), *filler(), user()))
    got = script(shell, tmp_path, SID)
    assert got.data[SID]["goal"] == [""] and remote_readings(got, {SID: None}, {})[SID][2].goal is None
    assert read_local((root,), SID, earlier=True)[0].goal is None
