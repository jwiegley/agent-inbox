"""An answer of John's that could not be delivered is kept and tried again (`redelivery`; the contracts' C8.21;
John's decision of 2026-12-01, J90): the question does not come back to be answered again while his answer is on
its way. The session here is a Claude session whose dialog and transcript are scripted
(`tests.test_claude_answer`), and the tries are driven by the test's clock. No tick of the engine's runs here
after the tries end, so the question stays `undelivered` and its notice is raised, a quarter of a minute on:
what the engine does with it is `tests.test_undelivered_back`'s (CC-167)."""
import dataclasses
import json
import uuid

from agent_inbox import redelivery
from agent_inbox.api.app import build_app
from agent_inbox.redelivery import DELAYS_S, EVERY_S, NOTICE_AFTER_S, WINDOW_S, Redelivery, read_waits
from agent_inbox.store import get_item, open_items
from tests.helpers import client_for, run, signed
from tests.test_claude_answer import ID, made, state
from tests.test_native_answer import answer, receipt

SCROLLED = "the session's terminal is scrolled back"


def turn(ctx, seconds=0.0):
    """The clock moved on by `seconds`, then one look of the tries' loop, and what it began waited for."""
    ctx.clock.advance(seconds)

    async def go():
        redo = Redelivery(ctx)
        redo._begun = True  # not a start's first look
        begun = await redo.tick()
        await redo.settled()
        return begun
    return run(go())


def wait(ctx):
    return read_waits(ctx.db).get(ID)


def audit(ctx, op):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))]


def notices(ctx):
    return [item for item in open_items(ctx.db) if item["id"].startswith("pipe:not-delivered:")]


def act(ctx, notice_id, what, **over):
    body = {"write_id": str(uuid.uuid4()), **over}

    async def go():
        async with client_for(build_app(ctx)) as client:
            reply = await signed(client, "POST", f"/v1/items/{notice_id}/{what}", body=json.dumps(body).encode(),
                                 keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return reply.status, await reply.json()
    return run(go())


def test_an_answer_that_finds_its_terminal_scrolled_is_kept_and_tried_again_until_it_lands(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"                                                  # the pane is in tmux's own mode: no key may go
    status, _ = answer(ctx, item, "2")
    assert status == 202 and pane.keys == []
    assert state(ctx) == ("delivering", None, None)                  # out of the stream: not to be answered again
    assert receipt(ctx) == {**receipt(ctx), "state": "retrying", "code": "scrolled",
                            "text": f"Answered 2, not delivered yet: {SCROLLED}; trying again"}
    stored = get_item(ctx.db, ID)
    assert stored["answer"]["receipt"] == receipt(ctx) and stored["answer"]["choice"] == "2"
    assert stored["answer"]["hold_id"] is None
    now = ctx.clock.now()
    assert wait(ctx) == {**wait(ctx), "tries": 1, "first_at": now, "next_at": now + DELAYS_S[0], "cause": "scrolled",
                         "op": "answer", "notice": None}
    assert [(one["target"], one["reason"], one["tries"]) for one in audit(ctx, "answer-wait")] == [(ID, "scrolled", 1)]

    assert turn(ctx, DELAYS_S[0] - 1) == [] and pane.keys == []      # not due yet
    assert turn(ctx, 1) == [ID] and pane.keys == []                  # tried again, under the same checks: still scrolled
    assert state(ctx) == ("delivering", None, None) and wait(ctx)["tries"] == 2
    assert wait(ctx)["next_at"] == ctx.clock.now() + DELAYS_S[1]

    pane.mode = "0"
    assert turn(ctx, DELAYS_S[1]) == [ID]
    assert pane.keys == ["Down", "Enter"] and not pane.open          # the whole path of a first try
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    assert turn(ctx, 1) == [] and wait(ctx) is None                  # and nothing is kept of it
    assert notices(ctx) == []


def test_the_tries_end_after_ten_minutes_in_one_notice_where_the_question_has_not_come_back(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    first = ctx.clock.now()
    answer(ctx, item, "2")
    delays = []
    while state(ctx)[0] == "delivering":
        delay = wait(ctx)["next_at"] - ctx.clock.now()
        delays.append(delay)
        assert turn(ctx, delay) == [ID]
    assert delays[:4] == [*DELAYS_S, EVERY_S] and set(delays[3:]) == {EVERY_S}
    assert ctx.clock.now() - first <= WINDOW_S < ctx.clock.now() - first + EVERY_S
    assert pane.keys == []
    stored = get_item(ctx.db, ID)
    assert (stored["state"], stored["stream"]) == ("undelivered", None)
    assert stored["reason"] == {**stored["reason"], "code": "not_delivered", "text": f"Not delivered: {SCROLLED}"}
    assert receipt(ctx) == {**receipt(ctx), "state": "undelivered", "code": "scrolled",
                            "text": f"Not delivered: {SCROLLED}"}
    assert notices(ctx) == [] and turn(ctx, NOTICE_AFTER_S) == []    # the reader reads its call pending (CC-167)
    [notice] = notices(ctx)
    assert (notice["id"], notice["kind"], notice["notice_action"]) == ("pipe:not-delivered:1", "notice", "undelivered")
    assert notice["ask"] == f"Your answer 2 to claude-work was not delivered: {SCROLLED}"
    assert notice["about"] == {"item_id": ID, "key": "2"}            # the question it is about, and the answer's key
    assert get_item(ctx.db, ID)["about"] is None
    assert notice["stream"] is not None and wait(ctx)["notice"] == notice["id"] and wait(ctx)["next_at"] is None
    assert [one["tries"] for one in audit(ctx, "answer-undelivered")] == [len(delays) + 1]
    assert len(audit(ctx, "answer-wait")) == len(delays)
    assert turn(ctx, 3600) == [] and state(ctx)[0] == "undelivered" and len(notices(ctx)) == 1


def test_a_question_answered_at_the_terminal_while_its_answer_waits_closes_as_it_did(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    answer(ctx, item, "2")
    pane.mode = "0"
    pane.choose(1)                                                   # answered there meanwhile
    assert turn(ctx, DELAYS_S[0]) == [ID] and pane.keys == []
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert turn(ctx, 1) == [] and wait(ctx) is None and notices(ctx) == []


def test_a_second_answer_to_a_question_whose_answer_is_kept_is_already_answered(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    answer(ctx, item, "2")
    first = ctx.answer_id
    status, body = answer(ctx, get_item(ctx.db, ID), "3", again=False)
    assert status == 409 and body["error"]["code"] == "already_answered"
    assert body["winner"]["choice"] == "2"                           # his own earlier answer, which is on its way
    ctx.answer_id = first
    assert state(ctx)[0] == "delivering" and receipt(ctx)["state"] == "retrying" and pane.keys == []


def test_a_cause_that_no_waiting_mends_ends_the_tries_at_once(tmp_path, monkeypatch):
    monkeypatch.setattr(redelivery, "NOT_DELIVERED_FINAL", frozenset({"scrolled"}))
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    answer(ctx, item, "2")
    assert state(ctx) == ("undelivered", None, "not_delivered") and notices(ctx) == []
    assert turn(ctx, NOTICE_AFTER_S) == [] and len(notices(ctx)) == 1
    assert audit(ctx, "answer-wait") == [] and [one["tries"] for one in audit(ctx, "answer-undelivered")] == [1]


def ended(tmp_path, monkeypatch):
    monkeypatch.setattr(redelivery, "NOT_DELIVERED_FINAL", frozenset({"scrolled"}))
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    answer(ctx, item, "2")
    monkeypatch.setattr(redelivery, "NOT_DELIVERED_FINAL", frozenset())
    assert turn(ctx, NOTICE_AFTER_S) == []
    [notice] = notices(ctx)
    return ctx, pane, notice


def test_try_again_on_the_notice_sends_the_same_answer_for_another_ten_minutes(tmp_path, monkeypatch):
    ctx, pane, notice = ended(tmp_path, monkeypatch)
    pane.mode = "0"
    assert act(ctx, notice["id"], "redeliver") == (200, {"item_id": ID, "state": "delivering"})
    assert state(ctx) == ("delivering", None, None) and receipt(ctx)["state"] == "retrying"
    assert get_item(ctx.db, notice["id"])["state"] == "cleared" and notices(ctx) == []
    assert wait(ctx)["next_at"] == wait(ctx)["first_at"] == ctx.clock.now() and wait(ctx)["tries"] == 0
    assert [(one["verdict"], one["target"]) for one in audit(ctx, "answer-redeliver")] == [("redeliver", ID)]
    assert turn(ctx) == [ID] and pane.keys == ["Down", "Enter"]      # the first try at once, the answer the same
    assert receipt(ctx)["state"] == "recorded" and state(ctx)[0] == "answered"
    assert act(ctx, notice["id"], "redeliver")[1]["error"]["code"] == "item_changed"


def test_answer_differently_on_the_notice_opens_the_question_again_by_his_own_act(tmp_path, monkeypatch):
    ctx, pane, notice = ended(tmp_path, monkeypatch)
    assert act(ctx, notice["id"], "reanswer") == (200, {"item_id": ID, "state": "open"})
    assert state(ctx) == ("open", "blocking", None) and wait(ctx) is None and notices(ctx) == []
    assert receipt(ctx)["state"] == "undelivered"                    # the earlier answer's own line stands
    pane.mode = "0"
    status, _ = answer(ctx, get_item(ctx.db, ID), "3")
    assert status == 202 and pane.keys == ["Down", "Down", "Enter"] and state(ctx)[0] == "answered"


def test_the_notices_acts_refuse_what_is_no_such_notice_and_a_body_out_of_form(tmp_path, monkeypatch):
    ctx, pane, notice = ended(tmp_path, monkeypatch)
    assert act(ctx, ID, "redeliver")[1]["error"]["code"] == "not_found"          # the question is no notice
    assert act(ctx, "pipe:not-delivered:7", "reanswer")[1]["error"]["code"] == "not_found"
    assert act(ctx, notice["id"], "redeliver", more=1)[1]["error"]["code"] == "malformed"
    assert state(ctx)[0] == "undelivered" and len(notices(ctx)) == 1


def test_a_question_that_goes_while_its_notice_stands_clears_the_notice(tmp_path, monkeypatch):
    ctx, pane, notice = ended(tmp_path, monkeypatch)
    pane.mode = "0"
    pane.choose(1)                                                   # answered at the terminal after the tries ended
    from agent_inbox.readers import claudenative
    from tests.helpers import CTX_NOW
    from tests.test_claudenative import SID, lines
    ctx.pinative.now = {SID: (claudenative.judge(lines(*pane.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    assert turn(ctx, 1) == [] and wait(ctx) is None
    assert get_item(ctx.db, notice["id"])["state"] == "cleared" and notices(ctx) == []
    assert receipt(ctx) == {**receipt(ctx), "state": "undelivered", "code": "resolved",
                            "text": "Not delivered: the question was answered or changed; your answer 2 was not applied"}


# A hold that takes no word of John's back: a restart, the kill switch, a pause.

def held(tmp_path):
    """An answer accepted and still in its hold."""
    ctx, pane, item = made(tmp_path)
    status, _ = answer(ctx, item, "2", hold_ms=5000, settle=False)
    assert status == 202 and state(ctx)[0] == "held"
    return ctx, pane


def test_a_hold_that_a_restart_drops_is_queued_again_and_never_ends_not_sent(tmp_path):
    ctx, pane = held(tmp_path)
    assert ctx.holds.drop_pending_at_start(ctx.clock.now()) == 1
    assert state(ctx) == ("delivering", None, None)
    assert receipt(ctx) == {**receipt(ctx), "state": "retrying", "code": "restart",
                            "text": "Answered 2, not delivered yet: the gateway restarted; trying again"}
    assert turn(ctx, DELAYS_S[0]) == [ID] and pane.keys == ["Down", "Enter"]
    assert receipt(ctx)["state"] == "recorded" and state(ctx)[0] == "answered"


def test_an_answer_that_falls_due_under_the_kill_switch_is_kept_until_it_is_lifted(tmp_path):
    ctx, pane = held(tmp_path)
    ctx.cfg.kill_switch_path.write_text("")
    ctx.clock.advance(6)
    run(ctx.holds.tick(ctx.clock.now()))
    assert state(ctx) == ("delivering", None, None) and pane.keys == []
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("retrying", "writes_disabled")
    assert turn(ctx, DELAYS_S[0]) == [ID] and pane.keys == []        # tried, and refused by the switch again: kept on
    assert wait(ctx)["tries"] == 2 and state(ctx)[0] == "delivering"
    ctx.cfg.kill_switch_path.unlink()
    assert turn(ctx, DELAYS_S[1]) == [ID] and pane.keys == ["Down", "Enter"] and state(ctx)[0] == "answered"


def test_an_answer_to_a_session_whose_answers_are_paused_is_kept_and_no_key_is_sent(tmp_path, monkeypatch):
    ctx, pane = held(tmp_path)
    monkeypatch.setattr(ctx.switches, "target_paused", lambda session_id, now: True)
    ctx.clock.advance(6)
    run(ctx.holds.tick(ctx.clock.now()))
    assert state(ctx) == ("delivering", None, None) and pane.keys == []
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("retrying", "target_paused")
    assert turn(ctx, DELAYS_S[0]) == [ID] and pane.keys == [] and wait(ctx)["tries"] == 2
    monkeypatch.setattr(ctx.switches, "target_paused", lambda session_id, now: False)
    assert turn(ctx, DELAYS_S[1]) == [ID] and pane.keys == ["Down", "Enter"] and state(ctx)[0] == "answered"


# The development fleet's `undelivered=` (C4.6; the coordinator's task of 2026-12-01): the development gateway keeps
# a tap's answer to a fixture session from its executor for the cause that `dev-fleet set` named, so that a browser
# case can see the notice and its two acts. Production reads nothing of it.

def fleet_says(ctx, held, *, development=True):
    """The context's state with a fleet.json that lists the session and holds `held`, title to cause; and, with
    `development`, the context made the development gateway's."""
    from tests.test_claude_answer import SID
    where = ctx.cfg.state_dir / "fleet"
    where.mkdir(exist_ok=True)
    doc = {"sessions": [{"id": SID, "title": "claude-work"}], **({"undelivered": held} if held else {})}
    (where / "fleet.json").write_text(json.dumps(doc))
    if development:
        ctx.cfg = dataclasses.replace(ctx.cfg, env="dev")


def test_the_fleets_word_ends_a_fixture_sessions_answer_at_once_and_the_notices_acts_then_work(tmp_path):
    assert (DELAYS_S, EVERY_S, WINDOW_S) == ((5.0, 15.0, 30.0), 30.0, 600.0)     # production's schedule, as it was
    ctx, pane, item = made(tmp_path)
    fleet_says(ctx, {"claude-work": "at_terminal"})
    status, _ = answer(ctx, item, "2")
    assert status == 202 and pane.keys == [] and pane.calls == []    # the executor was not called: nothing looked
    assert state(ctx) == ("undelivered", None, "not_delivered")
    assert receipt(ctx) == {**receipt(ctx), "state": "undelivered", "code": "at_terminal",
                            "text": "Not delivered: answer at the terminal"}
    assert turn(ctx, NOTICE_AFTER_S) == []
    [notice] = notices(ctx)
    assert (notice["notice_action"], notice["about"]) == ("undelivered", {"item_id": ID, "key": "2"})
    assert notice["ask"] == "Your answer 2 to claude-work was not delivered: answer at the terminal"
    # Try again while the word stands: the same end, in a notice of its own
    assert act(ctx, notice["id"], "redeliver") == (200, {"item_id": ID, "state": "delivering"})
    assert turn(ctx) == [ID] and pane.keys == [] and state(ctx)[0] == "undelivered"
    assert turn(ctx, NOTICE_AFTER_S) == []
    [again] = notices(ctx)
    assert again["id"] != notice["id"]
    # Answer differently: the question is open again, and with the word taken back its answer is delivered
    assert act(ctx, again["id"], "reanswer") == (200, {"item_id": ID, "state": "open"})
    fleet_says(ctx, {})
    status, _ = answer(ctx, get_item(ctx.db, ID), "3")
    assert status == 202 and pane.keys == ["Down", "Down", "Enter"] and state(ctx)[0] == "answered"


def test_try_again_delivers_once_the_fleets_word_is_taken_back(tmp_path):
    ctx, pane, item = made(tmp_path)
    fleet_says(ctx, {"claude-work": "at_terminal"})
    answer(ctx, item, "2")
    assert turn(ctx, NOTICE_AFTER_S) == []
    [notice] = notices(ctx)
    fleet_says(ctx, {})
    assert act(ctx, notice["id"], "redeliver")[0] == 200 and turn(ctx) == [ID]
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "recorded" and state(ctx)[0] == "answered"
    assert notices(ctx) == []


def test_a_cause_that_waiting_mends_is_tried_again_on_productions_own_schedule(tmp_path):
    ctx, pane, item = made(tmp_path)
    fleet_says(ctx, {"claude-work": "box_open"})
    answer(ctx, item, "2")
    assert state(ctx) == ("delivering", None, None) and pane.keys == []
    assert receipt(ctx) == {**receipt(ctx), "state": "retrying", "code": "box_open",
                            "text": "Answered 2, not delivered yet: a box is open in the session; trying again"}
    assert wait(ctx)["next_at"] == ctx.clock.now() + DELAYS_S[0]
    assert turn(ctx, DELAYS_S[0]) == [ID] and pane.keys == [] and wait(ctx)["tries"] == 2
    assert wait(ctx)["next_at"] == ctx.clock.now() + DELAYS_S[1]
    fleet_says(ctx, {})
    assert turn(ctx, DELAYS_S[1]) == [ID] and pane.keys == ["Down", "Enter"] and state(ctx)[0] == "answered"


def test_production_sends_the_answer_whatever_a_fleet_file_under_its_state_says(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert ctx.cfg.env == "prod"
    fleet_says(ctx, {"claude-work": "at_terminal"}, development=False)
    status, _ = answer(ctx, item, "2")
    assert status == 202 and pane.keys == ["Down", "Enter"] and state(ctx)[0] == "answered" and notices(ctx) == []


def test_an_undo_inside_the_hold_still_takes_the_answer_back(tmp_path):
    ctx, pane = held(tmp_path)
    hold_id = get_item(ctx.db, ID)["answer"]["hold_id"]

    assert ctx.holds.cancel(hold_id, ctx.device, ctx.clock.now())["state"] == "cancelled"
    assert state(ctx) == ("open", "blocking", None) and wait(ctx) is None and pane.keys == []


def test_an_uncertain_answer_is_never_sent_again(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.result = lambda label: {"type": "user", "message": {"role": "user", "content": []}}  # Enter, then no result
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and state(ctx)[0] == "uncertain" and wait(ctx) is None
    assert turn(ctx, 3600) == [] and pane.keys == ["Down", "Enter"]


def test_a_start_past_the_window_gives_a_kept_answer_one_try_more(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    answer(ctx, item, "2")
    pane.mode = "0"
    ctx.clock.advance(WINDOW_S * 3)                                  # the gateway was down for half an hour

    async def first_look():
        redo = Redelivery(ctx)
        begun = await redo.tick()
        await redo.settled()
        return begun
    assert run(first_look()) == [ID] and pane.keys == ["Down", "Enter"] and state(ctx)[0] == "answered"
