"""A Codex session's own record of an open question (the contracts' C8.27): the `request_user_input` call that no
output answers yet, read from the rollout that the session's own process holds open. The captured lines are a real
Codex CLI 0.172.0's under a scripted provider (`fixtures/codex_question.json`); the others are made as those are.
No test reads a real session's record."""
import dataclasses
import json
import os

import pytest

from agent_inbox.readers import codexnative, piheld, pinative
from agent_inbox.readers.codexnative import (ASK_CALL, HELD, LINE_UNREAD, TURN_UNREAD, CodexAsked, CodexRecords, judge,
                                             read_record, result_of)
from agent_inbox.readers.pinative import NONE, PiNative, unknown
from agent_inbox.readers.run import TextResult
from tests.codexrecords import (APPROVALS, CODEX_ID, COLOUR, NAME, OTHER_ID, SIZE, aborted, ask, call, captured, chosen,
                                complete, context,
                                custom, custom_output, line, meta, other, output, started, write)
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID

CODEX = dataclasses.replace(PI, tool="codex", title="codex-work", codex_session_id=CODEX_ID)
TMUX = CODEX.tmux_session


# What the record's lines say.

def test_the_captured_record_of_an_open_question_reads_pending_with_the_calls_own_words():
    reading = judge(captured("question/open"), whole=True)
    asked = reading.asked
    assert reading.state == "pending" and isinstance(asked, CodexAsked)
    assert asked.call_id == ASK_CALL + "call_fixture_q1" and asked.ids == ("colour",)
    assert asked.asked_at == pytest.approx(1796590982.364)
    (question,) = asked.questions
    assert (question.question, question.header, question.multiple) == (COLOUR["question"], "Colour", False)
    assert question.options == (("Blue (Recommended)", "The made-up blue one."), ("Green", "The made-up green one."))


@pytest.mark.parametrize("name", ["question/answered", "question_escape/after_escape",
                                  "question_digit/after_digit_2", "question_default_mode/no_flag"])
def test_a_captured_record_whose_call_has_its_output_reads_none(name):
    assert judge(captured(name), whole=True) == NONE


def test_a_call_of_two_questions_is_pending_with_both():
    reading = judge(captured("question_two/first_of_two"), whole=True)
    assert reading.state == "pending" and reading.asked.ids == ("colour", "size")
    assert [one.question for one in reading.asked.questions] == [COLOUR["question"], SIZE["question"]]


def test_a_call_of_another_tool_with_no_output_is_no_question_and_is_carried_as_waiting():
    reading = judge([meta(), started(), call("call_a", cmd="sleep 60"), other()], whole=True)
    assert reading.state == "none" and reading.asked is None
    assert reading.waiting == (("call_a", "exec_command", {"cmd": "sleep 60"}),)
    assert reading.waiting_at == pytest.approx(1796590982.364)
    code = judge([meta(), started(), custom("call_c", text="run()")], whole=True)
    assert code.waiting == (("call_c", "exec", "run()"),)


def test_an_output_ends_its_call_by_the_calls_id_whatever_stands_between():
    lines = [meta(), started(), call("call_a"), call("call_b"), other(), output("call_a"), custom("call_c"),
             custom_output("call_c")]
    assert [one[0] for one in judge(lines, whole=True).waiting] == ["call_b"]
    assert judge([*lines, output("call_b")], whole=True) == NONE


def test_a_call_whose_id_another_waiting_call_has_proves_nothing_until_a_turn_begins_after_it():
    """Two calls under one id would be counted as one, holding the later's input (the second review of CC-172):
    a record that says so says nothing of which call waits."""
    twice = [started(), call("call_a", cmd="touch made-up-one.txt"), call("call_a", cmd="touch made-up-two.txt")]
    assert judge(twice, whole=True) == unknown(LINE_UNREAD)
    assert judge([*twice, output("call_a")], whole=True) == unknown(LINE_UNREAD)
    assert judge([started(), custom("call_a"), call("call_a")], whole=True) == unknown(LINE_UNREAD)   # of any kind
    assert judge([*twice, complete(), started("turn-2"), call("call_a")], whole=True).waiting[0][0] == "call_a"
    again = [started(), call("call_a"), output("call_a"), call("call_a", cmd="touch made-up-two.txt")]
    assert judge(again, whole=True).waiting == (("call_a", "exec_command", {"cmd": "touch made-up-two.txt"}),)


def test_a_turns_directory_is_what_its_own_line_names_and_an_unreadable_one_names_none(monkeypatch):
    """CC-174. Codex writes a `turn_context` line once in a turn, after its beginning, with the turn's `cwd`."""
    waits = [started(), context("/home/dev/w"), call("call_a")]
    assert judge(waits, whole=True).where == "/home/dev/w" and judge(waits, whole=True).waiting[0][0] == "call_a"
    assert judge([started(), call("call_a")], whole=True).where is None
    later = [started(), context("/old"), complete(), started("turn-2"), call("call_a")]
    assert judge(later, whole=True).where is None
    assert judge([started(), context("/old"), context("/new"), call("call_a")], whole=True).where == "/new"
    for odd in (line("turn_context", {"cwd": "relative/dir"}), line("turn_context", {"cwd": 7}),
                line("turn_context", {}), b'{"type":"turn_context","payload":{"cwd":"/home/dev/w"'):
        reading = judge([started(), context("/home/dev/w"), odd, call("call_a")], whole=True)
        assert reading.state == "none" and reading.where is None and len(reading.waiting) == 1   # nothing unread
    said = line("response_item", {"type": "message", "role": "assistant", "content": [
        {"type": "output_text", "text": '{"type":"turn_context","payload":{"cwd":"/elsewhere"}}'}]})
    assert judge([started(), context("/home/dev/w"), said, call("call_a")], whole=True).where == "/home/dev/w"
    monkeypatch.setattr(codexnative, "LINE_MOST", 200)               # a line too long to parse names none
    long = line("turn_context", {"cwd": "/home/dev/w", "pad": "x" * 300})
    assert judge([started(), long, call("call_a")], whole=True).where is None
    assert judge([started(), long, call("call_a")], whole=True).state == "none"


def test_a_local_shell_call_is_a_call_that_waits():
    """Captured (`local_shell/later` of the approvals' fixture): Codex CLI 0.172.0 writes a `local_shell_call`
    that its provider sent to the record, with a `call_id`, and wrote no output of it. It is a call of the turn
    with no output, as any other: counted, so that no dialog is tied to a call beside it."""
    shell = line("response_item", {"type": "local_shell_call", "id": "lsc_1", "call_id": "call_l",
                                   "status": "completed",
                                   "action": {"type": "exec", "command": ["touch", "made-up-local.txt"]}})
    one = judge([started(), shell], whole=True)
    assert one.state == "none" and one.waiting == (
        ("call_l", None, {"type": "exec", "command": ["touch", "made-up-local.txt"]}),)
    assert [call_id for call_id, _, _ in judge([started(), shell, call("call_a")], whole=True).waiting] == [
        "call_l", "call_a"]
    assert judge([started(), shell, output("call_l")], whole=True) == NONE
    real = [one.encode() for one in APPROVALS["records"]["local_shell/later"]]
    assert sum(b'"type":"local_shell_call"' in one for one in real) == 1 and judge(real, whole=True) == NONE
    assert [call_id for call_id, _, _ in judge(real[:-1], whole=True).waiting] == ["call_fixture_l1"]   # till its end


@pytest.mark.parametrize("end", [complete(), aborted(), started("turn-2")])
def test_a_turn_that_is_over_and_a_new_turn_leave_no_call_of_the_old_one(end):
    assert judge([meta(), started(), ask(), end], whole=True) == NONE


def test_a_question_asked_beside_another_call_is_pending_all_the_same():
    reading = judge([meta(), started(), call("call_a"), ask("call_q")], whole=True)
    assert reading.state == "pending" and reading.asked.call_id == ASK_CALL + "call_q"


def test_lines_that_do_not_show_where_the_newest_turn_began_prove_nothing():
    assert judge([other(), output("call_a")], whole=False) == unknown(TURN_UNREAD)
    assert judge([ask()], whole=False) == unknown(TURN_UNREAD)       # never pending, and never none
    assert judge([meta(), other()], whole=True) == NONE               # a whole record with no turn hides nothing
    assert judge([other(), complete()], whole=False) == NONE          # a turn's end says that none is open


@pytest.mark.parametrize("arguments", ['{"questions": "none"}', "not json", '{"questions": [{"id": 3}]}', "[]"])
def test_a_call_whose_arguments_are_out_of_their_form_still_says_that_a_question_is_open(arguments):
    raw = line("response_item", {"type": "function_call", "name": "request_user_input", "arguments": arguments,
                                 "call_id": "call_q"})
    reading = judge([meta(), started(), raw], whole=True)
    assert reading.state == "pending" and reading.asked.questions == () and reading.asked.ids == ()


def test_a_line_of_the_conversation_that_cannot_be_read_proves_nothing_until_a_turn_begins_after_it(monkeypatch):
    monkeypatch.setattr(codexnative, "LINE_MOST", 2000)
    long = call("call_a", cmd="x" * 3000)
    assert judge([meta(), started(), long], whole=True) == unknown(LINE_UNREAD)
    assert judge([meta(), started(), long, ask()], whole=True) == unknown(LINE_UNREAD)
    assert judge([meta(), started(), long, started("turn-2"), ask()], whole=True).state == "pending"
    broken = b'{"type":"response_item","payload":{"type":"function_call_output"'
    assert judge([meta(), started(), ask(), broken], whole=True) == unknown(LINE_UNREAD)


def test_a_long_line_of_the_programs_own_is_passed_over(monkeypatch):
    monkeypatch.setattr(codexnative, "LINE_MOST", 2000)
    compacted = line("compacted", {"replacement_history": [{"type": "function_call", "call_id": "old"}] * 80})
    assert len(compacted) > 2000
    assert judge([meta(), started(), ask(), compacted], whole=True).state == "pending"


def test_words_of_the_sessions_own_that_spell_a_line_begin_no_turn_and_end_none():
    said = output("call_a", json.dumps({"type": "event_msg", "payload": {"type": "task_complete"}}))
    reading = judge([meta(), started(), ask(), call("call_a"), said], whole=True)
    assert reading.state == "pending"


def test_the_output_of_a_call_is_found_by_its_id():
    lines = captured("question/answered")
    assert json.loads(result_of(lines, "call_fixture_q1")) == {
        "answers": {"colour": {"answers": ["Blue (Recommended)"]}}}
    assert result_of(lines, "call_other") is None
    assert result_of(captured("question_escape/after_escape"), "call_fixture_q3").startswith("aborted by user")
    assert result_of([custom("c"), custom_output("c")], "c") == ""   # an output that is no text is one all the same


# The file.

def test_a_first_read_looks_as_far_back_as_the_newest_turn_began(tmp_path):
    padding = [other(size=200_000) for _ in range(20)]               # 4 MB between the call and the record's end
    path = write(tmp_path, meta(), started("old"), complete("old"), started(), ask(), *padding)
    reading, lines = read_record(path, os.lstat(path))
    assert reading.state == "pending" and ask() in lines and started("old") not in lines


def test_a_first_read_past_its_bound_is_unknown_and_never_none(tmp_path, monkeypatch):
    monkeypatch.setattr(codexnative, "FIRST_MOST", 300_000)
    path = write(tmp_path, meta(), started(), ask(), *[other(size=100_000) for _ in range(5)])
    assert read_record(path, os.lstat(path))[0] == unknown(TURN_UNREAD)
    small = write(tmp_path, meta(), other(size=1000), name="rollout-2026-12-06T13-03-02-" + OTHER_ID + ".jsonl")
    assert read_record(small, os.lstat(small))[0] == NONE             # a whole record that holds no turn


def looked(records, **held):
    """Give `records` the look's word of each session: its process's pid and the names that it holds open."""
    records._looked = {session_id: ("4242", tuple(str(name) for name in names)) for session_id, names in held.items()}


def test_after_the_first_read_only_what_is_new_is_read(tmp_path, monkeypatch):
    path = write(tmp_path, meta(), started(), ask())
    records = CodexRecords((tmp_path,))
    looked(records, **{SID: [path]})
    assert records.read(CODEX).state == "pending"
    monkeypatch.setattr(codexnative, "_start", lambda *_: pytest.fail("the record was looked through again"))
    assert records.read(CODEX).state == "pending"                    # nothing new: nothing read
    with open(path, "ab") as file:
        file.write(chosen("call_q", colour="Green")[:40])            # a line that is still being written
    assert records.read(CODEX).state == "pending"
    with open(path, "ab") as file:
        file.write(chosen("call_q", colour="Green")[40:] + b"\n")
    assert records.read(CODEX) == NONE
    with open(path, "ab") as file:
        file.write(complete() + b"\n" + started("turn-2") + b"\n" + ask("call_r") + b"\n")
    assert records.read(CODEX).asked.call_id == ASK_CALL + "call_r"


def test_a_first_read_that_found_no_turn_reads_on_from_the_records_end(tmp_path, monkeypatch):
    monkeypatch.setattr(codexnative, "FIRST_MOST", 300_000)
    path = write(tmp_path, meta(), started(), ask(), *[other(size=100_000) for _ in range(5)])
    records = CodexRecords((tmp_path,))
    looked(records, **{SID: [path]})
    assert records.read(CODEX) == unknown(TURN_UNREAD)
    with open(path, "ab") as file:
        file.write(other() + b"\n")
    assert records.read(CODEX) == unknown(TURN_UNREAD)               # still no word of where the turn began
    with open(path, "ab") as file:
        file.write(chosen("call_q", colour="Blue") + b"\n" + complete() + b"\n")
    assert records.read(CODEX) == NONE


def test_another_file_and_a_shorter_one_are_read_as_a_first(tmp_path):
    path = write(tmp_path, meta(), started(), ask())
    records = CodexRecords((tmp_path,))
    looked(records, **{SID: [path]})
    assert records.read(CODEX).state == "pending"
    path.unlink()
    again = write(tmp_path, meta(), started(), call("call_a"))
    assert records.read(CODEX).waiting[0][0] == "call_a"
    again.write_bytes(meta() + b"\n")
    assert records.read(CODEX) == NONE


# Which file is the record.

def test_the_record_is_the_rollout_that_the_sessions_own_process_holds_open(tmp_path):
    named = write(tmp_path, meta(), started(), complete())            # the file that the catalog's id names
    held = write(tmp_path / "elsewhere", meta(OTHER_ID), started(), ask(),
                 name=f"rollout-2026-12-06T13-03-16-{OTHER_ID}.jsonl")
    records = CodexRecords((tmp_path,))
    looked(records, **{SID: [held, tmp_path / "notes.jsonl"]})        # and a file that is no rollout by its name
    assert records.read(CODEX).state == "pending"
    assert records.find(CODEX)[0] == held and named != held


def test_of_several_rollouts_held_open_the_one_that_the_catalog_names_is_the_record(tmp_path):
    own = write(tmp_path, meta(), started(), ask())
    child = write(tmp_path, meta(OTHER_ID), started(), complete(),
                  name=f"rollout-2026-12-06T13-03-16-{OTHER_ID}.jsonl")
    records = CodexRecords((tmp_path,))
    looked(records, **{SID: [child, own]})
    assert records.find(CODEX)[0] == own
    stranger = dataclasses.replace(CODEX, codex_session_id="01a24d2c-0000-7000-8000-000000000000")
    assert records.find(stranger) == unknown(HELD + "several")
    assert records.find(dataclasses.replace(CODEX, codex_session_id=None)) == unknown(HELD + "several")


def test_with_no_rollout_held_open_the_name_settles_it_only_to_exactly_one_file(tmp_path):
    records = CodexRecords((tmp_path / "a", tmp_path / "b"))
    assert records.find(CODEX) == unknown("no-file")                  # none anywhere: no record yet
    one = write(tmp_path / "a", meta(), started(), ask())
    assert records.find(CODEX)[0] == one and records.read(CODEX).state == "pending"
    write(tmp_path / "b", meta(), started(), complete(), day="2026/12/05")
    assert records.find(CODEX) == unknown(HELD + "several")           # two of that name: never a guess
    assert records.find(dataclasses.replace(CODEX, codex_session_id=None)) == unknown("no-file")
    assert records.find(dataclasses.replace(CODEX, codex_session_id="../../etc")) == unknown("no-file")


def test_a_file_that_is_no_rollout_of_this_users_is_not_taken(tmp_path):
    records = CodexRecords((tmp_path,))
    real = write(tmp_path / "real", meta(), started(), ask())
    link = tmp_path / "sessions" / "2026" / "12" / "06" / NAME
    link.parent.mkdir(parents=True)
    link.symlink_to(real)
    looked(records, **{SID: [link]})
    assert records.find(CODEX) == unknown(HELD + "link")
    link.unlink()
    headless = write(tmp_path, started(), ask())
    looked(records, **{SID: [headless]})
    assert records.find(CODEX) == unknown(HELD + "no-header")
    headless.unlink()
    looked(records, **{SID: [tmp_path / "sessions" / "2026" / "12" / "06" / ("gone-" + NAME)]})
    assert records.find(CODEX) == unknown("no-file")                  # a name that is no file: the look says nothing


def test_the_look_asks_for_the_process_named_codex_under_the_sessions_pane(tmp_path):
    ctx = make_ctx(tmp_path / "state")
    path = write(tmp_path, meta(), started(), ask())
    asked = []

    async def run_text(argv, *, timeout, env=None, quiet=False):
        asked.append(list(argv))
        if argv == piheld.panes_argv():
            return TextResult(0, f"{TMUX}\t11\t500\nother\t11\t900\n", False)
        if argv == piheld.ps_argv():
            return TextResult(0, "500 1 zsh\n501 500 /nix/store/x/bin/codex\n502 501 codex-code-mode-host\n"
                                 "900 1 pi\n", False)
        assert argv == piheld.lsof_argv(["501"])
        return TextResult(0, f"p501\nf41\nn{path}\nf42\nn/dev/null\n", False)
    ctx.run_text = run_text
    records = CodexRecords((tmp_path / "nowhere",))
    run(records.look(ctx, [CODEX]))
    assert len(asked) == 3 and records.find(CODEX)[0] == path
    assert records.source(SID, records.find(CODEX)) == ("501", str(path))


# The reader's round.

def reader(tmp_path, *sessions, **more):
    ctx = make_ctx(tmp_path / "state")
    ctx.catalog = Catalog(sessions[0])
    ctx.catalog.listed = {session.id: session for session in sessions}
    ctx.sources = FakeSources(now=CTX_NOW, sessions=ctx.catalog.listed, hosts=ctx.catalog.hosts(), stewards={})
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=(), **more)
    return ctx


def test_the_readers_round_reads_a_codex_session_of_this_host(tmp_path):
    write(tmp_path / "codex", meta(), started(), ask())
    ctx = reader(tmp_path, CODEX, codex=CodexRecords((tmp_path / "codex",)))
    run(ctx.pinative.refresh_local())
    reading, at = ctx.pinative.readings()[SID]
    assert reading.state == "pending" and reading.asked.call_id == ASK_CALL + "call_q" and at == CTX_NOW


def test_a_reader_with_no_codex_records_and_a_session_of_another_host_read_none(tmp_path):
    write(tmp_path / "codex", meta(), started(), ask())
    ctx = reader(tmp_path, CODEX)
    run(ctx.pinative.refresh_local())
    assert ctx.pinative.readings() == {}
    far = dataclasses.replace(CODEX, host="clio", remote="clio")
    ctx = reader(tmp_path, far, codex=CodexRecords((tmp_path / "codex",)))
    run(ctx.pinative.refresh_local())
    run(ctx.pinative.refresh_remotes())
    assert ctx.pinative.readings() == {}


def test_health_says_a_codex_session_whose_record_cannot_be_read(tmp_path):
    one = write(tmp_path / "a", meta(), started(), ask())
    write(tmp_path / "b", meta(), started(), complete(), day="2026/12/05")
    ctx = reader(tmp_path, CODEX, codex=CodexRecords((tmp_path / "a", tmp_path / "b")))
    run(ctx.pinative.refresh_local())
    assert ctx.pinative.unread_sessions(CTX_NOW + pinative.UNREAD_AFTER_S - 1) == []
    assert ctx.pinative.unread_sessions(CTX_NOW + pinative.UNREAD_AFTER_S) == [
        {"session_id": SID, "host": "hera", "cause": "record_elsewhere", "since": CTX_NOW}]
    (tmp_path / "b" / "sessions" / "2026" / "12" / "05" / NAME).unlink()
    run(ctx.pinative.refresh_local())
    assert ctx.pinative.readings()[SID][0].state == "pending" and one.exists()
    assert ctx.pinative.unread_sessions(CTX_NOW + 2 * pinative.UNREAD_AFTER_S) == []


def test_a_codex_session_with_no_record_is_unread_only_once_it_was_seen_at_work(tmp_path):
    idle = reader(tmp_path, CODEX, codex=CodexRecords((tmp_path / "none",)))
    run(idle.pinative.refresh_local())
    assert idle.pinative.readings()[SID][0] == unknown("no-file")
    assert idle.pinative.unread_sessions(CTX_NOW + pinative.UNREAD_AFTER_S) == []
    busy = dataclasses.replace(CODEX, status="running")
    worked = reader(tmp_path, busy, codex=CodexRecords((tmp_path / "none",)))
    run(worked.pinative.refresh_local())
    assert worked.pinative.unread_sessions(CTX_NOW + pinative.UNREAD_AFTER_S) == [
        {"session_id": SID, "host": "hera", "cause": "no_record", "since": CTX_NOW}]
