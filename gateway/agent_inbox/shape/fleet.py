"""A fleet session's row, read for the dashboard (design §10.2, §10.3; contracts C3.7, C3.8, C11.9): the kind of its
background work, whether it is halted, whether it is busy, its doing line, and its status word with the word's
reason; and its said line and its last response, from what the said read kept. Pure: each reads one catalog row,
or one entry of the said read's; the word also reads what stands around the row, handed to it as an `Around`.

The background kind and Busy are C3.8's terms, and they are R2's rule, copied: `background_kind` and `source_busy` of
`director/direct_threads.py` at 38a1822, with its patterns DETAIL_KIND and SHELL_WORD and its IDLE_WORK. One rule
serves a chat's readiness (C8.4) and the dashboard's Working or Idle (ruling 2 of phase 2B). R2 reads agent-deck's
JSON; this reads the catalog's row of it, whose `background` already names `unknown` every kind agent-deck does not
define (`catalog.parse_background`). A remote's row carries no `background_work`, so it is read by its
`substate_detail` alone.

The doing line is C11.9's, each line of it a row of `vocab.DOING`. For a shell, a monitor or a watcher it shows the
kind and nothing else: never the task, and never the command line that a `substate_detail` holds after the kind
(SEC-11; ruling 13). A session's detail serves it (`doing_line`); the on-screen read serves it only when it names
work of the session's own (`own_doing_line`), so that the row of a session whose only work is a shell, a monitor or
a watcher shows what the session said (C3.7).

The status word is C3.8's table, walked from its top (`word_of`): the first row whose condition holds gives the
`status`, the `reason.code` and the `reason.text`, each text a line of `vocab.FLEET_REASONS` that quotes nothing a
session wrote. The table's order is the words' precedence (ruling 1 of phase 2B).

The said line and the last response (C3.7) are a session's own words, so each is stripped of its escape sequences
and sanitized before it is cut to its cap of CC-24: once, by the said read, which keeps them as they are served
(`readers.said.kept_of`, its caps there). `response_block` gives the block of what it kept."""
import re
from dataclasses import dataclass

from agent_inbox.clock import carried, ts, utc_hhmm
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.said import Said
from agent_inbox.readers.scanstate import StateView
from agent_inbox.sanitize import cut, joined_line
from agent_inbox.vocab import DOING, FLEET_REASONS, line

DETAIL_MOST = 200  # CC-24: the most characters of a `substate_detail` that is served, and of any doing line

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

# C3.8: the statuses agent-deck defines; a row with any other, or with none, reads `status_unknown`.
_DECK_STATUSES = ("running", "waiting", "idle", "starting", "queued", "stopped", "error")
# C3.8's rows by what selects them, each to its `reason.code`: the substates that are an Error and those that are a
# limit, of a session that is not halted; the background kinds a busy session's reason names (any other kind reads
# `background_work`); and the kinds of IDLE_WORK, which leave a session at its prompt.
_ERROR_SUBSTATES = {"auth-401": "auth_failed", "account-blocked": "account_blocked",
                    "model-unavailable": "model_unavailable", "process-exited": "process_exited",
                    "unknown-exit": "exited_unknown"}
_LIMIT_SUBSTATES = {"usage-limit": "usage_limit", "model-limit": "model_limit"}
_WORKING_KINDS = {"workflow": "background_workflow", "agent": "background_agent"}
_PROMPT_KINDS = {"bash": "at_prompt_shell", "shell": "at_prompt_shell", "monitor": "at_prompt_monitor",
                 "watcher": "at_prompt_watcher", "watching": "at_prompt_watcher"}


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
    `substate_detail` sanitized, each run of white space made one space, sanitized again as the one line it now is
    (`sanitize.joined_line`; SEC-11) and cut at DETAIL_MOST; None when the row has none, or nothing is left of it. A
    remote's bare command line that names no shell is such a detail (C3.8 reads it as a tool's): it is served, with
    the sanitizer's masks.

    No line passes DETAIL_MOST characters, whatever its parts' lengths: the line made of a row's background work is
    cut there too, after its task was sanitized."""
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
        return cut(line, DETAIL_MOST)
    kind = background_kind(session)
    if kind in _KIND_LINE:
        return DOING[_KIND_LINE[kind]]
    detail = joined_line(session.substate_detail or "", DETAIL_MOST)
    return DOING["detail"].format(detail=detail) if detail else None


def own_doing_line(session: Session) -> str | None:
    """The on-screen read's `doing` (C3.7): the doing line while it names work of the session's own, None when the
    only work behind it is of IDLE_WORK, a background shell, a monitor or a watcher. Such work leaves a session at its
    prompt, and the row's reason then names it (C3.8's `at_prompt_shell`, `at_prompt_monitor`, `at_prompt_watcher`);
    and a session that keeps a doorbell keeps it through its turns too. A row shows `doing` over the said line, so
    with None its row shows what the session said (F12 of the app's whole-branch review).

    The kind decides, never the line's text: `doing_line` makes a line of `background shell`, `monitor` or
    `watcher armed`, with or without an elapsed time, exactly when the session's background kind is one of
    IDLE_WORK, and a `{detail}` that happens to read as one of the three is of no such kind and is served."""
    return None if background_kind(session) in IDLE_WORK else doing_line(session)


@dataclass(frozen=True)
class Around:
    """What a session's word turns on beside its own row (C3.8): its host's reach, its items, and, for a steward's
    session, its Conductor's `steward` values. Times are Unix seconds. The defaults are those of a session on a
    reachable host with no items, which is no steward's."""
    reachable: bool = True  # its host's last listing was got
    since: float = 0.0  # the host's `since`: when `reachable` last changed
    asked: int = 0  # its asked items: those in the unread stream of kind `poll`, `yesno` or `chat`
    asking_open: bool = False  # one of its `open_items` is of those kinds
    card_closed: bool = False  # one of its cards closed, answered or in its pane, at or after its host's last listing
    stalled: bool = False  # the scanner's last pass lists a stall of it, its pane unmoved since (`stalled`)
    steward: bool = False  # its `role` is `steward`
    waiting_john: int = 0  # its STATUS's `waiting-john`
    paused_since: float | None = None  # steward-state.json's `paused` (S4); None while the key is absent
    stale: bool = False  # its Conductor's `steward.stale`
    status_at: float | None = None  # STATUS's stamp
    limit_at: float | None = None  # when its limit resets (`limit_at`); None when no job says
    progress_at: float | None = None  # state.json's `last_change_epoch` for its location; None when it has none


def _local(t: float | None) -> str | None:
    """`t` as `vocab.line` takes a `{time}`, which it prints as hera's local `HH:MM`; None for a time not known."""
    return None if t is None else ts(t)


def _word(code: str, tz: str, **values: object) -> tuple[str, str, str]:
    """The word of C3.8's row `code`: its status, the code, and its line filled from `values`. A row with two lines
    takes its second when a value its first prints is not known (None)."""
    status, lines = FLEET_REASONS[code]
    return status, code, line(lines[0] if None not in values.values() else lines[1], tz, **values)


def word_of(session: Session, around: Around, tz: str) -> tuple[str, str, str]:
    """The session's status word, as `(status, reason code, reason text)`: the first row of C3.8's table whose
    condition holds, in the table's order. It reads no clock and no store, so the same row and the same `around` give
    the same word; and it is total: every row, whatever agent-deck writes in it, reads one of the table's.

    `{time}` is printed as hera's local `HH:MM` in the zone `tz`, a steward's `{hhmm}` in UTC. A steward's `stale`
    with no STATUS stamp is no row of the table (C3.7 holds `stale` false while there is no STATUS), and the rows
    below it decide."""
    stopped = halted(session)
    # 1, Unreachable: every other value of the row is then as of the host's last listing.
    if not around.reachable:
        return _word("host_unreachable", tz, host=session.host, time=ts(around.since))
    # 2, Needs you. A halted steward's old `waiting-john` asks nothing (ruling 18); its asked items still do.
    waiting_john = around.waiting_john if around.steward and not stopped else 0
    if around.asked > 0 or waiting_john > 0:
        return _word("waiting_on_you", tz, n=max(around.asked, waiting_john))
    # A menu that the listing shows is taken as the card's that closed at or after that listing, until the next (RR3).
    if session.substate == "interactive-menu" and not around.asking_open and not around.card_closed:
        return _word("menu_open", tz)
    # 3, Error: a substate that names one, of a session that is not halted; then what the status alone says.
    error = None if stopped else _ERROR_SUBSTATES.get(session.substate)
    if error == "process_exited":
        return _word(error, tz, n=session.exit_code)
    if error is not None:
        return _word(error, tz)
    if session.status == "error" and session.substate not in _LIMIT_SUBSTATES:
        return _word("error", tz)
    if session.status not in _DECK_STATUSES:
        return _word("status_unknown", tz)
    if not stopped:
        # 4, Limited
        if session.substate in _LIMIT_SUBSTATES:
            return _word(_LIMIT_SUBSTATES[session.substate], tz, time=_local(around.limit_at))
        # 5, Paused, ahead of Stale as the table has them
        if around.steward and around.paused_since is not None:
            return _word("paused", tz, hhmm=utc_hhmm(around.paused_since))
        # 6, Stale: a steward's STATUS, then a stall notice
        if around.steward and around.stale and around.status_at is not None:
            return _word("status_old", tz, hhmm=utc_hhmm(around.status_at))
        if around.stalled:
            return _word("no_progress", tz, time=_local(around.progress_at))
        # 7, Working
        if session.status == "starting":
            return _word("starting", tz)
        kind = background_kind(session)
        if busy(session):
            if session.substate == "running" or kind is None:
                return _word("turn_running", tz)
            return _word(_WORKING_KINDS.get(kind, "background_work"), tz)
        # 8, Idle. The status is `waiting`, `idle` or `running` here, every other having read a row above, and the
        # session is not busy: so its background kind is one of IDLE_WORK, or it has none and is not `running`.
        return _word("at_prompt" if kind is None else _PROMPT_KINDS[kind], tz)
    # 9, Stopped: halted, with nothing above to say of it
    return _word("queued" if session.status == "queued" else "stopped", tz)


def location(session: Session, state: StateView | None) -> str | None:
    """C3.8's location of the session, the `where` the scanner's state.json keys it by: the first `where` that the
    last pass's `session_ids` maps to the session's id; else `local/<title>` on hera or `<remote>/<title>`; None when
    neither names it, the row having no title. It is a key as the scanner and agent-deck wrote it, not a line to
    serve."""
    if state is not None and state.pass_result is not None:
        for where, session_id in state.pass_result.session_ids.items():
            if session_id == session.id:
                return where
    if not session.title:
        return None
    return f"{session.remote or 'local'}/{session.title}"


def stalled(session: Session, state: StateView | None) -> bool:
    """Whether the session is stalled, by the scanner's own word (C3.8's row 6, `no_progress`): the last pass lists a
    stall whose owner is the session (`Page.owner`), or one with no owner at the session's own location, and
    `progress_watch` has no change of that place after the pass ended. A stall is no item (John's ruling of
    2026-12-01, J92), so the pass is the one place that says it; with no pass read, no session is stalled."""
    p = None if state is None else state.pass_result
    if p is None:
        return False
    where = location(session, state)
    for page in p.pages:
        if page.kind == "stall" and (page.owner == session.id or (not page.owner and page.where == where)):
            moved = carried(state.progress.get(page.where))  # a time that cannot be carried says nothing
            if moved is None or moved <= p.completed_at:
                return True
    return False


def limit_at(state: StateView | None, where: str | None, now: float) -> float | None:
    """When the limit of the session at `where` resets (C3.8's rows `usage_limit` and `model_limit`): the earliest
    `scheduled_for` at or after `now` among state.json's limit jobs for that location. The scanner keeps past jobs,
    which are passed over. None when there is none, or no state, or no location."""
    if state is None or where is None:
        return None
    return min((at for at in state.limit_jobs.get(where, ()) if at >= now), default=None)


def goal_block(goal: object | None) -> dict | None:
    """C3.7's `goal` of a Session, of what the reader last witnessed in the session's own record
    (`readers.pigoal.Goal`): its state, since when, a time that C0.3 can carry or none, and who stopped it. None
    for no witness, and for a record that says the session has no goal. The goal's id is not served."""
    if goal is None or goal.state is None:
        return None
    since = carried(goal.since)
    return {"state": goal.state, "since": None if since is None else ts(since), "by": goal.by}


def response_block(said: Said | None) -> dict | None:
    """C3.7's `last_response` of what the said read kept: its text as that read made it, with its escape sequences
    removed, sanitized and cut at the last line end within 64 KiB (`readers.said.kept_of`), `truncated` saying
    whether it was cut, as Markdown, and `at` its time as C0.3's, None when agent-deck gave none. None when nothing
    was read, or the session has no last response."""
    if said is None or said.text is None:
        return None
    return {"text": said.text, "format": "markdown", "at": None if said.at is None else ts(said.at),
            "truncated": said.truncated}
