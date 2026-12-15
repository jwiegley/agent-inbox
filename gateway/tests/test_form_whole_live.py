"""A form answered whole against a REAL Pi with the real pi-ask-user (the contracts' C8.30; John's J221 of
2026-12-14; the forms design's "The measurement that closes it"): under the scripted provider of
`fixtures/goal_state_faux.ts`, in a tmux session on a server of the test's own, with a made-up batch of three
questions: one of plain options, one of five options, and one that takes his own words. No model, no network, no
session of the fleet. The batch's dialog is Pi's own; the reader that makes the form's item, the ONE signed write
that answers every question, its hold, and the applier that then types (`executors.nativeform.send_form`) are the
gateway's own, unpatched and at their real pace.

It runs only where it is asked for, as `tests/test_typed_ask_live.py` does and by its own finding of the parts:
marked `hera`, and skipped unless AGENT_INBOX_ASK_LIVE is 1 and `pi`, tmux and pi-ask-user's extension are found,
the build that the running system installs or the `index.ts` that AGENT_INBOX_ASK_LIVE_EXT names. Each case says
which Pi and which pi-ask-user it ran, and with AGENT_INBOX_ASK_LIVE_OUT it writes what it typed and saw beside
that file's own, as `.form` and `.form-moved`: every command of the gateway's in order, each look with the screen
that it gave and what the gateway's own reader of a batch makes of it.

The second case is the same batch moved on at the terminal while the write is held: the test's own hand answers
the first question with another option than the write carries, so the write must type nothing, and the item must
come back at the step where the dialog stands. He then answers the rest from there by one write more.

Every word of every question and answer here is made up."""
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import pytest

from agent_inbox.executors import native, pibox
from agent_inbox.readers import pinative
from agent_inbox.readers.run import run_text
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, open_items
from agent_inbox.vocab import NATIVE_NOT_SENT, REVIEW_ASK
from tests.helpers import run, settled, until
from tests.livebuilds import version_of
from tests.test_form_submit import (RECORDED, SENDING, body_of, calls, done, entered, post, receipts, records, said,
                                    shape)
from tests.test_goal_dialogs_live import Pane, looked_before_each_enter
from tests.test_goal_live import NAME, placed
from tests.test_piasks import SID
from tests.test_typed_ask_live import Typist, parts

pytestmark = pytest.mark.hera
STORE = {"question": "Which fixture store shall the notes go to?", "context": "Only one store is indexed.",
         "options": [{"title": "The scratch store", "description": "Where drafts go"}, {"title": "The archive store"},
                     {"title": "Both stores"}], "allowFreeform": False}
PAGES = {"question": "Which page shall the fixture's index list first?",
         "options": [{"title": "The notes page"}, {"title": "The plans page", "description": "Three made-up plans"},
                     {"title": "The lists page"}, {"title": "The letters page"}, {"title": "The maps page"}]}
CALLED = {"question": "What shall the fixture's index page be called?",
          "options": [{"title": "Index"}, {"title": "Contents"}], "allowFreeform": True}
BATCH = [STORE, PAGES, CALLED]  # plain options; five options; one answered in his own words
WORDS = "The fixture's index, as the notes call it; $HOME and `x` are no words of mine"
ANSWERS = [{"choice": "2"}, {"choice": "4"}, {"text": WORDS}]
GIVEN = ["The archive store", "The letters page", WORDS]
HOLD_MS = 3000
# The keys of each question as a step sends them, and of the review (C8.18, C8.19), as the scripted panes of
# `tests/test_form_submit.py` take them: an option by its digit, seen, and Enter; his words by the pointer proved
# on option 1 (seen to move there from another), one Up to the typed answer's row, Enter, which opens the page's
# editor, the words, and Enter; and the review by Enter alone.
Q1, Q2, Q3, REVIEW = ["2", "Enter"], ["4", "Enter"], ["2", "1", "Up", "Enter", WORDS, "Enter"], ["Enter"]
STEPS = [("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None), ("chosen", 3),
         ("calling", None), ("answered", 4)]


def selected(title: str) -> dict:
    return {"status": "answered", "response": {"kind": "selection", "selections": [title]}}


class Whole(Typist):
    """`Typist`, whose commands may be every key of a form's pages and no other: a digit, Up or Down, Enter,
    Backspaces, and a literal text. `write` is John's one write of the whole form, held; `due` lets its hold fall
    due and waits for what the applier makes of it."""

    async def ran(self, argv, *, timeout, env=None, quiet=False):
        assert argv[:2] == ["tmux", "-u"] and env is not None and env["TMUX"] == ""
        result = await run_text(argv, timeout=timeout, env=env, quiet=quiet)   # a standing look's is a quiet one
        step = {"by": self.who, "ms": round((time.monotonic() - self.began) * 1000)}
        if argv[2] == "display-message":
            step.update(does="look", screen=None if result.text is None else result.text.split("\n")[:-1])
        elif argv[2:4] == ["send-keys", "-l"] and len(argv[-1]) == 1 and argv[-1] in "123456789":
            step.update(does="key", key=argv[-1], count=1)
        elif argv[2:4] == ["send-keys", "-l"]:
            step.update(does="type", text=argv[-1])
        else:
            keys = argv[5:]                                          # and no other key, ever
            assert argv[2] == "send-keys" and (set(keys) <= {"BSpace"} or keys in (["Enter"], ["Up"], ["Down"])), argv
            step.update(does="key", key=argv[-1], count=len(argv) - 5)
        self.seen.append(step)
        return result

    def write(self, item_id: str, answers: list[dict]) -> None:
        """His one write that answers the form of `item_id` whole from where its item stands, through the signed
        API, under a hold of HOLD_MS: accepted and held, and nothing typed for it yet."""
        del self.seen[:]
        self.ctx.clock.t += 120                                      # the API's own bound on a device's answers
        status, got = post(self.ctx, item_id, body_of(self.ctx, item_id, answers, hold_ms=HOLD_MS))
        assert status == 202 and (got["receipt"]["state"], got["receipt"]["code"]) == ("held", "form"), got
        assert self.seen == [] and get_item(self.ctx.db, item_id)["state"] == "held"

    def due(self, within: float = 120.0) -> list[dict]:
        """The write's hold falls due, and the applier types at its own pace until the write has its outcome: the
        commands that the gateway ran for it."""
        ctx = self.ctx
        del self.seen[:]
        ctx.clock.advance(HOLD_MS / 1000 + 1)
        self.who, self.began = "applier", time.monotonic()

        async def go():
            await ctx.holds.tick(ctx.clock.now())
            await settled(ctx, ctx.device, ctx.answer_id, timeout_s=within)
            await until(lambda: not ctx.ha_tasks, timeout=30)
        run(go())
        return list(self.seen)

    def rounds(self, count: int = 3) -> None:
        """`count` rounds of the reader, each with the engine's tick after it."""
        self.who, self.began = "reader", time.monotonic()
        for _ in range(count):
            run(self.ctx.pinative.refresh_local())
            run(self.ctx.engine.tick())


def did(steps: list[dict]) -> list:
    """The keys and the texts of `steps`, in order: a key by its name, with its count where it was sent more than
    once in one command, and a text as it was typed."""
    return [step["text"] if step["does"] == "type" else step["key"] if step["count"] == 1
            else (step["key"], step["count"]) for step in steps if step["does"] != "look"]


def batch_of(screen: list[str] | None):
    """The batch that a look's screen shows, its first line tmux's flags of the pane, as the gateway's own reader
    of one reads it."""
    return pibox.read_batch([line.rstrip() for line in screen[1:]]) if screen else None


def read_of(screen: list[str] | None) -> dict | None:
    """What `batch_of` makes of a look, for a transcript: the page shown, from 1, or `review`; which questions
    are ticked; the option that the pointer is on; and the words in the editor of a typed answer."""
    batch = batch_of(screen)
    if batch is None:
        return None
    return {"at": "review" if batch.page is None else batch.page + 1, "answered": list(batch.answered),
            "pointer": None if batch.box is None else batch.box.highlighted(),
            "editor": None if batch.editor is None else batch.editor.text,
            "review": None if batch.review is None else [list(one) for one in batch.review]}


def stands(pane: Pane) -> tuple | None:
    """Where the real dialog stands on the pane now: the page shown, from 1, None for the review, and which
    questions are ticked. None where the pane shows no batch."""
    batch = pibox.read_batch(pane.screen())
    return None if batch is None else (None if batch.page is None else batch.page + 1, batch.answered)


def result_of(pane: Pane, call_id: str) -> dict | None:
    """The call's result as Pi's own session file holds it: the message of the role `toolResult` that names the
    call, None while the file holds none."""
    (record,) = (pane.root / SID).glob("*.jsonl")
    for line in record.read_text().splitlines():
        message = json.loads(line).get("message") or {}
        if message.get("role") == "toolResult" and message.get("toolCallId") == call_id:
            return message
    return None


def lines_of(pane: Pane) -> list[str]:
    (record,) = (pane.root / SID).glob("*.jsonl")
    return record.read_text().splitlines()


def versions(found: tuple) -> dict:
    """The Pi and the pi-ask-user that a case ran, each by its build's own name."""
    pi, _, ext = found
    return {"pi": version_of(os.path.realpath(pi), "pi") or "as found",
            "pi-ask-user": version_of(ext, "pi-ask-user") or "as named"}


def told(gateway: Whole, pane: Pane, name: str, hand: list[str], steps: list[dict], item_id: str, call_id: str,
         seconds: float) -> dict:
    """One fall of a hold as the transcript keeps it: what the test's own hand did before it, every command of
    the gateway's in order with the screen that each look gave and its reading, the keys alone, the write's
    receipts in order, the audit's records by their status and step, the item afterwards, what Pi's own file says
    came of the call, and the screen afterwards."""
    ctx = gateway.ctx
    stored, result = get_item(ctx.db, item_id), result_of(pane, call_id)
    return {"run": name, "hand": hand, "seconds": round(seconds, 2),
            "gateway": [{**{key: value for key, value in step.items() if key != "screen"},
                         **({"read": read_of(step["screen"]), "screen": placed(pane.base, step["screen"] or [])}
                            if step["does"] == "look" else {})} for step in steps],
            "keys": did(steps), "looks": sum(step["does"] == "look" for step in steps),
            "receipts": [list(one) for one in receipts(ctx, item_id)],
            "audit": [list(one) for one in calls(ctx)],
            "item": [stored["state"], stored["stream"], (stored["reason"] or {}).get("code"),
                     {key: stored["form"][key] for key in ("step", "steps", "review")}],
            "result": None if result is None else {"text": result["content"][0]["text"],
                                                   "details": result.get("details")},
            "after": placed(pane.base, pane.screen())}


def kept_as(out: str | None, suffix: str, found: tuple, runs: list[dict]) -> None:
    """The transcript of a case, where AGENT_INBOX_ASK_LIVE_OUT asks for one: beside that file, under `suffix`."""
    if not out:
        return
    about = {"day": time.strftime("%Y-%m-%d"), **versions(found), "pace": {
        "SETTLE_S": native.SETTLE_S, "LOOKS_MOST": native.LOOKS_MOST, "CONFIRM_EVERY_S": native.CONFIRM_EVERY_S,
        "CONFIRM_READS_MOST": native.CONFIRM_READS_MOST}, "hold_ms": HOLD_MS, "batch": BATCH, "answers": ANSWERS}
    Path(out + suffix).write_text(json.dumps({"about": about, "runs": runs}, indent=1, ensure_ascii=True) + "\n")


def opened(gateway: Whole, pane: Pane) -> tuple[dict, pinative.Asked]:
    """The batch asked by the scripted provider, and the form's item that the gateway's own reader then makes of
    it: the item, at its first question with all three said, and the call as the reader read it."""
    pane.arm(("ask_user", {"questions": BATCH}))
    pane.say("Ask me the scripted questions.")
    item = gateway.item()
    asked = gateway.ctx.pinative.readings()[SID][0].asked
    assert isinstance(asked, pinative.Asked) and len(asked.batch) == 3
    assert asked.batch_freeform == (False, True, True) and asked.batch_multiple == (False, False, False)
    assert item["id"] == native_id(SID, asked.call_id)
    assert shape(gateway.ctx, item["id"]) == ("open", "blocking", {"step": 1, "steps": 4, "review": False},
                                              STORE["question"])
    assert item["marks"]["needs_pane"] is None
    assert [(one["ask"], [option["label"] for option in one["options"]], one["typed"], one["select"], one["done"],
             one["answered"]) for one in item["form"]["questions"]] == [
        (question["question"], [option["title"] for option in question["options"]], typed, None, False, None)
        for question, typed in zip(BATCH, (False, True, True))]
    assert all(option["enabled"] for one in item["form"]["questions"] for option in one["options"])
    assert stands(pane) == (1, (False, False, False))
    return item, asked


def test_a_real_batch_of_three_is_answered_whole_by_one_write_and_pis_record_holds_each_answer(tmp_path, capsys):
    found = parts()
    assert native.SETTLE_S > 0 and native.CONFIRM_EVERY_S > 0        # the pace that ships, and no test's own
    tmux_dir = tempfile.mkdtemp(prefix="agf-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    runs = []
    try:
        gateway = Whole(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        item, asked = opened(gateway, pane)
        item_id, call_id = item["id"], asked.call_id

        # ONE signed write with an answer for each question, held: nothing is typed while it is.
        gateway.write(item_id, ANSWERS)
        assert stands(pane) == (1, (False, False, False)) and pane.results("ask_user") == []
        began = time.monotonic()
        steps = gateway.due()
        runs.append(told(gateway, pane, "three answers by one write", [], steps, item_id, call_id,
                         time.monotonic() - began))

        # Each question by the keys of its step, and the review by Enter alone; a look that the gateway got
        # stands before every Enter.
        assert did(steps) == [*Q1, *Q2, *Q3, *REVIEW], runs[-1]["keys"]
        assert looked_before_each_enter(steps)
        # Each question's proof: its `chosen` record before the `calling` record of the next, and its receipt.
        assert calls(ctx) == STEPS
        assert receipts(ctx, item_id)[1:] == [SENDING, entered(1, 3), entered(2, 3), entered(3, 3), RECORDED]
        chosen = [one for one in records(ctx) if one["status"] == "chosen"]
        assert [one["step"] for one in chosen] == [1, 2, 3]
        assert (chosen[2]["typed"], chosen[2]["erased"]) == (len(WORDS), 0)   # his words: counts, never words
        assert WORDS not in json.dumps(records(ctx))
        # The review, as the gateway read it at its last look before the Enter that submits: every question
        # ticked, and under each the answer given, the two labels and his words.
        last = [step for step in steps if step["does"] == "look"][-1]
        assert steps[-1]["does"] == "key" and steps[-2] is last
        review = batch_of(last["screen"])
        assert review is not None and review.page is None and review.answered == (True, True, True)
        assert pibox.reviewed(review, asked.batch, (None, None, WORDS)) == tuple(GIVEN)
        # The submit, proven by the session's own record and by nothing on the screen.
        assert pinative.batch_result_of(lines_of(pane), call_id) == {
            "answers": ((GIVEN[0],), (GIVEN[1],), None), "typed": (None, None, WORDS), "cancelled": False}
        assert said(ctx) == RECORDED
        # The item closed as answered, at its review, which lists every answer.
        assert shape(ctx, item_id) == ("answered", None, {"step": 4, "steps": 4, "review": True}, REVIEW_ASK)
        closed = get_item(ctx.db, item_id)
        assert closed["reason"]["code"] == "answered" and closed["form"]["questions"] is None
        assert closed["context"].endswith(
            f"1. {STORE['question']} **{GIVEN[0]}**\n2. {PAGES['question']} **{GIVEN[1]}**\n"
            f"3. {CALLED['question']} **{WORDS}**")
        # And the tool's result in Pi's own session file holds exactly the three answers given.
        result = result_of(pane, call_id)
        assert result["toolName"] == "ask_user" and len(pane.results("ask_user")) == 1
        details = result["details"]
        assert (details["kind"], details["cancelled"]) == ("batch", False)
        assert [one["question"] for one in details["questions"]] == [question["question"] for question in BATCH]
        assert details["answers"] == [selected(GIVEN[0]), selected(GIVEN[1]),
                                      {"status": "answered", "response": {"kind": "freeform", "text": WORDS}}]
        assert all(answer in result["content"][0]["text"] for answer in GIVEN)
        # The dialog is gone from the pane, and the reader's later rounds leave the item closed and open none.
        pane.wait(lambda: pibox.read_batch(pane.screen()) is None, "the batch gone from the pane")
        gateway.rounds()
        assert shape(ctx, item_id)[:2] == ("answered", None) and open_items(ctx.db) == []
        with capsys.disabled():
            print(f"\nforms-1 measured, whole: {json.dumps(versions(found))}; {len(did(steps))} keys and "
                  f"{runs[-1]['looks']} looks in {runs[-1]['seconds']} s; receipt {said(ctx)[0]}")
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True)
        shutil.rmtree(tmux_dir, ignore_errors=True)
        kept_as(os.environ.get("AGENT_INBOX_ASK_LIVE_OUT"), ".form", found, runs)


def test_a_real_batch_moved_on_at_the_terminal_while_the_write_is_held_gets_no_key_and_comes_back_there(
        tmp_path, capsys):
    found = parts()
    assert native.SETTLE_S > 0 and native.CONFIRM_EVERY_S > 0
    tmux_dir = tempfile.mkdtemp(prefix="agf-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    runs = []
    try:
        gateway = Whole(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        item, asked = opened(gateway, pane)
        item_id, call_id = item["id"], asked.call_id

        # The write is held; and the test's own hand, as at the terminal, answers the first question meanwhile
        # with ANOTHER option than the write carries: its digit, and Enter.
        gateway.write(item_id, ANSWERS)
        for key in ("3", "Enter"):
            pane.tmux("send-keys", "-t", f"={NAME}:", key)
            time.sleep(0.6)
        pane.wait(lambda: stands(pane) == (2, (True, False, False)), "the second question's page")
        began = time.monotonic()
        steps = gateway.due()
        runs.append(told(gateway, pane, "the dialog at its second question when the hold fell due",
                         ["key: 3", "key: Enter"], steps, item_id, call_id, time.monotonic() - began))

        # One look, and no key: the write ends `other_step`, with no record of a call in the audit.
        assert did(steps) == [] and [step["does"] for step in steps] == ["look"]
        assert said(ctx) == ("refused", "not_sent", NATIVE_NOT_SENT["other_step"]) and calls(ctx) == []
        # The item is open again at the step where the dialog stands, its first question done with no answer that
        # the gateway saw; and the dialog is as the hand left it.
        assert shape(ctx, item_id) == ("open", "blocking", {"step": 2, "steps": 4, "review": False},
                                       PAGES["question"])
        assert done(ctx, item_id) == [(True, None), (False, None), (False, None)]
        assert stands(pane) == (2, (True, False, False)) and pane.results("ask_user") == []
        gateway.rounds()                                             # and the reader's later rounds leave it there
        assert shape(ctx, item_id) == ("open", "blocking", {"step": 2, "steps": 4, "review": False},
                                       PAGES["question"])
        assert [one["id"] for one in open_items(ctx.db)] == [item_id]

        # He answers the rest from there by one write more: the two questions left, and the review, which
        # shows the terminal's own answer to the first; that answer is what Pi's record then holds for it.
        gateway.write(item_id, ANSWERS[1:])
        began = time.monotonic()
        steps = gateway.due()
        runs.append(told(gateway, pane, "the rest by one write more, from the second question", [], steps,
                         item_id, call_id, time.monotonic() - began))
        assert did(steps) == [*Q2, *Q3, *REVIEW], runs[-1]["keys"]
        assert looked_before_each_enter(steps) and said(ctx) == RECORDED
        assert calls(ctx) == [("calling", None), ("chosen", 2), ("calling", None), ("chosen", 3),
                              ("calling", None), ("answered", 4)]
        assert receipts(ctx, item_id)[1:] == [SENDING, entered(2, 3), entered(3, 3), RECORDED]
        assert shape(ctx, item_id) == ("answered", None, {"step": 4, "steps": 4, "review": True}, REVIEW_ASK)
        details = result_of(pane, call_id)["details"]
        assert (details["kind"], details["cancelled"]) == ("batch", False)
        assert details["answers"] == [selected("Both stores"), selected(GIVEN[1]),
                                      {"status": "answered", "response": {"kind": "freeform", "text": WORDS}}]
        with capsys.disabled():
            print(f"\nforms-1 measured, moved: {json.dumps(versions(found))}; no key and {runs[0]['looks']} look "
                  f"in {runs[0]['seconds']} s, receipt {runs[0]['receipts'][-1][:2]}; then {len(did(steps))} keys "
                  f"in {runs[-1]['seconds']} s, receipt {said(ctx)[0]}")
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True)
        shutil.rmtree(tmux_dir, ignore_errors=True)
        kept_as(os.environ.get("AGENT_INBOX_ASK_LIVE_OUT"), ".form-moved", found, runs)
