"""CC-248's C after its review (cle4): a chat's close counts only where B cannot judge his words. A chat's question
leaves as its session goes on, by whomever: in a Pi or a Claude session the record says whose line took it on (B), so
the close says nothing; in a Codex session no record is read, and the close is all there is (in doubt it clears). The
reviewer's two cases over the real engine and the real declared and prose questions (review-a-test_goes.py), each
with its Codex twin."""
import dataclasses
import json

import pytest

from agent_inbox import flags
from agent_inbox.store import get_item, session_flags
from tests.helpers import CTX_NOW
from tests.test_declared_accept import ARES, SESSIONS, declare, moved, said, scene, tick_at
from tests.test_declared_chat import CANARY, CHAT, SAID


def reasons(ctx):
    return [json.loads(row["body"])["reason"] for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'session-flag-cleared' ORDER BY seq")]


@pytest.mark.parametrize("tool, clears", [("claude", False), ("codex", True)])
def test_a_declared_question_on_the_chat_whose_session_goes_on_by_itself(tmp_path, tool, clears):
    """He flags the session from its chat, on which a declared question stands. A mail, a task's notice, another
    session's line or the goal itself then starts a turn: `question` names a new request, and the newest human request
    is still the old one. He did nothing."""
    sessions = {**SESSIONS, ARES: dataclasses.replace(SESSIONS[ARES], tool=tool)}
    ctx, engine, sources, spool = scene(tmp_path, sessions=sessions)
    declare(spool.path, [*CANARY, "--blocking"], now=CTX_NOW)
    said(sources, SAID, at=CTX_NOW + 4)
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert get_item(ctx.db, CHAT)["stream"] == "blocking"
    ctx.clock.t = CTX_NOW + 10
    flags.flag(ctx, ARES, at=CTX_NOW + 10, by="7c1e2b9a40d3", host="hera", now=CTX_NOW + 10)
    tick_at(ctx, engine, sources, CTX_NOW + 15)
    assert ARES in session_flags(ctx.db) and get_item(ctx.db, CHAT)["asker"]["flagged"] is True
    moved(sources, {"outcome": "pending", "request_id": "r2", "human_request_id": "r1"})
    for later in (30, 45, 60):
        tick_at(ctx, engine, sources, CTX_NOW + later)
    assert get_item(ctx.db, CHAT)["stream"] is None
    assert (ARES not in session_flags(ctx.db)) == clears, reasons(ctx)
    assert reasons(ctx) == (["dialog"] if clears else [])


@pytest.mark.parametrize("tool, clears", [("claude", False), ("codex", True)])
def test_a_prose_question_on_the_chat_that_leaves_its_pane_as_the_session_goes_on_by_itself(tmp_path, tool, clears):
    """The director's pass pages a prose question into the session's chat; he flags the session. A task's notice
    takes the session on, and the next clean pass finds no question at its place. He did nothing."""
    from agent_inbox.engine import Engine
    from tests.helpers import make_ctx, run
    from tests.test_engine_withdraw import PROSE_CHAT, PROSE_PAGE, PROSE_SESSION, T0, prose_snap

    def snap(*args):
        made = prose_snap(*args)
        made.sessions = {key: dataclasses.replace(one, tool=tool) for key, one in made.sessions.items()}
        return made
    ctx = make_ctx(tmp_path)
    ctx.clock.t = T0
    engine = Engine(ctx, snap([PROSE_PAGE], "2026-11-07T14:19:40", T0))
    run(engine.tick())
    assert get_item(ctx.db, PROSE_CHAT)["state"] == "open"
    ctx.clock.t = T0 + 10
    flags.flag(ctx, PROSE_SESSION, at=T0 + 10, by="7c1e2b9a40d3", host="hera", now=T0 + 10)
    engine.sources = snap([PROSE_PAGE], "2026-11-07T14:19:40", T0 + 20)
    ctx.clock.t = T0 + 20
    run(engine.tick())
    assert PROSE_SESSION in session_flags(ctx.db)
    for later in (90, 95, 100):
        ctx.clock.t = T0 + later
        engine.sources = snap([], "2026-11-07T14:21:00", T0 + later)
        run(engine.tick())
    assert get_item(ctx.db, PROSE_CHAT)["stream"] is None
    assert (PROSE_SESSION not in session_flags(ctx.db)) == clears, reasons(ctx)
