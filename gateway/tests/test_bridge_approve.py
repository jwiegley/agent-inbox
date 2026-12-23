"""Auto-approve takes a question of Pi's question bridge (CC-222; John's J246 of 2026-12-20: "Why would the gateway
refuse direct-bridge questions? It should not. Protected questions I can understand, but auto-allow means
auto-allow."). By the predicate that it takes any question by (C8.22), a bridge question that one tap answers is
answered by the gateway itself, delivered through the bridge as a device's tap is, and audited as APPROVE_OP;
pi-goal-x's questions through the bridge stay John's (C8.29), and so does a protected one while Auto-approve's
second box is off (J247). The recheck before the bridge's attempt asks the write switches alone of the gateway's
own pseudo device, and the roster and the switches of every other writer (`Holds.write_refusal`; the coordinator's
ruling of 2026-12-20). The session's record and its broker are scripted as `tests.test_bridge_tap` scripts them;
every word here is made up."""
import copy
import json
import logging
import uuid

import pytest

from agent_inbox import questionbridge, questionowners, settings
from agent_inbox.clock import ts
from agent_inbox.executors import direct as executor
from agent_inbox.executors import ownsubmit
from agent_inbox.executors.ownsubmit import APPROVE_OP, approve_only
from agent_inbox.limits import make_kill_switch
from agent_inbox.pairing import revoke_device
from agent_inbox.readers.catalog import HostState
from agent_inbox.receipts import GATEWAY_DEVICE, new_receipt
from agent_inbox.shape import piask
from agent_inbox.store import get_item, put_item, txn
from tests.helpers import enrol, events, make_ctx, run, until
from tests.test_bridge_tap import GOAL_DRAFT, PI, TASK_LIST, bridged, item_id, made, question, shaped, spec_of, tap

pytestmark = pytest.mark.usefixtures("no_waits")

APPROVAL = spec_of("ask_user", question("Shall I go on with the plan as written?", ("Approve", "Reject")))
REVERSED = spec_of("ask_user", question("Shall I go on with the plan as written?", ("No, hold on", "Yes, proceed")))
# pi-ask-user's question of Yes and No that also takes his typed words, as its questions do unless the call says not
# (CC-226; John's J252): one tap answers it, so it carries its options, and the predicate reads them (J246)
FREEFORM = spec_of("ask_user", question("Shall I go on with the plan as written?", ("Yes", "No"), allowFreeform=True))
# pi-goal-x's questionnaire through the bridge, one question of one choice whose labels the predicate would take
QUESTIONNAIRE = spec_of("goal_questionnaire", question("Shall the goal keep its fixture tasks?", ("Yes", "No")))


def switch(ctx, on, by="7c1e2b9a40d3"):
    """Auto-approve put on or off in the store, as its call does it for the device `by`."""
    return settings.set_auto_approve(ctx.db, on, by, ctx.clock.now())


def tick(ctx):
    """One tick of the engine, and every answer of the gateway's own that it handed on, carried to its end."""
    async def go():
        await ctx.engine.tick()
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())


def approving(tmp_path, owner="ask_user", spec=APPROVAL, *, on=True, **hosts):
    """A context whose engine has ticked once over the bridge's question, Auto-approve `on` before it:
    `(ctx, pane, item)`, the item as the store then holds it. `ctx.device` is an enrolled device."""
    ctx, pane = bridged(tmp_path, owner, spec, **hosts)
    if on:
        switch(ctx, True)
    tick(ctx)
    ctx.device = enrol(ctx)
    return ctx, pane, get_item(ctx.db, item_id(pane))


def records(ctx, op):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq",
                                                              (op,))]


def versions(ctx, target):
    rows = ctx.db.execute("SELECT data FROM events WHERE type = 'item' AND target = ? ORDER BY seq", (target,))
    return [(one["state"], one["stream"]) for one in (json.loads(row["data"]) for row in rows)]


def taken_and_stood(ctx, item, stand):
    """`item` taken by the gateway while the switches let it, and then, before its answer is carried, the kill
    switch, the breaker or the session's pause stood up, as `stand` says; its answer then carried to its end."""
    async def go():
        with txn(ctx.db):
            taken = ownsubmit.take(ctx, get_item(ctx.db, item["id"]), ctx.clock.now())
            stored = put_item(ctx.db, taken, ctx.clock.now(), ctx.tag_key)
        if stand == "kill_switch":
            assert make_kill_switch(ctx.cfg)
        elif stand == "breaker":
            for _ in range(3):
                ctx.switches.note_digest_mismatch(ctx.clock.now())
        else:
            for _ in range(3):
                ctx.switches.note_refusal(PI.id, ctx.clock.now())
            assert ctx.switches.target_paused(PI.id, ctx.clock.now())
        ownsubmit.dispatch(ctx, stored)
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())


# The gateway's own approval, through the bridge.

def test_a_bridge_question_of_approval_is_answered_by_the_gateway_through_the_bridge_and_audited(tmp_path):
    ctx, pane, item = approving(tmp_path)
    assert pane.calls == ["describe", "submit"] and pane.submitted == [[{"choices": ["1"]}]] and pane.keys == []
    assert pane.result() == "User answered: Approve"
    answer = item["answer"]
    assert (item["state"], item["stream"], answer["by"], answer["device_id"], answer["choice"], answer["hold_id"],
            answer["receipt"]["state"]) == ("answered", None, "policy", None, "1", None, "recorded")
    assert item["reason"]["text"].startswith("Auto-approved 1 \u00b7 ")
    # Never open, so no row and no count: taken `sending`, then the bridge's own `Pi accepted` (C11.2), then answered.
    assert versions(ctx, item["id"]) == [("sending", None), ("sending", None), ("answered", None)]
    codes = [json.loads(row["data"])["answer"]["receipt"]["code"] for row in ctx.db.execute(
        "SELECT data FROM events WHERE type = 'item' AND target = ? ORDER BY seq", (item["id"],))]
    assert codes[1] == "pi_accepted"
    (accepted,) = records(ctx, APPROVE_OP)
    assert {key: accepted[key] for key in ("device_id", "answer_id", "target", "verdict", "tries")} == {
        "device_id": GATEWAY_DEVICE, "answer_id": answer["answer_id"], "target": item["id"], "verdict": "accepted",
        "tries": 1}
    assert [(one["device_id"], one["status"]) for one in records(ctx, "native-answer")] == [
        (GATEWAY_DEVICE, "calling"), (GATEWAY_DEVICE, "answered")]
    assert "Approve" not in json.dumps(records(ctx, APPROVE_OP) + records(ctx, "native-answer"))
    tick(ctx)
    tick(ctx)
    assert len(records(ctx, APPROVE_OP)) == 1 and pane.submitted == [[{"choices": ["1"]}]]


def test_the_approving_option_is_taken_wherever_it_stands(tmp_path):
    ctx, pane, item = approving(tmp_path, spec=REVERSED)
    assert pane.submitted == [[{"choices": ["2"]}]] and pane.result() == "User answered: Yes, proceed"
    assert (item["state"], item["answer"]["choice"]) == ("answered", "2")


def test_while_it_is_off_a_bridge_approval_comes_to_him_with_its_buttons(tmp_path):
    ctx, pane, item = approving(tmp_path, on=False)
    assert (item["state"], item["stream"], item["answer"]) == ("open", "blocking", None)
    assert all(one["enabled"] for one in item["options"]) and pane.calls == [] and records(ctx, APPROVE_OP) == []
    assert tap(ctx, item, "1")[1]["settled"]["state"] == "recorded"  # and his own tap answers it, as his
    assert get_item(ctx.db, item["id"])["answer"]["by"] == "app"


def test_a_bridge_question_open_when_it_is_turned_on_is_taken_at_the_next_tick(tmp_path):
    ctx, pane, item = approving(tmp_path, on=False)
    switch(ctx, True)
    tick(ctx)
    assert pane.submitted == [[{"choices": ["1"]}]] and get_item(ctx.db, item["id"])["answer"]["by"] == "policy"


def test_a_risky_bridge_approval_is_taken_as_a_risky_question_is(tmp_path):
    # No owner's floor makes a bridge question of approval risky by itself: pi-goal-x's two that are risky are never
    # taken. A risky one is taken all the same, by the level that the rule names, and delivered as a routine one is.
    ctx, pane, item = approving(tmp_path, on=False)
    risky = {**item, "risk": {**item["risk"], "level": "risky", "rule": "prose-yesno"}}
    assert approve_only(risky) == "1"
    switch(ctx, True)

    async def go():
        with txn(ctx.db):
            taken = ownsubmit.take(ctx, risky, ctx.clock.now())
            stored = put_item(ctx.db, taken, ctx.clock.now(), ctx.tag_key)
        ownsubmit.dispatch(ctx, stored)
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())
    assert pane.submitted == [[{"choices": ["1"]}]]
    assert (get_item(ctx.db, item["id"])["state"], len(records(ctx, APPROVE_OP))) == ("answered", 1)


def test_pi_wardens_question_is_protected_and_stays_his_while_auto_approve_alone_is_on(tmp_path):
    ctx, pane, item = approving(tmp_path, "warden", None)
    assert (item["state"], item["risk"]["level"], item["answer"]) == ("open", "protected", None)
    assert pane.calls == [] and records(ctx, APPROVE_OP) == []
    assert approve_only(item) is None                                 # by its level alone: Allow once approves
    assert approve_only({**item, "risk": {**item["risk"], "level": "risky"}}) == "1"


def test_a_routine_yes_or_no_question_that_takes_typed_words_too_is_taken_while_auto_approve_is_on(tmp_path):
    # CC-226's brief: more ask_user questions carry two options now, and Auto-approve takes those whose labels
    # approve and decline, as intended. The approval is the choice alone, with no words of anyone's.
    ctx, pane, item = approving(tmp_path, spec=FREEFORM)
    assert pane.calls == ["describe", "submit"] and pane.submitted == [[{"choices": ["1"]}]] and pane.keys == []
    assert pane.result() == "User answered: Yes"
    assert (item["state"], item["stream"], item["risk"]["level"], item["answer"]["by"], item["answer"]["device_id"],
            item["answer"]["choice"]) == ("answered", None, "routine", "policy", None, "1")
    (accepted,) = records(ctx, APPROVE_OP)
    assert (accepted["device_id"], accepted["target"], accepted["verdict"]) == (GATEWAY_DEVICE, item["id"], "accepted")


def test_while_it_is_off_such_a_question_comes_to_him_with_its_two_buttons(tmp_path):
    ctx, pane, item = approving(tmp_path, spec=FREEFORM, on=False)
    assert (item["state"], item["stream"], item["answer"], pane.calls) == ("open", "blocking", None, [])
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [
        ("1", "Yes", True), ("2", "No", True)]
    assert records(ctx, APPROVE_OP) == []


def test_a_goal_question_of_one_choice_that_takes_typed_words_is_one_taps_and_never_auto_approves(tmp_path):
    # pi-goal-x's questionnaire takes his words unless its call says not (`allow_custom`): such a question of one
    # choice carries its options since CC-226, and stays his all the same (BRIDGE_TAKEN; C8.29).
    spec = spec_of("goal_questionnaire", question("Shall the goal keep its fixture tasks?", ("Yes", "No"),
                                                  allowFreeform=True))
    ctx, pane, item = approving(tmp_path, "goal_questionnaire", spec)
    assert [one["label"] for one in item["options"]] == ["Yes", "No"] and item["risk"]["level"] == "routine"
    assert (item["state"], item["answer"], pane.calls, records(ctx, APPROVE_OP)) == ("open", None, [], [])


def test_pi_goal_xs_questions_through_the_bridge_are_never_taken_by_their_labels(tmp_path):
    # Never by the labels' rule (C8.29): since CC-226 (J254) its two confirmations are taken by their Confirm alone,
    # below, and a question of Yes and No is no such one, whatever its owner.
    ctx, pane, item = approving(tmp_path, "goal_questionnaire", QUESTIONNAIRE)
    assert [one["label"] for one in item["options"]] == ["Yes", "No"] and item["risk"]["level"] == "routine"
    assert (item["state"], item["answer"], pane.calls, records(ctx, APPROVE_OP)) == ("open", None, [], [])

    def owned_by(owner):
        return {**item, "direct": {**item["direct"], "spec": {**item["direct"]["spec"], "owner": owner}}}
    assert approve_only(owned_by("ask_user")) == approve_only(owned_by("warden")) == "1"  # the owner alone keeps it his
    for owner in ("propose_goal_draft", "goal_questionnaire", "set_goal_tasks", "someone_new"):
        assert approve_only(owned_by(owner)) is None, owner
    for broken in ({"spec": None}, {}, "direct", {"spec": "owner"}, []):
        assert approve_only({**item, "direct": broken}) is None, broken
    assert ownsubmit.BRIDGE_TAKEN == ("ask_user", "warden")


# The recheck before the bridge's attempt (the coordinator's ruling of 2026-12-20 on CC-222's part 2).

def test_the_recheck_asks_the_roster_of_every_writer_but_the_gateways_own_and_the_switches_of_all(tmp_path):
    ctx = make_ctx(tmp_path)
    device, now = enrol(ctx), ctx.clock.now()
    assert ctx.holds.write_refusal(device, now) is None and ctx.holds.write_refusal(GATEWAY_DEVICE, now) is None
    assert ctx.holds.write_refusal("0123456789ab", now) == "revoked"  # an id that the roster holds no device under
    assert ctx.holds.write_refusal("Gateway", now) == "revoked" and ctx.holds.write_refusal("gateway ", now) == "revoked"
    revoke_device(ctx.db, device, now)
    assert ctx.holds.write_refusal(device, now) == "revoked"
    assert make_kill_switch(ctx.cfg)
    assert ctx.holds.write_refusal(GATEWAY_DEVICE, now) == "not_sent" and ctx.holds.write_refusal(device, now) == "revoked"


def test_a_devices_tap_whose_device_is_revoked_before_the_send_is_still_refused_as_revoked(tmp_path, monkeypatch):
    ctx, pane, item = made(tmp_path)
    record_now = executor.live_record

    async def revoking(c, session, host):  # after the hold fell due and before the recheck, as a revoke can come
        revoke_device(c.db, c.device, c.clock.now())
        return await record_now(c, session, host)
    monkeypatch.setattr(executor, "live_record", revoking)
    status, said = tap(ctx, item, "1")
    assert status == 202
    assert (said["settled"]["state"], said["settled"]["code"]) == ("refused", "not_sent")
    assert pane.calls == ["describe"] and pane.submitted == [] and pane.result() is None


def test_a_bridge_answer_under_an_id_that_the_roster_holds_no_device_under_is_not_sent(tmp_path):
    ctx, pane, item = made(tmp_path)
    unknown, answer_id, now = "0123456789ab", str(uuid.uuid4()), ctx.clock.now()
    receipt = new_receipt("sending", None, "Sending 1", now)
    held = {"answer_id": answer_id, "by": "app", "device_id": unknown, "via": None, "path": "screen", "choice": "1",
            "choices": None, "condition": None, "text": None, "given_at": ts(now), "hold_id": None, "due_at": None,
            "receipt": receipt, "decision": None}
    with txn(ctx.db):
        stored = put_item(ctx.db, {**item, "state": "sending", "stream": None, "answer": held}, now, ctx.tag_key)
    write = {"answer_id": answer_id, "device_id": unknown, "choice": "1", "choices": None, "condition": None,
             "path": "screen", "given_at": ts(now), "outbox": False, "display_digest": stored["display_digest"],
             "retry": False}
    said = run(executor.send(ctx, PI, stored, write))
    assert (said["state"], said["code"]) == ("refused", "not_sent")
    assert pane.calls == ["describe"] and pane.submitted == []


# Every recheck but the roster's half stands for the gateway's own answer as for a device's: the kill switch, the
# breaker, and the session's answers paused after the router refused three (13.9), each stood up after the answer was
# taken and before it was carried.
@pytest.mark.parametrize("stand", ["kill_switch", "breaker", "paused"])
def test_the_gateways_own_bridge_answer_is_not_sent_while_the_kill_switch_or_the_breaker_stands(tmp_path, stand):
    ctx, pane, item = approving(tmp_path, on=False)
    switch(ctx, True)
    taken_and_stood(ctx, item, stand)
    left = get_item(ctx.db, item["id"])
    assert pane.calls == ["describe"] and pane.submitted == [] and pane.result() is None
    assert (left["state"], left["answer"]["by"], left["answer"]["receipt"]["state"],
            left["answer"]["receipt"]["code"]) == ("open", "policy", "refused", "not_sent")
    assert len(records(ctx, APPROVE_OP)) == 1 and records(ctx, "native-answer") == []


# pi-warden's question through the bridge with Auto-approve's second box on too (John's J247 of 2026-12-20, "Auto-allow
# even for risky operations"): it is always protected, so the gateway allows it only with both boxes on.

def test_with_both_boxes_on_pi_wardens_question_is_allowed_by_the_gateway_through_the_bridge(tmp_path):
    ctx, pane = bridged(tmp_path, "warden")
    switch(ctx, True)
    settings.set_auto_approve_protected(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    tick(ctx)
    item = get_item(ctx.db, item_id(pane))
    assert pane.calls == ["describe", "submit"] and pane.submitted == [[{"choices": ["1"]}]] and pane.keys == []
    decision, = [one["data"] for one in pane.entries if one.get("customType") == "agent-inbox.decision.v1"]
    assert decision["outcome"] == "allowed" and decision["receipt"]["binding"] == pane.bound
    assert (item["state"], item["risk"]["level"], item["answer"]["by"], item["answer"]["choice"]) == (
        "answered", "protected", "policy", "1")
    (accepted,) = records(ctx, APPROVE_OP)
    assert (accepted["device_id"], accepted["target"], accepted["verdict"]) == (GATEWAY_DEVICE, item["id"], "accepted")


def test_the_second_box_alone_leaves_pi_wardens_question_his(tmp_path):
    ctx, pane = bridged(tmp_path, "warden")
    settings.set_auto_approve_protected(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    tick(ctx)
    item = get_item(ctx.db, item_id(pane))
    assert (item["state"], item["answer"], pane.calls, records(ctx, APPROVE_OP)) == ("open", None, [], [])


# Auto-approve's settings asked again at the last moment before the bridge's attempt (CC-222's second round, P1: the
# coordinator's ruling on inbox-ext's review). `_carry` looks once before it hands the answer on; the bridge's executor
# then awaits the session's live record and the owner's description. A box turned off during either wait leaves the
# gateway's answer not sent, nothing reserved and nothing submitted, a protected one's as a plain one's.

def taken_and_carried(ctx, item):
    """`item` taken by the gateway while the settings let it, and its answer carried to its end."""
    async def go():
        with txn(ctx.db):
            taken = ownsubmit.take(ctx, get_item(ctx.db, item["id"]), ctx.clock.now())
            assert taken is not None, "the settings let the gateway take it"
            stored = put_item(ctx.db, taken, ctx.clock.now(), ctx.tag_key)
        ownsubmit.dispatch(ctx, stored)
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())


def meanwhile(monkeypatch, at, turn_off):
    """`turn_off` run while the bridge's executor awaits `at`: the session's live record, or the owner's description."""
    if at == "record":
        record_now = executor.live_record

        async def reading(c, session, host):
            turn_off()
            return await record_now(c, session, host)
        monkeypatch.setattr(executor, "live_record", reading)
    else:
        exchange = questionbridge.exchange

        async def asking(run_, destination, bound, op, **fields):
            if op == "describe":
                turn_off()
            return await exchange(run_, destination, bound, op, **fields)
        monkeypatch.setattr(questionbridge, "exchange", asking)


def nothing_reserved_or_submitted(ctx, pane, item, caplog):
    left = get_item(ctx.db, item["id"])
    assert pane.calls == ["describe"] and pane.submitted == [] and pane.result() is None
    assert ctx.db.execute("SELECT COUNT(*) FROM meta WHERE key LIKE 'pi_attempt:%'").fetchone()[0] == 0
    assert (left["state"], left["answer"]["by"], left["answer"]["receipt"]["state"],
            left["answer"]["receipt"]["code"]) == ("open", "policy", "refused", "not_sent")
    assert len(records(ctx, APPROVE_OP)) == 1 and records(ctx, "native-answer") == []
    assert [(one["target"], one["answer"]) for one in events(caplog) if one["event"] == "direct.switched_off"] == [
        (item["id"], left["answer"]["answer_id"])]


@pytest.mark.parametrize("at", ["record", "describe"])
def test_auto_approve_turned_off_while_the_bridge_is_asked_leaves_its_answer_not_sent(tmp_path, monkeypatch, caplog,
                                                                                         at):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane, item = approving(tmp_path, on=False)
    assert (item["state"], item["risk"]["level"]) == ("open", "routine")
    switch(ctx, True)
    meanwhile(monkeypatch, at, lambda: switch(ctx, False))
    taken_and_carried(ctx, item)
    nothing_reserved_or_submitted(ctx, pane, item, caplog)


@pytest.mark.parametrize("at", ["record", "describe"])
def test_the_second_box_turned_off_while_the_bridge_is_asked_leaves_a_protected_answer_not_sent(tmp_path, monkeypatch,
                                                                                                   caplog, at):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = bridged(tmp_path, "warden")
    tick(ctx)
    ctx.device = enrol(ctx)
    item = get_item(ctx.db, item_id(pane))
    assert (item["state"], item["risk"]["level"]) == ("open", "protected")
    switch(ctx, True)
    settings.set_auto_approve_protected(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    meanwhile(monkeypatch, at, lambda: settings.set_auto_approve_protected(ctx.db, False, "7c1e2b9a40d3",
                                                                            ctx.clock.now()))
    taken_and_carried(ctx, item)
    nothing_reserved_or_submitted(ctx, pane, item, caplog)
    assert settings.auto_approve_on(ctx.db)                  # Auto-approve stands: its second box alone was turned off


def test_a_devices_tap_is_sent_whatever_the_settings_become_meanwhile(tmp_path, monkeypatch):
    # The recheck is the gateway's own answer's alone: John's tap is his, whatever Auto-approve says.
    ctx, pane, item = made(tmp_path)
    switch(ctx, True)
    meanwhile(monkeypatch, "describe", lambda: switch(ctx, False))
    status, said = tap(ctx, item, "1")
    assert (status, said["settled"]["state"]) == (202, "recorded") and pane.submitted == [[{"choices": ["1"]}]]


# pi-goal-x's confirmations through the bridge (CC-226; John's J254 of 2026-12-21: "I don't even want to see these
# questions at all. Auto-accept should always accept "Confirm" and "Enabled" for these types of questions."). This
# reverses C8.29 for them alone: the goal draft is answered Confirm, its Completion auditor Enabled, by those exact
# titles, at its level, risky, by the first box; the questionnaire never. Any other titles fail closed, and the question
# is shown. (A task list's confirmation was taken by an option titled exactly Confirm, which pi-goal-x never offers,
# until CC-233 took it in its own shape: below.)

def test_auto_approve_answers_a_goal_draft_confirm_and_its_auditor_enabled_through_the_bridge(tmp_path):
    ctx, pane, item = approving(tmp_path, "propose_goal_draft", GOAL_DRAFT)
    assert pane.calls == ["describe", "submit"] and pane.submitted == [[{"choices": ["1"]}, {"choices": ["1"]}]]
    assert pane.outcome() == "created" and pane.keys == []
    assert pane.entries[-1]["message"]["details"]["inbox"]["auditor"] is True
    assert (item["state"], item["stream"], item["risk"]["level"], item["answer"]["by"], item["answer"]["choice"]) == (
        "answered", None, "risky", "policy", "1")
    (accepted,) = records(ctx, APPROVE_OP)
    assert (accepted["device_id"], accepted["target"], accepted["verdict"]) == (GATEWAY_DEVICE, item["id"], "accepted")
    assert not settings.auto_approve_protected_on(ctx.db)  # risky: Auto-approve's first box alone took it


def test_while_auto_approve_is_off_a_goal_draft_comes_to_him_with_its_three_buttons(tmp_path):
    ctx, pane, item = approving(tmp_path, "propose_goal_draft", GOAL_DRAFT, on=False)
    assert (item["state"], item["answer"], pane.calls, records(ctx, APPROVE_OP)) == ("open", None, [], [])
    assert [one["label"] for one in item["options"]] == ["Confirm", "Continue chatting", "Discard draft"]
    assert tap(ctx, item, "2")[1]["settled"]["state"] == "recorded"  # and his own tap answers it, as his
    assert pane.submitted == [[{"choices": ["2"]}, {"choices": ["1"]}]] and pane.outcome() == "continue"


def changed(change):
    """The live goal draft with `change` made to a copy of it."""
    spec = copy.deepcopy(GOAL_DRAFT)
    change(spec)
    return spec


UNTAKEN_GOAL_DRAFTS = {
    "no option titled exactly Confirm": changed(
        lambda s: s["questions"][0]["options"][0].update(title="Confirm draft")),
    "its auditor titled otherwise": changed(lambda s: s["questions"][1].update(question="Auditor")),
    "no option titled exactly Enabled": changed(lambda s: s["questions"][1]["options"][0].update(title="On")),
    "one question, and no auditor": changed(lambda s: s["questions"].pop()),
}


@pytest.mark.parametrize("spec", UNTAKEN_GOAL_DRAFTS.values(), ids=UNTAKEN_GOAL_DRAFTS.keys())
def test_a_goal_draft_without_confirm_or_enabled_by_their_exact_titles_is_never_taken_and_is_shown(tmp_path, spec):
    ctx, pane, item = approving(tmp_path, "propose_goal_draft", spec)
    assert (item["state"], item["stream"], item["answer"], pane.calls, records(ctx, APPROVE_OP)) == (
        "open", "blocking", None, [], [])
    assert approve_only(item) is None


# pi-goal-x's task list's confirmation through the bridge (CC-233; John's J263 of 2026-12-21, his answer "Yes, confirm
# them too" to: "With Auto-approve on, the gateway answers "Confirm task list" itself and you never see the question,
# like goal drafts"). Taken in the one shape that pi-goal-x 0.37.1 asks it (extensions/question-owners.js: one
# question, "Review task list", of "Confirm task list" and "Keep current tasks", nothing beyond one choice; the
# bridge's owner rules hold its options to those, questionowners.ACTIONS), by Confirm task list, at its level, risky,
# by the first box; in any other shape by nobody, and it is shown as it comes.

def test_auto_approve_confirms_a_task_list_through_the_bridge_in_its_one_shape(tmp_path):
    ctx, pane, item = approving(tmp_path, "set_goal_tasks", TASK_LIST)
    assert pane.calls == ["describe", "submit"] and pane.submitted == [[{"choices": ["1"]}]] and pane.keys == []
    assert pane.outcome() == "replaced"
    assert (item["state"], item["stream"], item["risk"]["level"], item["risk"]["rule"], item["answer"]["by"],
            item["answer"]["device_id"], item["answer"]["choice"]) == (
        "answered", None, "risky", "goal-task-list", "policy", None, "1")
    (accepted,) = records(ctx, APPROVE_OP)
    assert (accepted["device_id"], accepted["target"], accepted["verdict"]) == (GATEWAY_DEVICE, item["id"], "accepted")
    assert not settings.auto_approve_protected_on(ctx.db)  # risky: Auto-approve's first box alone took it
    assert approve_only(shaped(TASK_LIST)) == "1"
    # The rule's titles are the owner rules' to the letter; were either changed, this case asks why.
    assert [ownsubmit.TASKS_ASK, list(ownsubmit.TASKS)] == [TASK_LIST["questions"][0]["question"],
                                                            questionowners.ACTIONS["set_goal_tasks"][0]]


def test_while_auto_approve_is_off_a_task_list_is_his_one_tap_poll(tmp_path):
    ctx, pane, item = approving(tmp_path, "set_goal_tasks", TASK_LIST, on=False)
    assert (item["state"], item["stream"], item["answer"], pane.calls, records(ctx, APPROVE_OP)) == (
        "open", "blocking", None, [], [])
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [
        ("1", "Confirm task list", True), ("2", "Keep current tasks", True)]
    assert tap(ctx, item, "2")[1]["settled"]["state"] == "recorded"  # his own tap answers it, as his
    assert pane.submitted == [[{"choices": ["2"]}]] and pane.outcome() == "kept"


def task_list(change):
    """The live task list's confirmation with `change` made to a copy of it."""
    spec = copy.deepcopy(TASK_LIST)
    change(spec)
    return spec


NOT_THE_TASK_LIST = {
    "its question titled otherwise": task_list(lambda s: s["questions"][0].update(question="Replace the task list?")),
    "Confirm task list titled otherwise": task_list(lambda s: s["questions"][0]["options"][0].update(title="Confirm tasks")),
    "Confirm task list titled Confirm": task_list(lambda s: s["questions"][0]["options"][0].update(title="Confirm")),
    "Keep current tasks titled otherwise": task_list(lambda s: s["questions"][0]["options"][1].update(title="Keep tasks")),
    "its options the other way round": task_list(lambda s: s["questions"][0]["options"].reverse()),
    "an extra option": task_list(lambda s: s["questions"][0]["options"].append({"title": "Edit the tasks"})),
    "one option": task_list(lambda s: s["questions"][0]["options"].pop()),
    "typed words allowed": task_list(lambda s: s["questions"][0].update(allowFreeform=True)),
    "a note allowed": task_list(lambda s: s["questions"][0].update(allowComment=True)),
    "a skip allowed": task_list(lambda s: s["questions"][0].update(allowSkip=True)),
    "several choices allowed": task_list(lambda s: s["questions"][0].update(allowMultiple=True)),
    "a second question": task_list(lambda s: s["questions"].append(copy.deepcopy(s["questions"][0]))),
    # The shape whole (CC-233's second round): no heading over it, no description under an option, and every title to
    # the letter and its case.
    "a heading": task_list(lambda s: s.update(heading="Review the plan")),
    "Confirm task list described": task_list(
        lambda s: s["questions"][0]["options"][0].update(description="Also drops finished tasks")),
    "Keep current tasks described": task_list(
        lambda s: s["questions"][0]["options"][1].update(description="Leave the list as it is")),
    "its question in lower case": task_list(lambda s: s["questions"][0].update(question="review task list")),
    "an option in another case": task_list(lambda s: s["questions"][0]["options"][0].update(title="Confirm Task List")),
}


@pytest.mark.parametrize("spec", NOT_THE_TASK_LIST.values(), ids=NOT_THE_TASK_LIST.keys())
def test_a_task_list_in_any_other_shape_is_answered_by_nobody(spec):
    # By the rule's reading of the specification itself, and by the item that the shaper makes of it: each holds alone,
    # whatever the other says (the item's option is its title, as the shaper labels it).
    assert ownsubmit._confirms(TASK_LIST) == ("1", "Confirm task list")
    assert ownsubmit._confirms(spec) is None
    assert approve_only(shaped(spec)) is None


def test_a_task_list_whose_item_does_not_offer_confirm_task_list_as_its_first_option_is_answered_by_nobody():
    # The item's own option, as the shaper keyed it, must be Confirm task list and enabled, whatever the specification
    # says: an item served otherwise is shown as it comes.
    for name, change in (("its first option labelled otherwise", lambda one: one.update(label="Keep current tasks")),
                         ("its first option labelled in another case", lambda one: one.update(label="Confirm Task List")),
                         ("its first option disabled", lambda one: one.update(enabled=False))):
        item = shaped(TASK_LIST)
        change(item["options"][0])
        assert approve_only(item) is None, name


# Every gate of the rule that stands before a confirmation's own titles holds for it as for any question (CC-233's
# second round): pi-goal-x's goal draft and task list are taken where nothing of these stands, and by nobody where one
# does; a protected one by the second box alone.
CONFIRMATIONS = {"task list": TASK_LIST, "goal draft": GOAL_DRAFT}
GATES = {
    "an answer on it": lambda item: item.update(answer={"by": "device"}),
    "returned": lambda item: item["marks"].update(returned=True),
    "still open": lambda item: item["marks"].update(still_open=True),
    "needs the pane": lambda item: item["marks"].update(needs_pane="Needs the pane for now"),
    "sending": lambda item: item.update(state="sending"),
    "a form's step": lambda item: item.update(form={"step": 1, "steps": 2, "review": False, "questions": None}),
    "of no question's kind": lambda item: item.update(kind="notice"),
    "a steward's": lambda item: item["asker"].update(steward="fixture-steward"),
    "protected": lambda item: item["risk"].update(level="protected", rule="vocab:git push"),
}


@pytest.mark.parametrize("gate", GATES.keys())
@pytest.mark.parametrize("which", CONFIRMATIONS.keys())
def test_a_confirmation_is_taken_only_where_every_gate_before_its_titles_holds(which, gate):
    assert approve_only(shaped(CONFIRMATIONS[which])) == "1"
    item = shaped(CONFIRMATIONS[which])
    GATES[gate](item)
    assert approve_only(item) is None
    assert approve_only(item, protected=True) == ("1" if gate == "protected" else None)


@pytest.mark.parametrize("which", CONFIRMATIONS.keys())
def test_a_protected_confirmation_stays_his_with_the_first_box_alone_and_is_taken_with_both(tmp_path, monkeypatch, which):
    # Neither is protected in its one shape today, since no word of the vocabulary stands in its titles: its level here
    # is the test's own, as the shaper's assessment would make it.
    monkeypatch.setattr(piask, "assess", lambda **_: {"level": "protected", "rule": "vocab:git push", "context_word": None})
    owner, spec = CONFIRMATIONS[which]["owner"], CONFIRMATIONS[which]
    ctx, pane, item = approving(tmp_path / "first", owner, spec)
    assert (item["state"], item["risk"]["level"], item["answer"], pane.calls, records(ctx, APPROVE_OP)) == (
        "open", "protected", None, [], [])
    ctx, pane = bridged(tmp_path / "both", owner, spec)
    switch(ctx, True)
    settings.set_auto_approve_protected(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    tick(ctx)
    item = get_item(ctx.db, item_id(pane))
    assert pane.calls == ["describe", "submit"] and pane.submitted == [[{"choices": ["1"]} for _ in spec["questions"]]]
    assert (item["state"], item["risk"]["level"], item["answer"]["by"], item["answer"]["choice"]) == (
        "answered", "protected", "policy", "1")
    assert pane.outcome() == ("replaced" if which == "task list" else "created")


def test_a_task_list_whose_question_is_titled_otherwise_comes_to_him_as_it_comes(tmp_path):
    # Of the shapes above, the one that the bridge's owner rules still let through, which hold the options alone
    # (questionowners.agrees): the gateway takes nothing, and it is his one-tap poll.
    ctx, pane, item = approving(tmp_path, "set_goal_tasks", NOT_THE_TASK_LIST["its question titled otherwise"])
    assert (item["state"], item["stream"], item["answer"], pane.calls, records(ctx, APPROVE_OP)) == (
        "open", "blocking", None, [], [])
    assert [one["label"] for one in item["options"]] == ["Confirm task list", "Keep current tasks"]


def test_a_goal_questionnaire_is_never_taken_whatever_its_titles(tmp_path):
    for name, spec in (
            ("confirm-and-enabled", spec_of("goal_questionnaire", question("Review goal draft", (
                "Confirm", "Continue chatting", "Discard draft")), question(
                    "Completion auditor", ("Enabled", "Disabled")))),
            ("one-question-of-confirm", spec_of("goal_questionnaire", question("Shall the goal go on?", (
                "Confirm", "Stop"))))):
        ctx, pane, item = approving(tmp_path / name, "goal_questionnaire", spec)
        assert (item["state"], item["answer"], pane.calls, records(ctx, APPROVE_OP)) == ("open", None, [], []), name
        assert approve_only(item) is None, name


def test_a_goal_draft_whose_result_pi_warden_shortened_is_answered_and_not_uncertain(tmp_path):
    # CC-253: so one of the first 29 drafts was, on 2026-12-23, its proof in the record 1.2 s after the answer
    ctx, pane, item = approving(tmp_path, "propose_goal_draft", GOAL_DRAFT, on=False)
    whole = pane.goal_draft

    def shortened(answers, receipt):
        said = "[pi-warden: the next 51 lines repeat an earlier goal_questionnaire result - omitted]"
        return {**whole(answers, receipt), "content": [{"type": "text", "text": said}]}
    pane.goal_draft = shortened
    assert tap(ctx, item, "1")[1]["settled"]["state"] == "recorded" and pane.outcome() == "created"


@pytest.mark.parametrize("at", ["record", "describe"])
def test_auto_approve_turned_off_while_the_bridge_is_asked_leaves_a_goal_drafts_approval_not_sent(
        tmp_path, monkeypatch, caplog, at):
    # CC-222's second round stands for it: the bridge's executor asks the settings once more before the attempt.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane, item = approving(tmp_path, "propose_goal_draft", GOAL_DRAFT, on=False)
    switch(ctx, True)
    meanwhile(monkeypatch, at, lambda: switch(ctx, False))
    taken_and_carried(ctx, item)
    nothing_reserved_or_submitted(ctx, pane, item, caplog)


# An answer whose proof the record had not yet when the executor stopped looking for it (CC-237).

def held_back(ctx, pane):
    """The bridge's broker as it is, over a record that shows nothing of what its submit brought until the function
    returned is called: Pi took the answer, and its result came after the executor's last look."""
    submit, kept = ctx.run, []

    async def slow(argv, **more):
        before = len(pane.entries)
        got = await submit(argv, **more)
        kept.extend(pane.entries[before:])
        del pane.entries[before:]
        return got
    ctx.run = slow
    return lambda: pane.entries.extend(kept)


LATE = {"ask_user": APPROVAL, "propose_goal_draft": GOAL_DRAFT, "set_goal_tasks": TASK_LIST}


@pytest.mark.parametrize("by", ["policy", "app"])
@pytest.mark.parametrize("owner", LATE)
def test_an_answer_left_uncertain_is_settled_by_the_proof_that_comes_late_whoever_gave_it(tmp_path, owner, by):
    ctx, pane = bridged(tmp_path, owner, LATE[owner])
    show = held_back(ctx, pane)
    switch(ctx, by == "policy")
    tick(ctx)
    ctx.device = enrol(ctx)
    if by == "app":
        tap(ctx, get_item(ctx.db, item_id(pane)), "1")
    item = get_item(ctx.db, item_id(pane))
    assert (item["state"], item["stream"], item["answer"]["by"]) == ("uncertain", "blocking", by)
    run(executor.reconcile(ctx))
    assert get_item(ctx.db, item["id"])["state"] == "uncertain"                # no proof yet: it stands as it was said
    show()
    run(executor.reconcile(ctx))
    item = get_item(ctx.db, item["id"])
    assert (item["state"], item["stream"], item["answer"]["receipt"]["state"]) == ("answered", None, "recorded")
    assert item["reason"]["text"].startswith("Auto-approved 1" if by == "policy" else "Answered 1")
    assert len(pane.submitted) == 1                                            # read alone: nothing is sent again


@pytest.mark.parametrize("age, settled", [(86400 - 60, True), (86400 + 60, False)], ids=["inside", "past"])
def test_an_answer_left_uncertain_more_than_a_day_ago_is_looked_for_no_more(tmp_path, age, settled):
    """Just inside the day the late proof settles it; past the day it is looked for no more. The hosts' listing is
    the clock's own after the move, so that neither is left alone for a listing gone stale."""
    ctx, pane = bridged(tmp_path, "ask_user", APPROVAL)
    show = held_back(ctx, pane)
    switch(ctx, True)
    tick(ctx)
    show()
    ctx.clock.advance(age)
    ctx.catalog.hosts = lambda: {host: HostState(True, 0.0, ctx.clock.now()) for host in ("hera", "clio")}
    run(executor.reconcile(ctx))
    assert get_item(ctx.db, item_id(pane))["state"] == ("answered" if settled else "uncertain")
