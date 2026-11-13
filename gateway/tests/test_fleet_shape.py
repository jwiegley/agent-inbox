# gateway/tests/test_fleet_shape.py
import pytest
from agent_inbox.readers.catalog import parse_session
from agent_inbox.shape.fleet import DETAIL_MOST, background_kind, busy, doing_line, halted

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
     "workflow: ledger-check · 3/5 · 6m12s"),                         # C3.7's on-screen example (ruling 20)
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
     "workflow ledger-check 3/5 · 6m12s"),                            # a remote's workflow: its detail as it stands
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

def test_a_shells_command_line_never_reaches_the_doing_line():      # Review Focus 4
    secret = "export TOKEN=sk-ant-api03-LEAKLEAKLEAKLEAKLEAK && sh -c ./run"
    for row in ({"background_work": {"kind": "bash", "task": secret}},
                {"substate": "background-work", "substate_detail": "bash " + secret},
                {"substate": "background-work", "substate_detail": secret},
                {"substate": "background-work", "substate_detail": "1 shell · " + secret}):
        assert doing_line(S(**row)) == "background shell"
    shown = doing_line(S(substate="background-work", substate_detail="agent Use sk-ant-api03-LEAKLEAKLEAKLEAKLEAK"))
    assert shown.startswith("agent Use sk-a⟨masked") and "LEAKLEAK" not in shown

def test_a_monitors_and_a_watchers_task_never_reach_the_doing_line_either():
    secret = "curl -H 'Authorization: Bearer LEAKLEAKLEAKLEAKLEAK' https://ci.example/poll"
    for kind, line in (("monitor", "monitor"), ("watcher", "watcher armed")):
        for row in ({"background_work": {"kind": kind, "task": secret}},
                    {"substate": "background-work", "substate_detail": f"{kind} {secret}"}):
            assert doing_line(S(**row)) == line
    for row in ({"substate": "watching", "substate_detail": "1 watching · " + secret},
                {"substate": "background-work", "substate_detail": "1 watching · " + secret}):
        assert doing_line(S(**row)) == "watcher armed"
