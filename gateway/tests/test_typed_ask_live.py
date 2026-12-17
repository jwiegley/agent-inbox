"""A question with no options, answered by John's own words, against a REAL Pi with the real pi-ask-user (the
contracts' C8.19; CC-166): under the scripted provider of `fixtures/goal_state_faux.ts`, in a tmux session on a
server of the test's own, with made-up questions. No model, no network, no session of the fleet. The form is Pi's
own; the reader that makes the item, the signed Reply, the hold, the native executor and `executors.nativetext`
are the gateway's own, unpatched and at their real pace.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_ASK_LIVE is 1 and `pi`, tmux and
pi-ask-user's extension are found: the build that the running system installs, asked of the system and never the
store's first by name (`tests.livebuilds`; CC-171), or the `index.ts` that AGENT_INBOX_ASK_LIVE_EXT names. With
AGENT_INBOX_ASK_LIVE_OUT it writes what each run did there, by counts and codes.

A second case is CC-167's, on the same real Pi: a question with options whose answer is not delivered, at once
where the box stands at its editor of a typed answer (CC-168), and after tries that the test's clock drives to
their end where the pane is scrolled back; and the question, which comes back while the record holds the call
pending and not once it has a result.

A third is CC-168's and CC-196's: the same box at its editor, which the reader's own look finds, so that the item
keeps its options live and its Reply while the editor is empty, a tap being typed there as its option's label,
and offers nothing once the editor holds words."""
import glob
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import pytest

from agent_inbox.executors import pibox
from agent_inbox.redelivery import Redelivery, read_waits
from agent_inbox.readers.run import run_text
from agent_inbox.store import get_item, open_items
from agent_inbox.vocab import EDITOR_HOLDS
from tests.helpers import run
from tests.livebuilds import live_build
from tests.test_goal_dialogs_live import Pane
from tests.test_goal_live import NAME, Gateway
from tests.test_native_answer import answer, given_back, receipt
from tests.test_piasks import SID
from tests.test_typed_answer import records, reply

pytestmark = pytest.mark.hera
PLAIN = {"question": "What shall the fixture's index page be called?", "context": "The notes are three made-up pages."}
CLOSED = {"question": "And who signs the fixture's notes?", "allowFreeform": False}
OVERLAY = {"question": "And where shall the fixture's index stand?", "displayMode": "overlay"}
NARROW = {"question": "Where shall the fixture's notes be kept, once they are signed?",
          "context": "First line of a made-up context.\n\nSecond paragraph of it, which says nothing of any use."}
TALL = {"question": "Is there anything to add to the fixture?",
        "context": "\n\n".join(f"Paragraph {n} of a made-up context, which says nothing at all." for n in range(1, 12))}
SHORT = "Call it the fixture's index; $HOME and `x` are no words of mine"
LONG = ("Call it the index of the fixture's notes, and put under it one line for each page that says what the page "
        "is for, who keeps it, and when it was last read through; nothing else belongs on it at all, ever.")


def parts():
    if os.environ.get("AGENT_INBOX_ASK_LIVE") != "1":
        pytest.skip("asked for with AGENT_INBOX_ASK_LIVE=1")
    pi = shutil.which("pi")
    if pi is None or shutil.which("tmux") is None:
        pytest.skip("pi or tmux absent")
    agent = Path(os.path.realpath(pi)).parents[1] / "lib/node_modules/@earendil-works/pi-coding-agent"
    faux = glob.glob(str(agent / "node_modules/@earendil-works/pi-ai/dist/providers/faux.js"))
    # The build that the running system installs, never the store's first by name (`tests.livebuilds`; CC-171)
    ext = live_build("pi-ask-user", "share/pi-packages/pi-ask-user/index.ts", "AGENT_INBOX_ASK_LIVE_EXT")
    if not faux or not ext or not Path(ext).is_file():
        pytest.skip("pi-ai's scripted provider or pi-ask-user's extension not found")
    return pi, faux[0], ext


class Typist(Gateway):
    """`Gateway`, whose commands may type: a literal text, Backspaces, and Enter, and no other key."""

    async def ran(self, argv, *, timeout, env=None, quiet=False):
        assert argv[:2] == ["tmux", "-u"] and env is not None and env["TMUX"] == ""
        result = await run_text(argv, timeout=timeout, env=env, quiet=quiet)   # a standing look's is a quiet one
        step = {"by": self.who, "ms": round((time.monotonic() - self.began) * 1000)}
        if argv[2] == "display-message":
            step.update(does="look", screen=None if result.text is None else result.text.split("\n")[:-1])
        elif argv[2:4] == ["send-keys", "-l"]:
            step.update(does="type", text=argv[-1])
        else:
            assert argv[2] == "send-keys" and set(argv[5:]) <= {"BSpace"} or argv[5:] == ["Enter"], argv
            step.update(does="key", key=argv[-1], count=len(argv) - 5)
        self.seen.append(step)
        return result

    def item(self, but: tuple = (), within: float = 30.0) -> dict:
        """The reader's rounds and the engine's ticks until a call's item is open that is none of `but`."""
        end = time.monotonic() + within
        while True:
            self.who, self.began = "reader", time.monotonic()
            run(self.ctx.pinative.refresh_local())
            run(self.ctx.engine.tick())
            found = [item for item in open_items(self.ctx.db)
                     if item["id"] not in but and item["native"]["tool_use_id"]]
            if found:
                return found[0]
            assert time.monotonic() < end, self.ctx.pinative.readings().get(SID)
            time.sleep(0.5)

    def reply(self, item: dict, text: str) -> list[dict]:
        """John's Reply of `text`, through the signed API; the commands that the gateway ran for it."""
        del self.seen[:]
        self.ctx.clock.t += 120                                      # the API's own bound on a device's answers
        self.who, self.began = "executor", time.monotonic()
        status, _ = reply(self.ctx, text, item["id"])
        assert status == 202
        return list(self.seen)


def pinative_asked(ctx):
    """The call that the reader's reading of the session shows pending."""
    return ctx.pinative.readings()[SID][0].asked


def did(steps):
    return [step["text"] if step["does"] == "type" else (step["key"], step["count"]) for step in steps
            if step["does"] != "look"]


def test_the_real_form_takes_johns_words_typed_seen_and_entered(tmp_path):
    found = parts()
    tmux_dir = tempfile.mkdtemp(prefix="aga-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    told = []

    def note(name, item, steps, **more):
        stored = get_item(gateway.ctx.db, item["id"])
        told.append({"run": name, "options": len(item["options"]), "reply": item["escapes"]["reply"],
                     "needs_pane": item["marks"]["needs_pane"], "looks": sum(step["does"] == "look" for step in steps),
                     "typed": [len(step["text"]) for step in steps if step["does"] == "type"],
                     "keys": [(step["key"], step["count"]) for step in steps if step["does"] == "key"],
                     "ms": steps[-1]["ms"] if steps else 0,
                     "receipt": [receipt(gateway.ctx)[key] for key in ("state", "code")],
                     "item": [stored["state"], (stored["reason"] or {}).get("code")],
                     "audit": [(one["status"], one.get("typed"), one.get("erased"))
                               for one in records(gateway.ctx)][-1],
                     **more})

    def form():
        return pibox.read_input(pane.screen())

    try:
        gateway = Typist(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        pane.arm(("ask_user", PLAIN), ("ask_user", CLOSED), ("ask_user", OVERLAY), ("ask_user", NARROW),
                 ("ask_user", TALL))
        pane.say("Ask me the scripted questions.")

        # A question and a context, no options: one text, typed at once, seen, entered; the record has it whole.
        first = gateway.item()
        assert (first["ask"], first["context"], first["options"]) == (PLAIN["question"], PLAIN["context"], [])
        assert first["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
        assert first["marks"]["needs_pane"] is None and form().width == 120
        steps = gateway.reply(first, SHORT)
        assert did(steps) == [SHORT, ("Enter", 1)] and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user")[-1] == f"User answered: {SHORT}"
        assert get_item(ctx.db, first["id"])["reason"]["code"] == "answered_text"
        note("a text that the line shows whole, at 120 columns", first, steps)

        # No options and allowFreeform false: the same form. A text longer than the line, in parts of 58 at most.
        second = gateway.item((first["id"],))
        assert second["options"] == [] and second["escapes"]["reply"]["enabled"] is True
        steps = gateway.reply(second, LONG)
        typed = [step["text"] for step in steps if step["does"] == "type"]
        assert len(typed) > 1 and "".join(typed) == LONG and max(map(len, typed)) == 58
        assert did(steps)[-1] == ("Enter", 1) and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user")[-1] == f"User answered: {LONG}"
        note("a text longer than the line, at 120 columns", second, steps)

        # No options and an overlay asked for: the same form still, and his words are taken.
        over = gateway.item((first["id"], second["id"]))
        assert over["options"] == [] and over["escapes"]["reply"]["enabled"] is True
        assert pibox.asks(form(), pinative_asked(ctx)) and pibox.read_box(pane.screen()) is None
        steps = gateway.reply(over, SHORT)
        assert did(steps) == [SHORT, ("Enter", 1)] and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user")[-1] == f"User answered: {SHORT}"
        note("no options and displayMode overlay", over, steps)
        first = {"id": first["id"], "also": over["id"]}

        # At 80 columns. Words that stand in the line already: no key. Then the same long text, in parts of 38.
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "80", "-y", "30")
        third = gateway.item((first["id"], first["also"], second["id"]))
        pane.wait(lambda: form() is not None and form().width == 80, "the form at 80 columns")
        pane.tmux("send-keys", "-t", f"={NAME}:", "-l", "left here")
        pane.wait(lambda: form() is not None and form().text == "left here", "the hand's own words in the line")
        steps = gateway.reply(third, SHORT)
        assert did(steps) == [] and receipt(ctx)["code"] == "typed_into" and form().text == "left here"
        note("a line that holds words already", third, steps)
        pane.tmux("send-keys", "-t", f"={NAME}:", *["BSpace"] * len("left here"))
        pane.wait(lambda: form() is not None and form().text == "", "the line empty again")
        steps = gateway.reply(given_back(ctx, third), LONG)        # the kept answer's question, open again
        typed = [step["text"] for step in steps if step["does"] == "type"]
        assert "".join(typed) == LONG and max(map(len, typed)) == 38 and did(steps)[-1] == ("Enter", 1)
        assert receipt(ctx)["state"] == "recorded" and pane.results("ask_user")[-1] == f"User answered: {LONG}"
        note("a text longer than the line, at 80 columns", third, steps)

        # A form taller than its pane: not read, and no key.
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "80", "-y", "14")
        fourth = gateway.item((first["id"], first["also"], second["id"], third["id"]))
        time.sleep(2)
        assert form() is None
        steps = gateway.reply(fourth, SHORT)
        assert did(steps) == [] and receipt(ctx)["code"] == "no_box"
        note("a form taller than its pane", fourth, steps)
        assert len(pane.results("ask_user")) == 4
        pane.tmux("send-keys", "-t", f"={NAME}:", "Escape")           # the test's own hand: the question cancelled
        pane.wait(lambda: len(pane.results("ask_user")) == 5, "the last call's result")
        assert pane.results("ask_user")[-1] == "User cancelled the question"
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True)
        shutil.rmtree(tmux_dir, ignore_errors=True)
        out = os.environ.get("AGENT_INBOX_ASK_LIVE_OUT")
        if out:
            Path(out).write_text(json.dumps(told, indent=1) + "\n")


STORE = {"question": "Which fixture store shall the notes go to?", "context": "Only one store is indexed.",
         "options": [{"title": "The scratch store", "description": "Where drafts go"}, {"title": "The archive store"},
                     {"title": "Both stores"}]}


def test_a_real_question_whose_answer_was_not_delivered_comes_back_while_its_call_stands(tmp_path):
    found = parts()
    tmux_dir = tempfile.mkdtemp(prefix="aga-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    told = []

    def hand(*keys):
        for key in keys:
            pane.tmux("send-keys", "-t", f"={NAME}:", key)
            time.sleep(0.6)

    def tries_end(item):
        """The answer's tries, each a whole one against the real pane, until they end: how many there were."""

        async def one():
            redo = Redelivery(ctx)
            redo._begun = True  # not a start's first look
            begun = await redo.tick()
            await redo.settled()
            return begun
        count = 0
        while get_item(ctx.db, item["id"])["state"] == "delivering":
            ctx.clock.advance(read_waits(ctx.db)[item["id"]]["next_at"] - ctx.clock.now())
            gateway.who, gateway.began = "retry", time.monotonic()
            assert run(one()) == [item["id"]]
            count += 1
        return count

    def notices():
        return [one["id"] for one in open_items(ctx.db) if one["id"].startswith("pipe:not-delivered:")]

    def round_and_tick():
        run(ctx.pinative.refresh_local())
        run(ctx.engine.tick())

    try:
        gateway = Typist(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        pane.arm(("ask_user", STORE), ("ask_user", STORE), ("ask_user", STORE))
        pane.say("Ask me the scripted questions.")

        # The path that John meets (CC-168 with CC-167). The box goes to its editor of a typed answer, open and
        # empty, by the test's own hand, AFTER the reader last looked: the item still offers its options.
        first = gateway.item()
        assert [(one["label"], one["enabled"]) for one in first["options"]] == [
            (one["title"], True) for one in STORE["options"]]
        hand("1", "Up", "Enter")
        pane.wait(lambda: pibox.read_editor(pane.screen()) is not None, "the editor of a typed answer")
        assert pibox.read_box(pane.screen()) is None and pibox.read_editor(pane.screen()).text == ""
        del gateway.seen[:]
        ctx.clock.t += 120
        assert answer(ctx, first, "2")[0] == 202
        # Told at once, by the executor's own look: no key, no try after it, no ten minutes, and no notice.
        assert did(gateway.seen) == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("undelivered", "at_editor")
        stored = get_item(ctx.db, first["id"])
        assert (stored["state"], stored["stream"], stored["reason"]["code"]) == ("undelivered", None, "not_delivered")
        assert tries_end(first) == 0 and notices() == [] and pane.results("ask_user") == []
        # The reader's next round and the engine's next tick: the question is back, with the answer's own line,
        # its options live, each to be typed as its label where the box stands (CC-196), and its Reply enabled.
        round_and_tick()
        back = get_item(ctx.db, first["id"])
        assert (back["state"], back["stream"] is not None) == ("open", True) and notices() == []
        assert back["answer"]["choice"] == "2" and back["answer"]["receipt"]["text"] == (
            "Not delivered: the box is at its typed answer; reply in words")
        assert [one["disabled_reason"] for one in back["options"]] == [None] * 3
        assert back["options_via"] == "native-text"
        assert back["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
        assert read_waits(ctx.db) == {}
        # His typed Reply, into the editor as it stands: the text and Enter, and the record has it.
        steps = gateway.reply(back, SHORT)
        assert did(steps) == [SHORT, ("Enter", 1)] and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user") == [f"User answered: {SHORT}"]
        assert get_item(ctx.db, first["id"])["reason"]["code"] == "answered_text"
        told.append({"run": "an option tapped at the open, empty editor before the reader looked",
                     "receipt": ["undelivered", "at_editor"], "tries after it": 0, "keys": 0, "notices": 0,
                     "back": [back["state"], back["answer"]["receipt"]["code"], "options live, typed", "reply on"],
                     "reply": [len(SHORT), "Enter", receipt(ctx)["state"]]})

        # The path of tries that run out, by a cause that is still tried again: the pane scrolled back (tmux's own
        # copy mode, by the test's hand), where no key may go and the reader's look reads nothing.
        second = gateway.item((first["id"],))
        pane.tmux("copy-mode", "-t", f"={NAME}:")
        del gateway.seen[:]
        ctx.clock.t += 120
        assert answer(ctx, second, "2")[0] == 202
        assert did(gateway.seen) == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("retrying", "scrolled")
        tries = tries_end(second)
        stored = get_item(ctx.db, second["id"])
        assert (stored["state"], stored["stream"], stored["reason"]["code"]) == ("undelivered", None, "not_delivered")
        assert tries > 15 and did(gateway.seen) == [] and notices() == [] and len(pane.results("ask_user")) == 1
        round_and_tick()
        back = get_item(ctx.db, second["id"])
        assert (back["state"], back["stream"] is not None) == ("open", True) and notices() == []
        assert back["answer"]["receipt"]["text"] == "Not delivered: the session's terminal is scrolled back"
        assert [one["enabled"] for one in back["options"]] == [True] * 3 and read_waits(ctx.db) == {}
        pane.tmux("send-keys", "-t", f"={NAME}:", "-X", "cancel")     # the hand leaves the copy mode
        steps = gateway.tap(back, "2")
        assert did(steps)[-1] == ("Enter", 1) and receipt(ctx)["state"] == "recorded"
        assert len(pane.results("ask_user")) == 2 and "The archive store" in pane.results("ask_user")[1]
        told.append({"run": "an option tapped while the pane was scrolled back", "tries": tries + 1, "keys": 0,
                     "after": [stored["state"], stored["reason"]["code"]], "notices": 0,
                     "back": [back["state"], back["answer"]["receipt"]["code"]],
                     "tap again": [did(steps), receipt(ctx)["state"]]})

        # The same again, but the call gets its result at the terminal after the tries ended: it does not come back.
        third = gateway.item((first["id"], second["id"]))
        pane.tmux("copy-mode", "-t", f"={NAME}:")
        ctx.clock.t += 120
        assert answer(ctx, third, "3")[0] == 202 and receipt(ctx)["code"] == "scrolled"
        tries_end(third)
        assert get_item(ctx.db, third["id"])["state"] == "undelivered"
        pane.tmux("send-keys", "-t", f"={NAME}:", "-X", "cancel")
        hand("1", "Enter")                                           # answered at the terminal, by the test's hand
        pane.wait(lambda: len(pane.results("ask_user")) == 3, "the third call's result")
        for _ in range(3):
            round_and_tick()
            closed = get_item(ctx.db, third["id"])
            assert (closed["state"], closed["stream"], closed["reason"]["code"]) == (
                "resolved_elsewhere", None, "answered_in_pane")
        told.append({"run": "a call answered at the terminal after the tries ended", "item": closed["reason"]["code"]})
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True)
        shutil.rmtree(tmux_dir, ignore_errors=True)
        out = os.environ.get("AGENT_INBOX_ASK_LIVE_OUT")
        if out:
            Path(out + ".back").write_text(json.dumps(told, indent=1) + "\n")


def test_the_readers_look_finds_the_real_box_at_its_editor_and_the_item_says_so(tmp_path):
    found = parts()
    tmux_dir = tempfile.mkdtemp(prefix="aga-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    told = []

    def hand(*keys):
        for key in keys:
            pane.tmux("send-keys", "-t", f"={NAME}:", key)
            time.sleep(0.6)

    def shown(item_id):
        """One round of the reader and one tick: what the item offers, and what the reader's look cost."""
        del gateway.seen[:]
        gateway.who, gateway.began = "reader", time.monotonic()
        run(ctx.pinative.refresh_local())
        run(ctx.engine.tick())
        item = get_item(ctx.db, item_id)
        return ([one["disabled_reason"] for one in item["options"]], item["escapes"]["reply"]["enabled"],
                item["escapes"]["reply"]["reason"], item["marks"]["needs_pane"], item["stream"] is not None,
                [step["does"] for step in gateway.seen])

    try:
        gateway = Typist(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        pane.arm(("ask_user", STORE), ("ask_user", STORE), ("ask_user", STORE))
        pane.say("Ask me the scripted questions.")
        first = gateway.item()
        assert shown(first["id"]) == ([None] * 3, True, None, None, True, ["look"])   # the list: one look, no key
        assert "options_via" not in get_item(ctx.db, first["id"])

        hand("1", "Up", "Enter")                                     # the test's own hand: the editor, empty
        pane.wait(lambda: pibox.read_editor(pane.screen()) is not None, "the editor of a typed answer")
        # Each option stays live there, and the item says that a tap is typed as its label (CC-196)
        assert shown(first["id"]) == ([None] * 3, True, None, None, True, ["look"])
        assert get_item(ctx.db, first["id"])["options_via"] == "native-text"
        told.append({"run": "the editor open and empty", "options": "live, options_via native-text",
                     "reply": "enabled", "looks a round": 1, "keys": 0})

        pane.tmux("send-keys", "-t", f"={NAME}:", "-l", "left here")  # and with words in it
        pane.wait(lambda: pibox.read_editor(pane.screen()).text == "lefthere", "the hand's words in the editor")
        assert shown(first["id"]) == ([EDITOR_HOLDS] * 3, False, EDITOR_HOLDS, None, True, ["look"])
        assert "options_via" not in get_item(ctx.db, first["id"])
        ctx.clock.t += 120
        status, body = answer(ctx, get_item(ctx.db, first["id"]), "2", again=False)
        assert (status, body["error"]["code"]) == (422, "editor_holds") and did(gateway.seen) == []
        ctx.clock.t += 120
        status, body = reply(ctx, SHORT, first["id"])
        assert status == 422 and did(gateway.seen) == []
        told.append({"run": "the editor holding words", "options": "all disabled, editor_holds",
                     "reply": "disabled, editor_holds", "reply call": [status, body["error"]["code"]], "keys": 0})

        pane.tmux("send-keys", "-t", f"={NAME}:", *["BSpace"] * len("left here"))
        pane.wait(lambda: pibox.read_editor(pane.screen()).text == "", "the editor empty again")
        assert shown(first["id"])[:2] == ([None] * 3, True)
        steps = gateway.reply(get_item(ctx.db, first["id"]), SHORT)   # his words, into the editor as it stands
        assert did(steps) == [SHORT, ("Enter", 1)] and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user") == [f"User answered: {SHORT}"]
        told.append({"run": "a Reply into the open, empty editor", "keys": [len(SHORT), "Enter"],
                     "receipt": receipt(ctx)["state"]})

        second = gateway.item((first["id"],))                        # the same question again: at its list
        hand("1", "Up", "Enter")
        pane.wait(lambda: pibox.read_editor(pane.screen()) is not None, "the editor of a typed answer")
        assert shown(second["id"])[0] == [None] * 3
        assert get_item(ctx.db, second["id"])["options_via"] == "native-text"
        # CC-196 (John's J237): a tap at the empty editor is typed as its option's label, and the record has
        # his words and no selection. One look for the path, then the typing path's own; the label; Enter.
        label = STORE["options"][2]["title"]
        steps = gateway.tap(get_item(ctx.db, second["id"]), "3")
        assert did(steps) == [label, ("Enter", 1)] and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user")[-1] == f"User answered: {label}"
        assert get_item(ctx.db, second["id"])["reason"]["code"] == "answered_text"
        told.append({"run": "an option tapped at the open, empty editor", "keys": [len(label), "Enter"],
                     "looks": sum(step["does"] == "look" for step in steps), "receipt": receipt(ctx)["state"]})

        third = gateway.item((first["id"], second["id"]))            # and once more: at its list
        hand("1", "Up", "Enter")
        pane.wait(lambda: pibox.read_editor(pane.screen()) is not None, "the editor of a typed answer")
        assert shown(third["id"])[0] == [None] * 3 and get_item(ctx.db, third["id"])["options_via"] == "native-text"
        served = get_item(ctx.db, third["id"])                       # as the page holds it: a tap is typed
        hand("Escape")                                               # back to the list, by the hand
        pane.wait(lambda: pibox.read_box(pane.screen()) is not None, "the list of options again")
        # A tap given under the editor's line that finds the list is the selection it is: the digit and Enter
        steps = gateway.tap(served, "3")
        assert [step for step in did(steps) if isinstance(step, str) and len(step) > 1] == []   # digits, and no word
        assert did(steps)[-1] == ("Enter", 1) and receipt(ctx)["state"] == "recorded"
        assert get_item(ctx.db, third["id"])["reason"]["code"] == "answered"
        told.append({"run": "the list again after Escape at the terminal, tapped as the editor's item",
                     "tap": receipt(ctx)["state"], "typed": 0})
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True)
        shutil.rmtree(tmux_dir, ignore_errors=True)
        out = os.environ.get("AGENT_INBOX_ASK_LIVE_OUT")
        if out:
            Path(out + ".editor").write_text(json.dumps(told, indent=1) + "\n")
