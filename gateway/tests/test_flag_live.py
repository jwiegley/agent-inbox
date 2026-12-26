"""The flag's clearing by new output of the agent's, against a REAL Pi (J275, CC-261): one Pi under the scripted
provider of `fixtures/warden_faux.ts`, in a tmux session on a server of the test's own (`tests.test_warden_live`), its
record written by Pi itself. The gateway's own reader reads it (`Reading.agent_at`), and the clearing step judges it:
a `!` command of his at the terminal is no output of the agent's, and leaves the flag; the agent's answer to a line
that he typed clears it.

It runs only where it is asked for, as `tests.test_warden_live` does: marked `hera`, and skipped unless
AGENT_INBOX_WARDEN_LIVE is 1 and `pi`, tmux and pi-warden's extension are found."""
import json
import time

import pytest

from agent_inbox import flags
from agent_inbox.store import session_flags
from tests.test_piasks import SID
from tests.test_warden_live import live  # noqa: F401  (the fixture)

pytestmark = pytest.mark.hera


def judged(gateway):
    """One round of the gateway's reader, then one clearing step: whether the flag stands."""
    time.sleep(0.5)
    gateway.read()
    ctx = gateway.ctx
    flags.due(ctx, ctx.pinative.readings(), ctx.sources.sessions, ctx.clock.now(), lambda *_: False)
    return SID in session_flags(ctx.db)


def test_a_real_pis_new_output_clears_the_flag_and_a_command_of_his_does_not(live):
    pane, gateway = live("flag")
    ctx = gateway.ctx

    def lines():
        return pane.lines() if any((pane.root / SID).glob("*.jsonl")) else []   # Pi writes none before a turn
    pane.arm([], say="Looked at it.")
    pane.say("Look at the scratch file.")
    pane.wait(lambda: len(lines()) >= 2 and json.loads(lines()[-1]).get("message", {}).get("role") == "assistant",
              "the first turn ended in the record")
    time.sleep(1.0)
    gateway.read()
    pressed = time.time()                                                 # by the clock that Pi's lines have
    flags.flag(ctx, SID, at=pressed, by=ctx.device, host="hera", now=pressed)   # the hold of 0: set at the press
    assert session_flags(ctx.db)[SID]["from"] == pressed                 # at rest: from then
    assert judged(gateway)                                                # what it said before the press
    before = len(lines())
    pane.say("!echo from-the-terminal")
    pane.wait(lambda: len(lines()) > before, "the command's entry in the record")
    assert judged(gateway)                                                # his command is no output of the agent's
    before = len(lines())
    pane.say("Go on with it.")
    pane.wait(lambda: len(lines()) >= before + 2 and json.loads(lines()[-1]).get("message", {}).get(
        "role") == "assistant", "the agent's answer in the record")
    assert not judged(gateway)
    (cleared,) = [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'session-flag-cleared'")]
    assert cleared["reason"] == "output"
