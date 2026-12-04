"""A chat's page is taken as answered at the terminal only on the second clean pass in a row that paged no question
at its place (C1.8's rule 3; the coordinator's ruling of 2026-12-04). One pass that reads the place cleanly and pages
nothing is the scanner's own detection missing once as well as a question answered; of the 114 times the live store
shows a chat's page so withdrawn, some came back under the same key. A pass that was not clean neither counts nor
resets, a pass that pages the place ends the run, and a page seen again after one miss is the asking that it was."""
from types import SimpleNamespace

import pytest

from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.store import events_after, get_item, txn
from tests import test_engine_register as R
from tests import test_engine_withdraw as W
from tests.fakes import FakeSources
from tests.helpers import make_ctx, run
from tests.test_chats_ask import CHAT, YES_NO, lifecycle
from tests.test_fold_kept import Shaped

OPEN = ("open", "rest", None)
ANSWERED = ("resolved_elsewhere", None, "answered_in_pane")


class Passes(R.ProseFleet):
    """`ProseFleet` that can also read a pass which did not read the session's place cleanly."""

    def unclean(self):
        failed = {**R.RAW, "stalled_sessions": [], "questions": [], "steward_alerts": [],
                  "timestamp": f"2026-11-07T14:{self.minute + 1}:40", "completed_at": f"2026-11-07T14:{self.minute + 1}:50",
                  "errors": [{"where": "local/dev-prose", "error": "session status is error"}], "actions": [],
                  "session_ids": {"local/dev-prose": R.PROSE_SESSION}}
        self.minute += 1
        self.now += 60
        self.engine.sources = FakeSources(now=self.now, router_rows=[], stewards={}, sessions=self.sessions,
                                          hosts=self.sources([]).hosts,
                                          state=StateView(self.minute, parse_pass(failed, R.PROSE_TZ), {}, {}),
                                          state_changed=True)
        run(self.engine.tick())


def leavings(ctx):
    return [event["data"]["reason"]["code"] for event in events_after(ctx.db, 0, 5000)
            if event["type"] == "item" and event["data"]["id"] == CHAT and event["data"]["stream"] is None]


def paged(tmp_path):
    fleet = Passes(tmp_path)
    fleet.tick([R.PROSE_PAGE])
    assert lifecycle(fleet.ctx) == OPEN
    return fleet, get_item(fleet.ctx.db, CHAT)


def test_a_page_missed_by_one_pass_and_seen_by_the_next_stays_the_asking_that_it_was(tmp_path):
    fleet, first = paged(tmp_path)
    fleet.tick([])                                                   # a clean pass that pages nothing there
    assert lifecycle(fleet.ctx) == OPEN and get_item(fleet.ctx.db, CHAT)["native"]["kind"] == "question"
    fleet.tick([R.PROSE_PAGE])                                       # and the next pages it again
    chat = get_item(fleet.ctx.db, CHAT)
    assert lifecycle(fleet.ctx) == OPEN and leavings(fleet.ctx) == []
    assert (chat["since"], chat["rev"]) == (first["since"], first["rev"])   # not a new asking, and nothing rewritten
    assert len(R.agent_messages(fleet.ctx, CHAT)) == 1
    fleet.tick([])                                                   # the run begins again from there
    assert lifecycle(fleet.ctx) == OPEN


def test_a_page_gone_for_two_clean_passes_in_a_row_leaves_at_the_second(tmp_path):
    fleet, _ = paged(tmp_path)
    fleet.tick([])
    assert lifecycle(fleet.ctx) == OPEN
    fleet.tick([], new_pass=False)                                   # the same pass read again counts once,
    fleet.now += 60
    fleet.engine.sources = fleet.sources([])                         # also where its file is said to have changed
    run(fleet.engine.tick())
    assert lifecycle(fleet.ctx) == OPEN
    fleet.tick([])
    assert lifecycle(fleet.ctx) == ANSWERED and leavings(fleet.ctx) == ["answered_in_pane"]
    assert get_item(fleet.ctx.db, CHAT)["reason"]["at"] == ts(fleet.now)
    fleet.tick([R.PROSE_PAGE])                                       # and asked again after that, a new asking
    fleet.tick([R.PROSE_PAGE])
    assert lifecycle(fleet.ctx) == OPEN and len(R.agent_messages(fleet.ctx, CHAT)) == 2


def test_a_pass_that_was_not_clean_neither_counts_nor_resets(tmp_path):
    fleet, _ = paged(tmp_path)
    fleet.unclean()
    fleet.unclean()
    assert lifecycle(fleet.ctx) == OPEN                              # two that did not read the place: nothing
    fleet.tick([])
    fleet.unclean()
    assert lifecycle(fleet.ctx) == OPEN                              # one clean and one not: still one
    fleet.tick([])
    assert lifecycle(fleet.ctx) == ANSWERED                          # the second clean one, the run unbroken


def test_a_pass_that_pages_the_place_between_two_clean_ones_ends_the_run(tmp_path):
    fleet, _ = paged(tmp_path)
    fleet.tick([])
    fleet.tick([R.PROSE_PAGE])
    fleet.tick([])
    assert lifecycle(fleet.ctx) == OPEN and leavings(fleet.ctx) == []
    fleet.tick([])
    assert lifecycle(fleet.ctx) == ANSWERED


def test_a_run_ends_with_the_chats_standing_on_its_page_and_with_the_pages_key(tmp_path):
    fleet, _ = paged(tmp_path)
    fleet.tick([])                                                   # one clean pass,
    assert list(fleet.engine._page_missed) == [CHAT]
    R.put_down(fleet)                                                # and he puts the chat down
    fleet.tick([])
    assert fleet.engine._page_missed == {}                           # no run is kept of a chat that stands no more
    fleet.tick([R.PROSE_PAGE])                                       # the same words asked anew bring it back
    assert lifecycle(fleet.ctx) == OPEN and len(R.agent_messages(fleet.ctx, CHAT)) == 2
    fleet.tick([])
    assert lifecycle(fleet.ctx) == OPEN                              # one clean pass of this asking's, not the second
    chat = get_item(fleet.ctx.db, CHAT)
    other = {**chat, "native": {**chat["native"], "dedupe_key": "another-page"}}
    later = SimpleNamespace(started_at=fleet.now + 600.0)
    assert fleet.engine._missed_again(other, later) is False         # another page's first, whatever stood before
    assert fleet.engine._missed_again(other, later) is False         # the same pass again
    assert fleet.engine._missed_again(other, SimpleNamespace(started_at=fleet.now + 900.0)) is True


def test_a_pass_read_while_a_send_to_the_session_is_in_flight_does_not_count(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, W.prose_snap([W.PROSE_PAGE], "2026-11-07T14:19:40", W.T0))
    run(engine.tick())
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, state, created_at) "
                       "VALUES ('s-1', ?, ?, 'message', 'Append speed most.', 'sent', ?)",
                       (W.PROSE_SESSION, W.PROSE_CHAT, W.T0 + 1))

    def clean(minute, now):
        engine.sources = W.prose_snap([], f"2026-11-07T14:{minute}:00", now)
        run(engine.tick())
        chat = get_item(ctx.db, W.PROSE_CHAT)
        return chat["state"], (chat["reason"] or {}).get("code")
    assert clean(21, W.T0 + 90) == ("open", None)                    # his own answer may be what took it away
    with txn(ctx.db):
        ctx.db.execute("UPDATE conductor_sends SET state = 'replied' WHERE send_id = 's-1'")
    assert clean(22, W.T0 + 150) == ("open", None)                   # the first that counts
    assert clean(23, W.T0 + 210) == ("resolved_elsewhere", "answered_in_pane")


def test_a_chat_whose_kind_a_reply_cleared_takes_the_same_words_as_a_new_asking(tmp_path):
    fleet, chat = paged(tmp_path)
    R.put_item(fleet.ctx.db, {**chat, "native": {**chat["native"], "kind": None}}, fleet.now, fleet.ctx.tag_key)
    fleet.tick([])                                                   # the question left the pane
    assert lifecycle(fleet.ctx) == OPEN                              # rule 3 holds no chat whose kind is cleared
    fleet.tick([R.PROSE_PAGE])
    assert len(R.agent_messages(fleet.ctx, CHAT)) == 2               # asked again: a message of its own


def test_a_restart_begins_the_count_again(tmp_path):
    fleet, _ = paged(tmp_path)
    fleet.tick([])
    fleet.restart()
    fleet.tick([])
    assert lifecycle(fleet.ctx) == OPEN                              # what is kept between ticks is in memory
    fleet.tick([])
    assert lifecycle(fleet.ctx) == ANSWERED


@pytest.mark.parametrize("handover", [False, True], ids=["as-shaped", "handover"])
def test_a_discussions_chat_leaves_by_the_same_two_passes(tmp_path, handover):
    fleet = Shaped(tmp_path, handover=handover)
    fleet.tick([])
    fleet.tick([YES_NO])
    assert lifecycle(fleet.ctx) == OPEN
    fleet.tick([])
    fleet.moved(0)                                                   # shaped again between the two
    fleet.tick([], new_pass=False)
    assert lifecycle(fleet.ctx) == OPEN
    fleet.tick([])
    assert lifecycle(fleet.ctx) == ANSWERED
