"""The look further back for a Pi session's goal (the contracts' C3.7, `goal`; CC-142). A record's tail, its last
262,144 bytes, is what a pending question is read from; a goal's newest witness often lies before it, a goal
that was blocked hours ago and left so among them. So the first read of a record looks through its last
GOAL_BYTES for the lines that may tell of a goal, and takes the last GOAL_LINES of them before the tail's own:
on hera in the file as it is read, and on another host by the one command, which prints them as `goal`. The
entries here are made in the forms that pi-goal-x 0.35.6 writes; no test reads a real session's."""
import json

import pytest

from agent_inbox.readers import pigoal, pinative
from agent_inbox.readers.pigoal import Goal
from agent_inbox.readers.pinative import GOAL_BYTES, GOAL_LINES, GOAL_MOST, TAIL_BYTES, judge, read_local, remote_readings
from tests.helpers import run
from tests.test_pigoal import G1, at, checkpoint, focus, goal, reader_of, secs, tool
from tests.test_pinative import (CLIO, SHELLS, SID, T0, answered, ask, assistant, entry, header, lines, part, pi,
                                 remote_reader, script, user, write)

BLOCKED = tool("update_goal", goal("blocked", updated=at(2), stopReason="agent"), at(2))
SAID = Goal("blocked", secs(2), "agent", G1)


def filler(most=TAIL_BYTES + 4096, each=60_000):
    """Messages of the user's, more than a tail of them together, each short enough to be parsed."""
    return [user("x" * each) for _ in range(most // each + 1)]


def record(*entries):
    return b"".join(line + b"\n" for line in lines(*entries))


def sized(total):
    """GOAL_LINES checkpoints that are `total` bytes together, their line feeds counted."""
    bare = len(json.dumps(checkpoint(note="")))
    notes = [total // GOAL_LINES - 1 - bare] * (GOAL_LINES - 1)
    notes.append(total - GOAL_LINES - bare * GOAL_LINES - sum(notes))
    made = [checkpoint(note="x" * n) for n in notes]
    assert len(record(*made)) == total
    return made


# Which lines may tell of a goal.

def test_a_line_may_tell_of_a_goal_where_it_names_a_goal_tools_result_a_checkpoint_or_a_focus():
    telling = [*(tool(name, goal()) for name in pigoal.GOAL_TOOLS), checkpoint(), focus(G1, "created")]
    silent = [user(), assistant(ask()), header(),
              entry({"role": "assistant", "content": [{"type": "toolCall", "name": "update_goal"}]}),   # the call
              entry({"role": "toolResult", "toolName": "bash", "content": []}),
              {"type": "custom", "customType": "pi-goal-draft"}, {"type": "custom", "customType": "pi-goal-audit"},
              {"type": "custom", "customType": "x-pi-goal-event"}, {"type": "custom", "customType": "pi-goal-focused"},
              entry({"role": "toolResult", "toolName": "update_goals"}), entry({"role": "toolResult", "toolName": "my_get_goal"}),
              {"type": "custom", "name": "pi-goal-event", "toolCall": "update_goal"},   # the words, under other keys
              *(user(json.dumps(one)) for one in telling)]             # and each, quoted in a text
    for compact in (False, True):
        more = {"separators": (",", ":")} if compact else {}
        for one in telling:
            text = json.dumps(one, **more)
            assert pigoal.may_tell(text) and pigoal.may_tell(text.encode()), text
        for one in silent:
            text = json.dumps(one, **more)
            assert not pigoal.may_tell(text) and not pigoal.may_tell(text.encode()), text


def test_the_lines_taken_are_the_last_few_that_may_tell_and_none_where_they_are_too_much_together():
    telling = lines(*(checkpoint(when=at(n)) for n in range(GOAL_LINES + 3)))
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

def test_the_lines_from_further_back_are_noted_before_the_tails_own_and_one_of_both_once():
    assert judge(lines(user()), whole=False, earlier=lines(BLOCKED)).goal == SAID
    assert judge(lines(user()), whole=False).goal is None
    resumed = judge(lines(checkpoint(when=at(40))), whole=False, earlier=lines(BLOCKED))
    assert resumed.goal == Goal("active", secs(40), None, G1)       # the tail's is the newer
    # A line of the tail's that the look further back gave too is noted once, in its place: since when it ran
    first, again = checkpoint(when=at(1)), checkpoint(when=at(9))
    both = judge(lines(first, again), whole=False, earlier=lines(again))
    assert both.goal == Goal("active", secs(1), None, G1)
    assert judge([line.decode() for line in lines(first, again)], whole=False,
                 earlier=[line.decode() for line in lines(again)]).goal == Goal("active", secs(1), None, G1)
    # What is no entry says nothing, and proves nothing against the reading
    odd = judge(lines(user()), whole=True, earlier=[b"not json", b"[1]", *lines(BLOCKED), b"x" * (pinative.LINE_MOST + 1)])
    assert odd == pinative.NONE and odd.goal == SAID
    pending = judge(lines(assistant(ask())), whole=False, earlier=lines(BLOCKED, assistant(ask("call_0"))))
    assert pending == judge(lines(assistant(ask())), whole=False) and pending.state == "pending"
    assert pending.goal == SAID                                      # only the goal is taken of them


# Hera's own record.

def test_a_first_read_looks_further_back_than_the_tail_for_the_goal(tmp_path):
    write(tmp_path, raw=record(header(), BLOCKED, *filler(), user()))
    assert read_local((tmp_path,), SID)[0].goal is None             # the tail alone holds no witness
    reading = read_local((tmp_path,), SID, earlier=True)[0]
    assert reading == pinative.NONE and reading.goal == SAID
    # A record no longer than its tail is read whole already
    write(tmp_path, raw=record(header(), BLOCKED, user()))
    assert read_local((tmp_path,), SID, earlier=True)[0].goal == SAID
    assert read_local((tmp_path,), SID)[0].goal == SAID


def test_the_look_further_back_ends_at_its_bound_and_takes_no_line_that_is_cut(tmp_path, monkeypatch):
    monkeypatch.setattr(pinative, "GOAL_BYTES", TAIL_BYTES + 200_000)
    old, near = tool("update_goal", goal("paused", updated=at(1), stopReason="agent"), at(1)), BLOCKED
    back = filler(most=TAIL_BYTES + 200_000)                         # more than the look reaches
    write(tmp_path, raw=record(header(), old, *back, user()))
    assert read_local((tmp_path,), SID, earlier=True)[0].goal is None   # before the bound: not witnessed
    write(tmp_path, raw=record(header(), old, *back, near, *filler(most=TAIL_BYTES + 4096, each=50_000), user()))
    assert read_local((tmp_path,), SID, earlier=True)[0].goal == SAID
    # The bound falls inside the one line that tells: cut, it is no line
    whole = record(header(), *filler(most=100_000), user())
    cut = json.dumps(BLOCKED).encode() + b"\n"
    rest = record(*filler(most=TAIL_BYTES + 150_000, each=50_000), user())
    write(tmp_path, raw=whole + cut + rest)
    for inside in (1, len(cut) // 2, len(cut) - 1, len(cut)):       # the last: from its first byte, which none can know
        monkeypatch.setattr(pinative, "GOAL_BYTES", len(rest) + inside)
        assert read_local((tmp_path,), SID, earlier=True)[0].goal is None, inside
    monkeypatch.setattr(pinative, "GOAL_BYTES", len(rest) + len(cut) + 1)   # from the line feed before it: whole
    assert read_local((tmp_path,), SID, earlier=True)[0].goal == SAID


def test_a_line_that_the_tail_cuts_is_whole_in_the_look_further_back(tmp_path):
    # The witness lies across the tail's first byte: the tail drops it as cut, and the look gives it whole
    base = record(*[user("x" * 50_000)] * 5)
    after = base + record(user("x" * (TAIL_BYTES - 200 - len(base) - len(record(user(""))))))
    assert len(after) == TAIL_BYTES - 200 and len(json.dumps(BLOCKED)) > 200
    write(tmp_path, raw=record(header(), *filler()) + record(BLOCKED) + after)
    assert read_local((tmp_path,), SID)[0].goal is None
    assert read_local((tmp_path,), SID, earlier=True)[0].goal == SAID


def test_the_look_further_back_reads_no_further_than_the_size_the_file_had_when_it_was_opened(tmp_path, monkeypatch):
    path = write(tmp_path, raw=record(header(), BLOCKED, *filler(), user()))
    real = pinative.os.fstat

    def grown(fd):                                                   # the record goes on as it is being read
        status = real(fd)
        with path.open("ab") as file:
            file.write(record(checkpoint(when=at(50))))
        return status
    monkeypatch.setattr(pinative.os, "fstat", grown)
    reading = read_local((tmp_path,), SID, earlier=True)[0]
    monkeypatch.undo()
    assert reading.goal == SAID                                      # as of that size, as its tail is
    assert read_local((tmp_path,), SID)[0].goal == Goal("active", secs(50), None, G1)   # and the next read's tail


def test_the_reader_looks_further_back_at_the_first_read_of_a_record_and_not_at_each(tmp_path, monkeypatch):
    path = write(tmp_path, raw=record(header(), BLOCKED, *filler(), user()))
    ctx, reader = reader_of(tmp_path, [pi()])
    asked, real = [], pinative.read_local

    def reading(*args, **more):
        asked.append(more)
        return real(*args, **more)
    monkeypatch.setattr(pinative, "read_local", reading)
    run(reader.refresh_local())
    assert asked == [{"earlier": True}] and reader.goals() == {SID: SAID}
    with path.open("ab") as file:                                    # the record goes on: its tail alone
        file.write(record(user("And then?")))
    run(reader.refresh_local())
    assert asked == [{"earlier": True}, {}] and reader.goals() == {SID: SAID}
    # Another file is the session's record now: looked through from further back as the first was
    newer = write(tmp_path, name="2026-12-01T02-00-00-000Z_0a0a0a0a-0000-4000-8000-000000000001.jsonl",
                  raw=record(header(), checkpoint(when=at(30)), *filler(), user()), mtime=path.stat().st_mtime + 60)
    run(reader.refresh_local())
    assert asked[2:] == [{"earlier": True}] and reader.goals() == {SID: Goal("active", secs(30), None, G1)}
    # And after a read that proved nothing of the file, which keeps no file as read
    newer.write_bytes(b"junk\n")
    run(reader.refresh_local())
    newer.write_bytes(record(header(), *filler(), user()))
    run(reader.refresh_local())
    assert asked[3:] == [{}, {"earlier": True}]
    # A record that is gone is read as it was before, and says so by its own cause
    for one in (path, newer):
        one.unlink()
    run(reader.refresh_local())
    assert asked[5:] == [{}] and reader.readings()[SID][0] == pinative.Reading("unknown", None, "no-file")


# Another host's record: the one command prints the lines, and the gateway judges them as hera's own.

def test_a_remote_parts_goal_lines_are_noted_before_its_tail(tmp_path):
    far = {**part(user(), size=TAIL_BYTES + 1), "goal": [json.dumps(BLOCKED), ""]}
    assert remote_readings(answered({SID: far}), {SID: None}, {})[SID][2].goal == SAID
    assert remote_readings(answered({SID: part(user(), size=TAIL_BYTES + 1)}), {SID: None}, {})[SID][2].goal is None
    plain = remote_readings(answered({SID: part(user(), size=TAIL_BYTES + 1)}), {SID: None}, {})[SID][2]
    for odd in ("x", 7, None, [7, ""], [json.dumps(BLOCKED)], {"a": 1}):   # a list out of its form: no line of it
        got = remote_readings(answered({SID: {**far, "goal": odd}}), {SID: None}, {})[SID][2]
        assert got == plain and got.goal is None, odd
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: {SID: far}}, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.goals() == {SID: SAID}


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
    telling = [tool(name, goal(), at(n)) for n, name in enumerate(pigoal.GOAL_TOOLS)]
    telling += [checkpoint(when=at(20)), focus(G1, "resumed", at(21))]
    silent = [user(json.dumps(BLOCKED)), {"type": "custom", "name": "pi-goal-event", "toolCall": "update_goal"},
              entry({"role": "assistant", "content": [{"type": "toolCall", "name": "update_goal"}]}),
              entry({"role": "toolResult", "toolName": "bash", "content": []}), {"type": "custom", "customType": "pi-goal-draft"}]
    mixed = [one for pair in zip(telling, silent * 2) for one in pair]
    # Each kind of line that may tell, half of them written as Pi writes them, with no space; and none of the others
    written = [json.dumps(one, **({"separators": (",", ":")} if n % 4 < 2 else {})).encode() for n, one in enumerate(mixed)]
    wanted = [line.decode() for line in written[::2]]
    assert len(wanted) == GOAL_LINES == len(telling)
    tail = record(*filler(), user())
    path = write(root, raw=record(header()) + b"".join(line + b"\n" for line in written) + tail)
    before = sorted(str(one) for one in tmp_path.rglob("*"))
    got = script(shell, tmp_path, SID)
    assert got.code == 0 and sorted(str(one) for one in tmp_path.rglob("*")) == before
    assert got.data[SID]["goal"] == [*wanted, ""]
    assert wanted == [line.decode() for line in pinative.goal_lines(written)]     # as hera's own read takes them
    assert remote_readings(got, {SID: None}, {})[SID][2].goal == read_local((root,), SID, earlier=True)[0].goal \
        == Goal("active", secs(0), None, G1)                         # running since the first of them said so
    # One more that tells: the last few
    path.write_bytes(path.read_bytes()[:-len(tail)] + record(BLOCKED) + tail)
    got = script(shell, tmp_path, SID)
    assert got.data[SID]["goal"] == [*wanted[1:], json.dumps(BLOCKED), ""]
    assert remote_readings(got, {SID: None}, {})[SID][2].goal == read_local((root,), SID, earlier=True)[0].goal == SAID
    # A file whose size the gateway names was read before: no look further back, changed or not
    size = path.stat().st_size
    assert "goal" not in script(shell, tmp_path, f"{SID}:{size}").data[SID]
    changed = script(shell, tmp_path, f"{SID}:{size - 1}").data[SID]
    assert changed["state"] == "read" and "goal" not in changed
    # And a file no longer than its tail is printed whole already
    write(root, raw=record(header(), BLOCKED, user()))
    short = script(shell, tmp_path, SID)
    assert "goal" not in short.data[SID] and remote_readings(short, {SID: None}, {})[SID][2].goal == SAID


@pytest.mark.parametrize("shell", SHELLS)
def test_the_scripts_look_ends_at_its_bound_and_prints_nothing_of_lines_too_much_together(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    old = tool("update_goal", goal("paused", updated=at(1), stopReason="agent"), at(1))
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
