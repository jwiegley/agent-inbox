"""A flag over the turns of a session's life (the second review of CC-261, its sequences): the record's lines as the
reader reads them each `reader` s, the listing each `listing` s, the engine each 5 s. While no look sees the session at
rest between two turns, the record says when a new turn began (`Reading.begun_at`): a prompt of the user's, a
question's result, Pi's goal continuation; output after it clears the flag. A question read from the screen whose line
the transcript does not hold yet counts as output; and in the listing's stead a background agent is no work."""
import dataclasses, json
import pytest
from agent_inbox import flags
from agent_inbox.clock import ts
from agent_inbox.readers import claudenative, goalstate, pinative
from agent_inbox.readers.pinative import unknown
from agent_inbox.store import get_item, session_flags
from tests import test_claudenative as C, test_pinative as P
from tests.helpers import ARES, CTX_NOW as T, ha_ctx, poll, run
from tests.test_flagged import cleared_by, flag, judged

def at(e, t): return {**e, "timestamp": ts(t)}

def play(tmp_path, tool, record, runs, press, asks, until, *, listing=10, reader=10, phase=2):
    """The record's lines (time, entry) read each `reader` s and the turns `runs` listed each `listing` s; the engine each 5 s."""
    ctx, _ = ha_ctx(tmp_path); ctx.fleet = None; base = ctx.catalog.session(ARES); state = {}
    mod = claudenative if tool == "claude" else pinative
    class R:
        def readings(self): return {ARES: (state["got"], 0)}
    ctx.pinative = R(); ctx.catalog.session = lambda one: state["row"]
    froms, q = [], None
    for s in range(-60, until):
        now = ctx.clock.t = T + s
        if (s - phase) % listing == 0 or "row" not in state:
            on = any(a <= s < b for a, b in runs)
            state["row"] = dataclasses.replace(base, tool=tool, status="running" if on else "waiting", substate="running" if on else "idle", background=None)
        if (s - phase - 1) % reader == 0 or "got" not in state:
            state["got"] = mod.judge([json.dumps(e).encode() for t, e in record if T + t <= now], whole=True)
        if s == press: flag(ctx)
        if s == asks: q = poll(ctx, item_id="qna:00000000000c")
        if s > press and s % 5 == 0:
            judged(ctx, {ARES: state["row"]}, {})
            froms.append(session_flags(ctx.db).get(ARES, {}).get("from"))
    return ctx, get_item(ctx.db, q["id"]), froms

@pytest.mark.parametrize("tool,listing,reader,gap", [("claude", 10, 10, 6), ("pi", 10, 10, 6), ("claude", 60, 30, 20),
                                                      ("pi", 60, 30, 20)])
def test_he_goes_on_at_the_terminal_before_a_look_sees_the_rest_and_the_flag_goes(tmp_path, tool, listing, reader, gap):
    # its turn runs at the press (0) and ends at 34; he writes on at the terminal at 34+gap; it works and asks
    g = 34 + gap
    if tool == "claude":
        rec = [(-50, C.prompt()), (-20, C.asst(C.tool("a"), "m1")), (-19, C.result("a")),
               (34, C.asst(C.text("Done."), "m2", stop="end_turn")), (g, C.prompt("And now that.")),
               (g + 60, C.asst(C.tool("b"), "m3")), (g + 61, C.result("b")), (g + 300, C.asst(C.ask("q"), "m4"))]
    else:
        rec = [(-50, P.user()), (-20, P.assistant()), (34, P.assistant(stop="stop")), (g, P.user("And now that.")),
               (g + 60, P.assistant()), (g + 300, P.assistant(P.ask("q")))]
    ctx, q, froms = play(tmp_path, tool, [(t, at(e, T + t)) for t, e in rec], [(-60, 34), (g, g + 300)], 0, g + 302,
                         g + 400, listing=listing, reader=reader, phase=1)
    assert cleared_by(ctx) == ["output"] and "flagged" not in q["asker"]
    assert T + g <= max(one for one in froms if one is not None) < T + g + 60     # from his line's own time


@pytest.mark.parametrize("kind", [goalstate.EVENT, "agent-mail"])  # and a mail's notice begins one too (CC-274)
def test_a_goal_that_goes_on_by_itself_clears_the_flag_by_its_next_turn(tmp_path, kind):
    # pi-goal-x: each turn ends and its continuation event begins the next in the same second
    rec, t = [(-50, P.user())], -50
    for n in range(20):
        t += 100
        rec += [(t - 40, P.assistant()), (t, P.assistant(stop="stop")),
                (t + .3, {"type": "custom_message", "id": f"e{n}", "parentId": None, "customType": kind,
                          "content": "go on", "display": False})]
    rec.append((t + 50, P.assistant(P.ask("q"))))
    ctx, q, froms = play(tmp_path, "pi", [(x, at(e, T + x)) for x, e in rec], [(-50, t + 50)], 0, t + 52, t + 100)
    assert cleared_by(ctx) == ["output"] and "flagged" not in q["asker"]


def test_a_failed_read_with_a_background_agent_clears_nothing(tmp_path):
    ctx, _ = ha_ctx(tmp_path); ctx.fleet = None
    row = dataclasses.replace(ctx.catalog.session(ARES), tool="claude", status="running", substate="background-work",
                              substate_detail="agent review", background=None)
    ctx.catalog.session = lambda one: row
    got = {"r": claudenative.judge([json.dumps(at(C.asst(C.text("Done."), stop="end_turn"), T - 60)).encode()],
                                   whole=True)}

    class R:
        def readings(self): return {ARES: (got["r"], 0)}
    ctx.pinative = R(); flag(ctx); ctx.clock.t += 5; judged(ctx, {ARES: row})
    got["r"] = unknown("remote-failed"); ctx.clock.t += 5; judged(ctx, {ARES: row})
    assert ARES in session_flags(ctx.db) and cleared_by(ctx) == []


def test_a_question_read_from_the_screen_before_the_transcript_holds_its_line_clears_the_flag(tmp_path):
    # CC-178: read from the screen under the scanner's card; the record's newest message is the one before the press
    import tests.test_claude_menu_screen as M
    ctx, pane = M.made(tmp_path, looks=0)
    pane.entries = [at(e, T - 600) for e in pane.entries]; pane.save()
    ctx.fleet = None; old = M.read(ctx).agent_at; assert old == T - 600
    flags.flag(ctx, M.SID, at=T - 60, by=None, host="hera", now=T - 60)
    for _ in range(6):
        ctx.clock.t += 10; M.read(ctx); run(ctx.engine.tick())
    assert M.SID not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


def test_a_broken_off_turn_with_a_background_agent_is_rest(tmp_path):
    ctx, _ = ha_ctx(tmp_path); ctx.fleet = None
    row = dataclasses.replace(ctx.catalog.session(ARES), tool="claude", status="running", substate="background-work",
                              substate_detail="agent review", background=None)
    lines = [at(C.prompt(), T - 60), at(C.asst(C.tool("a"), "m1"), T - 50), at(C.result("a", content="x"), T - 49),
             at(C.prompt("[Request interrupted by user]"), T + 5)]
    got = claudenative.judge([json.dumps(e).encode() for e in lines], whole=True)
    ctx.catalog.session = lambda one: row

    class R:
        def readings(self): return {ARES: (got, 0)}
    ctx.pinative = R(); flag(ctx)
    ctx.clock.t += 10; judged(ctx, {ARES: row})
    assert session_flags(ctx.db)[ARES]["from"] is not None
