"""Claude Code's own record of an open question (the contracts' C8.14): the `AskUserQuestion` call of a Claude
session that no result answers yet, read from the session's transcript and never from its screen. The files here are
made from the structure that the reconnaissance of real transcripts found; no test reads a real transcript."""
import dataclasses
import json
import os
import sys
import types
from pathlib import Path

import pytest

from agent_inbox.clock import FakeClock
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.catalog import HostState, parse_session
from agent_inbox.readers.claudenative import (LINE_MOST, REMOTE_SENT_BYTES, TAIL_BYTES, Asked, Question, judge,
                                              read_local, remote_path_ok)
from agent_inbox.readers.pinative import NONE, REMOTE_SCRIPT, PiNative, Reading, remote_argv, remote_readings
from agent_inbox.readers.run import RunResult, run_json
from tests.helpers import fake_runner, run

FIX = Path(__file__).parent / "fixtures"
SID = "1a2b3c4d-1794000600"  # an agent-deck session id
OTHER = "2b3c4d5e-1794000700"
CLAUDE_ID = "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a"  # a Claude session id: its transcript's name
T0 = 1794090010.0
AT = "2026-11-30T02:10:00.000Z"
BASE = parse_session(json.loads((FIX / "catalog_list.json").read_text())[0], "hera", None)
QUESTIONS = [{"question": "Which store?", "header": "Store",
              "options": [{"label": "SQLite", "description": "One file."}, {"label": "Postgres", "description": ""}],
              "multiSelect": False}]


def ask(call_id="toolu_q", questions=None, **more):
    return {"type": "tool_use", "id": call_id, "name": "AskUserQuestion",
            "input": {"questions": QUESTIONS if questions is None else questions, **more}}


def tool(call_id="toolu_a", name="Bash"):
    return {"type": "tool_use", "id": call_id, "name": name, "input": {"command": "ls"}}


def asst(block, mid="msg_1", *, sidechain=False, at=AT, stop=None, **more):
    return {"parentUuid": os.urandom(8).hex(), "isSidechain": sidechain, "type": "assistant", "sessionId": CLAUDE_ID,
            "message": {"id": mid, "type": "message", "role": "assistant", "model": "m", "content": [block],
                        "stop_reason": stop}, "uuid": os.urandom(8).hex(), "timestamp": at, **more}


def text(words="Let me ask."):
    return {"type": "text", "text": words}


def result(call_id="toolu_q", *, error=False, sidechain=False, content="SQLite", **more):
    entry = {"parentUuid": os.urandom(8).hex(), "isSidechain": sidechain, "type": "user", "sessionId": CLAUDE_ID,
             "message": {"role": "user", "content": [{"tool_use_id": call_id, "type": "tool_result",
                                                      "content": content, "is_error": error}]},
             "uuid": os.urandom(8).hex(), "timestamp": AT,
             "toolUseResult": "interrupted" if error else {"questions": [], "answers": {"Which store?": "SQLite"}}}
    if error:
        entry["toolDenialKind"] = "interrupted"
    return {**entry, **more}


def prompt(words="Go on.", **more):
    return {"parentUuid": None, "isSidechain": False, "type": "user", "sessionId": CLAUDE_ID,
            "message": {"role": "user", "content": words}, "uuid": os.urandom(8).hex(), "timestamp": AT, **more}


def noise(kind="last-prompt", **more):
    return {"type": kind, "sessionId": CLAUDE_ID, "lastPrompt": "Go on.", **more}


def blob(*blocks, role="assistant"):
    """An `api-request-blob` line: it carries COPIES of content blocks, which are no line of the conversation."""
    return {"type": "api-request-blob", "sessionId": CLAUDE_ID,
            "request": {"messages": [{"role": role, "content": list(blocks)}]}}


def lines(*entries):
    return [json.dumps(one, separators=(",", ":")).encode() for one in entries]


def judged(*entries, whole=True):
    return judge(lines(*entries), whole=whole)


# The reading of a transcript's lines.

def test_the_call_is_found_among_the_noise_lines_with_its_questions_in_order():
    reading = judged(noise("custom-title"), prompt(), noise("mode"), asst(text()), asst(ask()),
                     noise("last-prompt"), noise("permission-mode"), noise("system", subtype="turn_duration"))
    assert reading.state == "pending"
    assert reading.asked == Asked("toolu_q", 1796004600.0, (Question("Which store?", "Store", (
        ("SQLite", "One file."), ("Postgres", None)), False),))


def test_a_copy_of_a_call_or_of_a_result_in_an_api_request_line_is_not_taken_for_the_real_one():
    assert judged(prompt(), blob(ask())) == NONE                       # a copy of a call opens nothing
    copied = blob({"type": "tool_result", "tool_use_id": "toolu_q", "content": "SQLite"}, role="user")
    assert judged(prompt(), asst(ask()), copied).state == "pending"    # and a copy of its result answers nothing
    typed = {**blob(ask()), "request": {"type": "assistant", "messages": [asst(ask("toolu_x"))]}}
    assert judged(prompt(), typed) == NONE                             # whatever it nests: its own type is the line's


def test_results_of_sibling_calls_appended_while_the_question_is_open_do_not_answer_it():
    batch = [asst(text()), asst(ask()), asst(tool("toolu_a")), asst(tool("toolu_b", "Read"))]
    open_ = judged(prompt(), *batch, result("toolu_a", content="x"), noise(), result("toolu_b", content="y"), noise())
    assert open_.state == "pending" and open_.asked.call_id == "toolu_q"
    assert judged(prompt(), *batch, result("toolu_a"), result("toolu_q"), result("toolu_b")) == NONE


def test_an_answered_call_and_a_dismissed_one_are_pending_no_more():
    assert judged(prompt(), asst(ask()), noise(), result()) == NONE
    assert judged(prompt(), asst(ask()), noise(), result(error=True)) == NONE
    assert judged(prompt(), asst(ask()), result("toolu_other")).state == "pending"


def test_a_sidechain_line_is_no_line_of_the_sessions_own_conversation():
    assert judged(prompt(), asst(ask(), sidechain=True)) == NONE                       # a subagent's question
    still = judged(prompt(), asst(ask()), asst(text(), "msg_sub", sidechain=True), result(sidechain=True))
    assert still.state == "pending"                                                    # nor its turns, nor its results


def test_the_models_next_message_ends_a_call_that_no_result_names_and_a_prompt_ends_none():
    assert judged(prompt(), asst(ask()), asst(text("And so."), "msg_2")) == NONE      # the session went on
    # A prompt proves nothing: whether a line of that form can be added while the box stands is not known.
    assert judged(prompt(), asst(ask()), prompt("Never mind.")).state == "pending"
    again = judged(prompt(), asst(ask()), result(), asst(ask("toolu_r"), "msg_2"))
    assert again.state == "pending" and again.asked.call_id == "toolu_r"


def test_a_line_that_the_program_adds_for_itself_ends_nothing():
    meta = prompt("<system-reminder>note</system-reminder>", isMeta=True)
    assert judged(prompt(), asst(ask()), meta, noise("queue-operation"), noise("file-history-snapshot")
                  ).state == "pending"


def test_of_two_questions_asked_together_the_first_that_no_result_names_is_given():
    two = [asst(ask("toolu_q1")), asst(ask("toolu_q2", [{**QUESTIONS[0], "question": "Second?"}]))]
    assert judged(prompt(), *two).asked.call_id == "toolu_q1"
    assert judged(prompt(), *two, result("toolu_q1")).asked.questions[0].question == "Second?"
    assert judged(prompt(), *two, result("toolu_q2"), result("toolu_q1")) == NONE


def test_a_call_of_several_questions_gives_each_with_its_header_its_options_and_whether_it_takes_several():
    several = [QUESTIONS[0], {"question": "Which days?", "header": "Days", "multiSelect": True,
                              "options": [{"label": "Mon", "description": "x", "preview": "p" * 50}, "Tue",
                                          {"description": "no label"}, 7]},
               {"question": "No options?"}, {"header": "no question"}, "nothing"]
    asked = judged(prompt(), asst(ask(questions=several))).asked
    assert asked.questions == (
        Question("Which store?", "Store", (("SQLite", "One file."), ("Postgres", None)), False),
        # each option's preview beside it, by its place; an option in no form is not kept, only that there is one
        Question("Which days?", "Days", (("Mon", "x"), ("Tue", None)), True, previews=("p" * 50, None),
                 unlisted=True),
        Question("No options?", None, (), False))
    assert (asked.questions[0].previews, asked.questions[0].unlisted) == ((), False)
    odd = judged(prompt(), asst(ask(questions=[{"question": "Which?", "options": "SQLite"},
                                               {"question": "And?", "options": [{"label": "a", "preview": ""}]}])))
    assert [(one.options, one.previews, one.unlisted) for one in odd.asked.questions] == [
        ((), (), True), ((("a", None),), (), False)]


def test_arguments_out_of_their_form_still_say_that_a_question_is_open():
    for bad in ({"questions": "x"}, {"questions": []}, {}, "x"):
        block = {"type": "tool_use", "id": "toolu_q", "name": "AskUserQuestion", "input": bad}
        assert judged(prompt(), asst(block)).asked == Asked("toolu_q", 1796004600.0, ())
    nameless = {"type": "tool_use", "id": "", "name": "AskUserQuestion", "input": {}}
    assert judged(prompt(), asst(nameless), asst({"type": "tool_use", "name": "AskUserQuestion"})) == NONE
    assert judged(prompt(), asst(ask(), at="yesterday")).asked.asked_at is None


def test_a_line_of_900_kb_before_the_call_and_one_after_it_are_read_as_any_other():
    big_noise = blob({"type": "text", "text": "x" * 900_000})
    big_result = result("toolu_a", content="y" * 900_000)
    assert len(lines(big_noise)[0]) > 900_000 and len(lines(big_result)[0]) < LINE_MOST
    reading = judged(prompt(), big_noise, asst(ask()), asst(tool("toolu_a")), big_result, big_noise, noise())
    assert reading.state == "pending" and reading.asked.call_id == "toolu_q"
    assert judged(prompt(), big_noise, asst(ask()), big_result, result()) == NONE


def test_compaction_stays_in_the_file_and_its_lines_end_no_question_and_hide_none():
    boundary = {"type": "system", "subtype": "compact_boundary", "parentUuid": None, "sessionId": CLAUDE_ID}
    summary = prompt("This session is being continued from a previous conversation.", isCompactSummary=True)
    assert judged(prompt(), asst(ask()), boundary).state == "pending"
    after = judged(prompt(), asst(ask("toolu_old")), result("toolu_old"), boundary, summary, asst(ask(), "msg_9"))
    assert after.state == "pending" and after.asked.call_id == "toolu_q"


def test_a_file_that_its_session_has_left_for_another_holds_no_open_question():
    left = {"type": "continued-in", "continuedInSessionId": "5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b"}
    assert judged(prompt(), asst(ask()), left) == NONE
    assert judged(asst(ask()), left, whole=False) == NONE


# A tail that does not begin the file.

def test_a_call_in_the_tail_is_pending_whether_or_not_its_turn_began_in_the_tail():
    assert judged(asst(ask()), noise(), whole=False).state == "pending"
    assert judged(result("toolu_a"), asst(ask()), result("toolu_b"), whole=False).state == "pending"


def test_a_tail_that_does_not_show_where_the_newest_turn_began_proves_no_absence():
    # The call's line may stand just before the tail: its siblings' results are all that the tail holds.
    doubt = Reading("unknown", None, "no-turn-start")
    assert judged(result("toolu_a", content="x"), noise(), result("toolu_b"), whole=False) == doubt
    assert judged(asst(tool("toolu_b")), result("toolu_b"), whole=False) == doubt      # a later line of the same turn
    assert judged(result("toolu_a"), asst(text("Done."), "msg_2"), whole=False) == doubt
    assert judged(noise(), noise("mode"), whole=False) == doubt
    assert judged(whole=False) == doubt
    assert judged(whole=True) == NONE and judged(noise(), whole=True) == NONE          # a whole file hides nothing


def test_a_tail_in_which_a_turn_begins_says_none_for_every_call_before_it():
    assert judged(asst(tool("toolu_old"), "msg_0"), asst(text(), "msg_1"), whole=False) == NONE
    assert judged(asst(tool("toolu_old"), "msg_0"), result("toolu_old"), asst(tool(), "msg_1"), result("toolu_a"),
                  whole=False) == NONE
    doubt = Reading("unknown", None, "no-turn-start")
    # A result alone begins no turn: with tools run as they stream, one may stand before a later call of its turn.
    assert judged(result("toolu_a"), asst(tool("toolu_b")), whole=False) == doubt
    # Nor does a prompt, or a line in its form, show where one begins.
    assert judged(result("toolu_old"), prompt(), whole=False) == doubt
    assert judged(result("toolu_old"), prompt(), asst(tool()), result("toolu_a"), whole=False) == doubt


def test_a_message_that_the_model_ended_by_itself_called_no_tool_so_nothing_is_open():
    assert judged(result("toolu_old"), asst(text("Done."), stop="end_turn"), whole=False) == NONE
    assert judged(result("toolu_old"), asst(text("Done."), stop="end_turn"), prompt(), noise(), whole=False) == NONE
    assert judged(result("toolu_old"), asst(text("Done."), stop="tool_use"), whole=False).state == "unknown"
    # A call whose line the tail holds is pending whatever its message says of itself.
    assert judged(asst(ask(), stop="end_turn"), whole=False).state == "pending"
    # And the next turn is judged for itself.
    assert judged(asst(text(), "msg_0", stop="end_turn"), prompt(), asst(ask(), "msg_1")).state == "pending"


BAD = [b'{"type":"user","message":{"role":"user","content":"' + b"x" * LINE_MOST + b'"}}', b'{"type":"user" not json',
       b'[{"type":"user"}]', b'"type":"assistant"', b'\xff{"type": "user"}', b'{"type":"assistant"}',
       b'{"type":"user","message":7}', b'{"type":"assistant","message":{"content":[]}}',
       b'{"type":"assistant","message":{"id":"","content":[]}}', b'{"type":"user","message":{"content":7}}',
       b'{"type" :\t"user"']


@pytest.mark.parametrize("bad", BAD, ids=range(len(BAD)))
def test_a_line_of_the_conversation_that_cannot_be_read_proves_nothing_until_a_later_turn_begins(bad):
    doubt = Reading("unknown", None, "bad-line")
    assert judge([*lines(prompt(), asst(ask())), bad], whole=True) == doubt      # it may have been the call's result
    hidden = judge([*lines(prompt()), bad, *lines(asst(tool()))], whole=True)
    assert hidden == doubt                                                 # or a call of the turn that follows it
    assert judge([*lines(prompt()), bad, *lines(asst(tool(), "msg_1"), result("toolu_a"))], whole=True) == doubt
    assert judge([*lines(asst(text(), "msg_0")), bad, *lines(result("toolu_a"), asst(tool(), "msg_1"))],
                 whole=True) == doubt                                      # a result between them begins nothing
    cleared = judge([*lines(prompt()), bad, *lines(asst(tool(), "msg_1"), result("toolu_a"), asst(ask(), "msg_2"))],
                    whole=True)
    assert cleared.state == "pending"                                      # a later turn is read as it stands
    assert judge([bad, *lines(asst(text(), "msg_1"), asst(text(), "msg_2"))], whole=True) == NONE
    assert judge([*lines(asst(text(), "msg_1")), bad, *lines(asst(text(), "msg_1"), asst(text(), "msg_2"))],
                 whole=True) == NONE                                       # a line of the old turn stands between
    assert judge([bad, *lines(asst(text(), stop="end_turn"))], whole=True) == NONE     # a message ended by itself
    assert judge([*lines(asst(text(), stop="end_turn")), bad], whole=True) == doubt


def test_a_line_that_holds_no_mark_of_the_conversation_is_the_programs_own_whatever_it_is():
    for other in (b"{not json", b"[1, 2]", b"7", b"\xff\xfe", b'{"type":"assistant-like"}', b'{"type":"usr"}',
                  b'{"role":"assistant","content":[]}', b"x" * 300_000):
        assert judge([*lines(prompt(), asst(ask())), other], whole=True).state == "pending", other[:30]
        assert judge([*lines(prompt(), asst(text())), other], whole=True) == NONE, other[:30]
    as_text = [line.decode() for line in lines(prompt(), asst(ask()))]
    assert judge([*as_text, "{not json"], whole=True).state == "pending"   # a remote's lines are text
    assert judge([*as_text, '{"type":"user"'], whole=True).state == "unknown"


def test_the_marks_that_this_reader_looks_for_are_those_that_the_remote_script_keeps():
    import re
    grep = re.search(r"grep -a -E '([^']+)'", REMOTE_SCRIPT).group(1)
    assert grep.replace("[[:space:]]", chr(92) + "s").replace("(assistant", "(?:assistant") == claudenative.SPOKEN
    for size in (TAIL_BYTES, REMOTE_SENT_BYTES):
        assert str(size) in REMOTE_SCRIPT
    assert str(TAIL_BYTES - 1) in REMOTE_SCRIPT and LINE_MOST == TAIL_BYTES


# The path that a listing gives.

UUID = CLAUDE_ID
TREE = "/Users/dev/.config/claude"
GOOD = [f"{TREE}/positron/projects/-Users-dev-src-sys-agent-mail/{UUID}.jsonl",
        f"/home/dev/.claude/projects/-home-dev-src/{UUID}.jsonl",
        f"/home/d.e_v/.config/claude/projects/a+b@c/{UUID}.jsonl", f"/Users/dev/.claude/{UUID}.jsonl"]
HOSTILE = [f"{TREE}/projects/../../.ssh/{UUID}.jsonl", f"{TREE}/./{UUID}.jsonl", f"{TREE[1:]}/projects/{UUID}.jsonl",
           f"~/.config/claude/projects/{UUID}.jsonl", f"{TREE}/projects/x/{UUID}.jsonl; rm -rf /",
           f"{TREE}/$(id)/{UUID}.jsonl", f"{TREE}/`id`/{UUID}.jsonl", f"{TREE}/a b/{UUID}.jsonl",
           f"{TREE}/a'b/{UUID}.jsonl", f'{TREE}/a"b/{UUID}.jsonl', f"{TREE}/a\nb/{UUID}.jsonl",
           f"{TREE}/a:b/{UUID}.jsonl", f"{TREE}/a*b/{UUID}.jsonl", f"{TREE}/a\\b/{UUID}.jsonl", f"{TREE}//{UUID}.jsonl",
           f"{TREE}/projects/{UUID}.jsonl/", f"/Users/dev/.config/other/projects/{UUID}.jsonl",
           f"/Users/dev/claude/projects/{UUID}.jsonl", f"/etc/{UUID}.jsonl", f"{TREE}/projects/auth.json",
           f"{TREE}/projects/notes.jsonl", f"{TREE}/projects/{UUID.upper()}.jsonl", f"{TREE}/projects/{UUID}.jsonl.bak",
           f"{TREE}/projects/x{UUID}.jsonl", f"{TREE}/projects/caf\u00e9/{UUID}.jsonl",
           f"-oProxyCommand=x/.claude/{UUID}.jsonl", f"/.config/claude/{UUID}.jsonl\x00", "", "/",
           f"{TREE}/{'a' * 2000}/{UUID}.jsonl", f"{TREE}/-rf/{UUID}.jsonl x", f"{TREE}/projects/{UUID}.jsonl\n",
           f"{TREE}/a&b/{UUID}.jsonl", f"{TREE}/a|b/{UUID}.jsonl", f"{TREE}/a>b/{UUID}.jsonl",
           f"{TREE}/a?b/{UUID}.jsonl", f"{TREE}/a[b]/{UUID}.jsonl", f"{TREE}/a~b/{UUID}.jsonl",
           f"{TREE}/a#b/{UUID}.jsonl", f"{TREE}/a%b/{UUID}.jsonl",
           f"{TREE}/a=b/{UUID}.jsonl", f"{TREE}/a,b/{UUID}.jsonl", f"{TREE}/a{{b}}/{UUID}.jsonl",
           f"{TREE}/a!b/{UUID}.jsonl", f"{TREE}/a\tb/{UUID}.jsonl", f"{TREE}/.."]


@pytest.mark.parametrize("path", GOOD)
def test_a_transcript_path_of_claudes_own_tree_may_go_to_a_remote_shell(path):
    assert remote_path_ok(path)


@pytest.mark.parametrize("path", HOSTILE, ids=range(len(HOSTILE)))
def test_no_other_path_reaches_a_remote_shell(path):
    assert not remote_path_ok(path)
    assert remote_argv("builder@clio", {}, {SID: (None, path)}) is None


def test_a_path_that_is_no_text_is_refused():
    for path in (None, 7, ["x"], b"/x"):
        assert not remote_path_ok(path)


# A session of this host.

def write(root, entries=(), *, name=f"{CLAUDE_ID}.jsonl", project="-work-project", raw=None):
    directory = root / "projects" / project
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / name
    path.write_bytes(b"".join(line + b"\n" for line in lines(*entries)) if raw is None else raw)
    return path


def local(path, root, claude_id=CLAUDE_ID):
    return read_local(str(path), (root,), claude_id)[0]


def answer_line(call_id="toolu_q", answers=None, **more):
    """The line of an answered dialog as Claude Code 2.1.329 writes it: the call's `tool_result`, and the line's
    own `toolUseResult` with each question's answer."""
    answers = {"Which store?": "Postgres"} if answers is None else answers
    return result(call_id, content='Your questions have been answered: "Which store?"="Postgres".',
                  toolUseResult={"questions": QUESTIONS, "answers": answers, "annotations": {}}, **more)


def test_the_result_of_a_call_is_its_own_lines_answers_and_the_newest_of_them():
    from agent_inbox.readers.claudenative import result_of
    assert result_of(lines(prompt(), asst(ask())), "toolu_q") is None
    told = lines(prompt(), asst(ask()), answer_line(), noise())
    assert result_of(told, "toolu_q") == {"answers": {"Which store?": "Postgres"}, "error": False}
    assert result_of([line.decode() for line in told], "toolu_q") == result_of(told, "toolu_q")
    assert result_of(told, "toolu_other") is None
    # a sidechain's line, a copy in a line of the program's own, and a result of another call say nothing of it
    assert result_of(lines(asst(ask()), answer_line(sidechain=True), blob(answer_line()["message"]["content"][0],
                                                                         role="user"), answer_line("toolu_b")),
                     "toolu_q") is None
    # a dismissal, and answers out of their form, give none; the block's own error is kept
    assert result_of(lines(result(error=True)), "toolu_q") == {"answers": None, "error": True}
    for odd in ({"answers": ["Postgres"]}, {"answers": {"Which store?": 2}}, {"answers": None}, "text", None):
        assert result_of(lines(result(toolUseResult=odd)), "toolu_q") == {"answers": None, "error": False}
    newest = lines(answer_line(), answer_line(answers={"Which store?": "SQLite"}))
    assert result_of(newest, "toolu_q")["answers"] == {"Which store?": "SQLite"}
    assert result_of([b"x" * 10, b'{"type":"user" not json', *told], "toolu_q")["answers"] == {"Which store?": "Postgres"}


def test_a_record_read_afresh_gives_the_reading_and_the_lines_that_it_was_judged_by(tmp_path):
    from agent_inbox.readers.claudenative import read_record, result_of
    path = write(tmp_path, [prompt(), asst(ask()), noise()])
    reading, tail = read_record(str(path), (tmp_path,), CLAUDE_ID)
    assert reading.state == "pending" and reading == local(path, tmp_path) and len(tail) == 3
    assert result_of(tail, "toolu_q") is None
    write(tmp_path, [prompt(), asst(ask()), answer_line()])
    reading, tail = read_record(str(path), (tmp_path,), CLAUDE_ID)
    assert reading == NONE and result_of(tail, "toolu_q")["answers"] == {"Which store?": "Postgres"}
    # no file, no lines; and a file that is read gives its lines whatever its reading
    assert read_record(str(tmp_path / "projects" / "p" / f"{NEW_ID}.jsonl"), (tmp_path,), None)[1] == []
    write(tmp_path, raw=b'{"type":"user" not json\n' + lines(answer_line())[0] + b"\n")
    reading, tail = read_record(str(path), (tmp_path,), CLAUDE_ID)
    assert reading.state == "unknown" and result_of(tail, "toolu_q")["answers"] == {"Which store?": "Postgres"}


def test_a_remote_record_read_afresh_gives_the_reading_and_the_lines_sent():
    from agent_inbox.readers.claudenative import result_of
    from agent_inbox.readers.pinative import remote_claude_record
    path = f"/home/dev/.claude/projects/p/{CLAUDE_ID}.jsonl"
    reading, tail = remote_claude_record(answered({SID: part(prompt(), asst(ask()))}), SID, path)
    assert reading.state == "pending" and len(tail) == 2
    reading, tail = remote_claude_record(answered({SID: part(prompt(), asst(ask()), answer_line())}), SID, path)
    assert reading == NONE and result_of(tail, "toolu_q")["answers"] == {"Which store?": "Postgres"}
    for failed in (answered({SID: part(prompt())}, code=255), answered({SID: {"state": "missing"}}), answered({}),
                   RunResult(None, None, 0, "", True), answered({SID: {**part(prompt()), "state": "unchanged"}})):
        reading, tail = remote_claude_record(failed, SID, path)
        assert reading.state == "unknown" and tail == []


def test_a_local_sessions_open_question_is_read_from_its_transcript(tmp_path):
    path = write(tmp_path, [prompt(), asst(ask()), noise()])
    reading, identity = read_local(str(path), (tmp_path,), CLAUDE_ID)
    assert reading.state == "pending" and reading.asked.questions[0].question == "Which store?"
    listed = path.stat()
    assert identity == (listed.st_dev, listed.st_ino, listed.st_size, listed.st_mtime_ns)
    assert claudenative.file_identity(str(path), (tmp_path,)) == identity
    write(tmp_path, [prompt(), asst(ask()), noise(), result()])
    assert local(path, tmp_path) == NONE


def test_a_call_outside_the_tail_is_not_claimed_and_not_denied_until_a_later_turn_begins(tmp_path, monkeypatch):
    monkeypatch.setattr(claudenative, "TAIL_BYTES", 64 * 1024)
    filler = [result(f"toolu_{n}", content="x" * 4000) for n in range(40)]
    path = write(tmp_path, [prompt(), asst(ask()), *filler])               # its siblings' results fill the tail
    assert path.stat().st_size > 64 * 1024
    assert local(path, tmp_path) == Reading("unknown", None, "no-turn-start")
    write(tmp_path, [prompt(), asst(ask()), *filler, result(), asst(tool(), "msg_2")])
    assert local(path, tmp_path).state == "unknown"                         # one turn's lines alone: still no start
    write(tmp_path, [prompt(), asst(ask()), *filler, result(), asst(text("Done."), "msg_2", stop="end_turn")])
    assert local(path, tmp_path) == NONE                                    # the session went on and came to rest
    write(tmp_path, [prompt(), asst(ask()), *filler, result(), asst(tool(), "msg_2"), result("toolu_a"),
                     asst(tool("toolu_c"), "msg_3")])
    assert local(path, tmp_path) == NONE                                    # or went on working
    write(tmp_path, [prompt(), asst(ask("toolu_old")), *filler, result("toolu_old"), asst(ask(), "msg_2")])
    assert local(path, tmp_path).asked.call_id == "toolu_q"


def cut_line(size):
    """A result's line of `size` bytes and more whose own `type` stands at its end, so that what is left of it
    after a cut still holds the mark of a line of the conversation."""
    return {"message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "toolu_a",
                                                     "content": "x" * size}]}, "type": "user"}


def test_the_line_that_a_tail_begins_inside_is_dropped_and_not_taken_for_one_that_cannot_be_read(tmp_path, monkeypatch):
    monkeypatch.setattr(claudenative, "TAIL_BYTES", 64 * 1024)
    path = write(tmp_path, [prompt(), cut_line(80_000), asst(ask())])
    assert local(path, tmp_path).state == "pending"


def test_a_line_still_being_written_is_not_read(tmp_path):
    whole = b"".join(line + b"\n" for line in lines(prompt(), asst(ask())))
    path = write(tmp_path, raw=whole + lines(result())[0][:60])
    assert local(path, tmp_path).state == "pending"
    write(tmp_path, raw=whole + lines(result())[0] + b"\n")
    assert local(path, tmp_path) == NONE


NEW_ID = "5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b"


def test_a_stale_path_is_never_read_and_the_sessions_file_is_looked_for_by_its_id(tmp_path):
    # After /clear, /branch or a forked resume the session has a new id and a new file; where agent-deck names the
    # new id before the new path, the old file is one that nobody writes any more.
    path = write(tmp_path, [prompt(), asst(ask())])
    assert local(path, tmp_path, NEW_ID) == Reading("unknown", None, "no-file")      # the new file is not there yet
    assert local(path, tmp_path, None).state == "pending"                   # a listing that names no id says nothing
    fresh = write(tmp_path, [prompt(), asst(text("Fresh."), stop="end_turn")], name=f"{NEW_ID}.jsonl")
    reading, identity = read_local(str(path), (tmp_path,), NEW_ID)
    assert reading == NONE and identity[1] == fresh.stat().st_ino            # the new id's file, and not the old one


@pytest.mark.parametrize("path", [None, "", 7])
def test_a_session_with_no_transcript_path_and_no_claude_session_has_no_reading(tmp_path, path):
    write(tmp_path, [prompt(), asst(ask())])
    assert read_local(path, (tmp_path,), None) == (Reading("unknown", None, "no-path"), None)
    assert claudenative.file_identity(path, (tmp_path,)) is None


# A session that agent-deck lists with its Claude session and no transcript: its file is found by its name.

@pytest.mark.parametrize("profile", ["", "personal"])
def test_a_session_with_no_transcript_path_is_found_by_its_claude_sessions_name(tmp_path, profile):
    path = write(tmp_path / profile, [prompt(), asst(ask())])
    write(tmp_path / "positron", [prompt()], name=f"{NEW_ID}.jsonl")                 # another session's, elsewhere
    reading, identity = read_local(None, (tmp_path / "elsewhere", tmp_path), CLAUDE_ID)
    listed = path.stat()
    assert reading.state == "pending" and identity == (listed.st_dev, listed.st_ino, listed.st_size,
                                                       listed.st_mtime_ns)
    assert claudenative.file_identity(None, (tmp_path,), CLAUDE_ID) == identity
    assert claudenative.file_identity(None, (tmp_path,), NEW_ID) is not None
    assert claudenative.file_identity(None, (tmp_path,), "6f5e4d3c-2b1a-4f0e-9d8c-7b6a5f4e3d2c") is None


def test_a_name_found_in_more_than_one_place_proves_nothing_but_one_file_under_two_names_is_one(tmp_path):
    first = write(tmp_path / "personal", [prompt(), asst(ask())])
    assert local(None, tmp_path).state == "pending"
    second = write(tmp_path / "positron", [prompt()], project="-other")
    assert local(None, tmp_path) == Reading("unknown", None, "several-files")
    assert claudenative.file_identity(None, (tmp_path,), CLAUDE_ID) is None
    second.unlink()
    os.link(first, second)                                                   # the same file, listed twice
    assert local(None, tmp_path).state == "pending"
    second.unlink()
    (tmp_path / "legacy").mkdir()
    other = write(tmp_path / "legacy", [prompt()])                           # and one in another root
    assert read_local(None, (tmp_path, tmp_path / "legacy"), CLAUDE_ID)[0].cause == "several-files"
    other.unlink()
    assert read_local(None, (tmp_path, tmp_path / "legacy"), CLAUDE_ID)[0].state == "pending"


def test_no_link_is_followed_on_the_way_to_a_file_found_by_its_name(tmp_path):
    real = tmp_path / "real"
    path = write(real / "personal", [prompt(), asst(ask())])
    missing = Reading("unknown", None, "no-file")
    root = tmp_path / "linked-root"
    root.symlink_to(real)                                                    # the root itself, as ~/.claude may be
    assert read_local(None, (root,), CLAUDE_ID)[0] == missing
    root = tmp_path / "root"
    root.mkdir()
    (root / "personal").symlink_to(real / "personal")                        # a profile's directory
    assert read_local(None, (root,), CLAUDE_ID)[0] == missing
    (root / "personal").unlink()
    (root / "personal").mkdir()
    (root / "personal" / "projects").symlink_to(real / "personal" / "projects")
    assert read_local(None, (root,), CLAUDE_ID)[0] == missing
    (root / "personal" / "projects").unlink()
    (root / "personal" / "projects").mkdir()
    (root / "personal" / "projects" / "p").symlink_to(path.parent)           # a project's directory
    assert read_local(None, (root,), CLAUDE_ID)[0] == missing
    (root / "personal" / "projects" / "p").unlink()
    (root / "personal" / "projects" / "p").mkdir()
    (root / "personal" / "projects" / "p" / path.name).symlink_to(path)      # and the file
    assert read_local(None, (root,), CLAUDE_ID)[0] == missing
    (root / "personal" / "projects" / "p" / path.name).unlink()
    (root / "personal" / "projects" / "p" / path.name).mkdir()               # or what is no regular file
    assert read_local(None, (root,), CLAUDE_ID)[0] == missing
    deeper = write(root / "personal" / "nested", [prompt(), asst(ask())])    # only directly inside projects/*/
    assert deeper.exists() and read_local(None, (root,), CLAUDE_ID)[0] == missing
    assert read_local(None, (real,), CLAUDE_ID)[0].state == "pending"


@pytest.mark.parametrize("hostile", ["../../../etc/passwd", f"../{CLAUDE_ID}", f"x/{CLAUDE_ID}", CLAUDE_ID.upper(),
                                     CLAUDE_ID + "\n", " " + CLAUDE_ID, "*", "", CLAUDE_ID[:-1], CLAUDE_ID + "0",
                                     f"{CLAUDE_ID}.jsonl", 7, ["x"]])
def test_an_id_that_is_no_claude_sessions_reaches_no_path(tmp_path, monkeypatch, hostile):
    write(tmp_path, [prompt(), asst(ask())])
    monkeypatch.setattr(os, "scandir", lambda *args: (_ for _ in ()).throw(AssertionError("looked")))
    monkeypatch.setattr(os, "lstat", lambda *args: (_ for _ in ()).throw(AssertionError("looked")))
    assert read_local(None, (tmp_path,), hostile) == (Reading("unknown", None, "no-path"), None)
    assert claudenative.file_identity(None, (tmp_path,), hostile) is None


def test_no_more_directories_are_looked_at_than_the_bound_and_then_nothing_is_claimed(tmp_path, monkeypatch):
    path = write(tmp_path / "personal", [prompt(), asst(ask())], project="p0")
    for n in range(1, 4):
        (path.parent.parent / f"p{n}").mkdir()
    monkeypatch.setattr(claudenative, "PROJECTS_MOST", 4)
    assert local(None, tmp_path).state == "pending"
    monkeypatch.setattr(claudenative, "PROJECTS_MOST", 3)
    assert local(None, tmp_path) == Reading("unknown", None, "too-many-directories")
    monkeypatch.setattr(claudenative, "PROJECTS_MOST", 4096)
    for n in range(5):
        (tmp_path / f"profile{n}").mkdir()
    monkeypatch.setattr(claudenative, "PROFILES_MOST", 3)
    assert local(None, tmp_path) == Reading("unknown", None, "too-many-directories")
    assert claudenative.PROFILES_MOST == 3 and claudenative.PROJECTS_MOST == 4096


def test_a_path_outside_claudes_own_tree_a_link_and_what_is_no_file_are_never_read(tmp_path):
    root, elsewhere = tmp_path / "claude", tmp_path / "elsewhere"
    outside = write(elsewhere, [prompt(), asst(ask())])
    assert local(outside, root) == Reading("unknown", None, "path-refused")
    inside = root / "projects" / "p" / f"{CLAUDE_ID}.jsonl"
    inside.parent.mkdir(parents=True)
    assert local(inside, root) == Reading("unknown", None, "no-file")
    inside.symlink_to(outside)
    assert local(inside, root) == Reading("unknown", None, "file-not-owned")   # a link is not followed
    inside.unlink()
    inside.mkdir()
    assert local(inside, root) == Reading("unknown", None, "file-not-owned")
    inside.rmdir()
    dotted = f"{root}/projects/p/../../../elsewhere/projects/-work-project/{CLAUDE_ID}.jsonl"
    assert read_local(dotted, (root,), CLAUDE_ID)[0] == Reading("unknown", None, "path-refused")
    other_name = write(root, [prompt(), asst(ask())], name="notes.jsonl")
    assert local(other_name, root, None) == Reading("unknown", None, "path-refused")


def test_a_file_swapped_after_it_was_listed_is_not_read_and_leaks_no_descriptor(tmp_path):
    path = write(tmp_path, [prompt(), asst(ask())])
    listed = os.lstat(path)
    path.unlink()
    path.mkdir()
    before = len(os.listdir("/dev/fd"))
    for _ in range(30):
        assert claudenative.read_file(path, listed).state == "unknown"
    assert len(os.listdir("/dev/fd")) == before
    path.rmdir()
    write(tmp_path, [prompt(), asst(ask())])
    assert claudenative.read_file(path, listed) == Reading("unknown", None, "file-changed")
    target = write(tmp_path, [prompt(), asst(ask())], project="-other")
    path.unlink()
    path.symlink_to(target)                                                # a link put there since is not followed
    assert claudenative.read_file(path, os.lstat(target)) == Reading("unknown", None, "file-unreadable")


def test_the_roots_are_claudes_two_trees_in_production_and_one_of_the_state_directorys_in_development(tmp_path):
    prod = types.SimpleNamespace(env="prod", state_dir=tmp_path)
    assert claudenative.roots_of(prod) == (Path.home() / ".config/claude", Path.home() / ".claude")
    dev = types.SimpleNamespace(env="dev", state_dir=tmp_path)
    assert claudenative.roots_of(dev) == (tmp_path / "fleet" / "claude",)


# A session of another host: the same one command, with a path for each Claude session.


def test_the_remote_command_names_each_claude_session_with_the_size_last_read_and_its_path():
    path = f"/home/dev/.claude/projects/p/{CLAUDE_ID}.jsonl"
    argv = remote_argv("builder@clio", {OTHER: 7}, {SID: (None, path), "3c4d5e6f-1794000800": (4096, path)})
    assert argv[6:] == ["builder@clio", "sh", "-s", "--", f"{OTHER}:7", f"{SID}::{path}",
                        f"3c4d5e6f-1794000800:4096:{path}"]
    assert remote_argv("builder@clio", {}, {"x; rm": (None, path)}) is None


def answered(data, code=0):
    raw = json.dumps(data).encode()
    return RunResult(code, data, len(raw), "", False)


def part(*entries, size=100, cut=0, name=f"{CLAUDE_ID}.jsonl"):
    return {"file": [name, ""], "state": "read", "size": size, "cut": cut,
            "tail": [*(json.dumps(one) for one in entries), ""]}


def test_a_remote_document_gives_a_claude_sessions_reading_beside_a_pi_sessions():
    pi_part = {"file": ["f.jsonl", ""], "state": "read", "size": 9, "head": ['{"type":"session"}', ""], "tail": [""]}
    document = {SID: part(prompt(), asst(ask())), OTHER: pi_part}
    found = remote_readings(answered(document), {OTHER: None}, {}, {SID: (None, "/x")})
    assert found[SID][:2] == (f"{CLAUDE_ID}.jsonl", 100) and found[SID][2].state == "pending"
    assert found[SID][2].asked.questions[0].header == "Store" and found[OTHER][2] == NONE
    assert remote_readings(answered({SID: part(prompt(), asst(ask()), result())}), {}, {},
                           {SID: (None, "/x")})[SID][2] == NONE


@pytest.mark.parametrize("given,cause", [
    ({"state": "refused"}, "path-refused"), ({"state": "missing"}, "no-file"), ({"state": "read"}, "remote-form"),
    ({**part(prompt()), "tail": ["{}"]}, "remote-form"), ({**part(prompt()), "size": "9"}, "remote-form"),
    ({**part(prompt()), "cut": 2}, "remote-form"), ({**part(prompt()), "cut": True}, "remote-form"),
    ({key: value for key, value in part(prompt()).items() if key != "cut"}, "remote-form"),
    ({**part(prompt()), "file": ["a", "b", ""]}, "remote-form"), ("pending", "remote-form"),
])
def test_a_claude_sessions_part_out_of_its_form_proves_nothing(given, cause):
    found = remote_readings(answered({SID: given}), {}, {}, {SID: (None, "/x")})
    assert found[SID] == (None, None, Reading("unknown", None, cause))


def test_a_remote_tail_is_the_whole_file_only_where_nothing_was_left_out_and_an_unchanged_file_keeps_its_reading():
    def read(**how):
        return remote_readings(answered({SID: part(result("toolu_a"), **how)}), {}, {}, {SID: (None, "/x")})[SID][2]
    assert read(size=TAIL_BYTES) == NONE
    assert read(size=TAIL_BYTES + 1) == Reading("unknown", None, "no-turn-start")      # the far side's look was a tail
    assert read(size=TAIL_BYTES, cut=1) == Reading("unknown", None, "no-turn-start")   # and so is what it sent of it
    kept = {SID: (f"{CLAUDE_ID}.jsonl", 100, judged(prompt(), asst(ask())))}
    same = {SID: {"file": [f"{CLAUDE_ID}.jsonl", ""], "state": "unchanged", "size": 100}}
    assert remote_readings(answered(same), {}, kept, {SID: (100, "/x")})[SID][2] == kept[SID][2]
    assert remote_readings(answered(same), {}, {}, {SID: (100, "/x")})[SID][2].state == "unknown"


SHELLS = [shell for shell in ("/bin/sh", "/bin/dash", "/bin/bash") if Path(shell).exists()]


def script(shell, home, *words):
    return run(run_json([shell, "-s", "--", *words], stdin=REMOTE_SCRIPT, timeout=30,
                        env={"HOME": str(home), "PATH": "/usr/bin:/bin"}))


def claude_of(got, session_id=SID):
    return remote_readings(got, {}, {}, {session_id: (None, "/x")})[session_id]


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_reads_a_transcript_under_claudes_tree_and_sends_only_the_lines_of_the_conversation(tmp_path, shell):
    question = 'Use "quotes", a back\\slash, a tab\there and caf\u00e9 \u2192 ok?'
    big = blob({"type": "text", "text": "x" * 300_000})
    path = write(tmp_path / ".config" / "claude", [
        noise("custom-title"), prompt(), big, asst(text()),
        asst(ask(questions=[{**QUESTIONS[0], "question": question}])), asst(tool()), noise("mode"), result("toolu_a"),
        big, noise("last-prompt")])
    before = sorted(str(one) for one in tmp_path.rglob("*"))
    got = script(shell, tmp_path, f"{SID}::{path}")
    assert got.code == 0 and sorted(str(one) for one in tmp_path.rglob("*")) == before   # it writes nothing
    assert got.stdout_len < 20_000                                         # the two 300 kB lines stayed there
    sent = [json.loads(line)["type"] for line in got.data[SID]["tail"][:-1]]
    assert sent == ["user", "assistant", "assistant", "assistant", "user"]
    name, size, reading = claude_of(got)
    assert (name, size) == (path.name, path.stat().st_size) and reading.state == "pending"
    assert reading.asked.questions[0].question == question and reading == local(path, tmp_path / ".config" / "claude")
    legacy = write(tmp_path / ".claude", [prompt(), asst(ask()), result()])            # Claude's other tree
    assert claude_of(script(shell, tmp_path, f"{SID}::{legacy}"))[2] == NONE
    assert got.data[SID]["cut"] == 0
    assert script(shell, tmp_path, f"{SID}:{size}:{path}").data == {
        SID: {"file": [path.name, ""], "state": "unchanged", "size": size}}


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_reads_one_command_for_pi_and_claude_sessions_together(tmp_path, shell):
    from tests.test_pinative import ask as pi_ask, assistant as pi_assistant, header as pi_header, write as pi_write
    pi_write(tmp_path / ".config" / "pi" / "agent-deck", OTHER, entries=[pi_header(), pi_assistant(pi_ask())])
    path = write(tmp_path / ".config" / "claude", [prompt(), asst(ask())])
    got = script(shell, tmp_path, OTHER, f"{SID}::{path}")
    found = remote_readings(got, {OTHER: None}, {}, {SID: (None, str(path))})
    assert found[OTHER][2].state == "pending" and found[OTHER][2].asked.question == "Which store?"
    assert found[SID][2].state == "pending" and found[SID][2].asked.call_id == "toolu_q"


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_refuses_whatever_is_not_a_transcript_of_claudes_tree_under_its_own_home(tmp_path, shell):
    root = tmp_path / ".config" / "claude"
    path = write(root, [prompt(), asst(ask())])
    elsewhere = write(tmp_path / "elsewhere", [prompt(), asst(ask())])
    secret = tmp_path / ".config" / "claude" / "auth.json"
    secret.write_text('{"type":"user","token":"x"}')
    linked = root / "projects" / "-work-project" / "5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b.jsonl"
    linked.symlink_to(elsewhere)
    refused = {"state": "refused"}
    for hostile in (elsewhere, secret, f"{root}/projects/../projects/-work-project/{CLAUDE_ID}.jsonl",
                    f"{root}/projects/-work-project/{CLAUDE_ID}.jsonl.bak", f"{root}/projects//{CLAUDE_ID}.jsonl",
                    f"{root}/projects/-work-project/notes.jsonl", f"{root}/projects/a b/{CLAUDE_ID}.jsonl",
                    f"{root}/projects/$(touch pwned)/{CLAUDE_ID}.jsonl", f"{root}/projects/*/{CLAUDE_ID}.jsonl",
                    f"relative/.claude/{CLAUDE_ID}.jsonl", f"/other/home/.claude/projects/{CLAUDE_ID}.jsonl"):
        got = script(shell, tmp_path, f"{SID}::{hostile}")
        assert got.code == 0 and got.data == {SID: refused}, hostile
    assert script(shell, tmp_path, f"{SID}::{linked}").data == {SID: {"state": "missing"}}     # a link is not followed
    assert script(shell, tmp_path, f"{SID}::{root}/projects/-work-project/5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1c.jsonl"
                  ).data == {SID: {"state": "missing"}}
    assert not (tmp_path / "pwned").exists() and not Path("pwned").exists()
    assert claude_of(script(shell, tmp_path, f"{SID}::{path}"))[2].state == "pending"


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_looks_through_a_long_transcripts_tail_and_sends_no_more_than_its_bound(tmp_path, shell):
    big = blob({"type": "text", "text": "x" * 900_000})
    root = tmp_path / ".claude"
    # Three megabytes of the program's own lines after the call: it is found, and none of them is sent.
    path = write(root, [prompt(), asst(ask("toolu_old")), result("toolu_old"), asst(ask(), "msg_2"), big, big, big,
                        noise()])
    assert REMOTE_SENT_BYTES < path.stat().st_size < TAIL_BYTES
    got = script(shell, tmp_path, f"{SID}::{path}")
    assert got.stdout_len < 20_000 and got.data[SID]["cut"] == 0
    assert claude_of(got)[2].asked.call_id == "toolu_q" and claude_of(got)[2] == local(path, root)
    # A file longer than the look: the first line of the look is cut, and what stands before it is not seen.
    path = write(root, [prompt(), asst(ask()), big, big, big, big, big, noise()])
    assert path.stat().st_size > TAIL_BYTES
    got = script(shell, tmp_path, f"{SID}::{path}")
    assert got.data[SID]["tail"] == [""] and got.data[SID]["cut"] == 0
    assert claude_of(got)[2] == Reading("unknown", None, "no-turn-start") == local(path, root)
    path = write(root, [prompt(), asst(ask("toolu_old")), big, big, big, big, big, result("toolu_old"),
                        asst(ask(), "msg_2"), noise()])
    assert claude_of(script(shell, tmp_path, f"{SID}::{path}"))[2].asked.call_id == "toolu_q"
    # The line that the look begins inside is dropped, though what is left of it holds the mark of a line.
    path = write(root, [prompt(), cut_line(900_000), big, big, big, big, asst(ask())])
    assert 0 < path.stat().st_size - TAIL_BYTES < 400_000
    got = script(shell, tmp_path, f"{SID}::{path}")
    assert got.data[SID]["cut"] == 0 and len(got.data[SID]["tail"]) == 2 and claude_of(got)[2].state == "pending"
    # More lines of the conversation than are sent: the last of them, from the first whole line.
    filler = [result(f"toolu_{n}", content="x" * 40_000) for n in range(40)]
    path = write(root, [prompt(), asst(ask("toolu_old")), *filler, result("toolu_old"), asst(text(), "msg_2"),
                        asst(ask(), "msg_3")])
    assert REMOTE_SENT_BYTES < path.stat().st_size < TAIL_BYTES
    got = script(shell, tmp_path, f"{SID}::{path}")
    assert got.data[SID]["cut"] == 1 and got.stdout_len < claudenative.REMOTE_SESSION_BYTES
    assert 20 < len(got.data[SID]["tail"]) < 30 and claude_of(got)[2].asked.call_id == "toolu_q"
    write(root, [prompt(), asst(ask()), *filler])                          # the call is before what is sent
    got = script(shell, tmp_path, f"{SID}::{path}")
    assert got.data[SID]["cut"] == 1 and claude_of(got)[2] == Reading("unknown", None, "no-turn-start")


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_never_sends_more_for_a_session_than_the_gateway_reckons_with(tmp_path, shell):
    # Every byte a quote or a backslash, which the script's quoting doubles: the worst that a transcript can be.
    worst = [{"type": "user", "message": {"role": "user", "content": ('"' + chr(92)) * 50_000}} for _ in range(12)]
    path = write(tmp_path / ".claude", worst)
    got = script(shell, tmp_path, f"{SID}::{path}")
    assert got.code == 0 and got.data[SID]["cut"] == 1
    assert 2 * REMOTE_SENT_BYTES * 0.8 < got.stdout_len < claudenative.REMOTE_SESSION_BYTES
    empty = write(tmp_path / ".claude", raw=b"")
    assert script(shell, tmp_path, f"{SID}::{empty}").data == {
        SID: {"file": [empty.name, ""], "state": "read", "size": 0, "cut": 0, "tail": [""]}}


# The background reader reads both tools' sessions.

class Listing:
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


def claude(path, session_id=SID, host="hera", **more):
    return dataclasses.replace(BASE, id=session_id, tool="claude", host=host, remote=None if host == "hera" else host,
                               status="waiting", transcript_path=None if path is None else str(path),
                               claude_session_id=CLAUDE_ID, **more)


def reader_of(sessions, tmp_path, *, replies=None, calls=None, **listing):
    ctx = types.SimpleNamespace(catalog=Listing(sessions, **listing), clock=FakeClock(T0))

    async def refuse(argv, **more):
        raise AssertionError(f"no command is expected: {argv}")
    runner = refuse if replies is None else fake_runner(replies, calls)
    return ctx, PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=(tmp_path / "claude",), run=runner)


def test_the_reader_reads_heras_claude_sessions_by_the_path_that_the_listing_gives(tmp_path, monkeypatch):
    path = write(tmp_path / "claude", [prompt(), asst(ask())])
    nameless = dataclasses.replace(claude(None, "6f7a8b9c-1794001100"), claude_session_id=None)
    sessions = [claude(path), claude(None, OTHER), claude(path, "3c4d5e6f-1794000800", archived=True),
                dataclasses.replace(claude(path, "4d5e6f7a-1794000900"), status="stopped"),
                dataclasses.replace(claude(path, "5e6f7a8b-1794001000"), tool="codex"), nameless]
    ctx, reader = reader_of(sessions, tmp_path)
    reads = []
    real = claudenative.read_local
    monkeypatch.setattr(claudenative, "read_local", lambda *args: reads.append(args) or real(*args))
    run(reader.refresh_local())
    readings = reader.readings()
    assert set(readings) == {SID, OTHER, nameless.id}
    assert readings[SID][0].state == "pending" and readings[SID][1] == T0
    assert readings[OTHER][0].state == "pending"                            # no transcript_path: found by its name
    assert readings[nameless.id][0] == Reading("unknown", None, "no-path")  # nor a Claude session to find it by
    ctx.clock.t = T0 + 10
    run(reader.refresh_local())
    assert [args[0] for args in reads].count(str(path)) == 1               # an unchanged file is not read again
    assert [args[0] for args in reads].count(None) == 1 + 2                # nor one found by its name
    assert reader.readings()[SID][1] == T0 + 10
    with path.open("ab") as file:
        file.write(lines(result())[0] + b"\n")
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == NONE


def test_a_listing_that_names_another_claude_session_makes_an_unchanged_file_stale(tmp_path):
    path = write(tmp_path / "claude", [prompt(), asst(ask())])
    ctx, reader = reader_of([claude(path)], tmp_path)
    run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "pending"
    # After /clear the session has a new id; the old file is as it was, and its question is nobody's any more.
    moved = dataclasses.replace(claude(path), claude_session_id="5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b")
    ctx.catalog.listed[SID] = moved
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == Reading("unknown", None, "no-file")          # its new file is not there yet
    write(tmp_path / "claude", [prompt(), asst(text("Fresh."), stop="end_turn")], name=f"{NEW_ID}.jsonl")
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == NONE                                         # and then it is the one read
    ctx.catalog.listed[SID] = claude(path)
    run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "pending"


CLIO = ("BatchMode=yes", "ConnectTimeout=10", "builder@clio")
FAR = f"/home/dev/.claude/projects/p/{CLAUDE_ID}.jsonl"


def remote_reader(tmp_path, replies, sessions):
    calls = []
    hosts = {"hera": HostState(True, 0.0, T0), "clio": HostState(True, 0.0, T0)}
    ctx, reader = reader_of(sessions, tmp_path, replies=replies, calls=calls, hosts=hosts,
                            destinations={"clio": "builder@clio"})
    return ctx, reader, calls


def test_a_remotes_pi_and_claude_sessions_are_read_by_the_one_command(tmp_path):
    from tests.test_pinative import pi
    document = {SID: part(prompt(), asst(ask())),
                OTHER: {"file": ["f.jsonl", ""], "state": "read", "size": 9, "head": ['{"type":"session"}', ""],
                        "tail": [""]}}
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: document}, [claude(FAR, host="clio"), pi(OTHER, host="clio")])
    run(reader.refresh_remotes())
    assert len(calls) == 1 and calls[0][0][-2:] == [OTHER, f"{SID}::{FAR}"] and calls[0][1] == REMOTE_SCRIPT
    readings = reader.readings()
    assert readings[SID][0].state == "pending" and readings[OTHER][0] == NONE
    ctx.clock.t = T0 + 30
    document[SID] = {"file": [f"{CLAUDE_ID}.jsonl", ""], "state": "unchanged", "size": 100}
    run(reader.refresh_remotes())
    assert calls[1][0][-1] == f"{SID}:100:{FAR}" and reader.readings()[SID][0].state == "pending"


def test_a_remote_claude_session_whose_path_may_not_be_sent_or_that_has_none_is_not_named_to_the_command(tmp_path):
    hostile = claude(f"/home/dev/.claude/projects/$(id)/{CLAUDE_ID}.jsonl", host="clio")
    pathless = dataclasses.replace(claude(None, OTHER, host="clio"), claude_session_id=None)
    ctx, reader, calls = remote_reader(tmp_path, {}, [hostile, pathless])
    run(reader.refresh_remotes())
    assert calls == [] and reader.failing() == {}                          # nothing to read: no command, no failure
    assert reader.readings()[SID][0] == Reading("unknown", None, "path-refused")
    assert reader.readings()[OTHER][0] == Reading("unknown", None, "no-path")
    good = claude(FAR, "3c4d5e6f-1794000800", host="clio")
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: {good.id: part(prompt(), asst(ask()))}}, [hostile, good])
    run(reader.refresh_remotes())
    assert calls[0][0][10:] == [f"{good.id}::{FAR}"] and reader.readings()[good.id][0].state == "pending"


def test_a_remote_session_with_a_stale_path_or_none_is_named_by_its_claude_session_alone(tmp_path):
    moved = dataclasses.replace(claude(FAR, host="clio"), claude_session_id=NEW_ID)
    pathless = claude(None, OTHER, host="clio")
    odd = dataclasses.replace(claude(None, "3c4d5e6f-1794000800", host="clio"), claude_session_id="$(id)")
    document = {SID: part(prompt(), asst(ask()), name=f"{NEW_ID}.jsonl"), OTHER: {"state": "unsure"}}
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: document}, [moved, pathless, odd])
    run(reader.refresh_remotes())
    assert calls[0][0][10:] == [f"{SID}::@{NEW_ID}", f"{OTHER}::@{CLAUDE_ID}"]       # the old path is never sent
    assert reader.readings()[SID][0].state == "pending"
    assert reader.readings()[OTHER][0] == Reading("unknown", None, "several-files")
    assert reader.readings()["3c4d5e6f-1794000800"][0] == Reading("unknown", None, "no-path")
    ctx.clock.t = T0 + 30
    document[SID] = {"file": [f"{NEW_ID}.jsonl", ""], "state": "unchanged", "size": 100}
    run(reader.refresh_remotes())
    assert f"{SID}:100:@{NEW_ID}" in calls[1][0] and reader.readings()[SID][0].state == "pending"


def test_the_command_takes_a_claude_session_by_its_path_or_by_its_id_and_nothing_else():
    assert remote_argv("builder@clio", {}, {SID: (None, f"@{CLAUDE_ID}")})[10:] == [f"{SID}::@{CLAUDE_ID}"]
    for hostile in ("@", "@../x", f"@{CLAUDE_ID}/..", f"@{CLAUDE_ID.upper()}", f"@@{CLAUDE_ID}", f"@{CLAUDE_ID} x",
                    f"@{CLAUDE_ID}.jsonl", "@$(id)", f"{CLAUDE_ID}"):
        assert remote_argv("builder@clio", {}, {SID: (None, hostile)}) is None, hostile


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_finds_a_transcript_by_its_name_where_exactly_one_file_has_it(tmp_path, shell):
    root = tmp_path / ".config" / "claude"
    path = write(root / "personal", [prompt(), asst(ask())])
    write(root / "positron", [prompt()], name=f"{NEW_ID}.jsonl")
    got = script(shell, tmp_path, f"{SID}::@{CLAUDE_ID}")
    name, size, reading = claude_of(got)
    assert (name, size) == (path.name, path.stat().st_size) and reading.state == "pending"
    assert script(shell, tmp_path, f"{SID}:{size}:@{CLAUDE_ID}").data == {
        SID: {"file": [path.name, ""], "state": "unchanged", "size": size}}
    direct = write(tmp_path / ".claude", [prompt()], name=f"{NEW_ID}.jsonl")         # directly under a root's projects
    assert script(shell, tmp_path, f"{SID}::@{NEW_ID}").data == {SID: {"state": "unsure"}}   # and in positron's too
    direct.unlink()
    assert claude_of(script(shell, tmp_path, f"{SID}::@{NEW_ID}"))[2] == NONE                # positron's alone
    assert script(shell, tmp_path, f"{SID}::@6f5e4d3c-2b1a-4f0e-9d8c-7b6a5f4e3d2c").data == {SID: {"state": "missing"}}
    second = write(root / "positron", [prompt()], project="-other")
    assert script(shell, tmp_path, f"{SID}::@{CLAUDE_ID}").data == {SID: {"state": "unsure"}}
    assert claude_of(script(shell, tmp_path, f"{SID}::@{CLAUDE_ID}")) == (
        None, None, Reading("unknown", None, "several-files"))
    second.unlink()
    os.link(path, second)                                                    # one file under two names is one
    assert claude_of(script(shell, tmp_path, f"{SID}::@{CLAUDE_ID}"))[2].state == "pending"


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_follows_no_link_to_a_file_it_finds_and_takes_no_id_out_of_its_form(tmp_path, shell):
    real = tmp_path / "real"
    path = write(real / "personal", [prompt(), asst(ask())])
    home = tmp_path / "home"
    (home / ".config").mkdir(parents=True)
    missing = {SID: {"state": "missing"}}
    (home / ".claude").symlink_to(real)                                      # a root that is a link
    assert script(shell, home, f"{SID}::@{CLAUDE_ID}").data == missing
    root = home / ".config" / "claude"
    root.mkdir()
    (root / "personal").symlink_to(real / "personal")
    assert script(shell, home, f"{SID}::@{CLAUDE_ID}").data == missing
    (root / "personal").unlink()
    (root / "personal" / "projects").mkdir(parents=True)
    (root / "personal" / "projects" / "p").symlink_to(path.parent)
    assert script(shell, home, f"{SID}::@{CLAUDE_ID}").data == missing
    (root / "personal" / "projects" / "p").unlink()
    (root / "personal" / "projects" / "p").mkdir()
    (root / "personal" / "projects" / "p" / path.name).symlink_to(path)
    assert script(shell, home, f"{SID}::@{CLAUDE_ID}").data == missing
    (home / ".claude").unlink()
    for hostile in ("@", "@../x", f"@{CLAUDE_ID.upper()}", f"@{CLAUDE_ID}/../x", "@*", f"@{CLAUDE_ID}.jsonl",
                    "@$(touch pwned)", f"@{CLAUDE_ID} x"):
        assert script(shell, real, f"{SID}::{hostile}").data == {SID: {"state": "refused"}}, hostile
    assert not (tmp_path / "pwned").exists() and not (real / "pwned").exists()


def test_one_command_names_no_more_sessions_than_its_output_bound_has_room_for(tmp_path, monkeypatch):
    monkeypatch.setattr(pinative, "REMOTE_OUTPUT_MOST", 3 * claudenative.REMOTE_SESSION_BYTES)
    ids = [f"{n}a2b3c4d-17940006{n}0" for n in range(1, 6)]
    document = {session_id: part(prompt(), asst(ask())) for session_id in ids}
    ctx, reader, calls = remote_reader(tmp_path, {CLIO: document}, [claude(FAR, one, host="clio") for one in ids])
    run(reader.refresh_remotes())
    assert len(calls[0][0][10:]) == 3 and set(reader.readings()) == set(ids[:3])
    ctx.clock.t = T0 + 30
    run(reader.refresh_remotes())
    named = [word.partition(":")[0] for word in calls[1][0][10:]]
    assert named == [ids[3], ids[4], ids[0]]                               # the longest unread first


def test_no_shell_is_missing_here():
    assert SHELLS and sys.platform


# A Code Mode session (C8.20): the call is made from a script, and the transcript holds no `AskUserQuestion` line
# until after the answer. What it holds, as a real one had it: an assistant's `REPL` call whose code calls
# `tools.AskUserQuestion`, its result `asyncDispatched`, a `Poll`; and after the answer a virtual pair.

CODE = ("const r8 = await tools.AskUserQuestion({questions: [\n  {question: 'Which store?', header: 'Store', "
        "multiSelect: false, options: [\n    {label: 'SQLite', description: 'One file.'},\n    {label: 'Postgres'},"
        "\n  ]},\n]});\nr8.answers")


def repl(call_id="toolu_r", code=CODE, mid="msg_r", **more):
    return asst({"type": "tool_use", "id": call_id, "name": "REPL", "input": {"code": code, "description": "Ask"}},
                mid, stop="tool_use", **more)


def dispatched(call_id="toolu_r", code=CODE, *, is_async=True):
    made = {"code": code, "result": "(dispatched #8)", "stdout": "", "stderr": "", "evalId": 8,
            "asyncDispatched": is_async}
    return {"parentUuid": "p", "isSidechain": False, "type": "user", "sessionId": CLAUDE_ID, "uuid": "u",
            "timestamp": AT, "toolUseResult": made,
            "message": {"role": "user", "content": [{"tool_use_id": call_id, "type": "tool_result",
                                                     "content": "(dispatched #8)", "is_error": False}]}}


def poll(mid="msg_r"):
    return asst({"type": "tool_use", "id": "toolu_p", "name": "Poll", "input": {}}, mid, stop="tool_use")


def virtual(answers=None, call_id="repl_0814"):
    """The pair that the transcript gains once the dialog is answered: the call, and its result."""
    questions = [{"question": "Which store?", "header": "Store", "multiSelect": False,
                  "options": [{"label": "SQLite", "description": "One file."}, {"label": "Postgres"}]}]
    called = asst({"type": "tool_use", "id": call_id, "name": "AskUserQuestion", "input": {"questions": questions}},
                  "msg_v", stop="stop_sequence", isVirtual=True)
    result = {"parentUuid": "p", "isSidechain": False, "type": "user", "sessionId": CLAUDE_ID, "uuid": "u",
              "timestamp": AT, "isVirtual": True,
              "toolUseResult": {"questions": questions, "answers": answers or {"Which store?": "SQLite"},
                                "annotations": {}},
              "message": {"role": "user", "content": [{"tool_use_id": call_id, "type": "tool_result",
                                                       "content": "answered"}]}}
    return [called, result]


def test_a_script_that_asks_is_no_pending_call_but_is_known_as_a_dispatch():
    from agent_inbox.readers.claudenative import Dispatch
    reading = judged(prompt(), repl(), dispatched(), poll())
    assert reading.state != "pending" and reading.asked is None      # no `AskUserQuestion` line to read
    assert reading.dispatch == Dispatch("toolu_r", 1796004600.0, CODE, 0)
    assert judged(prompt(), repl()).dispatch is None                 # not known to have been dispatched yet
    assert judged(prompt(), repl(), dispatched(is_async=False)).dispatch is None   # it ran, and returned
    assert judged(prompt(), repl(code="const a = 1;"), dispatched(code="const a = 1;")).dispatch is None
    assert judged(prompt(), asst(ask())).dispatch is None and judged(prompt()).dispatch is None


def test_the_dispatch_counts_the_answers_that_the_transcript_has_gained_and_ends_with_its_turn():
    asked = [prompt(), repl(), dispatched(), poll()]
    assert judged(*asked, *virtual()).dispatch.answered == 1         # one dialog answered: the script may ask again
    assert judged(*asked, *virtual(), *virtual(call_id="repl_2")).dispatch.answered == 2
    assert judged(*asked, *virtual()).state != "pending"             # the virtual call is answered by its result
    over = judged(*asked, *virtual(), asst(text("Done."), "msg_e", stop="end_turn"))
    assert over.dispatch is None and over.state == "none"
    assert judged(*asked, prompt("Never mind.")).dispatch is None    # a prompt ends it too
    again = judged(*asked, *virtual(), repl("toolu_r2", mid="msg_r2"), dispatched("toolu_r2"))
    assert (again.dispatch.call_id, again.dispatch.answered) == ("toolu_r2", 0)   # the newest script that asks
    assert judged(*asked, repl("toolu_s", mid="msg_s", sidechain=True)).dispatch.call_id == "toolu_r"


def test_a_dispatch_is_read_from_a_tail_and_never_from_code_too_long_to_hold():
    from agent_inbox.readers.claudenative import CODE_MOST
    assert judged(repl(), dispatched(), poll(), whole=False).dispatch.call_id == "toolu_r"
    long = CODE + " " * CODE_MOST
    assert judged(prompt(), repl(code=long), dispatched(code=long)).dispatch is None


def test_the_reading_carries_the_time_of_the_agents_newest_message_that_says_something():
    # CC-261, J275: what clears a flag (`flags._spoke`); a tool call alone is output, an API error's notice, a
    # sidechain's line and an empty message are none, and his `!` command writes no assistant's line
    from agent_inbox.clock import zoned_seconds
    later, last = "2026-11-30T02:11:00.000Z", "2026-11-30T02:12:00.000Z"
    assert judged(prompt()).agent_at is None
    assert judged(asst(text()), prompt()).agent_at == zoned_seconds(AT)
    assert judged(asst(text()), asst(tool(), mid="msg_2", at=later)).agent_at == zoned_seconds(later)
    for none in (asst(text("API Error: 529"), mid="msg_2", at=last, isApiErrorMessage=True),
                 asst(text("A teammate's."), mid="msg_3", at=last, sidechain=True),
                 asst(text("  "), mid="msg_4", at=last),
                 prompt("<bash-input>ls</bash-input>", timestamp=last)):
        assert judged(asst(text()), asst(tool(), mid="msg_2", at=later), none).agent_at == zoned_seconds(later), none


def test_the_agents_newest_message_is_found_from_the_end_with_no_second_parse_of_the_older_lines(monkeypatch):
    # CC-261's read: the walk for `agent_at` stops at the newest line that says something
    from agent_inbox.readers import claudenative
    from agent_inbox.clock import zoned_seconds
    many = lines(*[asst(text(f"Step {n}."), mid=f"msg_{n}") for n in range(50)], prompt())
    real, parsed = claudenative._entry_of, []

    def counting(line, most):
        parsed.append(line)
        return real(line, most)
    monkeypatch.setattr(claudenative, "_entry_of", counting)
    reading = claudenative.judge(many, whole=True)
    walked = len(parsed)
    parsed.clear()
    claudenative._judge(many, whole=True)
    assert reading.agent_at == zoned_seconds(AT) and walked - len(parsed) == 2   # the prompt after it, and it


def test_the_reading_says_whether_the_newest_turn_has_ended():
    # CC-261: a session whose turn has ended is at rest for a flag whatever its listing says (`flags._at_work`)
    assert judged(asst(text("Done."), stop="end_turn")).rests
    assert not judged(asst(text("Working."))).rests                       # no end of its own yet
    assert not judged(asst(text("Done."), stop="end_turn"), prompt()).rests   # he wrote after it: a turn runs
    assert judged(asst(text("Done."), stop="end_turn"), prompt("<local-command-stdout>x</local-command-stdout>")).rests
    assert judged(asst(text("Done."), stop="end_turn"),
                  asst(text("A teammate's."), mid="msg_2", sidechain=True)).rests
    assert not judged(asst(text("Done."), stop="end_turn"), asst(tool(), mid="msg_2")).rests



def test_the_reading_says_when_the_newest_turn_began():
    # CC-261: a prompt of the user's or an `AskUserQuestion` result begins a turn; another tool's result, the line of
    # a turn broken off and a local command's line do not; a turn broken off is over
    from agent_inbox.clock import zoned_seconds
    later, last = "2026-11-30T02:11:00.000Z", "2026-11-30T02:12:00.000Z"
    assert judged(prompt(), asst(tool())).begun_at == zoned_seconds(AT)
    assert judged(prompt(), asst(ask(), mid="m2"), result(timestamp=later)).begun_at == zoned_seconds(later)
    bash = result("toolu_a", timestamp=later, toolUseResult={"stdout": "x"})
    assert judged(prompt(), asst(tool(), mid="m2"), bash).begun_at == zoned_seconds(AT)
    broken = prompt("[Request interrupted by user]", timestamp=last)
    assert judged(prompt(), asst(tool(), mid="m2"), broken).begun_at == zoned_seconds(AT)
    assert judged(prompt(), asst(tool(), mid="m2"), broken).rests
    assert not judged(prompt(), asst(tool(), mid="m2")).rests
    local = prompt("<local-command-stdout>x</local-command-stdout>", timestamp=last)
    assert judged(prompt(), asst(tool(), mid="m2"), local).begun_at == zoned_seconds(AT)


def test_a_compaction_summary_begins_no_turn_and_breaks_none_off():
    # CC-263: Claude Code writes its compaction summary as a user's line flagged `isCompactSummary` (and
    # `isVisibleInTranscriptOnly`), mid-turn among them; it is no prompt of his, and moves no flag's `begun_at`
    from agent_inbox.clock import zoned_seconds
    later = "2026-11-30T02:11:00.000Z"
    summary = prompt("This session is being continued from a previous conversation.", isCompactSummary=True,
                     isVisibleInTranscriptOnly=True, timestamp=later)
    reading = judged(prompt(), asst(tool(), mid="m2"), summary)
    assert reading.begun_at == zoned_seconds(AT) and not reading.rests
    assert judged(prompt(), asst(text("Done."), mid="m2", stop="end_turn"), summary).rests   # nor ends a rest
