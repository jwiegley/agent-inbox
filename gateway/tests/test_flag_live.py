"""The flag's clearing by a message typed at the terminal, against a REAL Pi (J272, CC-248): one Pi under the scripted
provider of `fixtures/warden_faux.ts`, in a tmux session on a server of the test's own (`tests.test_warden_live`), its
record written by Pi itself. The gateway's own reader reads it, and the clearing step reads it forward from the place
kept at the press (`flags.due`): a line that a program typed there, with agent-deck's head, and the text that the
gateway itself typed there clear nothing; a line that he typed clears it.

It runs only where it is asked for, as `tests.test_warden_live` does: marked `hera`, and skipped unless
AGENT_INBOX_WARDEN_LIVE is 1 and `pi`, tmux and pi-warden's extension are found."""
import asyncio
import json
import time

import pytest

from agent_inbox import flags
from agent_inbox.store import session_flags, txn
from tests.helpers import run
from tests.test_piasks import SID
from tests.test_warden_live import live  # noqa: F401  (the fixture)

pytestmark = pytest.mark.hera


def turn(pane, gateway, text):
    """`text` typed at the real Pi's prompt and its turn ended, the record grown by it; then one round of the
    gateway's reader, and one clearing step, its read awaited."""
    def lines():
        return pane.lines() if any((pane.root / SID).glob("*.jsonl")) else []   # Pi writes none before a turn
    before = len(lines())
    pane.say(text)
    pane.wait(lambda: len(lines()) >= before + 2 and json.loads(lines()[-1]).get("message", {}).get(
        "role") == "assistant", f"the turn of {text!r} ended in the record")
    time.sleep(0.5)
    gateway.read()

    async def go():
        ctx = gateway.ctx
        await asyncio.gather(*flags.due(ctx, {}, ctx.sources.sessions, ctx.clock.now(), lambda *_: False))
    run(go())
    return SID in session_flags(gateway.ctx.db)


def test_a_real_pis_record_read_forward_clears_the_flag_by_his_line_alone(live):
    pane, gateway = live("flag")
    ctx = gateway.ctx
    pane.arm([], say="Looked at it.")
    assert not turn(pane, gateway, "Look at the scratch file.")          # no flag yet
    flags.flag(ctx, SID, at=ctx.clock.now(), by=ctx.device, host="hera", now=ctx.clock.now())
    kept = session_flags(ctx.db)[SID]["place"]
    assert kept is not None and kept["at"] > 0
    assert turn(pane, gateway, "[agent-deck from:5e6f7a8b-1794003600] the steward asks how it went")
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, state, device_id, "
                       "created_at) VALUES ('s1', ?, ?, 'message', ?, 'sent', '7c1e2b9a40d3', ?)",
                       (SID, "chat:" + SID, "Carry on as planned.", time.time()))   # by the clock that Pi's lines have
    assert turn(pane, gateway, "Carry on as planned.")                  # the gateway's own words there
    later = session_flags(ctx.db)[SID]["place"]
    assert later["file"] == kept["file"] and later["at"] > kept["at"]   # each line read once, the place kept
    assert not turn(pane, gateway, "Stop there; I will look at it myself.")
    (cleared,) = [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'session-flag-cleared'")]
    assert cleared["reason"] == "typed"
