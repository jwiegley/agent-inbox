"""A form's review whose one option submits it is submitted by the gateway itself, as soon as it shapes it (John's
word of 2026-12-03: "I never want to see an Inbox entry whose only button is \"Submit answers\". This should
always be automatically submitted whenever it occurs"; the contracts' C8.18, "The review is the gateway's own").
No page submits one since CC-269. The answer goes by the native executor, as a device's does, under the gateway's own
pseudo device, with no hold; the item is never stored `open` at such a review, so it is in no run, no count and no
notification; and where the delivery fails it is an ordinary question, with its button, that the gateway does not try
again. The terminals are `test_form_answer`'s scripted ones, and the records real files of the test's."""
import dataclasses
import json
import uuid

import pytest

from agent_inbox import flags, redelivery
from agent_inbox.api.app import build_app
from agent_inbox.api.reads import current_counts
from agent_inbox.audit import verify_chain
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors import native, ownsubmit
from agent_inbox.executors.ownsubmit import AUDIT_OP, TRIES_MOST, submit_only
from agent_inbox.formsteps import Progress, read_forms
from agent_inbox.limits import make_kill_switch
from agent_inbox.readers import claudenative
from agent_inbox.receipts import GATEWAY_DEVICE, as_write, holds_answer, writer_of
from agent_inbox.store import get_item, put_item, session_flags, txn
from agent_inbox.vocab import NATIVE_NOT_SENT, REVIEW_ASK, SUBMIT_ANSWERS
from tests import claudeboxes
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, make_ctx, run, settled, signed, stands, until
from tests.test_claude_answer import NAME, Reader
from tests.test_claudenative import BASE, CLAUDE_ID, SID, lines
from tests.test_form_answer import COLOUR, ID, PI_ID, SIZE, Tabbed, made_pi, shape
from tests.test_native_answer import Catalog
from tests.test_native_forms import claude as shaped_claude
from tests.test_native_forms import pi as shaped_pi

REVIEW = {"step": 3, "steps": 3, "review": True}
OPEN_REVIEW = ("open", "blocking", REVIEW, REVIEW_ASK)


pytestmark = pytest.mark.usefixtures("no_waits")


def made(tmp_path, **over):
    """A context whose engine has made the item of a Claude session's open call of two questions, the session's
    pane and record scripted, with `over` over the catalog's row of the session: `(ctx, pane)`."""
    ctx = make_ctx(tmp_path / "state")
    pane = Tabbed(tmp_path / "claude")
    session = dataclasses.replace(BASE, **{"id": SID, "tool": "claude", "title": "claude-work", "group": "Personal",
                                           "status": "waiting", "tmux_session": NAME,
                                           "claude_session_id": CLAUDE_ID, "transcript_path": str(pane.path),
                                           **over})
    ctx.catalog, ctx.pinative = Catalog(session), Reader(tmp_path / "claude")
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (claudenative.judge(lines(*pane.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, pane


def tap(ctx, choice, item_id=ID):
    """John's tap on the item as it now stands, through the signed API, under no hold: the call's status, once
    his answer has settled and every answer of the gateway's own that it set off has ended."""
    item = get_item(ctx.db, item_id)
    ctx.answer_id = str(uuid.uuid4())
    body = {"answer_id": ctx.answer_id, "choice": choice, "condition": None, "display_digest": item["display_digest"],
            "given_at": ts(ctx.clock.now()), "hold_ms": 0, "outbox": False, "path": "screen"}

    async def go():
        async with client_for(build_app(ctx)) as client:
            reply = await signed(client, "POST", f"/v1/items/{item_id}/answer", body=json.dumps(body).encode(),
                                 keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            if reply.status == 202:
                await settled(ctx, ctx.device, ctx.answer_id)
                await until(lambda: not ctx.ha_tasks, timeout=30)
            return reply.status
    return run(go())


def tick(ctx):
    """One tick of the engine, and the end of every answer of the gateway's own that it set off."""
    async def go():
        await ctx.engine.tick()
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())


def his_receipt(ctx):
    row = ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (ctx.answer_id,)).fetchone()
    return json.loads(row["receipt"])


def records(ctx, op="native-answer"):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq",
                                                              (op,))]


def versions(ctx, item_id=ID):
    """Every version of the item that the store ever announced, as its state, its stream and whether it stood at
    the review."""
    rows = ctx.db.execute("SELECT data FROM events WHERE type = 'item' AND target = ? ORDER BY seq", (item_id,))
    return [(one["state"], one["stream"], bool(one["form"] and one["form"]["review"]))
            for one in (json.loads(row["data"]) for row in rows)]


# The whole path.

def test_the_last_questions_tap_submits_the_form_and_its_review_is_never_in_the_stream(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202                                      # Green
    assert shape(ctx) == ("open", "blocking", {"step": 2, "steps": 3, "review": False}, SIZE["question"])
    assert ctx.ha_tasks == {} and records(ctx, AUDIT_OP) == []       # a question is his to answer
    pane.keys.clear()
    assert tap(ctx, "1") == 202                                      # Small, the last question: and the form goes
    assert pane.keys == ["Down", "Up", "Enter", "Down", "Up", "Enter"] and not pane.open
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: "Green", SIZE["question"]: "Small"}
    assert not any(key in "123456789" for key in pane.keys)
    assert his_receipt(ctx) == {**his_receipt(ctx), "state": "sent", "code": "chosen",
                                "text": "\u2713 Chosen 2 of 2"}    # his own answer ended as it always did
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["reason"]["code"], stands(item["form"])) == (
        "answered", None, "answered", REVIEW)
    # The review was never a row: no version of the item stood at it in a run, and nothing counted it.
    at_review = [(state, stream) for state, stream, review in versions(ctx) if review]
    assert at_review and all(stream is None for _, stream in at_review)
    assert {state for state, _ in at_review} == {"sending", "answered"}
    assert current_counts(ctx)["unread"] == 0
    # The answer is the gateway's own, and says so: on the item, and in the audit.
    answer = item["answer"]
    assert (answer["by"], answer["device_id"], answer["via"], answer["path"], answer["choice"]) == (
        "policy", None, None, None, "1")
    assert (answer["hold_id"], answer["due_at"], answer["receipt"]["state"]) == (None, None, "recorded")
    (accepted,) = records(ctx, AUDIT_OP)
    assert {key: accepted[key] for key in ("op", "device_id", "answer_id", "target", "verdict", "tries")} == {
        "op": AUDIT_OP, "device_id": GATEWAY_DEVICE, "answer_id": answer["answer_id"], "target": ID,
        "verdict": "accepted", "tries": 1}
    assert [(one["device_id"], one["status"], one.get("step")) for one in records(ctx)] == [
        (ctx.device, "calling", None), (ctx.device, "chosen", 1), (ctx.device, "calling", None),
        (ctx.device, "chosen", 2), (GATEWAY_DEVICE, "calling", None), (GATEWAY_DEVICE, "answered", 3)]
    assert ctx.db.execute("SELECT COUNT(*) FROM answers WHERE device_id = ?", (GATEWAY_DEVICE,)).fetchone()[0] == 0
    assert ctx.db.execute("SELECT COUNT(*) FROM devices WHERE device_id = ?", (GATEWAY_DEVICE,)).fetchone()[0] == 0
    assert "Green" not in json.dumps(records(ctx) + records(ctx, AUDIT_OP))   # never a word of an option
    assert verify_chain(ctx.db)[:2] == (True, None)
    assert redelivery.read_waits(ctx.db) == {}
    keys = list(pane.keys)
    tick(ctx); tick(ctx)
    assert pane.keys == keys and len(records(ctx, AUDIT_OP)) == 1    # and nothing more is ever typed for it


def test_the_review_as_claude_code_2_1_336_draws_it_is_submitted_too_and_not_left_to_the_terminal(tmp_path):
    # A capture of 2026-12-09 shows the review with a line that 2.1.329's had not, `Ready to submit your answers?`,
    # and every question behind the bar. The reader did not read it, so the form's last step was his to press.
    ctx, pane = made(tmp_path)
    pane.ready = True
    assert claudeboxes.READY in pane_review(pane)
    assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202             # the last question: and the form goes
    assert pane.keys[-3:] == ["Down", "Up", "Enter"] and not pane.open
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: "Green", SIZE["question"]: "Small"}
    item = get_item(ctx.db, ID)
    assert (item["state"], item["reason"]["code"], item["answer"]["receipt"]["state"]) == (
        "answered", "answered", "recorded")
    assert [one["status"] for one in records(ctx)][-2:] == ["calling", "answered"]


def pane_review(pane):
    """The review as the pane would draw it now, whatever tab it shows."""
    return claudeboxes.review(pane.drawable(), [True] * len(pane.questions), ["Green", "Small"], ready=pane.ready)


def test_a_pi_batchs_review_is_submitted_by_the_gateway_too(tmp_path):
    ctx, pane = made_pi(tmp_path)
    assert tap(ctx, "2", PI_ID) == 202
    pane.keys.clear()
    assert tap(ctx, "1", PI_ID) == 202
    assert pane.keys == ["2", "1", "Enter", "Enter"] and not pane.open   # his page, then the review's Enter alone
    item = get_item(ctx.db, PI_ID)
    assert (item["state"], item["reason"]["code"], item["answer"]["by"]) == ("answered", "answered", "policy")
    assert all(stream is None for _, stream, review in versions(ctx, PI_ID) if review)
    assert [(one["device_id"], one["status"]) for one in records(ctx)][-2:] == [
        (GATEWAY_DEVICE, "calling"), (GATEWAY_DEVICE, "answered")]


def test_a_positron_sessions_review_is_submitted_since_the_gateway_holds_its_text(tmp_path):
    ctx, pane = made(tmp_path, group="Positron")
    assert get_item(ctx.db, ID)["positron"]
    assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202
    assert not pane.open and shape(ctx)[0] == "answered"
    assert all(stream is None for _, stream, review in versions(ctx) if review)


# The one shape, and each near miss.

def review(**over):
    """A Claude call's review as its shaper makes it, in its run, with `over` over it."""
    item = shaped_claude(Progress(3, ("Green", "Large")))
    return {**item, "stream": "blocking", **over}


def with_option(item, **over):
    return {**item, "options": [{**item["options"][0], **over}]}


def test_the_predicate_is_the_shapers_own_review_and_nothing_else():
    item = review()
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [("1", SUBMIT_ANSWERS, True)]
    assert submit_only(item) == "1"
    assert submit_only({**review(), "positron": True}) == "1"       # its text is the gateway's to read
    assert submit_only({**shaped_pi(Progress(3, ("Green", "Large"))), "stream": "blocking"}) == "1"


CANCEL = {"key": "2", "label": "Cancel", "description": None, "recommended": False, "enabled": True,
          "disabled_reason": None}
CAME_TO_NOTHING = ("cancelled", "dropped", "refused", "uncertain", "not_applied", "unconfirmed", "undelivered")


def came_to(state, by="app"):
    """An answer on an item, `by`, whose receipt stands in `state`."""
    return {"answer_id": "a-1", "by": by, "device_id": "7c1e2b9a40d3" if by == "app" else None, "via": None,
            "path": "screen", "choice": "1", "condition": None, "text": None, "given_at": ts(CTX_NOW),
            "hold_id": None, "due_at": None, "decision": None,
            "receipt": {"state": state, "code": None, "text": None, "at": ts(CTX_NOW)}}
NEAR = {
    "two options": lambda item: {**item, "options": [*item["options"], CANCEL]},
    "two options, the second disabled": lambda item: {**item, "options": [*item["options"],
                                                                         {**CANCEL, "enabled": False}]},
    "no option": lambda item: {**item, "options": []},
    "a disabled option": lambda item: with_option(item, enabled=False, disabled_reason="Answer at the terminal"),
    "another label": lambda item: with_option(item, label="Submit"),
    "another key": lambda item: with_option(item, key="A"),
    "a steward's form": lambda item: {**item, "asker": {**item["asker"], "steward": "nix-steward",
                                                         "conductor": "nix-steward"}},
    "a conductor's form": lambda item: {**item, "asker": {**item["asker"], "conductor": "director"}},
    "a steward's by its source": lambda item: {**item, "source": "steward"},
    "a risky review": lambda item: {**item, "risk": {**item["risk"], "level": "risky", "rule": "prose-yesno"}},
    "a protected review": lambda item: {**item, "risk": {**item["risk"], "level": "protected",
                                                          "rule": "vocab:deploy"}},
    "one that needs the pane": lambda item: {**item, "marks": {**item["marks"],
                                                               "needs_pane": "Answer at the terminal"}},
    "a question's step": lambda item: {**item, "form": {"step": 2, "steps": 3, "review": False}},
    "no form": lambda item: {**item, "form": None},
    "a card's review": lambda item: {**item, "id": "qna:2b3b5c56de34", "source": "review"},
    "a scanner's page": lambda item: {**item, "native": {**item["native"], "tool_use_id": None}},
    "a chat": lambda item: {**item, "kind": "chat"},
    "a notice": lambda item: {**item, "kind": "notice"},
    **{f"an item {state}": (lambda state: lambda item: {**item, "state": state, "stream": None})(state)
       for state in ("held", "sending", "delivering", "undelivered", "answered", "resolved_elsewhere",
                     "marked_read")},
    **{f"an item {state} in its run": (lambda state: lambda item: {**item, "state": state})(state)
       for state in ("uncertain", "refused", "not_applied")},
    # A review whose own answer came to nothing, his or the gateway's: taken back, dropped, refused (as where a
    # step found the dialog at its review and hera put the item there), unknown or not delivered.
    **{f"an answer on it that is {state}": (lambda state: lambda item: {**item, "answer": came_to(state)})(state)
       for state in CAME_TO_NOTHING},
}


def test_a_review_whose_answer_stands_is_still_the_gateways():
    for state in ("sent", "recorded"):                               # the last question's `chosen` is `sent`
        assert submit_only({**review(), "answer": came_to(state)}) == "1"
    assert submit_only({**review(), "answer": None}) == "1"


@pytest.mark.parametrize("near", NEAR.values(), ids=NEAR.keys())
def test_no_near_miss_is_the_gateways_to_answer(tmp_path, near):
    item = near(review())
    assert submit_only(item) is None
    ctx = make_ctx(tmp_path)

    async def taken():
        with txn(ctx.db):
            return ownsubmit.take(ctx, item, ctx.clock.now())
    assert run(taken()) is None
    assert ctx.ha_tasks == {} and records(ctx, AUDIT_OP) == []


@pytest.mark.parametrize("over", [{"conductor_name": "nix-steward"}, {"conductor_name": "director"}],
                         ids=["a steward's own session", "a conductor's own session"])
def test_the_review_of_a_stewards_or_a_conductors_form_is_left_as_it_is(tmp_path, over):
    ctx, pane = made(tmp_path, **over)
    assert tap(ctx, "2") == 202
    pane.keys.clear()
    assert tap(ctx, "1") == 202
    assert pane.keys == ["Down", "Up", "Enter"] and pane.open        # his own tap, and no key after it
    assert shape(ctx) == OPEN_REVIEW and get_item(ctx.db, ID)["options"][0]["enabled"]
    assert records(ctx, AUDIT_OP) == []
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and shape(ctx) == OPEN_REVIEW
    assert current_counts(ctx)["unread"] == 0                        # theirs: served, and counted nowhere


# A review that stands open in the store: the tick takes it.

def standing(tmp_path, monkeypatch, **over):
    """A review that stands open in the store, as a gateway that had no such rule left one, the gateway's own
    submit switched off for his two taps and on again: `(ctx, pane)`."""
    ctx, pane = made(tmp_path, **over)
    with monkeypatch.context() as patch:
        patch.setattr(ownsubmit, "submit_only", lambda item: None)
        assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202
    assert shape(ctx) == OPEN_REVIEW and current_counts(ctx)["unread"] == 1
    pane.keys.clear()
    return ctx, pane


def test_while_answers_are_switched_off_nothing_is_typed_and_the_review_goes_once_they_are_on(tmp_path, monkeypatch):
    ctx, pane = standing(tmp_path, monkeypatch)
    make_kill_switch(ctx.cfg)
    tick(ctx); tick(ctx)
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and pane.open and records(ctx, AUDIT_OP) == []
    assert (item["state"], item["options"][0]["enabled"]) == ("open", False)   # not offered, and not answered
    ctx.cfg.kill_switch_path.unlink()
    before = len(versions(ctx))
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open
    assert shape(ctx)[0] == "answered" and len(records(ctx, AUDIT_OP)) == 1
    assert all(stream is None for _, stream, _ in versions(ctx)[before:])      # never a row with its button (CC-269)


def test_answers_switched_off_while_his_last_tap_is_carried_leave_the_review_untyped(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202

    def off_at_enter(key):
        if key == "Enter":
            make_kill_switch(ctx.cfg)                                # set while his own answer is in the pane
        return False
    pane.on_key = off_at_enter
    pane.keys.clear()
    assert tap(ctx, "1") == 202
    assert pane.keys == ["Down", "Up", "Enter"] and pane.open        # his tap ended, and the gateway typed nothing
    assert shape(ctx) == OPEN_REVIEW and records(ctx, AUDIT_OP) == []
    pane.on_key = None
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and not get_item(ctx.db, ID)["options"][0]["enabled"]
    ctx.cfg.kill_switch_path.unlink()
    tick(ctx)
    assert not pane.open and shape(ctx)[0] == "answered" and len(records(ctx, AUDIT_OP)) == 1


@pytest.mark.parametrize("how", ["his toggle", "by itself"])
def test_a_review_of_a_flagged_session_goes_once_the_flag_is_cleared(tmp_path, monkeypatch, how):
    # CC-269: the page submits no review any more, so the one that the flag kept back is the gateway's to take up, and
    # it is no row meanwhile: every version of it in its run bears the flag's stamp.
    ctx, pane = standing(tmp_path, monkeypatch)
    last = ctx.db.execute("SELECT MAX(seq) FROM events").fetchone()[0]
    pressed = max(ctx.clock.now(), ctx.pinative.now[SID][0].agent_at + 60)   # after the agent's question
    flags.flag(ctx, SID, at=pressed, by=ctx.device, host="hera", now=pressed)
    tick(ctx); tick(ctx)
    assert pane.keys == [] and shape(ctx) == OPEN_REVIEW and records(ctx, AUDIT_OP) == []
    assert get_item(ctx.db, ID)["asker"]["flagged"] is True and current_counts(ctx)["unread"] == 0

    ctx.fleet = None                                                 # no Fleet over this scripted catalog

    async def cleared():
        if how == "his toggle":
            assert flags.unflag(ctx, SID, ctx.clock.now())
        else:
            flags.clear(ctx, SID, "output", ctx.clock.now())
        await ctx.engine.tick()
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(cleared())
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open
    assert shape(ctx)[0] == "answered" and len(records(ctx, AUDIT_OP)) == 1
    rows = ctx.db.execute("SELECT data FROM events WHERE type = 'item' AND target = ? AND seq > ? ORDER BY seq",
                          (ID, last))
    since = [json.loads(row["data"]) for row in rows]
    assert since and [one["state"] for one in since if one["stream"] and not one["asker"].get("flagged")] == []


@pytest.mark.parametrize("read", ["before the tick", "during the tick"])
@pytest.mark.parametrize("what", ["review", "approval"])
def test_what_he_answered_at_the_terminal_under_the_flag_is_not_taken_as_its_output_clears_the_flag(
        tmp_path, monkeypatch, what, read):
    # The flag's ordinary use: he answers at the computer, the agent goes on, and one reading shows both. The item
    # leaves as answered there, and the gateway neither answers it nor records that it tried (CC-269).
    if what == "review":
        ctx, pane = standing(tmp_path, monkeypatch)
    else:
        from tests import test_auto_approve  # which imports this module
        ctx, pane = test_auto_approve.made(tmp_path, on=False)
    was = get_item(ctx.db, ID)["answer"]
    pressed = max(ctx.clock.now(), ctx.pinative.now[SID][0].agent_at + 60)
    flags.flag(ctx, SID, at=pressed, by=ctx.device, host="hera", now=pressed)
    if what == "approval":
        test_auto_approve.switch(ctx, True)
    tick(ctx)
    assert get_item(ctx.db, ID)["asker"]["flagged"] is True and pane.keys == []

    pane.press("Enter")                                              # his own, at the terminal
    assert not pane.open
    after = dataclasses.replace(claudenative.judge(lines(*pane.entries), whole=True), agent_at=pressed + 30)
    ctx.fleet = None                                                 # no Fleet over this scripted catalog
    if read == "before the tick":
        ctx.pinative.now = {SID: (after, CTX_NOW)}
    else:                                                            # the reader's own loop, between two of its steps
        settle = ctx.engine._settle_messages

        async def meanwhile():
            ctx.pinative.now = {SID: (after, CTX_NOW)}
            await settle()
        monkeypatch.setattr(ctx.engine, "_settle_messages", meanwhile)
        tick(ctx)
    tick(ctx)
    item = get_item(ctx.db, ID)
    assert session_flags(ctx.db) == {} and pane.keys == ["Enter"]
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("resolved_elsewhere", None, "answered_in_pane")
    assert item["answer"] == was and (was is None) == (what == "approval")
    assert records(ctx, AUDIT_OP) == [] and records(ctx, ownsubmit.APPROVE_OP) == []


def test_a_review_that_stands_open_is_submitted_at_the_next_tick(tmp_path, monkeypatch):
    ctx, pane = standing(tmp_path, monkeypatch)
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"]["by"], item["answer"]["receipt"]["state"]) == ("answered", "policy",
                                                                                         "recorded")
    assert current_counts(ctx)["unread"] == 0
    # The tick's own settle of answers cut off did not take it for one, though its task had not begun.
    assert [(one["device_id"], one["status"]) for one in records(ctx)][-2:] == [
        (GATEWAY_DEVICE, "calling"), (GATEWAY_DEVICE, "answered")]


def test_a_review_that_shows_other_answers_than_he_chose_is_left_for_his_eye(tmp_path, monkeypatch):
    ctx, pane = standing(tmp_path, monkeypatch)
    pane.answers[0] = "Red"                                          # changed at the terminal since his taps
    tick(ctx)
    assert pane.open and pane.keys == []                             # the gateway's one look sent no key
    item = get_item(ctx.db, ID)
    assert shape(ctx) == OPEN_REVIEW and item["options"][0]["enabled"]
    assert "1. Which colour for the self-test? **Red**" in item["context"]   # as the dialog reads, for his eye
    receipt = item["answer"]["receipt"]
    assert (item["answer"]["by"], receipt["state"], receipt["code"], receipt["text"]) == (
        "policy", "refused", "not_sent", NATIVE_NOT_SENT["other_step"])
    assert read_forms(ctx.db)[ID] == Progress(3, ("Red", "Small"))
    assert current_counts(ctx)["unread"] == 1 and submit_only(item) is None
    tick(ctx); tick(ctx)
    assert pane.keys == [] and [one["tries"] for one in records(ctx, AUDIT_OP)] == [1]   # and no second try
    assert tap(ctx, "1") == 202                                      # his own tap on its button submits what he saw
    assert not pane.open and his_receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: "Red", SIZE["question"]: "Small"}


def test_a_dialog_that_never_reads_the_same_twice_is_looked_at_once(tmp_path, monkeypatch):
    ctx, pane = standing(tmp_path, monkeypatch)
    drawn, colours = pane.shown, iter(["Red", "Blue", "Green"] * 9)

    def flapping():
        if pane.open and pane.tab == len(pane.questions):
            pane.answers[0] = next(colours)
        return drawn()
    pane.shown = flapping
    tick(ctx); tick(ctx); tick(ctx)
    assert pane.open and pane.keys == []                             # no key was ever sent
    assert [one["tries"] for one in records(ctx, AUDIT_OP)] == [1]
    assert shape(ctx) == OPEN_REVIEW and get_item(ctx.db, ID)["options"][0]["enabled"]


def test_a_step_of_his_that_finds_the_dialog_at_its_review_leaves_that_review_for_his_eye(tmp_path):
    ctx, pane = made(tmp_path)
    pane.pick(3); pane.pick(2)                                       # Blue and Large, chosen at the terminal
    assert pane.tab == len(pane.questions) and shape(ctx)[2]["step"] == 1
    assert tap(ctx, "2") == 202                                      # his tap on the first question, as he saw it
    assert pane.keys == [] and pane.open
    assert (his_receipt(ctx)["state"], his_receipt(ctx)["code"], his_receipt(ctx)["text"]) == (
        "refused", "not_sent", NATIVE_NOT_SENT["other_step"])
    item = get_item(ctx.db, ID)
    assert shape(ctx) == OPEN_REVIEW and item["options"][0]["enabled"]   # hera put the item at the review,
    assert item["context"].endswith("**Blue**\n2. Which size for the self-test? **Large**")   # which he did not choose
    assert (item["answer"]["by"], item["answer"]["receipt"]["state"]) == ("app", "refused")
    assert submit_only(item) is None and records(ctx, AUDIT_OP) == [] and ctx.ha_tasks == {}
    assert current_counts(ctx) == {**current_counts(ctx), "unread": 1, "questions": 1}
    tick(ctx); tick(ctx)
    assert pane.keys == [] and shape(ctx) == OPEN_REVIEW and records(ctx, AUDIT_OP) == []
    assert tap(ctx, "1") == 202                                      # the button is his
    assert not pane.open and his_receipt(ctx)["state"] == "recorded"


# The second guard: what was tried is kept, whatever the item's answer says.

def test_a_review_that_reads_as_one_tried_before_is_not_taken_again_and_no_call_past_the_bound(tmp_path):
    ctx = make_ctx(tmp_path)

    def take(item):
        async def go():
            with txn(ctx.db):
                return ownsubmit.take(ctx, item, ctx.clock.now())
        return run(go())

    def reading(colour):
        item = review()
        return {**item, "context": item["context"].replace("**Green**", f"**{colour}**")}
    first = take(reading("Green"))
    assert (first["state"], first["stream"], first["answer"]["by"]) == ("sending", None, "policy")
    assert take(reading("Green")) is None                            # as it read before: once
    assert take(reading("Red")) is not None and take(reading("Red")) is None
    assert take(reading("Blue")) is not None
    assert take(reading("Teal")) is None                             # the call's tries are spent
    assert [one["tries"] for one in records(ctx, AUDIT_OP)] == list(range(1, TRIES_MOST + 1))
    other = {**reading("Green"), "id": "page:" + "0" * 32}
    assert take(other) is not None                                   # another call's review is its own


# A delivery that fails: an ordinary question, with its button.

def test_a_submit_that_is_not_delivered_leaves_an_ordinary_question_and_is_not_tried_again(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202
    pane.on_key = lambda key: pane.tab == len(pane.questions) and key == "Up"   # on the review, Up does not take
    pane.keys.clear()
    assert tap(ctx, "1") == 202
    assert pane.keys == ["Down", "Up", "Enter", "Down", "Up"] and pane.open and pane.pointer == 2
    item = get_item(ctx.db, ID)
    assert shape(ctx) == OPEN_REVIEW
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [("1", SUBMIT_ANSWERS, True)]
    receipt = item["answer"]["receipt"]
    assert (item["answer"]["by"], receipt["state"], receipt["code"]) == ("policy", "refused", "not_sent")
    assert redelivery.read_waits(ctx.db) == {}                       # not kept for another try: it is not his
    assert ctx.db.execute("SELECT COUNT(*) FROM items WHERE id >= 'pipe:' AND id < 'pipe;'").fetchone()[0] == 0
    assert current_counts(ctx) == {**current_counts(ctx), "unread": 1, "blocking": 1, "questions": 1, "badge": 1}
    assert [(one["device_id"], one["status"], one["reason"]) for one in records(ctx)][-2:] == [
        (GATEWAY_DEVICE, "calling", None), (GATEWAY_DEVICE, "not_sent", "arrow_moved")]
    keys = list(pane.keys)
    tick(ctx); tick(ctx)
    assert pane.keys == keys and shape(ctx) == OPEN_REVIEW and len(records(ctx, AUDIT_OP)) == 1
    # His own tap on its button then goes as any answer of his does.
    pane.on_key = None
    assert tap(ctx, "1") == 202
    assert his_receipt(ctx)["state"] == "recorded" and not pane.open
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"]["by"], item["answer"]["device_id"]) == ("answered", "app", ctx.device)


def test_a_submit_whose_enter_is_never_confirmed_is_uncertain_as_his_own_would_be(tmp_path, monkeypatch):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202
    pane.on_key = lambda key: pane.tab == len(pane.questions) and key == "Enter"
    assert tap(ctx, "1") == 202
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["answer"]["receipt"]["state"]) == ("uncertain", "blocking",
                                                                                   "uncertain")
    assert submit_only(item) is None and current_counts(ctx)["check"] == 1
    tick(ctx)
    assert len(records(ctx, AUDIT_OP)) == 1


def test_a_call_answered_at_the_terminal_meanwhile_closes_the_item_and_nothing_is_typed(tmp_path, monkeypatch):
    ctx, pane = standing(tmp_path, monkeypatch)
    pane.press("Enter")                                              # he submits at the terminal himself
    pane.keys.clear()
    ctx.pinative.now = {SID: (claudenative.judge(lines(*pane.entries[:2]), whole=True), CTX_NOW)}  # a stale reading
    tick(ctx)
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and (item["state"], item["reason"]["code"]) == ("resolved_elsewhere", "answered_in_pane")


# An answer of the gateway's own that a stop cut off.

def taken(ctx):
    """The standing review taken by the gateway and never handed to its executor, as a stop leaves one."""
    async def go():
        with txn(ctx.db):
            item = ownsubmit.take(ctx, get_item(ctx.db, ID), ctx.clock.now())
            return put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)
    return run(go())


def test_a_submit_cut_off_before_a_key_is_an_ordinary_question_again(tmp_path, monkeypatch):
    ctx, pane = standing(tmp_path, monkeypatch)
    item = taken(ctx)
    assert (item["state"], item["stream"], item["answer"]["by"]) == ("sending", None, "policy")
    assert native.settle_cut_off(ctx, item, ctx.clock.now()) == "refused"
    assert shape(ctx) == OPEN_REVIEW and redelivery.read_waits(ctx.db) == {}
    tick(ctx); tick(ctx)
    assert pane.keys == [] and shape(ctx) == OPEN_REVIEW and len(records(ctx, AUDIT_OP)) == 1


def test_a_tap_of_his_while_the_gateways_answer_is_on_its_way_is_told_that_it_was_answered(tmp_path, monkeypatch):
    ctx, pane = standing(tmp_path, monkeypatch)
    item = taken(ctx)
    body = {"answer_id": str(uuid.uuid4()), "choice": "1", "condition": None,
            "display_digest": item["display_digest"], "given_at": ts(ctx.clock.now()), "hold_ms": 0, "outbox": False,
            "path": "screen"}

    async def go():
        async with client_for(build_app(ctx)) as client:
            reply = await signed(client, "POST", f"/v1/items/{ID}/answer", body=json.dumps(body).encode(),
                                 keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return reply.status, await reply.json()
    status, said = run(go())
    assert (status, said["error"]["code"]) == (409, "already_answered")
    assert said["error"]["reason"] == "Approved by your standing policy."   # C11.1's line of that winner
    assert (said["winner"]["by"], said["winner"]["device_id"], said["winner"]["choice"]) == ("policy", None, "1")
    assert pane.keys == [] and get_item(ctx.db, ID)["answer"]["answer_id"] == item["answer"]["answer_id"]


def test_a_submit_cut_off_after_its_first_key_is_uncertain(tmp_path, monkeypatch):
    ctx, pane = standing(tmp_path, monkeypatch)
    item = taken(ctx)
    assert native._calling(ctx, ID, as_write(item["answer"]))
    assert native.settle_cut_off(ctx, item, ctx.clock.now()) == "uncertain"
    assert shape(ctx)[:2] == ("uncertain", "blocking")


# The gateway's own answer, as the receipts name it.

def test_an_answer_of_the_gateways_own_is_kept_under_its_pseudo_device():
    own = {"answer_id": "a-1", "by": "policy", "device_id": None, "via": None, "path": None, "choice": "1"}
    assert GATEWAY_DEVICE == "gateway" and writer_of(own) == GATEWAY_DEVICE
    assert as_write(own) == {**own, "device_id": GATEWAY_DEVICE} and own["device_id"] is None
    item = {"answer": own}
    assert holds_answer(item, GATEWAY_DEVICE, "a-1") and holds_answer(item, None, "a-1")
    assert not holds_answer(item, GATEWAY_DEVICE, "a-2") and not holds_answer(item, "7c1e2b9a40d3", "a-1")
    his = {"answer_id": "a-1", "by": "app", "device_id": "7c1e2b9a40d3", "via": None}
    assert writer_of(his) == "7c1e2b9a40d3" and as_write(his) is his
