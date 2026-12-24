"""Pi's own record of an open question (the contracts' C8.13): the pending `ask_user` call of a Pi session, read from
the session's file and never from its screen. The files here are made from Pi's session format and pi-ask-user's
schema; no test reads a real session's."""
import dataclasses
import hashlib
import json
import logging
import os
import shutil
import sys
import types
from pathlib import Path

import pytest

from agent_inbox.clock import FakeClock
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import Catalog, HostState, parse_session
from agent_inbox.readers.pinative import (LINE_MOST, REMOTE_SCRIPT, TAIL_BYTES, Asked, PiNative, Reading, call_key,
                                          judge, read_local, remote_argv, remote_readings, tail_lines)
from agent_inbox.readers.run import RunResult, run_json
from tests.helpers import fake_runner, make_ctx, run
from tests.helpers import events as logged

FIX = Path(__file__).parent / "fixtures"
SID = "1a2b3c4d-1794000600"  # an agent-deck session id
OTHER = "2b3c4d5e-1794000700"
PI_UUID = "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a"
T0 = 1794090010.0
AT = "2026-11-30T02:10:00.000Z"
BASE = parse_session(json.loads((FIX / "catalog_list.json").read_text())[0], "hera", None)


def header(uuid=PI_UUID):
    return {"type": "session", "version": 3, "id": uuid, "timestamp": "2026-11-30T02:00:00.000Z", "cwd": "/work"}


def entry(message, at=AT, **more):
    return {"type": "message", "id": os.urandom(4).hex(), "parentId": None, "timestamp": at, "message": message,
            **more}


def ask(call_id="call_1", **arguments):
    arguments = arguments or {"question": "Which store?", "context": "Two would do.",
                              "options": [{"title": "SQLite", "description": "One file."}, {"title": "Postgres"}]}
    return {"type": "toolCall", "id": call_id, "name": "ask_user", "arguments": arguments}


def assistant(*blocks, stop="toolUse", at=AT):
    return entry({"role": "assistant", "content": [{"type": "text", "text": "Let me ask."}, *blocks],
                  "stopReason": stop, "model": "m", "provider": "p"}, at)


def result(call_id="call_1", *, cancelled=False):
    details = {"question": "Which store?", "options": [], "response": None if cancelled else {"kind": "selection"},
               "cancelled": cancelled}
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": "ask_user",
                  "content": [{"type": "text", "text": "User cancelled" if cancelled else "SQLite"}],
                  "details": details, "isError": False})


def user(text="Go on."):
    return entry({"role": "user", "content": text})


def custom(kind="custom"):
    return {"type": kind, "id": os.urandom(4).hex(), "parentId": None, "timestamp": AT, "customType": "ext",
            "data": {"n": 1}}


def lines(*entries):
    return [json.dumps(one).encode() for one in entries]


def judged(*entries, whole=True):
    return judge(lines(*entries), whole=whole)


# The reading of a file's lines.

def test_the_pending_call_is_found_with_its_question_its_context_and_its_options_in_order():
    reading = judged(header(), user("Pick a store."), assistant(ask()))
    assert reading.state == "pending"
    assert reading.asked == Asked("call_1", 1796004600.0, "Which store?", "Two would do.",
                                  (("SQLite", "One file."), ("Postgres", None)))


def test_an_option_may_be_a_plain_title_and_one_in_no_form_is_left_out():
    options = ["Yes", {"title": "No", "description": 7}, {"description": "no title"}, 3.5, "  ", {"title": ""}]
    asked = judged(assistant(ask(question="Go?", options=options, allowMultiple=True))).asked
    assert asked.options == (("Yes", None), ("No", None)) and asked.context is None


def test_a_call_that_asks_several_questions_gives_each_with_its_own_options():
    batch = [{"question": "Which store?", "context": "Two would do.", "options": ["SQLite", "Postgres"]},
             {"question": "Ship today?", "allowMultiple": True}, {"context": "no question"}, "nothing",
             {"question": " "}, {"question": 4}]
    asked = judged(assistant(ask(questions=batch))).asked
    assert asked.question is None and asked.options == ()
    assert asked.batch == (("Which store?", "Two would do.", (("SQLite", None), ("Postgres", None))),
                           ("Ship today?", None, ()))


def test_arguments_of_another_type_read_as_absent_and_the_others_are_not_read():
    asked = judged(assistant(ask(question=3, context=["x"], options="a", allowMultiple="yes", questions={},
                                 displayMode="inline", timeout=5, allowFreeform="no", allowComment=True))).asked
    assert asked == Asked("call_1", 1796004600.0, None, None, ())
    assert judged(assistant({"type": "toolCall", "id": "c", "name": "ask_user", "arguments": "x"})).asked == Asked(
        "c", 1796004600.0, None, None, ())


def test_an_answered_call_and_a_cancelled_one_are_pending_no_more():
    assert judged(header(), assistant(ask()), result()) == pinative.NONE
    assert judged(header(), assistant(ask()), result(cancelled=True)) == pinative.NONE
    assert judged(header(), assistant(ask()), result("call_2")).state == "pending"  # another call's result


def test_a_newer_assistant_turn_after_the_result_leaves_nothing_pending_unless_it_asks_again():
    assert judged(assistant(ask()), result(), assistant(stop="stop")) == pinative.NONE
    again = judged(assistant(ask()), result(), assistant(ask("call_2", question="And then?")))
    assert again.state == "pending" and again.asked.call_id == "call_2" and again.asked.question == "And then?"


def test_custom_entries_and_other_entries_after_a_pending_call_do_not_end_it():
    others = [custom(), custom("custom_message"), {"type": "model_change", "id": "x", "provider": "p"},
              {"type": "label", "id": "y", "label": "here"}, entry({"role": "system", "content": "note"}),
              entry({"role": "bashExecution", "command": "ls"})]
    assert judged(assistant(ask()), *others).state == "pending"


def test_the_session_going_on_ends_a_call_that_no_result_names():
    assert judged(assistant(ask()), user()) == pinative.NONE
    assert judged(assistant(ask()), assistant(stop="stop")) == pinative.NONE


@pytest.mark.parametrize("stop", ["stop", "error", "aborted", "length", None])
def test_a_call_of_a_turn_that_did_not_end_to_use_its_tools_is_not_pending(stop):
    assert judged(assistant(ask(), stop=stop)) == pinative.NONE


def test_only_ask_user_calls_count_and_the_first_unanswered_one_of_the_turn_is_given():
    bash = {"type": "toolCall", "id": "call_0", "name": "bash", "arguments": {"command": "ls"}}
    assert judged(assistant(bash)) == pinative.NONE
    two = assistant(bash, ask("call_1"), ask("call_2", question="Second?"))
    behind = judged(two)                      # Pi runs them in turn: the first has not begun while `ls` runs
    assert behind == pinative.NONE and [call_id for call_id, _, _ in behind.waiting] == ["call_0"]
    assert judged(two, result("call_0")).asked.call_id == "call_1"
    assert judged(two, result("call_0"), result("call_1")).asked.call_id == "call_2"
    assert judged(two, result("call_0"), result("call_1"), result("call_2")) == pinative.NONE
    nameless = {"type": "toolCall", "id": "", "name": "ask_user", "arguments": {}}
    assert judged(assistant(nameless, {"type": "toolCall", "name": "ask_user"}, "text", None)) == pinative.NONE


def test_a_time_that_cannot_be_read_gives_none():
    assert judged(assistant(ask(), at="yesterday")).asked.asked_at is None
    assert judged(assistant(ask(), at=1796004600)).asked.asked_at is None


def test_a_tail_proves_nothing_until_it_shows_an_assistants_or_a_users_message():
    assert judged(custom(), whole=False) == Reading("unknown", None, "no-message")
    assert judged(result(), whole=False).state == "unknown"  # the call it answers, or others, may stand before it
    assert judged(whole=False).state == "unknown"
    assert judged(custom(), assistant(ask()), whole=False).state == "pending"
    assert judged(custom(), user(), whole=False) == pinative.NONE
    assert judged(header(), whole=True) == pinative.NONE  # a whole file with no message asks nothing


def test_an_over_long_line_and_a_malformed_one_hold_something_unknown_until_the_next_turn():
    # A long line that says nothing of what it is, too: one that begins as a `message` is read (CC-157, `tests.test_pi_far`)
    long_line = b'{"id": "a1", "content": "' + b"x" * LINE_MOST + b'"}'
    for bad in (long_line, b"{not json", b"[1, 2]", b"7", b'{"type": "message"}', b"\xff\xfe"):
        after = judge([*lines(assistant(ask())), bad], whole=True)
        assert after == Reading("unknown", None, "bad-line"), bad[:20]
        before = judge([bad, *lines(assistant(ask()))], whole=True)
        assert before.state == "pending", bad[:20]
        assert judge([*lines(assistant(ask())), bad, *lines(user())], whole=True) == pinative.NONE


def test_the_lines_of_a_tail_lose_a_cut_first_line_and_a_last_one_not_yet_whole():
    assert tail_lines(b'cut"}\n{"a": 1}\n\n{"b": 2}\n{"c"', whole=False) == [b'{"a": 1}', b'{"b": 2}']
    assert tail_lines(b'{"a": 1}\n{"b": 2}\n', whole=True) == [b'{"a": 1}', b'{"b": 2}']
    assert tail_lines(b"", whole=True) == [] and tail_lines(b"no end", whole=False) == []


# A session of this host.

def write(root, session_id=SID, name=f"2026-11-30T02-00-00-000Z_{PI_UUID}.jsonl", entries=(), *, raw=None,
          mtime=None):
    directory = root / session_id
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / name
    path.write_bytes(b"".join(line + b"\n" for line in lines(*entries)) if raw is None else raw)
    if mtime is not None:
        os.utime(path, (mtime, mtime))
    return path


def local(root, session_id=SID):
    return read_local((root,), session_id)[0]


def test_a_local_sessions_pending_call_is_read_from_its_file(tmp_path):
    path = write(tmp_path, entries=[header(), user(), assistant(ask())])
    reading, identity = read_local((tmp_path,), SID)
    assert reading.state == "pending" and reading.asked.question == "Which store?"
    listed = path.stat()
    assert identity == (listed.st_dev, listed.st_ino, listed.st_size, listed.st_mtime_ns)
    assert pinative.file_identity((tmp_path,), SID) == identity
    write(tmp_path, entries=[header(), user(), assistant(ask()), result()])
    assert local(tmp_path) == pinative.NONE


def test_a_tail_that_begins_mid_line_is_read_from_its_first_whole_line(tmp_path):
    filler = [entry({"role": "toolResult", "toolCallId": f"old_{n}", "content": "x" * 4000}) for n in range(80)]
    path = write(tmp_path, entries=[header(), assistant(ask("old")), *filler, user(), assistant(ask("call_9"))])
    assert path.stat().st_size > TAIL_BYTES
    with path.open("rb") as file:  # the tail does begin inside a line
        file.seek(path.stat().st_size - TAIL_BYTES - 1)
        assert file.read(1) != b"\n"
    assert local(tmp_path).asked.call_id == "call_9"
    # A tail that holds no turn's message proves nothing, whatever stands before it.
    write(tmp_path, entries=[header(), assistant(ask("old")), *filler])
    assert read_local((tmp_path,), SID, far=False)[0] == Reading("unknown", None, "no-message")
    assert local(tmp_path).asked.call_id == "old"                   # so it is read from further back (CC-157)


def test_a_line_still_being_written_is_not_read(tmp_path):
    whole = b"".join(line + b"\n" for line in lines(header(), assistant(ask())))
    write(tmp_path, raw=whole + lines(result())[0][:40])
    assert local(tmp_path).state == "pending"
    write(tmp_path, raw=whole + lines(result())[0])  # whole but for its line feed
    assert local(tmp_path).state == "pending"
    write(tmp_path, raw=whole + lines(result())[0] + b"\n")
    assert local(tmp_path) == pinative.NONE


def test_an_over_long_line_and_a_malformed_one_in_a_file_prove_nothing(tmp_path):
    start = b"".join(line + b"\n" for line in lines(header(), assistant(ask())))
    write(tmp_path, raw=start + b"{" + b"x" * LINE_MOST + b"\n")
    assert local(tmp_path) == Reading("unknown", None, "bad-line")
    write(tmp_path, raw=start + b"not json\n")
    assert local(tmp_path) == Reading("unknown", None, "bad-line")
    write(tmp_path, raw=start + b"not json\n" + lines(custom())[0] + b"\n")
    assert local(tmp_path).state == "unknown"


def test_a_missing_directory_an_empty_one_and_a_file_with_no_header_prove_nothing(tmp_path):
    assert local(tmp_path) == Reading("unknown", None, "no-directory")
    (tmp_path / SID).mkdir()
    assert local(tmp_path) == Reading("unknown", None, "no-file")
    (tmp_path / SID / "notes.txt").write_text("x")
    (tmp_path / SID / "sub.jsonl").mkdir()
    assert local(tmp_path) == Reading("unknown", None, "no-file")
    write(tmp_path, entries=[assistant(ask())])
    assert local(tmp_path) == Reading("unknown", None, "no-header")
    write(tmp_path, entries=[{"type": "other"}, assistant(ask())])
    assert local(tmp_path) == Reading("unknown", None, "no-header")
    write(tmp_path, raw=b"")
    assert local(tmp_path) == Reading("unknown", None, "no-header")
    assert read_local((tmp_path,), "../" + SID) == (Reading("unknown", None, "not-a-session-id"), None)
    assert pinative.file_identity((tmp_path,), "../" + SID) is None


def test_a_symbolic_link_in_place_of_the_directory_or_of_the_file_is_never_followed(tmp_path):
    real = tmp_path / "elsewhere"
    path = write(real, entries=[header(), assistant(ask())])
    root = tmp_path / "root"
    root.mkdir()
    (root / SID).symlink_to(real / SID, target_is_directory=True)
    assert local(root) == Reading("unknown", None, "directory-not-owned")
    (root / SID).unlink()
    (root / SID).mkdir()
    (root / SID / path.name).symlink_to(path)
    assert local(root) == Reading("unknown", None, "no-file")
    # A regular file beside the link is read, and the link is passed over, however new what it names.
    write(root, name="2026-11-29T00-00-00-000Z_old.jsonl", entries=[header(), assistant(ask("mine"))], mtime=T0)
    assert local(root).asked.call_id == "mine"
    # A file that became a link after it was listed is not opened.
    listed = pinative.newest_file((root,), SID)
    listed[0].unlink()
    listed[0].symlink_to(path)
    assert pinative.read_file(*listed) == Reading("unknown", None, "file-unreadable")


def test_a_file_that_is_another_than_the_one_listed_is_not_read(tmp_path):
    path = write(tmp_path, entries=[header(), assistant(ask())])
    listed = pinative.newest_file((tmp_path,), SID)
    path.unlink()
    write(tmp_path, name="swap.jsonl", entries=[header(), assistant(ask())])
    (tmp_path / SID / "swap.jsonl").rename(path)
    assert pinative.read_file(*listed) == Reading("unknown", None, "file-changed")


def test_of_two_session_files_the_newest_by_its_modification_time_wins_and_then_the_later_name(tmp_path):
    write(tmp_path, name="2026-11-30T03-00-00-000Z_b.jsonl", entries=[header(), assistant(ask("named-later"))],
          mtime=T0)
    write(tmp_path, name="2026-11-29T01-00-00-000Z_a.jsonl", entries=[header(), assistant(ask("written-later"))],
          mtime=T0 + 60)
    assert local(tmp_path).asked.call_id == "written-later"
    os.utime(tmp_path / SID / "2026-11-29T01-00-00-000Z_a.jsonl", (T0, T0))
    assert local(tmp_path).asked.call_id == "named-later"


def test_pis_other_directory_is_looked_in_too_and_the_newest_file_of_both_wins(tmp_path):
    # As the director's reader looks: `~/.config/pi/agent-deck/<id>/` and `~/.pi/agent-deck/<id>/`.
    config, legacy = tmp_path / "config", tmp_path / "legacy"
    roots = (config, legacy)
    assert read_local(roots, SID)[0] == Reading("unknown", None, "no-directory")
    write(legacy, name="2026-11-30T03-00-00-000Z_b.jsonl", entries=[header(), assistant(ask("in-legacy"))], mtime=T0)
    assert read_local(roots, SID)[0].asked.call_id == "in-legacy"       # the one directory that there is
    (config / SID).mkdir(parents=True)
    assert read_local(roots, SID)[0].asked.call_id == "in-legacy"       # an empty one beside it changes nothing
    write(config, name="2026-11-29T01-00-00-000Z_a.jsonl", entries=[header(), assistant(ask("in-config"))],
          mtime=T0 + 60)
    reading, identity = read_local(roots, SID)
    assert reading.asked.call_id == "in-config"                          # the newer file, wherever it is
    assert identity == pinative.file_identity(roots, SID)
    os.utime(legacy / SID / "2026-11-30T03-00-00-000Z_b.jsonl", (T0 + 120, T0 + 120))
    assert read_local(roots, SID)[0].asked.call_id == "in-legacy"
    assert read_local(roots, SID)[1] != identity
    os.utime(config / SID / "2026-11-29T01-00-00-000Z_a.jsonl", (T0 + 120, T0 + 120))
    assert read_local(roots, SID)[0].asked.call_id == "in-legacy"       # at one time, the name that sorts last


def test_a_directory_that_is_no_owned_directory_proves_nothing_whatever_the_other_holds(tmp_path):
    config, legacy, real = tmp_path / "config", tmp_path / "legacy", tmp_path / "elsewhere"
    write(config, entries=[header(), assistant(ask())])
    write(real, entries=[header(), assistant(ask("linked"))])
    legacy.mkdir()
    (legacy / SID).symlink_to(real / SID, target_is_directory=True)
    for roots in ((config, legacy), (legacy, config)):
        assert read_local(roots, SID) == (Reading("unknown", None, "directory-not-owned"), None)
        assert pinative.file_identity(roots, SID) is None
    (legacy / SID).unlink()
    (legacy / SID).write_text("a file where the directory would be")
    assert read_local((config, legacy), SID)[0] == Reading("unknown", None, "directory-not-owned")
    (legacy / SID).unlink()
    assert read_local((config, legacy), SID)[0].state == "pending"
    (legacy / SID).mkdir()
    (config / SID / f"2026-11-30T02-00-00-000Z_{PI_UUID}.jsonl").unlink()
    assert read_local((config, legacy), SID)[0] == Reading("unknown", None, "no-file")   # two directories, no file


def test_the_roots_are_pis_two_directories_in_production_and_one_of_the_state_directorys_in_development(tmp_path):
    prod = types.SimpleNamespace(env="prod", state_dir=tmp_path)
    assert pinative.roots_of(prod) == (Path.home() / ".config/pi/agent-deck", Path.home() / ".pi/agent-deck")
    dev = types.SimpleNamespace(env="dev", state_dir=tmp_path)
    assert pinative.roots_of(dev) == (tmp_path / "fleet" / "pi" / "agent-deck",)


def test_a_directory_of_more_entries_than_are_looked_at_proves_nothing(tmp_path, monkeypatch):
    write(tmp_path, entries=[header(), assistant(ask())])
    for n in range(3):
        (tmp_path / SID / f"note-{n}.txt").write_text("x")
    monkeypatch.setattr(pinative, "FILES_MOST", 3)
    assert local(tmp_path) == Reading("unknown", None, "directory-too-large")


def test_a_call_is_keyed_by_its_session_and_its_own_id():
    key = call_key(SID, "call_1")
    assert key == hashlib.sha256(f"pi-ask-user\0{SID}\0call_1".encode()).hexdigest()
    assert len({key, call_key(SID, "call_2"), call_key(OTHER, "call_1")}) == 3


# A session of another host.

def test_the_remote_command_is_ssh_to_the_destination_with_the_script_on_standard_input():
    argv = remote_argv("builder@clio", {SID: None, OTHER: 4096})
    assert argv == [pinative.SSH, "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "builder@clio",
                    "sh", "-s", "--", SID, f"{OTHER}:4096"]
    assert remote_argv("clio.lan", {SID: None})[6] == "clio.lan"


def test_on_macos_the_ssh_is_the_systems_own_and_never_one_found_on_the_path(monkeypatch):
    # Local Network privacy there refuses fresh LAN dials from a Nix-built ssh, and Apple's own is exempt: the
    # director's monitor_sessions.py has the same line for the same reason.
    assert pinative.ssh_program("darwin") == "/usr/bin/ssh" and pinative.ssh_program("linux") == "ssh"
    assert pinative.SSH == pinative.ssh_program(sys.platform)
    monkeypatch.setattr(pinative, "SSH", pinative.ssh_program("darwin"))
    assert remote_argv("builder@clio", {SID: None})[0] == "/usr/bin/ssh"
    if sys.platform == "darwin":
        assert pinative.SSH == "/usr/bin/ssh"


@pytest.mark.parametrize("destination", ["-oProxyCommand=x", "", "a b", "user@", "@host", "host;rm", "user@-host",
                                         "a@b@c", "$(x)"])
def test_no_command_is_made_of_a_destination_or_a_session_id_out_of_its_form(destination):
    assert remote_argv(destination, {SID: None}) is None
    assert remote_argv("clio", {"x; rm -rf /": None}) is None


def answered(data, code=0, timed_out=False):
    raw = b"" if data is None else json.dumps(data).encode()
    return RunResult(code, data, len(raw), hashlib.sha256(raw).hexdigest(), timed_out)


def part(*entries, size=100, name="f.jsonl", head=None):
    return {"file": [name, ""], "state": "read", "size": size,
            "head": [json.dumps(header() if head is None else head), ""],
            "tail": [*(json.dumps(one) for one in entries), ""]}


def test_a_remote_document_gives_each_sessions_reading():
    found = remote_readings(answered({SID: part(header(), assistant(ask())), OTHER: part(header(), assistant(ask()),
                                                                                         result(), size=7)}),
                            {SID: None, OTHER: None}, {})
    assert found[SID][:2] == ("f.jsonl", 100) and found[SID][2].state == "pending"
    assert found[OTHER] == ("f.jsonl", 7, pinative.NONE)


@pytest.mark.parametrize("result_,cause", [
    (RunResult(None, None, 0, "", True), "remote-timeout"),   # the command timed out
    (answered(None, code=255), "remote-failed"),               # ssh could not connect
    (answered({SID: part(header(), assistant(ask()))}, code=1), "remote-failed"),  # an exit other than 0
    (answered(None), "remote-failed"),                         # what it printed is no JSON
    (answered([1, 2]), "remote-failed"),                       # nor an object
    (RunResult(None, None, 0, "", False), "remote-failed"),    # ssh could not be started
    (answered({}), "remote-form"),                             # the session is not in it
    (answered({SID: "pending"}), "remote-form"),
    (answered({SID: {"state": "read"}}), "remote-form"),
    (answered({SID: {**part(header()), "state": "other"}}), "remote-form"),
    (answered({SID: {**part(header()), "size": "100"}}), "remote-form"),
    (answered({SID: {**part(header()), "size": True}}), "remote-form"),
    (answered({SID: {**part(header()), "tail": ["{}"]}}), "remote-form"),     # a list that its end does not close
    (answered({SID: {**part(header()), "tail": [1, ""]}}), "remote-form"),
    (answered({SID: {**part(header()), "file": ["a", "b", ""]}}), "remote-form"),
    (answered({SID: {**part(header()), "head": [""]}}), "no-header"),
    (answered({SID: part(header(), head={"type": "other"})}), "no-header"),
    (answered({SID: {"state": "missing"}}), "no-directory"),
    (answered({SID: {"state": "empty"}}), "no-file"),
])
def test_a_remote_read_that_times_out_fails_or_is_out_of_its_form_proves_nothing(result_, cause):
    found = remote_readings(result_, {SID: None}, {})
    assert found[SID][2] == Reading("unknown", None, cause)
    assert found[SID][0] is None or cause == "no-header"


def test_an_unchanged_remote_file_keeps_its_reading_only_where_it_is_the_file_that_was_read():
    kept = {SID: ("f.jsonl", 100, judged(assistant(ask())))}
    same = {SID: {"file": ["f.jsonl", ""], "state": "unchanged", "size": 100}}
    assert remote_readings(answered(same), {SID: 100}, kept)[SID] == ("f.jsonl", 100, kept[SID][2])
    assert remote_readings(answered(same), {SID: 100}, {})[SID][2].state == "unknown"
    other = {SID: {"file": ["g.jsonl", ""], "state": "unchanged", "size": 100}}
    assert remote_readings(answered(other), {SID: 100}, kept)[SID] == (None, None, Reading("unknown", None,
                                                                                           "remote-form"))


def test_a_remote_tail_is_a_tail_only_where_the_file_is_longer_than_it():
    custom_only = part(custom(), size=TAIL_BYTES)
    assert remote_readings(answered({SID: custom_only}), {SID: None}, {})[SID][2] == pinative.NONE
    custom_only = part(custom(), size=TAIL_BYTES + 1)
    assert remote_readings(answered({SID: custom_only}), {SID: None}, {})[SID][2].state == "unknown"


SHELLS = [shell for shell in ("/bin/sh", "/bin/dash", "/bin/bash") if Path(shell).exists()]


def script(shell, home, *words):
    """The remote script run here by `shell`, its HOME `home`: what the far side's `sh -s -- <words>` would print."""
    return run(run_json([shell, "-s", "--", *words], stdin=REMOTE_SCRIPT, timeout=30,
                        env={"HOME": str(home), "PATH": "/usr/bin:/bin"}))


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_prints_each_sessions_tail_as_one_json_document_and_writes_nothing(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    question = 'Use "quotes", a back\\slash, a tab\there and caf\u00e9 \u2192 ok?'
    write(root, entries=[header(), user(), assistant(ask(question=question, options=["a", "b"]))])
    write(root, OTHER, entries=[header(), assistant(ask()), result()])
    before = sorted(str(path) for path in tmp_path.rglob("*"))
    got = script(shell, tmp_path, SID, OTHER, "3c4d5e6f-1794000800")
    assert got.code == 0 and not got.timed_out and isinstance(got.data, dict)
    assert sorted(str(path) for path in tmp_path.rglob("*")) == before
    found = remote_readings(got, {SID: None, OTHER: None, "3c4d5e6f-1794000800": None}, {})
    name, size, reading = found[SID]
    assert name == f"2026-11-30T02-00-00-000Z_{PI_UUID}.jsonl" and size == (root / SID / name).stat().st_size
    assert reading.state == "pending" and reading.asked.question == question
    assert reading.asked.options == (("a", None), ("b", None))
    assert found[OTHER][2] == pinative.NONE
    assert found["3c4d5e6f-1794000800"][2] == Reading("unknown", None, "no-directory")
    assert reading == local(root)  # as the local read gives it


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_reads_a_long_files_tail_from_its_first_whole_line(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    filler = [entry({"role": "toolResult", "toolCallId": f"old_{n}", "content": "x" * 4000}) for n in range(80)]
    path = write(root, entries=[header(), assistant(ask("old")), *filler, user(), assistant(ask("call_9"))])
    got = script(shell, tmp_path, SID)
    assert len(json.dumps(got.data)) < TAIL_BYTES + 70000  # the tail and the header's line, no more
    found = remote_readings(got, {SID: None}, {})[SID]
    assert found[1] == path.stat().st_size and found[2].asked.call_id == "call_9" and found[2] == local(root)
    write(root, entries=[header(), assistant(ask("old")), *filler])
    assert remote_readings(script(shell, tmp_path, SID), {SID: None}, {})[SID][2].state == "unknown"


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_does_not_send_again_a_file_whose_size_is_the_one_given(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    path = write(root, entries=[header(), assistant(ask())])
    size = path.stat().st_size
    got = script(shell, tmp_path, f"{SID}:{size}")
    assert got.data == {SID: {"file": [path.name, ""], "state": "unchanged", "size": size}}
    assert script(shell, tmp_path, f"{SID}:{size - 1}").data[SID]["state"] == "read"


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_follows_no_link_and_takes_the_newest_regular_file(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    real = tmp_path / "elsewhere"
    target = write(real, entries=[header(), assistant(ask("linked"))])
    root.mkdir(parents=True)
    (root / SID).symlink_to(real / SID, target_is_directory=True)
    assert script(shell, tmp_path, SID).data == {SID: {"state": "missing"}}
    (root / SID).unlink()
    (root / SID).mkdir()
    assert script(shell, tmp_path, SID).data == {SID: {"state": "empty"}}
    (root / SID / "9999_link.jsonl").symlink_to(target)
    assert script(shell, tmp_path, SID).data == {SID: {"state": "empty"}}
    write(root, name="2026-11-30T03-00-00-000Z_b.jsonl", entries=[header(), assistant(ask("named-later"))], mtime=T0)
    write(root, name="2026-11-29T01-00-00-000Z_a.jsonl", entries=[header(), assistant(ask("written-later"))],
          mtime=T0 + 60)
    assert remote_readings(script(shell, tmp_path, SID), {SID: None}, {})[SID][2].asked.call_id == "written-later"
    os.utime(root / SID / "2026-11-29T01-00-00-000Z_a.jsonl", (T0, T0))
    assert remote_readings(script(shell, tmp_path, SID), {SID: None}, {})[SID][2].asked.call_id == "named-later"


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_looks_in_pis_other_directory_too_and_takes_the_newest_file_of_both(tmp_path, shell):
    config, legacy = tmp_path / ".config" / "pi" / "agent-deck", tmp_path / ".pi" / "agent-deck"

    def read():
        return remote_readings(script(shell, tmp_path, SID), {SID: None}, {})[SID]
    write(legacy, name="2026-11-30T03-00-00-000Z_b.jsonl", entries=[header(), assistant(ask("in-legacy"))], mtime=T0)
    assert read()[2].asked.call_id == "in-legacy" and read()[2] == read_local((config, legacy), SID)[0]
    (config / SID).mkdir(parents=True)
    assert read()[2].asked.call_id == "in-legacy"
    write(config, name="2026-11-29T01-00-00-000Z_a.jsonl", entries=[header(), assistant(ask("in-config"))],
          mtime=T0 + 60)
    assert read()[2].asked.call_id == "in-config" and read()[0] == "2026-11-29T01-00-00-000Z_a.jsonl"
    os.utime(legacy / SID / "2026-11-30T03-00-00-000Z_b.jsonl", (T0 + 120, T0 + 120))
    assert read()[2].asked.call_id == "in-legacy"
    # A directory that is a link proves nothing, whatever the other holds, as here.
    real = tmp_path / "elsewhere"
    write(real, entries=[header(), assistant(ask("linked"))])
    shutil.rmtree(legacy / SID)
    (legacy / SID).symlink_to(real / SID, target_is_directory=True)
    assert script(shell, tmp_path, SID).data == {SID: {"state": "missing"}}
    assert read_local((config, legacy), SID)[0].state == "unknown"
    (legacy / SID).unlink()
    assert read()[2].asked.call_id == "in-config"
    (config / SID / "2026-11-29T01-00-00-000Z_a.jsonl").unlink()
    assert script(shell, tmp_path, SID).data == {SID: {"state": "empty"}}


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_gives_a_file_with_no_header_and_a_line_not_yet_whole_as_they_are_read_here(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    write(root, entries=[assistant(ask())])
    assert remote_readings(script(shell, tmp_path, SID), {SID: None}, {})[SID][2] == Reading("unknown", None,
                                                                                             "no-header")
    whole = b"".join(line + b"\n" for line in lines(header(), assistant(ask())))
    write(root, raw=whole + lines(result())[0][:40])
    assert remote_readings(script(shell, tmp_path, SID), {SID: None}, {})[SID][2].state == "unknown"  # never `none`
    write(root, raw=b"")
    assert remote_readings(script(shell, tmp_path, SID), {SID: None}, {})[SID][2].state == "unknown"


# The background reader.

class Listing:
    """What the reader takes of the catalog: its sessions, its hosts and where ssh reaches each remote."""

    def __init__(self, sessions, hosts=None, destinations=None):
        self.listed = {session.id: session for session in sessions}
        self.states = {"hera": HostState(True, 0.0, T0)} if hosts is None else hosts
        self.destinations = {} if destinations is None else destinations

    def sessions(self):
        return dict(self.listed)

    def hosts(self):
        return dict(self.states)

    def destination(self, host):
        return self.destinations.get(host)


def pi(session_id=SID, host="hera", **more):
    return dataclasses.replace(BASE, id=session_id, tool="pi", host=host, remote=None if host == "hera" else host,
                               status="waiting", **more)


def stub_ctx(**fields):
    """A reader's context that holds only what a case gives it, with runners that answer the reader's look at a
    pending question's pane (CC-168; `tests.test_ask_editor`) as a look that saw nothing: a command that ends 1 on
    this host, a step that failed on another. Any other command is the case's failure. So an error that the look
    swallows in these files (`pinative.look_failed`) means something: none is expected."""
    from agent_inbox.executors import native
    from agent_inbox.readers.run import TextResult

    async def no_look(argv, **more):
        assert argv[:3] == ["tmux", "-u", "display-message"], f"no command is expected: {argv}"
        return TextResult(1, "", False)

    async def no_far_look(argv, *, stdin=None, **more):
        assert stdin == native.REMOTE_STEP and "look" in argv, f"no command is expected: {argv}"
        return RunResult(1, None, 0, "", False)
    return types.SimpleNamespace(**{"cfg": types.SimpleNamespace(tmux_tmpdir=None), "run_text": no_look,
                                    "run": no_far_look, **fields})


def reader_of(sessions, tmp_path, *, replies=None, calls=None, **listing):
    from agent_inbox.drain import Drain
    ctx = stub_ctx(catalog=Listing(sessions, **listing), clock=FakeClock(T0), drain=Drain())

    async def refuse(argv, **more):
        raise AssertionError(f"no command is expected: {argv}")
    runner = refuse if replies is None else fake_runner(replies, calls)
    return ctx, PiNative(ctx, roots=(tmp_path,), run=runner)


def test_the_reader_reads_heras_listed_pi_sessions_and_no_others(tmp_path):
    for session_id in (SID, OTHER, "3c4d5e6f-1794000800", "4d5e6f7a-1794000900", "5e6f7a8b-1794001000"):
        write(tmp_path, session_id, entries=[header(), assistant(ask())])
    sessions = [pi(), dataclasses.replace(pi(OTHER), tool="codex"), pi("3c4d5e6f-1794000800", archived=True),
                dataclasses.replace(pi("4d5e6f7a-1794000900"), status="stopped"), pi("6f7a8b9c-1794001100")]
    ctx, reader = reader_of(sessions, tmp_path)
    assert reader.readings() == {}
    run(reader.refresh_local())
    readings = reader.readings()
    assert set(readings) == {SID, "6f7a8b9c-1794001100"}
    assert readings[SID][0].state == "pending" and readings[SID][1] == T0
    assert readings["6f7a8b9c-1794001100"][0] == Reading("unknown", None, "no-directory")


def test_the_reader_reads_a_pi_session_whatever_its_title(tmp_path):
    """J249 (CC-223, CC-223b): no title keeps a Pi session from the reader, and neither does the want of one.
    huquq-private, huququllah and Huquq, which a title holding "huquq" kept from it, are read as pi-work is, and so
    is a Pi session with no title: "", None, and a row that gives no title at all, which the catalog reads as None.
    Each session here has a file of the test's own, so a session that is read is one whose file was read."""
    titled = {SID: "huquq-private", OTHER: "huququllah", "3c4d5e6f-1794000800": "Huquq",
              "4d5e6f7a-1794000900": "pi-work", "5e6f7a8b-1794001000": "", "6f7a8b9c-1794001100": None}
    row = dict(json.loads((FIX / "catalog_list.json").read_text())[0], id="7a8b9c0d-1794001200", tool="pi")
    del row["title"]  # agent-deck's row gives no title at all
    missing = parse_session(row, "hera", None)
    sessions = [pi(session_id, title=title) for session_id, title in titled.items()] + [missing]
    for session in sessions:
        write(tmp_path, session.id, entries=[header(), assistant(ask())])
    ctx, reader = reader_of(sessions, tmp_path)
    run(reader.refresh_local())
    readings = reader.readings()
    assert missing.title is None and set(readings) == {session.id for session in sessions}
    assert all(reading.state == "pending" for reading, *_ in readings.values())


def test_a_host_whose_listing_was_not_got_is_not_read_and_a_session_no_longer_listed_is_forgotten(tmp_path):
    write(tmp_path, entries=[header(), assistant(ask())])
    ctx, reader = reader_of([pi()], tmp_path)
    run(reader.refresh_local())
    assert SID in reader.readings()
    ctx.catalog.states = {"hera": HostState(False, T0, T0)}
    run(reader.refresh_local())
    assert reader.readings() == {}
    ctx.catalog.states = {"hera": HostState(True, 0.0, T0)}
    ctx.catalog.listed = {}
    run(reader.refresh_local())
    assert reader.readings() == {}
    no_catalog = PiNative(types.SimpleNamespace(catalog=None, clock=FakeClock(T0)), roots=(tmp_path,))
    run(no_catalog.refresh_local())
    run(no_catalog.refresh_remotes())
    assert no_catalog.readings() == {}


def test_a_file_that_has_not_changed_is_not_read_again_and_its_reading_stands_as_of_the_newer_time(
        tmp_path, monkeypatch):
    path = write(tmp_path, entries=[header(), assistant(ask())])
    ctx, reader = reader_of([pi()], tmp_path)
    reads = []
    real = pinative.read_local
    monkeypatch.setattr(pinative, "read_local", lambda *args, **more: reads.append(args) or real(*args, **more))
    run(reader.refresh_local())
    ctx.clock.t = T0 + 10
    run(reader.refresh_local())
    assert len(reads) == 1 and reader.readings()[SID] == (judged(assistant(ask())), T0 + 10)
    with path.open("ab") as file:
        file.write(lines(result())[0] + b"\n")
    ctx.clock.t = T0 + 20
    run(reader.refresh_local())
    assert len(reads) == 2 and reader.readings()[SID] == (pinative.NONE, T0 + 20)
    # A read that proved nothing is made again at every round.
    write(tmp_path, raw=b"junk\n")
    run(reader.refresh_local())
    run(reader.refresh_local())
    assert len(reads) == 4 and reader.readings()[SID][0].state == "unknown"


def test_a_read_that_fails_is_one_sessions_alone(tmp_path, monkeypatch):
    write(tmp_path, entries=[header(), assistant(ask())])
    write(tmp_path, OTHER, entries=[header(), assistant(ask())])
    ctx, reader = reader_of([pi(), pi(OTHER)], tmp_path)
    real = pinative.read_local

    def failing(roots, session_id, **more):
        if session_id == SID:
            raise RuntimeError("boom")
        return real(roots, session_id, **more)
    monkeypatch.setattr(pinative, "read_local", failing)
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == Reading("unknown", None, "read-failed")
    assert reader.readings()[OTHER][0].state == "pending"


CLIO = ("BatchMode=yes", "ConnectTimeout=10", "builder@clio")  # the words by which `fake_runner` knows the call


def remote_reader(tmp_path, replies, sessions=None, destinations=None):
    calls = []
    hosts = {"hera": HostState(True, 0.0, T0), "clio": HostState(True, 0.0, T0)}
    sessions = [pi(host="clio"), pi(OTHER, host="clio")] if sessions is None else sessions
    ctx, reader = reader_of(sessions, tmp_path, replies=replies, calls=calls, hosts=hosts,
                            destinations={"clio": "builder@clio"} if destinations is None else destinations)
    return ctx, reader, calls


def test_a_remotes_pi_sessions_are_read_by_one_command_a_round(tmp_path):
    document = {SID: part(header(), assistant(ask())), OTHER: part(header(), assistant(ask()), result(), size=7)}
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: document})
    run(reader.refresh_remotes())
    assert calls == [([pinative.SSH, "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "builder@clio", "sh",
                       "-s", "--", SID, OTHER], REMOTE_SCRIPT)]
    readings = reader.readings()
    assert readings[SID][0].state == "pending" and readings[OTHER] == (pinative.NONE, T0)
    # The next round names each file's size, and an unchanged file's reading stands as of that round.
    ctx.clock.t = T0 + 30
    document[SID] = {"file": ["f.jsonl", ""], "state": "unchanged", "size": 100}
    run(reader.refresh_remotes())
    assert calls[1][0][-2:] == [f"{SID}:100", f"{OTHER}:7"]
    assert reader.readings()[SID] == (judged(assistant(ask())), T0 + 30)
    run(reader.refresh_local())  # hera's round reads no remote's session, and forgets none
    assert set(reader.readings()) == {SID, OTHER} and len(calls) == 2


def test_the_remote_command_is_bounded_in_its_time_and_in_the_bytes_taken_of_its_output(tmp_path):
    seen = []

    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        seen.append((timeout, env, max_stdout))
        return answered({SID: part(header(), assistant(ask()))})
    ctx = stub_ctx(catalog=Listing([pi(host="clio")], {"clio": HostState(True, 0.0, T0)},
                                                {"clio": "clio"}), clock=FakeClock(T0))
    run(PiNative(ctx, roots=(tmp_path,), run=runner).refresh_remotes())
    assert seen == [(30, None, pinative.REMOTE_OUTPUT_MOST)] and pinative.REMOTE_OUTPUT_MOST == 24 * 1024 * 1024


def test_what_a_remote_printed_is_judged_off_the_event_loop_as_a_local_file_is(tmp_path, monkeypatch):
    import threading
    threads = []
    real = pinative.remote_readings

    def judged_in(*args):
        threads.append(threading.current_thread() is threading.main_thread())
        return real(*args)
    monkeypatch.setattr(pinative, "remote_readings", judged_in)
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: {SID: part(header(), assistant(ask()))}},
                                       sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert threads == [False] and reader.readings()[SID][0].state == "pending"


def test_an_output_past_the_bound_is_a_round_that_failed(tmp_path):
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: RunResult(None, None, 0, "", False)},
                                       sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0] == Reading("unknown", None, "remote-failed") and reader.failing() == {"clio": T0}


def test_a_file_swapped_for_a_directory_after_it_was_listed_leaks_no_descriptor(tmp_path):
    # The re-review's minor 6: `os.fdopen` refuses a directory and leaves the descriptor open.
    path = write(tmp_path, entries=[header(), assistant(ask())])
    listed = pinative.newest_file((tmp_path,), SID)
    path.unlink()
    path.mkdir()
    before = len(os.listdir("/dev/fd"))
    for _ in range(50):
        assert pinative.read_file(*listed).state == "unknown"
    assert len(os.listdir("/dev/fd")) == before


@pytest.mark.parametrize("reply", [RunResult(None, None, 0, "", True), answered(None, code=255), answered(None),
                                   answered({SID: 3})])
def test_a_remote_round_that_fails_proves_nothing_and_drops_what_was_read_before(tmp_path, reply):
    replies = {CLIO: {SID: part(header(), assistant(ask()))}}
    ctx, reader, calls = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0].state == "pending"
    replies[CLIO] = reply
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0].state == "unknown"
    replies[CLIO] = {SID: {"file": ["f.jsonl", ""], "state": "unchanged", "size": 100}}
    run(reader.refresh_remotes())
    assert calls[-1][0][-1] == SID  # read in full again: no size is named after a round that failed
    assert reader.readings()[SID][0].state == "unknown"


def test_with_no_runner_of_its_own_the_reader_calls_the_contexts_as_it_then_stands(tmp_path):
    ctx = stub_ctx(catalog=Listing([pi(host="clio")], {"clio": HostState(True, 0.0, T0)},
                                                {"clio": "clio"}), clock=FakeClock(T0), run=None)
    reader = PiNative(ctx, roots=(tmp_path,))
    calls = []
    ctx.run = fake_runner({("BatchMode=yes", "ConnectTimeout=10", "clio"): {SID: part(header(), assistant(ask()))}},
                          calls)  # set after the reader was made, as a test's context sets its own
    run(reader.refresh_remotes())
    # the host's one read, and one look at the pane of the question it found (CC-168)
    assert len(calls) == 2 and reader.readings()[SID][0].state == "pending"


def test_a_host_whose_rounds_fail_is_named_as_failing_since_the_first_and_logged_once_not_at_each_round(
        tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    replies = {CLIO: RunResult(255, None, 0, "", False)}
    ctx, reader, calls = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    assert reader.failing() == {}
    for dt in (0, 30, 60, 90):
        ctx.clock.t = T0 + dt
        run(reader.refresh_remotes())
    assert reader.failing() == {"clio": T0} and len(calls) == 4
    assert [(line["event"], line["host"], line["code"]) for line in logged(caplog)] == [
        ("pinative.remote_failed", "clio", 255)]                 # once, at the first round that failed
    replies[CLIO] = {SID: part(header(), assistant(ask()))}
    ctx.clock.t = T0 + 120
    run(reader.refresh_remotes())
    assert reader.failing() == {}
    assert [line["event"] for line in logged(caplog) if line["event"].startswith("pinative.remote_")] == [
        "pinative.remote_failed", "pinative.remote_back"]
    replies[CLIO] = RunResult(None, None, 0, "", True)           # and a later run of failures is its own
    ctx.clock.t = T0 + 150
    run(reader.refresh_remotes())
    assert reader.failing() == {"clio": T0 + 150}
    assert [(line["event"], line.get("timed_out")) for line in logged(caplog)][-1] == ("pinative.remote_failed", True)


@pytest.mark.parametrize("reply", [RunResult(None, None, 0, "", True), answered(None, code=255), answered(None),
                                   answered([1])])
def test_every_way_the_command_itself_fails_is_a_failing_host_and_one_sessions_bad_part_is_not(tmp_path, reply):
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: reply}, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.failing() == {"clio": T0}
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: {SID: 3}}, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.failing() == {}                                # the command ran: that session's part proves nothing


def test_a_host_with_no_destination_is_failing_and_one_no_longer_read_is_forgotten(tmp_path):
    ctx, reader, calls = remote_reader(tmp_path, {}, sessions=[pi(host="clio")], destinations={"other": "x"})
    run(reader.refresh_remotes())
    assert reader.failing() == {"clio": T0} and calls == []
    ctx.catalog.listed = {}                                      # its Pi sessions are gone: nothing is owed a read
    run(reader.refresh_remotes())
    assert reader.failing() == {}
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: RunResult(255, None, 0, "", False)},
                                       sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    ctx.catalog.states = {"hera": HostState(True, 0.0, T0), "clio": HostState(False, T0, T0)}
    run(reader.refresh_remotes())                                # the catalog cannot list it either: its own notice
    assert reader.failing() == {}


def test_a_runner_that_raises_proves_nothing(tmp_path):
    async def runner(argv, **more):
        raise OSError("no ssh")
    ctx = stub_ctx(catalog=Listing([pi(host="clio")], {"clio": HostState(True, 0.0, T0)},
                                                {"clio": "clio"}), clock=FakeClock(T0))
    reader = PiNative(ctx, roots=(tmp_path,), run=runner)
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0] == Reading("unknown", None, "remote-failed")


def test_a_remote_with_no_destination_or_one_out_of_its_form_is_not_called(tmp_path):
    for destinations in ({"other": "x"}, {"clio": "-oProxyCommand=evil"}):
        ctx, reader, calls = remote_reader(tmp_path, {}, sessions=[pi(host="clio")], destinations=destinations)
        run(reader.refresh_remotes())
        assert calls == [] and reader.readings()[SID][0] == Reading("unknown", None, "no-destination")


def test_one_command_reads_no_more_sessions_than_its_bound_and_a_reader_told_not_to_reads_no_remote(
        tmp_path, monkeypatch):
    monkeypatch.setattr(pinative, "REMOTE_SESSIONS_MOST", 1)
    document = {SID: part(header(), assistant(ask())), OTHER: part(header(), assistant(ask()))}
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: document})
    run(reader.refresh_remotes())
    assert calls[0][0][-1] == SID and set(reader.readings()) == {SID}  # the first by id, of two never read
    ctx.clock.t = T0 + 30
    run(reader.refresh_remotes())
    assert calls[1][0][-1] == OTHER and set(reader.readings()) == {SID, OTHER}  # then the one not yet read
    ctx.clock.t = T0 + 60
    run(reader.refresh_remotes())
    assert calls[2][0][-1] == f"{SID}:100"  # and so in turn, the longest unread first
    quiet = PiNative(ctx, roots=(tmp_path,), remote=False, run=fake_runner({}, calls))
    run(quiet.refresh_remotes())
    assert len(calls) == 3 and quiet.readings() == {}


def test_maintenance_prevents_new_pi_reader_rounds(tmp_path, monkeypatch):
    ctx, reader, calls = remote_reader(tmp_path, {})
    ctx.drain.close()

    async def go():
        import asyncio
        stop = asyncio.Event()
        rounds = []

        async def once(source, refresh, _period, _event):
            await refresh()
            rounds.append(source)
            if len(rounds) == 3:
                stop.set()

        monkeypatch.setattr(pinative, "_every", once)
        await asyncio.wait_for(reader.run(stop), 5)
        assert set(rounds) == {"local", "remotes", "early"}
        assert ctx.drain.state().admitted == 0
        assert calls == []

    run(go())


def test_the_loop_reads_at_once_and_ends_when_it_is_stopped(tmp_path):
    write(tmp_path, entries=[header(), assistant(ask())])
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: {OTHER: part(header(), assistant(ask()))}},
                                       sessions=[pi(), pi(OTHER, host="clio")])

    async def go():
        import asyncio
        stop = asyncio.Event()
        task = asyncio.create_task(reader.run(stop))
        for _ in range(200):
            if len(reader.readings()) == 2:
                break
            await asyncio.sleep(0.01)
        stop.set()
        await asyncio.wait_for(task, 5)
    run(go())
    assert {session_id: reading.state for session_id, (reading, _) in reader.readings().items()} == {
        SID: "pending", OTHER: "pending"}
    assert len(calls) == 1


# The catalog names where ssh reaches a remote.

def test_the_catalog_keeps_each_remotes_destination_as_remote_list_names_it(tmp_path):
    ctx = make_ctx(tmp_path)
    envelope = {"sessions": [], "errors": []}
    replies = {("remote", "list"): [{"name": "clio", "host": "builder@clio"}, {"name": "andoria-08", "host": ""},
                                    {"name": "nyx"}, {"name": "bad name", "host": "x"}, "junk"],
               ("remote", "sessions"): envelope}
    catalog = Catalog(ctx.cfg, ctx.clock, fake_runner(replies, []))
    assert catalog.destination("clio") is None
    run(catalog.refresh_remotes())
    assert catalog.destination("clio") == "builder@clio"
    assert [catalog.destination(host) for host in ("andoria-08", "nyx", "bad name", "hera")] == [None] * 4
    replies[("remote", "list")] = RunResult(1, None, 0, "", False)  # a failed listing leaves them as they were
    run(catalog.refresh_remotes())
    assert catalog.destination("clio") == "builder@clio"


def test_no_shell_is_missing_here():
    assert SHELLS and shutil.which("sh")


# What the gateway's own answer needs of the file (C8.15): how the box may be answered, and the call's result.

def chosen(call_id="call_1", title="SQLite", **response):
    details = {"question": "Which store?", "options": [], "cancelled": False,
               "response": {"kind": "selection", "selections": [title], **response}}
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": "ask_user", "isError": False,
                  "content": [{"type": "text", "text": f"User answered: {title}"}], "details": details})


def test_a_call_says_whether_it_takes_several_choices():
    assert judged(assistant(ask(question="Go?", options=["a"], allowMultiple=True))).asked.multiple is True
    assert judged(assistant(ask(question="Go?", options=["a"], allowMultiple="yes"))).asked.multiple is False
    assert judged(assistant(ask())).asked.multiple is False


def test_a_call_says_whether_it_asks_for_an_overlays_box():
    assert judged(assistant(ask(question="Go?", options=["a"], displayMode="overlay"))).asked.overlay is True
    assert judged(assistant(ask(question="Go?", options=["a"], displayMode="inline"))).asked.overlay is False
    assert judged(assistant(ask(question="Go?", options=["a"], displayMode=7))).asked.overlay is False
    assert judged(assistant(ask())).asked.overlay is False


def test_options_are_taken_as_pi_ask_user_itself_takes_them_so_that_their_numbers_are_the_boxs():
    # Its own coercion (index.ts, coerceOption): a string, a number or a boolean is its text, trimmed; an object's
    # title is the first of title, label, text, value, name and option that is a string with something in it.
    options = ["  Yes ", 3, True, False, {"label": " Maybe "}, {"title": " ", "text": "Later", "description": " d "},
               {"name": "n", "option": "o"}, {"description": "no title"}, None, 1.5, ["x"], {"title": 7}, "  "]
    asked = judged(assistant(ask(question="Go?", options=options))).asked
    assert asked.options == (("Yes", None), ("3", None), ("true", None), ("false", None), ("Maybe", None),
                             ("Later", " d "), ("n", None))


def test_the_result_of_a_call_is_found_by_its_id_with_what_it_names():
    from agent_inbox.readers.pinative import result_of
    tail = lines(assistant(ask()), chosen("call_0", "Other"), chosen(), user("Next."))
    assert result_of(tail, "call_1") == {"text": "User answered: SQLite", "selections": ("SQLite",),
                                         "comment": None, "cancelled": False, "kind": "selection"}
    assert result_of(tail, "call_0")["selections"] == ("Other",)
    assert result_of(tail, "call_9") is None and result_of([], "call_1") is None
    assert result_of(lines(result(cancelled=True)), "call_1") == {
        "text": "User cancelled", "selections": None, "comment": None, "cancelled": True, "kind": None}
    typed = entry({"role": "toolResult", "toolCallId": "call_1",
                   "content": [{"type": "text", "text": "User answered: x"}],
                   "details": {"response": {"kind": "freeform", "text": "x"}, "cancelled": False}})
    assert result_of(lines(typed), "call_1")["kind"] == "freeform"
    assert result_of(lines(chosen(comment="because")), "call_1")["comment"] == "because"
    bare = entry({"role": "toolResult", "toolCallId": "call_1", "content": "User answered: SQLite"})
    assert result_of(lines(bare), "call_1") == {"text": "User answered: SQLite", "selections": None,
                                                "comment": None, "cancelled": None, "kind": None}
    assert result_of([b"{not json", b"7", *lines(chosen())], "call_1")["selections"] == ("SQLite",)
    odd = entry({"role": "toolResult", "toolCallId": "call_1", "content": [{"type": "image"}, 7],
                 "details": {"response": {"kind": "selection", "selections": "SQLite"}, "cancelled": "no"}})
    assert result_of(lines(odd), "call_1") == {"text": "", "selections": None, "comment": None, "cancelled": None,
                                               "kind": "selection"}


def test_a_local_session_is_read_afresh_with_its_lines(tmp_path):
    from agent_inbox.readers.pinative import NONE, read_record, result_of
    write(tmp_path, entries=[header(), assistant(ask())])
    reading, tail = read_record((tmp_path,), SID)
    assert reading.state == "pending" and result_of(tail, "call_1") is None
    write(tmp_path, entries=[header(), assistant(ask()), chosen()])
    reading, tail = read_record((tmp_path,), SID)
    assert reading == NONE and result_of(tail, "call_1")["selections"] == ("SQLite",)
    assert read_record((tmp_path,), OTHER) == (Reading("unknown", None, "no-directory"), [])
    assert read_record((tmp_path,), "../x") == (Reading("unknown", None, "not-a-session-id"), [])
    write(tmp_path, entries=[assistant(ask())])
    assert read_record((tmp_path,), SID) == (Reading("unknown", None, "no-header"), [])


def test_a_remote_session_is_read_afresh_with_its_lines():
    from agent_inbox.readers.pinative import NONE, remote_record, result_of
    reading, tail = remote_record(answered({SID: part(assistant(ask()), chosen())}), SID)
    assert reading == NONE and result_of(tail, "call_1")["selections"] == ("SQLite",)
    assert remote_record(answered({SID: part(assistant(ask()))}), SID)[0].state == "pending"
    for bad in (answered(None, code=255), answered({SID: {"state": "missing"}}), answered({}), answered([1]),
                answered({SID: part(assistant(ask()))}, timed_out=True),
                answered({SID: {"file": ["f", ""], "state": "unchanged", "size": 3}}),
                answered({SID: part(assistant(ask()), head={"type": "x"})})):
        reading, tail = remote_record(bad, SID)
        assert reading.state == "unknown" and tail == []


# A call of several questions, answered a question at a time (C8.18).

def batch_result(call_id="call_1", answers=(("Green",), ("Small",)), *, cancelled=False, kind="batch"):
    """The result of a batch as pi-ask-user 0.17.2 wrote a real one: `details.answers`, an entry a question, in
    the questions' order; `answers` here gives each as its titles, or as the entry itself."""
    entries = [{"status": "answered", "response": {"kind": "selection", "selections": list(one)}}
               if isinstance(one, tuple) else one for one in answers]
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": "ask_user", "isError": False,
                  "content": [{"type": "text", "text": "User answered 2 of 2 questions:\n1. Colour? \u2192 Green"}],
                  "details": {"kind": kind, "questions": [], "answers": entries, "cancelled": cancelled}})


def test_a_batch_says_which_of_its_questions_take_several_choices():
    batch = [{"question": "Which store?", "options": ["SQLite", "Postgres"]},
             {"question": "Which hosts?", "options": ["a", "b"], "allowMultiple": True},
             {"question": "Ship today?", "options": ["y", "n"], "allowMultiple": "yes"}, {"context": "no question"}]
    asked = judged(assistant(ask(questions=batch))).asked
    assert [question for question, _, _ in asked.batch] == ["Which store?", "Which hosts?", "Ship today?"]
    assert asked.batch_multiple == (False, True, False)              # an entry a question, as `batch` has them
    assert judged(assistant(ask(question="Go?", options=["a"]))).asked.batch_multiple == ()


def test_the_result_of_a_batch_gives_each_questions_chosen_titles_in_order():
    from agent_inbox.readers.pinative import batch_result_of
    tail = lines(assistant(ask()), batch_result("call_0", (("Red",), ("Large",))), batch_result(), user("Next."))
    assert batch_result_of(tail, "call_1") == {"answers": (("Green",), ("Small",)), "typed": (None, None),
                                               "cancelled": False}
    assert batch_result_of(tail, "call_0")["answers"] == (("Red",), ("Large",))
    assert batch_result_of(tail, "call_9") is None and batch_result_of([], "call_1") is None
    # an answer that is not a selection alone is None in its place: skipped, typed, or with a comment
    skipped = batch_result(answers=(("Green",), {"status": "skipped"}))
    assert batch_result_of(lines(skipped), "call_1")["answers"] == (("Green",), None)
    typed = {"status": "answered", "response": {"kind": "freeform", "text": "x"}}
    noted = {"status": "answered", "response": {"kind": "selection", "selections": ["Small"], "comment": "why"}}
    mixed = batch_result_of(lines(batch_result(answers=(typed, noted, "x", {"status": "answered"}))), "call_1")
    assert mixed["answers"] == (None, None, None, None)
    assert mixed["typed"] == ("x", None, None, None)                 # the typed one's words, and no other's
    many = {"status": "answered", "response": {"kind": "selection", "selections": ["a", "b"]}}
    assert batch_result_of(lines(batch_result(answers=(many,))), "call_1")["answers"] == (("a", "b"),)
    # a result that is no batch's, or whose answers are in no form, gives none; a cancel says so
    assert batch_result_of(lines(chosen()), "call_1") == {"answers": None, "typed": None, "cancelled": False}
    assert batch_result_of(lines(batch_result(kind="single")), "call_1")["answers"] is None
    assert batch_result_of(lines(batch_result(answers=(), cancelled=True)), "call_1") == {
        "answers": (), "typed": (), "cancelled": True}
    odd = entry({"role": "toolResult", "toolCallId": "call_1", "content": "x",
                 "details": {"kind": "batch", "answers": "all", "cancelled": "no"}})
    assert batch_result_of(lines(odd), "call_1") == {"answers": None, "typed": None, "cancelled": None}


def test_a_call_says_whether_its_box_has_the_typed_answers_row():
    assert judged(assistant(ask(question="Go?", options=["a", "b"]))).asked.freeform is True   # the default
    assert judged(assistant(ask(question="Go?", options=["a", "b"], allowFreeform=False))).asked.freeform is False
    assert judged(assistant(ask(question="Go?", options=["a", "b"], allowFreeform="no"))).asked.freeform is True


def test_the_reading_carries_the_time_of_the_agents_newest_message_that_says_something():
    # CC-261, J275: what clears a flag (`flags._spoke`); a tool call alone is output, but not an empty message that
    # ended in an error or was broken off, nor a result, nor his `!` command's entry
    from agent_inbox.clock import zoned_seconds
    later, last = "2026-11-30T02:11:00.000Z", "2026-11-30T02:12:00.000Z"
    called = entry({"role": "assistant", "content": [{"type": "toolCall", "id": "c", "name": "bash", "arguments": {}}],
                    "stopReason": "toolUse"}, later)
    assert judged(header(), user()).agent_at is None
    assert judged(header(), user(), assistant(stop="stop")).agent_at == zoned_seconds(AT)
    assert judged(header(), assistant(stop="stop"), called).agent_at == zoned_seconds(later)
    for none in (entry({"role": "assistant", "content": [], "stopReason": "error"}, last),
                 entry({"role": "assistant", "content": [{"type": "text", "text": ""}], "stopReason": "aborted"}, last),
                 entry({"role": "toolResult", "toolCallId": "c", "toolName": "bash", "content": []}, last),
                 {"type": "message", "id": "b1", "parentId": None, "timestamp": last,
                  "message": {"role": "bashExecution", "command": "ls", "output": "x"}}):
        assert judged(header(), assistant(stop="stop"), called, none).agent_at == zoned_seconds(later), none
    said = entry({"role": "assistant", "content": [{"type": "text", "text": "Partly."}], "stopReason": "aborted"}, last)
    assert judged(header(), called, said).agent_at == zoned_seconds(last)       # broken off, but it said something
    cut = entry({"role": "assistant", "content": [{"type": "toolCall", "id": "d", "name": "bash", "arguments": {}}],
                 "stopReason": "aborted"}, last)
    assert judged(header(), called, cut).agent_at == zoned_seconds(last)         # a call alone, broken off: output


def test_the_reading_says_whether_the_newest_turn_has_ended():
    # CC-261: `rests`, from the newest message's own end (`ended`)
    assert judged(header(), user(), assistant(stop="stop")).rests
    assert not judged(header(), user(), assistant()).rests                 # a call at work
    assert not judged(header(), assistant(stop="stop"), user()).rests



def test_the_reading_says_when_the_newest_turn_began():
    from agent_inbox.readers import goalstate
    # CC-261: a prompt of the user's, the result of an `ask_user` call, the goal's continuation; another tool's result
    # is none; and a turn broken off is over
    from agent_inbox.clock import zoned_seconds
    later, last = "2026-11-30T02:11:00.000Z", "2026-11-30T02:12:00.000Z"
    assert judged(header(), user()).begun_at == zoned_seconds(AT)
    assert judged(header(), user(), entry(result()["message"], later)).begun_at == zoned_seconds(later)
    bash = entry({"role": "toolResult", "toolCallId": "c", "toolName": "bash", "content": []}, last)
    assert judged(header(), user(), bash).begun_at == zoned_seconds(AT)
    event = {"type": "custom_message", "id": "e1", "parentId": None, "customType": goalstate.EVENT, "timestamp": last,
             "content": "go on", "display": False}
    assert judged(header(), user(), event).begun_at == zoned_seconds(last)
    assert judged(header(), user(), entry({"role": "assistant", "content": [{"type": "text", "text": "Hal"}],
                                           "stopReason": "aborted"}, later)).rests
