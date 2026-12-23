"""The direct route's reply, read forward from where the record ended at the send (the contracts' C8.17; CC-158;
John's word of 2026-12-06 on the survey of the readers: "Chat replies to Pi sessions"). A send's reply was looked
for in the record's tail, after John's prompt there: once the session had written more than a tail after the
prompt, the prompt was out of sight, the poll stayed pending, and the send ended `held`, no reply, after its
hour, though the session had answered. Measured on hera's ten Pi records on 2026-12-06, read-only and by structure
alone: in 124 of 234 turns the first ended reply lay more than 262,144 bytes after its prompt.

Now a send keeps where the record ended when it was made, the file and its size, and each poll reads what was
written since the last, FORWARD_MOST bytes at the most, carrying what it has made of the reply. A session of
another host is read from that place by its host's one command, `<session id>:+<from>`. Where the place cannot be
had or read, the tail is read as before. The entries are made in the forms of the captures."""
import json

import pytest

from agent_inbox.executors import conductor
from agent_inbox.executors.conductor import match_replies, reply_of, send
from agent_inbox.readers import forward, pinative
from agent_inbox.readers.forward import FORWARD_MOST, Chunk
from agent_inbox.readers.pinative import TAIL_BYTES, remote_argv
from agent_inbox.readers.run import RunResult
from tests.helpers import run
from tests.test_claudenative import CLAUDE_ID, asst, prompt, text as said_block
from tests.test_claudenative import write as write_transcript
from tests.test_conductor_route import NOW, SENT, messages, rows
from tests.test_own_way import UNVERIFIED, Pane, pi_ctx, typing
from tests.test_piasks import SID as PI_SID
from tests.test_pinative import SHELLS, SID, entry, header, script
from tests.test_pinative import write as write_pi

CHAT = f"chat:{PI_SID}"


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    async def at_once(seconds):
        return None
    monkeypatch.setattr(conductor.asyncio, "sleep", at_once)
    conductor._POLL_FAILED.clear()
    conductor._LATE_POLLED.clear()


def said(text, stop="stop"):
    return entry({"role": "assistant", "stopReason": stop, "content": [{"type": "text", "text": text}]})


def ran(n=60_000):
    return entry({"role": "toolResult", "toolCallId": "c1", "toolName": "read", "content": "x" * n})


def asked(text="Status?"):
    return entry({"role": "user", "content": text})


def sending(ctx, record, *typed):
    """The runner of a session whose send agent-deck takes, and whose record then holds `typed`."""
    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        ctx.calls.append((list(argv), stdin))
        assert argv[1:3] == ["session", "send"], argv
        record(*typed)
        return RunResult(0, {**SENT, "session_id": PI_SID}, 1, "", False)
    ctx.run = runner
    ctx.pane = Pane()
    ctx.run_text = ctx.pane.run_text


def state_of(ctx):
    return json.loads(rows(ctx)[0]["baseline"])["state"]


# The reply, however far after its prompt.

def test_a_pi_reply_more_than_a_tail_after_its_prompt_is_read(tmp_path):
    ctx, session, record = pi_ctx(tmp_path)
    stood = record().stat().st_size                                  # the record as it ends before the send
    sending(ctx, record, asked())
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    began = state_of(ctx)["from"]
    assert began["at"] == stood and isinstance(began["file"], str) and isinstance(state_of(ctx)["after"], str)
    work = [said("I will look.", "toolUse"), *[ran() for _ in range(6)]]         # 360 kB of results: more than a tail
    record(asked(), *work)
    assert run(match_replies(ctx, NOW + 5)) == 0                     # at work: words, and the turn not over
    assert state_of(ctx)["reply"]["asked"] is True and state_of(ctx)["from"]["at"] > began["at"] + TAIL_BYTES
    record(asked(), *work, said("All quiet."))
    assert run(match_replies(ctx, NOW + 10)) == 1                    # it was pending for its hour, and then held
    (reply,) = [message for message in messages(ctx, CHAT) if message["from"] == "agent"]
    assert reply["text"] == "All quiet." and rows(ctx)[0]["state"] == "replied"


def test_a_claude_reply_more_than_its_tail_after_the_prompt_is_read(tmp_path):
    ctx, session, record = pi_ctx(tmp_path, tool="claude")
    sending(ctx, record, prompt("Status?"))
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    noise = [{"type": "api-request-blob", "sessionId": CLAUDE_ID, "blob": "x" * 500_000} for _ in range(9)]
    work = [asst(said_block("I will look."), "msg_2", stop="tool_use"), *noise]  # 4.5 MB: more than its tail
    record(prompt("Status?"), *work)
    assert run(match_replies(ctx, NOW + 5)) == 0                     # 4 MiB of it read: at work
    record(prompt("Status?"), *work, asst(said_block("All quiet."), "msg_3", stop="end_turn"))
    assert run(match_replies(ctx, NOW + 10)) == 1                    # the rest, and the turn's end in it
    (reply,) = [message for message in messages(ctx, CHAT) if message["from"] == "agent"]
    assert reply["text"] == "All quiet."


def test_a_line_that_claude_code_holds_queued_waits_for_the_turns_end_however_much_the_turn_says(tmp_path):
    ctx, session, record = pi_ctx(tmp_path, tool="claude")           # (a Pi session takes one sooner: CC-235)
    sending(ctx, record)
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    assert run(match_replies(ctx, NOW + 5)) == 0
    work = [asst(said_block(f"I will look at {n}."), f"msg_{n}", stop="tool_use") for n in range(3, 6)]
    record(*work)
    assert run(match_replies(ctx, NOW + 10)) == 0 and rows(ctx)[0]["state"] == "sent"
    record(*work, prompt("Status?"), asst(said_block("All quiet."), "msg_6", stop="end_turn"))
    assert run(match_replies(ctx, NOW + 15)) == 1 and rows(ctx)[0]["state"] == "replied"


def test_each_poll_reads_only_what_was_written_since_the_last_and_no_more_than_its_bound(tmp_path, monkeypatch):
    ctx, session, record = pi_ctx(tmp_path)
    sending(ctx, record, asked())
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    read, real = [], forward.read_file

    def spy(path, listed, at):
        got = real(path, listed, at)
        read.append((at, None if got is None else got.next))
        return got
    monkeypatch.setattr(forward, "read_file", spy)
    began = state_of(ctx)["from"]["at"]
    work = [said("I will look.", "toolUse"), *[ran(100_000) for _ in range(90)]]  # 9 MB
    record(asked(), *work, said("All quiet."))
    assert run(match_replies(ctx, NOW + 5)) == 0 and run(match_replies(ctx, NOW + 10)) == 0
    assert run(match_replies(ctx, NOW + 15)) == 1                    # three polls for 9 MB, the reply in the last
    assert [at for at, _ in read] == [began, read[0][1], read[1][1]] and read[0][0] < read[0][1] < read[1][1] < read[2][1]
    assert all(0 < upto - at <= FORWARD_MOST for at, upto in read)
    assert [m["text"] for m in messages(ctx, CHAT) if m["from"] == "agent"] == ["All quiet."]


def test_words_are_no_reply_while_more_of_the_record_is_to_be_read_unless_the_next_prompt_was_reached(
        tmp_path, monkeypatch):
    ctx, session, record = pi_ctx(tmp_path)
    sending(ctx, record, asked())
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    first, second = said("Half way."), said("All quiet.")           # two messages that each ended a turn
    piece = len(json.dumps(asked()).encode()) + len(json.dumps(first).encode()) + 2
    monkeypatch.setattr(forward, "FORWARD_MOST", piece)             # a poll's piece ends after the first of them
    record(asked(), first, second)
    assert run(match_replies(ctx, NOW + 5)) == 0                     # ended there, but the record goes on: not yet
    assert state_of(ctx)["reply"]["said"] == "Half way."
    assert run(match_replies(ctx, NOW + 10)) == 1                    # caught up: the last words before the next prompt
    assert [m["text"] for m in messages(ctx, CHAT) if m["from"] == "agent"] == ["All quiet."]
    # But the next prompt ends the reading, whatever follows it
    ctx, session, record = pi_ctx(tmp_path / "other")
    sending(ctx, record, asked())
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    monkeypatch.setattr(forward, "FORWARD_MOST", piece + len(json.dumps(asked("Next?")).encode()) + 1)
    record(asked(), first, asked("Next?"), said("Next."), said("And more."))
    assert run(match_replies(ctx, NOW + 5)) == 1
    assert [m["text"] for m in messages(ctx, CHAT) if m["from"] == "agent"] == ["Half way."]


def test_a_record_that_is_another_file_at_a_poll_is_read_by_its_tail_as_before(tmp_path):
    ctx, session, record = pi_ctx(tmp_path)
    sending(ctx, record, asked())
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    path = record(asked())
    path.unlink()                                                    # Pi's /new: another file is the record
    newer = lambda *more: write_pi(tmp_path / "pi", PI_SID, name="2026-12-01T02-00-00-000Z_0a0a0a0a-0000-4000-8000-000000000001.jsonl",
                                   entries=[header(), *more])
    newer(asked(), said("All quiet."))
    assert run(match_replies(ctx, NOW + 5)) == 1                     # found there by the prompt, as the tail finds it
    assert [m["text"] for m in messages(ctx, CHAT) if m["from"] == "agent"] == ["All quiet."]


def test_a_send_with_no_place_kept_is_read_by_its_tail_as_before(tmp_path, monkeypatch):
    ctx, session, record = pi_ctx(tmp_path)
    sending(ctx, record, asked())

    async def none(*args, **more):
        return None
    monkeypatch.setattr(forward, "read", none)                       # the place could not be had at the send
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    assert "from" not in state_of(ctx) and isinstance(state_of(ctx)["after"], str)
    record(asked(), said("All quiet."))
    assert run(match_replies(ctx, NOW + 5)) == 1


# What the polls carry.

PI_TURN = [asked("Earlier?"), said("Earlier."), asked(), said("I will look.", "toolUse"), ran(10), said("Half way.", "toolUse"),
           ran(10), said("All quiet."), asked("Next?"), said("Next.")]
CLAUDE_TURN = [prompt("Status?"), asst(said_block("I will "), "msg_2", stop="tool_use"), asst(said_block("look."), "msg_2", stop="tool_use"),
               {"type": "user", "isSidechain": False, "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t1"}]}},
               asst(said_block("All quiet."), "msg_3", stop="end_turn"), {"type": "system", "subtype": "turn_duration"},
               prompt("Next?"), asst(said_block("Next."), "msg_4", stop="end_turn")]


@pytest.mark.parametrize("tool, turn", [("pi", PI_TURN), ("claude", CLAUDE_TURN)])
def test_a_reply_read_in_pieces_is_the_reply_read_whole(tool, turn):
    lines = [json.dumps(one).encode() for one in turn]
    for upto in range(len(lines) + 1):
        whole = reply_of(lines[:upto], tool, "Status?", None)
        for cut in range(upto + 1):
            reply = conductor.Reply.of(None)
            reply.feed(lines[:cut], tool, "Status?")
            carried = conductor.Reply.of(json.loads(json.dumps(reply.kept())))   # as the store keeps it between polls
            carried.feed(lines[cut:upto], tool, "Status?")
            assert carried.found() == whole, (upto, cut)
    assert reply_of(lines, tool, "Status?", None) == ("All quiet.", True)
    assert conductor.Reply.of({"asked": "yes", "said": 7, "over": "no", "last": [1], "done": 1}).kept() == conductor.Reply.of(None).kept()
    assert conductor.Reply.of("x").found() is None


# The typed words, seen whatever came before them.

def test_the_same_words_as_a_prompt_that_then_left_the_tail_are_seen_as_typed(tmp_path):
    ctx, session, record = pi_ctx(tmp_path)
    again = asked("Go on, then.")
    kept = lambda *more: record(again, *more)
    kept()
    typing(ctx, kept, UNVERIFIED, *[ran() for _ in range(6)], again)   # the earlier one now out of the tail
    got = run(send(ctx, session, "Go on, then.", chat_id=CHAT, op="message"))
    assert got["state"] == "sent"                                    # it was `uncertain`: one before, one after
    typing(ctx, kept, UNVERIFIED, *[ran() for _ in range(6)])        # and with none typed: no word of it since the send
    assert run(send(ctx, session, "Go on, then.", chat_id=CHAT, op="message"))["state"] == "uncertain"


def test_the_typed_words_are_looked_for_on_from_where_each_read_ended(tmp_path, monkeypatch):
    ctx, session, record = pi_ctx(tmp_path)
    again = asked("Go on, then.")
    monkeypatch.setattr(forward, "FORWARD_MOST", 100_000)            # a read takes one result's line, 60 kB
    typing(ctx, record, UNVERIFIED, *[ran() for _ in range(6)], again)
    assert conductor.OWN_CONFIRM_READS_MOST > 7
    assert run(send(ctx, session, "Go on, then.", chat_id=CHAT, op="message"))["state"] == "sent"


# The file, read forward.

def test_a_chunk_is_the_whole_lines_from_its_place_and_the_rest_is_the_next_reads(tmp_path):
    path = tmp_path / "f.jsonl"
    path.write_bytes(b'{"a": 1}\n{"b": 2}\n\n{"c"')
    whole = forward.read_file(path, path.stat(), 0)
    assert whole.lines == [b'{"a": 1}', b'{"b": 2}'] and (whole.start, whole.next, whole.size) == (0, 19, 23)
    assert forward.read_file(path, path.stat(), 9).lines == [b'{"b": 2}']
    end = forward.read_file(path, path.stat(), None)                 # where it ends now
    assert (end.start, end.next, end.lines) == (23, 23, []) and end.file == whole.file
    assert forward.read_file(path, path.stat(), 19).next == 19       # a line not yet whole: left where it is
    assert forward.read_file(path, path.stat(), 24) is None          # a place beyond the file: it is another
    other = tmp_path / "g.jsonl"
    other.write_bytes(b"{}\n")
    assert forward.read_file(path, other.stat(), 0) is None and forward.read_file(other, other.stat(), 0).file != whole.file
    (tmp_path / "link").symlink_to(path)
    assert forward.read_file(tmp_path / "link", path.stat(), 0) is None


def test_a_chunk_is_no_longer_than_its_bound_and_a_line_longer_than_that_is_passed_over(tmp_path, monkeypatch):
    monkeypatch.setattr(forward, "FORWARD_MOST", 20)
    path = tmp_path / "f.jsonl"
    path.write_bytes(b'{"a": 1}\n{"b": 2}\n{"c": 3}\n')
    first = forward.read_file(path, path.stat(), 0)
    assert first.lines == [b'{"a": 1}', b'{"b": 2}'] and first.next == 18 and first.size == 27
    assert forward.read_file(path, path.stat(), 18).lines == [b'{"c": 3}']
    path.write_bytes(b"x" * 50 + b'\n{"d": 4}\n')
    assert forward.read_file(path, path.stat(), 0).next == 20        # no line's end in a whole chunk: passed over
    assert forward.read_file(path, path.stat(), 40).lines == [b"x" * 10, b'{"d": 4}']


# A session of another host.

def test_the_command_names_a_place_to_read_from_only_in_its_form():
    assert remote_argv("builder@clio", {SID: None}, froms={SID: 123})[-1] == f"{SID}:+123"
    assert remote_argv("builder@clio", {SID: None}, None, {SID: "ad_x"}, froms={SID: None})[-1] == f"{SID}:+:=ad_x"
    path = f"/home/builder/.claude/projects/p/{CLAUDE_ID}.jsonl"
    assert remote_argv("builder@clio", {}, {SID: (None, path)}, froms={SID: 9})[-1] == f"{SID}:+9:{path}"
    for odd in (-1, True, "9", 1.5, [1]):
        assert remote_argv("builder@clio", {SID: None}, froms={SID: odd}) is None, odd


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_sends_a_pi_record_from_a_place_on(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    entries = [header(), asked(), said("I will look.", "toolUse"), ran(300), said("All quiet.")]
    lines = [json.dumps(one).encode() for one in entries]
    path = write_pi(root, raw=b"".join(line + b"\n" for line in lines) + b'{"not": "whole')
    size, first = path.stat().st_size, len(lines[0]) + 1
    before = sorted(str(one) for one in tmp_path.rglob("*"))
    got = script(shell, tmp_path, f"{SID}:+{first}")
    assert got.code == 0 and sorted(str(one) for one in tmp_path.rglob("*")) == before
    part = got.data[SID]
    assert (part["state"], part["size"], part["file"]) == ("from", size, [path.name, ""])
    assert part["lines"] == [*(line.decode() for line in lines[1:]), ""] and part["next"] == size - len(b'{"not": "whole')
    chunk = forward.remote_chunk(got, SID, first)
    assert chunk == Chunk(path.name, size, first, part["next"], [line.decode() for line in lines[1:]])
    end = script(shell, tmp_path, f"{SID}:+").data[SID]              # where it ends now
    assert (end["state"], end["next"], end["lines"]) == ("from", size, [""])
    beyond = script(shell, tmp_path, f"{SID}:+{size + 1}").data[SID]
    assert (beyond["next"], beyond["lines"]) == (size + 1, [""])
    assert forward.remote_chunk(answered_part(beyond), SID, size + 1) is None    # a place beyond the file
    assert script(shell, tmp_path, f"{SID}:+{part['next']}").data[SID]["lines"] == [""]   # the line not yet whole waits
    for odd in ("+abc", "+-1", "+1x", "+" + "9" * 16):
        assert script(shell, tmp_path, f"{SID}:{odd}").data[SID]["state"] == "refused", odd
    plain = script(shell, tmp_path, SID).data[SID]
    assert plain["state"] == "read"                                  # and a command with no place is as it was
    # No more than 4,194,304 bytes at once, in whole lines; the rest from where they end
    long = [ran(100_000) for _ in range(50)]
    path = write_pi(root, raw=b"".join(json.dumps(one).encode() + b"\n" for one in (header(), *long)))
    got = forward.remote_chunk(script(shell, tmp_path, f"{SID}:+0"), SID, 0)
    assert 4_000_000 < got.next <= FORWARD_MOST and len(got.lines) == 1 + 41 and got.size == path.stat().st_size
    rest = forward.remote_chunk(script(shell, tmp_path, f"{SID}:+{got.next}"), SID, got.next)
    assert rest.next == got.size and len(rest.lines) == 9


def answered_part(part):
    return RunResult(0, {SID: part}, 1, "", False)


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_sends_a_claude_transcript_from_a_place_on_every_line_of_it(tmp_path, shell):
    entries = [prompt("Status?"), {"type": "attachment", "attachment": {"type": "queued_command", "prompt": "Status?"}},
               asst(said_block("All quiet."), "msg_3", stop="end_turn"), {"type": "system", "subtype": "turn_duration"}]
    path = write_transcript(tmp_path / ".claude", entries)
    lines = path.read_bytes().split(b"\n")[:-1]
    first = len(lines[0]) + 1
    part = script(shell, tmp_path, f"{SID}:+{first}:{path}").data[SID]
    assert part["state"] == "from" and part["lines"] == [*(line.decode() for line in lines[1:]), ""]
    assert part["next"] == part["size"] == path.stat().st_size
    assert script(shell, tmp_path, f"{SID}:+x:{path}").data[SID]["state"] == "refused"


def test_a_remote_part_out_of_its_form_is_no_chunk():
    good = {"file": ["f.jsonl", ""], "state": "from", "size": 30, "next": 20, "lines": ["{}", ""]}
    assert forward.remote_chunk(answered_part(good), SID, 10) == Chunk("f.jsonl", 30, 10, 20, ["{}"])
    for odd in ({**good, "state": "read"}, {**good, "next": 5}, {**good, "next": 31}, {**good, "next": True},
                {**good, "size": "30"}, {**good, "lines": ["{}"]}, {**good, "file": ["a", "b", ""]}, "x", None,
                {"state": "refused"}, {"state": "held-several"}):
        assert forward.remote_chunk(answered_part(odd), SID, 10) is None, odd
    assert forward.remote_chunk(RunResult(255, None, 0, "", False), SID, 10) is None
    assert forward.remote_chunk(answered_part(good), SID, None) == Chunk("f.jsonl", 30, 20, 20, ["{}"])


def test_a_remote_record_is_read_from_its_place_by_its_hosts_one_command():
    import dataclasses
    import types
    from tests.test_own_way import Readings
    from tests.test_piasks import PI
    sent, part = [], {"file": ["f.jsonl", ""], "state": "from", "size": 30, "next": 20, "lines": ["{}", ""]}
    answer = {PI_SID: part}

    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        sent.append((list(argv), stdin, max_stdout))
        return RunResult(0, dict(answer), 1, "", False)
    ctx = types.SimpleNamespace(pinative=Readings(), run=runner,
                                catalog=types.SimpleNamespace(destination=lambda host: "builder@clio"))
    far = dataclasses.replace(PI, host="clio", remote="clio")
    assert run(forward.read(ctx, far, {"file": "f.jsonl", "at": 10})) == Chunk("f.jsonl", 30, 10, 20, ["{}"])
    assert sent[0][0][-1] == f"{PI_SID}:+10" and sent[0][1:] == (pinative.REMOTE_SCRIPT, pinative.REMOTE_OUTPUT_MOST)
    assert run(forward.read(ctx, far, {"file": "other.jsonl", "at": 10})) is None   # another file is the record now
    assert run(forward.read(ctx, far, None)) == Chunk("f.jsonl", 30, 20, 20, ["{}"]) and sent[-1][0][-1] == f"{PI_SID}:+"
    path = f"/home/builder/.claude/projects/p/{CLAUDE_ID}.jsonl"
    claude = dataclasses.replace(far, tool="claude", claude_session_id=CLAUDE_ID, transcript_path=path)
    assert run(forward.read(ctx, claude, {"file": "f.jsonl", "at": 10})).next == 20
    assert sent[-1][0][-1] == f"{PI_SID}:+10:{path}"
    answer[PI_SID] = {**part, "state": "read"}                       # an answer in another form: no chunk
    assert run(forward.read(ctx, far, {"file": "f.jsonl", "at": 10})) is None
    calls = len(sent)
    for odd in ({"file": "f.jsonl", "at": -1}, {"file": "f.jsonl", "at": "10"}, {"file": "f.jsonl", "at": True}):
        assert run(forward.read(ctx, far, odd)) is None and len(sent) == calls, odd   # a place out of its form: no command
    assert run(forward.read(ctx, dataclasses.replace(far, tool="codex"), None)) is None and len(sent) == calls
    ctx.catalog.destination = lambda host: None
    assert run(forward.read(ctx, far, None)) is None and len(sent) == calls
    ctx.pinative = None
    assert run(forward.read(ctx, far, None)) is None


# The session's words in the store: bounded, and gone when the send settles (the coordinator's ruling of 2026-12-06).

def test_no_more_of_the_sessions_words_is_carried_than_the_newest_64_kib(tmp_path):
    assert conductor.SAID_KEPT_MOST == 64 * 1024
    long = "caf\u00e9 \u2192 " * 20_000                               # 180,000 bytes of UTF-8, none of it ASCII alone
    reply = conductor.Reply.of(None)
    reply.feed([json.dumps(asked()), json.dumps(said(long, "toolUse"))], "pi", "Status?")
    assert reply.found() == (long, False)                            # within a poll the words are whole
    kept = reply.kept()["said"]
    assert len(kept.encode()) <= conductor.SAID_KEPT_MOST < len(kept.encode()) + 4 and long.endswith(kept)
    assert conductor.Reply.of(reply.kept()).found() == (kept, False)
    short = conductor.Reply.of(None)
    short.feed([json.dumps(asked()), json.dumps(said("All quiet."))], "pi", "Status?")
    assert short.kept()["said"] == "All quiet."
    arrows = conductor.Reply.of(None)                                # 30,000 characters, and 90,000 bytes
    arrows.feed([json.dumps(asked()), json.dumps(said("\u2192" * 30_000, "toolUse"))], "pi", "Status?")
    assert len(arrows.kept()["said"].encode()) == 65_535 and set(arrows.kept()["said"]) == {"\u2192"}
    exact = conductor.Reply.of(None)
    exact.feed([json.dumps(asked()), json.dumps(said("x" * conductor.SAID_KEPT_MOST, "toolUse"))], "pi", "Status?")
    assert exact.kept()["said"] == "x" * conductor.SAID_KEPT_MOST    # as long as the bound: whole
    # And so in the store, between two polls
    ctx, session, record = pi_ctx(tmp_path)
    sending(ctx, record, asked())
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    record(asked(), said(long, "toolUse"))
    assert run(match_replies(ctx, NOW + 5)) == 0
    assert len(state_of(ctx)["reply"]["said"].encode()) <= conductor.SAID_KEPT_MOST
    assert len(rows(ctx)[0]["baseline"].encode()) < 2 * conductor.SAID_KEPT_MOST


def test_the_words_leave_the_baseline_when_the_send_settles_whatever_its_end(tmp_path):
    # Replied: the words are the chat's message now, and the row keeps none
    ctx, session, record = pi_ctx(tmp_path)
    sending(ctx, record, asked())
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    record(asked(), said("I will look.", "toolUse"))
    assert run(match_replies(ctx, NOW + 5)) == 0 and state_of(ctx)["reply"]["said"] == "I will look."
    record(asked(), said("I will look.", "toolUse"), ran(10), said("All quiet."))
    assert run(match_replies(ctx, NOW + 10)) == 1 and rows(ctx)[0]["state"] == "replied"
    assert "said" not in state_of(ctx).get("reply", {}) and "I will look." not in rows(ctx)[0]["baseline"]
    assert "All quiet." not in rows(ctx)[0]["baseline"]
    # Held for want of a reply in its hour: none either, nor at the late polls after it
    ctx, session, record = pi_ctx(tmp_path / "held")
    sending(ctx, record, asked())
    assert run(send(ctx, session, "Status?", chat_id=CHAT, op="message"))["state"] == "sent"
    record(asked(), said("I will look.", "toolUse"))
    assert run(match_replies(ctx, NOW + 5)) == 0 and "I will look." in rows(ctx)[0]["baseline"]
    assert run(match_replies(ctx, NOW + conductor.NO_REPLY_S + 60)) == 0 and rows(ctx)[0]["state"] == "held"
    assert "said" not in state_of(ctx)["reply"] and "I will look." not in rows(ctx)[0]["baseline"]
    record(asked(), said("I will look.", "toolUse"), ran(10), said("Still looking.", "toolUse"))
    conductor._LATE_POLLED.clear()
    assert run(match_replies(ctx, NOW + conductor.NO_REPLY_S + 600)) == 0     # a late poll: at work still
    assert rows(ctx)[0]["state"] == "held" and "Still looking." not in rows(ctx)[0]["baseline"]
    assert state_of(ctx)["reply"]["asked"] is True                   # what it knows of the turn is kept; its words are not
    record(asked(), said("I will look.", "toolUse"), ran(10), said("Still looking.", "toolUse"), ran(10), said("All quiet."))
    conductor._LATE_POLLED.clear()
    assert run(match_replies(ctx, NOW + conductor.NO_REPLY_S + 1200)) == 1    # the late reply, its words and its end read together
    assert [m["text"] for m in messages(ctx, CHAT) if m["from"] == "agent"] == ["All quiet."]
    assert "All quiet." not in rows(ctx)[0]["baseline"]


def test_a_line_that_is_none_of_the_conversations_changes_nothing_of_a_claude_reply():
    noise = [{"type": "api-request-blob", "sessionId": CLAUDE_ID, "request": {"messages": [{"role": "user", "content": "Status?"}]}},
             {"type": "api-request", "message": {"role": "assistant", "content": [{"type": "text", "text": "A copy."}]}},
             {"type": "queue-operation", "operation": "enqueue", "content": "Status?"}, {"type": "custom-title", "customTitle": "t"},
             {"type": "last-prompt", "lastPrompt": "Status?"}, {"type": "system", "subtype": "informational", "content": "Status?"},
             {"type": "assistant", "isSidechain": True, "message": {"role": "assistant", "id": "s1", "stop_reason": "end_turn",
                                                                    "content": [{"type": "text", "text": "A helper's."}]}}]
    plain = [json.dumps(one).encode() for one in CLAUDE_TURN]
    mixed = [line for one in CLAUDE_TURN for line in (json.dumps(one).encode(), *(json.dumps(n).encode() for n in noise))]
    for upto in range(len(CLAUDE_TURN) + 1):
        assert reply_of(mixed[:upto * (1 + len(noise))], "claude", "Status?", None) == reply_of(plain[:upto], "claude", "Status?", None)
    assert reply_of([json.dumps(n).encode() for n in noise], "claude", "Status?", None) is None   # and none of them is his prompt
