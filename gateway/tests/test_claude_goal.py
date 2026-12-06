"""The state of a Claude Code session's own goal, its `/goal`, on its row of the fleet (CC-154; C8.26), as a Pi
session's is: read from the `goal_status` entries of the session's transcript (`readers.claudegoal`).

The transcripts are written here, in the forms that a reading of Claude Code 2.1.336 and of real transcripts'
structure established (the coordinator's, 2026-12-06): no line of a real session's is in them, and the
conditions and reasons are made up. Two of the five forms, an evaluation not yet met and a goal judged
impossible, are known from the program's text alone."""
import dataclasses
import hashlib
import json
import logging
import os

import pytest

from agent_inbox.clock import parse_ts, ts
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers import claudegoal, claudenative
from agent_inbox.readers.claudegoal import Kept, read_local
from agent_inbox.readers.goalstate import Goal
from tests.helpers import run
from tests.test_claudenative import (CLAUDE_ID, OTHER, SID, T0, asst, claude, lines, noise, prompt, reader_of, text,
                                     write)
from tests.test_pinative import pi

GOAL = "every case of the fixture's own suite passes"
OTHER_GOAL = "the fixture's notes are written out"
WHY = "two cases of the fixture still fail"
T1, T2, T3, T4 = (f"2026-11-30T02:1{minute}:00.000Z" for minute in range(1, 5))
COUNTS = {"iterations": 3, "durationMs": 61000, "tokens": 1200}
NO_GOAL = "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e"  # another Claude session's id


def status(at, **attachment):
    """A line of the transcript that says something of the session's goal."""
    return {"parentUuid": os.urandom(8).hex(), "isSidechain": False, "type": "attachment", "sessionId": CLAUDE_ID,
            "attachment": {"type": "goal_status", **attachment}, "uuid": os.urandom(8).hex(), "timestamp": at}


def marker(at=T1, condition=GOAL, **more):
    return status(at, condition=condition, met=False, sentinel=True, **more)


def unmet(at=T2, condition=GOAL, **more):
    return status(at, condition=condition, met=False, reason=WHY, **more)


def achieved(at=T3, condition=GOAL):
    return status(at, condition=condition, met=True, reason="all of them pass now", **COUNTS)


def cleared(at=T3, condition=GOAL):
    return status(at, condition=condition, met=True, sentinel=True)


def failed(at=T3, condition=GOAL):
    return status(at, condition=condition, met=False, failed=True, reason="the fixture has no suite", **COUNTS)


def boundary(at=T2):
    return {"parentUuid": None, "isSidechain": False, "type": "system", "subtype": "compact_boundary",
            "sessionId": CLAUDE_ID, "content": "Conversation compacted", "uuid": os.urandom(8).hex(), "timestamp": at}


def goal_of(tmp_path, *entries, before=None, raw=None):
    """What a read of a transcript of `entries` leaves: `(its goal, all that is kept)`."""
    path = write(tmp_path / "claude", entries, raw=raw)
    kept = read_local(str(path), (tmp_path / "claude",), CLAUDE_ID, before)
    return (None if kept is None else kept.goal), kept


def active(at):
    return Goal("active", None if at is None else parse_ts(at))


# The forms, the newest entry deciding.

def test_a_transcript_with_no_entry_says_no_goal(tmp_path):
    goal, kept = goal_of(tmp_path, prompt(), asst(text()), noise())
    assert goal is None and kept.mark is None


def test_the_active_marker_says_active_since_its_own_time(tmp_path):
    goal, kept = goal_of(tmp_path, prompt(), marker(T1), asst(text()))
    assert goal == active(T1) and goal.wait is None
    assert goal.served(ts) == {"state": "active", "since": T1, "wait": None}


def test_an_evaluation_not_yet_met_leaves_the_goal_active_since_its_marker(tmp_path):
    assert goal_of(tmp_path, marker(T1), asst(text()), unmet(T2), asst(text()), unmet(T3))[0] == active(T1)


def test_an_evaluation_with_no_marker_before_it_is_active_since_itself(tmp_path):
    assert goal_of(tmp_path, prompt(), unmet(T2))[0] == active(T2)


def test_achieved_says_complete_since_its_own_time(tmp_path):
    goal, kept = goal_of(tmp_path, marker(T1), unmet(T2), achieved(T3))
    assert goal == Goal("complete", parse_ts(T3)) and kept.mark is None
    assert goal.served(ts) == {"state": "complete", "since": T3, "wait": None}


def test_cleared_says_no_goal(tmp_path):
    assert goal_of(tmp_path, marker(T1), cleared(T3))[0] is None


def test_failed_says_failed_since_its_own_time(tmp_path):
    goal, _ = goal_of(tmp_path, marker(T1), unmet(T2), failed(T3))
    assert goal == Goal("failed", parse_ts(T3))
    assert goal.served(ts) == {"state": "failed", "since": T3, "wait": None}


def test_a_new_goal_after_one_achieved_is_active_since_its_own_marker(tmp_path):
    assert goal_of(tmp_path, marker(T1), achieved(T2), marker(T3))[0] == active(T3)
    assert goal_of(tmp_path / "failed", marker(T1), failed(T2), marker(T3))[0] == active(T3)
    assert goal_of(tmp_path / "cleared", marker(T1), cleared(T2), marker(T3))[0] == active(T3)


def test_a_marker_written_again_after_a_compaction_is_the_same_goal(tmp_path):
    goal, _ = goal_of(tmp_path, marker(T1), asst(text()), boundary(T2), marker(T2), asst(text()), boundary(T3),
                      marker(T3), unmet(T4))
    assert goal == active(T1)


def test_a_marker_of_another_condition_is_another_goal(tmp_path):
    """A new goal writes its marker with no cleared one between: its condition tells it from the one before."""
    assert goal_of(tmp_path, marker(T1), unmet(T2), marker(T3, OTHER_GOAL), unmet(T4, OTHER_GOAL))[0] == active(T3)


def test_a_stale_entry_says_no_goal(tmp_path):
    assert goal_of(tmp_path, marker(T1), marker(T2, remoteSourced=True))[0] is None
    assert goal_of(tmp_path / "false", marker(T1), marker(T2, remoteSourced=False))[0] == active(T1)
    assert goal_of(tmp_path / "word", marker(T1), marker(T2, remoteSourced="true"))[0] == active(T1)   # `=== true`


def test_a_fork_whose_copied_entries_are_cleared_has_no_goal(tmp_path):
    assert goal_of(tmp_path, cleared(T1), prompt(), cleared(T2), asst(text()))[0] is None


@pytest.mark.parametrize("attachment", [
    {"met": False, "sentinel": True},                                # no condition
    {"condition": "", "met": False, "sentinel": True},               # an empty one
    {"condition": ["a list"], "met": False, "sentinel": True},       # one that is no text
    {"condition": GOAL, "sentinel": True},                           # no `met`
    {"condition": GOAL, "met": "false", "sentinel": True},           # one that is no boolean
    {"condition": GOAL, "met": 0, "sentinel": True},
    {"condition": GOAL, "met": None, "reason": WHY},
])
def test_an_entry_out_of_the_known_forms_says_no_goal_and_nothing_is_guessed(tmp_path, attachment):
    assert goal_of(tmp_path, marker(T1), status(T2, **attachment))[0] is None


@pytest.mark.parametrize("attachment", [{"sentinel": 1}, {"sentinel": "true"}, {}])
def test_an_entry_that_is_met_is_cleared_only_by_its_sentinel(tmp_path, attachment):
    assert goal_of(tmp_path, status(T2, condition=GOAL, met=True, **attachment))[0] == Goal("complete", parse_ts(T2))


@pytest.mark.parametrize("attachment", [{"failed": 1}, {"failed": "true"}, {"failed": False}])
def test_an_entry_has_failed_only_by_its_own_true(tmp_path, attachment):
    assert goal_of(tmp_path, status(T2, condition=GOAL, met=False, **attachment))[0] == active(T2)


def test_a_time_that_cannot_be_read_is_none_and_not_another_entrys(tmp_path):
    assert goal_of(tmp_path, marker("soon"), unmet(T2))[0] == active(None)   # the first marker's is not known
    assert goal_of(tmp_path / "late", marker(T1), achieved(None))[0] == Goal("complete", None)


# What is no entry.

def test_a_line_that_only_quotes_an_entry_is_none(tmp_path):
    quoted = json.dumps(marker(T1))
    goal, _ = goal_of(tmp_path, prompt(quoted), asst(text(quoted)), prompt('"type":"goal_status"'))
    assert goal is None


def test_an_object_of_that_type_that_is_no_attachment_of_the_transcripts_is_none(tmp_path):
    inner = {"type": "goal_status", "condition": GOAL, "met": False, "sentinel": True}
    held = {"type": "user", "sessionId": CLAUDE_ID, "toolUseResult": {"attachment": inner}, "timestamp": T3,
            "message": {"role": "user", "content": "x"}}
    other = {"type": "progress", "attachment": inner, "timestamp": T3}
    assert goal_of(tmp_path, achieved(T2), held, other, {"type": "attachment", "attachment": "goal_status"},
                   {"type": "attachment", "attachment": {"type": "todo", "goal": inner}})[0] \
        == Goal("complete", parse_ts(T2))


def test_a_line_that_names_the_entry_and_cannot_be_parsed_leaves_nothing_known(tmp_path):
    torn = json.dumps(achieved(T3)).encode()[:-9] + b"\n"
    good = b"".join(line + b"\n" for line in lines(marker(T1)))
    assert goal_of(tmp_path, raw=good + torn)[0] is None             # it may have been the goal's newest word
    assert goal_of(tmp_path / "after", raw=good + torn + good)[0] == active(T1)   # and a later entry says again
    _, kept = goal_of(tmp_path / "more", raw=good)
    assert goal_of(tmp_path / "more", raw=good + torn, before=kept)[0] is None   # read as what is new, too


def test_a_line_that_cannot_be_parsed_and_only_quotes_an_entry_changes_nothing(tmp_path):
    good = b"".join(line + b"\n" for line in lines(marker(T1)))
    torn = lines(prompt(json.dumps(achieved(T3))))[0][:-9] + b"\n"   # a prompt that quotes one, cut short
    assert b"goal_status" in torn
    assert goal_of(tmp_path, raw=good + torn)[0] == active(T1)
    _, kept = goal_of(tmp_path / "more", raw=good)
    assert goal_of(tmp_path / "more", raw=good + torn, before=kept)[0] == active(T1)


def test_a_line_longer_than_an_entry_can_be_is_none_and_hides_no_other(tmp_path, monkeypatch):
    monkeypatch.setattr(claudegoal, "LINE_MOST", 2000)
    filler = prompt("x" * 5000)
    # Too long, and naming the entry at its beginning; and at its end, after a member that an entry has not
    for long in (marker(T3, OTHER_GOAL + " " * 3000), {"pad": "x" * 3000, **achieved(T3)}):
        for chunk in (64, 700, 4096, 1 << 20):
            monkeypatch.setattr(claudegoal, "CHUNK", chunk)
            root = tmp_path / f"{chunk}-{len(long)}"
            assert goal_of(root, marker(T1), filler, unmet(T2), long, filler)[0] == active(T1)
            assert goal_of(root / "last", marker(T1), filler, unmet(T2), long)[0] == active(T1)
            _, kept = goal_of(root / "more", marker(T1))
            assert goal_of(root / "more", marker(T1), filler, long, filler, unmet(T2), filler, before=kept)[0] \
                == active(T1)
            assert goal_of(root / "more", marker(T1), long, before=kept)[0] == active(T1)


def test_a_line_of_any_length_is_not_held_in_memory(tmp_path, monkeypatch):
    """A transcript's line can be many megabytes, a tool's output or a picture: neither look keeps more of one
    than a line may be long."""
    import tracemalloc
    monkeypatch.setattr(claudegoal, "LINE_MOST", 64 * 1024)
    monkeypatch.setattr(claudegoal, "CHUNK", 16 * 1024)
    root = (tmp_path / "claude",)
    huge = lines(prompt("x" * (6 * 1024 * 1024)))[0] + b"\n"
    one = lines(marker(T1))[0] + b"\n"
    path = write(tmp_path / "claude", raw=one)
    kept = read_local(str(path), root, CLAUDE_ID, None)
    path.write_bytes(one + huge + lines(unmet(T2))[0] + b"\n" + huge)
    for before in (None, kept):                                      # the look backwards, and the read of what is new
        tracemalloc.start()
        try:
            assert read_local(str(path), root, CLAUDE_ID, before).goal == active(T1)
            peak = tracemalloc.get_traced_memory()[1]
        finally:
            tracemalloc.stop()
        assert peak < 1024 * 1024, peak


def test_a_last_line_still_being_written_is_the_next_reads(tmp_path):
    whole = b"".join(line + b"\n" for line in lines(marker(T1), achieved(T3)))
    goal, kept = goal_of(tmp_path, raw=whole[:-1])                   # its line feed is not written yet
    assert goal == active(T1) and kept.end < kept.size
    assert goal_of(tmp_path, raw=whole, before=kept)[0] == Goal("complete", parse_ts(T3))
    assert goal_of(tmp_path / "none", raw=whole.split(b"\n")[0])[0] is None   # no whole line at all


# No tail is trusted: the newest entry may lie far back.

def test_an_entry_far_before_the_tail_that_the_question_reader_takes_is_found(tmp_path, monkeypatch):
    monkeypatch.setattr(claudegoal, "CHUNK", 64 * 1024)
    filler = [prompt("x" * 900) for _ in range(6000)]                # more than 5 MiB after the marker
    path = write(tmp_path / "claude", [marker(T1), *filler])
    assert path.stat().st_size > claudenative.TAIL_BYTES + 1024 * 1024
    assert read_local(str(path), (tmp_path / "claude",), CLAUDE_ID, None).goal == active(T1)


def oracle(raw, line_most):
    """What the entries of `raw` leave, taken one by one from the first: the plain way, which the reader's
    looks backwards and onwards must both agree with."""
    goal, mark = None, None
    for line in raw.split(b"\n")[:-1]:
        if len(line) > line_most:
            continue
        try:
            entry = json.loads(line)
        except ValueError:
            if b'"type":"goal_status"' in line.replace(b" ", b""):
                goal, mark = None, None
            continue
        attachment = entry.get("attachment") if isinstance(entry, dict) else None
        if not isinstance(attachment, dict) or entry.get("type") != "attachment" \
                or attachment.get("type") != "goal_status":
            continue
        try:
            at = parse_ts(entry.get("timestamp"))
        except (TypeError, ValueError):
            at = None
        condition, met = attachment.get("condition"), attachment.get("met")
        if not isinstance(condition, str) or not condition or not isinstance(met, bool):
            goal, mark = None, None
        elif met:
            goal, mark = (None if attachment.get("sentinel") is True else Goal("complete", at)), None
        elif attachment.get("failed") is True:
            goal, mark = Goal("failed", at), None
        elif attachment.get("remoteSourced") is True:
            goal, mark = None, None
        elif goal is None or goal.state != "active" or mark != condition:
            goal, mark = Goal("active", at), condition
    return goal


STORIES = [
    [prompt(), marker(T1), asst(text()), unmet(T2), boundary(T3), marker(T3), prompt("y" * 700), unmet(T4)],
    [marker(T1), achieved(T2), prompt("y" * 300), marker(T3, OTHER_GOAL), asst(text("z" * 500))],
    [prompt("y" * 900), marker(T1), marker(T2, OTHER_GOAL), failed(T3, OTHER_GOAL), prompt()],
    [marker(T1), cleared(T2), prompt("q" * 1200), asst(text())],
    [prompt("y" * 400), asst(text("z" * 400)), prompt()],
    [marker(T1, OTHER_GOAL + "x" * 600), prompt(), unmet(T2), marker(T3), marker(T4, remoteSourced=True)],
    [marker(T1), unmet(T2), marker(T3, OTHER_GOAL), prompt("y" * 200), unmet(T4, OTHER_GOAL)],
    [marker(T1), prompt("y" * 300), asst(text("z" * 200))],
    [prompt("y" * 300), marker(T1), unmet(T2), status(T3, condition=GOAL, met="no"), prompt()],
]


@pytest.mark.parametrize("story", range(len(STORIES)))
def test_a_look_backwards_agrees_with_the_plain_reading_whatever_the_chunk(tmp_path, monkeypatch, story):
    """Every size of chunk from one that holds no line to one that holds the file, so that each line is met
    whole, cut in two, and cut in many; with a bound that makes one of the lines too long to be an entry."""
    raw = b"".join(line + b"\n" for line in lines(*STORIES[story]))
    monkeypatch.setattr(claudegoal, "LINE_MOST", 500)
    monkeypatch.setattr(claudegoal, "_LAST_LINE", 37)
    path = write(tmp_path / "claude", raw=raw)
    want = oracle(raw, 500)
    for chunk in [*range(1, 120), 256, 499, 500, 501, 1000, len(raw) - 1, len(raw), len(raw) + 1]:
        monkeypatch.setattr(claudegoal, "CHUNK", chunk)
        assert read_local(str(path), (tmp_path / "claude",), CLAUDE_ID, None).goal == want, chunk


@pytest.mark.parametrize("story", range(len(STORIES)))
def test_a_read_of_what_is_new_agrees_with_a_first_read_of_the_whole_wherever_the_first_ended(
        tmp_path, monkeypatch, story):
    entries = lines(*STORIES[story])
    monkeypatch.setattr(claudegoal, "LINE_MOST", 500)
    for chunk in (7, 64, 333, 1 << 20):
        monkeypatch.setattr(claudegoal, "CHUNK", chunk)
        for cut in range(len(entries) + 1):
            root = tmp_path / f"{chunk}-{cut}"
            first = b"".join(line + b"\n" for line in entries[:cut])
            _, kept = goal_of(root, raw=first)
            whole = first + b"".join(line + b"\n" for line in entries[cut:])
            goal, _ = goal_of(root, raw=whole, before=kept)
            assert goal == oracle(whole, 500), (chunk, cut)


# After the first read: only what is new, and what stood stands.

def reads_of(monkeypatch):
    """Count the bytes that the reader reads of any file from now on."""
    read, real = [], claudegoal.read

    class Counted:
        def __init__(self, file):
            self._file = file

        def read(self, size=-1):
            data = self._file.read(size)
            read.append(len(data))
            return data

        def __getattr__(self, name):
            return getattr(self._file, name)
    monkeypatch.setattr(claudegoal, "read", lambda file, identity, before: real(Counted(file), identity, before))
    return read


def test_a_later_read_takes_only_what_is_new(tmp_path, monkeypatch):
    filler = [prompt("x" * 900) for _ in range(300)]
    path = write(tmp_path / "claude", [marker(T1), *filler])
    root = (tmp_path / "claude",)
    kept = read_local(str(path), root, CLAUDE_ID, None)
    assert kept.goal == active(T1) and kept.end == kept.size == path.stat().st_size
    read = reads_of(monkeypatch)
    added = b"".join(line + b"\n" for line in lines(prompt(), unmet(T3), asst(text())))
    with path.open("ab") as file:
        file.write(added)
    later = read_local(str(path), root, CLAUDE_ID, kept)
    assert later.goal == active(T1) and later.end == kept.end + len(added)   # since its marker, which it kept
    assert sum(read) <= len(added) + claudegoal._LAST_LINE           # what is new, and the look for its last line


def test_a_file_as_it_was_is_not_opened_again(tmp_path, monkeypatch):
    path = write(tmp_path / "claude", [marker(T1), prompt()])
    root = (tmp_path / "claude",)
    kept = read_local(str(path), root, CLAUDE_ID, None)
    monkeypatch.setattr(claudenative, "opened", lambda *args: pytest.fail("the file is as it was read"))
    assert read_local(str(path), root, CLAUDE_ID, kept) is kept


def test_the_state_stands_through_reads_that_tell_nothing_of_a_goal(tmp_path):
    path = write(tmp_path / "claude", [marker(T1), unmet(T2)])
    root = (tmp_path / "claude",)
    kept = read_local(str(path), root, CLAUDE_ID, None)
    for _ in range(3):                                               # the session goes on, and says nothing of it
        with path.open("ab") as file:
            file.write(b"".join(line + b"\n" for line in lines(prompt("x" * 2000), asst(text()))))
        kept = read_local(str(path), root, CLAUDE_ID, kept)
        assert kept.goal == active(T1)
    with path.open("ab") as file:
        file.write(lines(achieved(T4))[0] + b"\n")
    assert read_local(str(path), root, CLAUDE_ID, kept).goal == Goal("complete", parse_ts(T4))


def test_another_file_is_read_as_a_first_and_what_stood_is_forgotten(tmp_path):
    root = (tmp_path / "claude",)
    path = write(tmp_path / "claude", [marker(T1), unmet(T2)])
    kept = read_local(str(path), root, CLAUDE_ID, None)
    path.unlink()
    path = write(tmp_path / "claude", [prompt("x" * 4000), asst(text())])   # another file, and longer
    assert path.stat().st_size > kept.end
    again = read_local(str(path), root, CLAUDE_ID, kept)
    assert again.goal is None and again.file != kept.file


def test_another_file_of_the_very_size_is_read_as_a_first_too(tmp_path):
    root = (tmp_path / "claude",)
    path = write(tmp_path / "claude", [marker(T1), prompt()])
    kept = read_local(str(path), root, CLAUDE_ID, None)
    other = write(tmp_path / "claude", [marker(T3), prompt()], name="being-written")
    assert other.stat().st_size == kept.size and other.stat().st_ino != kept.file[1]
    other.replace(path)                                              # in the first one's place
    again = read_local(str(path), root, CLAUDE_ID, kept)
    assert again.goal == active(T3) and again.file != kept.file


def test_a_file_shorter_than_what_was_read_of_it_is_read_as_a_first(tmp_path):
    root = (tmp_path / "claude",)
    path = write(tmp_path / "claude", [marker(T1), unmet(T2), prompt("x" * 4000)])
    kept = read_local(str(path), root, CLAUDE_ID, None)
    with path.open("r+b") as file:                                   # the same file, written over
        file.truncate(0)
        file.write(lines(marker(T3, OTHER_GOAL))[0] + b"\n")
    again = read_local(str(path), root, CLAUDE_ID, kept)
    assert again.goal == active(T3) and again.file == kept.file


def test_a_transcript_that_cannot_be_read_now_leaves_what_stood(tmp_path):
    root = (tmp_path / "claude",)
    path = write(tmp_path / "claude", [marker(T1)])
    kept = read_local(str(path), root, CLAUDE_ID, None)
    path.unlink()
    assert read_local(str(path), root, CLAUDE_ID, kept) is kept      # not found: nothing new is known
    assert read_local(str(path), root, CLAUDE_ID, None) is None
    target = write(tmp_path / "elsewhere", [achieved(T3)])
    path.symlink_to(target)                                          # and no link is followed to another file
    assert read_local(str(path), root, CLAUDE_ID, kept) is kept
    assert read_local(str(tmp_path / "elsewhere" / "x.jsonl"), root, CLAUDE_ID, kept) is kept   # nor a path outside


def test_a_transcript_of_another_users_is_not_read(tmp_path, monkeypatch):
    root = (tmp_path / "claude",)
    path = write(tmp_path / "claude", [marker(T1)])
    kept = read_local(str(path), root, CLAUDE_ID, None)
    with path.open("ab") as file:
        file.write(lines(achieved(T3))[0] + b"\n")
    monkeypatch.setattr(claudenative.os, "getuid", lambda: os.stat(path).st_uid + 1)
    assert read_local(str(path), root, CLAUDE_ID, kept) is kept and read_local(str(path), root, CLAUDE_ID, None) is None
    assert claudenative.read_local(str(path), root, CLAUDE_ID)[0].state == "unknown"   # nor for its question
    assert claudenative.opened(path, os.stat(path)) == claudenative.unknown("file-changed")   # by the open itself


# The session's words are kept nowhere.

def test_nothing_that_is_kept_or_served_holds_a_word_of_the_condition_or_the_reason(tmp_path):
    for entries in ([marker(T1), unmet(T2)], [marker(T1), achieved(T3)], [marker(T1), failed(T3)]):
        goal, kept = goal_of(tmp_path, *entries)
        said = repr(kept) + repr(dataclasses.asdict(kept)) + json.dumps(goal.served(ts))
        for words in (GOAL, WHY, "all of them pass now", "the fixture has no suite", "fixture", "suite"):
            assert words not in said
    _, kept = goal_of(tmp_path, marker(T1))
    assert kept.mark == hashlib.sha256(GOAL.encode()).digest()       # the goal is told by a hash of it alone
    assert {field.name for field in dataclasses.fields(Kept)} == {"file", "size", "end", "goal", "mark"}
    assert goal_of(tmp_path, marker(T1))[0].goal_id == ""


# The reader: hera's Claude sessions, by the catalog's listing.

def test_the_reader_gives_a_listed_claude_sessions_goal_beside_the_pi_sessions(tmp_path, monkeypatch):
    path = write(tmp_path / "claude", [prompt(), marker(T1), asst(text())])
    plain = write(tmp_path / "claude", [prompt(), asst(text())], name=f"{NO_GOAL}.jsonl")
    no_goal = dataclasses.replace(claude(plain, "7a8b9c0d-1794001200"), claude_session_id=NO_GOAL)
    ctx, reader = reader_of([claude(path), pi(OTHER), no_goal], tmp_path)
    assert reader.goals() == {}
    read, real = [], claudegoal.read_local
    monkeypatch.setattr(claudegoal, "read_local", lambda *args: read.append(args[2]) or real(*args))
    run(reader.refresh_local())
    assert reader.goals() == {SID: active(T1)}                       # and no entry for a session that has none
    assert read == [CLAUDE_ID, NO_GOAL]                              # the Claude sessions, and no Pi session
    assert reader.goals()[SID].served(ts) == {"state": "active", "since": T1, "wait": None}
    blocked = Goal("blocked", None, "goal-1")
    reader._goals[OTHER] = blocked                                   # as a Pi session's record leaves one
    assert reader.goals() == {SID: active(T1), OTHER: blocked}


def test_the_reader_reads_a_goal_again_only_when_the_transcript_grew(tmp_path, monkeypatch):
    path = write(tmp_path / "claude", [prompt(), marker(T1)])
    ctx, reader = reader_of([claude(path)], tmp_path)
    run(reader.refresh_local())
    read = reads_of(monkeypatch)
    for dt in (10, 20, 30):
        ctx.clock.t = T0 + dt
        run(reader.refresh_local())
    assert read == [] and reader.goals() == {SID: active(T1)}
    with path.open("ab") as file:
        file.write(lines(achieved(T3))[0] + b"\n")
    run(reader.refresh_local())
    assert reader.goals() == {SID: Goal("complete", parse_ts(T3))} and read != []


def test_the_reader_forgets_the_goal_of_a_session_that_is_listed_no_more(tmp_path):
    path = write(tmp_path / "claude", [marker(T1)])
    ctx, reader = reader_of([claude(path)], tmp_path)
    run(reader.refresh_local())
    assert SID in reader.goals()
    ctx.catalog.listed.clear()
    run(reader.refresh_local())
    assert reader.goals() == {}


def test_the_reader_forgets_a_goal_when_the_listing_names_another_claude_session(tmp_path):
    """`/clear`, or a resume of another conversation: the session's transcript is another file, and what stood
    was the other's word, at once, whether or not the new file is there yet."""
    path = write(tmp_path / "claude", [marker(T1)])
    ctx, reader = reader_of([claude(path)], tmp_path)
    run(reader.refresh_local())
    assert reader.goals() == {SID: active(T1)}
    other = "9f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f"
    ctx.catalog.listed[SID] = dataclasses.replace(claude(None), claude_session_id=other)
    run(reader.refresh_local())
    assert reader.goals() == {}                                      # its transcript is not written yet
    write(tmp_path / "claude", [prompt(), marker(T3, OTHER_GOAL)], name=f"{other}.jsonl")
    ctx.clock.t = T0 + 10
    run(reader.refresh_local())
    assert reader.goals() == {SID: active(T3)}


def test_a_goal_read_that_fails_costs_the_round_nothing_and_leaves_what_stood(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    path = write(tmp_path / "claude", [prompt(), marker(T1)])
    ctx, reader = reader_of([claude(path)], tmp_path)
    run(reader.refresh_local())

    def broken(*args):
        raise RuntimeError(GOAL)                                     # whatever it says is not logged
    monkeypatch.setattr(claudegoal, "read_local", broken)
    with path.open("ab") as file:
        file.write(lines(prompt())[0] + b"\n")
    run(reader.refresh_local())
    assert reader.goals() == {SID: active(T1)} and reader.readings()[SID][0].state == "none"
    logged = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert [(line["event"], line["session"], line["error"]) for line in logged] == [
        ("pinative.claude_goal_failed", SID, "runtimeerror")]
    assert GOAL not in caplog.text


def test_a_remotes_claude_session_has_no_goal_read(tmp_path):
    """Its host's one command carries a tail, which is not trusted for this (CC-154): left out for now."""
    path = write(tmp_path / "claude", [marker(T1)])
    remote = claude(path, host="clio")
    hosts = {"hera": HostState(True, 0.0, T0), "clio": HostState(True, 0.0, T0)}
    ctx, reader = reader_of([remote], tmp_path, replies={}, hosts=hosts)
    assert [session.id for session in reader._listed()["clio"]] == [SID]
    run(reader.refresh_local())
    assert reader.goals() == {}
