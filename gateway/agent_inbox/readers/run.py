"""The subprocess runner (design §12.2; SEC-11): the one way the gateway calls a program and reads the JSON it prints.
What the program says is logged only as its length and SHA-256, and of the command line only `argv[0]` is logged."""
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


async def run_json(argv: list[str], *, stdin: str | None = None, timeout: float,
                   env: dict[str, str] | None = None, stderr: list[str] | None = None) -> RunResult:
    """Run `argv` and wait at most `timeout` seconds for it to exit, feeding it `stdin` (an empty one when None).
    `env` is added to the environment the gateway has. The child is killed when the wait ends before it does, whether
    by the timeout or by the caller's cancellation. A program that cannot be started or that times out is a result with
    no exit code; one that prints something that is not JSON is a result with no `data`. One that exits other than 0
    keeps the JSON it printed, as agent-deck prints its refusal of a send (the coordinator's ruling on Task 40, in 40d),
    so that each caller reads the exit code before the data.

    The program's stderr is dropped, but for a caller that gives `stderr`, a list to which it is appended, decoded,
    once the program has exited, or why the program could not be started: a call made at the terminal, which is told
    why it failed, as the development fleet's calls of the launcher are (`devfleet.fleet._launch`; the coordinator's
    ruling on Task 40d); none of the gateway's own calls gives one. Only `argv[0]`, the exit code and stdout's length
    and SHA-256 are logged: the rest of the command line can hold John's words, and stdout can hold anything a
    session said (SEC-11)."""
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
        return RunResult(None, None, 0, EMPTY_SHA256, False)
    try:
        stdout, said = await asyncio.wait_for(
            process.communicate(None if stdin is None else stdin.encode("utf-8")), timeout)
    except TimeoutError:
        log_event("run.timeout", argv0=argv[0])
        return RunResult(None, None, 0, EMPTY_SHA256, True)
    finally:
        if process.returncode is None:  # the wait ended before the child did: it goes with the call
            with contextlib.suppress(ProcessLookupError):
                process.kill()
            await process.wait()
    log_event("run.done", argv0=argv[0], code=process.returncode, stdout=stdout)  # the raw bytes: hashed once
    if stderr is not None:
        stderr.append((said or b"").decode("utf-8", "replace"))
    data = None
    with contextlib.suppress(ValueError, RecursionError):  # not JSON, or nested too deep to parse
        data = json.loads(stdout)
    return RunResult(process.returncode, data, len(stdout), hashlib.sha256(stdout).hexdigest(), False)
