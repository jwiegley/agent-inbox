"""A pending goal draft whose own entry lies before its record's tail (the contracts' C8.23; CC-144; John's word of
2026-12-05: "`omlx-titan` is asking a question, why hasn't agent-inbox made it visible to me?"). A
`propose_goal_draft` call is the call of a draft that the record says is open, by the `pi-goal-draft` entry that
pi-goal-x writes when the draft begins; and a draft may begin long before its call, a tweak's interview between
them. That session's record held the call in its tail and the entry more than 256 KiB before it: the tail alone
read no question at all, and nothing said so. Now a call whose draft the lines read say nothing of is unknown,
never none; the record is looked through further back for the newest such entry, at that read; and where that
does not find it either, the session is one that Health says is unread. The entries are made in the captured
forms (`tests.test_goal_reading`); no test reads a real session's."""
import json

import pytest

from agent_inbox.executors import conductor, native
from agent_inbox.readers import pinative
from agent_inbox.readers.wardenheld import SEND_OP
from agent_inbox.readers.pinative import (DRAFT_LINES, DRAFT_UNREAD, GOAL_BYTES, GOAL_LINES, LINE_MOST, TAIL_BYTES,
                                          UNREAD_AFTER_S, GoalAsked, Reading, judge, read_local, read_record,
                                          remote_readings, remote_record)
from tests import test_own_way_mid_call as mid_call
from tests import test_warden_dialog as dialog
from tests import test_warden_reading as warden
from tests.helpers import run
from tests.test_goal_earlier import BLOCKED, event, exactly, filler, record
from tests.test_goal_reading import CALL, drafted, propose, said
from tests.test_goal_state import GOAL, focus, live
from tests.test_pinative import (CLIO, SHELLS, SID, T0, answered, assistant, header, lines, part, pi, reader_of,
                                 remote_reader, script, user, write)
from tests.test_pinative import ask as ask_user

CLEARED = "2026-12-04T12:04:44.993Z"
UNREAD = Reading("unknown", None, DRAFT_UNREAD)


def mode_of(reading):
    return reading.asked.mode if isinstance(reading.asked, GoalAsked) else reading.state


# The judge: a call whose draft the lines say nothing of.

def test_a_goal_call_in_a_tail_that_holds_no_entry_of_any_draft_is_unknown_and_never_none():
    assert DRAFT_UNREAD == "draft-unread"
    assert judge(lines(user(), assistant(propose())), whole=False) == UNREAD
    assert judge(lines(assistant(propose())), whole=False) == UNREAD
    # The whole record, with no entry of a draft: it has none, and the call opens no dialog (as before)
    assert judge(lines(header(), user(), assistant(propose())), whole=True) == pinative.NONE
    # A call that is no question whatever its draft
    for none in ([assistant(propose(), stop="stop")], [assistant(propose(objective="  ", tasks=[]))],
                 [assistant({**propose(), "arguments": "x"})], [assistant(propose()), said(CALL, "anything")],
                 [assistant(propose()), user("Go on.")], [assistant(propose()), assistant()]):
        assert judge(lines(user(), *none), whole=False).state == "none", none
    # An entry of a draft in the lines before the call says what there is to know, as before; and one after it
    # that ends a draft, whichever draft it was
    assert mode_of(judge(lines(drafted("tweak"), assistant(propose())), whole=False)) == "tweak"
    for known in ([drafted(cleared=CLEARED), assistant(propose())], [assistant(propose()), drafted(cleared=CLEARED)],
                  [drafted(version=2), assistant(propose())], [assistant(propose()), drafted(version=2)]):
        assert judge(lines(user(), *known), whole=False).state == "none", known
    # But an open draft's entry after the call may be the call's own, written again (a toggle kept by Continue),
    # or another's: not known from these lines
    assert judge(lines(user(), assistant(propose()), drafted("tweak")), whole=False) == UNREAD
    assert judge(lines(user(), assistant(propose()), drafted("tweak"), user("Go on.")), whole=False).state == "none"
    # Another question of the same message stands before it
    both = judge(lines(assistant(ask_user(), propose())), whole=False)
    assert both.state == "pending" and both.asked.call_id == "call_1"
    assert judge(lines(assistant(propose(), ask_user())), whole=False) == UNREAD   # behind the goal call: not begun
    # And a second goal call of the message is as unknown as the first, until each has its result
    two = [assistant(propose(), propose("call_b")), said(CALL, "anything")]
    assert judge(lines(*two), whole=False) == UNREAD
    assert judge(lines(*two, said("call_b", "anything")), whole=False).state == "none"


def test_the_newest_entry_of_a_draft_from_further_back_says_the_calls_draft():
    tail = lines(user(), assistant(propose()))
    for mode in ("goal", "tweak", "sisyphus"):
        reading = judge(tail, whole=False, earlier=lines(drafted(mode)))
        assert reading.state == "pending" and reading.asked.mode == mode and reading.asked.call_id == CALL
    assert mode_of(judge(tail, whole=False, earlier=lines(drafted(cleared=CLEARED), BLOCKED, drafted("tweak")))) == "tweak"
    # A draft that is over, and an entry out of its form, are known: no dialog
    for over in ([drafted("tweak"), drafted(cleared=CLEARED)], [drafted(version=2)], [drafted("tweak", targetGoalId="")]):
        assert judge(tail, whole=False, earlier=lines(*over)).state == "none", over
    # Lines that hold no entry of a draft, and one that could not be read, leave it unknown
    assert judge(tail, whole=False, earlier=lines(BLOCKED, event(3))) == UNREAD
    for other in (focus(GOAL, "selected"), live(f"[PI GOAL BLOCKED goalId={GOAL}]"),   # an entry of another kind
                  {**drafted("tweak"), "type": "custom_message"}):
        assert judge(tail, whole=False, earlier=lines(other)) == UNREAD, other
    assert judge(tail, whole=False, earlier=[lines(drafted("tweak"))[0][:-1]]) == UNREAD
    long = json.dumps(drafted("tweak", seed="x" * LINE_MOST)).encode()
    assert judge(tail, whole=False, earlier=[long]) == UNREAD
    # The tail's own entry is the newer
    assert judge(lines(drafted(cleared=CLEARED), assistant(propose())), whole=False,
                 earlier=lines(drafted("tweak"))).state == "none"
    assert mode_of(judge(lines(drafted("goal"), assistant(propose())), whole=False,
                         earlier=lines(drafted("tweak", started="2026-12-04T11:00:00.000Z")))) == "goal"
    # An entry of the tail's after the call, given again from further back, is not the one the call was made
    # under: the same draft written again leaves the call standing, another draft does not
    before, again = lines(drafted("tweak"), drafted("tweak", auditorEnabled=False))
    tail = [*lines(user(), assistant(propose())), again]
    assert mode_of(judge(tail, whole=False, earlier=[before, again])) == "tweak"
    assert judge(tail, whole=False, earlier=[again]) == UNREAD       # the one before the tail was not found
    other = lines(drafted("goal", started="2026-12-04T11:00:00.000Z"))[0]
    assert judge(tail, whole=False, earlier=[other, again]).state == "none"   # another draft since the call's


# The lines taken from further back.

def test_the_last_entries_of_a_draft_are_taken_after_the_lines_that_may_tell_of_the_goal():
    telling = lines(*(event(n) for n in range(GOAL_LINES + 2)))
    drafts = lines(*(drafted("tweak", started=f"2026-12-04T12:0{n}:00.000Z") for n in range(DRAFT_LINES + 2)))
    mixed = [*drafts[:2], *telling[:3], *drafts[2:], *telling[3:], *lines(user())]
    assert pinative.goal_lines(mixed) == [*telling[-GOAL_LINES:], *drafts[-DRAFT_LINES:]] and DRAFT_LINES == 4
    assert pinative.goal_lines([drafts[0], *lines(user())]) == [drafts[0]]
    assert pinative.goal_lines(telling[:2]) == telling[:2]
    quoted = lines(user(json.dumps(drafted("tweak"))), {"type": "custom", "customType": "pi-goal-drafts"},
                   {"type": "custom", "name": "pi-goal-draft"})
    assert pinative.goal_lines(quoted) == []                         # the words in a text, or under another key
    compact = json.dumps(drafted("tweak"), separators=(",", ":")).encode()
    assert pinative.goal_lines([compact]) == [compact]               # as Pi writes it, with no space
    # Entries that are more than a line that is parsed together are not taken, nor older ones in their place
    most = entries_of(LINE_MOST)
    assert pinative.goal_lines([drafts[0], *most]) == most
    over = entries_of(LINE_MOST + 1)
    assert pinative.goal_lines([drafts[0], *over]) == [] and pinative.goal_lines([*telling, *over]) == telling[-GOAL_LINES:]


def entries_of(total):
    """DRAFT_LINES entries of a draft, written again, that are `total` bytes together, their line feeds counted."""
    bare = len(json.dumps(drafted("tweak", seed="")))
    seeds = [100] * (DRAFT_LINES - 1)
    seeds.append(total - DRAFT_LINES * (bare + 1) - sum(seeds))
    made = lines(*(drafted("tweak", seed="x" * n) for n in seeds))
    assert sum(len(one) + 1 for one in made) == total
    return made


# Hera's own record.

def far_back(*before):
    """A record whose draft began more than a tail before its call, which is pending."""
    return record(header(), *before, *filler(most=300 * 1024), user(), assistant(propose()))


def test_a_pending_goal_call_whose_draft_began_before_the_tail_is_read_at_that_very_read(tmp_path):
    write(tmp_path, raw=far_back(drafted("tweak")))
    reading, identity = read_local((tmp_path,), SID)                 # no look further back was asked for
    assert reading.state == "pending" and reading.asked.mode == "tweak" and identity is not None
    assert mode_of(read_local((tmp_path,), SID, earlier=True)[0]) == "tweak"
    answering, tail = read_record((tmp_path,), SID)                  # and the answer's own read, before it types
    assert answering == reading and len(tail) > 2                    # with the tail's lines, as before
    assert json.loads(tail[-1])["message"]["content"][-1]["id"] == CALL
    write(tmp_path, raw=far_back(drafted("tweak"), drafted("tweak", cleared=CLEARED)))
    assert read_local((tmp_path,), SID)[0].state == "none"           # the draft is over: no dialog


def test_a_draft_that_began_further_back_than_the_look_reaches_leaves_the_session_unread(tmp_path, monkeypatch):
    monkeypatch.setattr(pinative, "GOAL_BYTES", TAIL_BYTES + 20_000)
    looks, real = [], pinative.goal_lines
    monkeypatch.setattr(pinative, "goal_lines", lambda found: looks.append(1) or real(found))
    write(tmp_path, raw=far_back(drafted("tweak")))
    assert read_local((tmp_path,), SID)[0] == UNREAD and looks == [1]
    assert read_local((tmp_path,), SID, earlier=True)[0] == UNREAD and looks == [1, 1]   # looked through once each
    answering, tail = read_record((tmp_path,), SID)
    assert answering == UNREAD and json.loads(tail[-1])["message"]["content"][-1]["id"] == CALL
    ctx, reader = reader_of([pi()], tmp_path)
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == UNREAD
    assert reader.unread_sessions(T0 + UNREAD_AFTER_S - 1) == []
    said_unread = reader.unread_sessions(T0 + UNREAD_AFTER_S)
    assert [(one["session_id"], one["cause"]) for one in said_unread] == [(SID, "unreadable")]


def test_a_tail_that_needs_no_look_costs_none(tmp_path, monkeypatch):
    looks, real = [], pinative.goal_lines
    monkeypatch.setattr(pinative, "goal_lines", lambda found: looks.append(1) or real(found))
    write(tmp_path, raw=record(header(), *filler(), user(), assistant(ask_user())))
    assert read_local((tmp_path,), SID)[0].state == "pending" and read_record((tmp_path,), SID)[0].state == "pending"
    write(tmp_path, raw=record(header(), *filler(), drafted("tweak"), user(), assistant(propose())))
    assert mode_of(read_local((tmp_path,), SID)[0]) == "tweak" and looks == []
    write(tmp_path, raw=far_back(drafted("tweak")))
    assert mode_of(read_local((tmp_path,), SID)[0]) == "tweak" and looks == [1]
    assert mode_of(read_local((tmp_path,), SID, earlier=True)[0]) == "tweak" and looks == [1, 1]   # once, not twice


# Another host's record.

def test_a_remote_tail_with_a_goal_call_and_no_draft_is_unknown_and_read_as_a_first_at_the_next_round(tmp_path):
    silent = part(user(), assistant(propose()), size=TAIL_BYTES + 5000)
    assert remote_readings(answered({SID: silent}), {SID: None}, {})[SID][2] == UNREAD
    told = {**silent, "goal": [json.dumps(BLOCKED), json.dumps(drafted("tweak")), ""]}
    reading = remote_readings(answered({SID: told}), {SID: None}, {})[SID][2]
    assert reading.state == "pending" and reading.asked.mode == "tweak" and reading.goal.state == "blocked"
    answering, tail = remote_record(answered({SID: told}), SID)      # the answer's own read names no size either
    assert answering == reading and len(tail) == 2
    assert remote_record(answered({SID: silent}), SID) == (UNREAD, [])
    # The reader: the size it knew, then none, so that the far side looks further back
    replies = {CLIO: {SID: part(user(), size=TAIL_BYTES + 100)}}
    ctx, reader, calls = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    replies[CLIO] = {SID: silent}
    run(reader.refresh_remotes())
    assert calls[1][0][10:] == [f"{SID}:{TAIL_BYTES + 100}"] and reader.readings()[SID][0] == UNREAD
    replies[CLIO] = {SID: told}
    run(reader.refresh_remotes())
    assert calls[2][0][10:] == [SID]
    assert reader.goals()[SID].state == "blocked"                    # read whole, the goal's lines with it
    replies[CLIO] = {SID: {**silent, "goal": [""]}}                  # and where the far side finds none: unread
    ctx, reader, calls = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0] == UNREAD
    assert [one["cause"] for one in reader.unread_sessions(T0 + UNREAD_AFTER_S)] == ["unreadable"]


def test_a_first_read_counts_its_drafts_entry_against_the_commands_output_room():
    assert pinative.REMOTE_GOAL_BYTES >= 2 * (pinative.GOAL_MOST + LINE_MOST)


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_prints_the_last_entries_of_a_draft_after_the_goals_lines(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    telling = [event(n) for n in range(GOAL_LINES + 1)]
    old, new = drafted("goal", cleared=CLEARED), drafted("tweak")
    silent = [user(json.dumps(new)), {"type": "custom", "customType": "pi-goal-drafts"},
              {"type": "custom", "name": "pi-goal-draft"}]
    compact = json.dumps(new, separators=(",", ":")).encode()        # as Pi writes it, with no space
    for written in (compact, lines(new)[0]):
        raw = record(header(), old, *telling[:3]) + written + b"\n" + record(*telling[3:], *silent, *filler(), user(),
                                                                              assistant(propose()))
        write(root, raw=raw)
        before = sorted(str(one) for one in tmp_path.rglob("*"))
        got = script(shell, tmp_path, SID)
        assert got.code == 0 and sorted(str(one) for one in tmp_path.rglob("*")) == before
        assert got.data[SID]["goal"] == [*(json.dumps(one) for one in telling[-GOAL_LINES:]), json.dumps(old),
                                         written.decode(), ""]
        here = pinative.goal_lines(raw.split(b"\n")[1:-1])
        assert [line.decode() for line in here] == got.data[SID]["goal"][:-1]         # as hera's own read takes them
        far = remote_readings(got, {SID: None}, {})[SID][2]
        assert far == read_local((root,), SID)[0] and far.asked.mode == "tweak"
    # The draft is over: the newest entry says so
    write(root, raw=record(header(), new, {**old, "timestamp": "2026-12-04T12:10:00.000Z"}, *filler(), user(),
                           assistant(propose())))
    got = script(shell, tmp_path, SID)
    assert len(got.data[SID]["goal"]) == 3 and remote_readings(got, {SID: None}, {})[SID][2].state == "none"
    # More entries than are taken: the last few
    many = [drafted("tweak", started=f"2026-12-04T12:0{n}:00.000Z") for n in range(DRAFT_LINES + 2)]
    write(root, raw=record(header(), *many, *filler(), user(), assistant(propose())))
    assert script(shell, tmp_path, SID).data[SID]["goal"] == [*(json.dumps(one) for one in many[-DRAFT_LINES:]), ""]
    # No entry of a draft in the look: the call is unknown
    write(root, raw=record(header(), *filler(), user(), assistant(propose())))
    got = script(shell, tmp_path, SID)
    assert got.data[SID]["goal"] == [""] and remote_readings(got, {SID: None}, {})[SID][2] == UNREAD


@pytest.mark.parametrize("shell", SHELLS)
def test_the_scripts_look_for_a_drafts_entries_has_the_looks_bounds(tmp_path, shell):
    root = tmp_path / ".config" / "pi" / "agent-deck"
    back = filler(most=GOAL_BYTES, each=120_000)
    write(root, raw=record(header(), drafted("tweak"), *back, user(), assistant(propose())))
    got = script(shell, tmp_path, SID)                               # before the look's bound: not printed
    assert got.data[SID]["goal"] == [""] and remote_readings(got, {SID: None}, {})[SID][2] == UNREAD
    assert read_local((root,), SID)[0] == UNREAD
    # The look begins at the first byte of the entry: dropped, since none can know that it is whole
    cut, end = record(drafted("tweak")), record(user(), assistant(propose()))
    rest = exactly(GOAL_BYTES - len(cut) - len(end)) + end
    write(root, raw=record(header(), user()) + cut + rest)
    assert script(shell, tmp_path, SID).data[SID]["goal"] == [""] and read_local((root,), SID)[0] == UNREAD
    write(root, raw=record(header(), user()) + cut + rest[1:])                       # a byte nearer: whole
    got = script(shell, tmp_path, SID)
    assert got.data[SID]["goal"] == [cut[:-1].decode(), ""] and mode_of(read_local((root,), SID)[0]) == "tweak"
    # Entries that are a parsed line's length together are printed, and of a byte more none, nor an older in their place
    after = record(*filler(), user(), assistant(propose()))
    most = entries_of(LINE_MOST)
    write(root, raw=record(header(), drafted("goal")) + b"".join(line + b"\n" for line in most) + after)
    got = script(shell, tmp_path, SID)
    assert got.data[SID]["goal"] == [*(line.decode() for line in most), ""]
    assert remote_readings(got, {SID: None}, {})[SID][2].asked.mode == "tweak"
    over = entries_of(LINE_MOST + 1)
    write(root, raw=record(header(), drafted("goal")) + b"".join(line + b"\n" for line in over) + after)
    got = script(shell, tmp_path, SID)
    assert got.data[SID]["goal"] == [""] and remote_readings(got, {SID: None}, {})[SID][2] == UNREAD
    assert read_local((root,), SID)[0] == UNREAD


# Nothing of John's is typed into the dialog that such a call may have open (the review of CC-144: a reading that
# is `unknown` by its draft carried no call, and the own way's guard, which refuses a send into a call with no
# result, let a chat message through: its Enter would take the row that the dialog points at, Confirm).

def test_a_reading_that_is_unknown_by_its_draft_carries_its_calls_with_no_result():
    unread = judge(lines(user(), assistant(propose())), whole=False)
    assert unread == UNREAD and [(call_id, tool) for call_id, tool, _ in unread.waiting] == [(CALL, "propose_goal_draft")]
    assert unread.waiting[0][2] == propose()["arguments"] and unread.waiting_at is not None
    two = judge(lines(assistant(propose(), propose("call_b")), said(CALL, "anything")), whole=False)
    assert two == UNREAD and [call_id for call_id, _, _ in two.waiting] == ["call_b"]
    assert unread == Reading("unknown", None, DRAFT_UNREAD)          # no part of what a reading is compared by
    # A question that is read carries none, as before: its call is its own, and its state says it
    draft = judge(lines(drafted("tweak"), assistant(propose())), whole=False)
    assert draft.state == "pending" and draft.waiting == ()
    # And none where nothing waits: a call with its result, a message of the user's since
    assert judge(lines(assistant(propose()), said(CALL, "anything")), whole=False).waiting == ()
    assert judge(lines(assistant(propose()), user("Go on.")), whole=False).waiting == ()
    held = judge(lines(header(), warden.calls(warden.call("c1")), warden.held("c1"), warden.says()), whole=True)
    assert held.state == "pending" and held.waiting == ()            # a call that pi-warden held has its result
    # The answer's own read of another host's record: no lines with an unknown reading, and the calls all the same
    far = remote_record(answered({SID: part(user(), assistant(propose()), size=TAIL_BYTES + 5000)}), SID)
    assert far[0] == UNREAD and far[1] == [] and [call_id for call_id, _, _ in far[0].waiting] == [CALL]


def test_the_guard_refuses_on_a_call_with_no_result_whatever_the_reading_and_with_no_line_of_the_record():
    waiting = judge(lines(user(), assistant(propose())), whole=False)
    assert conductor._mid_call((waiting, [])) and conductor._mid_call((waiting, lines(user())))
    assert not conductor._mid_call(None) and not conductor._mid_call((pinative.unknown("bad-line"), lines(user())))
    assert not conductor._mid_call((pinative.NONE, lines(user())))


@pytest.mark.parametrize("op", ["message", SEND_OP])
def test_a_message_is_not_typed_into_a_session_whose_draft_call_waits_and_whose_draft_is_not_found(tmp_path, op):
    # The call in the tail and no entry of any draft within the look: `unknown`, and a dialog may stand all the same
    ctx, session = mid_call.session_with(tmp_path, *filler(), mid_call.ASKED, assistant(propose()))
    assert read_local((tmp_path / "pi",), SID)[0] == UNREAD
    assert mid_call.given(ctx, session, op) == ("refused", "working") and mid_call.untouched(ctx)


def test_a_message_is_not_typed_into_another_hosts_session_whose_draft_is_not_found(tmp_path, monkeypatch):
    ctx, session = mid_call.session_with(tmp_path, mid_call.ASKED)
    unread = remote_record(answered({SID: part(user(), assistant(propose()), size=TAIL_BYTES + 5000)}), SID)

    async def read(ctx_, session_, destination):                     # as the far side's one command would be read
        return unread
    monkeypatch.setattr(native, "read_now", read)
    assert unread[1] == [] and mid_call.given(ctx, session) == ("refused", "working") and mid_call.untouched(ctx)

    async def unreached(ctx_, session_, destination):                # and a record not read at all, as before: no call
        return pinative.unknown("remote-failed"), []
    monkeypatch.setattr(native, "read_now", unreached)
    assert run(conductor._record_read(ctx, session)) is None


def test_a_draft_that_is_found_is_a_question_as_before(tmp_path):
    entries = [drafted("tweak"), *filler(most=300 * 1024), mid_call.ASKED, assistant(propose())]
    ctx, session = mid_call.session_with(tmp_path, *entries)
    found = read_local((tmp_path / "pi",), SID)[0]
    assert found.state == "pending" and found.asked.mode == "tweak"
    assert mid_call.given(ctx, session) == ("refused", "working") and mid_call.untouched(ctx)   # not kept yet: by the record
    ctx, session = mid_call.session_with(tmp_path / "kept", *entries)
    ctx.pinative.now = {SID: (found, float(mid_call.NOW))}           # the reader keeps the question: `menu`
    assert mid_call.given(ctx, session) == ("refused", "menu") and mid_call.untouched(ctx)


@pytest.mark.parametrize("found", [True, False])
def test_a_goal_drafts_call_starts_no_look_for_pi_wardens_dialog_whether_its_draft_is_found_or_not(tmp_path, found):
    # `Reading.waiting` is what the reader goes by to look at a pane for pi-warden's dialog, for the state `none`
    # alone (`readers.wardenscreen`): a pending question carries none, and the `unknown` reading that carries
    # its calls for the guard is no reading of `none`. Neither starts those looks, their timer, or Health's
    # `dialog_unread` of a selector that is not pi-warden's.
    before = [drafted("tweak"), *filler(most=300 * 1024)] if found else filler()
    reader = dialog.Reader(tmp_path)
    reader.pane.entries = [header(), *before, user(), assistant(propose())]
    reader.pane.save()
    reader.pane.lines = dialog.composer()
    own = read_local((tmp_path / "pi",), SID)[0]
    assert (own.state, bool(own.waiting)) == (("pending", False) if found else ("unknown", True))
    for _ in range(3):
        reader.round()
        assert reader.ctx.pinative._warden_waiting == {} and reader.ctx.pinative._warden_soon == {}
    assert reader.ctx.pinative.readings()[SID][0].state == ("none" if found else "unknown")
    said = [one["cause"] for one in reader.unread(later=3600)]
    assert said == ([] if found else ["unreadable"])                 # the draft not found: Health's word, and its own
