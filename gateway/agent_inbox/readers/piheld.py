"""The record that a Pi session's own process holds open (the contracts' C8.13; CC-134; the coordinator's ruling
of 2026-12-04): where a session of this host keeps its record when that is not where Pi's directory for the
session's id holds it.

A Pi that a recovery harness starts keeps its session file where the harness says, and the directory that
agent-deck's id names then holds no file, or an old copy that nothing writes any more. The reader read that copy
as the session's record: 24 boxes of pi-ask-user's in one day stood in one session with nothing in the Inbox, and
Health said nothing, since the copy read well. But Pi itself says where its record is: a Pi process holds its
session file open for as long as it runs (its session history's own descriptor). So the record of a session is
the file that the session's Pi holds open, and Pi's directory is right only while it holds that file.

**The look** (`look`) is three commands of this host, each a fixed argv with no shell, that send no key and read
no pane's text:

1. tmux, once for every session of one tmux server, so once for the default server and once for each other
   server that a session's row names by its socket (`Session.tmux_socket`; CC-182): the name of each tmux session
   and the pid of the active pane of its current window (`panes_argv`), the pane that the gateway's own answer is
   aimed at (`executors.native.target_of`). A session is looked for on its own server alone; one whose name gives
   not exactly one such pane there has no reading by this way, and a server that does not answer takes no other
   server's readings.
2. `ps`, once: each process's pid, its parent's and its program's name (`ps_argv`): never an argument list, and
   nothing of an environment. The session's Pi is the process named exactly PI_PROGRAM in the tree of the pane's
   process, that process itself among them, with no process of that name above it there: a Pi that a tool of
   that Pi's started, a sub-agent's, is under it and is not counted. EXACTLY ONE such process, or the session has
   no reading by this way.
3. `lsof`, once for all those processes: the names of the files that each holds open (`lsof_argv`). What counts
   are the names that end `.jsonl` under a numbered descriptor.

`agent-deck`'s `command` of a session is never read (SEC-11), and neither is any word of a process but its
program's name. The names of the files are compared and opened here, and are never logged.

**Which file is the record** (`HeldRecords.find`), for a session that the look gave a Pi process of:

| The Pi process holds open | Pi's directory for the session | The record |
|---|---|---|
| the directory's newest file, among whatever else | that file | that file, as ever: nothing changes |
| no `.jsonl` at all | a file, or none | the directory's, as ever |
| one `.jsonl`, another than the directory's | a file, or none | the file held open |
| several, none of them the directory's | a file, or none | none: `unknown`, `held-several` |

and where the session has no reading by this way, the look failed or gave no one Pi process: the directory's, as
ever. So it is where a name that `lsof` printed is no file that can be found again, one deleted since, or one
whose name `lsof` did not print as it is: such a look says nothing sure of the session. The file held open is
read only where it is a regular file of this user's, no symbolic link, whose first line is Pi's header, opened
without following a link and held to the file that was listed; anything else is `unknown` with its cause
(`held-link`, `held-not-regular`, `held-not-owned`, `held-no-header`, `held-changed`, `held-unreadable`). A
directory that proves nothing at all, a symbolic link or not this user's, is `unknown` as it was, whatever a
process holds.

**A copy that was contradicted is not read again.** Once a session's Pi held open another file than the
directory's newest, that file of the directory is known to be no record of the session's. A later look that says
nothing of the session, or that shows a Pi with no file open, does not send the reader back to it: the reading
is `unknown`, `held-unseen`, which opens nothing and closes nothing, until a Pi holds that file open again or
the directory's newest file is another. Without this one failed command would close the item of a standing box
on the old copy's word and open it again ten seconds later.

Every `held-` cause is Health's `record_elsewhere` (C10.1): the session's Pi keeps a record that the gateway
cannot take, a question of it may stand unseen, and the list says so. The log has one line a change, with the
session's id and a code and never a path (`pinative.held`): `elsewhere` when the file held open becomes the
record, the cause of a refusal, and `standard` when the directory's file is the record again. The look's three
commands are run quietly, the runner logging nothing of them, since they are run every round; the log has a line
when one of them begins to fail, with which (`pinative.held_failed`: `tmux`, `ps`, `lsof`, or the error's name),
and one when they all run again (`pinative.held_back`), and none a round.

The gateway's own answer reads the same file by the same choice, after a look of its own at each read
(`readers.pinative.PiNative.record_now`), and is told which Pi process and which file it was (`source`), so that
a Pi that was restarted between two reads of one answer is seen and no key follows.

**A session of another host** (CC-141) is looked at by the host's own one command, the reader's
(`readers.pinative.REMOTE_SCRIPT`), which is asked for the look with the session's tmux name and does there what
`look` and `find` do here: tmux and `ps` once for all its sessions, then the names of the files that each
session's one Pi holds open, by `/proc/<pid>/fd` where the host has one and by `lsof` where it has not; and it
sends the chosen file's tail, the directory's or the one held open, with what the look found (`look`), the Pi's
pid and, beside a file held open, the name of the directory's newest. The header is judged here, as a round
judges it. What is kept here of such a session is the copy that was contradicted, by its name (`HeldRecords.far`),
so that a later round whose look says nothing does not read it again; the causes, Health's word and the log's
lines are those of a session of this host.
"""
import os
import stat
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import TYPE_CHECKING

from agent_inbox.ids import TMUX_NAME
from agent_inbox.launch import development_env
from agent_inbox.logrule import log_event
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.pinative import Reading, unknown

if TYPE_CHECKING:  # the context's own module needs nothing of this one
    from agent_inbox.context import Context

PI_PROGRAM = "pi"  # the name of Pi's process, as it titles itself
# The system's own on macOS, where the gateway's PATH under launchd need not hold them; found by name elsewhere.
PS = "/bin/ps" if sys.platform == "darwin" else "ps"
LSOF = "/usr/sbin/lsof" if sys.platform == "darwin" else "lsof"
# One row a pane: the session's name, whether its window is the session's current one and it the window's active
# pane, and the pid of the pane's process. Tabs part them; a name of TMUX_NAME's form holds none.
PANES = "#{session_name}\t#{window_active}#{pane_active}\t#{pane_pid}"
LOOK_TIMEOUT_S = 10.0  # each of the look's commands
PIDS_MOST = 64  # the processes that one `lsof` is asked about; a session past them has no reading by this way
RECORD_END = ".jsonl"
HELD = pinative.HELD  # what every cause of this module's begins with (`readers.pinative.unread_cause`)
ELSEWHERE, STANDARD = "elsewhere", "standard"  # the log's codes of a record that is read


def panes_argv(socket: str | None = None) -> list[str]:
    """The one tmux command of the look, of the default server or of the one whose socket is named `socket`
    (CC-182), made by the gateway's one maker of tmux commands (`executors.native.tmux_argv`). It names no
    session and sends no key."""
    from agent_inbox.executors import native  # which imports this module's reader
    return native.tmux_argv(socket, "list-panes", "-a", "-F", PANES)


def ps_argv() -> list[str]:
    """The one `ps` of the look: every process's pid, its parent's and its program's name, and no argument."""
    return [PS, "-A", "-o", "pid=,ppid=,comm="]


def lsof_argv(pids: Sequence[str]) -> list[str]:
    """The one `lsof` of the look: the descriptors and the names of the files that the processes `pids` hold
    open, a field a line. A pid that is no number is a ValueError."""
    if not pids or not all(pid.isascii() and pid.isdigit() for pid in pids):
        raise ValueError("no process that the look asks about")
    return [LSOF, "-a", "-p", ",".join(pids), "-Ffn"]


def pane_pids(text: str) -> dict[str, str]:
    """By tmux session's name: the pid of the active pane of its current window, for each session that `text`,
    what `panes_argv` printed, gives exactly one such pane with a pid."""
    found: dict[str, list[str]] = {}
    for line in text.split("\n"):
        parts = line.rsplit("\t", 2)
        if len(parts) == 3 and parts[1] == "11":
            found.setdefault(parts[0], []).append(parts[2])
    return {name: pids[0] for name, pids in found.items()
            if len(pids) == 1 and pids[0].isascii() and pids[0].isdigit()}


def processes(text: str) -> dict[str, tuple[str, str]]:
    """By pid: its parent's pid and its program's name, the last part of what `ps` names it by, for each line of
    `text`, what `ps_argv` printed, that is in its form."""
    found = {}
    for line in text.split("\n"):
        parts = line.split(None, 2)
        if len(parts) == 3 and parts[0].isdigit() and parts[1].isdigit():
            found[parts[0]] = (parts[1], parts[2].strip().rsplit("/", 1)[-1])
    return found


def pi_under(procs: dict[str, tuple[str, str]], pane_pid: str, program: str = PI_PROGRAM) -> str | None:
    """The pid of the one Pi process of the pane whose own process is `pane_pid`: the one named PI_PROGRAM in
    that process's tree, itself among them, that has none of that name above it there. None where there is none,
    and where there are two. `program` names another program's process to find so, as the Codex reader's does
    (`readers.codexnative`)."""
    children: dict[str, list[str]] = {}
    for pid, (parent, _) in procs.items():
        children.setdefault(parent, []).append(pid)
    found, seen, left = [], set(), [pane_pid] if pane_pid in procs else []
    while left:
        pid = left.pop()
        if pid in seen:
            continue
        seen.add(pid)
        if procs[pid][1] == program:
            found.append(pid)  # and nothing under it is looked at: what a Pi starts is that Pi's own
        else:
            left.extend(children.get(pid, ()))
    return found[0] if len(found) == 1 else None


def held_by(text: str) -> dict[str, tuple[str, ...]]:
    """By pid, for each process that `text`, what `lsof_argv` printed, tells of: the names that end RECORD_END
    of the files that it holds open under a numbered descriptor, each once, sorted; none for a process that
    holds no such file."""
    found: dict[str, set[str]] = {}
    pid = descriptor = None
    for line in text.split("\n"):
        kind, value = line[:1], line[1:]
        if kind == "p":
            pid, descriptor = value, None
            found.setdefault(pid, set())
        elif kind == "f":
            descriptor = value
        elif kind == "n" and pid is not None and descriptor is not None and descriptor.isdigit() \
                and value.endswith(RECORD_END):
            found[pid].add(value)
    return {pid: tuple(sorted(names)) for pid, names in found.items()}


async def look(ctx: "Context", sessions: Sequence[Session], program: str = PI_PROGRAM
               ) -> tuple[dict[str, tuple[str, tuple[str, ...]]], str | None] | None:
    """The look (the module's docstring) at `sessions`, Pi sessions of this host: by session id, the pid of the
    session's one Pi process and the names of the `.jsonl` files that it holds open, for each session that has a
    reading by this way; and which command failed, `tmux`, `ps` or `lsof`, or the name of the error that it
    raised, None where each command that was run gave its answer. A session with a tmux name out of its form,
    with no one active pane, with no one Pi process, or that a command failed for has no reading, and that is
    no failure but the last. No command is run where no session can have a reading: None then, which says
    nothing of the commands either. It raises nothing, and logs nothing: its commands are quiet ones
    (`readers.run.run_text`), and `HeldRecords.look` says what failed. With `program`, the sessions are another
    program's and the process looked for is the one of that name (`pi_under`)."""
    wanted = {session.id: (session.tmux_socket, session.tmux_session) for session in sessions
              if isinstance(session.tmux_session, str) and TMUX_NAME.fullmatch(session.tmux_session)}
    cfg = ctx.cfg
    if not wanted or (cfg.tmux_tmpdir is not None and not cfg.tmux_tmpdir.is_dir()):
        return None  # nothing to look at; or development with no fleet, where tmux would dial the live server
    try:
        # One list of panes for each tmux server that a session is on (CC-182), the default one first: a session
        # is looked for on its own server alone, by that server's socket and its name there
        by_name: dict[tuple[str | None, str], str] = {}
        failed = None
        for socket in sorted({socket for socket, _ in wanted.values()}, key=lambda one: (one is not None, one or "")):
            panes = await _said(ctx, panes_argv(socket), development_env(cfg))
            if panes is None:
                failed = "tmux"  # that server's sessions have no reading; the others' are read all the same
                continue
            by_name.update({(socket, name): pid for name, pid in pane_pids(panes).items()})
        if not any(where in by_name for where in wanted.values()):
            return {}, failed
        listed = await _said(ctx, ps_argv(), None)
        if listed is None:
            return {}, "ps"
        procs = processes(listed)
        pids = {}
        for session_id, where in wanted.items():
            pid = pi_under(procs, by_name[where], program) if where in by_name else None
            if pid is not None and len(pids) < PIDS_MOST:
                pids[session_id] = pid
        if not pids:
            return {}, failed
        # lsof exits 1 where one process of several has ended since, and tells of the others all the same
        opened = await _said(ctx, lsof_argv(list(pids.values())), None, codes=(0, 1))
        if opened is None:
            return {}, "lsof"
        held = held_by(opened)
        return {session_id: (pid, held[pid]) for session_id, pid in pids.items() if pid in held}, failed
    except Exception as error:  # a runner that refuses the program, a reply out of its form: no reading
        return {}, type(error).__name__.lower()


async def _said(ctx: "Context", argv: list[str], env: dict[str, str] | None,
                codes: tuple[int, ...] = (0,)) -> str | None:
    result = await ctx.run_text(argv, timeout=LOOK_TIMEOUT_S, env=env, quiet=True)
    return result.text if result.code in codes and not result.timed_out else None


def _listed(name: str) -> os.stat_result | None:
    """The status of the file named `name` itself, a link not followed; None where it cannot be had."""
    try:
        return os.lstat(name)
    except (OSError, ValueError):
        return None


def _taken(name: str, listed: os.stat_result) -> tuple[Path, os.stat_result] | Reading:
    """The file named `name` that a Pi process holds open, with its status `listed`, where it may be read as a
    session's record (the module's docstring); or the `unknown` reading that says why not."""
    if stat.S_ISLNK(listed.st_mode):
        return unknown(HELD + "link")
    if not stat.S_ISREG(listed.st_mode):
        return unknown(HELD + "not-regular")
    if listed.st_uid != os.getuid():
        return unknown(HELD + "not-owned")
    # As the reader opens the file that it reads (`readers.pinative.opened`): held to the one that was listed. Its
    # two causes are named here as a held file's, `held-unreadable` and `held-changed`.
    found = pinative.opened(Path(name), listed)
    if isinstance(found, Reading):
        return unknown(HELD + found.cause.removeprefix("file-"))
    try:
        with found[0] as file:
            head = file.readline(pinative.HEADER_MOST)
    except OSError:
        return unknown(HELD + "unreadable")
    return (Path(name), listed) if pinative._is_header(head) else unknown(HELD + "no-header")


class HeldRecords:
    """Where each Pi session of this host keeps its record, by what its own Pi process holds open (the module's
    docstring): `look` looks, `find` chooses the file, in place of `readers.pinative.newest_file`, and `source`
    says which process and file a choice was. One of these is the reader's (`readers.pinative.PiNative`), and
    the gateway's own answer reads through it."""

    def __init__(self) -> None:
        # By session id: its Pi process's pid and the names that process holds open, as the last look gave them
        self._looked: dict[str, tuple[str, tuple[str, ...]]] = {}
        # By session id: the identity, device and inode, of the file of its directory that a Pi was seen not to
        # hold while it held another: no record of the session's
        self._dead: dict[str, tuple[int, int]] = {}
        # By session id: the code of what `find` last chose for it, which the log has a line of at each change
        self._said: dict[str, str] = {}
        # By the id of a session of another host: the name of the file of its directory that its Pi was seen not
        # to hold there while it held another (`far`)
        self._far_dead: dict[str, str] = {}
        self._failed: str | None = None  # which command of the last look that ran one failed; None for none

    async def look(self, ctx: "Context", sessions: Sequence[Session]) -> None:
        """Look at `sessions` (`look`), and keep what the look says of each of them: nothing, for a session
        that it gave no reading of. The log has a line when a command of the look's begins to fail, or another
        does, and one when a look runs them all again; a look that ran no command says nothing of them."""
        looked = await look(ctx, sessions)
        found, failed = ({}, self._failed) if looked is None else looked
        if failed != self._failed:
            if failed is None:
                log_event("pinative.held_back")
            else:
                log_event("pinative.held_failed", code=failed)
            self._failed = failed
        for session in sessions:
            if session.id in found:
                self._looked[session.id] = found[session.id]
            else:
                self._looked.pop(session.id, None)

    def alive(self, session_id: str) -> bool | None:
        """Whether the last look found the one live Pi of the session's pane; None where it did not and a command of
        it failed, so that nothing is known."""
        return True if session_id in self._looked else None if self._failed is not None else False

    def find(self, roots: Sequence[Path], session_id: str) -> tuple[Path, os.stat_result] | Reading:
        """The file of the session's record with its status as listed, or the `unknown` reading that says why
        there is none: the choice of the module's docstring, by the last look."""
        standard = pinative.newest_file(roots, session_id)
        if isinstance(standard, Reading) and standard.cause not in ("no-directory", "no-file"):
            return self._say(session_id, STANDARD, standard)  # a directory that proves nothing: as ever
        own = None if isinstance(standard, Reading) else (standard[1].st_dev, standard[1].st_ino)
        names = self._looked.get(session_id, ("", ()))[1]
        held = [_listed(name) for name in names]
        if any(one is None for one in held):
            names, held = (), []  # a name that is no file to be found again: the look says nothing sure
        if own is not None and any((one.st_dev, one.st_ino) == own for one in held):
            self._dead.pop(session_id, None)
            return self._say(session_id, STANDARD, standard)
        if not names:
            if own is not None and self._dead.get(session_id) == own:
                return self._say(session_id, HELD + "unseen", unknown(HELD + "unseen"))
            return self._say(session_id, STANDARD, standard)
        if own is not None:
            self._dead[session_id] = own
        found = _taken(names[0], held[0]) if len(names) == 1 else unknown(HELD + "several")
        return self._say(session_id, found.cause if isinstance(found, Reading) else ELSEWHERE, found)

    def _say(self, session_id: str, code: str, found):
        """`found`, noted by its `code`, with the log's line where that is another than the last of the session;
        a session whose record has always been its directory's has no line."""
        before = self._said.get(session_id)
        if code != before and (code != STANDARD or before is not None):
            log_event("pinative.held", session=session_id, code=code)
        self._said[session_id] = code
        return found

    def held_source(self, session_id: str, found: tuple) -> tuple | None:
        """Positive process and file proof, even when the held file is the directory default."""
        pid, paths = self._looked.get(session_id, ("", ()))
        info = found[1]
        if pid and len(paths) == 1:
            opened = _listed(paths[0])
            if opened is not None and os.path.samestat(info, opened):
                return pid, info.st_dev, info.st_ino
        return None

    def source(self, session_id: str, found: object) -> tuple | None:
        """Which process and which file `found`, the last choice of `find`'s for the session, is, where it is
        the file that the session's Pi holds open and not its directory's: the process's pid, and the file's
        device and inode. None for the directory's file and for no file."""
        if self._said.get(session_id) != ELSEWHERE:
            return None
        return self._looked.get(session_id, ("",))[0], found[1].st_dev, found[1].st_ino

    def far(self, session_id: str, part: object, found: tuple) -> tuple:
        """`found`, what the reader makes of the `part` that another host's command printed of the session
        (`readers.pinative.remote_readings`: the file's name, its size and its reading), as the look that the
        part tells of has it (the module's docstring, REMOTE_SCRIPT):

        - `held`, the part is of the file that the session's Pi holds open: `found`, a header that is none
          its cause `held-no-header`; and the directory's newest file beside it, where it has one, is from
          then on no record of the session's;
        - `several`: `found`, which is `unknown`, `held-several`, and the file beside it likewise;
        - `dir`, the Pi holds its directory's own file: `found`, and nothing is held against that file any more;
        - `none`, `empty`, or a part that tells of no look: `found`, unless it is of the file that was
          contradicted, by its name: then `unknown`, `held-unseen`, with no file.

        The log has its line at each change, as for a session of this host."""
        look = part.get("look") if isinstance(part, dict) else None
        reading = found[2]
        if look in ("held", "several"):
            beside = pinative._strings(part.get("beside"))
            if beside is not None and len(beside) == 1:
                self._far_dead[session_id] = beside[0]
            if reading.state == "unknown":
                cause = HELD + "no-header" if reading.cause == "no-header" else reading.cause
                return self._say(session_id, cause, (None, None, unknown(cause)))
            return self._say(session_id, ELSEWHERE, found)
        if look == "dir":
            self._far_dead.pop(session_id, None)
        elif session_id in self._far_dead and isinstance(part, dict) \
                and pinative._strings(part.get("file")) == [self._far_dead[session_id]]:
            return self._say(session_id, HELD + "unseen", (None, None, unknown(HELD + "unseen")))
        return self._say(session_id, STANDARD, found)

    def far_source(self, session_id: str, part: object, *, require_held: bool = False) -> tuple | None:
        """Which process and which file a remote's `part` of the session is of, where the look says that it is
        the file that the session's Pi holds open there: the process's pid and the file's whole name. None for
        the directory's file, and for a part out of that form."""
        if not isinstance(part, dict) or part.get("look") not in (("held", "dir") if require_held else ("held",)):
            return None
        pid, name = part.get("pid"), pinative._strings(part.get("file"))
        if not isinstance(pid, str) or not pid.isascii() or not pid.isdigit() or name is None or len(name) != 1:
            return None
        return pid, name[0]

    def forget(self, named: set[str]) -> None:
        """Drop what is kept of every session that is not among `named`."""
        for kept in (self._looked, self._dead, self._said, self._far_dead):
            for gone in kept.keys() - named:
                del kept[gone]
