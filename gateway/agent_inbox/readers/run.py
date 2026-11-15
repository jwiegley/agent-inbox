"""The subprocess runner (design §12.2; SEC-11): the one way the gateway calls a program and reads what it prints, the
JSON of agent-deck and the launcher (`run_json`) or the text of agent-mail (`run_text`). What the program says is
logged only as its length and SHA-256, and of the command line only `argv[0]` is logged."""
import asyncio
import contextlib
import hashlib
import json
import os
from dataclasses import dataclass

from agent_inbox.logrule import log_event

EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()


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


async def _run(argv: list[str], *, stdin: str | None, timeout: float, env: dict[str, str] | None,
               stderr: list[str] | None) -> tuple[int | None, bytes, bool]:
    """Run `argv` as `run_json` says, for it and for `run_text`: the exit code, what the program printed and whether the
    wait timed out. A program that could not be started or that timed out has no exit code and printed nothing. This is
    where the child is started, waited for and killed, where `stderr` is filled, and where the call is logged."""
    try:
        process = await asyncio.create_subprocess_exec(
            *argv, stdin=asyncio.subprocess.DEVNULL if stdin is None else asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL if stderr is None else asyncio.subprocess.PIPE,
            env=None if env is None else {**os.environ, **env})
    except OSError as error:  # no such program, not executable, no process to spare
        log_event("run.unstarted", argv0=argv[0], error=type(error).__name__.lower())
        if stderr is not None:
            stderr.append(f"{argv[0]} could not be started: {type(error).__name__}")
        return None, b"", False
    try:
        stdout, said = await asyncio.wait_for(
            process.communicate(None if stdin is None else stdin.encode("utf-8")), timeout)
    except TimeoutError:
        log_event("run.timeout", argv0=argv[0])
        return None, b"", True
    finally:
        if process.returncode is None:  # the wait ended before the child did: it goes with the call
            with contextlib.suppress(ProcessLookupError):
                process.kill()
            await process.wait()
            _close_pipes(process)
    log_event("run.done", argv0=argv[0], code=process.returncode, stdout=stdout)  # the raw bytes: hashed once
    if stderr is not None:
        stderr.append((said or b"").decode("utf-8", "replace"))
    return process.returncode, stdout, False


async def run_json(argv: list[str], *, stdin: str | None = None, timeout: float,
                   env: dict[str, str] | None = None, stderr: list[str] | None = None) -> RunResult:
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
    and SHA-256 are logged: the rest of the command line can hold John's words, and stdout can hold anything a
    session said (SEC-11)."""
    code, stdout, timed_out = await _run(argv, stdin=stdin, timeout=timeout, env=env, stderr=stderr)
    if code is None:
        return RunResult(None, None, 0, EMPTY_SHA256, timed_out)
    data = None
    with contextlib.suppress(ValueError, RecursionError):  # not JSON, or nested too deep to parse
        data = json.loads(stdout)
    return RunResult(code, data, len(stdout), hashlib.sha256(stdout).hexdigest(), False)


async def run_text(argv: list[str], *, timeout: float, env: dict[str, str] | None = None) -> TextResult:
    """Run `argv` as `run_json` does, with an empty stdin and its stderr dropped, and give what it printed as text: the
    program's stdout decoded as UTF-8, as it was printed and whatever the exit code, since agent-mail's `doctor` exits
    1 with its report (C3.7), so that each caller reads the exit code before the text. A program that cannot be started
    or that times out is a result with no exit code and no text; one that printed bytes that are not UTF-8 has its exit
    code and no text. It logs what `run_json` logs, `argv[0]`, the exit code and stdout's length and SHA-256, and
    nothing of the text, which can hold anything a session wrote (SEC-11)."""
    code, stdout, timed_out = await _run(argv, stdin=None, timeout=timeout, env=env, stderr=None)
    if code is None:
        return TextResult(None, None, timed_out)
    try:
        return TextResult(code, stdout.decode("utf-8"), False)
    except UnicodeDecodeError:
        return TextResult(code, None, False)
