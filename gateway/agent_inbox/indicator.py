"""An indicator outside the page follows the Inbox's badge (CC-220; John's J242 of 2026-12-19: "I want you to flag
indicator 1 if there are outstanding unread items in the agent-inbox (i.e., if there would be a badge showing in my
browser), and then turn off the indicator once they are all answered").

The indicator is whatever gateway.toml's two commands drive, a light on his clock: `indicator_on` lights it and
`indicator_off` puts it out (`config.IndicatorConfig`). With neither key there is no `Indicator`, no loop, and
nothing is run. The gateway knows nothing else of the thing: it runs a command and reads its exit code.

**What is wanted.** Lit while a paired page's title and tab icon would carry a number, dark while they would carry
none: `lifecycle.inbox_badge` over the store's open items, above 0 or not. That function says what the number
counts and what it cannot know of a page.

**A loop of its own** (`run`), beside the engine's and never in it: a reading every STEP_S, and at most one command
under way, which that loop awaits. The engine's tick neither calls it nor waits on it, so a clock that answers
slowly, or not at all, costs the tick nothing. A step that fails is caught and the next one reads again: the loop
ends only at the stop, since a loop that ends before it ends the serving (`server._until_stop`).

**The rules**, each a constant below:

- **At the start** the first reading is sent at once, lit or dark: the gateway does not know what the indicator
  shows, and a stop may have left it either way.
- **A change must hold.** After the start, a reading that differs from what is wanted becomes what is wanted only
  once HOLD_STEPS readings in a row have agreed on it, STEP_S apart: a row that leaves as another arrives, read
  between the two, does not flash the light.
- **Sent again** every RESEND_S while nothing changes, since the clock forgets its indicators when it restarts.
- **A command that fails**, an exit other than 0, a timeout past TIMEOUT_S, a program that could not be started or
  a runner that raised instead of answering (CC-221; audit-61's F3: asyncio's `RuntimeError: can't start new
  thread` is one, and no OSError), leaves the indicator's state unknown, and the command of what is wanted THEN is
  tried again after RETRY_S[0], then RETRY_S[1], and so on, every RETRY_S[-1] from the last on. What is wanted may
  change meanwhile: the retry sends the newest, never the command that failed for its own sake; and a change that
  held is sent at once, without waiting for the retry's time, a new command and no repeat of the old. The run of
  failures ends at the first command that exits 0.
- **A step that raises**, which is a reading that could not be taken, the store's read among what can raise,
  changes nothing of the indicator's state and runs no command: the light stays as it was, no re-send and no retry
  goes out, and the next step reads again, STEP_S on, however long the readings fail. Only its LINES are spaced
  (CC-221; the same finding: a line every STEP_S was 720 an hour): the first failure of a run of them is logged,
  and then one line where the wait since the last line is over, RETRY_S[0] after the first, RETRY_S[1] after the
  second, and so on, every RETRY_S[-1] from the last on; the first step that does not raise is logged once, and
  the run is over.

**The log** names no item and no word of one, and nothing of the command but its program (`readers.run`, which
logs a call that failed as `run.done`, `run.timeout` or `run.unstarted` with `argv[0]`, and counts every call in
the hour's `run.hour` by its program's file name):

- `indicator.set`, a command that exited 0, with `state`, `on` or `off`, and `why`: `start`, the first command of
  this process; `change`, what is wanted changed; `retry`, the try that came due after a command failed. A re-send
  that exits 0 writes no line: it changed nothing.
- `indicator.failed`, with `state`, the exit `code` (null where there is none), `timed_out`, and `retry_s`, how
  long until the next try; and where the runner raised, `error`, the error's class, never its text.
- `indicator.step_failed`, a step that raised, with `error`, the error's class, never its text; `failures`, the
  steps that have raised in a row, this one among them; and `quiet_s`, how long no further line of this run of
  failures is written.
- `indicator.step_recovered`, the first step that did not raise after one that did, with `failures`, the steps
  that raised in a row before it.
"""
import asyncio

from agent_inbox.context import Context
from agent_inbox.lifecycle import inbox_badge
from agent_inbox.logrule import log_event
from agent_inbox.store import open_items

STEP_S = 5.0  # a reading this often, the engine's own cadence
HOLD_STEPS = 2  # the readings in a row that must agree before a change is taken: about STEP_S of holding
RESEND_S = 900.0  # the state that stands is sent again this long after the last command that exited 0
TIMEOUT_S = 10.0  # a command's bound; John's script gives its own call 5 s
RETRY_S = (30.0, 60.0, 120.0, 240.0, 480.0, 600.0)  # after each failure in a row, the last from then on


def _wait(nth: int) -> float:
    """The wait after the `nth` in a row, from 1: RETRY_S's, its last from the last on. A command's failures and
    the lines of the steps that raise each count their own."""
    return RETRY_S[min(nth, len(RETRY_S)) - 1]


class Indicator:
    """The indicator's state for the life of the process, and its loop (the module's docstring). Nothing of it is
    stored: a start reads the Inbox anew and sends what it finds."""

    def __init__(self, ctx: Context) -> None:
        if ctx.cfg.indicator is None:
            raise ValueError("no indicator is configured")
        self.ctx = ctx
        self._on, self._off = list(ctx.cfg.indicator.on), list(ctx.cfg.indicator.off)
        self._seen: bool | None = None  # the last reading, lit or dark; None before the first
        self._held = 0  # how many readings in a row have been `_seen`
        self._wanted: bool | None = None  # the reading that held: what the indicator is to show
        # What the last command set, when it exited 0; None while that is not known, at the start and after a
        # command that failed
        self._shown: bool | None = None
        self._sent_at = 0.0  # when that command ended, on the monotonic clock
        self._started = False  # once the first command has been run, however it ended
        self._failures = 0  # the commands that failed in a row
        self._retry_at = 0.0  # when the next try is due after a failure, on the monotonic clock
        self._raised = 0  # the steps that raised in a row
        self._raised_lines = 0  # the lines written of them, which is their place on RETRY_S
        self._raised_line_at = 0.0  # when the next line of them is due, on the monotonic clock

    def _read(self) -> bool:
        """Whether a paired page would show a badge now, by the store."""
        return inbox_badge(open_items(self.ctx.db)) > 0

    def _note(self, lit: bool) -> bool:
        """Take the reading `lit`, and say whether what is wanted changed by it: at the first reading, which is
        wanted at once, and at the HOLD_STEPS-th in a row that differs from what was wanted."""
        if lit == self._seen:
            self._held += 1
        else:
            self._seen, self._held = lit, 1
        if self._wanted is None or (lit != self._wanted and self._held >= HOLD_STEPS):
            self._wanted = lit
            return True
        return False

    def _due(self, now: float, changed: bool) -> str | None:
        """Why a command is due at `now`, or None where none is: `resend`, what is shown is what is wanted and
        was set RESEND_S ago or longer; and where what is wanted is not known to be shown, `retry`, the last
        command failed, what is wanted did not change at this reading (`changed`), and the wait is over, None
        until it is; else `start` for the first command of the process and `change` for any other."""
        if self._shown == self._wanted:
            return "resend" if now - self._sent_at >= RESEND_S else None
        if self._failures > 0 and not changed:
            return "retry" if now >= self._retry_at else None
        return "change" if self._started else "start"

    async def step(self) -> None:
        """One reading, and the one command that it makes due, if any, awaited to its end."""
        changed = self._note(self._read())
        why = self._due(self.ctx.clock.monotonic(), changed)
        if why is not None:
            await self._send(why)

    async def _send(self, why: str) -> None:
        """Run the command of what is wanted, with no shell, and keep what came of it. A runner that raises is a
        command that failed, as one that could not be started is: it has no exit code, it is logged as that one
        failure with its error's class, and the next try waits its turn of RETRY_S. Left to `turn`, it was no
        failure of a command at all, and the command was run again at every step."""
        lit = self._wanted
        state = "on" if lit else "off"
        self._started = True
        code, timed_out, raised = None, False, {}
        try:
            result = await self.ctx.run_text(self._on if lit else self._off, timeout=TIMEOUT_S)
            code, timed_out = result.code, result.timed_out
        except Exception as error:
            raised = {"error": type(error).__name__.lower()}
        now = self.ctx.clock.monotonic()
        if code == 0:
            self._shown, self._sent_at, self._failures = lit, now, 0
            if why != "resend":
                log_event("indicator.set", state=state, why=why)
            return
        self._shown = None
        self._failures += 1
        wait = _wait(self._failures)
        self._retry_at = now + wait
        log_event("indicator.failed", state=state, code=code, timed_out=timed_out, retry_s=int(wait), **raised)

    async def turn(self) -> None:
        """One `step`, and what the log says of a step that raised and of the first that does not after it (the
        module's docstring, "A step that raises"). Nothing that a step raises leaves here, so that the loop goes
        on; what is no Exception does, a cancellation among it."""
        try:
            await self.step()
        except Exception as error:
            self._raised += 1
            now = self.ctx.clock.monotonic()
            if self._raised_lines == 0 or now >= self._raised_line_at:
                self._raised_lines += 1
                wait = _wait(self._raised_lines)
                self._raised_line_at = now + wait
                log_event("indicator.step_failed", error=type(error).__name__.lower(), failures=self._raised,
                          quiet_s=int(wait))
            return
        if self._raised > 0:
            log_event("indicator.step_recovered", failures=self._raised)
            self._raised = self._raised_lines = 0

    async def run(self, stop: asyncio.Event) -> None:
        """`turn` every STEP_S until `stop` is set, the first at once; a step that fails is logged, as `turn`
        spaces its lines, and the next reads again. The indicator is left as it stands at the stop: the next
        start sets it."""
        while not stop.is_set():
            await self.turn()
            try:
                await asyncio.wait_for(stop.wait(), STEP_S)
            except TimeoutError:
                pass
