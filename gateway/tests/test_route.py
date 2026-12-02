"""The Inbox offers an answer only where the gateway can deliver it now (John's J99 of 2026-12-01: "I should
*never* be presented with a question I can't meaningfully answer"; the contracts' C1.9; `agent_inbox.route`)."""
import copy
import types

import pytest

from agent_inbox import route
from agent_inbox.copycaps import NONE as NO_CAPS
from agent_inbox.copycaps import Capabilities
from agent_inbox.limits import make_kill_switch
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import HostState
from agent_inbox.route import LINES, TAIL, Routes, closed, routed
from agent_inbox.routercopy import COPY_KEY
from agent_inbox.store import events_after, get_item, put_item, txn
from agent_inbox.vocab import ANSWER_IN_PANE, at_terminal
from tests.helpers import make_ctx, run
from tests.test_engine_withdraw import ROW, T0, settle, snap

OPEN = Routes(router=True, conductor=True)
NO_COPY = Routes()                                   # as production stands: no router copy approved
NOW = 1794090010.0
CARD = "qna:2b3b5c56de32"


class Switches:
    def __init__(self, paused=()):
        self.paused_sessions = set(paused)

    def target_paused(self, session_id, now):
        return session_id in self.paused_sessions


def ctx_of(paused=()):
    return types.SimpleNamespace(switches=Switches(paused))


def question(item_id, source="menu", *, title="ares-pipeline", host="hera", call=None, reply=None, **more):
    item = blank_item(item_id, "poll", source, host)
    item.update(since="2026-11-07T22:08:10.000Z", ask="Ship the build?", stream="blocking",
                options=[option("1", "Yes", None, True), option("2", "No", None, False)])
    item.update(more)
    item["asker"].update(session_id="0a1b2c3d-1794000000", title=title, host=host)
    item["native"]["tool_use_id"] = call
    if reply is not None:
        item["escapes"]["reply"] = {"enabled": True, "via": reply, "reason": None}
    return item


def live(item):
    return [one["key"] for one in item["options"] if one["enabled"]]


def reasons(item):
    return {one["disabled_reason"] for one in item["options"]}


# The route of each kind of question, and what closes it.

def test_a_card_is_offered_only_while_the_router_can_be_called(tmp_path):
    card = question(CARD, reply="router-text")
    assert routed(OPEN, ctx_of(), card, NOW) is card and live(card) == ["1", "2"]
    assert closed(NO_COPY, ctx_of(), card, NOW) == ("no_route", "Answer at the terminal: ares-pipeline on hera")
    shown = routed(NO_COPY, ctx_of(), card, NOW)
    line = "Answer at the terminal: ares-pipeline on hera"
    assert live(shown) == [] and reasons(shown) == {line} and shown["marks"]["needs_pane"] == line
    assert shown["escapes"]["reply"] == {"enabled": False, "via": "router-text", "reason": line}
    assert live(card) == ["1", "2"] and card["marks"]["needs_pane"] is None        # the item given was not changed
    assert routed(Routes(router=False, conductor=True), ctx_of(), card, NOW) == shown   # its own path, not the other
    assert routed(Routes(router=True, conductor=False), ctx_of(), card, NOW) is card


def test_what_was_closed_is_given_back_as_it_was_shaped_and_twice_is_once(tmp_path):
    card = question(CARD, reply="router-text")
    card["options"].append(option("3", "Other", None, False, enabled=False, disabled_reason="This option needs the terminal."))
    shown = routed(NO_COPY, ctx_of(), card, NOW)
    assert [one["disabled_reason"] for one in shown["options"]][2] == "This option needs the terminal."   # its own
    assert routed(NO_COPY, ctx_of(), shown, NOW) is shown                           # as offered already: nothing more
    assert routed(OPEN, ctx_of(), shown, NOW) == card                              # the route open again
    assert routed(OPEN, ctx_of(), routed(OPEN, ctx_of(), shown, NOW), NOW) == card


def test_a_stewards_question_and_a_sessions_own_call_need_no_copy(tmp_path):
    asked = question("stq:nix-steward:nix-4", "steward", title="nix-steward", reply="steward-condition")
    call = question("page:" + "a" * 32, call="toolu_q", title="pi-work")
    for item in (asked, call):
        assert closed(NO_COPY, ctx_of(), item, NOW) is None and routed(NO_COPY, ctx_of(), item, NOW) is item


# Amended for John's J111 (2026-12-02): a declared poll went through the copy on the conductor's path, and with none
# read `Answer at the terminal`; the gateway types its label itself now, so its route needs no copy.
def test_a_declared_poll_needs_no_copy_and_only_the_four_stops_close_it(tmp_path):
    poll = question("ask:" + "b" * 32, "declared", title="ledger")
    for routes in (NO_COPY, OPEN, Routes(router=True, conductor=False), Routes(router=False, conductor=True)):
        assert closed(routes, ctx_of(), poll, NOW) is None and routed(routes, ctx_of(), poll, NOW) is poll
    assert closed(Routes(off=True), ctx_of(), poll, NOW) == (
        "writes_disabled", "Answers are switched off on hera. Answer at the terminal: ledger on hera")


@pytest.mark.parametrize("routes,paused,cause,line", [
    (Routes(off=True, router=True, conductor=True), (), "writes_disabled",
     "Answers are switched off on hera. Answer at the terminal: pi-work on clio"),
    (Routes(tripped=True, router=True, conductor=True), (), "breaker_tripped",
     "Answers are paused on hera for now. Answer at the terminal: pi-work on clio"),
    (OPEN, ("0a1b2c3d-1794000000",), "target_paused",
     "Answers to this session are paused for ten minutes. Answer at the terminal: pi-work on clio"),
    (Routes(router=True, conductor=True, unreachable=frozenset({"clio"})), (), "host_unreachable",
     "clio cannot be reached from hera. Answer at the terminal: pi-work on clio"),
])
def test_the_four_stops_close_every_route_the_gateways_own_among_them(routes, paused, cause, line):
    for item in (question("page:" + "a" * 32, call="toolu_q", title="pi-work", host="clio"),
                 question("stq:nix-steward:nix-4", "steward", title="pi-work", host="clio"),
                 question(CARD, title="pi-work", host="clio")):
        assert closed(routes, ctx_of(paused), item, NOW) == (cause, line), item["id"]
        shown = routed(routes, ctx_of(paused), item, NOW)
        assert live(shown) == [] and shown["marks"]["needs_pane"] == line
        assert routed(OPEN, ctx_of(), shown, NOW) == item


def test_the_order_is_the_answer_calls_own(tmp_path):
    card = question(CARD)
    every = Routes(off=True, tripped=True, unreachable=frozenset({"hera"}))
    assert closed(every, ctx_of(("0a1b2c3d-1794000000",)), card, NOW)[0] == "writes_disabled"
    assert closed(Routes(tripped=True, unreachable=frozenset({"hera"})), ctx_of(), card, NOW)[0] == "breaker_tripped"
    assert closed(Routes(unreachable=frozenset({"hera"})), ctx_of(("0a1b2c3d-1794000000",)), card, NOW)[0] == "no_route"
    assert closed(Routes(router=True, unreachable=frozenset({"hera"})), ctx_of(("0a1b2c3d-1794000000",)), card,
                  NOW)[0] == "target_paused"


def test_a_positron_items_line_names_no_title_and_one_with_no_host_names_none(tmp_path):
    secret = question(CARD, title="positron-eval-harness", positron=True)
    assert closed(NO_COPY, ctx_of(), secret, NOW)[1] == "Answer at the terminal: the session on hera"
    assert "positron-eval" not in str(routed(NO_COPY, ctx_of(), secret, NOW)["marks"])
    untitled = question(CARD, title=None)
    assert closed(NO_COPY, ctx_of(), untitled, NOW)[1] == "Answer at the terminal: the session on hera"
    nowhere = question(CARD, title="ares-pipeline", host=None)
    assert closed(NO_COPY, ctx_of(), nowhere, NOW)[1] == "Answer at the terminal: ares-pipeline"


def test_a_card_shaped_while_the_copy_lacks_r1_says_the_terminal_and_never_the_router(tmp_path):
    card = question(CARD, reply=None)
    # amended for the coordinator's ruling of 2026-12-02 (J99): the shaper's own line, which named the router until
    # then, is this line now, and what the route writes over it is the same words
    line = "Answer at the terminal: ares-pipeline on hera"
    assert at_terminal(card["asker"], card["positron"]) == line
    for one in card["options"]:
        one.update(enabled=False, disabled_reason=line)
    card["marks"]["needs_pane"] = line
    shown = routed(NO_COPY, ctx_of(), card, NOW)
    assert reasons(shown) == {line} and shown["marks"]["needs_pane"] == line
    assert routed(Routes(off=True), ctx_of(), card, NOW)["marks"]["needs_pane"] == (
        "Answers are switched off on hera. " + line)                 # and it follows the cause, as its own line does
    opened = routed(OPEN, ctx_of(), card, NOW)                       # a copy with R1 since: offered again
    assert all(one["enabled"] for one in opened["options"]) and opened["marks"]["needs_pane"] is None


def test_what_a_questions_own_shaper_says_is_the_terminals_is_left_as_it_says(tmp_path):
    several = question("page:" + "a" * 32, call="toolu_q")
    several["marks"]["needs_pane"] = "Several choices: answer at the terminal"
    in_pane = question(CARD)
    in_pane["marks"]["needs_pane"] = ANSWER_IN_PANE
    scanned = question("page:" + "c" * 32)                           # a scanner's page: no route of the inbox's at all
    for item in (several, in_pane, scanned):
        for routes in (NO_COPY, Routes(off=True), Routes(unreachable=frozenset({"hera"}))):
            assert routed(routes, ctx_of(), item, NOW) is item


def test_only_a_question_in_the_stream_is_routed(tmp_path):
    held = question(CARD, stream=None, state="held")
    notice = {**question("pipe:not-delivered:1"), "kind": "notice"}
    chat = {**question("chat:0a1b2c3d-1794000000"), "kind": "chat"}
    for item in (held, notice, chat):
        assert routed(Routes(off=True), ctx_of(), item, NOW) is item


def test_every_line_ends_by_naming_the_terminal_and_names_nothing_of_the_gateways_inside(tmp_path):
    for cause, text in LINES.items():
        said = text.format(where="ares-pipeline on hera", host="clio")
        assert said.endswith(TAIL + "ares-pipeline on hera"), cause
        assert not any(word in said.lower() for word in ("refresh", "copy", "path", "router", "drift", "approve")), cause
        assert route.is_line(said)
    for shapers in (ANSWER_IN_PANE, "Several questions: answer at the terminal",
                    "Answer at the terminal or on Discord: the steward has not read the app's label yet", None, 5):
        assert not route.is_line(shapers)


# The routes as a tick reads them.

def test_the_routes_are_read_from_the_switches_the_copy_and_the_catalog(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    r1 = Capabilities(r1=True, r2=True)
    assert route.read(ctx, NOW, r1) == Routes(router=True, conductor=True)
    assert route.read(ctx, NOW, NO_CAPS) == Routes(router=False, conductor=True)   # a copy that has no R1
    ctx.switches.pause_path("router", "router_drift", NOW)
    assert route.read(ctx, NOW, r1) == Routes(router=False, conductor=True)
    ctx.switches.pause_path("conductor", "router_drift", NOW)
    assert route.read(ctx, NOW, r1) == Routes()
    ctx.switches.resume_path("router")
    ctx.switches.resume_path("conductor")
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    assert route.read(ctx, NOW, r1) == Routes()                      # none approved
    ctx.catalog.set_hosts({"hera": HostState(True, 0.0, NOW), "clio": HostState(False, NOW - 60, NOW - 90)})
    assert route.read(ctx, NOW, r1).unreachable == frozenset({"clio"})
    make_kill_switch(ctx.cfg)
    assert route.read(ctx, NOW, r1).off is True


# The engine: every question it stores is written as its route offers it, and one it did not shape again too.

def versions(ctx, item_id=CARD):
    return [event["data"]["rev"] for event in events_after(ctx.db, 0, 5000)
            if event["type"] == "item" and event["data"]["id"] == item_id]


def test_a_card_loses_its_buttons_when_its_path_is_paused_and_has_them_back_when_it_goes_on(tmp_path):
    ctx, engine = settle(tmp_path)
    card = get_item(ctx.db, CARD)
    assert live(card) and card["marks"]["needs_pane"] is None
    before = copy.deepcopy(card["options"])
    ctx.switches.pause_path("router", "router_drift", T0 + 5)
    engine.sources = snap([ROW], changed=False, now=T0 + 5)
    run(engine.tick())
    paused = get_item(ctx.db, CARD)
    line = paused["marks"]["needs_pane"]
    assert line.startswith("Answer at the terminal: ") and live(paused) == [] and reasons(paused) == {line}
    assert (paused["state"], paused["stream"]) == ("open", "blocking")             # still there, to answer at its terminal
    seen = versions(ctx)
    for dt in (10, 15):                                              # tick after tick: no version more, no flapping
        engine.sources = snap([ROW], changed=False, now=T0 + dt)
        run(engine.tick())
    assert versions(ctx) == seen and get_item(ctx.db, CARD) == paused
    ctx.switches.resume_path("router")
    engine.sources = snap([ROW], changed=False, now=T0 + 20)
    run(engine.tick())
    again = get_item(ctx.db, CARD)
    assert again["options"] == before and again["marks"]["needs_pane"] is None
    assert len(versions(ctx)) == len(seen) + 1


def test_a_question_that_no_tick_shapes_again_is_rerouted_all_the_same(tmp_path):
    # A steward's question whose steward the tick's snapshot lacks: nothing shapes it again, and nothing closes it.
    ctx, engine = settle(tmp_path)
    asked = question("stq:ops-steward:ops-2", "steward", title="ops-steward", stream="rest")
    asked["native"].update(steward="ops-steward", q_id="ops-2")
    put_item(ctx.db, asked, T0, ctx.tag_key)
    engine.sources = snap([ROW], changed=False, now=T0 + 5)
    run(engine.tick())
    assert live(get_item(ctx.db, asked["id"])) == ["1", "2"]         # no copy is needed for it: offered
    make_kill_switch(ctx.cfg)
    engine.sources = snap([ROW], changed=False, now=T0 + 10)
    run(engine.tick())
    off = "Answers are switched off on hera. Answer at the terminal: "
    stored = get_item(ctx.db, asked["id"])
    assert live(stored) == [] and stored["marks"]["needs_pane"] == off + "ops-steward on hera"
    assert get_item(ctx.db, CARD)["marks"]["needs_pane"].startswith(off)
    seen = versions(ctx, asked["id"])
    engine.sources = snap([ROW], changed=False, now=T0 + 15)
    run(engine.tick())
    assert versions(ctx, asked["id"]) == seen                        # written once
    ctx.cfg.kill_switch_path.unlink()
    engine.sources = snap([ROW], changed=False, now=T0 + 20)
    run(engine.tick())
    assert live(get_item(ctx.db, asked["id"])) == ["1", "2"] and get_item(ctx.db, asked["id"])["marks"]["needs_pane"] is None


# The coordinator's rulings of 2026-12-02 on J99: a steward question's More and Drop are route-checked like its
# options, and the line of a disabled escape, `not_answerable`'s, says what to do and where.

STQ = "stq:nix-steward:nix-4"
BARE = "Answer at the terminal: nix-steward on hera"


def steward_question(**escapes):
    item = question(STQ, "steward", title="nix-steward", reply="steward-condition")
    on = {"enabled": True, "via": "conductor", "reason": None}
    item["escapes"].update(chat=dict(on), more=dict(on), drop=dict(on))
    item["escapes"].update(escapes)
    return item


def offered(item):
    return {name: (one["enabled"], one["reason"]) for name, one in item["escapes"].items() if one is not None}


# Amended for the coordinator's ruling of 2026-12-02 (J99): More and Drop were greyed while no copy carried the
# conductor path; the gateway types them itself now, as it types the answer, so only the four stops close them.
def test_a_stewards_more_and_drop_go_by_the_gateways_own_way_and_only_the_four_stops_close_them(tmp_path):
    asked = steward_question()
    for routes in (NO_COPY, OPEN, Routes(router=True, conductor=False)):
        assert routed(routes, ctx_of(), asked, NOW) is asked         # as production stands, and with a copy
    paused = routed(OPEN, ctx_of(paused=("0a1b2c3d-1794000000",)), asked, NOW)
    line = "Answers to this session are paused for ten minutes. " + BARE
    assert live(paused) == [] and offered(paused) == {"reply": (False, line), "chat": (True, None),
                                                      "more": (False, line), "drop": (False, line)}
    assert routed(NO_COPY, ctx_of(paused=("0a1b2c3d-1794000000",)), paused, NOW) is paused   # twice is once
    off = routed(Routes(off=True), ctx_of(), paused, NOW)            # the cause changes: each line follows it
    assert {reason for _, reason in offered(off).values()} == {None, "Answers are switched off on hera. " + BARE}
    assert routed(NO_COPY, ctx_of(), off, NOW) == asked              # the stop lifted: offered again


def test_an_escape_that_its_shaper_withheld_is_never_offered_by_the_route(tmp_path):
    gate = "Answer at the terminal or on Discord: the steward has not read the app's label yet"
    gated = steward_question(drop={"enabled": False, "via": "conductor", "reason": gate},
                             reply={"enabled": False, "via": "steward-condition", "reason": BARE})  # no options' Reply
    for routes in (OPEN, NO_COPY, Routes(off=True)):
        shown = routed(routes, ctx_of(), gated, NOW)
        assert shown["escapes"]["drop"] == gated["escapes"]["drop"], routes
        assert shown["escapes"]["reply"] == gated["escapes"]["reply"], routes   # its bare line is the shaper's own
        assert routed(OPEN, ctx_of(), shown, NOW)["escapes"]["reply"]["enabled"] is False
    pane = question(CARD)
    pane["escapes"]["reply"] = {"enabled": False, "via": None, "reason": "Answer at the terminal: ares-pipeline on hera"}
    assert routed(OPEN, ctx_of(), pane, NOW) is pane                 # no route carries it: via null
    closed_card = routed(NO_COPY, ctx_of(), question(CARD, reply="router-text"), NOW)
    assert offered(closed_card)["reply"] == (False, "Answer at the terminal: ares-pipeline on hera")
    assert offered(routed(OPEN, ctx_of(), closed_card, NOW))["reply"] == (True, None)   # the route's own bare line


def test_the_refusal_names_the_terminal_to_answer_at(tmp_path):
    from agent_inbox.vocab import error_body, not_answerable
    status, body = error_body(not_answerable(question(CARD)), "America/Los_Angeles")
    assert (status, body["error"]["code"], body["error"]["reason"], body["error"]["args"]) == (
        422, "not_answerable", "Answer at the terminal: ares-pipeline on hera.", {"where": "ares-pipeline on hera"})
    secret = question(CARD, title="positron-eval", positron=True)
    assert error_body(not_answerable(secret), "America/Los_Angeles")[1]["error"]["reason"] == (
        "Answer at the terminal: the session on hera.")
