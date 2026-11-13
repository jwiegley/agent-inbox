"""A fleet session's row, read for the dashboard (design §10.2, §10.3; contracts C3.8, C11.9): the kind of its
background work, whether it is halted, whether it is busy, and its doing line. Pure: each reads one catalog row.

The background kind and Busy are C3.8's terms, and they are R2's rule, copied: `background_kind` and `source_busy` of
`director/direct_threads.py` at 38a1822, with its patterns DETAIL_KIND and SHELL_WORD and its IDLE_WORK. One rule
serves a chat's readiness (C8.4) and the dashboard's Working or Idle (ruling 2 of phase 2B). R2 reads agent-deck's
JSON; this reads the catalog's row of it, whose `background` already names `unknown` every kind agent-deck does not
define (`catalog.parse_background`). A remote's row carries no `background_work`, so it is read by its
`substate_detail` alone.

The doing line is C11.9's, each line of it a row of `vocab.DOING`. For a shell, a monitor or a watcher it shows the
kind and nothing else: never the task, and never the command line that a `substate_detail` holds after the kind
(SEC-11; ruling 13)."""
import re

from agent_inbox.readers.catalog import Session
from agent_inbox.sanitize import cut, sanitize
from agent_inbox.vocab import DOING

DETAIL_MOST = 200  # CC-24: the most characters of a `substate_detail` that is served

# A background-work row with a detail and no `background_work` is read by the detail's first words, as agent-deck's
# Summary begins: the kind, or a footer counter's "N shell(s)" or "N watching", as a whole word, so that
# "agent-inbox-understand 1/7" names no agent.
DETAIL_KIND = re.compile(
    r"(?:(?P<kind>workflow|agent|bash|monitor|watcher)|[0-9]+ (?P<counter>shells?|watching))(?![\w-])")
# A detail that begins with none of them is a shell's when it holds one of these whole words, else a tool's.
SHELL_WORD = re.compile(r"\b(?:sleep|watch|sh -c|bash -c|tail|shell)\b")
IDLE_WORK = ("bash", "monitor", "watcher", "watching", "shell")  # background work that leaves a session at its prompt

_TASK_KINDS = ("workflow", "agent")  # the kinds whose line of C11.9 names their task
# C11.9's line, by its key of DOING, for each kind of which only the kind is shown: the kinds of IDLE_WORK.
_KIND_LINE = {"bash": "shell", "shell": "shell", "monitor": "monitor", "watcher": "watcher", "watching": "watcher"}


def background_kind(session: Session) -> str | None:
    """C3.8's background kind, R2's `background_kind`: the kind of the row's `background_work` when it carries one
    (`workflow`, `agent`, `bash`, `monitor`, `watcher`, or `unknown`); else `watching` for substate `watching`, an idle
    prompt with an armed watcher; else, for substate `background-work`, the kind its `substate_detail` begins with,
    the detail stripped and case-folded (`bash` for "N shell", `watching` for "N watching"), else `shell` or `tool` by
    SHELL_WORD. None when nothing names it: no background work, or a background-work row with no detail, whose status
    alone then decides (`busy`)."""
    if session.background is not None:
        return session.background.kind
    if session.substate == "watching":
        return "watching"
    if session.substate != "background-work":
        return None
    detail = (session.substate_detail or "").strip().casefold()
    if not detail:
        return None
    lead = DETAIL_KIND.match(detail)
    if lead:
        return lead["kind"] or ("watching" if lead["counter"] == "watching" else "bash")
    return "shell" if SHELL_WORD.search(detail) else "tool"


def halted(session: Session) -> bool:
    """C3.8's Halted: status `stopped`, or `queued`, a launch that agent-deck holds for its group's cap."""
    return session.status in ("stopped", "queued")


def busy(session: Session) -> bool:
    """C3.8's Busy, R2's `source_busy`: a turn running in the pane (substate `running`, which decides over any
    background work); else, with no background kind, status `running`; else background work outside IDLE_WORK: a
    workflow, an agent, a tool, or work of a kind agent-deck does not define. A session whose only background work is
    a shell, a monitor or a watcher is at its prompt. A halted session is never busy."""
    if halted(session):
        return False
    if session.substate == "running":
        return True
    kind = background_kind(session)
    if kind is None:
        return session.status == "running"
    return kind not in IDLE_WORK


def doing_line(session: Session) -> str | None:
    """C11.9's doing line of the row, None when the session does nothing that the line names.

    From the row's background work when it carries one: its kind's line, a workflow's and an agent's with the task
    when there is one, as the catalog kept it (sanitized, one line, cut at 80); then a workflow's progress when the
    row gives both its step and its steps; then the elapsed time of whatever kind gives one. Else the line of the
    background kind when that is one of IDLE_WORK (substate `watching`, or a background-work detail that names a
    shell, a monitor or a watcher), so that nothing of such a detail is shown. Else `{detail}`: the row's
    `substate_detail` sanitized, each run of white space made one space, cut at DETAIL_MOST; None when the row has
    none, or nothing is left of it."""
    work = session.background
    if work is not None:
        if work.kind in _TASK_KINDS:
            line = DOING[f"{work.kind}_task"].format(task=work.task) if work.task else DOING[work.kind]
        else:
            line = DOING[_KIND_LINE.get(work.kind, "other")]
        if work.kind == "workflow" and work.step is not None and work.steps is not None:
            line += DOING["progress"].format(step=work.step, steps=work.steps)
        if work.elapsed is not None:
            line += DOING["elapsed"].format(elapsed=work.elapsed)
        return line
    kind = background_kind(session)
    if kind in _KIND_LINE:
        return DOING[_KIND_LINE[kind]]
    detail = cut(" ".join(sanitize(session.substate_detail or "").split()), DETAIL_MOST)
    return DOING["detail"].format(detail=detail) if detail else None
