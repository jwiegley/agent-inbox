"""Auto-approve's second box, "Auto-allow even for risky operations" (John's J247 of 2026-12-20; CC-222): a setting
of the gateway's own beside Auto-approve, off until a device sets it, set and read as Auto-approve is, and in force
only while Auto-approve is on; with both on, Auto-approve takes a protected question too, by the same predicate. The
Claude session's dialog is scripted as `tests.test_auto_approve` scripts it; no label of a real question is here."""
import json
import uuid

import pytest

from agent_inbox import settings
from agent_inbox.audit import verify_chain
from agent_inbox.clock import ts
from agent_inbox.executors import ownsubmit
from agent_inbox.executors.ownsubmit import APPROVE_OP, approve_only
from agent_inbox.limits import make_kill_switch
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.store import get_item, meta_set, put_item, txn
from tests.helpers import enrol, make_ctx, run, until
from tests.test_auto_approve import OFF, PLAN, PROTECTED, answers_of, asked, call, made, records, switch, tick, versions
from tests.test_claude_answer import ID

pytestmark = pytest.mark.usefixtures("no_waits")

SECOND = "/v1/settings/auto-approve-protected"


def second(ctx, on, by="7c1e2b9a40d3"):
    """The second box put on or off in the store, as its call does it for the device `by`."""
    return settings.set_auto_approve_protected(ctx.db, on, by, ctx.clock.now())


# The setting.

def test_the_second_box_is_off_until_a_device_sets_it_and_its_call_is_signed_and_audited(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.device = enrol(ctx)
    assert settings.auto_approve_protected(ctx.db) == OFF and not settings.auto_approve_protected_on(ctx.db)
    assert call(ctx, "GET", "/v1/settings") == (200, {"auto_approve": OFF, "auto_approve_protected": OFF})
    write_id = str(uuid.uuid4())
    status, body = call(ctx, "POST", SECOND, {"enabled": True, "write_id": write_id})
    on = {"enabled": True, "changed_at": ts(ctx.clock.now()), "changed_by": ctx.device}
    assert (status, body) == (200, {"auto_approve": OFF, "auto_approve_protected": on})
    assert call(ctx, "GET", "/v1/settings") == (200, {"auto_approve": OFF, "auto_approve_protected": on})
    assert not settings.auto_approve_protected_on(ctx.db)            # set, and in force only while Auto-approve is on
    (record,) = records(ctx, settings.PROTECTED_SET_OP)
    assert settings.PROTECTED_SET_OP == "auto-approve-protected-set" and records(ctx, settings.SET_OP) == []
    assert {key: record[key] for key in ("device_id", "write_id", "verdict", "enabled")} == {
        "device_id": ctx.device, "write_id": write_id, "verdict": "accepted", "enabled": True}
    assert record["signature"] and verify_chain(ctx.db)[:2] == (True, None)
    switch(ctx, True)
    assert settings.auto_approve_protected_on(ctx.db)
    status, body = call(ctx, "POST", SECOND, {"enabled": False, "write_id": str(uuid.uuid4())})
    assert (status, body["auto_approve_protected"]["enabled"], body["auto_approve"]["enabled"]) == (200, False, True)
    assert not settings.auto_approve_protected_on(ctx.db) and settings.auto_approve_on(ctx.db)
    assert [one["enabled"] for one in records(ctx, settings.PROTECTED_SET_OP)] == [True, False]


def test_a_set_of_the_second_box_sends_the_health_frame_to_every_open_stream(tmp_path):
    from agent_inbox.api.app import build_app
    from agent_inbox.health import Health
    from tests.helpers import client_for, signed
    from tests.test_sync import frames
    ctx = make_ctx(tmp_path, "dev")
    ctx.attach_health(Health(ctx))
    ctx.device, other = enrol(ctx), enrol(ctx, 3)
    ctx.keepalive_s = 3600.0                                         # only the bus wakes a stream within the test
    head = ctx.db.execute("SELECT MAX(seq) FROM events").fetchone()[0]
    body = json.dumps({"enabled": True, "write_id": str(uuid.uuid4())}).encode()

    def said(frame):
        assert frame[0] == "event: health"
        health = json.loads(frame[1][6:])
        return health["auto_approve"], health["auto_approve_protected"]

    async def go():
        async with client_for(build_app(ctx)) as client:
            streams = [await signed(client, "GET", "/v1/stream", query=f"after={head}", keyid=device + ".sig",
                                    scalar=scalar, created=int(ctx.clock.now()))
                       for device, scalar in ((ctx.device, 1), (other, 3))]
            for stream in streams:
                first = await frames(stream, 2)
                assert first[0][0] == "event: counts" and said(first[1]) == (OFF, OFF)
            reply = await signed(client, "POST", SECOND, body=body, keyid=other + ".sig", scalar=3,
                                 created=int(ctx.clock.now()), bare=True)
            on = (await reply.json())["auto_approve_protected"]
            assert reply.status == 200
            assert on == {"enabled": True, "changed_at": ts(ctx.clock.now()), "changed_by": other}
            for stream in streams:                                   # the other device's, and the setter's own
                assert [said(frame) for frame in await frames(stream, 1)] == [(OFF, on)]
    run(go())


def test_turning_auto_approve_off_leaves_the_second_box_as_he_set_it_and_takes_it_out_of_force(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.device = enrol(ctx)
    switch(ctx, True)
    second(ctx, True)
    assert settings.auto_approve_protected_on(ctx.db)
    status, body = call(ctx, "POST", "/v1/settings/auto-approve", {"enabled": False, "write_id": str(uuid.uuid4())})
    assert (status, body["auto_approve"]["enabled"], body["auto_approve_protected"]["enabled"]) == (200, False, True)
    assert not settings.auto_approve_protected_on(ctx.db)
    switch(ctx, True)                                                # and on again, as he had chosen
    assert settings.auto_approve_protected_on(ctx.db)


@pytest.mark.parametrize("stand", ["kill_switch", "breaker"])
def test_the_second_box_is_set_on_and_off_while_answers_are_switched_off(tmp_path, stand):
    ctx = make_ctx(tmp_path)
    ctx.device = enrol(ctx)
    if stand == "kill_switch":
        assert make_kill_switch(ctx.cfg)
    else:
        for _ in range(3):
            ctx.switches.note_digest_mismatch(ctx.clock.now())
    for enabled in (True, False):                                    # turning it off always goes through
        status, body = call(ctx, "POST", SECOND, {"enabled": enabled, "write_id": str(uuid.uuid4())})
        assert (status, body["auto_approve_protected"]["enabled"]) == (200, enabled)


@pytest.mark.parametrize("body", [
    {"enabled": True}, {"enabled": True, "write_id": "not-a-uuid"}, {"write_id": "WRITE"},
    {"enabled": "true", "write_id": "WRITE"}, {"enabled": 1, "write_id": "WRITE"},
    {"enabled": None, "write_id": "WRITE"}, [True], "on",
])
def test_a_call_of_the_second_box_out_of_its_form_sets_nothing(tmp_path, body):
    ctx = make_ctx(tmp_path)
    ctx.device = enrol(ctx)
    if isinstance(body, dict):
        body = {key: (str(uuid.uuid4()) if value == "WRITE" else value) for key, value in body.items()}
    status, said = call(ctx, "POST", SECOND, body)
    assert (status, said["error"]["code"]) == (400, "malformed")
    assert settings.auto_approve_protected(ctx.db) == OFF
    assert records(ctx, settings.PROTECTED_SET_OP)[-1]["verdict"] == "refused"


def test_a_write_id_of_the_second_box_is_spent_by_its_first_call(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.device = enrol(ctx)
    body = {"enabled": True, "write_id": str(uuid.uuid4())}
    assert call(ctx, "POST", SECOND, body)[0] == 200
    status, said = call(ctx, "POST", SECOND, {**body, "enabled": False})
    assert (status, said["error"]["code"]) == (400, "malformed")
    assert settings.auto_approve_protected(ctx.db)["enabled"] is True
    status, said = call(ctx, "POST", "/v1/settings/auto-approve", {**body, "enabled": True})   # and by the other's too
    assert (status, said["error"]["code"]) == (400, "malformed") and not settings.auto_approve_on(ctx.db)


def test_a_value_of_the_second_box_out_of_its_form_reads_as_off(tmp_path):
    ctx = make_ctx(tmp_path)
    switch(ctx, True)
    for value in ("{not json", "[]", '{"enabled": "yes"}', '{"enabled": true}', "true",
                  '{"enabled": true, "changed_at": null, "changed_by": null, "more": 1}'):
        with txn(ctx.db):
            meta_set(ctx.db, settings.AUTO_APPROVE_PROTECTED, value)
        assert settings.auto_approve_protected(ctx.db) == OFF and not settings.auto_approve_protected_on(ctx.db)


# A value of either setting that no call wrote reads off, however it says `enabled` (CC-222's second round, P2b): an
# `enabled` counts only with a time of C0.3's and the id of a device, or the gateway's own word, as a call writes them.
ON_AT, BY = "2026-12-20T22:20:05.000Z", "7c1e2b9a40d3"
UNWRITTEN = {
    "no time and no setter": {"enabled": True, "changed_at": None, "changed_by": None},
    "a time and no setter": {"enabled": True, "changed_at": ON_AT, "changed_by": None},
    "a setter and no time": {"enabled": True, "changed_at": None, "changed_by": BY},
    "a time that is no time": {"enabled": True, "changed_at": "yesterday", "changed_by": BY},
    "a time as a number": {"enabled": True, "changed_at": 1797000000, "changed_by": BY},
    "a time of another form": {"enabled": True, "changed_at": "2026-12-20T22:20:05Z", "changed_by": BY},
    "a setter that is no device": {"enabled": True, "changed_at": ON_AT, "changed_by": "phone"},
    "a device id in capitals": {"enabled": True, "changed_at": ON_AT, "changed_by": BY.upper()},
    "a setter that is no text": {"enabled": True, "changed_at": ON_AT, "changed_by": 7},
}


@pytest.mark.parametrize("key", [settings.AUTO_APPROVE, settings.AUTO_APPROVE_PROTECTED])
@pytest.mark.parametrize("value", UNWRITTEN.values(), ids=UNWRITTEN.keys())
def test_an_enabled_value_that_no_call_wrote_reads_off(tmp_path, key, value):
    ctx = make_ctx(tmp_path)
    switch(ctx, True)
    second(ctx, True)
    with txn(ctx.db):
        meta_set(ctx.db, key, json.dumps(value))
    assert settings.every(ctx.db)[key] == OFF and not settings.auto_approve_protected_on(ctx.db)
    assert settings.auto_approve_on(ctx.db) is (key != settings.AUTO_APPROVE)


@pytest.mark.parametrize("key", [settings.AUTO_APPROVE, settings.AUTO_APPROVE_PROTECTED])
def test_a_value_as_a_call_writes_it_reads_as_it_stands_the_gateways_own_word_among_them(tmp_path, key):
    ctx = make_ctx(tmp_path)
    for value in ({"enabled": True, "changed_at": ON_AT, "changed_by": BY},
                  {"enabled": True, "changed_at": ON_AT, "changed_by": GATEWAY_DEVICE},
                  {"enabled": False, "changed_at": ON_AT, "changed_by": BY}):
        with txn(ctx.db):
            meta_set(ctx.db, key, json.dumps(value))
        assert settings.every(ctx.db)[key] == value
    setter = settings.set_auto_approve if key == settings.AUTO_APPROVE else settings.set_auto_approve_protected
    written = setter(ctx.db, True, BY, ctx.clock.now())     # and what a real call writes reads as it stands
    assert settings.every(ctx.db)[key] == written == {"enabled": True, "changed_at": ts(ctx.clock.now()),
                                                      "changed_by": BY}


def test_a_question_stays_his_under_an_enabled_value_that_no_call_wrote(tmp_path):
    ctx, pane = made(tmp_path, on=False)
    with txn(ctx.db):
        meta_set(ctx.db, settings.AUTO_APPROVE, json.dumps(UNWRITTEN["no time and no setter"]))
    tick(ctx)
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"], pane.keys, records(ctx, APPROVE_OP)) == ("open", None, [], [])


def test_health_says_the_second_box_beside_the_first(tmp_path):
    from agent_inbox.health import Health
    ctx = make_ctx(tmp_path)
    health = Health(ctx)
    assert health.snapshot(ctx.clock.now())["auto_approve_protected"] == OFF
    second(ctx, True)
    after = health.snapshot(ctx.clock.now())
    assert (after["auto_approve_protected"]["enabled"], after["auto_approve"]["enabled"]) == (True, False)


# The rule: a protected question, taken only with both boxes on.

def test_the_predicate_names_a_protected_question_only_where_it_is_asked_to(tmp_path):
    item = asked(PROTECTED)
    assert item["risk"]["level"] == "protected"
    assert approve_only(item) is None and approve_only(item, protected=True) == "1"
    unknown = {**item, "risk": {**item["risk"], "level": "critical"}}
    assert approve_only(unknown, protected=True) is None             # a level that this build does not know: never
    assert approve_only({**item, "options": item["options"][:1]}, protected=True) is None  # nor another shape


def test_with_both_boxes_on_a_protected_approval_is_given_by_the_gateway(tmp_path):
    ctx, pane = made(tmp_path, PROTECTED, on=False)
    assert (get_item(ctx.db, ID)["state"], get_item(ctx.db, ID)["risk"]["level"]) == ("open", "protected")
    switch(ctx, True)
    tick(ctx)
    assert pane.keys == [] and pane.open and records(ctx, APPROVE_OP) == []      # Auto-approve alone: his
    second(ctx, True)
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open
    assert answers_of(pane) == {PROTECTED["question"]: "Approve"}
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"]["by"], item["answer"]["choice"]) == ("answered", "policy", "1")
    assert item["reason"]["text"].startswith("Auto-approved 1 \u00b7 ")
    assert len(records(ctx, APPROVE_OP)) == 1 and versions(ctx)[-2:] == [("sending", None), ("answered", None)]


def test_the_second_box_alone_takes_nothing_while_auto_approve_is_off(tmp_path):
    for number, question in enumerate((PROTECTED, PLAN)):
        ctx, pane = made(tmp_path / str(number), question, on=False)
        second(ctx, True)
        tick(ctx)
        tick(ctx)
        item = get_item(ctx.db, ID)
        assert pane.keys == [] and pane.open and (item["state"], item["answer"]) == ("open", None)
        assert records(ctx, APPROVE_OP) == []


def test_a_protected_approval_taken_and_not_yet_begun_is_not_sent_once_the_second_box_is_off(tmp_path):
    ctx, pane = made(tmp_path, PROTECTED, on=False)
    switch(ctx, True)
    second(ctx, True)

    async def go():
        with txn(ctx.db):
            taken = ownsubmit.take(ctx, get_item(ctx.db, ID), ctx.clock.now())
            stored = put_item(ctx.db, taken, ctx.clock.now(), ctx.tag_key)
        ownsubmit.dispatch(ctx, stored)                              # its task is made, and has not begun
        second(ctx, False)
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and pane.open and (item["state"], item["stream"]) == ("open", "blocking")
    assert (item["answer"]["by"], item["answer"]["receipt"]["state"], item["answer"]["receipt"]["code"]) == (
        "policy", "refused", "not_sent")
    assert settings.auto_approve_on(ctx.db)                          # Auto-approve stands; the box it needed did not


def test_a_routine_approval_is_taken_as_ever_whatever_the_second_box_says(tmp_path):
    ctx, pane = made(tmp_path, PLAN, on=False)
    second(ctx, False)
    switch(ctx, True)
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and get_item(ctx.db, ID)["answer"]["by"] == "policy"
    assert json.loads(json.dumps(settings.auto_approve_protected(ctx.db)))["enabled"] is False
