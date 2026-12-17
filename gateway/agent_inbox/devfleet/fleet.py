"""The development gateway's fixture fleet (Task 39; Task 12a of the dashboard plan; contracts C4.6; design §18):
five fixture sessions on a tmux server of their own, under `<state>/tmux`; the sessions that the fleet lists and runs
no pane for, on hera and on its one remote, `dev-remote`, so that every status word of C3.8 has a row to read; and a
director directory of their own, `<state>/fleet/director` (`launch.data_dir`), whose stores the approved router copy
makes, so that the development gateway reads and answers what the live scanner and router would make of the sessions,
and nothing of hera's live fleet is read, typed into or written.

`write_fleet` writes what agent-deck's stand-in (`devbin/agent-deck`, `fake_cli`) answers from, `<state>/fleet/
fleet.json` (C4.6): hera's rows, the pane fixtures' (FLEET) and then the listed ones' (LISTED); the remote with its own
(REMOTE_LISTED); every session's last response with its time; the conductors, the director's, the two stewards'
and dev-ops's; and `mail`, the topics and the pause that agent-mail's stand-in (`devbin/agent-mail`, `fake_mail`)
answers from (MAIL). It writes each pane fixture's transcript, which the copy's transcript reader finds by the row's
`transcript_path`, a listed session having none; and the two stewards' files under `<state>/fleet/conductor/`, where
the development gateway reads its stewards (`sources.stewards_dir`): dev-steward's, with its question, that question's
record under `questions/` (C8.11), its digest and two decisions, and dev-quiet-steward's, whose STATUS is hours old and
whose state says it is paused. `up` writes it
while none of the fleet's sessions runs, starts the fleet's tmux server with a session for each pane fixture, running
its pane program (`panes`), waits until each pane it started has drawn, then makes the director's two stores with the
approved copy's own `connect()` (the launcher's `init-stores`), writes an empty `state.json` where there is none, and,
whenever it wrote the fleet, seeds that state with dev-limited's limit job and dev-stalled's progress entry
(`seed_state`). It runs that copy, so it is refused until John has approved one into the development gateway's own
store at the terminal (`agent-inbox --env dev approve-router`), and while the copy's files do not match their hashes.
`scan` stands in for the scanner (the launcher's `dev-scan`): it offers the copy's own `discord_qna.register` each
question the fleet asks now (`questions`), as the scanner offers what it reads on a pane, and writes the pass result
that pages them, under the router rows' `question_id`s, with the stall of dev-stalled after them (`stalls`) and then
the key withheld from each session that `dev-fleet set <title> hold=<reason>` holds one for (`holds`; C8.10), and that
names every session of hera's that is not archived, asking or not, a listed one too, as the scanner's pass names every
session it monitors; `tick` stands in for the discussion worker (`dev-tick`), the copy's `direct_threads.tick()` once;
`run` is the fleet's loop of the two, every 60 s and every 5 s (C8.7), which the production gateway has none of (§7.4
step 3); `register` is one `scan`, for the menu's row; `bind_discussion` binds a session a discussion through the
copy's own `direct_threads.save` (`dev-bind`), active, as the opening of its thread would leave it, and opened a
minute before, so that the director's line takes a reply from the inbox at once, or, with `channel`, one with a
main-channel surface, whose opening the copy's own `publish` posts to the launcher's stand-in for Discord (`dev-fleet
bind --channel`); `later` has a fixture session say a further completed response with no prompt before it and posts
it under that discussion as a later message (`dev-fleet later`; the launcher's `dev-later`), or with `unposted` only
says it, so that the chat gains it as the message shown after the next hold; `own_discussion` names the discussion
whose own message a response is, its opening, a turn's reply or a later or shown message, by which the fleet's pass
pages a question that is one (`questions`' `discussion_id`; C4.6, C8.3); `rearm_menu` opens
a fresh menu or permission dialog on a fixture session that has answered its own (`dev-fleet menu`), the dialog in
either of its forms and the menu, in place of its own, as a two-question form (`FORMS`), a call of two questions
whose pane walks a tab for each and then the review, and of which `questions` asks the question of the step that the
pane is at (`panes.asked`), or as a menu of seven options, a call of one question that names the seven; `declare`
declares a question for a fixture session (`dev-fleet declare`; C8.12), a
record made by `tools/inbox-declare`'s own functions, written into the development gateway's spool, and the response
that asks it; `set_session`, `set_remote` and `set_mail` change the fleet while the app watches
(`dev-fleet set`, whose words `set_words` reads): a session's row and the key withheld from it, fleet.json's `holds`,
an object of title to reason that is absent while nothing is held, whether a pane fixture queues what it is sent,
as a working Claude session does (`queue=`, the stand-in's own switch, `fake_cli.QUEUED`), and the cause for which
the development gateway keeps a tap's answer to the session, or a typed Reply, from its executor, fleet.json's
`undelivered`, title to cause, which `undelivered` reads for the gateway (`undelivered=`; C8.21); the remote's
reach; or the mail pause, fleet.json written whole each time; `ask` has the fixture steward ask its question
again under the next id (`dev-fleet ask`; `fixture_steward.ask`), and `drop_question` closes its open one as a
drop does (`dev-fleet ask --drop`); and `down` kills the fleet's tmux server, and nothing else. One act of the
fleet's is in a
module of its own: `review.change` adds a commit to development's stand-in for the conductor's repository, on what is
approved, for the router review to show (`dev-fleet review`; `devfleet.review`).

**The own-call session** (`own_call`, `end_own_call`; `dev-fleet own-call`) is one more session, dev-approve, that is
no part of the fleet which `up` starts: a Claude session whose one open `AskUserQuestion` call asks a question of two
options, Approve and Reject, or, in its second form, the same of a question that the risk vocabulary classes
protected; or, in three more (CC-179), a question that takes several options, whose dialog has boxes, alone
(`choice`), as the first of a form of two questions (`choice-form`) or as the last of one (`choice-last`), drawn and
moved by `choicepanes`; or (`long`) a question of two paragraphs whose first option's label is too long for its row.
Its transcript is where the development gateway's own reader of transcripts looks, under
`<state>/fleet/claude` (`readers.claudenative.roots_of`), which no other fixture's is, and its pane draws the dialog
as Claude Code drew it until 2.1.336 (`panes.ask`), or, asked for (`own_call`'s `layout`; `dev-fleet own-call
--layout 2.1.346`), as 2.1.346 draws it; the gateway's own reader of a dialog reads both. So the development
gateway makes the call's own item of it and answers it in the pane itself (C8.14, C8.16), as it does a real
session's, Auto-approve's answer among them (C8.22). The scanner's stand-in pages nothing of it, so no router card
stands beside that item. It is there only between `own_call` and `end_own_call`: every other row, output and pane
of the fleet stays as it was, and a fleet written again has none of it.

**The goal-draft session** (`goal_draft`, `end_goal_draft`; `dev-fleet goal-draft`) is one more session of that
kind, dev-goal, and the fleet's one Pi session with a pane: stopped in pi-goal-x's proposal dialog, for a new goal,
a tweak or a sisyphus goal. Its record is where the development gateway's own reader of Pi sessions looks, under
`<state>/fleet/pi/agent-deck` (`readers.pinative.roots_of`), and its pane draws the dialog as it was captured
(`panes.goal`), so that the development gateway reads the pending draft itself, makes its item, and answers it in
the pane by Down, Up and Enter (C8.23). It too is there only between `goal_draft` and `end_goal_draft`.

**Its task-list review** (`goal_tasks`; `dev-fleet goal-tasks`; CC-176's fixture) is the same session stopped in
pi-goal-x's other dialog, the review that `set_goal_tasks` shows a page at a time. Its record says a goal just
made and the call, and its pane draws the pages as the installed build's were captured (`panes.tasks`): three
pages; or, long, eighteen, over the goal's own three tasks with their progress, which a result of
`update_goal_task` in the record says. So the development gateway makes the review's one item, and its Confirm
turns the pages in the pane (C8.29). Two forms besides, kept in the session's live `form`: one page of the long
review drawn otherwise than the record says, at which the gateway's walk stops and which is then a page's item
of its own, as is each page after it; and each next page drawn late, so that the walk can be watched.

**The limit-menu session** (`limit_menu`, `end_limit_menu`; `dev-fleet limit-menu`) is one more session of that
kind, dev-limit: a Claude session at its usage limit. Its transcript, where the development gateway's own reader
of transcripts looks, ends in the program's own notice of the limit (`limit_notice`), and its pane draws Claude
Code's rate-limit options menu as one was captured (`panes.limit`), so that the development gateway reads the menu
itself under that witness, makes its item, and answers it in the pane by Down, Up and Enter (C8.24). The row that
adds funds only writes a tripwire there. It too is there only between `limit_menu` and `end_limit_menu`.

Each tmux call is made with `launch.development_env`, `TMUX` empty beside `TMUX_TMPDIR` (the coordinator's ruling on
Task 17), and only while `<state>/tmux` is a directory, which `write_fleet` makes first: tmux takes a `TMUX_TMPDIR` that
resolves to none as unset and dials /tmp's server, hera's live one. Every function refuses a production configuration,
whose director directory is the live conductor's."""
import asyncio
import functools
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import uuid
from collections.abc import Callable
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path
from types import ModuleType
from zoneinfo import ZoneInfo

from agent_inbox.clock import ts
from agent_inbox.config import Config, ensure_state_dir, replace_file
from agent_inbox.devfleet import choicepanes, fake_cli, fixture_steward, panes, talkback
from agent_inbox.ids import ITEM_ID
from agent_inbox.launch import call_launcher, data_dir, development_env
from agent_inbox.readers.declarations import spool_dir
from agent_inbox.readers.discussions import read_discussions
from agent_inbox.readers.routerstore import RouterUnavailable
from agent_inbox.readers.run import run_json
from agent_inbox.routercopy import CopyInfo, current, verify
from agent_inbox.sources import DISCUSSION_STORE, STATE_FILE, stewards_dir
from agent_inbox.store import open_store
from agent_inbox.vocab import NOT_DELIVERED

PANES = Path(panes.__file__).resolve()
STEWARD = "dev-steward"  # the steward's name, its directory's and its conductor's
QUIET = "dev-quiet-steward"  # the second steward's: its STATUS hours old, its state paused, and no question
DIRECTOR = "director"  # the director's conductor
OPS = "dev-ops"  # a conductor that is neither the director's nor a steward's
CONDUCTORS = (DIRECTOR, STEWARD, QUIET, OPS)  # in the order `conductor status --json` names them
REMOTE = "dev-remote"  # the fleet's one remote host
MENU_TITLE = "dev-menu"
LIMITED = "dev-limited"  # the session at its usage limit, whose reset time `seed_state` writes
STALLED = "dev-stalled"  # the session whose stall the scanner's stand-in pages (`stalls`)
LIMIT_RESETS_IN_S = 2 * 3600  # dev-limited's limit resets this long after the fleet is seeded
STALLED_FOR_S = 2400  # and dev-stalled's pane last changed this long before
PANE_SIZE = ("-x", str(panes.PANE_WIDTH), "-y", "40")  # as the director's own tests size a fixture pane
# The forms a fixture's pane can be opened in again (`rearm_menu`), by its program, each the program that draws it:
# dev-permission's dialog with a No row that takes no text (`panes.PERMISSION_ESC`), where it first draws the input row;
# dev-menu's two-question form (`panes.FORM`), a call of its own (`_FORM_ASK`), in place of its menu; and its menu of
# seven options (`panes.MENU_SEVEN`), a call of its own too (`_SEVEN_ASK`), which stands in for the tools that ask
# more than the four options Claude's own takes.
FORMS = {"permission": {"esc": "permission-esc"}, "menu": {"form": "form", "seven": "menu-seven"}}
TMUX_TIMEOUT_S = 10
LAUNCHER_TIMEOUT_S = 30
DRAWN_WITHIN_S = 10.0  # each pane's program draws its screen within this of `up` starting it
DRAWN_POLL_S = 0.1
SCAN_S = 60.0  # the fleet's loop: a scan every minute, as the scanner's pass (C8.7)
TICK_S = 5.0  # and a tick every 5 s, as the discussion worker's
FAILED_PASSES_MOST = 5  # the loop's passes, scans and ticks alike, that may fail in a row: the last of them ends it
# What tmux says when no server runs on the fleet's socket: none listens on it, or the socket is not there.
_NO_SERVER = ("no server running on", "(No such file or directory)")
# `tools/inbox-declare`, by its path in the checkout (C8.12): `declare` loads it, and no production module does.
INBOX_DECLARE = Path(__file__).resolve().parents[3] / "tools" / "inbox-declare"
DECLARED_LEAD = "Declared by the development fleet.\n\n"  # what the response that asks says before the ask
DECLARED_AFTER_S = 1.0  # that response is said this long after its record's `at`
# The states of a turn that the session has replied to, as the gateway reads them (C8.3: a turn in `notice` is read
# as one in `done`), whose `result` `own_discussion` takes for a message of its discussion: in any other state it
# is none, or the reason of a hold.
REPLIED = ("ready", "done", "notice")


class FleetError(Exception):
    """What the fixture fleet cannot do, said for the terminal."""


_PORT_MOST = 65535


def _a_port(port: int) -> int:
    """`port`, where it is one that a listener of a fake's can have and its address can name, 1 to 65535; a FleetError
    for any other."""
    if not 1 <= port <= _PORT_MOST:
        raise FleetError(f"a port is 1 to {_PORT_MOST}, not {port}")
    return port


@dataclass(frozen=True)
class Fixture:
    title: str
    id: str  # agent-deck's, C0.5's form
    pane: str  # the program its pane runs (`panes.PROGRAMS`)
    substate: str  # agent-deck's
    group: str  # agent-deck's: `Positron` for dev-positron alone (§13.13)
    conductor: str | None  # the conductor's name, for a steward's own session
    request: str  # what was asked, the human request its transcript holds
    response: str  # its last response, as `session output` gives it and its transcript ends with
    ask: dict | None  # the AskUserQuestion call's input that follows the response, for a menu

    @property
    def drawn(self) -> str:
        """What its pane shows once its program has drawn: a menu's footer, a permission dialog's question, or the last
        line of its response."""
        if self.pane in ("menu", "ask"):
            return "Enter to select"
        if self.pane == "goal":
            return "Enter select"
        if self.pane == "limit":
            return "Enter to confirm"
        if self.pane == "permission":
            return panes.PERMISSION_QUESTION
        return self.response.split("\n")[-1]


# The menu's AskUserQuestion call: MENU's question and its two real options, without Claude's own two.
_MENU_ASK = {"questions": [{"question": panes.MENU_QUESTION, "header": "Policy", "multiSelect": False, "options": [
    {"label": "Strict (Recommended)", "description": "Reject skipped lanes."},
    {"label": "Permissive", "description": "Report skipped lanes."}]}]}
# The form's AskUserQuestion call (`FORMS`' `form`): `panes.FORM`'s two questions, each with its real options.
_FORM_ASK = {"questions": [
    {"question": question, "header": header, "multiSelect": False,
     "options": [{"label": label, "description": description} for label, description in options]}
    for header, question, options in panes.FORM]}
# The seven's AskUserQuestion call (`FORMS`' `seven`): one question of header `Lane`, with `panes.SEVEN`'s options.
_SEVEN_ASK = {"questions": [{"question": panes.SEVEN_QUESTION, "header": panes.SEVEN_HEADER, "multiSelect": False,
                             "options": [{"label": label, "description": description}
                                         for label, description in panes.SEVEN]}]}
# The call of each form of the menu's that asks one of its own (`_call`).
_FORM_ASKS = {"form": _FORM_ASK, "seven": _SEVEN_ASK}
# The permission dialog's Bash call: the command and the description its pane draws.
_PERMISSION_CALL = {"command": panes.PERMISSION_COMMAND, "description": panes.PERMISSION_DESCRIPTION}

# The own-call session's two calls (`own_call`), by form: one question of two options, Approve and Reject. No word of
# the plain form's is of the risk vocabulary (`shape.risk.VOCAB`), so that it is a routine question, and one that
# Auto-approve takes (C8.22); the protected form's question names an act of that vocabulary, `deploy`.
_OWN_OPTIONS = [{"label": "Approve", "description": "Go on with the plan as written."},
                {"label": "Reject", "description": "Stop, and change nothing."}]
# And its two calls whose dialog has boxes (CC-179; `choicepanes`): `choice`, one question that takes several
# options, and `choice-form`, a form of two questions of which the first takes several and the second one. No word
# of them is of the risk vocabulary either.
_CHOICE = {"question": "Which of the fixture notes shall the index keep, of the three that the last run left "
                       "in the scratch store?", "header": "Notes", "multiSelect": True,
           "options": [{"label": "Alpha notes", "description": "The first fixture page."},
                       {"label": "Beta ledger", "description": "The second fixture page."},
                       {"label": "Gamma index", "description": "The third fixture page."}]}
_CHOICE_BANNER = {"question": "And which banner shall the index page take, of the two that the fixture theme has?",
                  "header": "Banner", "multiSelect": False,
                  "options": [{"label": "Plain", "description": "No pattern."},
                              {"label": "Striped", "description": "Two colours."}]}
# And two that draw what Claude Code 2.1.346 was captured drawing on 2026-12-16 (`executors.claudebox`):
# `choice-last`, the form of two with the question that takes several as its LAST, whose row under the boxes
# 2.1.346 names `Next` there too; and `long`, one question of two paragraphs whose first option's label is too long
# for a row of the fixture's pane, so that it goes on under itself where its description then follows.
_LONG = {"question": "The fixture index can be finished in two ways, and both keep the links that every reader of "
                     "the fixture pages has come to rely on.\n\nWhich way shall I take?",
         "header": "Index", "multiSelect": False,
         "options": [{"label": "Keep the fixture layout exactly as it stands today, with the footer that lists every "
                               "earlier fixture page of the series in the order of its writing",
                      "description": "The footer grows."},
                     {"label": "Write it anew", "description": "A clean start."}]}
OWN_CALLS = {
    None: {"questions": [{"question": "Shall I go on with the fixture plan as written?", "header": "Plan",
                          "multiSelect": False, "options": _OWN_OPTIONS}]},
    "protected": {"questions": [{"question": "Shall I deploy the fixture build as written?", "header": "Build",
                                 "multiSelect": False, "options": _OWN_OPTIONS}]},
    "choice": {"questions": [_CHOICE]},
    "choice-form": {"questions": [_CHOICE, _CHOICE_BANNER]},
    "choice-last": {"questions": [_CHOICE_BANNER, _CHOICE]},
    "long": {"questions": [_LONG]},
}
CHOICE_FORMS = ("choice", "choice-form", "choice-last")  # whose pane is the program of `choicepanes`
OWN_FORMS = (*CHOICE_FORMS, "long")  # every form of the own-call session's that `own_call` takes by name
CHOICE_PANES = Path(choicepanes.__file__).resolve()

FLEET = (
    Fixture(MENU_TITLE, "de0e0001-1794100000", "menu", "interactive-menu", "dev-fleet", None,
            "Evaluate the fixture lanes.", panes.MENU_PREAMBLE, _MENU_ASK),
    Fixture("dev-prose", "de0e0002-1794100000", "prose", "idle-at-empty-prompt", "dev-fleet", None,
            "Compare the fixture store's two append paths.", panes.PROSE, None),
    Fixture(f"conductor-{STEWARD}", "de0e0003-1794100000", "steward", "idle-at-empty-prompt", "conductor", STEWARD,
            "Heartbeat: read your files and say what waits on John.", panes.STEWARD, None),
    Fixture("dev-permission", "de0e0004-1794100000", "permission", "interactive-menu", "dev-fleet", None,
            "Run the fixture fleet's tests.", panes.PERMISSION_PREAMBLE, None),
    Fixture("dev-positron", "de0e0005-1794100000", "prose", "idle-at-empty-prompt", "Positron", None,
            "Run the fixture evaluation on every lane.", panes.POSITRON, None),
)


# The own-call session (the module's docstring): no fixture of FLEET, and started by `own_call` alone.
OWN_CALL = Fixture("dev-approve", "de0e0006-1794100000", "ask", "interactive-menu", "dev-fleet", None,
                   "Carry out the fixture plan.", panes.ASK_PREAMBLE, OWN_CALLS[None])


# The goal-draft session's three drafts (`goal_draft`), by form: the arguments of its `propose_goal_draft` call. No
# word of them is of the risk vocabulary (`shape.risk.VOCAB`).
_GOAL_TASKS = [{"id": "t1", "title": "Write the fixture index"}, {"id": "t2", "title": "Run the fixture tests"}]
GOAL_DRAFTS = {
    None: {"objective": "## Objective\nTidy the fixture store.\n\n## Done when\n- The store holds one index file.\n"
                        "- The fixture tests pass.", "tasks": _GOAL_TASKS, "auto_continue": False},
    "tweak": {"objective": "## Objective\nTidy the fixture store and list it.\n\n## Done when\n- The store holds one "
                           "index file.\n- The index lists every fixture.\n- The fixture tests pass.",
              "tasks": [*_GOAL_TASKS, {"id": "t3", "title": "List every fixture in the index"}],
              "auto_continue": False},
    "sisyphus": {"objective": "## Objective\nTidy the fixture store in order.\n\n## Steps\n1) Write the fixture index. "
                              "Done when the index file exists.\n2) Run the fixture tests. Done when they pass.",
                 "tasks": _GOAL_TASKS, "auto_continue": True, "token_budget": 50000},
}
# What John typed for each, as the session's file holds it.
GOAL_REQUESTS = {None: "/goal Tidy the fixture store", "tweak": "/goal-tweak List every fixture in the index",
                 "sisyphus": "/sisyphus Tidy the fixture store: 1) write the index. 2) run the tests."}
# The goal session's task-list reviews (`goal_tasks`), the short one and the long: the arguments of its
# `set_goal_tasks` call, three tasks, which make a review of three pages, and thirty, which over GOAL_OWN make one
# of eighteen. GOAL_OWN are the goal's own tasks under the long review, with their progress, as a result of
# `update_goal_task` says them; and GOAL_DIFFERS the pages of the long review that hold a line of them, any of
# which can be drawn otherwise than the record says (`panes.tasks_shown`). No word is of the risk vocabulary.
GOAL_TASKS = {
    False: {"tasks": [*_GOAL_TASKS, {"id": "t2a", "title": "Check the fixture links", "parent_id": "t2"}],
            "change_summary": "First plan"},
    True: {"tasks": [{"id": f"s{n}", "title": f"Made-up step {n} of the fixture plan"} for n in range(1, 31)],
           "change_summary": "A long plan"},
}
GOAL_OWN = [{"id": "t1", "title": "Write the fixture index", "status": "complete", "evidence": "written"},
            {"id": "t2", "title": "Run the fixture tests", "status": "pending",
             "subtasks": [{"id": "t2a", "title": "Check the fixture links", "status": "pending"}]}]
GOAL_DIFFERS = (1, 2, 3)
GOAL_TASKS_REQUEST = "/goal-direct Tidy the fixture store"  # what John typed, as the session's file holds it
# The goal-draft session (the module's docstring): no fixture of FLEET, and started by `goal_draft` alone.
GOAL_DRAFT = Fixture("dev-goal", "de0e0007-1794100000", "goal", "", "dev-fleet", None, GOAL_REQUESTS[None],
                     panes.GOAL_SAID, None)
# The limit-menu session (the module's docstring): no fixture of FLEET, and started by `limit_menu` alone.
LIMIT_MENU = Fixture("dev-limit", "de0e0008-1794100000", "limit", "interactive-menu", "dev-fleet", None,
                     "Go on with the fixture plan.", panes.LIMIT_SAID, None)


@dataclass(frozen=True)
class Listed:
    """A session the fleet lists and runs no pane for: its row and its last response are all there is of it."""
    title: str
    id: str  # agent-deck's, C0.5's form
    status: str  # agent-deck's
    substate: str | None  # agent-deck's; None for a row that names none
    tool: str = "claude"
    group: str = "dev-fleet"
    detail: str | None = None  # its `substate_detail`
    background: dict | None = None  # its `background_work`, as agent-deck lists one
    archived: bool = False
    exit_code: int | None = None
    conductor: str | None = None  # the conductor's name, for a conductor's own session
    response: str = ""  # its last response; with none, a line that says nothing is new (`_response`)


_LEDGER_CHECK = "workflow ledger-check 3/5 · 6m12s"  # a workflow's `substate_detail`, as agent-deck's summary begins
_DOORBELL = "bash agent-mail watch dev-doorbell --doorbell --parent 4242"  # a doorbell's shell: its detail and its task

# Hera's listed sessions, one for each row of C3.8 that the panes do not reach, by what its row says (C4.6).
LISTED = (
    Listed("dev-idle", "de0e0010-1794100000", "waiting", panes.IDLE),
    Listed("dev-running", "de0e0011-1794100000", "running", "running"),
    Listed("dev-workflow", "de0e0012-1794100000", "running", "background-work", detail=_LEDGER_CHECK,
           background={"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s",
                       "source": "pane"}),
    Listed("dev-doorbell", "de0e0013-1794100000", "waiting", "background-work", detail=_DOORBELL,
           background={"kind": "bash", "task": _DOORBELL, "source": "transcript"}),
    Listed(LIMITED, "de0e0014-1794100000", "waiting", "usage-limit"),
    Listed("dev-auth", "de0e0015-1794100000", "error", "auth-401"),
    Listed("dev-exited", "de0e0016-1794100000", "error", "process-exited", exit_code=137),
    Listed("dev-stopped", "de0e0017-1794100000", "stopped", None),
    Listed("dev-queued", "de0e0018-1794100000", "queued", None),
    Listed("dev-archived", "de0e0019-1794100000", "waiting", None, archived=True),
    Listed("dev-hooklag", "de0e001a-1794100000", "running", "hook-lag"),
    Listed(STALLED, "de0e001b-1794100000", "running", "running"),
    Listed(f"conductor-dev-{DIRECTOR}", "de0e001c-1794100000", "waiting", panes.IDLE, tool="codex", group="conductor",
           conductor=DIRECTOR),
    Listed(f"conductor-{OPS}", "de0e001d-1794100000", "waiting", panes.IDLE, group="conductor", conductor=OPS),
    Listed(f"conductor-{QUIET}", "de0e001e-1794100000", "waiting", panes.IDLE, group="conductor", conductor=QUIET),
)
# The remote's: a remote's row carries no `background_work`, so each is read by its `substate_detail` alone.
REMOTE_LISTED = (
    Listed("dev-remote-workflow", "de0e0020-1794100000", "running", "background-work", detail=_LEDGER_CHECK),
    Listed("dev-remote-shell", "de0e0021-1794100000", "waiting", "background-work", detail="1 shell"),
)

# What agent-mail's stand-in answers from, fleet.json's `mail` (C4.6): the topics, in the order agent-mail prints them,
# the channels by name and each one's subscribers by name, which the stand-in prints as they stand; a channel's
# `last_post` a steward's stamp, as agent-mail prints one, or None; and whether hera's mail is paused. `write_fleet`
# writes the stamp of the writing in place of each of the two stamps here.
MAIL = {"channels": [
    {"name": "dev-fleet", "purpose": "The fixture fleet's pins", "posts_7d": 12, "last_post": "20261112T184803Z",
     "subscribers": ["dev-steward", "dev-worker"]},
    {"name": "dev-quiet", "purpose": "A topic nobody posts on", "posts_7d": 0, "last_post": None, "subscribers": []},
    {"name": "fleet", "purpose": "Fleet-wide notices; every host reads them", "posts_7d": 3,
     "last_post": "20261112T184803Z", "subscribers": []}],
    "paused": False}
# What `dev-fleet set` changes of a session's row, by the key it takes for each (`set_session`).
SESSION_KEYS = ("status", "substate", "detail", "background", "archived")
HOLD = "hold="  # `dev-fleet set`'s last assignment, the key withheld from a session (`set_words`; C8.10)
NO_HOLD = "none"  # its value that ends the hold
QUEUE = "queue"  # `dev-fleet set`'s key for a pane fixture that queues what it is sent (`set_words`; C4.6)
QUEUES = {"on": True, "off": False}  # its two values
UNDELIVERED = "undelivered"  # `dev-fleet set`'s key, and fleet.json's: the cause a session's answers are kept for
NO_CAUSE = "none"  # its value that ends it
# The causes it takes: C8.21's, of an answer that was not delivered, whose line names no row of a box
UNDELIVERED_CAUSES = frozenset(cause for cause, text in NOT_DELIVERED.items() if "{" not in text)


def write_fleet(cfg: Config) -> None:
    """The fleet's files, each written whole, and no tmux: first `<state>/tmux`, the directory of the fleet's tmux
    server, so that fleet.json is never there without it, and the director directory the stores go in; then
    `<state>/fleet/live` (`talkback.LIVE`), emptied of a past fleet's live state, so that each session reads its row's
    own again, and a past fleet's `panes.MANGLE_DRAFTS`, its armed switches and its queues removed; then each pane
    fixture's transcript, the two stewards' files, each directory that holds one made as the steward's own is
    (dev-steward's `questions/`, from which the record of any question that a past fleet's steward asked again is
    removed, so that the files ask dev-1 alone), and fleet.json (C4.6), its `mail` MAIL with the stamp of this writing
    as each channel's last post that has one. Of a listed session nothing is written but its row and its output: no
    transcript and no live state."""
    _development(cfg)
    ensure_state_dir(cfg)
    now = time.time()
    # each made in turn, parents first, so that every one is mode 0700: `mkdir(parents=True)` gives a parent it makes
    # the default mode
    stewards = {STEWARD: _steward_files(now), QUIET: _quiet_steward_files(now)}
    for directory in (cfg.tmux_tmpdir, cfg.state_dir / "fleet", data_dir(cfg), _transcripts(cfg), stewards_dir(cfg),
                      *(stewards_dir(cfg) / name for name in stewards),
                      *((stewards_dir(cfg) / name / file).parent for name, files in stewards.items() for file in files
                        if "/" in file),
                      cfg.state_dir / talkback.LIVE):
        directory.mkdir(mode=0o700, exist_ok=True)
        directory.chmod(0o700)
    for live in (cfg.state_dir / talkback.LIVE).glob("*.json"):
        live.unlink()
    for armed in (cfg.state_dir / fake_cli.SEND_FAILS).glob("*"):  # a fleet written again fails no send
        armed.unlink()
    for queue in (cfg.state_dir / fake_cli.QUEUED).glob("*"):  # and queues none
        queue.unlink()
    (cfg.state_dir / "fleet" / panes.MANGLE_DRAFTS).unlink(missing_ok=True)
    _transcript(cfg, OWN_CALL).unlink(missing_ok=True)  # a past fleet's own-call session, which this one lists none of
    shutil.rmtree(_goal_directory(cfg), ignore_errors=True)  # and its goal-draft session's record
    _transcript(cfg, LIMIT_MENU).unlink(missing_ok=True)  # and its limit-menu session's transcript and tripwire
    (cfg.state_dir / "fleet" / panes.LIMIT_FUNDS_TRIPWIRE).unlink(missing_ok=True)
    for fixture in FLEET:
        _write(_transcript(cfg, fixture), "".join(json.dumps(record) + "\n" for record in _records(fixture, now)))
    for steward, files in stewards.items():
        for record in (stewards_dir(cfg) / steward / "questions").glob("*.json"):
            if f"questions/{record.name}" not in files:  # a question that a past fleet's steward asked again (`ask`)
                record.unlink()
        for name, text in files.items():
            _write(stewards_dir(cfg) / steward / name, text)
    at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))
    conductors = {session.conductor: session for session in (*FLEET, *LISTED) if session.conductor is not None}
    posted = fixture_steward._stamp(now)
    _write_doc(cfg, {
        "sessions": [*(_row(cfg, fixture, at) for fixture in FLEET), *(_listed_row(listed, at) for listed in LISTED)],
        "remotes": [{"name": REMOTE, "reachable": True,
                     "sessions": [_listed_row(listed, at) for listed in REMOTE_LISTED]}],
        "outputs": {session.id: {"content": _response(session), "timestamp": at}
                    for session in (*FLEET, *LISTED, *REMOTE_LISTED)},
        "conductors": [_conductor(conductors[name], at) for name in CONDUCTORS],
        "conductors_enabled": True,
        "mail": {**MAIL, "channels": [{**channel, "last_post": channel["last_post"] and posted}
                                      for channel in MAIL["channels"]]}})


def seed_state(cfg: Config, now: float) -> None:
    """What the fleet's own sessions would have left in the scanner's state, merged into the fleet's `state.json`
    (`launch.data_dir`), every other key of it kept: in `session_limit_continue_jobs`, the one job of dev-limited, as
    the scanner keys and writes one, `<where>|<its slot to the minute, in the gateway's zone>` with `where`, `title`,
    `remote` null and `scheduled_for`, LIMIT_RESETS_IN_S after `now` to the second, ISO 8601 with its offset, any
    earlier job of dev-limited's gone, so that its limit has one reset time; and in `progress_watch`, dev-stalled's
    entry, its pane last changed STALLED_FOR_S before `now`. What else the two sections hold is kept. A state that
    is no JSON object is a FleetError, and is left as it is."""
    _development(cfg)
    path = data_dir(cfg) / STATE_FILE
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        state = {}
    except ValueError:
        state = None
    if not isinstance(state, dict):
        raise FleetError(f"{path} is not the scanner's state, a JSON object: run dev-fleet reset")
    jobs, watch = (state.get(name) if isinstance(state.get(name), dict) else {}
                   for name in ("session_limit_continue_jobs", "progress_watch"))
    limited, stalled = f"local/{LIMITED}", f"local/{STALLED}"
    resets = datetime.fromtimestamp(now + LIMIT_RESETS_IN_S, ZoneInfo(cfg.tz)).replace(microsecond=0)
    kept = {key: job for key, job in jobs.items() if not (isinstance(job, dict) and job.get("where") == limited)}
    state["session_limit_continue_jobs"] = {
        **kept, f"{limited}|{resets.replace(tzinfo=None).isoformat(timespec='minutes')}": {
            "where": limited, "title": LIMITED, "remote": None, "scheduled_for": resets.isoformat()}}
    state["progress_watch"] = {**watch, stalled: {"last_change_epoch": now - STALLED_FOR_S}}
    _write(path, json.dumps(state, indent=2, sort_keys=True) + "\n")


def up(cfg: Config) -> dict:
    """The fleet started, as the module's docstring says, and its `status`. A fixture session already running is left
    as it is, and so are the fleet's files while any of its sessions runs, so that `up` on a fleet that is up starts
    only what it lacks and restamps nothing that it has; `state.json` is written `{}` only when it is absent, so that a
    pass that `register` wrote stays (the coordinator's ruling on Task 39, in 40d), and it is seeded (`seed_state`)
    only when the fleet was written, its other keys kept. A pane is started for each of FLEET's fixtures and for no
    listed session. Only the panes it started are waited for: one that runs may have answered its menu since, and
    draws a composer. A session it starts while others run draws what its files say: a menu or dialog while its
    transcript holds its call open, in the form that the call was opened in (`_open_form`), since the router reads
    another form as another dialog than the one its row and John's card show, else a composer below its last response
    (`panes`). A fleet that runs over files this build did not write, fleet.json without one of the fixtures or
    without its `remotes` or its `mail`, or no `fleet/live`, as one left up by an earlier build, is refused, naming
    `dev-fleet down`, after which `up` writes the fleet again."""
    copy = _approved(cfg)
    running = _running(cfg)
    wrote = not running
    if wrote:
        write_fleet(cfg)
    elif not _written(cfg):
        raise FleetError("the fixture fleet that runs was started by an earlier build, and its files are not this "
                         "one's: run dev-fleet down, then dev-fleet up")
    started = []
    for fixture in FLEET:
        if fixture.title not in running:
            began = _tmux(cfg, "new-session", "-d", "-s", _target(fixture), *PANE_SIZE,
                          *_program(cfg, fixture, _open_form(cfg, fixture)))
            if began.returncode:
                raise FleetError(f"tmux could not start {fixture.title}: "
                                 f"{began.stderr.strip() or f'exit {began.returncode}'}")
            started.append(fixture)
    _wait_drawn(cfg, tuple(started))
    _launch(cfg, copy, "init-stores", None)
    state = data_dir(cfg) / STATE_FILE
    if not state.exists():
        _write(state, "{}\n")
    if wrote:
        seed_state(cfg, time.time())
    return status(cfg)


def down(cfg: Config) -> None:
    """The fleet's tmux server killed, and its second one where a fixture session was started on it
    (`fake_cli.WINDOW_SOCKET`), and each fixture session with them; nothing else: the fleet's files and stores
    stay as they are. A server that is not running is as good as killed, tmux saying so (`_NO_SERVER`); any other
    failure of tmux's is a FleetError with tmux's own line (the coordinator's ruling on Task 39, in 40d)."""
    _development(cfg)
    if not cfg.tmux_tmpdir.is_dir():
        return
    failed = None
    for server in ((), ("-L", fake_cli.WINDOW_SOCKET)):  # the fleet's own, and its second one where one runs (CC-182)
        done = _tmux(cfg, *server, "kill-server")  # each is asked, whatever the other said: none is left for that
        if done.returncode and not any(said in done.stderr for said in _NO_SERVER):
            failed = failed or done
    if failed is not None:
        raise FleetError("tmux could not kill the fleet's server: "
                         f"{failed.stderr.strip() or f'exit {failed.returncode}'}")


def questions(cfg: Config) -> list[dict]:
    """What the fleet asks now, as the scanner would read it on the panes, each a question for `dev-scan` (`{"where",
    "session", "text", "question", "kind"}`, `session` the row as the fleet lists it and `text` the pane as it stands):
    dev-menu and dev-permission while their substate is `interactive-menu` (`talkback.live_substate`), asking the menu's
    question, or, while the menu is open as a form (`_open_form`), the question of the step that its pane says it is at,
    the live state's `step`, or, as the seven, the seven's question (`panes.asked`), and the dialog's; dev-prose while
    its response, its live one or else its
    first, ends with a question, asking that response's last line. A prose session's question whose whole response is
    a discussion's own message (`own_discussion`) carries that discussion as `discussion_id`, as the scanner's page of
    such a message carries one, so that it is its chat's own message and folds no second one (C4.6, C8.3); any other
    question has no such key. The steward's question is its files', and none of them. The list ends with what the
    scanner would page that asks nothing, the stall of dev-stalled (`stalls`) and then the keys it withheld
    (`holds`)."""
    _development(cfg)
    asked = []
    for fixture in FLEET:
        row = _listed(cfg, fixture.title)
        discussion = None
        if fixture.pane in ("menu", "permission"):
            if talkback.live_substate(cfg.state_dir, fixture.id, row) != "interactive-menu":
                continue
            step = talkback.read_live(cfg.state_dir, fixture.id).get("step")
            question = (panes.asked(_open_form(cfg, fixture), step) if fixture.pane == "menu"
                        else panes.PERMISSION_QUESTION)
        elif fixture.pane == "prose":
            response = talkback.read_live(cfg.state_dir, fixture.id).get("response", fixture.response)
            if not response.endswith("?"):
                continue
            question = response.split("\n")[-1]
            discussion = own_discussion(cfg, _where(fixture), response)
        else:
            continue
        asked.append({"where": _where(fixture), "session": row, "text": capture(cfg, fixture.title),
                      "question": question, "kind": "question",
                      **({} if discussion is None else {"discussion_id": discussion})})
    return asked + stalls(cfg) + holds(cfg)


def own_discussion(cfg: Config, where: str, response: str) -> str | None:
    """The discussion whose own message `response` is, for a session at `where`: the id of the newest discussion at
    that location in the fleet's own discussion store, read and never written (`readers.discussions`), of which the
    response is the opening, its `context`; a turn's reply, the `result` of a turn of it that is `ready`, `done` or
    `notice` (REPLIED); or a later message or a message shown after a hold, the `context` of one of its rows (C8.3).
    Each is compared with the response with white space folded on both sides (`_folded`): the director compares a
    later message's words so, and the worker's stored result and the fleet's live response may differ in the white
    space at their ends, which is no other message. None where it is none of them, and for a store that is not there
    or cannot be read, as before the fleet is up and as a store of other tables."""
    _development(cfg)
    try:
        discussions, turns = read_discussions(data_dir(cfg) / DISCUSSION_STORE)
    except RouterUnavailable:
        return None
    said = _folded(response)
    replies: dict[str, list[str]] = {}
    for turn in turns:
        if turn.state in REPLIED and isinstance(turn.result, str):
            replies.setdefault(turn.discussion, []).append(turn.result)
    for discussion in reversed(discussions):  # the reader's are oldest first
        if discussion.location != where:
            continue
        own = (discussion.context, *replies.get(discussion.id, ()), *(row.context for row in discussion.rows))
        if any(isinstance(message, str) and _folded(message) == said for message in own):
            return discussion.id
    return None


def _folded(text: str) -> str:
    """`text` with each run of white space one space and none at its ends, as the director folds a message's words
    where it compares them."""
    return " ".join(text.split())


def stalls(cfg: Config) -> list[dict]:
    """The stall that the scanner would page now, in the form of `questions`, its `kind` `stall` and its `text` and
    `question` empty, a stall having neither: dev-stalled's, while its row is listed `running` and not archived; else
    none. It reads fleet.json alone, and no pane."""
    row = _listed(cfg, STALLED)
    if row.get("status") != "running" or row.get("archived") is True:
        return []
    return [{"where": f"local/{STALLED}", "session": row, "text": "", "question": "", "kind": "stall"}]


def holds(cfg: Config) -> list[dict]:
    """The keys that the scanner would withhold now, in the form of `questions`, each of `kind` `held`, its `text`
    empty and its `question` the reason (C8.10): one for each title of fleet.json's `holds` (`dev-fleet set <title>
    hold=<reason>`) that hera's rows list unarchived, in the rows' order. It reads fleet.json alone, and no pane; a
    `holds` that is no object, and an entry whose reason is no text, hold nothing."""
    doc = _fleet_doc(cfg)
    held = doc.get("holds")
    if not isinstance(held, dict):
        return []
    return [{"where": f"local/{row['title']}", "session": row, "text": "", "question": held[row["title"]],
             "kind": "held"}
            for row in doc["sessions"]
            if isinstance(held.get(row.get("title")), str) and row.get("archived") is not True]


def undelivered(cfg: Config, session_id: object) -> str | None:
    """The cause for which the development gateway keeps a tap's answer to the session `session_id`, or a typed
    Reply to a question of its own, from its executor (`api.writes._apply_answer`, `api.dialog._set_sending`; C4.6,
    C8.21): what fleet.json's `undelivered` holds for the session's
    title (`dev-fleet set <title> undelivered=<cause>`), one of UNDELIVERED_CAUSES; None for none. It is for a
    browser case of the page's, which so sees an answer that was not delivered, its notice and the notice's two
    acts without the ten minutes of production's tries.

    It reads fleet.json alone, of hera's rows and each remote's, and raises nothing: a file that is not there or is
    no fleet's, an `undelivered` that is no object, a cause that is none of the list and a session that the fleet
    does not list keep nothing back. And it is the development gateway's alone: for any configuration but `dev`
    it is None before a file is looked for, whatever stands under that state directory."""
    if cfg.env != "dev" or not isinstance(session_id, str):
        return None
    try:
        doc = json.loads((cfg.state_dir / fake_cli.FLEET_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    held = doc.get(UNDELIVERED) if isinstance(doc, dict) else None
    if not isinstance(held, dict):
        return None
    remotes = doc.get("remotes") if isinstance(doc.get("remotes"), list) else []
    for rows in (doc.get("sessions"), *(there.get("sessions") for there in remotes if isinstance(there, dict))):
        for row in rows if isinstance(rows, list) else ():
            if isinstance(row, dict) and row.get("id") == session_id:
                cause = held.get(row.get("title")) if isinstance(row.get("title"), str) else None
                return cause if isinstance(cause, str) and cause in UNDELIVERED_CAUSES else None
    return None


def scan(cfg: Config) -> list[str | None]:
    """One pass of the scanner's stand-in: each of `questions` offered to the copy's own `discord_qna.register` and the
    pass that pages them written to `state.json` (the launcher's `dev-scan`). The router row that the copy gave for
    each question, in `questions`' order, None for one it registered none for, whose page then stands alone, as the
    scanner's does, and for a stall and a withheld key, which are offered to no `register`."""
    return [question_id for _, question_id in _scan(cfg)]


def _scan(cfg: Config) -> list[tuple[dict, str | None]]:
    """`scan`'s questions, each with the router row the copy gave for it. The pass names every session that
    fleet.json lists on hera unarchived, a listed-only one too, each location with its id."""
    copy = _approved(cfg)
    if _running(cfg) != {fixture.title for fixture in FLEET}:
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    asked = questions(cfg)
    monitored = {f"local/{row['title']}": row["id"] for row in _fleet_doc(cfg)["sessions"]
                 if row.get("archived") is not True}
    question_ids = _launch(cfg, copy, "dev-scan", {"questions": asked, "sessions": monitored}).get("question_ids")
    if not (isinstance(question_ids, list) and len(question_ids) == len(asked) and all(
            question_id is None or isinstance(question_id, str) and ITEM_ID.fullmatch(f"qna:{question_id}")
            for question_id in question_ids)):
        raise FleetError("the approved copy's dev-scan named no router row for each question")
    return list(zip(asked, question_ids))


def tick(cfg: Config) -> None:
    """One pass of the discussion worker's stand-in: the copy's own `direct_threads.tick()` (the launcher's
    `dev-tick`)."""
    _launch(cfg, _approved(cfg), "dev-tick", None)


def _on_stderr(line: str) -> None:
    """A line of the loop's, for the terminal that runs it or the file its stderr was given, written at once."""
    print(line, file=sys.stderr, flush=True)


def run(cfg: Config, *, scan_s: float = SCAN_S, tick_s: float = TICK_S, passes: int | None = None,
        clock: Callable[[], float] = time.monotonic, sleep: Callable[[float], None] = time.sleep,
        said: Callable[[str], None] = _on_stderr) -> None:
    """The fleet's loop, in the foreground: a `scan` at once and then every `scan_s`, and a `tick` every `tick_s`,
    each counted from when the last began, a scan first when both are due. It ends after its `passes`th scan that
    was made when `passes` is given, else only when interrupted, as by Ctrl-C, or by its failed passes.

    A pass is a scan or a tick. One that fails, by its FleetError, is told to `said` in one line, `dev-fleet run: a
    pass failed and the loop goes on: <error>`, and the loop goes on by its schedule: a scan that failed is none of
    `passes`, and the tick of its turn is still made. The failures are counted while they follow one another, a
    pass that is made beginning the count again, and the FAILED_PASSES_MOST'th in a row is not told: it ends the
    loop, raised as it stands. A configuration that is not development's is refused before any pass.

    `clock` and `sleep` are the monotonic clock it reads and the wait it makes between passes, a test's own where it
    checks the schedule; `said` writes a line on stderr at once unless a caller takes the lines itself."""
    _development(cfg)
    due_scan = due_tick = clock()
    scans = failed = 0

    def made(one: Callable[[Config], object]) -> bool:
        """Whether the pass `one` was made; where it failed, told and counted, or raised as the last in a row."""
        nonlocal failed
        try:
            one(cfg)
        except FleetError as error:
            failed += 1
            if failed >= FAILED_PASSES_MOST:
                raise
            said(f"dev-fleet run: a pass failed and the loop goes on: {error}")
            return False
        failed = 0
        return True

    while True:
        now = clock()
        if now >= due_scan:
            due_scan = now + scan_s
            if made(scan):
                scans += 1
                if passes is not None and scans >= passes:
                    return
        now = clock()
        if now >= due_tick:
            due_tick = now + tick_s
            made(tick)
        sleep(max(0.0, min(due_scan, due_tick) - clock()))


def register(cfg: Config) -> list[str]:
    """The menu registered as the scanner registers a question it reads on a pane: one `scan`, whose pass pages every
    question the fleet asks. The router row that the copy gave for the menu, in a list; none when the menu asks
    nothing or the copy registered nothing for it, and its page then stands alone, as the scanner's does."""
    return [question_id for asked, question_id in _scan(cfg)
            if asked["where"] == _where(_fixture(MENU_TITLE)) and question_id is not None]


def bind_discussion(cfg: Config, title: str, *, channel: bool = False) -> str:
    """An active discussion bound to the fixture session `title`, made by the copy's own `direct_threads.save` (the
    launcher's `dev-bind`): its identity the copy's own, from the launcher's `identity` (C8.3), its context the
    session's last response, and its request the human request of its transcript, named as the transcript reader names
    a request, `<conversation>:<record>`. `dev-bind` leaves its opening 60 s before now (the launcher's BOUND_AGO_S):
    the director's line holds a reply from the inbox as not sent while the opening it follows has stood under 20 s,
    and a chat bound here is written to at once. The discussion's id.

    With `channel` the discussion has a main-channel surface (C4.6; `dev-fleet bind --channel`): `dev-bind` is given
    `surface` `channel` and, as `human`, the request that it is given as `request`, and the copy's own `publish`
    posts the opening to the launcher's stand-in for Discord, so that the discussion takes replies, a hold in it is
    followed by the session's current message, and a later message is posted under it (`later`). Its opening stands
    as `save` made it, now. A session that was bound before without it keeps that discussion, a thread's, and the
    launcher refuses it a main-channel surface until the fleet is reset."""
    copy = _approved(cfg)
    fixture = _fixture(title)
    if title not in _running(cfg):
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    where = _where(fixture)
    identity = _identity(cfg, copy, fixture)
    request = f"{_uuid(fixture, 'thread')}:{_uuid(fixture, 'request')}"
    got = _launch(cfg, copy, "dev-bind", {"where": where, "identity": identity, "context": fixture.response,
                                         "request": request,
                                         **({"surface": "channel", "human": request} if channel else {})})
    discussion = got.get("discussion_id")
    if not isinstance(discussion, str) or not discussion:
        raise FleetError("the approved copy's dev-bind named no discussion")
    return discussion


def _identity(cfg: Config, copy: CopyInfo, fixture: Fixture) -> dict:
    """The copy's own identity of the fixture's session, from the launcher's `identity` (C8.3); a FleetError where
    it names another session, or none."""
    identity = _launch(cfg, copy, "identity", {"where": _where(fixture), "session": {"id": fixture.id}})
    if identity.get("session") != fixture.id:
        raise FleetError(f"the approved copy gave no identity of {fixture.title}")
    return identity


def later(cfg: Config, title: str, text: str, *, unposted: bool = False) -> dict:
    """The fixture session `title` says `text` as a further completed response, with no prompt of John's before it
    (`dev-fleet later`; C4.6): the response is made the session's live response and appended to its transcript as
    the assistant's turn that ends, as `declare` makes the response that asks (`_say`), and fleet.json's `outputs` is
    not written.

    Then the session is read as the scanner's registration reads one, by the copy's own `question` read (the
    launcher's `transcript`, its request `{"op": "question"}`, under the launcher's `identity` of the session), and
    the launcher's `dev-later` is run with `text` as `context`, the read's `observed_request_id` as `request` and
    its `human_request_id` as `human`: the copy's own `save` and `publish`, which post the message through the
    stand-in for Discord under the session's main-channel discussion (`bind_discussion` with `channel`).
    `dev-later`'s object, `{"discussion_id", "digest"}`.

    With `unposted` the session says the text and nothing more is done: no read is made, `dev-later` is not run and
    no row is made, and `{"discussion_id": None, "digest": None}` is returned. The chat then gains the response only
    as the message shown after the next hold of a turn in a main-channel discussion of the session (C8.4).

    A FleetError, with nothing written and before the session says anything, for a production configuration, a
    posted message while no copy is approved, a title that is no pane fixture's, a text of no words and a fleet that
    is not up. Once the session has said the text, a read that is not `completed` or that lacks either request, an
    object of `dev-later`'s that is not of its form, and a launcher's subcommand that fails, as `dev-later` ends,
    exit 1, where the session has no main-channel discussion under that request, are each a FleetError that says the
    session said it and nothing was posted, with the launcher's own last line where it gave one, and none of the
    text."""
    _development(cfg)
    copy = None if unposted else _approved(cfg)
    fixture = _fixture(title)
    if not text.strip():
        raise FleetError("dev-fleet later takes the text that the session says, after its title")
    if title not in _running(cfg):
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    _say(cfg, fixture, _listed(cfg, title), text, time.time())
    if copy is None:
        return {"discussion_id": None, "digest": None}
    try:
        identity = _identity(cfg, copy, fixture)
        read = _launch(cfg, copy, "transcript", {"identity": identity, "request": {"op": "question"}})
        if read.get("outcome") != "completed":
            raise FleetError("the approved copy read no completed response of the session")
        state = read.get("state") if isinstance(read.get("state"), dict) else {}
        request, human = state.get("observed_request_id"), state.get("human_request_id")
        if not all(isinstance(name, str) and name for name in (request, human)):
            raise FleetError("the approved copy's read of the session names no request for the response, or none of "
                             "John's above it")
        got = _launch(cfg, copy, "dev-later", {"where": _where(fixture), "identity": identity, "context": text,
                                              "request": request, "human": human})
        discussion, digest = got.get("discussion_id"), got.get("digest")
        if not (isinstance(discussion, str) and discussion and (digest is None or isinstance(digest, str))):
            raise FleetError("the approved copy's dev-later named no discussion")
    except FleetError as error:
        raise FleetError(f"{title} said it, and nothing was posted: {error}") from None
    return {"discussion_id": discussion, "digest": digest}


def _say(cfg: Config, fixture: Fixture, row: dict, text: str, at: float) -> None:
    """The fixture's session says `text` at `at`, Unix seconds, as a completed response with no prompt before it:
    `text` is made its live response, stamped `at`, and then appended to its transcript as the assistant's turn
    that ends, under the transcript's last record, the live response first, as the stand-in's `session send` says a
    reply (`fake_cli._talk_back`), so that no read pairs the transcript's new version with the words it had
    before. `row` is the session's row as the fleet lists it."""
    transcript = _transcript(cfg, fixture)
    said = talkback.assistant_record([{"type": "text", "text": text}], parent=talkback.last_uuid(transcript),
                                     session_uuid=row["claude_session_id"], now=at)
    talkback.write_live(cfg.state_dir, fixture.id, response=text, said_at=at)
    talkback.append(transcript, [said])


def rearm_menu(cfg: Config, title: str, *, form: str | None = None) -> None:
    """A fresh menu on the fixture session `title`, once it has answered the one it had: for dev-menu a new
    AskUserQuestion call, for dev-permission a new Bash call, appended to its transcript as a turn of its own: the
    fixture's request again, as John's prompt, then the assistant's record that waits on the call, so that whoever
    reads the session's current turn (the router copy's continuation, for a Chat on the menu) finds where it began;
    its live substate `interactive-menu`; and its pane's program started again (`tmux respawn-pane
    -k`), which draws the menu or dialog that answers the new call: the fixture's own, or, with `form`, that form of
    it (`FORMS`: dev-permission's `esc`, whose No row takes no text; dev-menu's `form`, a two-question form, and its
    `seven`, a menu of seven options). The call
    is the form's own where it has one (`_call`), and where the form draws a line of its own above the dialog
    (`panes.PREAMBLES`) the assistant's record holds that line as a text block before the call, as the fixture's
    first record holds its response. The form is kept with the session's live state, null for the fixture's own, so
    that `up` starts a pane that is gone in the form its open call was opened in (`_open_form`). A session that asks
    nothing, a form the session has none of, a call still open and a fleet that is down are each a FleetError, and
    nothing is written."""
    _development(cfg)
    if title == OWN_CALL.title:
        raise FleetError(f"{title} is opened by dev-fleet own-call, not by dev-fleet menu")
    if title == GOAL_DRAFT.title:
        raise FleetError(f"{title} is opened by dev-fleet goal-draft, not by dev-fleet menu")
    if title == LIMIT_MENU.title:
        raise FleetError(f"{title} is opened by dev-fleet limit-menu, not by dev-fleet menu")
    fixture = _fixture(title)
    call = _call(fixture)
    if call is None:
        raise FleetError(f"{title} asks nothing: dev-fleet menu takes "
                         f"{', '.join(f.title for f in FLEET if _call(f) is not None)}")
    if form is not None and form not in FORMS.get(fixture.pane, {}):
        raise FleetError(f"{title} has no form {form}")
    if title not in _running(cfg):
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    transcript = _transcript(cfg, fixture)
    if panes.open_calls(transcript):
        raise FleetError(f"{title} has a call still open: answer it first")
    name, given = _call(fixture, form)
    said = [{"type": "text", "text": panes.PREAMBLES[form]}] if form in panes.PREAMBLES else []
    thread, now = _uuid(fixture, "thread"), time.time()
    request = talkback.user_record(fixture.request, parent=talkback.last_uuid(transcript), session_uuid=thread, now=now)
    asked = talkback.assistant_record(
        [*said, {"type": "tool_use", "id": "toolu_" + uuid.uuid4().hex, "name": name, "input": given}],
        parent=request["uuid"], session_uuid=thread, now=now, stop="tool_use")
    talkback.append(transcript, [request, asked])
    talkback.write_live(cfg.state_dir, fixture.id, substate=fixture.substate, form=form)
    respawned = _tmux(cfg, "respawn-pane", "-k", "-t", _target(fixture), *_program(cfg, fixture, form))
    if respawned.returncode:
        raise FleetError(f"tmux could not start {title} again: "
                         f"{respawned.stderr.strip() or f'exit {respawned.returncode}'}")
    _wait_drawn(cfg, (fixture,))


def own_call(cfg: Config, *, protected: bool = False, form: str | None = None, fault: str | None = None,
             layout: str | None = None) -> None:
    """A fresh call of the own-call session's, dev-approve's (the module's docstring), its plain form or, with
    `protected`, the one whose question is protected; or, by `form`, one of OWN_FORMS: one of CHOICE_FORMS, whose
    dialog has boxes and whose pane is `choicepanes`' program (CC-179), with `fault` one that stops an answer
    after its first digit (`choicepanes.FAULTS`), or `long`, the question of two paragraphs with a label too long
    for its row, drawn by `panes.ask` as the plain form is, and only in the layout `panes.LAYOUT_346`, the one
    whose wrapping of a label was captured; and with `layout`, one of `panes.LAYOUTS`, its dialog
    drawn as that version of Claude
    Code draws it, where the pane's program draws the earlier one unless told: the session made where the fleet
    lists none, its row and its
    output added to fleet.json and its pane started on the fleet's tmux server; else a new turn of its transcript and
    its pane started again, as `rearm_menu` opens a menu again. The turn is the fixture's request, as John's prompt,
    and the assistant's record that says the form's line (`panes.ASK_PREAMBLES`) and waits on the call. The
    transcript holds the call before the row lists the session, so that no reader finds the session with nothing
    asked. A fleet that is not up and a call of its still open are each a FleetError, and nothing is written."""
    _development(cfg)
    if _running(cfg) != {fixture.title for fixture in FLEET}:
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    if form is not None and (protected or form not in OWN_FORMS):
        raise FleetError(f"dev-approve has no such form: {form}")
    if fault is not None and (form not in CHOICE_FORMS or fault not in choicepanes.FAULTS):
        raise FleetError(f"dev-approve has no such fault of a question of boxes: {fault}")
    if layout is not None and layout not in panes.LAYOUTS:
        raise FleetError(f"dev-approve's dialog is drawn in no such layout: {layout}")
    if form == "long" and layout != panes.LAYOUT_346:
        raise FleetError(f"dev-approve's question with a long label is drawn in the layout {panes.LAYOUT_346} alone")
    fixture, form = OWN_CALL, "protected" if protected else form
    doc, transcript = _fleet_doc(cfg), _transcript(cfg, OWN_CALL)
    listed = any(row.get("id") == fixture.id for row in doc["sessions"])
    if listed and transcript.exists() and panes.open_calls(transcript):
        raise FleetError(f"{fixture.title} has a call still open: answer it first, or end it with "
                         "dev-fleet own-call --end")
    if not listed:
        transcript.unlink(missing_ok=True)  # what an ended session left, where its end was cut short
    said, thread, now = panes.ASK_PREAMBLES[form], _uuid(fixture, "thread"), time.time()
    for directory in reversed([parent for parent in transcript.parents
                               if parent != cfg.state_dir / "fleet" and (cfg.state_dir / "fleet") in parent.parents]):
        directory.mkdir(mode=0o700, exist_ok=True)
        directory.chmod(0o700)
    request = talkback.user_record(fixture.request, parent=talkback.last_uuid(transcript), session_uuid=thread, now=now)
    asked = talkback.assistant_record(
        [{"type": "text", "text": said},
         {"type": "tool_use", "id": "toolu_" + uuid.uuid4().hex, "name": "AskUserQuestion", "input": OWN_CALLS[form]}],
        parent=request["uuid"], session_uuid=thread, now=now, stop="tool_use")
    if not transcript.exists():
        _write(transcript, "")  # mode 0600, as each fixture's transcript is written
    talkback.append(transcript, [request, asked])
    if not listed:
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))
        doc["sessions"].append(_row(cfg, fixture, at))
        doc["outputs"][fixture.id] = {"content": said, "timestamp": at}
        _write_doc(cfg, doc)
    talkback.write_live(cfg.state_dir, fixture.id, substate=fixture.substate, response=said, form=form)
    program = [sys.executable, "-u", str(PANES), fixture.pane, str(cfg.state_dir), fixture.title,
               *([] if layout is None else [layout])]
    if form in CHOICE_FORMS:  # a dialog of boxes, drawn and moved by its own program
        program = [sys.executable, "-u", str(CHOICE_PANES), "choice", str(cfg.state_dir), fixture.title,
                   *([] if fault is None else [fault]), *([] if layout is None else [layout])]
    if _own_call_runs(cfg):
        began = _tmux(cfg, "respawn-pane", "-k", "-t", _target(fixture), *program)
    else:
        began = _tmux(cfg, "new-session", "-d", "-s", _target(fixture), *PANE_SIZE, *program)
    if began.returncode:
        raise FleetError(f"tmux could not start {fixture.title}: {began.stderr.strip() or f'exit {began.returncode}'}")
    # The later dialog's foot has other words than the one that the fixture's `drawn` names
    _wait_drawn(cfg, (fixture,), "to navigate" if layout == panes.LAYOUT_346 else None)


def end_own_call(cfg: Config) -> None:
    """The own-call session taken away whole, whatever stands in its pane: its tmux session killed, its row and its
    output out of fleet.json, its live state and its transcript removed. With none there, nothing is done."""
    _development(cfg)
    if _own_call_runs(cfg):
        _tmux(cfg, "kill-session", "-t", _target(OWN_CALL))
    try:
        doc = _fleet_doc(cfg)
    except FleetError:
        doc = None
    if doc is not None and any(row.get("id") == OWN_CALL.id for row in doc["sessions"]):
        doc["sessions"] = [row for row in doc["sessions"] if row.get("id") != OWN_CALL.id]
        doc.get("outputs", {}).pop(OWN_CALL.id, None)
        _write_doc(cfg, doc)
    (cfg.state_dir / talkback.LIVE / f"{OWN_CALL.id}.json").unlink(missing_ok=True)
    _transcript(cfg, OWN_CALL).unlink(missing_ok=True)


def _own_call_runs(cfg: Config) -> bool:
    """Whether the own-call session's tmux session runs on the fleet's server."""
    if not cfg.tmux_tmpdir.is_dir():
        return False
    return _tmux(cfg, "has-session", "-t", f"={_target(OWN_CALL)}").returncode == 0


def _goal_directory(cfg: Config) -> Path:
    """The goal-draft session's own directory, under the development gateway's root for Pi sessions."""
    return cfg.state_dir / panes.GOAL_PI / GOAL_DRAFT.id


def goal_record(cfg: Config) -> Path:
    """The goal-draft session's own file, as Pi names one: a stamp and the session's own id."""
    return _goal_directory(cfg) / f"2026-12-04T00-00-00-000Z_{_uuid(GOAL_DRAFT, 'thread')}.jsonl"


def goal_draft(cfg: Config, *, mode: str | None = None) -> None:
    """A fresh draft of the goal-draft session's, dev-goal's (the module's docstring): a new goal's, or with
    `mode` a `tweak`'s or a `sisyphus` goal's. The session is made where the fleet lists none: its record begun
    with Pi's header, its row, a Pi session's at work, and its output added to fleet.json, and its pane started on
    the fleet's tmux server; else a new turn of its record and its pane started again. The turn is pi-goal-x's
    entry of the draft, unless the record's newest one is that kind's and open still, as after Continue chatting;
    what John typed; and the assistant's message that waits on the `propose_goal_draft` call. The record holds the
    call before the row lists the session. A fleet that is not up, a form that is none of GOAL_DRAFTS, and a draft
    or a task list's review of its still open (`goal_tasks`) are each a FleetError, and nothing is written."""
    _development(cfg)
    if mode not in GOAL_DRAFTS:
        raise FleetError(f"dev-goal has no draft of the form {mode}")
    fixture = GOAL_DRAFT
    record, doc, listed, now = _goal_begin(cfg)
    entries = []
    drafts = [json.loads(line) for line in record.read_text(encoding="utf-8").splitlines()]
    drafts = [entry["data"] for entry in drafts if entry.get("customType") == panes.GOAL_ENTRY]
    if not drafts or "clearedAt" in drafts[-1] or drafts[-1]["mode"] != (mode or "goal"):
        entries.append(panes.pi_draft(mode, now))
    entries.append(panes.pi_message(now, role="user", content=[{"type": "text", "text": GOAL_REQUESTS[mode]}]))
    call = {"type": "toolCall", "id": f"tool:{int(now * 1000)}:{uuid.uuid4().hex[:11]}", "name": panes.GOAL_TOOL,
            "arguments": GOAL_DRAFTS[mode]}
    entries.append(panes.pi_message(now, role="assistant", content=[call], stopReason="toolUse"))
    talkback.append(record, entries)
    _goal_start(cfg, doc, listed, now, fixture.pane, fixture.drawn)


def _goal_begin(cfg: Config) -> tuple[Path, dict, bool, float]:
    """What a fresh dialog of the goal session's begins with, a draft's or a review's: the fleet up, and no
    dialog of the session's still open, each else a FleetError with nothing written; then the session's record,
    begun with Pi's header where it has none, under its own directory; fleet.json; whether that lists the session
    already; and the time of the turn."""
    if _running(cfg) != {fixture.title for fixture in FLEET}:
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    fixture, record = GOAL_DRAFT, goal_record(cfg)
    doc = _fleet_doc(cfg)
    listed = any(row.get("id") == fixture.id for row in doc["sessions"])
    if listed and record.exists() and panes.open_goal(record) is not None:
        raise FleetError(f"{fixture.title} has a draft still open: answer it first, or end it with "
                         "dev-fleet goal-draft --end")
    if listed and record.exists() and panes.open_tasks(record) is not None:
        raise FleetError(f"{fixture.title} has a task list's review still open: answer it first, or end it with "
                         "dev-fleet goal-tasks --end")
    if not listed:
        shutil.rmtree(record.parent, ignore_errors=True)  # what an ended session left, where its end was cut short
    for directory in reversed([parent for parent in record.parents
                               if parent != cfg.state_dir / "fleet" and (cfg.state_dir / "fleet") in parent.parents]):
        directory.mkdir(mode=0o700, exist_ok=True)
        directory.chmod(0o700)
    now = time.time()
    if not record.exists():
        _write(record, json.dumps({"type": "session", "version": 3, "id": _uuid(fixture, "thread"),
                                   "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(now)),
                                   "cwd": str(cfg.state_dir / "fleet")}) + "\n")
    return record, doc, listed, now


def _goal_start(cfg: Config, doc: dict, listed: bool, now: float, pane: str, drawn: str,
                form: str | None = None) -> None:
    """The goal session listed, where fleet.json lists none, a Pi session's row at work with its output; its
    live state at work, with the `form` in which its pane draws, or none; and its pane started on the fleet's
    tmux server, or started again, with the program `pane`, and waited for until it shows `drawn`."""
    fixture = GOAL_DRAFT
    if not listed:
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))
        doc["sessions"].append({"id": fixture.id, "title": fixture.title, "path": str(cfg.state_dir / "fleet"),
                                "group": fixture.group, "tool": "pi", "status": "running",
                                "tmux_session": _target(fixture), "last_activity_at": at, "viewers": [],
                                "profile": "default"})
        doc["outputs"][fixture.id] = {"content": fixture.response, "timestamp": at}
        _write_doc(cfg, doc)
    talkback.clear_live(cfg.state_dir, fixture.id, ("form",))
    talkback.write_live(cfg.state_dir, fixture.id, status="running", **({} if form is None else {"form": form}))
    program = [sys.executable, "-u", str(PANES), pane, str(cfg.state_dir), fixture.title]
    if _goal_runs(cfg):
        began = _tmux(cfg, "respawn-pane", "-k", "-t", _target(fixture), *program)
    else:
        began = _tmux(cfg, "new-session", "-d", "-s", _target(fixture), *PANE_SIZE, *program)
    if began.returncode:
        raise FleetError(f"tmux could not start {fixture.title}: {began.stderr.strip() or f'exit {began.returncode}'}")
    deadline = time.monotonic() + DRAWN_WITHIN_S
    while drawn not in _pane_text(cfg, fixture):
        if time.monotonic() >= deadline:
            raise FleetError(f"the pane of {fixture.title} did not draw within {DRAWN_WITHIN_S:g} s")
        time.sleep(DRAWN_POLL_S)


def goal_tasks(cfg: Config, *, long: bool = False, differs_at: int | None = None, slow: bool = False) -> int:
    """A fresh task-list review of the goal session's, dev-goal's (the module's docstring), and the count of its
    pages: three; or, `long`, eighteen, over the goal's own tasks with their progress. The session is made where
    the fleet lists none, as `goal_draft` makes it; else a new turn of its record and its pane started again.
    The turn is pi-goal-x's entry of a goal just made; what John typed; for the long review, a call of
    `update_goal_task` and its result, which carries the goal with its own three tasks, one of them done; and the
    assistant's message that waits on the `set_goal_tasks` call. `differs_at` has the pane draw that page of the
    long review with one line of the goal's own tasks otherwise than the record says, and `slow` each next page
    late (`panes.tasks`). A fleet that is not up, a draft or a review of the session's still open, a
    `differs_at` with a review that is not the long one, and one that is none of GOAL_DIFFERS are each a
    FleetError, and nothing is written."""
    _development(cfg)
    if differs_at is not None and (not long or differs_at not in GOAL_DIFFERS):
        raise FleetError("dev-fleet goal-tasks --differs-at goes with --long, and takes a page from "
                         f"{GOAL_DIFFERS[0]} to {GOAL_DIFFERS[-1]}: the pages that show the goal's own tasks")
    record, doc, listed, now = _goal_begin(cfg)
    goal = {"id": f"dev-goal-{int(now * 1000):x}", "objective": "Tidy the fixture store", "status": "active",
            "autoContinue": True, "revision": 1}
    entries = [panes.tasks_focus(goal["id"], now),
               panes.pi_message(now, role="user", content=[{"type": "text", "text": GOAL_TASKS_REQUEST}])]

    def call(tool: str, arguments: dict) -> dict:
        block = {"type": "toolCall", "id": f"tool:{int(now * 1000)}:{uuid.uuid4().hex[:11]}", "name": tool,
                 "arguments": arguments}
        entries.append(panes.pi_message(now, role="assistant", content=[block], stopReason="toolUse"))
        return block
    own: list[dict] = []
    if long:
        own = GOAL_OWN
        goal = {**goal, "revision": 3, "taskList": {"tasks": own, "blockCompletion": False}}
        said = call(panes.TASKS_UPDATE, {"task_id": "t1", "status": "complete", "evidence": "written"})
        entries.append(panes.tasks_entry(said["id"], "t1 complete. 1/3 tasks complete.", goal, tool=panes.TASKS_UPDATE,
                                         now=now))
    call(panes.TASKS_TOOL, GOAL_TASKS[long])
    talkback.append(record, entries)
    forms = [*([f"differs-{differs_at}"] if differs_at is not None else []), *(["slow"] if slow else [])]
    _goal_start(cfg, doc, listed, now, "goal-tasks", panes.TASKS_HINT[:15], "+".join(forms) or None)
    return len(panes.tasks_pages(panes.tasks_review(own, False, GOAL_TASKS[long])))


def end_goal_draft(cfg: Config) -> None:
    """The goal-draft session taken away whole, whatever stands in its pane: its tmux session killed, its row and
    its output out of fleet.json, its live state and its record removed. With none there, nothing is done."""
    _development(cfg)
    if _goal_runs(cfg):
        _tmux(cfg, "kill-session", "-t", _target(GOAL_DRAFT))
    try:
        doc = _fleet_doc(cfg)
    except FleetError:
        doc = None
    if doc is not None and any(row.get("id") == GOAL_DRAFT.id for row in doc["sessions"]):
        doc["sessions"] = [row for row in doc["sessions"] if row.get("id") != GOAL_DRAFT.id]
        doc.get("outputs", {}).pop(GOAL_DRAFT.id, None)
        _write_doc(cfg, doc)
    (cfg.state_dir / talkback.LIVE / f"{GOAL_DRAFT.id}.json").unlink(missing_ok=True)
    shutil.rmtree(_goal_directory(cfg), ignore_errors=True)


def _goal_runs(cfg: Config) -> bool:
    """Whether the goal-draft session's tmux session runs on the fleet's server."""
    if not cfg.tmux_tmpdir.is_dir():
        return False
    return _tmux(cfg, "has-session", "-t", f"={_target(GOAL_DRAFT)}").returncode == 0


def limit_notice(said: str, *, parent: str | None, session_uuid: str, now: float) -> dict:
    """The record that Claude Code writes to a transcript when a request is refused for the usage limit, as the
    coordinator read one off a real transcript on 2026-12-04 by its keys and its fixed fields: an assistant's
    record whose message is the program's own, of the model `<synthetic>`, with the one text `said`, flagged
    `isApiErrorMessage` with the `error` `rate_limit`. The other keys that the real one has beside those are here
    with made-up values: no reader of the gateway's reads them."""
    record = talkback.assistant_record([{"type": "text", "text": said}], parent=parent, session_uuid=session_uuid,
                                       now=now, stop="stop_sequence")
    record["message"]["model"] = "<synthetic>"
    return {**record, "isApiErrorMessage": True, "error": panes.LIMIT_ERROR, "apiError": "fixture",
            "apiErrorParams": {}, "apiErrorStatus": 429, "apiErrorType": "fixture", "quotaLimits": [],
            "failedResponseHadNoToolCall": True, "requestId": "req_" + uuid.uuid4().hex}


def limit_menu(cfg: Config) -> None:
    """A fresh limit of the limit-menu session's, dev-limit's (the module's docstring), with its menu open: the
    session made where the fleet lists none, its row and its output added to fleet.json and its pane started on
    the fleet's tmux server; else a new turn of its transcript and its pane started again. The turn is the
    fixture's request, as John's prompt; the notice of the limit (`limit_notice`), a record of its own id each
    time; and after it one record of the program's own that is no part of the conversation, as a real transcript
    has them there. The transcript holds the notice before the row lists the session. A fleet that is not up and
    a menu of its still open are each a FleetError, and nothing is written."""
    _development(cfg)
    if _running(cfg) != {fixture.title for fixture in FLEET}:
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    fixture = LIMIT_MENU
    doc, transcript = _fleet_doc(cfg), _transcript(cfg, LIMIT_MENU)
    listed = any(row.get("id") == fixture.id for row in doc["sessions"])
    if listed and _limit_runs(cfg) and talkback.read_live(cfg.state_dir, fixture.id).get("substate") != panes.IDLE:
        raise FleetError(f"{fixture.title} has its menu still open: answer it first, or end it with "
                         "dev-fleet limit-menu --end")
    if not listed:
        transcript.unlink(missing_ok=True)  # what an ended session left, where its end was cut short
    thread, now = _uuid(fixture, "thread"), time.time()
    for directory in reversed([parent for parent in transcript.parents
                               if parent != cfg.state_dir / "fleet" and (cfg.state_dir / "fleet") in parent.parents]):
        directory.mkdir(mode=0o700, exist_ok=True)
        directory.chmod(0o700)
    request = talkback.user_record(fixture.request, parent=talkback.last_uuid(transcript), session_uuid=thread, now=now)
    notice = limit_notice(panes.LIMIT_SAID, parent=request["uuid"], session_uuid=thread, now=now)
    ledger = {"type": "artifact-autoreact-ledger", "v": 1, "sessionId": thread, "accountUuid": _uuid(fixture, "account"),
              "artifacts": []}
    if not transcript.exists():
        _write(transcript, "")  # mode 0600, as each fixture's transcript is written
    talkback.append(transcript, [request, notice, ledger])
    if not listed:
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))
        doc["sessions"].append(_row(cfg, fixture, at))
        doc["outputs"][fixture.id] = {"content": panes.LIMIT_SAID, "timestamp": at}
        _write_doc(cfg, doc)
    talkback.write_live(cfg.state_dir, fixture.id, substate=fixture.substate, response=panes.LIMIT_SAID)
    program = [sys.executable, "-u", str(PANES), fixture.pane, str(cfg.state_dir), fixture.title]
    if _limit_runs(cfg):
        began = _tmux(cfg, "respawn-pane", "-k", "-t", _target(fixture), *program)
    else:
        began = _tmux(cfg, "new-session", "-d", "-s", _target(fixture), *PANE_SIZE, *program)
    if began.returncode:
        raise FleetError(f"tmux could not start {fixture.title}: {began.stderr.strip() or f'exit {began.returncode}'}")
    deadline = time.monotonic() + DRAWN_WITHIN_S
    while fixture.drawn not in _pane_text(cfg, fixture):
        if time.monotonic() >= deadline:
            raise FleetError(f"the pane of {fixture.title} did not draw within {DRAWN_WITHIN_S:g} s")
        time.sleep(DRAWN_POLL_S)


def end_limit_menu(cfg: Config) -> None:
    """The limit-menu session taken away whole, whatever stands in its pane: its tmux session killed, its row and
    its output out of fleet.json, its live state, its transcript and its tripwire removed. With none there,
    nothing is done."""
    _development(cfg)
    if _limit_runs(cfg):
        _tmux(cfg, "kill-session", "-t", _target(LIMIT_MENU))
    try:
        doc = _fleet_doc(cfg)
    except FleetError:
        doc = None
    if doc is not None and any(row.get("id") == LIMIT_MENU.id for row in doc["sessions"]):
        doc["sessions"] = [row for row in doc["sessions"] if row.get("id") != LIMIT_MENU.id]
        doc.get("outputs", {}).pop(LIMIT_MENU.id, None)
        _write_doc(cfg, doc)
    (cfg.state_dir / talkback.LIVE / f"{LIMIT_MENU.id}.json").unlink(missing_ok=True)
    (cfg.state_dir / "fleet" / panes.LIMIT_FUNDS_TRIPWIRE).unlink(missing_ok=True)
    _transcript(cfg, LIMIT_MENU).unlink(missing_ok=True)


def _limit_runs(cfg: Config) -> bool:
    """Whether the limit-menu session's tmux session runs on the fleet's server."""
    if not cfg.tmux_tmpdir.is_dir():
        return False
    return _tmux(cfg, "has-session", "-t", f"={_target(LIMIT_MENU)}").returncode == 0


def declare(cfg: Config, title: str, argv: list[str], *, menu: bool = False) -> str:
    """A question declared for the fixture session `title`, as the session would declare it from its pane by running
    `tools/inbox-declare` with the arguments `argv` (`dev-fleet declare`; C4.6, C8.12): the record that the tool's
    own `build_record` makes of them, its `tmux_session` the fixture's and its `at` the time now, written by the
    tool's own `write_record` into the development gateway's spool (`readers.declarations.spool_dir`). The record's
    id.

    Then the session asks: the response DECLARED_LEAD and the record's ask, said DECLARED_AFTER_S after the record's
    `at`, is made the session's live response with that time and appended to its transcript as the assistant's turn
    that ends, as the stand-in's `session send` says a reply, the live response first (`fake_cli._talk_back`). The
    record is in the spool before the session asks, as a declaring session's is. With `menu`, the record alone is
    written, and nothing of the session changes: its question is the menu that `rearm_menu` opens after it.

    Nothing is written for a production configuration, a title that is no pane fixture's, a fleet that is not
    written, a tool that is not at INBOX_DECLARE, which the error names, or arguments that the tool refuses, whose
    clause the error carries as the tool's own line does: each is a FleetError."""
    _development(cfg)
    fixture = _fixture(title)
    row = _listed(cfg, title)
    tool = _inbox_declare()
    now = time.time()
    try:
        record = tool.build_record(argv, row["tmux_session"], now)
        tool.write_record(record, spool_dir(cfg))
    except tool.Refused as refused:
        raise FleetError(f"inbox-declare: {refused}; nothing declared") from None
    if not menu:
        _say(cfg, fixture, row, DECLARED_LEAD + record["ask"], now + DECLARED_AFTER_S)
    return record["id"]


def _inbox_declare() -> ModuleType:
    """`tools/inbox-declare` as a module, loaded by its path, INBOX_DECLARE, the name having a hyphen and no `.py`
    (C8.12): loading it runs nothing. A FleetError that names the path where the file is not there, as in a gateway
    that does not run from a checkout."""
    if not INBOX_DECLARE.is_file():
        raise FleetError(f"{INBOX_DECLARE} is not there: dev-fleet declare runs the tool from the checkout")
    loader = SourceFileLoader("inbox_declare", str(INBOX_DECLARE))
    module = module_from_spec(spec_from_loader("inbox_declare", loader))
    loader.exec_module(module)
    return module


def ask(cfg: Config) -> str:
    """The fixture steward asks its question again (`dev-fleet ask`; C4.6), under the next id, `dev-<n>`, n one more
    than the highest it has asked, which is returned: its files first, as those of a steward that asks it
    (`fixture_steward.ask`), the question's record `questions/dev-<n>.json` among them, of dev-1's form and with the
    same two options; then its session says the response that asks, the steward's own first response with that
    question's line for dev-1's, as a completed response with no prompt before it (`_say`). Nothing is typed into a
    pane, and the gateway reads the question at its next reading of the steward's files.

    A FleetError, with nothing written and nothing said, while a question of the steward's is open, which is never
    replaced and whose id is never given as a new one; and for a production configuration and a fleet that is not
    written."""
    _development(cfg)
    fixture = _fixture(f"conductor-{STEWARD}")
    row = _listed(cfg, fixture.title)
    now = time.time()
    try:
        q = fixture_steward.ask(stewards_dir(cfg) / STEWARD, now)
    except fixture_steward.StillOpen:
        raise FleetError("the steward has a question still open: answer it first") from None
    _say(cfg, fixture, row, fixture.response.removesuffix(panes.STEWARD_LINE) + fixture_steward.line(q), now)
    return q


def drop_question(cfg: Config) -> str | None:
    """The fixture steward's open question closed as a drop closes it (`dev-fleet ask --drop`; C4.6), by the steward's
    own drop branch (`fixture_steward.respond` with `<id> drop`): the drop's line appended to DECISIONS.md, the
    record rewritten closed by it and the question's row gone from the ledger. The id it closed, or None, with
    nothing written, when none was open. It is the fleet's own act: nothing is typed into a pane, the session says
    nothing, and the gateway reads it at its next reading of the steward's files. A FleetError for a production
    configuration and a fleet that is not written."""
    _development(cfg)
    _listed(cfg, f"conductor-{STEWARD}")
    steward = stewards_dir(cfg) / STEWARD
    q = fixture_steward.open_question(steward)
    if q is not None:
        fixture_steward.respond(steward, f"{q} drop", time.time())
    return q


def set_session(cfg: Config, title: str, changes: dict[str, str], *, hold: str | None = None,
                queue: bool | None = None, undelivered: str | None = None) -> dict:
    """The row of the session `title`, one of hera's or the remote's, changed as `changes` say, each a key of
    SESSION_KEYS with its value as `dev-fleet set` takes it (C4.6), and fleet.json written whole; the row as written.

    - `status` and `substate` are agent-deck's words, any text: `substate=none` leaves the row with no substate;
    - `detail` is the row's `substate_detail`, and an empty one takes it out of the row;
    - `background` is `<kind>` or `<kind>:<task>`, written as the row's `background_work`, `{"kind", "task",
      "source": "pane"}` with no `task` where none is given, and `none` takes it out of the row; it is refused for a
      remote's row, which carries none;
    - `archived` is `true` or `false`, the key left out of a row that is not archived, as `write_fleet` leaves it.

    `hold`, where it is given, is `hold=`'s value, the key withheld from the session (C8.10), kept beside the rows in
    fleet.json's `holds`, title to reason, in the same write: the reason the scanner's stand-in withholds a key for
    in each pass from then on (`holds`), or `none`, which ends the hold, `holds` left out of the file once it is
    empty. It is one of hera's sessions' alone, since the stand-in's pass pages no remote's, and it may be given
    with no change of the row.

    `queue`, where it is given, is `queue=`'s value, whether the session queues what it is sent (C4.6), the stand-in's
    own switch and no key of fleet.json: true, and agent-deck's stand-in answers each send to the session that
    reaches its typing as agent-deck answers for a Claude session whose turn is running, `delivery` `queued`, the text
    typed and no reply said (`fake_cli.queue_on`); false, and that turn ends, each text it queued John's prompt with
    the session's reply after it, and a send is submitted again (`fake_cli.end_turn`). It is a pane fixture's alone,
    since the stand-in types into no other session, and it may be given with no change of the row.

    `undelivered`, where it is given, is `undelivered=`'s value: the cause for which the development gateway keeps
    a tap's answer to the session from its executor (`undelivered`; C4.6, C8.21), one of UNDELIVERED_CAUSES, kept
    beside the rows in fleet.json's `undelivered`, title to cause, or `none`, which ends it, the key left out of the
    file once it is empty. It is any session's, of hera's or a remote's, and may be given with no change of the row.

    The session's live `status` and `substate` are then cleared (`talkback.clear_live`), whatever the keys changed, so
    that the row's own are the ones the stand-in lists; a hold, a queue or an `undelivered` given alone changes
    nothing of the row, and clears nothing. A FleetError, with nothing written or cleared, for no change at all, a
    key that is none of these, a value out of its form, a hold with no reason or for a remote's session, a queue for
    a session with no pane, an `undelivered` that is no such cause, and a title the fleet lacks."""
    _development(cfg)
    if not changes and hold is None and queue is None and undelivered is None:
        raise FleetError(f"nothing to set on {title}: dev-fleet set takes one <key>=<value> or more, of "
                         f"{', '.join(SESSION_KEYS)}")
    if undelivered is not None and undelivered != NO_CAUSE and undelivered not in UNDELIVERED_CAUSES:
        raise FleetError("undelivered takes the cause of an answer that was not delivered, as at_terminal or "
                         "box_open, or none" + (f", not {undelivered}" if undelivered else ": it is given none"))
    unknown = [key for key in changes if key not in SESSION_KEYS]
    if unknown:
        raise FleetError(f"{unknown[0]} is no key of a session's row: dev-fleet set takes {', '.join(SESSION_KEYS)}")
    if hold == "":
        raise FleetError("hold takes the reason the key is withheld for, or none")
    doc = _fleet_doc(cfg)
    row, remote = _find(doc, title)
    if hold is not None and remote:
        raise FleetError("hold is hera's rows' alone: the scanner's stand-in pages no remote's session")
    if queue is not None and (remote or not row.get("tmux_session")):
        raise FleetError(f"queue is a pane's alone: {title} has none for the stand-in to type into")
    written = dict(_row_value(key, value, remote) for key, value in changes.items())
    for key, value in written.items():
        if value is None:
            row.pop(key, None)
        else:
            row[key] = value
    if hold is not None:
        held = doc.get("holds") if isinstance(doc.get("holds"), dict) else {}
        held = {**{name: reason for name, reason in held.items() if name != title},
                **({} if hold == NO_HOLD else {title: hold})}
        doc.pop("holds", None)
        if held:
            doc["holds"] = held
    if undelivered is not None:
        kept = doc.get(UNDELIVERED) if isinstance(doc.get(UNDELIVERED), dict) else {}
        kept = {**{name: cause for name, cause in kept.items() if name != title},
                **({} if undelivered == NO_CAUSE else {title: undelivered})}
        doc.pop(UNDELIVERED, None)
        if kept:
            doc[UNDELIVERED] = kept
    _write_doc(cfg, doc)
    if changes:
        talkback.clear_live(cfg.state_dir, row["id"], ("status", "substate"))
    if queue is True:
        fake_cli.queue_on(cfg.state_dir, row["id"])
    elif queue is False:
        fake_cli.end_turn(cfg.state_dir, row)
    return row


def set_remote(cfg: Config, name: str, *, reachable: bool) -> None:
    """Whether the remote `name` can be reached, as agent-deck's stand-in answers for it from then on, fleet.json
    written whole; a FleetError for a remote the fleet lacks."""
    _development(cfg)
    doc = _fleet_doc(cfg)
    remote = next((remote for remote in doc.get("remotes", ()) if remote.get("name") == name), None)
    if remote is None:
        raise FleetError(f"the fixture fleet has no remote {name}")
    remote["reachable"] = reachable
    _write_doc(cfg, doc)


def set_mail(cfg: Config, *, paused: bool) -> None:
    """Whether hera's mail is paused, as agent-mail's stand-in answers `doctor` from then on, fleet.json written
    whole; a FleetError for a fleet.json with no `mail`, as an earlier build's."""
    _development(cfg)
    doc = _fleet_doc(cfg)
    if not isinstance(doc.get("mail"), dict):
        raise FleetError(f"{cfg.state_dir / fake_cli.FLEET_FILE} holds no mail: run dev-fleet down, then dev-fleet up")
    doc["mail"]["paused"] = paused
    _write_doc(cfg, doc)


def set_words(cfg: Config, words: list[str], *, remote: str | None = None, mail: bool = False) -> dict:
    """`dev-fleet set`'s words read and the fleet changed as they say (C4.6); what was written, for the command to
    print. With `remote`, the words are `reachable=<true or false>` alone, for `set_remote`: `{"name", "reachable"}`.
    With `mail`, they are `paused=<true or false>` alone, for `set_mail`: `{"paused"}`. With neither, the first word
    is a session's title and the rest are its changes, each `<key>=<value>`, split at its first `=`, for
    `set_session`: the row.

    `hold=<reason>` and `hold=none` are a session of hera's alone, the key the scanner's stand-in withholds from it
    (C8.10), and `hold=` is the line's last assignment: every word after it belongs to the reason, a word of the form
    `<key>=<value>` among them, and the reason is the text after the `=` and those words, joined by one space. What
    was written is then `{"session", "hold"}`, the row as it stands and the reason, null for `hold=none`.

    `queue=on` and `queue=off` are a pane fixture's alone, whether the session queues what it is sent (`set_session`),
    one assignment among the session's others, before any `hold=`. What was written then holds `queue` too, `on` or
    `off` as given: `{"session", "queue"}`, with `hold` beside them on a line that gives both.

    `undelivered=<cause>` and `undelivered=none` are any session's, the cause for which the development gateway keeps
    a tap's answer to it from its executor (`undelivered`; C8.21), one assignment among the others, before any
    `hold=`. What was written then holds `undelivered` too, the cause, or null for `none`.

    A production configuration is refused before a word is read; then a FleetError, with nothing written, for both
    `remote` and `mail`, a `hold=` with either, no title, a word that is no `<key>=<value>`, a key given twice, a
    `queue=` that is neither `on` nor `off`, and whatever the setter refuses."""
    _development(cfg)
    if remote is not None and mail:
        raise FleetError("dev-fleet set takes --remote or --mail, not both")
    if (remote is not None or mail) and any(word.startswith(HOLD) for word in words):
        raise FleetError("hold is a session of hera's alone: dev-fleet set takes it with neither --remote nor --mail")
    if remote is not None:
        reachable = _only_flag(words, "reachable", "--remote")
        set_remote(cfg, remote, reachable=reachable)
        return {"name": remote, "reachable": reachable}
    if mail:
        paused = _only_flag(words, "paused", "--mail")
        set_mail(cfg, paused=paused)
        return {"paused": paused}
    if not words:
        raise FleetError("dev-fleet set takes a session's title and its changes, each <key>=<value>")
    title, rest = words[0], words[1:]
    at = next((n for n, word in enumerate(rest) if word.startswith(HOLD)), None)
    hold = None if at is None else " ".join([rest[at].removeprefix(HOLD), *rest[at + 1:]])
    changes = _assignments(rest if at is None else rest[:at])
    queue = changes.pop(QUEUE, None)
    if queue is not None and queue not in QUEUES:
        raise FleetError(f"queue takes on or off, not {queue}")
    cause = changes.pop(UNDELIVERED, None)
    row = set_session(cfg, title, changes, hold=hold, queue=None if queue is None else QUEUES[queue],
                      undelivered=cause)
    if hold is None and queue is None and cause is None:
        return row
    return {"session": row, **({} if hold is None else {"hold": None if hold == NO_HOLD else hold}),
            **({} if queue is None else {"queue": queue}),
            **({} if cause is None else {UNDELIVERED: None if cause == NO_CAUSE else cause})}


def _assignments(words: list[str]) -> dict[str, str]:
    """Each of `words`, a `<key>=<value>`, as its key with its value, split at its first `=`; a FleetError for a word
    with no `=` or no key before it, and for a key given twice."""
    given: dict[str, str] = {}
    for word in words:
        key, assigned, value = word.partition("=")
        if not (key and assigned):
            raise FleetError(f"{word} is no <key>=<value>")
        if key in given:
            raise FleetError(f"{key} is given twice")
        given[key] = value
    return given


def _only_flag(words: list[str], key: str, flag: str) -> bool:
    """The value of `words`' one assignment, `<key>=<true or false>`, which is all that `dev-fleet set <flag>`
    takes."""
    given = _assignments(words)
    if set(given) != {key}:
        raise FleetError(f"dev-fleet set {flag} takes {key}=<true or false> alone")
    return _flag(key, given[key])


def _flag(key: str, value: str) -> bool:
    if value not in ("true", "false"):
        raise FleetError(f"{key} takes true or false, not {value}")
    return value == "true"


def _row_value(key: str, value: str, remote: bool) -> tuple[str, object]:
    """The key of a session's row that `dev-fleet set`'s `key` names, and what its `value` writes there, None for a
    key taken out of the row (`set_session`); a FleetError for a value out of its form, and for `background` on a
    remote's row."""
    if key == "status":
        if not value:
            raise FleetError("status takes agent-deck's word for one, as running")
        return "status", value
    if key == "substate":
        if not value:
            raise FleetError("substate takes agent-deck's word for one, as background-work, or none")
        return "substate", None if value == "none" else value
    if key == "detail":
        return "substate_detail", value or None
    if key == "archived":
        return "archived", _flag(key, value) or None
    if remote:
        raise FleetError("background is hera's rows' alone: a remote's row carries no background_work")
    if value == "none":
        return "background_work", None
    kind, colon, task = value.partition(":")
    if not kind or (colon and not task):
        raise FleetError("background takes <kind>, <kind>:<task> or none")
    return "background_work", {"kind": kind, **({"task": task} if task else {}), "source": "pane"}


def fail_next_send(cfg: Config, title: str) -> None:
    """Arm the fleet's one-use switch for the fixture session `title` (C4.6): the next `session send` that
    agent-deck's stand-in would type into its pane fails instead, exit 1 with nothing on stdout, nothing typed and
    no record written, and the switch is off again (`fake_cli._send`). The director's worker calls the send only
    once it has claimed its turn, so a turn whose send fails so is held after a send, `uncertain`, its outcome not
    known to the worker (C8.4), though here nothing landed: the one hold that the fleet cannot otherwise show. The
    send is the next to that session whoever makes it, the worker's or the gateway's own direct route's.

    Armed twice it fails one send. It is a file under the fleet's own state, `<state>/fleet/send-fails/<id>`, which
    nothing but the stand-in reads, and the stand-in answers only in a fixture fleet. A FleetError, with nothing
    written, for a production configuration, a title that is no pane fixture's and a fleet that is not written; a
    fleet written again starts with the switch off (`write_fleet`)."""
    _development(cfg)
    row = _listed(cfg, _fixture(title).title)
    directory = cfg.state_dir / fake_cli.SEND_FAILS
    directory.mkdir(mode=0o700, exist_ok=True)
    directory.chmod(0o700)
    _write(directory / row["id"], "")


def send_failure_armed(cfg: Config, title: str) -> bool:
    """Whether the one-use switch is armed for the fixture session `title` (`fail_next_send`): false once a send
    has used it, and in a fleet as written."""
    _development(cfg)
    return (cfg.state_dir / fake_cli.SEND_FAILS / _listed(cfg, _fixture(title).title)["id"]).is_file()


def session_id(cfg: Config, title: str) -> str:
    """The agent-deck id of the session `title`, any of hera's or the remote's, as the fleet's listing gives it."""
    return _listed(cfg, title)["id"]


def capture(cfg: Config, title: str) -> str:
    """The pane of the fixture session `title` as tmux shows it, without escape sequences; a FleetError when it cannot
    be read, as while the fleet is down."""
    _development(cfg)
    done = _tmux(cfg, "capture-pane", "-p", "-t", _target(_fixture(title)))
    if done.returncode:
        raise FleetError(f"the pane of {title} cannot be read: is the fixture fleet up?")
    return done.stdout


def status(cfg: Config) -> dict:
    """`{"sessions", "titles", "tmux_tmpdir"}`: how many of the fixture sessions run on the fleet's tmux server, which
    they are, in FLEET's order, and the server's directory."""
    _development(cfg)
    running = _running(cfg)
    titles = [fixture.title for fixture in FLEET if fixture.title in running]
    return {"sessions": len(titles), "titles": titles, "tmux_tmpdir": str(cfg.tmux_tmpdir)}


def _development(cfg: Config) -> None:
    """Refuse a production configuration: its director directory is the live conductor's (`launch.data_dir`)."""
    if cfg.env != "dev" or cfg.tmux_tmpdir is None:
        raise FleetError("the fixture fleet is the development gateway's: run it with --env dev")


def _approved(cfg: Config) -> CopyInfo:
    """The router copy approved in the development gateway's own store, whose files match their hashes."""
    _development(cfg)
    with closing(open_store(cfg.store_path, cfg.env)) as db:
        copy = current(db, cfg)
    if copy is None:
        raise FleetError("no router copy is approved for the development gateway: approve one at the terminal with "
                         "agent-inbox --env dev approve-router")
    if not verify(copy):
        raise FleetError(f"the approved router copy at {copy.dir} does not match its hashes: approve it again")
    return copy


def _launch(cfg: Config, copy: CopyInfo, sub: str, payload: dict | None) -> dict:
    """The launcher's `sub` from the copy, with `payload` on its stdin, in development's environment
    (`launch.call_launcher`): the JSON object it printed. One that fails is a FleetError that says why, for the
    terminal, by the last line that the launcher wrote on its stderr, which the gateway's one runner keeps for it
    (`run_json`'s `stderr`), or why it could not be run (the coordinator's rulings on Task 39 and on Task 40d)."""
    said: list[str] = []
    result = asyncio.run(call_launcher(cfg, copy.dir, sub, payload, LAUNCHER_TIMEOUT_S,
                                       run=functools.partial(run_json, stderr=said)))
    if result.code != 0 or not isinstance(result.data, dict):
        why = "timed out" if result.timed_out else "not run" if result.code is None else f"exit {result.code}"
        last = [line for line in "".join(said).splitlines() if line.strip()][-1:]
        raise FleetError(f"the approved copy's {sub} failed ({why})" + "".join(f": {line.strip()}" for line in last))
    return result.data


def _tmux(cfg: Config, *args: str) -> subprocess.CompletedProcess:
    """tmux with `args` on the fleet's own server, its output as text (see the module's docstring); a FleetError while
    `<state>/tmux` is not a directory, or when tmux cannot be run."""
    if not cfg.tmux_tmpdir.is_dir():
        raise FleetError(f"{cfg.tmux_tmpdir} is not a directory, and tmux would reach the live server")
    try:
        return subprocess.run(["tmux", *args], stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8",
                              errors="replace", env={**os.environ, **development_env(cfg)}, timeout=TMUX_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError) as error:
        raise FleetError(f"tmux could not be run: {type(error).__name__}") from None


def _running(cfg: Config) -> set[str]:
    """The titles of the fixture sessions running on the fleet's tmux server; none while it is not running."""
    if not cfg.tmux_tmpdir.is_dir():
        return set()
    done = _tmux(cfg, "list-sessions", "-F", "#{session_name}")
    names = set(done.stdout.split("\n")) if done.returncode == 0 else set()
    return {fixture.title for fixture in FLEET if _target(fixture) in names}


def _written(cfg: Config) -> bool:
    """Whether the fleet's files are those `write_fleet` writes now: fleet.json listing every pane fixture by its id
    and holding `remotes` and `mail`, which no build before the fleet had a remote and its topics wrote, and
    `<state>/fleet/live` there."""
    try:
        doc = json.loads((cfg.state_dir / fake_cli.FLEET_FILE).read_text(encoding="utf-8"))
        listed = {row["id"] for row in doc["sessions"]}
    except (OSError, ValueError, KeyError, TypeError):
        return False
    return ("remotes" in doc and "mail" in doc and listed >= {fixture.id for fixture in FLEET}
            and (cfg.state_dir / talkback.LIVE).is_dir())


def _program(cfg: Config, fixture: Fixture, form: str | None = None) -> list[str]:
    """The command of the fixture's pane: its program of `panes`, or that of its `form` (`FORMS`), run as a script by
    this interpreter, unbuffered, with the state directory and the fixture's title."""
    program = fixture.pane if form is None else FORMS[fixture.pane][form]
    return [sys.executable, "-u", str(PANES), program, str(cfg.state_dir), fixture.title]


def _open_form(cfg: Config, fixture: Fixture) -> str | None:
    """The form in which the fixture's menu or dialog was last opened again, as `rearm_menu` kept it with the
    session's live state; None for the fixture's own form, for a fleet just written, whose live state is empty, and
    for a form that the fixture has none of (`FORMS`)."""
    form = talkback.read_live(cfg.state_dir, fixture.id).get("form")
    return form if form in FORMS.get(fixture.pane, {}) else None


def _shows(cfg: Config, fixture: Fixture) -> str:
    """What the fixture's pane shows once its program has drawn, as its files stand: `fixture.drawn`; or the
    composer's footer, for a menu or dialog whose transcript holds no open call, and for a session that has said
    something since the fleet was written, whose composer stands below that."""
    if _call(fixture) is not None:
        return fixture.drawn if panes.open_calls(_transcript(cfg, fixture)) else panes.FOOTER.strip()
    said = "response" in talkback.read_live(cfg.state_dir, fixture.id)
    return panes.FOOTER.strip() if said else fixture.drawn


def _wait_drawn(cfg: Config, fixtures: tuple[Fixture, ...], shows: str | None = None) -> None:
    """Until each of `fixtures`' panes shows what its program draws (`_shows`), or `shows` where that is given, for
    at most DRAWN_WITHIN_S."""
    deadline = time.monotonic() + DRAWN_WITHIN_S
    waiting = [(fixture, shows or _shows(cfg, fixture)) for fixture in fixtures]
    while True:
        waiting = [(fixture, shows) for fixture, shows in waiting if shows not in _pane_text(cfg, fixture)]
        if not waiting:
            return
        if time.monotonic() >= deadline:
            raise FleetError(f"the pane of {waiting[0][0].title} did not draw within {DRAWN_WITHIN_S:g} s")
        time.sleep(DRAWN_POLL_S)


def _pane_text(cfg: Config, fixture: Fixture, server: tuple[str, ...] = ()) -> str:
    done = _tmux(cfg, *server, "capture-pane", "-p", "-t", _target(fixture))
    return done.stdout if done.returncode == 0 else ""


def _fixture(title: str) -> Fixture:
    fixture = next((fixture for fixture in (*FLEET, OWN_CALL, GOAL_DRAFT, LIMIT_MENU) if fixture.title == title), None)
    if fixture is None:
        raise FleetError(f"no fixture session {title}: the fleet's are {', '.join(f.title for f in FLEET)}")
    return fixture


def _fleet_doc(cfg: Config) -> dict:
    """fleet.json, which holds hera's rows as `sessions`; a FleetError while the fleet is not written."""
    _development(cfg)
    try:
        doc = json.loads((cfg.state_dir / fake_cli.FLEET_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        doc = None
    if not (isinstance(doc, dict) and "sessions" in doc):
        raise FleetError("the fixture fleet is not written: run dev-fleet up first")
    return doc


def _listed(cfg: Config, title: str) -> dict:
    """The row of the session `title` as the fleet's listing gives it, from fleet.json: one of hera's, or else one of
    a remote's."""
    return _find(_fleet_doc(cfg), title)[0]


def _find(doc: dict, title: str) -> tuple[dict, bool]:
    """The row of the session `title` in fleet.json's `doc`, and whether it is a remote's: the first of hera's with
    that title, or else of a remote's; a FleetError for a title the fleet lacks."""
    for remote, rows in ((False, doc["sessions"]), *((True, there["sessions"]) for there in doc.get("remotes", ()))):
        row = next((row for row in rows if row.get("title") == title), None)
        if row is not None:
            return row, remote
    raise FleetError(f"the fixture fleet lists no {title}")


def _write(path: Path, text: str) -> None:
    replace_file(path, text.encode("utf-8"), 0o600)


def _write_doc(cfg: Config, doc: dict) -> None:
    """`doc` as fleet.json, written whole: a temporary file beside it and a rename (`_write`), so that the stand-ins
    read the old fleet or the new one and never a part."""
    _write(cfg.state_dir / fake_cli.FLEET_FILE, json.dumps(doc, indent=1))


def _where(fixture: Fixture) -> str:
    return f"local/{fixture.title}"


def _target(fixture: Fixture) -> str:
    """The fixture's tmux session, named as agent-deck names its own: `agentdeck_<title>_<id's first part>`."""
    return f"agentdeck_{fixture.title}_{fixture.id.split('-')[0]}"


def _transcripts(cfg: Config) -> Path:
    return cfg.state_dir / "fleet" / "transcripts"


def _transcript(cfg: Config, fixture: Fixture) -> Path:
    """The fixture's transcript: under the fleet's own directory of them; but the own-call session's and the
    limit-menu session's where the development gateway's own reader of transcripts looks, in a project's directory
    under its one root (`readers.claudenative.roots_of`), since those are the sessions that the gateway reads
    itself."""
    if fixture.pane in ("ask", "limit"):
        return cfg.state_dir / "fleet" / "claude" / "projects" / "dev-fleet" / f"{_uuid(fixture, 'thread')}.jsonl"
    return _transcripts(cfg) / f"{_uuid(fixture, 'thread')}.jsonl"


def _uuid(fixture: Fixture, part: str) -> str:
    """A fixed id of the fixture's, in a version 4 UUID's form: its conversation's (`thread`), or one of its
    transcript's records'."""
    digest = hashlib.sha256(f"agent-inbox-dev:{fixture.title}:{part}".encode()).digest()
    return str(uuid.UUID(bytes=digest[:16], version=4))


def _row(cfg: Config, fixture: Fixture, at: str) -> dict:
    """The fixture's row as agent-deck lists it: the fields the gateway's catalog keeps (Task 13) and the copy's
    `Live.validate` and transcript reader compare, a steward's with its conductor's name."""
    row = {"id": fixture.id, "title": fixture.title, "path": str(cfg.state_dir / "fleet"), "group": fixture.group,
           "tool": "claude", "status": "waiting", "substate": fixture.substate,
           "claude_session_id": _uuid(fixture, "thread"), "tmux_session": _target(fixture),
           "transcript_path": str(_transcript(cfg, fixture)), "last_activity_at": at, "viewers": [],
           "profile": "default"}
    if fixture.conductor is not None:
        row["conductor_name"] = fixture.conductor
    return row


def _listed_row(listed: Listed, at: str) -> dict:
    """A listed session's row: of the keys agent-deck lists and the catalog keeps (`catalog.KEEP`), those the fixture
    has a value for, and none of a pane's, no `tmux_session`, `transcript_path` or `claude_session_id`."""
    row = {"id": listed.id, "title": listed.title, "group": listed.group, "tool": listed.tool, "status": listed.status,
           "last_activity_at": at}
    said = {"substate": listed.substate, "substate_detail": listed.detail, "background_work": listed.background,
            "exit_code": listed.exit_code, "conductor_name": listed.conductor}
    row.update({key: value for key, value in said.items() if value is not None})
    if listed.archived:
        row["archived"] = True
    return row


def _response(session: Fixture | Listed) -> str:
    """The session's last response, as fleet.json's `outputs` holds it: a pane fixture's or a listed session's own,
    or, for a listed session that has none, a line that says so."""
    return session.response or f"{session.title}: nothing new since the fleet was written."


def _conductor(session: Fixture | Listed, at: str) -> dict:
    """The conductor whose session `session` is, as `agent-deck conductor status --json` gives one: its name and its
    own session's id and title. The rest is the same for each, the director's too, the catalog reading a conductor's
    name and nothing else of it (`catalog._conductors_of`)."""
    return {"name": session.conductor, "agent": "claude", "description": "Steward of the fixture fleet's topic",
            "heartbeat": False, "running": True, "session_id": session.id, "session_title": session.title,
            "last_activity_at": at, "profile": "default", "dir_exists": True, "session_registered": True}


def _call(fixture: Fixture, form: str | None = None) -> tuple[str, dict] | None:
    """The tool call that the fixture's response ends with, its name and input: a menu's AskUserQuestion, a permission
    dialog's Bash; None for a session that asks nothing. With `form`, a form of the menu's that asks a call of its
    own (`_FORM_ASKS`), that form's call: the two questions of `form`, the one question of `seven`."""
    if fixture.pane == "menu" and form in _FORM_ASKS:
        return "AskUserQuestion", _FORM_ASKS[form]
    if fixture.ask is not None:
        return "AskUserQuestion", fixture.ask
    if fixture.pane == "permission":
        return "Bash", _PERMISSION_CALL
    return None


def _records(fixture: Fixture, now: float) -> list[dict]:
    """The fixture's transcript, as Claude writes one: the human request, then the response that answers it, which for
    a menu ends with its AskUserQuestion call and for a permission dialog with its Bash call, still unanswered, and
    otherwise ends the turn."""
    thread, request, response = (_uuid(fixture, part) for part in ("thread", "request", "response"))
    content = [{"type": "text", "text": fixture.response}]
    call = _call(fixture)
    if call is not None:
        content.append({"type": "tool_use", "id": "toolu_" + _uuid(fixture, "ask").replace("-", ""),
                        "name": call[0], "input": call[1]})
    common = {"sessionId": thread, "isSidechain": False, "timestamp": ts(now)}
    return [
        {"type": "user", "uuid": request, "parentUuid": None, **common,
         "message": {"role": "user", "content": fixture.request}},
        {"type": "assistant", "uuid": response, "parentUuid": request, **common,
         "message": {"role": "assistant", "id": "msg_" + _uuid(fixture, "message").replace("-", ""),
                     "type": "message", "content": content,
                     "stop_reason": "tool_use" if call is not None else "end_turn"}}]


# LEDGER.md's three tables, each its heading, its header and the separator row under it (steward/CLAUDE.md section
# 11); a steward's rows follow each.
_ITEMS = ("## Items\n| slug | owner | what | writes | holds | state | first-seen | updated | waiting on | refs |\n"
          "|---|---|---|---|---|---|---|---|---|---|\n")
_QUESTIONS = ("## Questions\n| q | from | protected | since | rung | default by | summary | refs |\n"
              "|---|---|---|---|---|---|---|---|\n")
_WORKERS = ("## Workers\n| name | host | harness | joined | last heard | class | items | nudges today |\n"
            "|---|---|---|---|---|---|---|---|\n")


def _steward_files(now: float) -> dict[str, str]:
    """The steward's files, each by its path in the steward's directory, in steward/CLAUDE.md's forms: its text, which
    carries its version line, 3, the text with S1 (C8.11; version 2 brings no records, so no steward that keeps one
    stands at it); its topic; a STATUS of now; steward-state.json at text_version 3, its topic begun now
    (`topic_since`); a ledger whose one question, the one its last response ends with, is John's to answer, with the
    Workers table after the Questions table that the gateway's reader requires;
    that question's record, `questions/dev-1.json` (C8.11; C4.6's "A record."), opened now, so that it is its topic's,
    its line the pane's own, with a consequence for each option, A recommended, dev-pin the item it blocks and no
    default, as the fixture steward makes the record of each question it asks (`fixture_steward.record`); two
    decisions, a worker's and the steward's own default, neither of them dev-1's, both stamped now, the topic's first
    second, so that they stay the topic's own (a line stamped before `topic_since` is another topic's, C8.5) and the
    steward's detail still serves them; and its digest, a heading and three lines of Markdown."""
    stamp = fixture_steward._stamp(now)
    hhmm = time.strftime("%H:%MZ", time.gmtime(now))
    purpose = "Keep the fixture fleet's pins agreed"
    record = fixture_steward.record(fixture_steward.Q_ID, stamp, f"conductor-{STEWARD}")
    return {
        "CLAUDE.md": "# The development fleet's steward\n\nText version: 3\n",
        "TOPIC.md": (f"# +dev-fleet\nSteward: conductor-{STEWARD} on hera. Question prefix: dev. Discord prefix: "
                     f"{STEWARD}:\n\n## Purpose\n{purpose} (John, in this pane, {stamp})\n\n## Purpose history\n\n"
                     "## Members\n| name | host | harness |\n|---|---|---|\n| dev-worker | hera | claude |\n"),
        "STATUS": f"{stamp} tick=15 open=1 active=0 waiting-john=1 last-post={stamp} doorbell=ok\n",
        "steward-state.json": json.dumps({"next_q": 2, "text_version": 3, "topic_since": stamp}) + "\n",
        "questions/dev-1.json": json.dumps(record) + "\n",
        "LEDGER.md": (
            f"# +dev-fleet ledger (conductor-{STEWARD} on hera)\nPurpose: {purpose}\n"
            f'Goal: "{purpose}" (John, in this pane, {stamp})\n\n'
            f"{_ITEMS}"
            f"| dev-pin | dev-worker | pin the fixture fleet's nixpkgs | hera:fixture/flake.lock | - | waiting-john | "
            f"{hhmm} | {hhmm} | John, dev-1 | - |\n"
            f"{_QUESTIONS}"
            f"| dev-1 | dev-worker | no | {hhmm} | john | - | pin the fixture fleet's nixpkgs | - |\n"
            f"{_WORKERS}"
            f"| dev-worker | hera | claude | {hhmm} | {hhmm} | waiting on John | dev-pin | 0 |\n"
            f"## Watch\n- {stamp}: dev-pin waits on John's answer to dev-1\n"),
        "DECISIONS.md": (
            f"D-1 {stamp} - - adopt the fixture fleet's lock file | by: dev-worker, asserted | post: - | mail: -\n"
            f"D-2 {stamp} - - keep the pins weekly | by: steward default | post: - | mail: -\n"),
        "DIGEST.md": ("# +dev-fleet digest\n\n"
                      "- **dev-pin** waits on John's answer to dev-1: pin 24.11, or follow unstable.\n"
                      "- D-1: dev-worker adopted the fixture fleet's lock file.\n"
                      "- D-2: the pins are kept weekly, by the steward's default.\n"),
    }


def _quiet_steward_files(now: float) -> dict[str, str]:
    """The quiet steward's files, in the same forms: a topic nobody posts on, with one member; a STATUS of three hours
    before, more than two of its ticks old, so that it reads stale, its doorbell missing; steward-state.json at
    text_version 1 that has held `paused` for an hour (C8.5's S4); a ledger whose three tables have no row; and no
    decision."""
    stamp = fixture_steward._stamp(now - 3 * 3600)
    purpose = "A topic nobody posts on"
    return {
        "CLAUDE.md": "# The development fleet's quiet steward\n\nText version: 1\n",
        "TOPIC.md": (f"# +dev-quiet\nSteward: conductor-{QUIET} on hera. Question prefix: quiet. Discord prefix: "
                     f"{QUIET}:\n\n## Purpose\n{purpose} (John, in this pane, {stamp})\n\n## Purpose history\n\n"
                     "## Members\n| name | host | harness |\n|---|---|---|\n| dev-idle | hera | claude |\n"),
        "STATUS": f"{stamp} tick=15 open=0 active=0 waiting-john=0 last-post={stamp} doorbell=missing\n",
        "steward-state.json": json.dumps({"next_q": 1, "text_version": 1,
                                          "paused": fixture_steward._stamp(now - 3600)}) + "\n",
        "LEDGER.md": (f"# +dev-quiet ledger (conductor-{QUIET} on hera)\nPurpose: {purpose}\n"
                      f'Goal: "{purpose}" (John, in this pane, {stamp})\n\n{_ITEMS}{_QUESTIONS}{_WORKERS}'),
        "DECISIONS.md": "",
    }
