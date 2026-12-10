"""A session's own record read forward from a place in it (the contracts' C8.17; CC-158): for the direct route's
reply, which was looked for in the record's tail and lost once the session had written more than a tail after
John's prompt (`executors.conductor`).

A send keeps where the record ended when it was made: which file, and its size. A read from that place gives the
whole lines that the file has gained since, FORWARD_MOST bytes of them at the most, and the place after the last
of them, where the next read begins (`Chunk`): a line that no line feed ends yet is left for that read. So each
poll reads only what was written since the last, however long the session's turn.

The file is the one that the reader of the session's question reads: a Pi session's by the reader's own choice
(`readers.pinative.PiNative.record_file`: its directory's newest file, or the one that its Pi holds open), a
Claude session's the transcript that its listing names (`readers.claudenative`). It is opened as that reader
opens it, without following a link and held to the file that was listed. A place is in one file: where the
session's record is another file than the place names, Pi's `/new` or a transcript left for another, or the file
is shorter than the place, there is no chunk, and whoever asked reads the record's tail as before.

A session of another host is read by its host's one command, the reader's (`readers.pinative.REMOTE_SCRIPT`),
which is given the place as `<session id>:+<from>` and answers with the lines from there on, where they end and
the file's name and size (`remote_chunk`). The script goes with every command, so the far side is never an older
one; an answer in any other form is no chunk all the same."""
import asyncio
import os
import stat
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from agent_inbox.logrule import log_event
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.catalog import REMOTE_TIMEOUT_S, Session
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.scanstate import HERA

if TYPE_CHECKING:
    from agent_inbox.context import Context

FORWARD_MOST = 4 * 1024 * 1024  # the most bytes that one read takes of a record: REMOTE_SCRIPT holds the same number


@dataclass(frozen=True)
class Chunk:
    """What one read gave: `file`, what names the file that was read, on hera its device and inode and on another
    host its name; `size`, the file's size at the read; `start`, the place read from; `next`, the place after
    the last whole line read, where the next read begins; and `lines`, the whole lines between the two, blank
    ones left out: bytes of a file of hera's, text of another host's."""
    file: str
    size: int
    start: int
    next: int
    lines: list


def place(chunk: Chunk) -> dict:
    """The place after `chunk`, as a send's baseline keeps it: `{"file", "at"}`."""
    return {"file": chunk.file, "at": chunk.next}


def read_file(path: Path, listed: os.stat_result, at: int | None) -> Chunk | None:
    """The chunk of the file at `path`, which `listed` is the status of, from the place `at` on; from its end,
    with no line, where `at` is None. None where the file cannot be opened, is not the regular file of this
    user's that was listed, or is shorter than `at`. A chunk of FORWARD_MOST bytes that holds no line's end is
    passed over whole: a line that long is none that is read."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    except OSError:
        return None
    try:
        opened = os.fstat(fd)
        same = (stat.S_ISREG(opened.st_mode) and opened.st_uid == os.getuid()
                and (opened.st_dev, opened.st_ino) == (listed.st_dev, listed.st_ino))
        file = os.fdopen(fd, "rb") if same else None
    except BaseException as error:
        os.close(fd)
        if isinstance(error, OSError):
            return None
        raise
    if file is None:
        os.close(fd)
        return None
    try:
        with file:
            size = opened.st_size
            start = size if at is None else at
            if start > size:
                return None
            file.seek(start)
            data = file.read(min(size - start, FORWARD_MOST))
    except OSError:
        return None
    end = data.rfind(b"\n") + 1
    if end == 0 and len(data) >= FORWARD_MOST:
        end = len(data)
    lines = [line for line in data[:end].split(b"\n") if line.strip()]
    return Chunk(f"{opened.st_dev}:{opened.st_ino}", size, start, start + end, lines)


def remote_chunk(result: RunResult, session_id: str, at: int | None) -> Chunk | None:
    """The chunk that another host's command printed of the session `session_id`, asked from the place `at`
    (`readers.pinative.REMOTE_SCRIPT`): its part `{"file", "state": "from", "size", "next", "lines"}`. None
    for a command that failed, and for a part in any other form or whose numbers do not hold together."""
    data = result.data if result.code == 0 and not result.timed_out and isinstance(result.data, dict) else None
    part = None if data is None else data.get(session_id)
    if not isinstance(part, dict) or part.get("state") != "from":
        return None
    name, lines = pinative._strings(part.get("file")), pinative._strings(part.get("lines"))
    size, upto = part.get("size"), part.get("next")
    if name is None or len(name) != 1 or lines is None or type(size) is not int or type(upto) is not int:
        return None
    start = upto if at is None else at
    if not 0 <= start <= upto <= size:
        return None
    return Chunk(name[0], size, start, upto, lines)


async def read(ctx: "Context", session: Session, cursor: dict | None) -> Chunk | None:
    """The chunk of the record of `session` from the place `cursor`, `{"file", "at"}`, on; with None, where the
    record ends now, with no line. None where it cannot be had: no reader, a session of a tool whose record the
    gateway does not read, no file, a file that is not the place's, a read or a command that failed."""
    reader = ctx.pinative
    at = None if cursor is None else cursor.get("at")
    if reader is None or session.tool not in pinative.TOOLS or not (at is None or (type(at) is int and at >= 0)):
        return None
    try:
        if session.host == HERA:
            found = await _file(reader, session)
            chunk = None if isinstance(found, pinative.Reading) else await asyncio.to_thread(read_file, *found, at)
        else:
            chunk = await _far(ctx, reader, session, at)
    except Exception as error:
        log_event("forward.read_failed", session=session.id, error=type(error).__name__.lower())
        return None
    if chunk is None or (cursor is not None and chunk.file != cursor.get("file")):
        return None
    return chunk


async def _file(reader: object, session: Session) -> "tuple[Path, os.stat_result] | pinative.Reading":
    """The file of a session of this host's record, with its status as listed, as the reader of its question
    chooses it; or the `unknown` reading that says why there is none."""
    if session.tool == "claude":
        return await asyncio.to_thread(claudenative._resolved, session.transcript_path, reader.claude_roots,
                                       session.claude_session_id)
    chosen = getattr(reader, "record_file", None)
    if callable(chosen):
        return await chosen(session)
    return await asyncio.to_thread(pinative.newest_file, reader.roots, session.id)


async def _far(ctx: "Context", reader: object, session: Session, at: int | None) -> Chunk | None:
    """`read` for a session of another host: by the reader's one command there, named as the reader names the
    session, a Pi session with its tmux name where the reader looks for the record that its Pi holds open."""
    destination = None if ctx.catalog is None else ctx.catalog.destination(session.host)
    if destination is None:
        return None
    if session.tool == "claude":
        locator = claudenative.remote_locator(session.transcript_path, session.claude_session_id)
        if isinstance(locator, pinative.Reading):
            return None
        argv = pinative.remote_argv(destination, {}, {session.id: (None, locator)}, froms={session.id: at})
    else:
        looked = {session.id: pinative.tmux_word(session)} if getattr(reader, "held", None) is not None else None
        argv = pinative.remote_argv(destination, {session.id: None}, None, looked, froms={session.id: at})
    if argv is None:
        return None
    result = await ctx.run(argv, stdin=pinative.REMOTE_SCRIPT, timeout=REMOTE_TIMEOUT_S,
                           max_stdout=pinative.REMOTE_OUTPUT_MOST)
    return await asyncio.to_thread(remote_chunk, result, session.id, at)
