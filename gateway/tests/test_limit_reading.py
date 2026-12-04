"""The rate-limit options menu as a question (the contracts' C8.24; John's J149): the transcript's witness that
the session is at its limit, and the pane looked at under it, once a round, by a command that sends no key. A
question is made only where the menu is whole on the screen; a limit whose menu cannot be read is one of Health's
unread sessions after a minute, and one whose pane shows no menu at all is nothing."""
import json
import logging

import pytest

from agent_inbox.executors import limitbox
from agent_inbox.readers import pinative
from agent_inbox.readers.claudenative import LimitAsked
from agent_inbox.readers.pinative import PiNative
from tests import test_claude_answer as A
from tests.helpers import make_ctx, run
from tests.limitmenus import CALL, FUNDS, ROWS, STOP, WAIT, Menu, menu, session_of, wrapped
from tests.test_claudenative import SID, prompt
from tests.test_limit_witness import SAID, WITNESS


def reading_of(tmp_path, *, far=False, **pane):
    ctx = make_ctx(tmp_path / "state")
    scripted = Menu(tmp_path / "claude", far=far, **pane)
    ctx.catalog = A.Catalog(session_of(scripted, far=far))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(tmp_path / "claude",))
    return ctx, scripted


def read(ctx, far=False):
    run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    return ctx.pinative.readings().get(SID, (None, None))[0]


def looks(pane):
    return sum(1 for argv, _ in pane.calls if "display-message" in argv or "look" in argv)


@pytest.mark.parametrize("far", [False, True])
def test_the_menu_whole_on_the_screen_under_the_transcripts_witness_is_a_question(tmp_path, far):
    ctx, pane = reading_of(tmp_path, far=far)
    reading = read(ctx, far)
    assert reading.state == "pending" and reading.limit == WITNESS
    assert reading.asked == LimitAsked(CALL, WITNESS.at, SAID, limitbox.TITLE, ROWS, 1)
    assert looks(pane) == 1 and pane.keys == []                      # one look, and no key
    if not far:
        assert read(ctx).asked == reading.asked and looks(pane) == 2   # looked at again at each round
        pane.pointer = 3                                             # and the pointer is read where it stands
        assert read(ctx).asked == LimitAsked(CALL, WITNESS.at, SAID, limitbox.TITLE, ROWS, 3)


def test_no_pane_is_looked_at_on_no_word_of_the_record(tmp_path):
    ctx, pane = reading_of(tmp_path)
    pane.entries.append(prompt("Go on."))                            # the conversation went on: no witness
    pane.save()
    assert read(ctx).state == "none" and read(ctx).limit is None and looks(pane) == 0


def test_a_pane_with_no_menu_in_it_is_no_question_and_nothing_of_healths(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = reading_of(tmp_path)
    pane.open = False                                                # he chose at the terminal: the prompt is back
    reading = read(ctx)
    assert (reading.state, reading.asked, reading.limit) == ("none", None, WITNESS)
    assert not [one for one in caplog.records if "limit_unseen" in one.getMessage()]   # and the log says nothing
    ctx.clock.t += 600
    read(ctx)
    assert ctx.pinative.unread_sessions(ctx.clock.now()) == []
    assert looks(pane) == 2                                          # and the menu may be opened again: still looked at


@pytest.mark.parametrize("drawn, cause", [
    (menu(height=len(ROWS) + 4), "screen-unfit"),                    # its rule scrolled off a short pane
    (menu(height=33), "screen-unfit"),                               # a pane that may show fewer rows than there are
    (wrapped(menu()), "screen-unfit"),                               # a narrow pane's: its foot on two lines
    ([*menu(), "  more"], "screen-unfit"),
    (menu(title="Your trial has ended"), "screen-unfit"),            # another dialog of the same frame
    (menu(pointer=0), "screen-unfit"),
])
def test_a_menu_that_is_not_whole_is_no_question_and_after_a_minute_one_of_healths_unread(tmp_path, caplog, drawn,
                                                                                         cause):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = reading_of(tmp_path)
    pane.drawn = drawn
    since = ctx.clock.now()
    reading = read(ctx)
    assert (reading.state, reading.cause, reading.limit) == ("unknown", cause, WITNESS)
    assert ctx.pinative.unread_sessions(since + 59) == []
    ctx.clock.t += 61
    read(ctx)
    assert ctx.pinative.unread_sessions(ctx.clock.now()) == [
        {"session_id": SID, "host": "hera", "cause": pinative.DIALOG_UNREAD, "since": since}]
    unseen = [json.loads(one.getMessage()) for one in caplog.records if "limit_unseen" in one.getMessage()]
    assert len(unseen) == 1 and set(unseen[0]) == {"at", "event", "session", "cause"}   # once, by id and cause
    pane.drawn = None                                                # and read whole at a later round: over
    assert read(ctx).state == "pending" and ctx.pinative.unread_sessions(ctx.clock.now() + 600) == []


def test_a_look_that_fails_is_no_question_and_counts_toward_the_minute(tmp_path):
    ctx, pane = reading_of(tmp_path)
    pane.fail.add("look")
    since = ctx.clock.now()
    assert (read(ctx).state, read(ctx).cause) == ("unknown", "screen-unread")
    assert [one["cause"] for one in ctx.pinative.unread_sessions(since + 61)] == [pinative.DIALOG_UNREAD]


def test_the_rows_are_read_as_drawn_whatever_they_are(tmp_path):
    ctx, pane = reading_of(tmp_path, rows=(FUNDS, STOP, "Switch to Haiku and continue", WAIT))
    pane.pointer = 3
    assert read(ctx).asked.rows == (FUNDS, STOP, "Switch to Haiku and continue", WAIT)
