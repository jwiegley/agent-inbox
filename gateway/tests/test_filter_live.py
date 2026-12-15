"""Text in the filter of a REAL pi-ask-user box, and the gateway's own digit landing in one (the contracts' C8.15;
CC-190; John's questions of 2026-12-14 and 12-15): a real Pi with the real pi-ask-user under the scripted provider
of `fixtures/goal_state_faux.ts`, in a tmux session on a server of the test's own, with made-up questions. No
model, no network, no session of the fleet. The dialog is Pi's own; the reader that makes the item, the signed
answer, its hold, the native executor and the form's are the gateway's own, unpatched and at their real pace.

It runs only where it is asked for, as `tests/test_typed_ask_live.py` does and by its finding of the parts: marked
`hera`, and skipped unless AGENT_INBOX_ASK_LIVE is 1 and `pi`, tmux and pi-ask-user's extension are found.

Four cases. A question in a pane of 108 columns by 87 rows, the comment's row on, into whose filter the test's
own hand types 34 characters that match no option, as John's question of 2026-12-14 stood: the answer stops at
once, `typed_into`, with one look and no key, and no try follows; once the hand has cleared the filter the same
question is answered. The same box at 96 columns, where the wide box's list wraps the comment's row: read, and
answered. The gateway's own digit made to land in a box of fewer options, the question having been answered at
the terminal between the gateway's look and its key: the digit is the other box's filter, its list is emptied,
and the gateway takes the digit out again and sends nothing more. And a batch of four, three and three options in
a wide box at 96 columns, whose list shows a window of its rows and wraps the comment's row: answered whole.

Every word of every question and answer here is made up."""
import json
import os
import shutil
import subprocess
import tempfile
import time

import pytest

from agent_inbox.executors import native, pibox
from agent_inbox.readers import pinative
from agent_inbox.redelivery import Redelivery, read_waits
from agent_inbox.store import get_item, open_items
from agent_inbox.vocab import NATIVE_NOT_SENT, NOT_DELIVERED_FINAL
from tests.helpers import run
from tests.test_form_submit import RECORDED, SENDING, calls, entered, receipts, said
from tests.test_form_whole_live import Whole, did, lines_of, result_of, stands
from tests.test_goal_dialogs_live import Pane, looked_before_each_enter
from tests.test_goal_live import NAME
from tests.test_native_answer import receipt
from tests.test_piasks import SID
from tests.test_typed_ask_live import parts

pytestmark = pytest.mark.hera
TARGET = f"={NAME}:"
STORES = [{"title": "The scratch store", "description": "Where drafts go"}, {"title": "The archive store"},
          {"title": "Both stores"}]
ONE = {"question": "Which fixture store shall the notes go to?", "context": "Only one store is indexed.",
       "options": STORES, "allowComment": True}
AGAIN = {"question": "And which store shall hold the fixture's log?", "options": STORES, "allowComment": True}
TWO = {"question": "Shall the fixture's index be signed?", "options": [{"title": "Signed"}, {"title": "Unsigned"}]}
UNMATCHED = "none-of-these-made-up-options-zzqx"                    # 34 characters, and no option's
TYPED_INTO = "something is typed in the box; clear it at the terminal"
TAIL = ", which is the one that the made-up notes of the fixture speak for"
LISTED = {"allowComment": True, "questions": [
    {"question": ONE["question"], "context": ONE["context"],
     "options": [{"title": title + TAIL} for title in ("The scratch store", "The archive store", "Both stores",
                                                       "Neither store")]},
    {"question": "Which page shall the fixture's index list first?",
     "options": [{"title": title + TAIL} for title in ("The notes page", "The plans page", "The lists page")]},
    {"question": "What shall the fixture's index page be called?",
     "options": [{"title": "Index"}, {"title": "Contents"}, {"title": "Register"}]}]}


class Handed(Whole):
    """`Whole`, with the test's own hand between the gateway's look and its key: `before` is called once, right
    before the first digit that the gateway sends, with the dialog as the gateway's look left it."""
    before = None

    async def ran(self, argv, *, timeout, env=None, quiet=False):
        digit = argv[2:4] == ["send-keys", "-l"] and len(argv[-1]) == 1 and argv[-1] in "123456789"
        if digit and self.before is not None:
            hand, self.before = self.before, None
            hand()
        return await super().ran(argv, timeout=timeout, env=env, quiet=quiet)


def box_of(pane: Pane):
    return pibox.read_box(pane.screen())


def asked_of(arguments: dict) -> pinative.Asked:
    return pinative._call("call", None, arguments)


def shows(pane: Pane, arguments: dict) -> bool:
    """Whether the pane shows the box of the call of `arguments`, one that a key may be sent to."""
    box = box_of(pane)
    return box is not None and pibox.fits(box, asked_of(arguments)) is None


def hand(pane: Pane, *keys: str) -> None:
    for key in keys:
        pane.tmux("send-keys", "-t", TARGET, key)
        time.sleep(0.6)


def round_and_tick(ctx) -> None:
    run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())


def looks(steps: list[dict]) -> int:
    return sum(step["does"] == "look" for step in steps)


def ended(tmux_dir: str) -> None:
    subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                   capture_output=True)
    shutil.rmtree(tmux_dir, ignore_errors=True)


def test_a_real_box_whose_filter_matches_no_option_stops_the_answer_at_once_with_no_key(tmp_path, capsys):
    found = parts()
    assert native.SETTLE_S > 0 and "typed_into" in NOT_DELIVERED_FINAL
    tmux_dir = tempfile.mkdtemp(prefix="agi-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    try:
        gateway = Handed(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        pane.tmux("resize-window", "-t", TARGET, "-x", "108", "-y", "87")
        pane.arm(("ask_user", ONE), ("ask_user", AGAIN))
        pane.say("Ask me the scripted questions.")
        first = gateway.item()
        pane.wait(lambda: shows(pane, ONE), "the question's box, at 108 columns")
        assert len(pane.screen()) == 87 and box_of(pane).comment is False and box_of(pane).freeform
        assert any(pibox.SPLIT + " " in line[2:] for line in pane.screen() if line.startswith(pibox.LEFT + "Filter:"))

        # The test's own hand, as whatever typed into John's box: 34 characters that match no option.
        pane.tmux("send-keys", "-t", TARGET, "-l", UNMATCHED)
        pane.wait(lambda: box_of(pane) is not None and box_of(pane).unmatched, "the list emptied by its filter")
        stood = pane.screen()
        assert any("No matching options" in line for line in stood) and box_of(pane).query == UNMATCHED
        assert [row.number for row in box_of(pane).rows] == [None, None] and pibox.on_comment(box_of(pane))

        # His tap: one look, no key, and told at once what stands there. No try follows.
        began = time.monotonic()
        steps = gateway.tap(first, "2")
        took = time.monotonic() - began
        assert did(steps) == [] and looks(steps) == 1, steps
        assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("undelivered", "typed_into")
        assert receipt(ctx)["text"] == f"Not delivered: {TYPED_INTO}"
        assert NATIVE_NOT_SENT["typed_into"] == f"Not sent: {TYPED_INTO}"
        stored = get_item(ctx.db, first["id"])
        assert (stored["state"], stored["stream"], stored["reason"]["code"]) == ("undelivered", None, "not_delivered")
        assert calls(ctx) == [] and pane.results("ask_user") == []
        assert pane.screen() == stood                                # the box is as the hand left it
        # The reader's next round and the engine's next tick: the question is back, with the answer's own line.
        round_and_tick(ctx)
        back = get_item(ctx.db, first["id"])
        assert (back["state"], back["stream"] is not None) == ("open", True)
        assert back["answer"]["receipt"]["text"] == f"Not delivered: {TYPED_INTO}" and read_waits(ctx.db) == {}
        assert [one["enabled"] for one in back["options"]] == [True] * 3

        # The hand clears the filter (Escape there empties it and cancels nothing), and the same tap is delivered.
        hand(pane, "Escape")
        pane.wait(lambda: shows(pane, ONE), "the list again, its filter empty")
        steps = gateway.tap(back, "2")
        assert did(steps) == ["2", "Enter"] and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user") == ["User answered: The archive store"]

        # The same box at 96 columns: the wide box's list is narrower than the comment's row, which wraps. Till
        # CC-190 no such screen was read at all.
        second = gateway.item((first["id"],))
        pane.tmux("resize-window", "-t", TARGET, "-x", "96", "-y", "30")
        pane.wait(lambda: shows(pane, AGAIN) and len(pane.screen()[0]) <= 96, "the next question's box, at 96 columns")
        assert any(line.startswith(pibox.LEFT + "    selection ") for line in pane.screen())   # the row's second line
        assert box_of(pane).comment is False and [row.number for row in box_of(pane).rows] == [1, 2, 3, None, None]
        steps = gateway.tap(second, "3")
        assert did(steps) == ["3", "Enter"] and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user")[-1] == "User answered: Both stores"
        with capsys.disabled():
            print(f"\nfilter-live, typed into: no key and 1 look in {took:.2f} s, receipt undelivered typed_into; "
                  f"cleared, then 2 keys, recorded; at 96 columns 2 keys, recorded")
    finally:
        ended(tmux_dir)


def test_the_gateways_own_digit_that_lands_in_another_real_box_is_taken_out_again(tmp_path, capsys):
    found = parts()
    assert native.SETTLE_S > 0
    tmux_dir = tempfile.mkdtemp(prefix="agi-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    try:
        gateway = Handed(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        pane.arm(("ask_user", {**ONE, "allowComment": False}), ("ask_user", TWO))
        pane.say("Ask me the scripted questions.")
        first = gateway.item()
        pane.wait(lambda: shows(pane, ONE), "the question's box")

        # Between the gateway's look and its digit the question is answered at the terminal, and the session asks
        # the next one, of TWO options: the state in which a digit is typed text, the list showing fewer options
        # than the digit when the key lands.
        def answered_meanwhile():
            hand(pane, "1", "Enter")
            pane.wait(lambda: shows(pane, TWO), "the next question's box")
        gateway.before = answered_meanwhile
        steps = gateway.tap(first, "3")
        assert gateway.before is None
        # The digit, a look that shows it as the other box's filter with no option under it, one Backspace, and
        # ONE look more, which shows that filter empty and the list whole (CC-191): the last command of all.
        assert did(steps) == ["3", "BSpace"], steps
        at = next(index for index, step in enumerate(steps) if step["does"] == "key" and step["key"] == "BSpace")
        assert [step["does"] for step in steps[at - 1:]] == ["look", "key", "look"]
        after_digit, after_erase = steps[at - 1]["screen"], steps[-1]["screen"]
        seen = pibox.read_box([line.rstrip() for line in after_digit[1:]])
        assert (seen.query, seen.unmatched, [row.number for row in seen.rows]) == ("3", True, [None])
        assert native._filter_of(after_digit) == "3" and native._filter_of(after_erase) == ""
        assert [row.number for row in pibox.read_box([line.rstrip() for line in after_erase[1:]]).rows] == [1, 2, None]
        assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("retrying", "digit_typed")
        # The other question's box is as it was before the digit: its filter empty, its list whole, no answer.
        pane.wait(lambda: shows(pane, TWO), "the other box with its filter empty again")
        assert box_of(pane).query == "" and box_of(pane).highlighted() == 1
        assert pane.results("ask_user") == ["User answered: The scratch store"]

        # The kept answer's next try finds its call answered at the terminal, and sends nothing.
        del gateway.seen[:]

        async def one():
            redo = Redelivery(ctx)
            redo._begun = True
            begun = await redo.tick()
            await redo.settled()
            return begun
        ctx.clock.advance(read_waits(ctx.db)[first["id"]]["next_at"] - ctx.clock.now())
        assert run(one()) == [first["id"]] and did(gateway.seen) == []
        closed = get_item(ctx.db, first["id"])
        assert (closed["state"], closed["reason"]["code"]) == ("resolved_elsewhere", "answered_in_pane")
        # And the other question is answered from the inbox as any is.
        second = gateway.item((first["id"],))
        assert second["ask"] == TWO["question"]
        steps = gateway.tap(second, "2")
        assert did(steps) == ["2", "Enter"] and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user")[-1] == "User answered: Unsigned"
        with capsys.disabled():
            print("\nfilter-live, own digit: 3 into a box of two, seen as its filter, one Backspace, retrying "
                  "digit_typed; the box whole again; the next question recorded")
    finally:
        ended(tmux_dir)


def test_a_real_batch_in_a_wide_box_that_wraps_the_comments_row_is_answered_whole(tmp_path, capsys):
    found = parts()
    assert native.SETTLE_S > 0
    tmux_dir = tempfile.mkdtemp(prefix="agi-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    try:
        gateway = Handed(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        pane.tmux("resize-window", "-t", TARGET, "-x", "96", "-y", "30")
        pane.arm(("ask_user", LISTED))
        pane.say("Ask me the scripted questions.")
        item = gateway.item()
        asked = ctx.pinative.readings()[SID][0].asked
        assert [len(options) for _, _, options in asked.batch] == [4, 3, 3] and asked.batch_freeform == (True,) * 3
        pane.wait(lambda: stands(pane) == (1, (False, False, False)), "the batch's first page")
        # The page as it opens: a window of its rows, the comment's row out of it; the digit 3 would bring that
        # row in, on two lines, which till CC-190 no reader read.
        first = pibox.read_batch(pane.screen()).box
        assert (first.window, first.comment, [row.number for row in first.rows]) == (6, None, [1, 2, 3])
        assert len(pane.screen()[0]) <= 96

        gateway.write(item["id"], [{"choice": "3"}, {"choice": "2"}, {"choice": "1"}])
        began = time.monotonic()
        steps = gateway.due()
        took = time.monotonic() - began
        # The first two pages hide the comment's row: it is looked at first (1 and Up), then the option's digit.
        # The third shows every row, the pointer on the option meant: proved by 2, then 1.
        assert did(steps) == ["1", "Up", "3", "Enter", "1", "Up", "2", "Enter", "2", "1", "Enter", "Enter"], did(steps)
        assert looked_before_each_enter(steps) and said(ctx) == RECORDED
        assert receipts(ctx, item["id"])[1:] == [SENDING, entered(1, 3), entered(2, 3), entered(3, 3), RECORDED]
        wrapped = [step["screen"] for step in steps if step["does"] == "look"
                   and any(line.startswith(pibox.LEFT + "    selection ") for line in step["screen"])]
        assert wrapped                                               # the gateway read pages that show the row so
        given = ["Both stores" + TAIL, "The plans page" + TAIL, "Index"]
        assert pinative.batch_result_of(lines_of(pane), asked.call_id) == {
            "answers": tuple((one,) for one in given), "typed": (None, None, None), "cancelled": False}
        details = result_of(pane, asked.call_id)["details"]
        assert [one["response"]["selections"] for one in details["answers"]] == [[one] for one in given]
        assert open_items(ctx.db) == [] and get_item(ctx.db, item["id"])["state"] == "answered"
        with capsys.disabled():
            print(f"\nfilter-live, wide batch at 96 columns: {len(did(steps))} keys and {looks(steps)} looks in "
                  f"{took:.2f} s, receipt {said(ctx)[0]}; {json.dumps(len(wrapped))} looks showed the wrapped row")
    finally:
        ended(tmux_dir)
