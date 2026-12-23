"""Auto-approve (John's word of 2026-12-03: "a global checkbox labelled 'Auto-approve' which, when checked, will
cause all questions that simply ask for Approval to be automatically approved without presenting them to me"; and
his choice of its scope, "All but protected"; the contracts' C8.22). The setting is the gateway's, one value for
every device, off until a device sets it; while it is on, a session's own question of two options, one that
approves and one that declines, is answered by the gateway itself with the approving one, in the write that would
have opened it, so that it is never in the stream. The terminals are scripted, as `test_claude_answer`'s and
`test_native_answer`'s are; no label of a real question is in this file."""
import dataclasses
import json
import uuid

import pytest

from agent_inbox import settings
from agent_inbox.api.app import build_app
from agent_inbox.api.reads import current_counts
from agent_inbox.audit import verify_chain
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors import native, ownsubmit
from agent_inbox.executors.ownsubmit import APPROVE_OP, approve_only
from agent_inbox.readers import claudenative, codexnative, goaldialogs
from agent_inbox.readers.claudenative import Question
from agent_inbox.readers.pinative import judge
from agent_inbox.limits import make_kill_switch
from agent_inbox.receipts import GATEWAY_DEVICE, as_write
from agent_inbox.shape.claudeask import shape_claude_ask
from agent_inbox.store import get_item, history_page, meta_get, meta_set, put_item, txn
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, make_ctx, run, signed, until
from tests.test_claude_answer import ID, NAME, Dialog, Reader
from tests.test_claudeasks import CLAUDE
from tests.test_claudenative import BASE, CLAUDE_ID, SID, lines
from tests.test_native_answer import ID as PI_ID
from tests.test_native_answer import Catalog, Pane
from tests.test_native_answer import Reader as PiReader
from tests.test_own_submit import tap
from tests.test_piasks import PI
from tests.test_piasks import SID as PI_SID
from tests.test_pinative import lines as pi_lines

OFF = {"enabled": False, "changed_at": None, "changed_by": None}
PLAN = {"question": "Shall I go on with the plan as written?", "header": "Plan", "multiSelect": False,
        "options": [{"label": "Approve", "description": "Go on as written."},
                    {"label": "Reject", "description": "Stop here."}]}
REVERSED = {**PLAN, "options": [{"label": "No, hold on", "description": "Stop here."},
                                {"label": "Yes, proceed", "description": "Go on as written."}]}
PROTECTED = {**PLAN, "question": "Shall I deploy the build as written?"}
THREE = {**PLAN, "options": [*PLAN["options"], {"label": "Later", "description": "Ask again."}]}


pytestmark = pytest.mark.usefixtures("no_waits")


def switch(ctx, on, by="7c1e2b9a40d3"):
    """The setting put on or off in the store, as the call does it for the device `by`."""
    return settings.set_auto_approve(ctx.db, on, by, ctx.clock.now())


def tick(ctx):
    async def go():
        await ctx.engine.tick()
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())


def made(tmp_path, question=PLAN, *, on=True):
    """A context with the setting `on`, whose engine has ticked once over a Claude session's open call of the one
    `question`, the session's pane and transcript scripted: `(ctx, pane)`."""
    ctx = make_ctx(tmp_path / "state")
    pane = Dialog(tmp_path / "claude", question=question)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=str(pane.path))
    ctx.catalog, ctx.pinative = Catalog(session), Reader(tmp_path / "claude")
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (claudenative.judge(lines(*pane.entries), whole=True), CTX_NOW)}
    if on:
        switch(ctx, True)
    tick(ctx)
    ctx.device = enrol(ctx)
    return ctx, pane


def records(ctx, op="native-answer"):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq",
                                                              (op,))]


def versions(ctx, item_id=ID):
    rows = ctx.db.execute("SELECT data FROM events WHERE type = 'item' AND target = ? ORDER BY seq", (item_id,))
    return [(one["state"], one["stream"]) for one in (json.loads(row["data"]) for row in rows)]


def answers_of(pane):
    return pane.entries[-1]["toolUseResult"]["answers"]


# The setting.

def call(ctx, method, path, body=None):
    async def go():
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, method, path, body=b"" if body is None else json.dumps(body).encode(),
                               keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()), bare=True)
            return got.status, await got.json()
    return run(go())


def test_the_setting_is_off_until_a_device_sets_it_and_then_says_who_and_when(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.device = enrol(ctx)
    assert settings.auto_approve(ctx.db) == OFF and not settings.auto_approve_on(ctx.db)
    assert call(ctx, "GET", "/v1/settings") == (200, {"auto_approve": OFF, "auto_approve_protected": OFF})
    write_id = str(uuid.uuid4())
    status, body = call(ctx, "POST", "/v1/settings/auto-approve", {"enabled": True, "write_id": write_id})
    on = {"enabled": True, "changed_at": ts(ctx.clock.now()), "changed_by": ctx.device}
    assert (status, body) == (200, {"auto_approve": on, "auto_approve_protected": OFF})  # the read's body: both (CC-222)
    assert call(ctx, "GET", "/v1/settings") == (200, {"auto_approve": on, "auto_approve_protected": OFF})
    assert settings.auto_approve_on(ctx.db)
    (record,) = records(ctx, "auto-approve-set")
    assert {key: record[key] for key in ("device_id", "write_id", "verdict", "enabled")} == {
        "device_id": ctx.device, "write_id": write_id, "verdict": "accepted", "enabled": True}
    assert record["signature"] and verify_chain(ctx.db)[:2] == (True, None)
    status, body = call(ctx, "POST", "/v1/settings/auto-approve", {"enabled": False, "write_id": str(uuid.uuid4())})
    assert (status, body["auto_approve"]["enabled"]) == (200, False) and not settings.auto_approve_on(ctx.db)
    assert [one["enabled"] for one in records(ctx, "auto-approve-set")] == [True, False]


def test_the_setting_is_kept_in_the_store_and_a_value_out_of_its_form_reads_as_off(tmp_path):
    ctx = make_ctx(tmp_path)
    switch(ctx, True)
    assert json.loads(meta_get(ctx.db, settings.AUTO_APPROVE))["enabled"] is True
    assert settings.auto_approve_on(ctx.db)                          # read from the store at each asking
    whole = '{"enabled": %s, "changed_at": %s, "changed_by": %s}'
    for value in ("{not json", "[]", '{"enabled": "yes"}', '{"enabled": 1}', "true", '{"changed_at": null}',
                  '{"enabled": true}', whole % ("1", "null", "null"), whole % ('"yes"', "null", "null"),
                  whole % ("true", "5", "null"), whole % ("true", "null", "[]"),
                  whole[:-1] % ("true", "null", "null") + ', "more": 1}'):
        with txn(ctx.db):
            meta_set(ctx.db, settings.AUTO_APPROVE, value)
        assert settings.auto_approve(ctx.db) == OFF and not settings.auto_approve_on(ctx.db)


@pytest.mark.parametrize("body", [
    {"enabled": True}, {"enabled": True, "write_id": "not-a-uuid"}, {"write_id": "WRITE"},
    {"enabled": "true", "write_id": "WRITE"}, {"enabled": 1, "write_id": "WRITE"},
    {"enabled": None, "write_id": "WRITE"}, [True], "on",
])
def test_a_call_out_of_its_form_sets_nothing(tmp_path, body):
    ctx = make_ctx(tmp_path)
    ctx.device = enrol(ctx)
    if isinstance(body, dict):
        body = {key: (str(uuid.uuid4()) if value == "WRITE" else value) for key, value in body.items()}
    status, said = call(ctx, "POST", "/v1/settings/auto-approve", body)
    assert (status, said["error"]["code"]) == (400, "malformed")
    assert settings.auto_approve(ctx.db) == OFF and records(ctx, "auto-approve-set")[-1]["verdict"] == "refused"


def test_a_write_id_is_spent_by_its_first_call(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.device = enrol(ctx)
    body = {"enabled": True, "write_id": str(uuid.uuid4())}
    assert call(ctx, "POST", "/v1/settings/auto-approve", body)[0] == 200
    status, said = call(ctx, "POST", "/v1/settings/auto-approve", {**body, "enabled": False})
    assert (status, said["error"]["code"]) == (400, "malformed") and settings.auto_approve_on(ctx.db)


def test_health_says_the_setting_so_that_every_page_hears_a_change(tmp_path):
    from agent_inbox.health import Health
    ctx = make_ctx(tmp_path)
    health = Health(ctx)
    before = health.snapshot(CTX_NOW)
    assert before["auto_approve"] == OFF and list(before)[-5:] == [
        "auto_approve", "auto_approve_protected", "session_flags", "web", "proxy"]   # CC-248's key beside them
    switch(ctx, True)
    after = health.snapshot(CTX_NOW)
    assert after["auto_approve"]["enabled"] is True
    assert {key: value for key, value in after.items() if key != "auto_approve"} == {
        key: value for key, value in before.items() if key != "auto_approve"}


def test_a_set_sends_the_health_frame_to_every_open_stream_the_setting_devices_own_among_them(tmp_path):
    from agent_inbox.health import Health
    from tests.test_sync import frames
    ctx = make_ctx(tmp_path, "dev")
    ctx.attach_health(Health(ctx))
    ctx.device, other = enrol(ctx), enrol(ctx, 3)
    ctx.keepalive_s = 3600.0                                         # only the bus wakes a stream within the test
    head = ctx.db.execute("SELECT MAX(seq) FROM events").fetchone()[0]
    body = json.dumps({"enabled": True, "write_id": str(uuid.uuid4())}).encode()

    def said(frame):
        assert frame[0] == "event: health"
        return json.loads(frame[1][6:])["auto_approve"]

    async def go():
        async with client_for(build_app(ctx)) as client:
            streams = [await signed(client, "GET", "/v1/stream", query=f"after={head}", keyid=device + ".sig",
                                    scalar=scalar, created=int(ctx.clock.now()))
                       for device, scalar in ((ctx.device, 1), (other, 3))]
            for stream in streams:
                first = await frames(stream, 2)
                assert first[0][0] == "event: counts" and said(first[1]) == OFF
            reply = await signed(client, "POST", "/v1/settings/auto-approve", body=body, keyid=other + ".sig",
                                 scalar=3, created=int(ctx.clock.now()), bare=True)
            assert reply.status == 200
            on = (await reply.json())["auto_approve"]                # the POST's body is the GET's, wrapped
            assert on == {"enabled": True, "changed_at": ts(ctx.clock.now()), "changed_by": other}
            for stream in streams:                                   # the other device's, and the setter's own
                assert [said(frame) for frame in await frames(stream, 1)] == [on]
            got = await signed(client, "GET", "/v1/settings", keyid=ctx.device + ".sig", scalar=1,
                               created=int(ctx.clock.now()))
            assert await got.json() == {"auto_approve": on, "auto_approve_protected": OFF}
    run(go())


# The one shape, and each near miss.

def asked(question=PLAN):
    """A Claude call of the one `question` as its shaper makes its item, in its run."""
    call_of = claudenative.Asked("toolu_q", CTX_NOW - 30, (Question(
        question["question"], question["header"],
        tuple((one["label"], one["description"] or None) for one in question["options"]), False),))
    item = shape_claude_ask(CLAUDE, call_of, positron_hosts=(), first_seen=CTX_NOW)
    return {**item, "stream": "blocking"}


def labelled(first, second):
    item = asked()
    return {**item, "options": [{**item["options"][0], "label": first}, {**item["options"][1], "label": second}]}


# The last three of AFFIRMS and of DECLINES are John's of 2026-12-06 (J178, by a tally of the two-option questions the
# rule had left out since he turned Auto-approve on: "Ready / Defer", "Prepare / Wait", "Run / Stop", "Run / Pause",
# "Allow / Do not"). The last of DECLINES is "Don't" with a typographic apostrophe. The last two of AFFIRMS are his of
# 2026-12-08 (J193; CC-173): "auto-answer not just questions of 'approve or not' but also those that ask 'authorize
# or not'", in its two spellings. The last four of DECLINES are his of 2026-12-08 too (J194; CC-175): asked which
# declining words the rule should gain, of the four that CC-173 had noted, he answered "All four (Recommended)".
AFFIRMS = ("Approve", "Yes", "Proceed", "Allow", "Go ahead", "Confirm", "Continue", "OK", "Accept", "Ready", "Run",
           "Prepare", "Authorize", "Authorise")
DECLINES = ("No", "Deny", "Reject", "Cancel", "Hold", "Wait", "Not yet", "Decline", "Stop", "Skip", "Abort", "Defer",
            "Pause", "Do not", "Don't", "Don\u2019t", "Refuse", "Not now", "Stay", "Later")


def test_the_predicate_takes_a_question_of_two_one_that_approves_and_one_that_declines():
    item = asked()
    assert [(one["key"], one["enabled"]) for one in item["options"]] == [("1", True), ("2", True)]
    assert (item["form"], item["risk"]["level"], item["marks"]["needs_pane"]) == (None, "routine", None)
    assert approve_only(item) == "1"
    assert approve_only(asked(REVERSED)) == "2"                      # in either order: the key of the one that approves
    assert approve_only({**item, "positron": True}) == "1"
    assert approve_only({**item, "risk": {**item["risk"], "level": "risky", "rule": "prose-yesno"}}) == "1"


@pytest.mark.parametrize("affirm", AFFIRMS)
@pytest.mark.parametrize("decline", DECLINES)
def test_every_word_of_the_two_lists_is_read_at_a_labels_start_whatever_its_case(affirm, decline):
    assert approve_only(labelled(affirm, decline)) == "1"
    assert approve_only(labelled(decline.upper() + ", for now", affirm.lower() + " as written")) == "2"


def test_no_word_is_of_both_lists_and_a_label_that_read_as_both_would_be_no_ones(monkeypatch):
    assert not any(ownsubmit._DECLINES.match(word) for word in ownsubmit.APPROVING)
    assert not any(ownsubmit._APPROVES.match(word) for word in ownsubmit.DECLINING)
    assert (len(ownsubmit.APPROVING), len(ownsubmit.DECLINING)) == (len(AFFIRMS), len(DECLINES)) == (14, 20)
    assert ownsubmit.DECLINING[-4:] == ("refuse", "not now", "stay", "later")  # J194's four, and APPROVING as it was
    assert ownsubmit.APPROVING == tuple(word.lower() for word in AFFIRMS)
    assert ownsubmit.APPROVING[-2:] == ("authorize", "authorise")              # J193's two, and DECLINING as it was
    assert ownsubmit.DECLINING == tuple(word.lower() for word in DECLINES)
    assert approve_only(labelled("Yes", "Something else")) is None
    # J178's words begin a label and end there: a choice between two things to run is no approval, nor is "Do it" a decline
    assert approve_only(labelled("Run the first", "Run the second")) is None
    assert approve_only(labelled("Ready", "Do it later")) is None
    assert approve_only(labelled("Running late", "Wait")) is None and approve_only(labelled("Readying", "Defer")) is None
    assert approve_only(labelled("Ready: start it", "Defer")) == "1" and approve_only(labelled("Do not allow it", "Allow it")) == "2"
    monkeypatch.setattr(ownsubmit, "_DECLINES", ownsubmit._begins(("yes",)))   # were a word ever in both lists
    assert approve_only(labelled("Yes", "Something else")) is None
    monkeypatch.setattr(ownsubmit, "_DECLINES", ownsubmit._begins(("no", "yes")))
    assert approve_only(labelled("No", "Yes")) is None               # two that decline, one of which approves too
    monkeypatch.setattr(ownsubmit, "_DECLINES", ownsubmit._begins(ownsubmit.DECLINING))
    monkeypatch.setattr(ownsubmit, "_APPROVES", ownsubmit._begins(("yes", "no")))
    assert approve_only(labelled("Yes", "No")) is None               # two that approve, one of which declines too


NEAR = {
    "three options": lambda item: asked(THREE),
    "one option": lambda item: {**item, "options": item["options"][:1]},
    "no option": lambda item: {**item, "options": []},
    "two that approve": lambda item: labelled("Approve", "Yes, proceed"),
    "two that decline": lambda item: labelled("No", "Cancel"),
    "one that approves and one that begins with neither list": lambda item: labelled("Approve", "Something else"),
    "one that declines and one that begins with neither list": lambda item: labelled("Ship it", "No"),
    "neither begins with a word of a list": lambda item: labelled("Red", "Green"),
    "a word that only begins like one: Approved": lambda item: labelled("Approved already", "No"),
    "a word that only begins like one: Okay": lambda item: labelled("Okay", "No"),
    "a word that only begins like one: Yesterday": lambda item: labelled("Yesterday's plan", "No"),
    "a word that only begins like one: Nothing": lambda item: labelled("Approve", "Nothing"),
    "a word of a list that is not the label's first": lambda item: labelled("I approve", "No"),
    "a declining word that is not the label's first": lambda item: labelled("Approve", "Maybe no"),
    "an empty label": lambda item: labelled("Approve", ""),
    "a label that begins with a space": lambda item: labelled(" Approve", "No"),
    "a label whose word runs on into another": lambda item: labelled("Yes", "No_thanks"),
    "a label whose two words run together": lambda item: labelled("Goahead", "No"),
    "a disabled option": lambda item: {**item, "options": [item["options"][0],
                                                            {**item["options"][1], "enabled": False}]},
    "a disabled approving option": lambda item: {**item, "options": [{**item["options"][0], "enabled": False},
                                                                      item["options"][1]]},
    "a protected question": lambda item: asked(PROTECTED),
    "a level this build does not know": lambda item: {**item, "risk": {**item["risk"], "level": "critical"}},
    "no level": lambda item: {**item, "risk": {**item["risk"], "level": None}},
    "one that needs the pane": lambda item: {**item, "marks": {**item["marks"],
                                                               "needs_pane": "Answer at the terminal"}},
    "a steward's": lambda item: {**item, "asker": {**item["asker"], "steward": "nix-steward",
                                                   "conductor": "nix-steward"}},
    "a conductor's": lambda item: {**item, "asker": {**item["asker"], "conductor": "director"}},
    "a steward's by its source": lambda item: {**item, "source": "steward"},
    "a step of a form": lambda item: {**item, "form": {"step": 1, "steps": 3, "review": False}},
    "a form's review": lambda item: {**item, "form": {"step": 3, "steps": 3, "review": True}},
    "a router card": lambda item: {**item, "id": "qna:2b3b5c56de34", "source": "permission"},
    "a declared poll": lambda item: {**item, "id": "ask:2b3b5c56de34", "source": "declared"},
    "a scanner's page": lambda item: {**item, "native": {**item["native"], "tool_use_id": None}},
    "a question read from a screen": lambda item: {**item, "native": {**item["native"],
                                                                       "tool_use_id": "toolu_q#1"}},
    "a chat": lambda item: {**item, "kind": "chat"},
    "a notice": lambda item: {**item, "kind": "notice"},
    "keys that are no digits of the box": lambda item: {**item, "options": [{**item["options"][0], "key": "A"},
                                                                            {**item["options"][1], "key": "B"}]},
    **{f"an item {state}": (lambda state: lambda item: {**item, "state": state, "stream": None})(state)
       for state in ("held", "sending", "delivering", "undelivered", "answered", "resolved_elsewhere",
                     "marked_read")},
    **{f"an item {state} in its run": (lambda state: lambda item: {**item, "state": state})(state)
       for state in ("uncertain", "refused", "not_applied")},
    # An answer on it, his or the gateway's, however it ended: the question has had his eye, or one try.
    **{f"an answer on it that is {state}": (lambda state: lambda item: {**item, "answer": {
        "answer_id": "a-1", "by": "policy", "device_id": None, "choice": "1",
        "receipt": {"state": state, "code": None, "text": None, "at": ts(CTX_NOW)}}})(state)
       for state in (*ownsubmit.CAME_TO_NOTHING, "sent", "recorded", "held", "sending")},
    "one that came back after he marked it read": lambda item: {**item, "marks": {**item["marks"],
                                                                                  "returned": True}},
    "one that its steward says is still open": lambda item: {**item, "marks": {**item["marks"],
                                                                               "still_open": True}},
    "the options in another order than their keys": lambda item: {**item, "options": item["options"][::-1]},
    "a label that is no text": lambda item: {**item, "options": [{**item["options"][0], "label": None},
                                                                 item["options"][1]]},
    "a label that both approves and is the other's too": lambda item: labelled("Yes", "Yes"),
    "an empty call id": lambda item: {**item, "native": {**item["native"], "tool_use_id": ""}},
    "a call id that is no text": lambda item: {**item, "native": {**item["native"], "tool_use_id": 7}},
    "no native part": lambda item: {**item, "native": None},
}


@pytest.mark.parametrize("near", NEAR.values(), ids=NEAR.keys())
def test_no_near_miss_is_approved(tmp_path, near):
    item = near(asked())
    assert approve_only(item) is None
    ctx = make_ctx(tmp_path)
    switch(ctx, True)

    async def taken():
        with txn(ctx.db):
            return ownsubmit.take(ctx, item, ctx.clock.now())
    assert run(taken()) is None
    assert ctx.ha_tasks == {} and records(ctx, APPROVE_OP) == []


# "Authorize or not" (CC-173; John, 2026-12-08, J193): the same rule with two words more in its approving list, and
# every other gate of "Which question" as it stood.

AUTHORIZE = {"question": "May the fixture's notes go to the archive store as written?", "header": "Notes",
             "multiSelect": False, "options": [{"label": "Authorize", "description": "Send them as written."},
                                               {"label": "Do not authorize", "description": "Send nothing."}]}


@pytest.mark.parametrize("first, second, key", [
    ("Authorize", "Do not authorize", "1"), ("Authorize the push", "Deny", "1"), ("Authorize", "Hold", "1"),
    ("Authorise", "Decline", "1"), ("authorize: send them", "No", "1"), ("AUTHORIZE", "not yet", "1"),
    ("Authorize-all", "Cancel", "1"), ("Do not authorize", "Authorize", "2"), ("Don't authorise", "Authorise it", "2"),
    ("Don\u2019t authorize", "Authorize", "2"), ("Deny", "Authorize the push", "2"), ("Wait", "authorise", "2"),
])
def test_a_question_of_authorize_or_not_is_taken_as_one_of_approve_or_not(first, second, key):
    assert approve_only(labelled(first, second)) == key
    assert approve_only(asked(AUTHORIZE)) == "1" and asked(AUTHORIZE)["risk"]["level"] == "routine"
    risky = asked(AUTHORIZE)
    assert approve_only({**risky, "risk": {**risky["risk"], "level": "risky", "rule": "prose-yesno"}}) == "1"


@pytest.mark.parametrize("first, second", [
    ("Authorize", "Authorize later"), ("Authorize", "Authorise"), ("Authorize", "Yes"),   # two that approve
    ("Do not authorize", "Deny"), ("Don't authorize", "Not yet"),                         # two that decline
    ("Authorize", "Remain"), ("Authorize", "Unauthorized"), ("Authorize", "Do nothing"),  # the other: neither list
    ("Authorize", "Withhold authorization"), ("Authorize", "Revoke"), ("Authorize", ""),
    ("Authorized already", "No"), ("Authorization needed", "No"), ("Authorizes it", "No"),  # no word of the list
    ("Authorised", "Deny"), ("Authorising", "Deny"), ("Authorizer", "No"), ("Authorize_it", "No"),
    ("Reauthorize", "No"), ("Unauthorize", "No"), ("I authorize", "No"), (" Authorize", "No"), ("Author", "No"),
    ("Authorize", "Not authorized"), ("Authorize", "Never"),
])
def test_no_near_miss_of_authorize_is_taken(first, second):
    assert approve_only(labelled(first, second)) is None and approve_only(labelled(second, first)) is None


# Every gate of "Which question", each over a question that reads Authorize / Do not authorize: none is loosened.
_WORDED = ("three options", "two that approve", "two that decline", "a protected question",
           "a label that both approves and is the other's too")   # NEAR's own that word their own labels


GATES = {
    **{name: near for name, near in NEAR.items() if name not in _WORDED and " list" not in name
       and not name.startswith(("a word ", "an empty label", "a label that begins", "a label whose",
                                "a declining word"))},
    "three options": lambda item: {**item, "options": [*item["options"], {**item["options"][1], "key": "3",
                                                                          "label": "Authorize later"}]},
    "a protected question": lambda item: {**item, "risk": {"level": "protected", "rule": "vocab:deploy",
                                                           "context_word": None}},
    "the shaper's own protected question": lambda item: {**asked({**AUTHORIZE, "question": PROTECTED["question"]}),
                                                         "options": item["options"]},
    "Codex's approval of a command or a patch": lambda item: {**item, "native": {
        **item["native"], "tool_use_id": codexnative.APPROVAL_CALL + "call_1"}},
    "a tab of pi-goal-x's questionnaire": lambda item: {**item, "native": {
        **item["native"], "tool_use_id": goaldialogs.QUEST_CALL + "q1"}},       # by its head, with no mark of a screen
    "pi-goal-x's task list": lambda item: {**item, "native": {
        **item["native"], "tool_use_id": goaldialogs.TASKS_CALL + "s1"}},
    "a page of pi-goal-x's task list": lambda item: {**item, "native": {
        **item["native"], "tool_use_id": goaldialogs.PAGE_CALL + "1.s1"}},
}


# Four declining words more (CC-175; John, 2026-12-08, J194: "All four (Recommended)"): refuse, not now, stay, later.

@pytest.mark.parametrize("first, second, key", [
    ("Authorize", "Stay", "1"), ("Run", "Later", "1"), ("Approve", "Refuse", "1"), ("Proceed", "Not now", "1"),
    ("Stay", "Authorize", "2"), ("Later", "Run", "2"), ("Refuse", "Approve", "2"), ("Not now", "Proceed", "2"),
    ("Not now, thanks", "Yes", "2"), ("STAY as it is", "ok", "2"), ("later: ask me again", "Allow", "2"),
    ("Confirm", "Refuse it", "1"), ("Ready", "not  now", "1"), ("Continue", "Stay-put", "1"),
])
def test_a_label_that_begins_with_one_of_the_four_words_declines(first, second, key):
    assert approve_only(labelled(first, second)) == key


@pytest.mark.parametrize("first, second", [
    ("Stay", "Later"), ("Refuse", "Not now"), ("Later", "No"), ("Stay", "Do not authorize"),   # two that decline
    ("Refused already", "Yes"), ("Refuses", "Yes"), ("Refusal", "Approve"), ("Refusing", "Approve"),   # no word of it
    ("Staying", "Approve"), ("Stays", "Approve"), ("Stayed", "Run"), ("Stay_put", "Approve"),
    ("Laterally", "Approve"), ("Latest", "Approve"), ("Laters", "Run"), ("Late", "Run"),
    ("Not nowadays", "Proceed"), ("Notnow", "Proceed"), ("Now", "Proceed"), ("Not", "Proceed"), ("Not  never", "Yes"),
    ("I refuse", "Approve"), ("Maybe later", "Approve"), ("Do it later", "Ready"), ("Please stay", "Authorize"),
    (" Stay", "Authorize"), ("Refuse", "Decide for me"), ("Later", "Sooner"), ("Stay", "Go"),  # the other: neither list
])
def test_no_near_miss_of_the_four_words_is_taken(first, second):
    assert approve_only(labelled(first, second)) is None and approve_only(labelled(second, first)) is None


@pytest.mark.parametrize("labels", [("Authorize", "Stay"), ("Run", "Later"), ("Approve", "Refuse"),
                                    ("Proceed", "Not now")], ids=lambda labels: " / ".join(labels))
@pytest.mark.parametrize("gate", GATES.values(), ids=GATES.keys())
def test_a_label_of_the_four_words_passes_no_gate_that_another_declining_label_does_not(tmp_path, gate, labels):
    base = {**asked(AUTHORIZE), "options": labelled(*labels)["options"]}
    assert [one["label"] for one in base["options"]] == list(labels) and approve_only(base) == "1"
    item = gate(base)
    assert item != base and approve_only(item) is None
    ctx = make_ctx(tmp_path)
    switch(ctx, True)

    async def taken():
        with txn(ctx.db):
            return ownsubmit.take(ctx, item, ctx.clock.now())
    assert run(taken()) is None
    assert ctx.ha_tasks == {} and records(ctx, APPROVE_OP) == []


def test_while_it_is_on_authorize_beside_stay_is_answered_by_the_gateway_and_stay_is_never_the_answer(tmp_path):
    stay = {**AUTHORIZE, "options": [{"label": "Stay", "description": "Send nothing."}, AUTHORIZE["options"][0]]}
    ctx, pane = made(tmp_path / "on", stay)
    assert pane.keys == ["Down", "Enter"] and answers_of(pane) == {AUTHORIZE["question"]: "Authorize"}
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"]["choice"], item["answer"]["by"]) == ("answered", "2", "policy")
    assert item["reason"]["text"].startswith("Auto-approved 2 \u00b7 ")
    assert "Stay" not in json.dumps(records(ctx) + records(ctx, APPROVE_OP))
    two = {**AUTHORIZE, "options": [{"label": "Stay", "description": "Send nothing."},
                                    {"label": "Later", "description": "Ask again."}]}
    ctx, pane = made(tmp_path / "two", two)                          # two that decline: his, with both buttons
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["answer"]) == ("open", "blocking", None) and pane.keys == []


def test_the_gates_that_are_held_with_an_authorize_label_are_every_gate_the_lead_named():
    assert len(GATES) >= 50 and not any(name in GATES for name in ("two that approve", "two that decline"))
    for name in ("one option", "no option", "a disabled option", "a disabled approving option",
                 "keys that are no digits of the box", "the options in another order than their keys",
                 "a level this build does not know", "no level", "one that needs the pane", "a steward's",
                 "a conductor's", "a steward's by its source", "a step of a form", "a form's review",
                 "a question read from a screen", "a router card", "a declared poll", "a scanner's page",
                 "one that came back after he marked it read", "one that its steward says is still open",
                 "an answer on it that is held", "an answer on it that is refused", "an item held"):
        assert name in GATES, name


@pytest.mark.parametrize("gate", GATES.values(), ids=GATES.keys())
def test_an_authorize_label_passes_no_gate_that_an_approve_label_does_not(tmp_path, gate):
    base = asked(AUTHORIZE)
    assert [one["label"] for one in base["options"]] == ["Authorize", "Do not authorize"] and approve_only(base) == "1"
    item = gate(base)
    assert item != base and approve_only(item) is None
    ctx = make_ctx(tmp_path)
    switch(ctx, True)

    async def taken():
        with txn(ctx.db):
            return ownsubmit.take(ctx, item, ctx.clock.now())
    assert run(taken()) is None
    assert ctx.ha_tasks == {} and records(ctx, APPROVE_OP) == []


def test_while_it_is_on_a_question_that_asks_to_authorize_is_answered_by_the_gateway_under_the_same_name(tmp_path):
    ctx, pane = made(tmp_path, AUTHORIZE)
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open
    assert answers_of(pane) == {AUTHORIZE["question"]: "Authorize"}
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("answered", None, "answered")
    assert item["reason"]["text"].startswith("Auto-approved 1 \u00b7 ") and len(item["reason"]["text"]) == 23
    answer = item["answer"]
    assert (answer["by"], answer["device_id"], answer["choice"], answer["hold_id"], answer["receipt"]["state"]) == (
        "policy", None, "1", None, "recorded")
    assert versions(ctx) == [("sending", None), ("answered", None)]  # never open: no row, no count, no card
    (accepted,) = records(ctx, APPROVE_OP)                           # the audit's op keeps the feature's name
    assert APPROVE_OP == "auto-approve" and (accepted["verdict"], accepted["target"]) == ("accepted", ID)
    assert "uthori" not in json.dumps(records(ctx) + records(ctx, APPROVE_OP))   # and names no word of a label
    assert settings.auto_approve(ctx.db)["enabled"] is True          # the setting is the one that was there


def test_the_authorizing_option_is_taken_wherever_it_stands_and_nothing_while_the_setting_is_off(tmp_path):
    turned = {**AUTHORIZE, "options": AUTHORIZE["options"][::-1]}
    ctx, pane = made(tmp_path / "turned", turned)
    assert pane.keys == ["Down", "Enter"] and answers_of(pane) == {AUTHORIZE["question"]: "Authorize"}
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"]["choice"]) == ("answered", "2")
    assert item["reason"]["text"].startswith("Auto-approved 2 \u00b7 ")
    ctx, pane = made(tmp_path / "off", AUTHORIZE, on=False)
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["answer"]) == ("open", "blocking", None) and pane.keys == []
    assert [one["label"] for one in item["options"]] == ["Authorize", "Do not authorize"]


def test_the_shape_alone_is_never_taken_while_the_setting_is_off(tmp_path):
    ctx = make_ctx(tmp_path)

    async def taken():
        with txn(ctx.db):
            return ownsubmit.take(ctx, asked(), ctx.clock.now())
    assert approve_only(asked()) == "1" and run(taken()) is None
    switch(ctx, True)
    assert run(taken())["state"] == "sending"
    switch(ctx, False)
    assert run(taken()) is None


# The whole path.

def test_while_it_is_on_an_approval_is_given_by_the_gateway_and_is_never_in_the_stream(tmp_path):
    ctx, pane = made(tmp_path)
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open    # the pointer proved live on Approve; Enter
    assert answers_of(pane) == {PLAN["question"]: "Approve"}
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("answered", None, "answered")
    assert item["reason"]["text"].startswith("Auto-approved 1 \u00b7 ") and len(item["reason"]["text"]) == 23
    answer = item["answer"]
    assert (answer["by"], answer["device_id"], answer["choice"], answer["hold_id"], answer["receipt"]["state"]) == (
        "policy", None, "1", None, "recorded")
    assert versions(ctx) == [("sending", None), ("answered", None)]  # never open: no row, no count, no card
    assert current_counts(ctx)["unread"] == 0
    # And the History lists it, with the line that says what approved it and when.
    (listed,), _ = history_page(ctx.db, 0, None, 10, None)
    assert (listed["id"], listed["reason"]["text"], listed["reason"]["at"], listed["answer"]["by"]) == (
        ID, item["reason"]["text"], ts(ctx.clock.now()), "policy")
    (accepted,) = records(ctx, APPROVE_OP)
    assert {key: accepted[key] for key in ("device_id", "answer_id", "target", "verdict", "tries")} == {
        "device_id": GATEWAY_DEVICE, "answer_id": answer["answer_id"], "target": ID, "verdict": "accepted",
        "tries": 1}
    assert [(one["device_id"], one["status"]) for one in records(ctx)] == [
        (GATEWAY_DEVICE, "calling"), (GATEWAY_DEVICE, "answered")]
    assert records(ctx, "own-submit") == [] and "Approve" not in json.dumps(records(ctx) + records(ctx, APPROVE_OP))
    assert verify_chain(ctx.db)[:2] == (True, None)
    tick(ctx); tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and len(records(ctx, APPROVE_OP)) == 1


def test_the_approving_option_is_taken_wherever_it_stands(tmp_path):
    ctx, pane = made(tmp_path, REVERSED)
    assert pane.keys == ["Down", "Enter"] and answers_of(pane) == {PLAN["question"]: "Yes, proceed"}
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"]["choice"]) == ("answered", "2")
    assert item["reason"]["text"].startswith("Auto-approved 2 \u00b7 ")


def test_while_it_is_off_the_question_comes_to_him_as_it_always_did(tmp_path):
    ctx, pane = made(tmp_path, on=False)
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and pane.open and (item["state"], item["stream"]) == ("open", "blocking")
    assert current_counts(ctx)["unread"] == 1 and records(ctx, APPROVE_OP) == []
    assert tap(ctx, "1") == 202                                      # and his own tap answers it, as his
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"]["by"]) == ("answered", "app")
    assert item["reason"]["text"].startswith("Answered 1")


def test_a_question_open_when_it_is_turned_on_is_taken_at_the_next_tick_and_turning_it_off_stops_it(tmp_path):
    ctx, pane = made(tmp_path, on=False)
    switch(ctx, True)
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and get_item(ctx.db, ID)["answer"]["by"] == "policy"
    assert versions(ctx)[-2:] == [("sending", None), ("answered", None)]


def test_turned_off_it_takes_nothing_more(tmp_path):
    ctx, pane = made(tmp_path, on=False)
    switch(ctx, True)
    switch(ctx, False)
    tick(ctx); tick(ctx)
    assert pane.keys == [] and pane.open and get_item(ctx.db, ID)["state"] == "open"


def test_an_approval_taken_before_it_was_turned_off_and_not_yet_begun_is_not_sent(tmp_path):
    ctx, pane = made(tmp_path, on=False)
    switch(ctx, True)

    async def go():
        with txn(ctx.db):
            taken = ownsubmit.take(ctx, get_item(ctx.db, ID), ctx.clock.now())
            stored = put_item(ctx.db, taken, ctx.clock.now(), ctx.tag_key)
        ownsubmit.dispatch(ctx, stored)                              # its task is made, and has not begun
        switch(ctx, False)
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and pane.open and (item["state"], item["stream"]) == ("open", "blocking")
    assert (item["answer"]["by"], item["answer"]["receipt"]["state"], item["answer"]["receipt"]["code"]) == (
        "policy", "refused", "not_sent")
    assert all(one["enabled"] for one in item["options"]) and records(ctx) == []
    switch(ctx, True)
    tick(ctx)                                                        # and it is his now: not taken a second time
    assert pane.keys == [] and len(records(ctx, APPROVE_OP)) == 1


@pytest.mark.parametrize("question", [PROTECTED, THREE], ids=["protected", "three options"])
def test_what_is_not_a_plain_approval_still_comes_to_him_with_its_buttons(tmp_path, question):
    ctx, pane = made(tmp_path, question)
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and pane.open and (item["state"], item["stream"]) == ("open", "blocking")
    assert all(one["enabled"] for one in item["options"]) and records(ctx, APPROVE_OP) == []
    assert current_counts(ctx)["unread"] == 1


def test_an_approval_that_is_not_delivered_leaves_an_ordinary_question_and_is_not_tried_again(tmp_path):
    ctx = make_ctx(tmp_path / "state")
    pane = Dialog(tmp_path / "claude", question=PLAN)
    pane.on_key = lambda key: key == "Up"                            # Down takes, and Up does not
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=str(pane.path))
    ctx.catalog, ctx.pinative = Catalog(session), Reader(tmp_path / "claude")
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (claudenative.judge(lines(*pane.entries), whole=True), CTX_NOW)}
    switch(ctx, True)
    tick(ctx)
    item = get_item(ctx.db, ID)
    assert pane.keys == ["Down", "Up"] and pane.open
    assert (item["state"], item["stream"]) == ("open", "blocking") and all(one["enabled"] for one in item["options"])
    assert (item["answer"]["by"], item["answer"]["receipt"]["state"]) == ("policy", "refused")
    assert current_counts(ctx)["unread"] == 1
    tick(ctx); tick(ctx)
    assert pane.keys == ["Down", "Up"] and len(records(ctx, APPROVE_OP)) == 1
    pane.on_key = None
    ctx.device = enrol(ctx)
    assert tap(ctx, "2") == 202                                      # he may still decline it himself
    assert answers_of(pane) == {PLAN["question"]: "Reject"}


def test_while_answers_are_switched_off_nothing_is_approved_and_it_goes_once_they_are_on(tmp_path):
    ctx, pane = made(tmp_path, on=False)
    make_kill_switch(ctx.cfg)
    switch(ctx, True)                                                # the setting itself is set all the same
    tick(ctx); tick(ctx)
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and pane.open and records(ctx, APPROVE_OP) == []
    assert (item["state"], [one["enabled"] for one in item["options"]]) == ("open", [False, False])
    ctx.cfg.kill_switch_path.unlink()
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open
    assert get_item(ctx.db, ID)["state"] == "answered" and len(records(ctx, APPROVE_OP)) == 1


def taken(ctx):
    """The open question taken by the gateway and never handed to its executor, as a stop leaves one."""
    switch(ctx, True)

    async def go():
        with txn(ctx.db):
            item = ownsubmit.take(ctx, get_item(ctx.db, ID), ctx.clock.now())
            return put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)
    return run(go())


def test_a_tap_of_his_while_the_approval_is_on_its_way_is_told_that_his_policy_approved_it(tmp_path):
    ctx, pane = made(tmp_path, on=False)
    item = taken(ctx)
    assert (item["state"], item["stream"], item["answer"]["by"], item["answer"]["choice"]) == (
        "sending", None, "policy", "1")
    body = {"answer_id": str(uuid.uuid4()), "choice": "2", "condition": None,
            "display_digest": item["display_digest"], "given_at": ts(ctx.clock.now()), "hold_ms": 0, "outbox": False,
            "path": "screen"}

    async def go():
        async with client_for(build_app(ctx)) as client:
            reply = await signed(client, "POST", f"/v1/items/{ID}/answer", body=json.dumps(body).encode(),
                                 keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return reply.status, await reply.json()
    status, said = run(go())
    assert (status, said["error"]["code"]) == (409, "already_answered")
    assert said["error"]["reason"] == "Approved by your standing policy."
    assert (said["winner"]["by"], said["winner"]["device_id"], said["winner"]["choice"]) == ("policy", None, "1")
    assert pane.keys == []


def test_an_approval_cut_off_before_a_key_is_an_ordinary_question_and_after_one_is_uncertain(tmp_path):
    ctx, pane = made(tmp_path / "before", on=False)
    assert native.settle_cut_off(ctx, taken(ctx), ctx.clock.now()) == "refused"
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["answer"]["by"]) == ("open", "blocking", "policy")
    tick(ctx); tick(ctx)
    assert pane.keys == [] and get_item(ctx.db, ID)["state"] == "open" and len(records(ctx, APPROVE_OP)) == 1
    ctx, pane = made(tmp_path / "after", on=False)
    item = taken(ctx)
    assert native._calling(ctx, ID, as_write(item["answer"]))
    assert native.settle_cut_off(ctx, item, ctx.clock.now()) == "uncertain"
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"]) == ("uncertain", "blocking") and approve_only(item) is None
    tick(ctx)
    assert pane.keys == [] and len(records(ctx, APPROVE_OP)) == 1


def test_an_approval_whose_enter_is_never_confirmed_is_uncertain_as_his_own_would_be(tmp_path, monkeypatch):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    ctx, pane = made(tmp_path, on=False)
    pane.on_key = lambda key: key == "Enter"
    switch(ctx, True)
    tick(ctx)
    item = get_item(ctx.db, ID)
    assert pane.keys == ["Down", "Up", "Enter"] and pane.open
    assert (item["state"], item["stream"], item["answer"]["receipt"]["state"]) == ("uncertain", "blocking",
                                                                                   "uncertain")
    assert current_counts(ctx)["check"] == 1
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and len(records(ctx, APPROVE_OP)) == 1


def test_a_pi_sessions_approval_is_given_by_the_digit_and_enter(tmp_path):
    ctx = make_ctx(tmp_path / "state")
    pane = Pane(tmp_path / "pi", question="Shall I go on with the plan as written?",
                options=[{"title": "Yes, go on"}, {"title": "No, wait"}])
    ctx.catalog, ctx.pinative = Catalog(PI), PiReader((tmp_path / "pi",))
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={PI_SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {PI_SID: (judge(pi_lines(*pane.entries), whole=True), CTX_NOW)}
    switch(ctx, True)
    tick(ctx)
    item = get_item(ctx.db, PI_ID)
    assert pane.keys == ["2", "1", "Enter"] and not pane.open
    assert (item["state"], item["answer"]["by"]) == ("answered", "policy")
    assert item["reason"]["text"].startswith("Auto-approved 1 \u00b7 ")
    assert versions(ctx, PI_ID) == [("sending", None), ("answered", None)]


def test_a_forms_review_is_still_submitted_as_a_submit_and_not_as_an_approval(tmp_path):
    from tests.test_own_submit import made as made_form
    from tests.test_own_submit import tap as tap_form
    ctx, pane = made_form(tmp_path)
    switch(ctx, True)
    assert tap_form(ctx, "2") == 202 and tap_form(ctx, "1") == 202
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"]["by"]) == ("answered", "policy")
    assert item["reason"]["text"].startswith("Answered 1")           # a submit of his own choices, not an approval
    assert len(records(ctx, "own-submit")) == 1 and records(ctx, APPROVE_OP) == []
