# gateway/tests/test_talkback.py (no tmux)
import io
import json
import re
import subprocess
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

from agent_inbox.clock import parse_ts
from agent_inbox.config import load_config
from agent_inbox.devfleet import fake_cli, fleet, talkback
from agent_inbox.devfleet.fixture_steward import respond
from agent_inbox.devfleet.talkback import (LIVE, SCRIPTED, append, assistant_record, last_uuid, live_substate,
                                           read_live, scripted_reply, user_record, write_live)
from agent_inbox.readers.stewards import StewardReader, parse_receipt, parse_status, stale
from agent_inbox.sources import VERSION

S = "4f1c2d3e-5a6b-4c7d-8e9f-0a1b2c3d4e5f"
NOW = 1794090010.0  # 2026-11-07T22:20:10Z
# amended for Task 12: dev-permission; and for Task 12a of the dashboard plan: dev-positron, and dev-1's decision the
# third, after the two that the fleet seeds
MENU_ID, PROSE_ID, STEWARD_ID, _, _ = (fixture.id for fixture in fleet.FLEET)
DECISION = ("D-3 20261107T222010Z dev-1 A pin 24.11 | by: John, in my session (pane, Discord or app, not "
            "distinguishable) | post: - | mail: -\n")


def dev(tmp_path):
    (tmp_path / "gateway.toml").write_text('')
    cfg = load_config("dev", state_dir=tmp_path)
    fleet.write_fleet(cfg)
    return cfg


def steward_files(tmp_path):
    """The fixture steward's files as `fleet.write_fleet` writes them, at NOW, in a directory of their own."""
    d = tmp_path / "dev-steward"
    d.mkdir()
    for name, text in fleet._steward_files(NOW).items():
        (d / name).parent.mkdir(exist_ok=True)  # amended for phase 2D, Task 4: `questions/dev-1.json`
        (d / name).write_text(text)
    return d


def answered(capsys, *argv):
    code = fake_cli.main(list(argv))
    out = capsys.readouterr().out
    return code, json.loads(out) if out else None


def records(path):
    return [json.loads(line) for line in Path(path).read_text().splitlines()]


def listed(tmp_path, title):
    rows = json.loads((tmp_path / "fleet/fleet.json").read_text())["sessions"]
    return next(row for row in rows if row["title"] == title)


def typing_recorded(monkeypatch):
    """The stand-in's tmux replaced by one that records each call and succeeds, so that a send types into no pane."""
    calls = []
    def tmux(state, *args):
        calls.append(args)
        return subprocess.CompletedProcess(["tmux", *args], 0, "", "")
    monkeypatch.setattr(fake_cli, "_tmux", tmux)
    return calls


def send(capsys, monkeypatch, session_id, text):
    monkeypatch.setattr("sys.stdin", io.TextIOWrapper(io.BytesIO(text.encode())))
    return answered(capsys, "session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait",
                    "--require-input-prompt", "--", session_id)


# The brief's three.

def test_a_user_and_an_assistant_record_chain_and_end_the_turn(tmp_path):
    t = tmp_path / "t.jsonl"; t.write_text(json.dumps({"type": "assistant", "uuid": "u0"}) + "\n")
    user = user_record("Append speed most.", parent=last_uuid(t), session_uuid=S, now=NOW)
    reply = assistant_record([{"type": "text", "text": "Noted."}], parent=user["uuid"], session_uuid=S, now=NOW)
    append(t, [user, reply])
    lines = [json.loads(line) for line in t.read_text().splitlines()]
    assert lines[1]["parentUuid"] == "u0" and lines[1]["message"]["content"] == "Append speed most."
    assert lines[2]["parentUuid"] == lines[1]["uuid"] and lines[2]["message"]["stop_reason"] == "end_turn"
    assert lines[2]["message"]["id"].startswith("msg_") and lines[1]["sessionId"] == S
    assert last_uuid(t) == lines[2]["uuid"] and lines[1]["timestamp"] == "2026-11-07T22:20:10.000Z"
    assert (lines[1]["type"], lines[1]["message"]["role"], lines[2]["type"], lines[2]["message"]["role"]) == (
        "user", "user", "assistant", "assistant")


def test_the_fixture_steward_applies_once_and_writes_its_decision(tmp_path):
    d = steward_files(tmp_path)  # fleet._steward_files written
    seeded = (d / "DECISIONS.md").read_text()
    assert respond(d, "dev-1 A", NOW) == "applied dev-1 A at 22:20Z"
    assert (d / "DECISIONS.md").read_text() == seeded + DECISION  # its last line
    assert "| dev-1 |" not in (d / "LEDGER.md").read_text() and "waiting-john=0" in (d / "STATUS").read_text()
    assert respond(d, "dev-1 B", NOW) == "closed dev-1 D-3, nothing applied"
    assert (d / "DECISIONS.md").read_text() == seeded + DECISION  # nothing applied
    # phase 2D, Task 4: the record closed by that line, and the second letter leaves it as the first closed it
    assert json.loads((d / "questions" / "dev-1.json").read_text())["closed"] == {
        "at": "20261107T222010Z", "how": "john", "letter": "A", "decision": "D-3"}
    steward = StewardReader(tmp_path).scan()["dev-steward"]  # the gateway's own reader agrees
    assert steward.decisions[-1].q_id == "dev-1" and steward.decisions[-1].who_kind == "john"
    assert (steward.decisions[-1].letter, steward.decisions[-1].option) == ("A", "pin 24.11")
    assert steward.ledger.questions == ()
    assert [(item.slug, item.state) for item in steward.ledger.items] == [("dev-pin", "active")]
    assert (steward.status.waiting_john, steward.status.tick, steward.status.stamp) == (0, 15, NOW)


def test_the_fixture_stewards_status_is_stamped_at_the_writing_and_at_dev_1s_answer_and_reads_stale_30_min_after_each(
        tmp_path):
    # M10 of the dashboard's whole-branch review, as the README's step 6 says it: nothing ticks dev-steward's STATUS,
    # whose tick is 15 minutes, so it is stale (C3.7: more than two ticks old) 30 minutes after the fleet is written,
    # while dev-1 still waits on John, and again 30 minutes after dev-1's answer restamps it with nothing waiting
    d = steward_files(tmp_path); status = lambda: StewardReader(tmp_path).scan()["dev-steward"].status
    written = status()
    assert (written.stamp, written.tick, written.waiting_john) == (NOW, 15, 1)
    assert not stale(written, NOW + 1800) and stale(written, NOW + 1801)
    for said in ("digest", "dev-1 more", "anything else"):                       # no other message stamps it
        respond(d, said, NOW + 600)
    assert status() == written
    assert respond(d, "dev-1 B", NOW + 3000) == "applied dev-1 B at 23:10Z"
    answered_at = status()
    assert (answered_at.stamp, answered_at.tick, answered_at.waiting_john) == (NOW + 3000, 15, 0)
    assert not stale(answered_at, NOW + 3000 + 1800) and stale(answered_at, NOW + 3000 + 1801)
    respond(d, "dev-1 A", NOW + 4000); respond(d, "digest", NOW + 4000)          # closed: nothing applied, no stamp
    assert status() == answered_at


def test_live_state_merges_into_list_show_and_output(tmp_path, capsys, monkeypatch):
    dev(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    static = listed(tmp_path, "dev-menu")
    code, before = answered(capsys, "session", "output", "--json", MENU_ID)
    assert code == 0 and read_live(tmp_path, MENU_ID) == {}
    assert live_substate(tmp_path, MENU_ID, static) == "interactive-menu"  # no live file yet: the row's own
    write_live(tmp_path, MENU_ID, substate="idle-at-empty-prompt", status="waiting", response="RECORDED 2")
    assert live_substate(tmp_path, MENU_ID, static) == "idle-at-empty-prompt"
    code, rows = answered(capsys, "list", "--json")
    (row,) = [row for row in rows if row["id"] == MENU_ID]
    assert (row["substate"], row["status"]) == ("idle-at-empty-prompt", "waiting")
    assert answered(capsys, "-p", "default", "session", "show", "--json", MENU_ID) == (0, row)
    code, output = answered(capsys, "session", "output", "--json", MENU_ID)
    # amended for phase 2D, Task 11: the version names the session's transcript, not its response (C8.12), so a live
    # response with no record of it leaves the version where it was, and a read by that version is `unchanged`
    assert output["content"] == "RECORDED 2" and output["content_version"] == before["content_version"]
    assert output["content_version"] == fake_cli.content_version(Path(static["transcript_path"]))
    assert answered(capsys, "session", "output", "--json", "--if-version", output["content_version"], MENU_ID) == (
        0, {"success": True, "unchanged": True, "content_version": output["content_version"]})
    # a merge keeps what it does not name, and another session reads its own row still
    write_live(tmp_path, MENU_ID, last_activity_at="2026-11-07T22:21:00Z")
    # amended for Task 12b of the dashboard plan: a response is stamped with its time, which a merge keeps too
    live = read_live(tmp_path, MENU_ID)
    assert parse_ts(live.pop("response_at")) > 0 and live == {
        "substate": "idle-at-empty-prompt", "status": "waiting", "response": "RECORDED 2",
        "last_activity_at": "2026-11-07T22:21:00Z"}
    assert answered(capsys, "session", "show", "--json", PROSE_ID) == (0, listed(tmp_path, "dev-prose"))
    live = tmp_path / LIVE / f"{MENU_ID}.json"
    assert live.stat().st_mode & 0o777 == 0o600 and [path.name for path in live.parent.iterdir()] == [live.name]


# Beyond the brief's three: the send without tmux, its menu refusal, its scripted replies and the steward's grammar.

def test_a_send_to_an_open_menu_is_refused_before_anything_is_read_or_typed(tmp_path, capsys, monkeypatch):
    dev(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    calls = typing_recorded(monkeypatch)
    transcript = Path(listed(tmp_path, "dev-menu")["transcript_path"])
    kept = transcript.read_bytes()
    assert send(capsys, monkeypatch, MENU_ID, "hello") == (1, {
        "success": False, "delivery": "menu_open", "error": "interactive menu open; no keys typed"})
    assert calls == [] and transcript.read_bytes() == kept and read_live(tmp_path, MENU_ID) == {}
    # once the live substate says the menu closed, the send goes
    write_live(tmp_path, MENU_ID, substate="idle-at-empty-prompt")
    code, reply = send(capsys, monkeypatch, MENU_ID, "hello")
    assert code == 0 and reply["delivery"] == "submitted" and records(transcript)[-2]["message"]["content"] == "hello"


def test_a_send_types_appends_the_prompt_and_its_scripted_reply_and_sets_the_live_response(tmp_path, capsys,
                                                                                            monkeypatch):
    dev(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    calls = typing_recorded(monkeypatch)
    row = listed(tmp_path, "dev-prose")
    before = records(row["transcript_path"])
    code, reply = send(capsys, monkeypatch, PROSE_ID, "Append speed most.")
    assert code == 0 and reply == {"success": True, "session_id": PROSE_ID, "session_title": "dev-prose",
                                   "message": "Append speed most.", "tagged": False, "delivery": "submitted",
                                   "submitted": True, "confirmation": "confirmed"}
    target = row["tmux_session"]
    assert calls == [("has-session", "-t", target), ("send-keys", "-t", target, "-l", "--", "Append speed most."),
                     ("send-keys", "-t", target, "Enter")]
    after = records(row["transcript_path"])
    user, said = after[len(before):]
    assert (user["parentUuid"], user["sessionId"], user["message"]["content"]) == (
        before[-1]["uuid"], row["claude_session_id"], "Append speed most.")
    assert said["parentUuid"] == user["uuid"] and said["message"]["stop_reason"] == "end_turn"
    assert said["message"]["content"] == [{"type": "text", "text": scripted_reply("dev-prose", 0)}]
    live = read_live(tmp_path, PROSE_ID)  # amended for Task 12b of the dashboard plan: the reply's time with it
    assert parse_ts(live.pop("response_at")) > 0 and live == {"response": scripted_reply("dev-prose", 0)}
    assert answered(capsys, "session", "output", "--json", PROSE_ID)[1]["content"] == scripted_reply("dev-prose", 0)
    # the next send takes the next line, and the second ends with a question, for the chips
    send(capsys, monkeypatch, PROSE_ID, "And durability?")
    assert records(row["transcript_path"])[-1]["message"]["content"][0]["text"] == scripted_reply("dev-prose", 1)
    assert scripted_reply("dev-prose", 1) == SCRIPTED["dev-prose"][1] and SCRIPTED["dev-prose"][1].endswith("?")
    assert scripted_reply("dev-prose", len(SCRIPTED["dev-prose"])) == SCRIPTED["dev-prose"][0]  # it goes round


def test_a_session_that_says_its_first_response_again_gives_its_replies_from_the_first(tmp_path, capsys, monkeypatch):
    # CC-211: the browser suite puts a prose session back between two of its files by having it say its first
    # response again (`dev-fleet later`), and its scripted replies then begin again, as a fleet just started gives
    # them. Until then the next reply was whichever the sends before had left, and only the second is paged.
    from agent_inbox.devfleet import panes
    from agent_inbox.devfleet.talkback import replies_given
    cfg = dev(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    typing_recorded(monkeypatch)
    row = listed(tmp_path, "dev-prose")
    transcript = Path(row["transcript_path"])

    def last():
        return records(transcript)[-1]["message"]["content"][0]["text"]

    assert records(transcript)[-1]["message"]["content"][0]["text"] == panes.PROSE  # the fleet's own first record
    assert replies_given(transcript, "dev-prose", panes.PROSE) == replies_given(transcript, "dev-prose") == 0
    send(capsys, monkeypatch, PROSE_ID, "Append speed most.")
    assert last() == scripted_reply("dev-prose", 0)
    assert replies_given(transcript, "dev-prose", panes.PROSE) == replies_given(transcript, "dev-prose") == 1
    # the session says its first response again, as `fleet.later` has it say one (`fleet._say`)
    fleet._say(cfg, fleet._fixture("dev-prose"), row, panes.PROSE, time.time())
    assert last() == panes.PROSE and read_live(tmp_path, PROSE_ID)["response"] == panes.PROSE
    assert replies_given(transcript, "dev-prose", panes.PROSE) == 0   # counted from that turn
    assert replies_given(transcript, "dev-prose") == 1                # and every one, where no first is given
    send(capsys, monkeypatch, PROSE_ID, "And durability?")
    assert last() == scripted_reply("dev-prose", 0)                   # the first again, and not the second
    send(capsys, monkeypatch, PROSE_ID, "And the flush?")
    assert last() == scripted_reply("dev-prose", 1)
    # any other words said with no prompt before them leave the count where it was
    fleet._say(cfg, fleet._fixture("dev-prose"), row, "A word in between.", time.time())
    send(capsys, monkeypatch, PROSE_ID, "And then?")
    assert last() == scripted_reply("dev-prose", 2)
    # a response that only holds the first one's words among others is not it
    fleet._say(cfg, fleet._fixture("dev-prose"), row, panes.PROSE + " And more.", time.time())
    send(capsys, monkeypatch, PROSE_ID, "Once more?")
    assert last() == scripted_reply("dev-prose", 3) == scripted_reply("dev-prose", 0)
    assert replies_given(transcript, "dev-prose", panes.PROSE) == 4
    # a session whose row names no first response counts every reply, as before
    assert fake_cli._first_response(tmp_path, {"id": "no-such-session"}) is None
    assert fake_cli._first_response(tmp_path, row) == panes.PROSE


def test_every_reply_of_the_session_that_the_fleet_binds_asks_and_only_the_second_is_paged_again():
    # C1.8's rule 11 (J82): a chat that a discussion binds is in the stream only while its newest agent turn asks.
    # dev-prose is the one session that the fleet binds a discussion to, so its opening and each of its replies
    # asks, by the gateway's own reading of a message (`prose_ask`); and only the second ends with its question,
    # which is what the scanner's stand-in pages (`fleet.questions`), as before.
    from agent_inbox.devfleet import panes
    from agent_inbox.shape.chats import prose_ask
    replies = SCRIPTED["dev-prose"]
    assert prose_ask(panes.PROSE) and all(prose_ask(reply) for reply in replies)
    assert [reply.endswith("?") for reply in replies] == [False, True, False]
    assert replies[0].startswith("Append speed it is: ")


def test_a_send_to_the_steward_is_answered_in_its_grammar_and_applied(tmp_path, capsys, monkeypatch):
    cfg = dev(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    typing_recorded(monkeypatch)
    assert send(capsys, monkeypatch, STEWARD_ID, "dev-1 b")[0] == 0
    said = records(listed(tmp_path, "conductor-dev-steward")["transcript_path"])[-1]["message"]["content"][0]["text"]
    assert parse_receipt(said)[:3] == ("applied", "dev-1", "B")
    steward = StewardReader(tmp_path / "fleet/conductor").scan()["dev-steward"]
    last = steward.decisions[-1]  # amended for Task 12a of the dashboard plan: after the two seeded ones
    assert (last.n, last.q_id, last.letter, last.option) == (3, "dev-1", "B", "follow unstable")
    assert read_live(tmp_path, STEWARD_ID)["response"] == said
    assert cfg.state_dir / "fleet/conductor" == tmp_path / "fleet/conductor"


def test_a_send_to_the_steward_whose_record_was_broken_by_hand_is_answered_and_applied_whole(tmp_path, capsys,
                                                                                           monkeypatch):
    # phase 2D, Task 4, fix round 1: the README's runbook invites a hand edit of `questions/dev-1.json`; one that
    # leaves it no JSON, then a tap on dev-1's card, is a send like any other, and the record is left as it stands
    dev(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    typing_recorded(monkeypatch)
    d = tmp_path / "fleet/conductor/dev-steward"
    (d / "questions" / "dev-1.json").write_text('{"v": 1,')
    last_said = lambda: records(listed(tmp_path, "conductor-dev-steward")["transcript_path"])[-1]["message"]["content"][0]["text"]
    assert send(capsys, monkeypatch, STEWARD_ID, "dev-1 A")[0] == 0
    said = last_said()
    assert parse_receipt(said)[:3] == ("applied", "dev-1", "A") and read_live(tmp_path, STEWARD_ID)["response"] == said
    steward = StewardReader(tmp_path / "fleet/conductor").scan()["dev-steward"]
    last = steward.decisions[-1]
    assert (last.n, last.q_id, last.letter, last.option) == (3, "dev-1", "A", "pin 24.11")
    assert steward.ledger.questions == () and [(item.slug, item.state) for item in steward.ledger.items] == [("dev-pin", "active")]
    assert parse_status((d / "STATUS").read_text()).waiting_john == 0
    assert (d / "questions" / "dev-1.json").read_text() == '{"v": 1,' and "dev-1" not in steward.records
    assert send(capsys, monkeypatch, STEWARD_ID, "dev-1 A")[0] == 0     # decided: the ledger no longer asks
    assert last_said() == "closed dev-1 D-3, nothing applied"


def test_the_fixture_steward_s_other_answers(tmp_path):
    d = steward_files(tmp_path)
    # amended for phase 2D, Task 4: nor is dev-1's record written by any of them
    kept = {name: (d / name).read_text() for name in ("LEDGER.md", "STATUS", "DECISIONS.md", "questions/dev-1.json")}
    assert respond(d, "dev-1 more", NOW) == ("dev-1: pinning 24.11 freezes the fixture lock; following unstable moves "
                                             "it weekly.")
    assert respond(d, "  DIGEST ", NOW) == "Digest: one item, dev-pin, waits on dev-1."
    long = "Please hold everything until the fixture fleet's lock file has been checked twice over."
    assert respond(d, long, NOW) == f"Noted: {long[:60]}."
    assert respond(d, "dev-1 c", NOW) == "Noted: dev-1 c."  # no option C
    assert {name: (d / name).read_text() for name in kept} == kept  # none of them writes
    assert respond(d, "Dev-1 a, if the lock builds", NOW) == "applied dev-1 A at 22:20Z"  # a condition, any case
    assert respond(d, "digest", NOW) == "Digest: one item, dev-pin, is settled by D-3."
    assert parse_status((d / "STATUS").read_text()).waiting_john == 0


def test_the_fixture_steward_drops_its_question(tmp_path):
    d = steward_files(tmp_path)
    assert respond(d, "dev-1 drop", NOW) == "dropped dev-1: dev-pin follows its default."
    steward = StewardReader(tmp_path).scan()["dev-steward"]
    # amended for Task 12a of the dashboard plan: the two seeded decisions stand; and for phase 2D, Task 4: a drop
    # appends its own line after them, its letter `drop` and its text the default that applies (steward/CLAUDE.md
    # section 10), and closes dev-1's record by it (C8.11)
    assert steward.ledger.questions == () and [decision.n for decision in steward.decisions] == [1, 2, 3]
    assert (d / "DECISIONS.md").read_text().splitlines()[-1] == (
        "D-3 20261107T222010Z dev-1 drop hold | by: John, in my session (pane, Discord or app, not distinguishable) | "
        "post: - | mail: -")
    last = steward.decisions[-1]
    assert (last.q_id, last.letter, last.option, last.who_kind) == ("dev-1", "drop", "hold", "john")
    assert json.loads((d / "questions" / "dev-1.json").read_text())["closed"] == {
        "at": "20261107T222010Z", "how": "drop", "letter": None, "decision": "D-3"}
    assert [(item.slug, item.state) for item in steward.ledger.items] == [("dev-pin", "waiting-john")]
    # a second drop, and a drop of a question a letter decided, write no second line and leave the record as it is
    kept = {name: (d / name).read_text() for name in ("DECISIONS.md", "questions/dev-1.json")}
    assert respond(d, "dev-1 drop", NOW + 60) == "dropped dev-1: dev-pin follows its default."
    assert respond(d, "dev-1 A", NOW + 60) == "closed dev-1 D-3, nothing applied"
    assert {name: (d / name).read_text() for name in kept} == kept


def test_write_fleet_makes_the_live_directory_and_empties_it_of_a_past_fleet_s_state(tmp_path):
    dev(tmp_path)
    live = tmp_path / LIVE
    assert live.is_dir() and live.stat().st_mode & 0o777 == 0o700 and list(live.iterdir()) == []
    write_live(tmp_path, MENU_ID, substate="idle-at-empty-prompt")
    fleet.write_fleet(load_config("dev", state_dir=tmp_path))  # a fleet written again starts at its menu
    assert list(live.iterdir()) == [] and read_live(tmp_path, MENU_ID) == {}


def test_write_live_refuses_a_key_that_is_no_live_key_and_writes_nothing(tmp_path):
    dev(tmp_path)
    write_live(tmp_path, MENU_ID, substate="idle-at-empty-prompt")
    with pytest.raises(ValueError, match="not a live key: title, tool"):
        write_live(tmp_path, MENU_ID, substate="interactive-menu", title="renamed", tool="codex")
    assert read_live(tmp_path, MENU_ID) == {"substate": "idle-at-empty-prompt"}  # the keys it knows unwritten too
    with pytest.raises(ValueError, match="not a session id"):
        write_live(tmp_path, "../fleet", substate="idle-at-empty-prompt")
    assert sorted(path.name for path in (tmp_path / LIVE).iterdir()) == [f"{MENU_ID}.json"]


# Task 12b of the dashboard plan: a response's time, and the sessions with no pane.

def test_a_response_is_stamped_with_the_wall_clock_s_time_and_no_caller_gives_the_stamp(tmp_path, monkeypatch):
    dev(tmp_path)
    assert "response_at" in talkback.LIVE_KEYS
    wall = SimpleNamespace(time=lambda: NOW + 0.25, strftime=time.strftime, gmtime=time.gmtime)
    monkeypatch.setattr(talkback, "time", wall)
    write_live(tmp_path, MENU_ID, substate="idle-at-empty-prompt")  # no response, no stamp
    assert read_live(tmp_path, MENU_ID) == {"substate": "idle-at-empty-prompt"}
    write_live(tmp_path, MENU_ID, response="RECORDED 2")
    said = {"substate": "idle-at-empty-prompt", "response": "RECORDED 2", "response_at": "2026-11-07T22:20:10.250Z"}
    assert read_live(tmp_path, MENU_ID) == said  # a transcript's record time, as `user_record` stamps one
    assert said["response_at"] == user_record("x", parent=None, session_uuid=S, now=NOW + 0.25)["timestamp"]
    wall.time = lambda: NOW + 60
    write_live(tmp_path, MENU_ID, status="waiting")  # a merge that names no response keeps its time
    assert read_live(tmp_path, MENU_ID) == {**said, "status": "waiting"}
    with pytest.raises(ValueError, match="response_at"):  # the stamp is write_live's own, with a response or without
        write_live(tmp_path, MENU_ID, response_at="2026-11-07T00:00:00.000Z")
    with pytest.raises(ValueError, match="response_at"):
        write_live(tmp_path, MENU_ID, response="RECORDED 3", response_at="2026-11-07T00:00:00.000Z")
    assert read_live(tmp_path, MENU_ID) == {**said, "status": "waiting"}  # and nothing was written
    write_live(tmp_path, MENU_ID, response="RECORDED 2")  # the same words said again are said at the later time
    assert read_live(tmp_path, MENU_ID)["response_at"] == "2026-11-07T22:21:10.000Z"


def test_the_same_words_said_again_are_a_new_version_and_are_not_answered_unchanged(tmp_path, capsys, monkeypatch):
    # M9 of the dashboard's whole-branch review: agent-deck's version names the transcript's state, which every reply
    # moves; a version of the words alone left `Noted.` said twice `unchanged`, and the gateway's said time at the first
    # amended for phase 2D, Task 11: the stand-in's version is now the transcript's own, its file's size and time, so
    # each reply here is said as the fleet says one, a record appended with the live response (`say`)
    dev(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    wall = SimpleNamespace(time=lambda: NOW, strftime=time.strftime, gmtime=time.gmtime)
    monkeypatch.setattr(talkback, "time", wall)
    output = lambda *flags: answered(capsys, "session", "output", "--json", *flags, MENU_ID)[1]
    transcript = Path(listed(tmp_path, "dev-menu")["transcript_path"])
    def say(text):
        write_live(tmp_path, MENU_ID, response=text)
        append(transcript, [assistant_record([{"type": "text", "text": text}], parent=last_uuid(transcript),
                                             session_uuid=S, now=wall.time())])
    say("Noted.")
    first = output()
    assert (first["content"], first["timestamp"]) == ("Noted.", "2026-11-07T22:20:10.000Z")
    unchanged = {"success": True, "unchanged": True, "content_version": first["content_version"]}
    assert output("--if-version", first["content_version"]) == unchanged
    wall.time = lambda: NOW + 1.134
    say("Noted.")
    again = output("--if-version", first["content_version"])
    assert (again["content"], again["timestamp"]) == ("Noted.", "2026-11-07T22:20:11.134Z")  # the whole answer
    assert again["content_version"] != first["content_version"] and again == output()
    assert output("--if-version", again["content_version"]) == {**unchanged,
                                                                "content_version": again["content_version"]}
    assert again["content_version"] == fake_cli.content_version(transcript)
    # the version is agent-deck's own form, `v1-<path hash>-<size>-<mtime ns>`, one word that the gateway keeps and
    # sends back (`sources.VERSION`)
    assert VERSION.fullmatch(again["content_version"]) and re.fullmatch(r"v1-[0-9a-f]{8}-[0-9]+-[0-9]+",
                                                                        again["content_version"])
    # a live state that names no response leaves the version as it is
    write_live(tmp_path, MENU_ID, status="waiting")
    assert output()["content_version"] == again["content_version"]


def test_a_response_said_at_a_given_time_is_stamped_with_it_and_only_a_response_takes_one(tmp_path, monkeypatch):
    # phase 2D, Task 11: `dev-fleet declare` says its response a second after its record, whatever the wall clock reads
    dev(tmp_path)
    wall = SimpleNamespace(time=lambda: NOW + 60, strftime=time.strftime, gmtime=time.gmtime)
    monkeypatch.setattr(talkback, "time", wall)
    write_live(tmp_path, MENU_ID, response="Declared.", said_at=NOW + 1.25)
    assert read_live(tmp_path, MENU_ID) == {"response": "Declared.", "response_at": "2026-11-07T22:20:11.250Z"}
    with pytest.raises(ValueError, match="said_at"):  # a time with nothing said at it
        write_live(tmp_path, MENU_ID, substate="idle-at-empty-prompt", said_at=NOW)
    assert read_live(tmp_path, MENU_ID) == {"response": "Declared.", "response_at": "2026-11-07T22:20:11.250Z"}
    write_live(tmp_path, MENU_ID, response="Declared.")  # and with none given, the wall clock's, as before
    assert read_live(tmp_path, MENU_ID)["response_at"] == "2026-11-07T22:21:10.000Z"


def test_a_send_to_a_session_with_no_pane_is_refused_before_anything_is_read_or_typed(tmp_path, capsys, monkeypatch):
    dev(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    calls = typing_recorded(monkeypatch)
    idle = listed(tmp_path, "dev-idle")
    assert "tmux_session" not in idle
    class Unread:
        @property
        def buffer(self):
            raise AssertionError("the message was read")
    monkeypatch.setattr("sys.stdin", Unread())
    argv = ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait", "--require-input-prompt", "--"]
    assert fake_cli.main([*argv, idle["id"]]) == 2
    said = capsys.readouterr()
    assert said.out == "" and "has no pane" in said.err
    # a menu its row says is open changes nothing: with no pane there are no keys for it to refuse, and no answer
    write_live(tmp_path, idle["id"], substate="interactive-menu")
    assert answered(capsys, *argv, idle["id"]) == (2, None)
    assert calls == [] and read_live(tmp_path, idle["id"]) == {"substate": "interactive-menu"}  # and nothing said
