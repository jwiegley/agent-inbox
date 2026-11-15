# gateway/tests/test_fleet_shape.py
import dataclasses
import itertools

import pytest
from agent_inbox.clock import parse_ts
from agent_inbox.readers.catalog import Background, parse_session
from agent_inbox.readers.said import RESPONSE_MOST, SAID_MOST, Said, kept_of, said_line
from agent_inbox.readers.scanstate import PassResult, StateView
from agent_inbox.sanitize import sanitize
from agent_inbox.shape import fleet as fleet_shape
from agent_inbox.shape.fleet import (DETAIL_MOST, IDLE_WORK, SHELL_WORD, Around, background_kind, busy, doing_line, halted,
                                     limit_at, location, own_doing_line, response_block, word_of)
from agent_inbox.vocab import FLEET_REASONS

ARES = "0a1b2c3d-1794000000"
DOORBELL = "agent-mail watch conductor-nix-steward --doorbell --parent 4242"

def S(remote=None, **row):
    return parse_session({"id": ARES, "title": "ares-pipeline", **row}, remote or "hera", remote)

# The kind's and busy's vectors are R2's own (director/test_app_turns.py:589-690 at 38a1822), each as agent-deck's row.
KINDS = [  # R2's test_background_kind_reads_agent_decks_kind_first, all 30 rows
    ({}, None), ({"background_work": {}}, None), ({"substate": "idle-at-empty-prompt"}, None),
    ({"status": "running"}, None),
    ({"background_work": {"kind": "workflow", "task": "tailscale-audit"}}, "workflow"),
    ({"background_work": {"kind": "agent", "task": "Collect the details of R2"}}, "agent"),
    ({"background_work": {"kind": "bash", "task": "tail -f build.log"}}, "bash"),
    ({"background_work": {"kind": "monitor", "task": "1 monitor"}}, "monitor"),
    ({"background_work": {"kind": "watcher", "task": "Wait for the build marker"}}, "watcher"),
    ({"substate": "watching", "background_work": {"kind": "workflow", "task": "landing"}}, "workflow"),
    ({"background_work": {"kind": "shell", "task": "build"}}, "unknown"),
    ({"background_work": {"task": "tail -f x"}}, "unknown"),
    ({"background_work": ["sleep"]}, "unknown"), ({"background_work": {"step": 3}}, "unknown"),
    ({"substate": "watching"}, "watching"),
    ({"substate": "watching", "substate_detail": "1 watching · CI"}, "watching"),
    ({"substate": "background-work", "substate_detail": "workflow landing 1/3 · 2m"}, "workflow"),
    ({"substate": "background-work", "substate_detail": "agent Collect the details"}, "agent"),
    ({"substate": "background-work", "substate_detail": "bash Watch the mailbox"}, "bash"),
    ({"substate": "background-work", "substate_detail": "monitor CI"}, "monitor"),
    ({"substate": "background-work", "substate_detail": "watcher Wait for CI"}, "watcher"),
    ({"substate": "background-work", "substate_detail": "1 shell · npm test"}, "bash"),
    ({"substate": "background-work", "substate_detail": "2 shells, 1 monitor"}, "bash"),
    ({"substate": "background-work", "substate_detail": "2 watching · CI"}, "watching"),
    ({"substate": "background-work", "substate_detail": "tail -f build.log"}, "shell"),
    ({"substate": "background-work", "substate_detail": "tailscale-audit 2/5"}, "tool"),
    ({"substate": "background-work", "substate_detail": "Collect the details"}, "tool"),
    ({"substate": "background-work", "substate_detail": "agent-inbox-understand 1/7"}, "tool"),
    ({"substate": "background-work", "substate_detail": ""}, None),
    ({"substate": "background-work"}, None)]

@pytest.mark.parametrize("row,kind", KINDS)
def test_the_background_kind_is_r2s(row, kind):
    assert len(KINDS) == 30 and background_kind(S(**row)) == kind

@pytest.mark.parametrize("detail,kind", [
    ("  Bash tail -f build.log\n", "bash"), ("WORKFLOW landing 1/3", "workflow"), ("1 Shell", "bash"),
    ("3 WATCHING · CI", "watching"), ("bash", "bash"), ("bash-completion setup", "tool"), ("agents gather", "tool"),
    ("12 shells", "bash"), ("1 shellfish", "tool"), ("shells 2", "tool"), ("Sleep 600", "shell"),
    ("sh -c ./run", "shell"),
    ("watch -n5 make", "shell"), ("nohup bash -c ./run", "shell"), ("run in a shell", "shell"),   # each of SHELL_WORD's six
    ("watchdog reset", "tool"), ("details of the tail", "shell"), (" \n ", None)])
def test_the_detail_is_read_stripped_and_case_folded_by_whole_words(detail, kind):
    assert background_kind(S(substate="background-work", substate_detail=detail)) == kind

def test_a_detail_names_a_kind_only_under_background_work_and_a_remotes_row_is_read_by_it_alone():
    assert background_kind(S(substate="running", substate_detail="bash tail -f x")) is None
    assert background_kind(S(substate="usage-limit", substate_detail="1 shell")) is None
    remote = S(remote="clio", status="running", substate="background-work", substate_detail="1 shell")
    assert (remote.host, remote.background, background_kind(remote), busy(remote)) == ("clio", None, "bash", False)
    remote = S(remote="clio", status="running", substate="background-work", substate_detail="workflow landing 1/3")
    assert (background_kind(remote), busy(remote), doing_line(remote)) == ("workflow", True, "workflow landing 1/3")

BUSY = [  # R2's test_source_busy_reads_agent_decks_kind_first, all 20 rows
    ({"status": "waiting"}, False), ({"status": "idle", "substate": "idle-at-empty-prompt"}, False),
    ({"status": "running"}, True), ({"status": "running", "substate": "running"}, True),
    ({"status": "running", "substate": "background-work", "substate_detail": "workflow tailscale-audit 2/5 · 3m10s",
      "background_work": {"kind": "workflow", "task": "tailscale-audit", "step": 2, "steps": 5, "elapsed": "3m10s",
                          "source": "pane"}}, True),
    ({"status": "running", "substate": "background-work", "substate_detail": "agent Collect the details of R2",
      "background_work": {"kind": "agent", "task": "Collect the details of R2", "source": "transcript"}}, True),
    ({"status": "waiting", "substate": "idle-at-empty-prompt",
      "background_work": {"kind": "agent", "task": "Explore the archive"}}, True),
    ({"status": "waiting", "substate": "watching", "substate_detail": "1 watching · 1 monitor",
      "background_work": {"kind": "monitor", "count": 1, "task": "1 monitor", "source": "pane"}}, False),
    ({"status": "waiting", "substate": "watching", "substate_detail": "1 watching · Wait for the build marker",
      "background_work": {"kind": "watcher", "task": "Wait for the build marker", "source": "transcript"}}, False),
    ({"status": "waiting", "substate": "watching"}, False), ({"status": "idle", "substate": "watching"}, False),
    ({"status": "running", "substate": "background-work", "substate_detail": "bash 1 shell",
      "background_work": {"kind": "bash", "task": "1 shell", "source": "pane"}}, False),
    ({"status": "running", "substate": "background-work", "substate_detail": "bash Ring the mail doorbell",
      "background_work": {"kind": "bash", "task": "Ring the mail doorbell", "source": "transcript"}}, False),
    ({"status": "running", "substate": "background-work", "substate_detail": "agent Collect the details"}, True),
    ({"status": "running", "substate": "background-work", "substate_detail": "1 shell"}, False),
    ({"status": "waiting", "substate": "background-work"}, False),
    ({"status": "idle", "substate": "background-work"}, False),
    ({"status": "running", "substate": "background-work"}, True),
    ({"status": "running", "substate": "background-work", "background_work": "yes"}, True),
    ({"status": "running", "substate": "background-work", "background_work": {"kind": "teammate", "task": "1 shell"}},
     True),
    # :690's, test_a_running_substate_is_busy_whatever_the_status
    ({"status": "waiting", "substate": "running"}, True),
    # test_a_doorbell_does_not_hold_a_turn's fourth shape, a watching row whose detail is the doorbell's command line
    ({"status": "waiting", "substate": "watching", "substate_detail": "1 watching · " + DOORBELL}, False),
    # a tool is busy, a shell named by a word of its detail is not, and a running substate decides over idle work
    ({"status": "waiting", "substate": "background-work", "substate_detail": "tailscale-audit 2/5"}, True),
    ({"status": "running", "substate": "background-work", "substate_detail": "tail -f build.log"}, False),
    ({"status": "running", "substate": "running", "background_work": {"kind": "bash"}}, True),
    ({}, False), ({"status": "starting"}, False), ({"status": "error"}, False)]

@pytest.mark.parametrize("row,expected", BUSY)
def test_busy_is_r2s_and_a_halted_session_never_is(row, expected):
    assert busy(S(**row)) is expected
    for status in ("stopped", "queued"):
        assert busy(S(**{**row, "status": status})) is False and halted(S(status=status))

def test_halted_is_stopped_or_queued_alone():
    for status in (None, "running", "waiting", "idle", "starting", "error", "Stopped", ""):
        assert halted(S(status=status)) is False
    assert halted(S(status="stopped")) is True and halted(S(status="queued")) is True

DOING_ROWS = [
    ({"background_work": {"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s"}},
     "workflow: ledger-check · 3/5 · 6m12s"),                         # hera's form, as C3.7's `doing` bullet gives it
    ({"background_work": {"kind": "workflow", "task": "ledger-check", "step": 0, "steps": 5}},
     "workflow: ledger-check · 0/5"),
    ({"background_work": {"kind": "workflow", "elapsed": "18m32s"}}, "workflow · 18m32s"),
    ({"background_work": {"kind": "workflow", "step": 2}}, "workflow"),          # a step with no steps is no progress
    ({"background_work": {"kind": "workflow", "task": "landing", "steps": 5}}, "workflow: landing"),  # nor steps alone
    ({"background_work": {"kind": "agent", "task": "Explore the archive"}}, "agent: Explore the archive"),
    ({"background_work": {"kind": "agent"}}, "agent"),
    ({"background_work": {"kind": "agent", "task": "Explore", "step": 1, "steps": 2, "elapsed": "2m"}},
     "agent: Explore · 2m"),                                          # progress is a workflow's; the time any kind's
    ({"background_work": {"kind": "bash", "task": DOORBELL}}, "background shell"),
    ({"background_work": {"kind": "bash", "task": DOORBELL, "elapsed": "1h 2m"}}, "background shell · 1h 2m"),
    ({"background_work": {"kind": "monitor", "count": 1, "task": "1 monitor"}}, "monitor"),
    ({"background_work": {"kind": "watcher", "task": "Wait for the build marker"}}, "watcher armed"),
    ({"background_work": {"kind": "teammate", "task": "x"}}, "background work"),
    ({"background_work": "yes"}, "background work"),
    # the row's background work decides over its substate and its detail
    ({"substate": "watching", "background_work": {"kind": "workflow", "task": "landing"}}, "workflow: landing"),
    ({"substate": "background-work", "substate_detail": "bash " + DOORBELL, "background_work": {"kind": "agent"}},
     "agent"),
    ({"background_work": {"kind": "workflow", "task": "{task} {0} {elapsed}"}}, "workflow: {task} {0} {elapsed}"),
    ({"substate": "watching"}, "watcher armed"),
    ({"substate": "watching", "substate_detail": "1 watching · " + DOORBELL}, "watcher armed"),
    ({"substate": "background-work", "substate_detail": "bash " + DOORBELL}, "background shell"),
    ({"substate": "background-work", "substate_detail": "tail -f build.log"}, "background shell"),
    ({"substate": "background-work", "substate_detail": "monitor CI"}, "monitor"),
    ({"substate": "background-work", "substate_detail": "watcher Wait for CI"}, "watcher armed"),
    ({"substate": "background-work", "substate_detail": "2 watching · CI"}, "watcher armed"),
    ({"substate": "background-work", "substate_detail": "workflow ledger-check 3/5 · 6m12s"},
     "workflow ledger-check 3/5 · 6m12s"),      # C3.7's on-screen example: a remote's workflow, its detail as it stands
    ({"substate": "background-work", "substate_detail": "agent  Collect\nthe details"}, "agent Collect the details"),
    ({"substate": "background-work", "substate_detail": "tailscale-audit 2/5"}, "tailscale-audit 2/5"),
    ({"substate": "usage-limit", "substate_detail": "resets 4pm (America/Los_Angeles)"},
     "resets 4pm (America/Los_Angeles)"),
    ({"substate_detail": "\x07compacting \u200bthe  conversation\r\n"}, "compacting the conversation"),  # no substate
    ({"substate": "background-work", "substate_detail": "d" * 300}, "d" * 199 + "…"),
    ({"substate": "background-work", "substate_detail": "d" * 200}, "d" * 200),
    ({"substate": "background-work"}, None), ({"substate": "running"}, None), ({}, None),
    ({"substate": "background-work", "substate_detail": ""}, None),
    ({"substate": "background-work", "substate_detail": "\x00\u200b"}, None),   # nothing of it is left to show
    ({"substate": "idle-at-empty-prompt", "substate_detail": "  "}, None)]

@pytest.mark.parametrize("row,line", DOING_ROWS)
def test_the_doing_line_is_c11_9s(row, line):
    assert doing_line(S(**row)) == line
    assert line is None or len(line) <= DETAIL_MOST == 200

def test_a_detail_that_names_a_shell_never_reaches_the_doing_line():      # Review Focus 4
    secret = "export TOKEN=sk-ant-api03-LEAKLEAKLEAKLEAKLEAK && sh -c ./run"
    for row in ({"background_work": {"kind": "bash", "task": secret}},
                {"substate": "background-work", "substate_detail": "bash " + secret},
                {"substate": "background-work", "substate_detail": secret},
                {"substate": "background-work", "substate_detail": "1 shell · " + secret}):
        assert doing_line(S(**row)) == "background shell"
    shown = doing_line(S(substate="background-work", substate_detail="agent Use sk-ant-api03-LEAKLEAKLEAKLEAKLEAK"))
    assert shown.startswith("agent Use sk-a⟨masked") and "LEAKLEAK" not in shown

def test_a_remote_rows_command_line_that_names_no_shell_is_a_tools_detail_and_is_served_sanitized():
    # The boundary, as the contracts have it (the ruling on Task 3): a remote's row carries no `background_work`, so
    # a bare command line with none of C3.8's shell words reads kind `tool` and is C11.9's `{detail}`: served, with
    # the sanitizer's masks and its cut. Its words that are no credential (a host, a database's name) show.
    bare = "PGPASSWORD=hunter2hunter2abc psql -h db7.example.net ledger_prod -f migrate.sql"
    remote = S("clio", status="running", substate="background-work", substate_detail=bare)
    assert remote.background is None and SHELL_WORD.search(bare) is None
    assert (background_kind(remote), busy(remote)) == ("tool", True)
    assert word_of(remote, Around(), TZ)[:2] == ("working", "background_work")
    assert doing_line(remote) == "PGPASSWORD=hunt⟨masked 17⟩2abc psql -h db7.example.net ledger_prod -f migrate.sql"
    named = dataclasses.replace(remote, substate_detail=bare + " | tail -1")    # the same line once it names a shell
    assert (background_kind(named), busy(named), doing_line(named)) == ("shell", False, "background shell")
    assert word_of(named, Around(), TZ)[:2] == ("idle", "at_prompt_shell")

def test_the_kinds_whose_line_is_the_kind_alone_are_those_that_leave_a_session_at_its_prompt():
    assert set(fleet_shape._KIND_LINE) == set(fleet_shape._PROMPT_KINDS) == set(IDLE_WORK)

# F3 of the whole-branch review (SEC-11): `{detail}` is sanitized again once its white space is joined, as a task is.
SPLIT_CREDENTIALS = [
    ("deploy --password\nhunter2hunter2abc", "deploy --password hunt⟨masked 17⟩2abc"),
    ("deploy --password\r\nhunter2hunter2abc", "deploy --password hunt⟨masked 17⟩2abc"),
    ("deploy --password\u00a0hunter2hunter2abc", "deploy --password hunt⟨masked 17⟩2abc"),      # a no-break space
    ("deploy --password\u2028hunter2hunter2abc", "deploy --password hunt⟨masked 17⟩2abc"),      # a line separator
    ("run token\n= abcdefgh12345678XYZ", "run token = abcd⟨masked 19⟩8XYZ"),
    ("export API_KEY\n=abcdefgh12345678XYZ", "export API_KEY =abcd⟨masked 19⟩8XYZ")]

@pytest.mark.parametrize("detail,line", SPLIT_CREDENTIALS)
@pytest.mark.parametrize("row", [dict(remote="clio", status="running", substate="background-work"),
                                 dict(status="running", substate="running"), dict(status="waiting")])
def test_a_credential_split_across_white_space_in_a_detail_is_masked(row, detail, line):
    got = doing_line(S(**row, substate_detail=detail))
    assert got == line and sanitize(got) == got
    assert not any(word in got for word in ("hunter2hunter2abc", "abcdefgh12345678XYZ"))

def test_a_details_first_pass_stands_and_its_cut_counts_the_second_passes_mask():
    token = "ghp_" + "A1b2C3d4" * 5
    assert doing_line(S(substate_detail=f"audit\u200b {token}\x07 --password\nhunter2hunter2abc")) == (
        "audit ghp_⟨masked 44⟩C3d4 --password hunt⟨masked 17⟩2abc")
    long = "x" * 180 + " --password\nhunter2hunter2abc"               # 209 characters once joined, 211 once masked
    assert doing_line(S(substate_detail=long)) == "x" * 180 + " --password hunt⟨ma…"

# M2, M16 and M40 of the whole-branch review: no doing line passes DETAIL_MOST, whatever its parts' lengths.
@pytest.mark.parametrize("work", [
    Background("workflow", None, "t" * 80, 3, 5, "9" * 400 + "s", None),
    Background("workflow", None, "t" * 80, 10 ** 150, 10 ** 150, None, None),
    Background("workflow", None, "t" * 500, 3, 5, "6m12s", None),
    Background("agent", None, None, None, None, "1s " * 5000 + "1s", None),
    Background("bash", None, None, None, None, "9" * 5000 + "s", None)])
def test_no_doing_line_passes_200_characters_whatever_its_parts_lengths(work):
    line = doing_line(dataclasses.replace(S(), background=work))
    assert len(line) == DETAIL_MOST == 200 and line.endswith("…") and line.startswith(("workflow", "agent", "background shell"))

@pytest.mark.parametrize("work,line", [
    ({"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "9" * 400 + "s"}, "workflow: ledger-check · 3/5"),
    ({"kind": "workflow", "task": "ledger-check", "step": 10 ** 4000, "steps": 10 ** 4000, "elapsed": "6m12s"},
     "workflow: ledger-check · 6m12s"),
    ({"kind": "workflow", "task": "t" * 500, "step": 999_999_999, "steps": 999_999_999, "elapsed": "999h 59m 59s 59s"},
     "workflow: " + "t" * 79 + "… · 999999999/999999999 · 999h 59m 59s 59s")])
def test_a_rows_step_steps_and_elapsed_out_of_their_bounds_are_left_out_of_its_doing_line(work, line):
    assert doing_line(S(background_work=work)) == line and len(line) <= DETAIL_MOST

def test_a_monitors_and_a_watchers_task_never_reach_the_doing_line_either():
    secret = "curl -H 'Authorization: Bearer LEAKLEAKLEAKLEAKLEAK' https://ci.example/poll"
    for kind, line in (("monitor", "monitor"), ("watcher", "watcher armed")):
        for row in ({"background_work": {"kind": kind, "task": secret}},
                    {"substate": "background-work", "substate_detail": f"{kind} {secret}"}):
            assert doing_line(S(**row)) == line
    for row in ({"substate": "watching", "substate_detail": "1 watching · " + secret},
                {"substate": "background-work", "substate_detail": "1 watching · " + secret}):
        assert doing_line(S(**row)) == "watcher armed"

# F12 of the app's whole-branch review (C3.7's on-screen read): there the doing line names a session's own work, so a
# session whose only work is of IDLE_WORK has none, and its row shows what it said.
IDLE_WORK_ROWS = [  # the background kind, a row of that kind, and the row's doing line
    ("bash", {"background_work": {"kind": "bash", "task": DOORBELL}}, "background shell"),
    ("bash", {"background_work": {"kind": "bash", "elapsed": "1h 2m"}}, "background shell · 1h 2m"),   # a line of two parts
    ("bash", {"substate": "background-work", "substate_detail": "2 shells, 1 monitor"}, "background shell"),
    ("shell", {"substate": "background-work", "substate_detail": "tail -f build.log"}, "background shell"),
    ("monitor", {"background_work": {"kind": "monitor", "count": 1, "task": "1 monitor"}}, "monitor"),
    ("monitor", {"substate": "background-work", "substate_detail": "monitor CI"}, "monitor"),
    ("watcher", {"background_work": {"kind": "watcher", "task": "Wait for the build marker"}}, "watcher armed"),
    ("watcher", {"substate": "background-work", "substate_detail": "watcher Wait for CI"}, "watcher armed"),
    # a turn running over a doorbell: the row reads Working, and the watcher is still no work of the turn's
    ("watcher", {"status": "running", "substate": "running", "background_work": {"kind": "watcher"}}, "watcher armed"),
    ("watching", {"substate": "watching"}, "watcher armed"),
    ("watching", {"substate": "watching", "substate_detail": "1 watching · " + DOORBELL}, "watcher armed"),
    ("watching", {"substate": "background-work", "substate_detail": "2 watching · CI"}, "watcher armed")]

@pytest.mark.parametrize("kind,row,line", IDLE_WORK_ROWS)
def test_a_shell_a_monitor_or_a_watcher_alone_is_no_work_of_the_sessions_own(kind, row, line):
    session = S(**row)
    assert {kind for kind, _, _ in IDLE_WORK_ROWS} == set(IDLE_WORK)             # every kind of IDLE_WORK is among them
    assert (background_kind(session), doing_line(session)) == (kind, line) and own_doing_line(session) is None

@pytest.mark.parametrize("row,line", [
    ({"background_work": {"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s"}},
     "workflow: ledger-check · 3/5 · 6m12s"),
    ({"background_work": {"kind": "workflow"}}, "workflow"),
    ({"background_work": {"kind": "agent", "count": 3}}, "agent"),                # a count of subagents
    ({"background_work": {"kind": "agent", "count": 2, "task": "Explore the archive", "elapsed": "2m"}},
     "agent: Explore the archive · 2m"),
    ({"background_work": {"kind": "teammate", "task": "x"}}, "background work"),  # a kind agent-deck does not define
    ({"background_work": "yes"}, "background work"),
    # the row's background work decides over a substate and a detail that name idle work
    ({"substate": "watching", "background_work": {"kind": "workflow", "task": "landing"}}, "workflow: landing"),
    ({"substate": "background-work", "substate_detail": "bash " + DOORBELL, "background_work": {"kind": "agent"}},
     "agent"),
    ({"substate": "background-work", "substate_detail": "workflow ledger-check 3/5 · 6m12s"},
     "workflow ledger-check 3/5 · 6m12s"),                                        # a remote's workflow, by its detail
    ({"substate": "background-work", "substate_detail": "agent Collect the details"}, "agent Collect the details"),
    ({"substate": "background-work", "substate_detail": "tailscale-audit 2/5"}, "tailscale-audit 2/5"),   # a tool
    ({"substate": "usage-limit", "substate_detail": "resets 4pm (America/Los_Angeles)"},
     "resets 4pm (America/Los_Angeles)"),
    ({"status": "running", "substate": "running", "substate_detail": "running tests"}, "running tests"),
    # the kind decides, never the text: a detail of no idle kind that reads as one of the three lines is served
    ({"status": "running", "substate": "running", "substate_detail": "watcher armed"}, "watcher armed"),
    ({"status": "running", "substate": "running", "substate_detail": "background shell"}, "background shell"),
    ({"substate_detail": "monitor"}, "monitor")])
def test_any_other_work_is_the_sessions_own_and_its_own_doing_line_is_its_doing_line(row, line):
    session = S(**row)
    assert background_kind(session) not in IDLE_WORK
    assert own_doing_line(session) == doing_line(session) == line

@pytest.mark.parametrize("row", [{}, {"status": "running"}, {"substate": "running"}, {"substate": "background-work"},
                                 {"substate": "background-work", "substate_detail": "\x00\u200b"},
                                 {"substate": "idle-at-empty-prompt", "substate_detail": "  "}])
def test_a_session_with_no_doing_line_has_no_own_doing_line(row):
    assert doing_line(S(**row)) is None and own_doing_line(S(**row)) is None

TZ = "America/Los_Angeles"
T = parse_ts
STEWARD = {"status": "waiting", "conductor_name": "nix-steward"}
MENU = {"status": "waiting", "substate": "interactive-menu"}
SINCE = T("2026-11-12T20:14:00.000Z")       # 12:14 on hera
RESET = T("2026-11-13T00:00:00.000Z")       # 16:00 on hera
PAUSED = T("2026-11-12T21:05:00.000Z")      # a steward's pause
OLD = T("2026-11-12T19:30:00.000Z")         # the stamp of a STATUS gone stale
PROGRESS = T("2026-11-12T21:48:00.000Z")    # when a stalled pane last changed: 13:48 on hera

WORDS = [  # row, around, what it reads: in C3.8's order, a comment where a row is reached by its precedence
    (dict(status="running", substate="running"), Around(reachable=False, since=SINCE, asked=2, asking_open=True),
     ("unreachable", "host_unreachable", "hera unreachable since 12:14")),
    (MENU, Around(asked=1, asking_open=True), ("needs_you", "waiting_on_you", "1 waiting on you")),
    (dict(status="error", substate="auth-401"), Around(asked=3, asking_open=True),
     ("needs_you", "waiting_on_you", "3 waiting on you")),                         # Needs you precedes Error
    (STEWARD, Around(steward=True, asked=1, asking_open=True, waiting_john=2), ("needs_you", "waiting_on_you", "2 waiting on you")),
    (STEWARD, Around(steward=True, waiting_john=1), ("needs_you", "waiting_on_you", "1 waiting on you")),
    ({**STEWARD, "status": "stopped"}, Around(steward=True, waiting_john=3), ("stopped", "stopped", "stopped")),  # ruling 18
    ({**STEWARD, "status": "stopped"}, Around(steward=True, waiting_john=3, asked=1, asking_open=True),
     ("needs_you", "waiting_on_you", "1 waiting on you")),                         # its asked items still do
    (MENU, Around(), ("needs_you", "menu_open", "menu open, not yet in the inbox")),
    (MENU, Around(stalled=True, progress_at=None), ("needs_you", "menu_open", "menu open, not yet in the inbox")),  # a notice hides no menu
    (MENU, Around(asking_open=True), ("idle", "at_prompt", "at its prompt")),      # answered and in flight
    (MENU, Around(card_closed=True), ("idle", "at_prompt", "at its prompt")),      # RR3: its card closed after the listing that shows the menu
    (MENU, Around(card_closed=True, asked=1, asking_open=True), ("needs_you", "waiting_on_you", "1 waiting on you")),   # another of its cards still asks
    ({**MENU, "status": "running"}, Around(card_closed=True), ("working", "turn_running", "turn running")),   # read by the rows below, as they stand
    (dict(status="error", substate="auth-401"), Around(), ("error", "auth_failed", "authentication failed")),
    (dict(status="running", substate="auth-401"), Around(), ("error", "auth_failed", "authentication failed")),
    (dict(status="waiting", substate="account-blocked"), Around(), ("error", "account_blocked", "account blocked")),
    (dict(status="error", substate="model-unavailable"), Around(), ("error", "model_unavailable", "model unavailable")),
    (dict(status="error", substate="process-exited", exit_code=137), Around(), ("error", "process_exited", "process exited with code 137")),
    (dict(status="error", substate="process-exited", exit_code=0), Around(), ("error", "process_exited", "process exited with code 0")),
    (dict(status="error", substate="process-exited"), Around(), ("error", "process_exited", "process exited")),
    (dict(status="error", substate="unknown-exit"), Around(), ("error", "exited_unknown", "exited for an unknown reason")),
    (dict(status="error"), Around(), ("error", "error", "agent-deck reports an error")),
    (dict(status="error", substate="hook-lag"), Around(), ("error", "error", "agent-deck reports an error")),
    (dict(), Around(), ("error", "status_unknown", "agent-deck status not known")),
    (dict(status="paused"), Around(), ("error", "status_unknown", "agent-deck status not known")),
    (dict(status="stopped", substate="auth-401"), Around(), ("stopped", "stopped", "stopped")),       # halted: no Error
    (dict(status="waiting", substate="usage-limit"), Around(limit_at=RESET), ("limited", "usage_limit", "usage limit, resets 16:00")),
    (dict(status="error", substate="usage-limit"), Around(), ("limited", "usage_limit", "usage limit")),
    (dict(status="waiting", substate="model-limit"), Around(limit_at=RESET), ("limited", "model_limit", "model limit, resets 16:00")),
    (dict(status="error", substate="model-limit"), Around(), ("limited", "model_limit", "model limit")),
    (dict(status="queued", substate="usage-limit"), Around(limit_at=RESET), ("stopped", "queued", "queued; starts when its group has room")),
    (STEWARD, Around(steward=True, paused_since=T("2026-11-12T21:05:00.000Z"), stale=True, status_at=T("2026-11-12T19:30:00.000Z")),
     ("paused", "paused", "paused since 21:05Z")),                                  # Paused precedes Stale (ruling 22)
    (STEWARD, Around(steward=True, stale=True, status_at=T("2026-11-12T19:30:00.000Z")), ("stale", "status_old", "no STATUS since 19:30Z")),
    (dict(status="running", substate="running"), Around(stalled=True, progress_at=T("2026-11-12T21:48:00.000Z")),
     ("stale", "no_progress", "no pane progress since 13:48")),
    (dict(status="running", substate="running"), Around(stalled=True), ("stale", "no_progress", "no pane progress for 30 min")),
    (dict(status="starting"), Around(), ("working", "starting", "starting")),
    (dict(status="running", substate="running"), Around(), ("working", "turn_running", "turn running")),
    (dict(status="waiting", substate="running"), Around(), ("working", "turn_running", "turn running")),
    (dict(status="running", substate="hook-lag"), Around(), ("working", "turn_running", "turn running")),
    (dict(status="running", substate="running", background_work={"kind": "workflow"}), Around(), ("working", "turn_running", "turn running")),
    (dict(status="running", substate="background-work", background_work={"kind": "workflow", "task": "x"}), Around(),
     ("working", "background_workflow", "background workflow running")),
    (dict(status="waiting", substate="idle-at-empty-prompt", background_work={"kind": "agent", "task": "Explore"}), Around(),
     ("working", "background_agent", "background agent running")),
    (dict(status="running", substate="background-work", background_work="yes"), Around(), ("working", "background_work", "background work running")),
    (dict(status="waiting", substate="background-work", substate_detail="tailscale-audit 2/5"), Around(),
     ("working", "background_work", "background work running")),
    (dict(status="running", substate="background-work", background_work={"kind": "bash", "task": "1 shell"}), Around(),
     ("idle", "at_prompt_shell", "at its prompt; a background shell runs")),
    (dict(status="idle", substate="background-work", background_work={"kind": "monitor"}), Around(), ("idle", "at_prompt_monitor", "at its prompt; a monitor runs")),
    (dict(status="waiting", substate="background-work", background_work={"kind": "watcher"}), Around(), ("idle", "at_prompt_watcher", "at its prompt; a watcher is armed")),
    (dict(status="waiting", substate="watching"), Around(), ("idle", "at_prompt_watcher", "at its prompt; a watcher is armed")),
    (dict(status="waiting"), Around(), ("idle", "at_prompt", "at its prompt")),
    (dict(status="idle", substate="idle-at-empty-prompt"), Around(), ("idle", "at_prompt", "at its prompt")),
    (dict(status="waiting", substate="background-work"), Around(), ("idle", "at_prompt", "at its prompt")),
    (dict(status="queued"), Around(), ("stopped", "queued", "queued; starts when its group has room")),
    (dict(status="stopped"), Around(), ("stopped", "stopped", "stopped")),
    # The table's order where two rows' conditions hold at once (F4 of the whole-branch review), the higher row first.
    (dict(status="error", substate="auth-401"), Around(stalled=True, progress_at=PROGRESS),
     ("error", "auth_failed", "authentication failed")),                           # Error precedes a stall notice
    (dict(status="error"), Around(stalled=True), ("error", "error", "agent-deck reports an error")),
    ({**STEWARD, "substate": "auth-401"}, Around(steward=True, paused_since=PAUSED, stale=True, status_at=OLD),
     ("error", "auth_failed", "authentication failed")),                           # and Paused, and a stale STATUS
    ({**STEWARD, "status": "zzz"}, Around(steward=True, paused_since=PAUSED, stale=True, status_at=OLD, stalled=True),
     ("error", "status_unknown", "agent-deck status not known")),
    (dict(substate="usage-limit"), Around(limit_at=RESET), ("error", "status_unknown", "agent-deck status not known")),   # and Limited
    (dict(status="zzz", substate="model-limit"), Around(), ("error", "status_unknown", "agent-deck status not known")),
    ({**STEWARD, "substate": "usage-limit"}, Around(steward=True, paused_since=PAUSED, limit_at=RESET),
     ("limited", "usage_limit", "usage limit, resets 16:00")),                     # Limited precedes Paused
    ({**STEWARD, "substate": "model-limit"}, Around(steward=True, stale=True, status_at=OLD),
     ("limited", "model_limit", "model limit")),                                   # and a stale STATUS
    (dict(status="waiting", substate="usage-limit"), Around(stalled=True, progress_at=PROGRESS),
     ("limited", "usage_limit", "usage limit")),                                   # and a stall notice
    (STEWARD, Around(steward=True, paused_since=PAUSED, stalled=True, progress_at=PROGRESS),
     ("paused", "paused", "paused since 21:05Z")),                                 # Paused precedes a stall notice
    (STEWARD, Around(steward=True, stale=True, status_at=OLD, stalled=True, progress_at=PROGRESS),
     ("stale", "status_old", "no STATUS since 19:30Z")),                           # within Stale, the STATUS first
    (dict(status="running", substate="background-work", background_work={"kind": "workflow"}),
     Around(stalled=True, progress_at=PROGRESS), ("stale", "no_progress", "no pane progress since 13:48")),   # Stale precedes Working
    (dict(status="waiting"), Around(stalled=True, progress_at=PROGRESS), ("stale", "no_progress", "no pane progress since 13:48")),   # and Idle
    # rows 3 to 6 are of a session that is not halted: a halted one reads Stopped whatever stands around it
    ({**STEWARD, "status": "stopped"}, Around(steward=True, paused_since=PAUSED, stale=True, status_at=OLD, stalled=True,
                                              progress_at=PROGRESS), ("stopped", "stopped", "stopped")),
    ({**STEWARD, "status": "stopped"}, Around(steward=True, paused_since=PAUSED), ("stopped", "stopped", "stopped")),
    ({**STEWARD, "status": "stopped"}, Around(steward=True, stale=True, status_at=OLD), ("stopped", "stopped", "stopped")),
    (dict(status="stopped"), Around(stalled=True, progress_at=PROGRESS), ("stopped", "stopped", "stopped")),
    (dict(status="queued", substate="model-limit"), Around(stalled=True), ("stopped", "queued", "queued; starts when its group has room")),
    ({**STEWARD, "status": "queued", "substate": "auth-401"}, Around(steward=True, paused_since=PAUSED, stale=True, status_at=OLD),
     ("stopped", "queued", "queued; starts when its group has room"))]

@pytest.mark.parametrize("row,around,reads", WORDS)
def test_every_row_of_c3_8(row, around, reads):
    assert word_of(S(**row), around, TZ) == reads

def test_a_remotes_row_is_read_by_its_detail_alone():
    remote = lambda **row: word_of(S("clio", status="running", substate="background-work", **row), Around(), TZ)[:2]
    assert remote(substate_detail="workflow ledger-check 3/5 · 6m12s") == ("working", "background_workflow")
    assert remote(substate_detail="1 shell") == ("idle", "at_prompt_shell")
    assert remote(substate_detail="tail -f build.log") == ("idle", "at_prompt_shell")
    assert word_of(S("clio", status="waiting"), Around(reachable=False, since=SINCE), TZ)[2] == "clio unreachable since 12:14"

def test_a_stewards_values_count_for_a_stewards_session_alone_and_its_stale_needs_a_stamp():
    for around in (Around(waiting_john=2), Around(paused_since=1.0), Around(stale=True, status_at=1.0),
                   Around(steward=True, stale=True)):
        assert word_of(S(status="waiting"), around, TZ) == ("idle", "at_prompt", "at its prompt")

def test_every_reason_code_is_reached_by_some_row():
    assert {reads[1] for _, _, reads in WORDS} == set(FLEET_REASONS)

def test_the_rule_is_total_and_deterministic():
    statuses = (None, "running", "waiting", "idle", "starting", "queued", "stopped", "error", "zzz")
    substates = (None, "running", "idle-at-empty-prompt", "interactive-menu", "background-work", "watching",
                 "model-unavailable", "auth-401", "usage-limit", "model-limit", "account-blocked", "unknown-exit",
                 "process-exited", "hook-lag", "zzz")
    works = (None, "yes", *({"kind": kind} for kind in ("workflow", "agent", "bash", "monitor", "watcher", "zzz")))
    details = (None, "1 shell", "workflow x 1/2", "Collect the details", "2 watching")
    stewards = (Around(), Around(steward=True, waiting_john=1), Around(steward=True, paused_since=1.0),
                Around(steward=True, stale=True, status_at=1.0))
    arounds = [dataclasses.replace(steward, asked=asked, asking_open=bool(asked) or opened, stalled=stalled)
               for steward in stewards for asked in (0, 1) for opened in (False, True) for stalled in (False, True)]
    arounds.append(Around(reachable=False, since=1.0))
    for status, substate, work, detail in itertools.product(statuses, substates, works, details):
        session = S(status=status, substate=substate, background_work=work, substate_detail=detail)
        for around in arounds:
            got = word_of(session, around, TZ)
            assert FLEET_REASONS[got[1]][0] == got[0] and got[2] and "{" not in got[2]
            assert got == word_of(session, around, TZ)

def test_a_sessions_location_and_its_limits_reset():
    state = StateView(0, PassResult(0.0, 0.0, (), frozenset(), frozenset(), frozenset(), {"local/renamed": ARES}), {}, {},
                      {"local/renamed": (10.0, 20.0, 30.0)})
    assert location(S(), state) == "local/renamed" and location(S(), None) == "local/ares-pipeline"
    assert location(S("clio"), None) == "clio/ares-pipeline" and location(S(title=None), None) is None
    assert [limit_at(state, "local/renamed", now) for now in (5.0, 20.0, 20.5, 31.0)] == [10.0, 20.0, 30.0, None]
    assert limit_at(state, None, 5.0) is None and limit_at(None, "local/renamed", 5.0) is None
    assert location(S(), StateView(0, None, {}, {})) == "local/ares-pipeline" and location(S(title=""), None) is None
    assert limit_at(state, "local/ares-pipeline", 5.0) is None

# The said line and the last response (C3.7, CC-24).

@pytest.mark.parametrize("content,line", [
    (None, None), ("", None), (" \n\t\n", None),
    ("\x1b[1m\n\n  Pushed a59751f: the ledger check now reads both archive formats.\x1b[0m\nmore",
     "Pushed a59751f: the ledger check now reads both archive formats."),
    ("token ghp_" + "A1b2C3d4" * 5, "token ghp_⟨masked 44⟩C3d4"), ("x" * 300, "x" * 199 + "…"), ("a\u200bb\nc", "ab")])
def test_said_is_the_first_line_that_holds_more_than_white_space(content, line):
    assert said_line(content) == line

def test_the_last_response_is_what_the_said_read_kept_cut_at_a_line_end_within_64_kib():
    assert (SAID_MOST, RESPONSE_MOST) == (200, 65536)
    read = lambda content, at=None: Said(*kept_of(content), "v", at, 1.0)      # what one read keeps of a response
    assert response_block(None) is None and response_block(read("")) is None and read("").said is None
    assert response_block(read("\x1b[1mhi\x1b[0m\n| a |\n", 1794519552.0)) == {
        "text": "hi\n| a |\n", "format": "markdown", "at": "2026-11-12T21:39:12.000Z", "truncated": False}
    got = response_block(read("line\n" * 13107 + "tail" * 100))                  # 65,535 bytes of lines, then more
    assert (got["text"], got["truncated"], got["at"]) == ("line\n" * 13107, True, None)
    got = response_block(read("é" * 40000)); assert (got["text"], got["truncated"]) == ("é" * 32768, True)
    long = "x " + "ghp_" + "A1b2C3d4" * 5 + "\n" + "y" * RESPONSE_MOST          # the cut counts a mask as it is shown
    assert response_block(read(long)) == {"text": "x ghp_⟨masked 44⟩C3d4\n", "format": "markdown", "at": None, "truncated": True}
    assert read(long).said == "x ghp_⟨masked 44⟩C3d4" == said_line(long)
