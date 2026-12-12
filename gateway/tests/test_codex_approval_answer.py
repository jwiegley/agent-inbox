"""John's Yes or No to a call that Codex asks an approval for, given in the dialog by the gateway itself (the
contracts' C8.28): the record read afresh, the terminal looked at before a key is sent, one arrow at the most,
which never lands on a row that gives a standing permission and is seen to land, the record and the screen read
again before Enter, no key after it, and what came of it read from the screen and the call's output. The terminal
is scripted, drawn as the real dialog was captured and moved as the real one was seen to move
(`tests.codexboxes`); the session's record is a real file of the test's."""
import dataclasses
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.engine import Engine
from agent_inbox.executors import native, nativecodex
from agent_inbox.executors.native import key_argv, look_argv, target_of
from agent_inbox.executors.nativecodex import approval_outcome, arrow_to
from agent_inbox.readers.codexnative import APPROVAL_CALL, CodexRecords, result_of
from agent_inbox.readers.pinative import PiNative
from agent_inbox.notify.compose import compose_item
from agent_inbox.shape import codexask
from agent_inbox.shape.codexask import is_approval
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.codexboxes import (ABORTED, DESTINATIONS, LONG, MADE, RAN, SHORT, ApprovalPane, approval, approval_screen,
                              patch, width_of)
from tests.codexrecords import APPROVALS, call, meta, started
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, kept_as, make_ctx, run, signed
from tests.test_native_answer import PANE, Catalog, answer, receipt, records
from tests.test_piasks import PI, SID

CODEX = dataclasses.replace(PI, tool="codex", title="codex-work")
ID = native_id(SID, APPROVAL_CALL + "call_a")
SECOND = native_id(SID, APPROVAL_CALL + "call_b")
NAME = CODEX.tmux_session
TOUCH = {"cmd": "touch made-up-file.txt", "justification": "Make it?"}
SCRIPT = {"cmd": "for n in 1 2 3; do\n  echo made-up $n\ndone"}     # several lines: a dialog of two rows


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def made(tmp_path, *calls, stands=1, **pane):
    """A context whose engine has made the item of the session's waiting call, read by the real reader from the
    session's record and its scripted pane, at its second round: `(ctx, pane, item)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = ApprovalPane(tmp_path / "codex", *(calls or [("call_a", TOUCH)]), **pane)
    scripted.pointer = stands
    ctx.catalog = Catalog(CODEX)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(), codex=CodexRecords((tmp_path / "nowhere",)))
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: CODEX}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    for _ in range(2):                                               # the second round looks at the pane
        run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    scripted.calls.clear()
    scripted.targets.clear()
    return ctx, scripted, get_item(ctx.db, ID)


def state(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def stopped(ctx, pane, why, keys=(), n=None):
    assert pane.keys == list(keys)
    assert state(ctx) == kept_as(receipt(ctx), why, n)               # kept, and tried again (C8.21)


def argvs(pane):
    return [argv for argv, _ in pane.calls]


def test_the_drawing_is_the_captured_dialog_line_for_line():
    captured = APPROVALS["screens"]
    asked = {"cmd": "touch made-up-file.txt", "justification": "Make the made-up file?"}
    assert approval_screen(approval(asked), asked["cmd"]) == captured["approval/open"]["lines"]
    assert approval_screen(approval(asked, 2), asked["cmd"]) == captured["approval/after_down"]["lines"]
    assert approval_screen(approval(asked, 3), asked["cmd"]) == captured["approval/after_down_2"]["lines"]
    for name, files in (("patch/open", ["made-up-note.txt"]),
                        ("patch_two_files/open", ["made-up-a.txt", "sub/made-up-b.txt"])):
        drawn = approval(dict(cmd=patch(*files)))
        assert captured[name]["lines"][-len(drawn):] == drawn        # the dialog, from its title to its end
    # A patch's destinations at every captured width that leaves the dialog's rows whole: each path on its
    # label's line where it fits there, under it where it does not, broken at a blank where it has one
    seen = 0
    for name, shot in captured.items():
        scenario, look = name.split("/")
        if scenario in DESTINATIONS and width_of(name) >= 60 and look != "declined":
            drawn = approval(dict(cmd=patch(*DESTINATIONS[scenario])), 3 if look == "on_no" else 1,
                             width=width_of(name), work=MADE)
            assert shot["lines"][-len(drawn):] == drawn, name
            seen += 1
    assert seen >= 30
    assert approval(dict(cmd=patch("made-up-note.txt")), work=SHORT)[2:4] == [
        "  Description: Apply proposed file edits", f"  Destination: {SHORT}/made-up-note.txt"]


def test_the_scripted_pane_moves_as_the_real_one_was_seen_to_move(tmp_path):
    pane = ApprovalPane(tmp_path)
    for key in ("Down", "Down", "Down", "Up", "Up", "Up"):
        pane.press(key)
    assert pane.rows == [2, 3, 1, 3, 2, 1]                           # the captures' own order of rows


# The whole path.

def test_yes_takes_no_arrow_and_enter_follows_two_looks_and_two_reads_of_the_record(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert is_approval(item) and item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])
    status, body = answer(ctx, item, "1")
    assert status == 202 and body["receipt"]["state"] in ("held", "sending", "recorded")
    assert pane.keys == ["Enter"] and pane.took == {"call_a": "yes"}
    assert argvs(pane)[:3] == [look_argv(target_of(NAME)), look_argv(PANE), key_argv(PANE, "Enter")]
    assert all(argv == look_argv(PANE) for argv in argvs(pane)[3:])  # after Enter: looks, and no key
    assert receipt(ctx) | {"at": None} == {"state": "recorded", "code": None, "text": "\u2713 Recorded", "at": None}
    assert state(ctx) == ("answered", None, "answered")
    assert get_item(ctx.db, ID)["reason"]["text"].startswith("Answered 1 ")
    assert result_of(pane.record, "call_a") == RAN
    assert [(one["status"], one.get("reason"), one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None, None), ("answered", None, 0, 0)]
    assert "touch" not in json.dumps(records(ctx)) and "Make it" not in json.dumps(records(ctx))


def test_no_goes_round_to_the_last_row_never_over_the_standing_permission_and_stops_the_turn(tmp_path):
    ctx, pane, item = made(tmp_path)
    answer(ctx, item, "2")
    assert pane.keys == ["Up", "Enter"] and pane.rows == [3] and pane.took == {"call_a": "no"}
    assert argvs(pane)[:5] == [look_argv(target_of(NAME)), key_argv(PANE, "Up"), look_argv(PANE), look_argv(PANE),
                               key_argv(PANE, "Enter")]
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None)
    assert state(ctx) == ("answered", None, "answered")
    assert get_item(ctx.db, ID)["reason"]["text"].startswith("Answered 2 ")
    assert result_of(pane.record, "call_a") == ABORTED
    assert [(one["status"], one.get("arrows")) for one in records(ctx)] == [("calling", None), ("answered", 1)]


@pytest.mark.parametrize("calls, stands, choice, keys, took", [
    ((("call_a", TOUCH),), 3, "1", ["Down", "Enter"], "yes"),        # left on No at the terminal: round to Yes
    ((("call_a", TOUCH),), 3, "2", ["Enter"], "no"),                 # there already
    ((("call_a", TOUCH),), 2, "1", ["Up", "Enter"], "yes"),          # left on the standing permission's row
    ((("call_a", TOUCH),), 2, "2", ["Down", "Enter"], "no"),
    ((("call_a", SCRIPT),), 1, "2", ["Up", "Enter"], "no"),          # a dialog of two rows
    ((("call_a", SCRIPT),), 2, "1", ["Down", "Enter"], "yes"),
    ((("call_a", {"cmd": patch("made-up-note.txt")}),), 1, "1", ["Enter"], "yes"),   # a patch
    ((("call_a", {"cmd": patch("made-up-note.txt")}),), 1, "2", ["Up", "Enter"], "no"),
])
def test_the_pointer_is_brought_from_where_it_is_seen_by_one_arrow_at_the_most(tmp_path, calls, stands, choice,
                                                                              keys, took):
    ctx, pane, item = made(tmp_path, *calls, stands=stands)
    answer(ctx, item, choice)
    assert pane.keys == keys and pane.took == {"call_a": took} and receipt(ctx)["state"] == "recorded"
    assert "standing" not in pane.took.values()


@pytest.mark.parametrize("files", [("made-up-note.txt",), ("made-up-a.txt", "sub/made-up-b.txt", LONG),
                                   ("made-up dir/made-up note.txt", "made-up-a.txt")])
@pytest.mark.parametrize("stands, choice, keys, rows, took", [
    (1, "1", ["Enter"], [], "yes"), (1, "2", ["Up", "Enter"], [3], "no"), (3, "1", ["Down", "Enter"], [1], "yes"),
    (2, "2", ["Down", "Enter"], [3], "no"), (2, "1", ["Up", "Enter"], [1], "yes"), (3, "2", ["Enter"], [], "no")])
def test_a_patch_whose_path_stands_on_its_labels_line_is_answered_on_the_same_rows(tmp_path, files, stands, choice,
                                                                                   keys, rows, took):
    """The usual patch of an ordinary project directory: its dialog names a file as `Destination: <path>` on one
    line, and the answer goes by the dialog's rows and its pointer alone, whatever its body's lines are."""
    ctx, pane, item = made(tmp_path, ("call_a", {"cmd": patch(*files)}), stands=stands, work=SHORT)
    assert any(line.startswith("  Destination: /") for line in pane.shown())
    assert is_approval(item) and item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])
    answer(ctx, item, choice)
    assert pane.keys == keys and pane.rows == rows and pane.took == {"call_a": took}
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    assert result_of(pane.record, "call_a") == (RAN if took == "yes" else ABORTED)


@pytest.mark.parametrize("rows", [2, 3, 4])
def test_the_one_arrow_never_lands_on_a_row_between_yes_and_no(rows):
    for target in (1, rows):
        for stands in range(1, rows + 1):
            key = arrow_to(stands, target, rows)
            if stands == target:
                continue
            lands = None if key is None else (stands % rows + 1 if key == "Down" else (stands - 2) % rows + 1)
            assert lands in (None, target), (rows, stands, target, key)
    assert arrow_to(1, rows, rows) == "Up" and arrow_to(rows, 1, rows) == "Down"
    assert (arrow_to(2, 4, 4), arrow_to(3, 1, 4)) == (None, None)    # two rows away: no one arrow leads there


def test_a_yes_whose_command_still_runs_is_sent_once_the_dialog_is_seen_gone(tmp_path):
    ctx, pane, item = made(tmp_path, runs=True)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"]
    assert receipt(ctx) | {"at": None} == {"state": "sent", "code": "dialog_closed", "text": "Sent: the dialog closed",
                                           "at": None}
    assert state(ctx) == ("answered", None, "answered")


def test_a_command_that_its_item_does_not_show_whole_gets_no_key_from_a_tap(tmp_path):
    """A masked value can hold shell: the item's options are disabled, and a tap on one sends nothing."""
    hidden = {"cmd": "export API_TOKEN=$(printf${IFS}made-up)"}
    ctx, pane, item = made(tmp_path, ("call_a", hidden))
    assert is_approval(item) and "masked" in item["command"]["text"] and "printf" not in item["command"]["text"]
    assert item["marks"]["needs_pane"] is not None and not any(one["enabled"] for one in item["options"])
    status, _ = answer(ctx, item, "1")
    assert status != 202 and pane.keys == [] and argvs(pane) == [] and pane.took == {}


@pytest.mark.parametrize("beside, choice", [
    (call("call_b", cmd="touch made-up-two.txt"), "1"),
    (call("call_b", "request_user_input_async", questions=[]), "2"),   # a call of any tool
])
def test_an_item_whose_call_no_longer_waits_alone_gets_no_key(tmp_path, beside, choice):
    """A dialog is tied to a call only where no other call waits (`codexbox.asked_by`): where the record shows a
    second call with no output at the tap, the dialog on the screen could be that one's, whatever it says."""
    ctx, pane, item = made(tmp_path)
    pane.record.append(beside)
    pane.save()
    answer(ctx, item, choice)
    stopped(ctx, pane, "other_box")
    assert pane.keys == [] and pane.took == {}


def test_two_calls_that_wait_together_make_no_item_and_are_answered_at_the_terminal(tmp_path):
    ctx = make_ctx(tmp_path / "state")
    pane = ApprovalPane(tmp_path / "codex", ("call_a", TOUCH), ("call_b", {"cmd": "touch made-up-two.txt"}))
    ctx.catalog = Catalog(CODEX)
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(), codex=CodexRecords((tmp_path / "nowhere",)))
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: CODEX}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    for _ in range(3):
        run(ctx.pinative.refresh_local())
        run(ctx.engine.tick())
    assert get_item(ctx.db, ID) is None and get_item(ctx.db, SECOND) is None and pane.keys == []
    pane.press("Enter")                                              # a hand's Yes to the first, at the terminal
    run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())                                           # the second's dialog: both wait still
    assert get_item(ctx.db, ID) is None and get_item(ctx.db, SECOND) is None
    pane.press("Enter")
    assert pane.took == {"call_a": "yes", "call_b": "yes"} and result_of(pane.record, "call_b") == RAN


# A patch at its bound, on its way to the page (CC-177).

def test_a_patch_of_400_lines_and_40000_characters_is_served_whole_by_the_real_handlers(tmp_path):
    """John's J196: a patch is shown whole up to 400 lines and 40,000 characters. Its item is 40,000 characters
    of context and more: the store keeps it, the item's own read serves it whole to a paired device, every
    other read and every event carries the item without its context, as for any item, and a notification's
    body holds none of the patch. And a tap answers it."""
    body = ["+" + "made-up " * 11 + f"{number:03d}" for number in range(396)]
    rest = 40_000 - len("\n".join(["*** Begin Patch", "*** Add File: made-up-notes.txt", *body, "", "*** End Patch"]))
    cmd = "apply_patch <<'PATCH'\n*** Begin Patch\n*** Add File: made-up-notes.txt\n" + "".join(
        f"{line}\n" for line in [*body, "+" + "x" * (rest - 1)]) + "*** End Patch\nPATCH\n"
    own = cmd[cmd.index("*** Begin Patch"):cmd.index("*** End Patch") + len("*** End Patch")]
    assert (len(own.split("\n")), len(own)) == (codexask.PATCH_LINES_MOST, codexask.PATCH_MOST) == (400, 40_000)
    ctx, pane, item = made(tmp_path, ("call_a", {"cmd": cmd}), work=SHORT, cwd=SHORT)
    assert is_approval(item) and item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])
    assert item["context"] == f"Files:\n\n- `{SHORT}/made-up-notes.txt`\n\n```text\n{own}\n```"
    path = f"/v1/items/{item['id'].replace(':', '%3A')}"

    async def go():
        async with client_for(build_app(ctx)) as client:
            def get(target, query=""):
                return signed(client, "GET", target, keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()),
                              query=query)
            one = await get(path)
            listed = await get("/v1/items", f"ids={item['id']}")
            opened = await get("/v1/items", "state=open")
            tagged = await get("/v1/items", f"tag={item['tag']}")
            return [(reply.status, await reply.json()) for reply in (one, listed, opened, tagged)]
    (status, one), (_, listed), (_, opened), (_, tagged) = run(go())
    assert status == 200 and one["item"] == get_item(ctx.db, ID) and one["item"]["context"] == item["context"]
    assert len(one["item"]["context"]) > 40_000 and one["item"]["display_digest"] == item["display_digest"]
    for other in (listed["items"][0], tagged["item"], next(row for row in opened["items"] if row["id"] == ID)):
        assert other["id"] == ID and other["context"] is None and "made-up made-up" not in json.dumps(other)
    events = [json.loads(row["data"]) for row in ctx.db.execute("SELECT data FROM events WHERE type = 'item'")]
    assert events and all(event["context"] is None for event in events if event["id"] == ID)
    note = compose_item(get_item(ctx.db, ID), level="active", key=b"k" * 32, tz="UTC", issue=lambda *button: "t" * 22,
                        later=lambda: "L" * 22, origin=ctx.cfg.origin)
    assert "made-up made-up" not in json.dumps(note) and "Begin Patch" not in json.dumps(note)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.took == {"call_a": "yes"} and receipt(ctx)["state"] == "recorded"


def test_a_patch_of_one_line_more_is_served_cut_and_takes_no_tap(tmp_path):
    cmd = "apply_patch <<'PATCH'\n*** Begin Patch\n*** Add File: made-up-notes.txt\n" + "".join(
        f"+A made-up line {number}.\n" for number in range(398)) + "*** End Patch\nPATCH\n"
    ctx, pane, item = made(tmp_path, ("call_a", {"cmd": cmd}), work=SHORT, cwd=SHORT)
    assert item["marks"]["needs_pane"] is not None and not any(one["enabled"] for one in item["options"])
    assert item["context"].endswith("Shown: the first 400 of the patch's 401 lines. Not shown: 1.")
    status, _ = answer(ctx, item, "1")
    assert status != 202 and pane.keys == [] and pane.took == {}


# What stops it before a key.

def test_a_dialog_answered_at_the_terminal_first_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.choose(1)
    answer(ctx, item, "2")
    assert pane.keys == [] and argvs(pane) == []                     # not even a look
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_a_record_that_cannot_be_read_sends_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.path.unlink()
    pane.fail.add("held")
    answer(ctx, item, "1")
    stopped(ctx, pane, "no_record")


@pytest.mark.parametrize("change, why", [
    ({"lines": list(APPROVALS["screens"]["approval/approved"]["lines"])}, "no_box"),
    ({"lines": approval_screen(approval({"cmd": "touch another-file.txt"}), "x")}, "other_box"),
    ({"lines": approval_screen(approval(TOUCH, title="  Would you like to grant these permissions?"), "x")},
     "other_box"),
    ({"lines": list(APPROVALS["screens"]["approval_multi/short_9"]["lines"])}, "other_box"),
    ({"lines": [line.replace("Environment: local", "Environment: remote")
                for line in approval_screen(approval(TOUCH), "x")]}, "changed"),
    ({"tmux_mode": "1"}, "scrolled"),
    ({"dead": "1"}, "no_terminal"),
])
def test_a_screen_that_does_not_show_the_calls_own_dialog_whole_gets_no_key(tmp_path, change, why):
    ctx, pane, item = made(tmp_path)
    for name, value in change.items():
        setattr(pane, name, value)
    answer(ctx, item, "1")
    stopped(ctx, pane, why)


def test_a_call_made_again_under_another_reason_is_not_the_question_that_the_item_shows(tmp_path):
    ctx, pane, item = made(tmp_path)
    again = {"cmd": TOUCH["cmd"], "justification": "Make it, though it was declined?"}
    pane.asked = [("call_a", again)]
    pane.record = [meta(), started(), call("call_a", **again)]
    pane.save()
    answer(ctx, item, "1")
    stopped(ctx, pane, "changed")


def test_a_pointer_from_which_no_one_arrow_leads_rightly_on_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    four = approval(TOUCH, 2)
    four.insert(-3, "  3. Yes, and don't ask again for this command in this session")
    four[-3] = four[-3].replace("3. No", "4. No")
    pane.lines = approval_screen(four, "x")                          # four rows, the pointer on the second
    answer(ctx, item, "2")
    stopped(ctx, pane, "other_box")


@pytest.mark.parametrize("later", [
    approval_screen(approval(TOUCH, 2), "x"),                        # a hand moved the pointer meanwhile
    [line.replace("Environment: local", "Environment: remote") for line in approval_screen(approval(TOUCH), "x")],
])
def test_a_dialog_that_is_another_at_the_look_before_enter_gets_no_enter(tmp_path, later):
    ctx, pane, item = made(tmp_path)
    looks = []

    def look():
        looks.append(1)
        return ["0 0 " + PANE, *(pane.shown() if len(looks) == 1 else later)]
    pane.look = look
    answer(ctx, item, "1")                                           # a Yes from the open dialog: no arrow at all
    stopped(ctx, pane, "changed")


# What stops it after the arrow.

def test_an_arrow_that_the_dialog_does_not_take_stops_before_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: True
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_stuck", ["Up"])


def test_an_arrow_that_lands_on_the_standing_permission_stops_and_names_the_row(tmp_path):
    ctx, pane, item = made(tmp_path)

    def astray(key):
        pane.pointer = 2
        return True
    pane.on_key = astray
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_moved", ["Up"], n=2)
    assert pane.took == {}                                           # and Enter was never sent


def test_a_dialog_answered_at_the_terminal_after_the_arrow_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def then(key):
        pane.pointer = 3
        pane.choose(1)                                               # a hand approved it meanwhile
        return True
    pane.on_key = then
    answer(ctx, item, "2")
    assert pane.keys == ["Up"] and receipt(ctx)["state"] != "recorded"


def test_a_codex_that_was_started_again_before_enter_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def restarted(key):
        pane.pid = "777"
        return False
    pane.on_key = restarted
    answer(ctx, item, "2")
    assert pane.keys == ["Up"] and receipt(ctx)["state"] != "recorded"


# What came of it.

def test_enter_with_the_dialog_still_there_and_no_output_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Enter"                         # Enter is sent, and nothing comes of it
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain" and state(ctx)[0] == "uncertain"


@pytest.mark.parametrize("after", ["part", "unseen"])
def test_after_enter_a_part_of_a_dialog_and_a_look_that_fails_are_no_dialog_seen_gone(tmp_path, after):
    """Only a pane that shows no dialog at all, twice, is the dialog gone: a dialog is never another call's."""
    ctx, pane, item = made(tmp_path)

    def swallowed(key):
        if key == "Enter" and after == "part":
            pane.lines = approval_screen(approval(TOUCH, foot="  Press enter to confirm"), "x")
        elif key == "Enter":
            pane.fail.add("look")
        return key == "Enter"
    pane.on_key = swallowed
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain" and state(ctx)[0] == "uncertain"


def test_the_outcome_is_by_the_calls_own_output_and_else_by_the_dialogs_going():
    assert approval_outcome(1, RAN, True) == ("answered", None)
    assert approval_outcome(2, ABORTED, True) == ("answered", None)
    assert approval_outcome(1, ABORTED, True) == ("uncertain", None)  # interrupted, though Yes was sent
    assert approval_outcome(2, RAN, True) == ("uncertain", None)      # it ran, though No was sent
    assert approval_outcome(1, None, True) == ("answered", "dialog_closed")
    assert approval_outcome(2, None, True) == ("answered", "dialog_closed")
    assert approval_outcome(1, None, False) == ("uncertain", None)
    assert nativecodex.KEYS == ("Down", "Up", "Enter")
