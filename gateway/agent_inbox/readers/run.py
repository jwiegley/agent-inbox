"""The subprocess runner (design §12.2; SEC-11): the one way the gateway calls a program and reads what it prints, the
JSON of agent-deck and the launcher (`run_json`) or the text of agent-mail (`run_text`).

**The log** (CC-267). A command that ends with code 0 writes no line: such lines were 99% of the log, which so held
two days. One that ends with another code (`run.done`), times out (`run.timeout`), cannot be started
(`run.unstarted`) or prints too much (`run.too_large`) is logged at once, each time. Its line names `argv[0]` alone
of the command line, and holds what the program printed by its length and SHA-256. And one line an hour counts the
commands that were run, however each ended (`run.hour`, `log_counts`)."""
import asyncio
import contextlib
import hashlib
import json
import os
import time
from collections import Counter
from dataclasses import dataclass

from agent_inbox.logrule import log_event, safe_value

EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()

_ran: Counter[str] = Counter()  # the commands that this process ran in `_ran_in` and has not logged, by program
_ran_in = 0  # the hour they were run in, in hours of the clock


def log_counts() -> None:
    """Log how many commands were run since the last such line, `ran`, and how many of each program, `ran.<name>`;
    where none was, nothing. The gateway's stop calls it too, for the hour that it cuts short."""
    if _ran:
        log_event("run.hour", ran=_ran.total(), **{f"ran.{name}": _ran[name] for name in sorted(_ran)})
        _ran.clear()


def _count(argv0: str) -> None:
    """Count one command under its program's file name, `other` for a name that the log may not hold as it stands,
    and log the counts of an hour that has ended first: commands run many a minute, so the hour needs no timer."""
    global _ran_in
    hour = int(time.time() // 3600)
    if hour != _ran_in:
        log_counts()
        _ran_in = hour
    name = os.path.basename(argv0)
    _ran[name if safe_value(name) else "other"] += 1


@dataclass(frozen=True)
class RunResult:
    code: int | None  # the exit code; None for a call that timed out or whose program could not be started
    data: object | None  # stdout parsed as JSON when the program exited, whatever its code, and printed JSON; else None
    stdout_len: int  # in bytes
    stdout_sha256: str
    timed_out: bool


@dataclass(frozen=True)
class TextResult:
    code: int | None  # the exit code; None for a call that timed out or whose program could not be started
    text: str | None  # stdout as UTF-8 text when the program exited, whatever its code; None when it is not UTF-8
    timed_out: bool


def _close_pipes(process: asyncio.subprocess.Process) -> None:
    """Close the pipes of a child that was killed before it ended its output. The kill reaches the child alone: a
    process that it started may hold the other end of its stdout open long after, so that the pipe never reads its
    end, and the child's transport would stay open until the collector found it, a ResourceWarning then, in whatever
    happens to be running, and a descriptor held meanwhile. asyncio gives a Process no close of its own, so the
    transport it keeps is closed here, where there is one."""
    transport = getattr(process, "_transport", None)
    if transport is not None:
        transport.close()


class _TooLarge(Exception):
    """The program printed more than its caller's bound."""


async def _bounded(process: asyncio.subprocess.Process, fed: bytes | None, most: int) -> tuple[bytes, bytes | None]:
    """What `process` printed, at most `most` bytes of it, and what it said on stderr where that is piped, once it
    has ended, as `communicate` gives them: `fed` is written to its stdin, which is then closed, while its output
    is read, so that neither side waits on the other. One byte more than `most` is a _TooLarge, raised at once
    with whatever else was under way cancelled; the caller kills the child."""
    async def feed() -> None:
        if process.stdin is None:
            return
        with contextlib.suppress(BrokenPipeError, ConnectionResetError):  # a program that reads none of it
            if fed:
                process.stdin.write(fed)
                await process.stdin.drain()
        with contextlib.suppress(BrokenPipeError, ConnectionResetError):
            process.stdin.close()
            await process.stdin.wait_closed()

    async def printed() -> bytes:
        parts, taken = [], 0
        while chunk := await process.stdout.read(65536):
            taken += len(chunk)
            if taken > most:
                raise _TooLarge
            parts.append(chunk)
        return b"".join(parts)

    async def said() -> bytes | None:
        return None if process.stderr is None else await process.stderr.read()

    try:
        async with asyncio.TaskGroup() as group:
            feeding, reading, saying = (group.create_task(work) for work in (feed(), printed(), said()))
    except* _TooLarge:
        raise _TooLarge from None
    del feeding
    await process.wait()
    return reading.result(), saying.result()


async def _run(argv: list[str], *, stdin: str | None, timeout: float, env: dict[str, str] | None,
               stderr: list[str] | None, max_stdout: int | None = None,
               quiet: bool = False) -> tuple[int | None, bytes, bool]:
    """Run `argv` as `run_json` says, for it and for `run_text`: the exit code, what the program printed and whether the
    wait timed out. A program that could not be started or that timed out has no exit code and printed nothing, and
    neither has one that printed more than `max_stdout` bytes, where the caller gives that bound. This is where the
    child is started, waited for and killed, where `stderr` is filled, and where the call is counted and, where it
    failed, logged; a bounded call's output, which may be large, is hashed for the log off the event loop. A `quiet`
    call is neither counted nor logged, however it ends (`run_text`)."""
    if not quiet:
        _count(argv[0])
    try:
        process = await asyncio.create_subprocess_exec(
            *argv, stdin=asyncio.subprocess.DEVNULL if stdin is None else asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL if stderr is None else asyncio.subprocess.PIPE,
            env=None if env is None else {**os.environ, **env})
    except OSError as error:  # no such program, not executable, no process to spare
        if not quiet:
            log_event("run.unstarted", argv0=argv[0], error=type(error).__name__.lower())
        if stderr is not None:
            stderr.append(f"{argv[0]} could not be started: {type(error).__name__}")
        return None, b"", False
    fed = None if stdin is None else stdin.encode("utf-8")
    try:
        stdout, said = await asyncio.wait_for(
            process.communicate(fed) if max_stdout is None else _bounded(process, fed, max_stdout), timeout)
    except TimeoutError:
        if not quiet:
            log_event("run.timeout", argv0=argv[0])
        return None, b"", True
    except _TooLarge:
        log_event("run.too_large", argv0=argv[0], limit=max_stdout)
        return None, b"", False
    finally:
        if process.returncode is None:  # the wait ended before the child did: it goes with the call
            with contextlib.suppress(ProcessLookupError):
                process.kill()
            await process.wait()
            _close_pipes(process)
    if quiet or process.returncode == 0:
        pass
    elif max_stdout is None:
        log_event("run.done", argv0=argv[0], code=process.returncode, stdout=stdout)  # the raw bytes: hashed once
    else:
        await asyncio.to_thread(log_event, "run.done", argv0=argv[0], code=process.returncode, stdout=stdout)
    if stderr is not None:
        stderr.append((said or b"").decode("utf-8", "replace"))
    return process.returncode, stdout, False


def _read(stdout: bytes) -> tuple[object | None, str]:
    """What `stdout` is as JSON, None for what is none or nested too deep to parse, and its SHA-256."""
    data = None
    with contextlib.suppress(ValueError, RecursionError):
        data = json.loads(stdout)
    return data, hashlib.sha256(stdout).hexdigest()


async def run_json(argv: list[str], *, stdin: str | None = None, timeout: float,
                   env: dict[str, str] | None = None, stderr: list[str] | None = None,
                   max_stdout: int | None = None) -> RunResult:
    """Run `argv` and wait at most `timeout` seconds for it to exit, feeding it `stdin` (an empty one when None). `env`
    is added to the environment the gateway has. The child is killed when the wait ends before it does, whether by the
    timeout or by the caller's cancellation, and its pipes are closed with it (`_close_pipes`). A program that cannot be
    started or that times out is a result with no exit code; one that prints something that is not JSON is a result with
    no `data`. One that exits other than 0 keeps the JSON it printed, as agent-deck prints its refusal of a send (the
    coordinator's ruling on Task 40, in 40d), so that each caller reads the exit code before the data.

    The program's stderr is dropped, but for a caller that gives `stderr`, a list to which it is appended, decoded,
    once the program has exited, or why the program could not be started: a call made at the terminal, which is told
    why it failed, as the development fleet's calls of the launcher are (`devfleet.fleet._launch`; the coordinator's
    ruling on Task 40d); none of the gateway's own calls gives one. Only `argv[0]`, the exit code and stdout's length
    and SHA-256 are logged, and those only of a call that failed (the module's own words): the rest of the command
    line can hold John's words, and stdout can hold anything a session said (SEC-11).

    `max_stdout` bounds the bytes that are taken of what the program prints, for a caller whose program reads what
    the gateway does not control, another host's files: a program that prints one byte more is killed at once, and
    the call is a result with no exit code, logged as `run.too_large` with the bound. Such a call's output may be
    megabytes, so it is hashed and parsed in a thread, off the event loop. With no bound everything is taken, as
    agent-deck's and the launcher's few kilobytes are."""
    code, stdout, timed_out = await _run(argv, stdin=stdin, timeout=timeout, env=env, stderr=stderr,
                                         max_stdout=max_stdout)
    if code is None:
        return RunResult(None, None, 0, EMPTY_SHA256, timed_out)
    data, digest = _read(stdout) if max_stdout is None else await asyncio.to_thread(_read, stdout)
    return RunResult(code, data, len(stdout), digest, False)


async def run_text(argv: list[str], *, timeout: float, env: dict[str, str] | None = None,
                   quiet: bool = False) -> TextResult:
    """Run `argv` as `run_json` does, with an empty stdin and its stderr dropped, and give what it printed as text: the
    program's stdout decoded as UTF-8, as it was printed and whatever the exit code, since agent-mail's `doctor` exits
    1 with its report (C3.7), so that each caller reads the exit code before the text. A program that cannot be started
    or that times out is a result with no exit code and no text; one that printed bytes that are not UTF-8 has its exit
    code and no text. It logs what `run_json` logs, of a call that failed `argv[0]`, the exit code and stdout's length
    and SHA-256, and nothing of the text, which can hold anything a session wrote (SEC-11). A `quiet` call logs
    nothing, however it ends, and is not counted: it is one of many alike, a round's own, as the three commands of
    the look at this host's Pi processes are, six a minute each (`readers.piheld`), and its caller says in the log
    what failed, once, where that matters."""
    code, stdout, timed_out = await _run(argv, stdin=None, timeout=timeout, env=env, stderr=None, quiet=quiet)
    if code is None:
        return TextResult(None, None, timed_out)
    try:
        return TextResult(code, stdout.decode("utf-8"), False)
    except UnicodeDecodeError:
        return TextResult(code, None, False)
