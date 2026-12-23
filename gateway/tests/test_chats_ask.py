"""A chat is in the Inbox only where it asks John a question that needs his own written answer (his decision of
2026-12-01, J93; the contracts' C1.8, rule 11), as it bears on what the scanner pages: a page of prose joins its
session's chat as before, and the chat is shown only where the page asks such a question, or ends in a yes or no,
a choice or a question's box, which no card carries for a page. A status line, a report and an offer of more work
show no row, make no event in the stream and notify nobody; the chat is reached from the Fleet."""
import dataclasses

import pytest

from agent_inbox.asksmodel import ASKS_AT_LEAST
from agent_inbox.engine import Engine
from agent_inbox.store import get_item
from tests import test_currency as C
from tests import test_engine_register as R

CHAT = f"chat:{R.PROSE_SESSION}"
STATUS = {**R.PROSE_PAGE, "question": "nix-config 14:21Z active, nothing blocked, the tick found no change"}
YES_NO = {**R.PROSE_PAGE, "question": "The buffered append path is merged and the suite passes.\n\nShall I go on to "
                                      "the synchronous one?"}
OFFER = {**R.PROSE_PAGE, "question": "Both paths are measured, and the numbers are in the notes.\n\nWhat would you "
                                     "like me to do next?"}
SIGN_OFF = {**R.PROSE_PAGE, "question": "The synchronous path is the default now. Want me to drop the buffered one?"}
BOX = {**R.PROSE_PAGE, "question": "Which path should the fixture store keep? Context (4 lines) \u2014 ctrl+e expand\n"
                                   "Options: 1. The buffered one; 2. The synchronous one\n"
                                   "(pi-ask-user's box: answer in the session.)"}
BOXED = {**R.PROSE_PAGE, "question": BOX["question"].rpartition("\n")[0]}   # the same box, with no note under it
OTHER = {**R.PROSE_PAGE, "question": "Where should the fixture store keep its write-ahead log?"}


def lifecycle(ctx):
    chat = get_item(ctx.db, CHAT)
    return chat["state"], chat["stream"], (chat["reason"] or {}).get("code")


def said(fleet):
    return [message["text"] for message in reversed(R.agent_messages(fleet.ctx, CHAT))]


@pytest.mark.parametrize("page", [STATUS, OFFER, SIGN_OFF])
def test_a_page_that_asks_nothing_for_his_own_words_joins_its_chat_and_shows_no_row(tmp_path, page):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([page])
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    assert get_item(fleet.ctx.db, CHAT)["reason"]["text"] == "Nothing asked"
    assert sorted(said(fleet)) == [page["question"]]                 # the message is the chat's all the same
    assert not [item for item in R.open_ids(fleet.ctx) if item.startswith("page:")]   # and no page stands for it
    fleet.tick([page])
    fleet.tick([page], new_pass=False)
    assert C.stream_events(fleet.ctx) == []                          # never in the stream, not for one tick
    assert fleet.ctx.db.execute("SELECT count(*) FROM ha_arrivals").fetchone()[0] == 0
    fleet.tick([R.PROSE_PAGE])                                       # its session's next page asks him something
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    assert C.stream_events(fleet.ctx) == [(CHAT, "open")]


@pytest.mark.parametrize("page", [YES_NO, BOXED])
def test_a_page_that_ends_in_a_yes_or_no_or_is_a_questions_box_shows_its_chat_as_before(tmp_path, page):
    # What the scanner pages, no card and no discussion carries: the chat is where such a question reaches him.
    # (But not the page under the scanner's own note of a box, which only the terminal answers: `test_box_unread`.)
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([page])
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    fleet.tick([page])
    assert C.stream_events(fleet.ctx) == [(CHAT, "open")]
    read = Read(tmp_path / "read", 0.02, held=False)                 # and its form is read here, with no model
    read.tick([page])
    C.answered(read.ctx, read.model)
    read.tick([page])
    assert lifecycle(read.ctx) == ("open", "rest", None) and read.model.started == []


def test_a_page_that_asks_an_open_question_shows_its_chat_and_a_page_that_reports_after_it_takes_it_out(tmp_path):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([R.PROSE_PAGE])
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    fleet.tick([STATUS])                                             # the session went on and said more
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    assert said(fleet) == [R.PROSE_TEXT, STATUS["question"]]


@pytest.mark.parametrize("state,code", [("done_for_now", "done_for_now"), ("resolved_elsewhere", "answered_in_pane")])
def test_a_chat_out_of_the_stream_stays_as_it_left_when_a_page_asks_nothing_and_comes_back_when_one_asks(
        tmp_path, state, code):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([R.PROSE_PAGE])
    if state == "done_for_now":
        R.put_down(fleet)
    else:
        R.put_item(fleet.ctx.db, R.close(get_item(fleet.ctx.db, CHAT), state, code, fleet.now, R.PROSE_TZ), fleet.now,
                   fleet.ctx.tag_key)
    head = R.head_seq(fleet.ctx.db)
    fleet.tick([OFFER])
    chat = get_item(fleet.ctx.db, CHAT)
    assert lifecycle(fleet.ctx) == (state, None, code) and chat["chat"]["parked"] is False
    assert chat["ask"] == "What would you like me to do next?"      # what the Fleet's row of the chat reads
    assert said(fleet) == [R.PROSE_TEXT, OFFER["question"]]
    fleet.tick([OFFER])
    assert C.stream_events(fleet.ctx, head) == []
    fleet.tick([OTHER])
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    assert C.stream_events(fleet.ctx, head) == [(CHAT, "open")]


class Bound(R.ProseFleet):
    """`ProseFleet` whose session a discussion binds, so that its chat is the discussion's, as most chats on hera
    are; `context` is the discussion's own newest turn. `moved` gives the session's row another substate, which
    shapes the chat again from its discussions (`Engine._register_chat`), without the page that was folded in."""

    def __init__(self, tmp_path, context):
        self.context = context
        super().__init__(tmp_path)

    def sources(self, questions):
        sources = super().sources(questions)
        sources.discussion_rows = ([dataclasses.replace(C.DISCUSSION, location="local/dev-prose",
                                                        identity={"session": R.PROSE_SESSION},
                                                        context=self.context)], [])
        return sources

    def moved(self, n):
        self.sessions = {R.PROSE_SESSION: dataclasses.replace(
            R.DEV_PROSE, substate=("thinking", "idle-at-empty-prompt")[n % 2])}


def line(n):
    return {**R.PROSE_PAGE, "question": f"nix-config 14:2{n}Z active, nothing blocked, the tick found no change"}


def paged(fleet, pages):
    """Each of `pages` paged by a pass of its own, the session's row moving under it, and two ticks more."""
    for n, page in enumerate(pages):
        fleet.tick([page])
        fleet.moved(n)
        fleet.tick([page], new_pass=False)
        fleet.tick([page], new_pass=False)


REPORTS = "The migration is written. I will wait for your word before I run it."


def test_a_discussions_chat_that_left_as_asking_nothing_comes_back_for_no_page_that_asks_nothing(tmp_path):
    # What the live store showed of 2026-11-30 to 12-02: a discussion's chat came into the stream with each line
    # that the scanner paged of its session, the page folded in, and left as `nothing_asked` when the chat was next
    # shaped without it: 721 times in thirteen chats, each a row that arrived and left. Judging the page before
    # it shows its chat ended that (72571d79, J93; `Currency._folding`): the chat stays as it left, whatever the
    # scanner pages and however often the chat is shaped again, until something asks.
    fleet = Bound(tmp_path, REPORTS)
    fleet.tick([])
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    assert get_item(fleet.ctx.db, CHAT)["source"] == "discussion"
    paged(fleet, [line(n) for n in range(6)])
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    assert C.stream_events(fleet.ctx) == []                          # never in the stream, not for one tick
    assert fleet.ctx.db.execute("SELECT count(*) FROM ha_arrivals").fetchone()[0] == 0
    assert [text for text in said(fleet) if text.startswith("nix-config")] == [line(n)["question"] for n in range(6)]
    fleet.tick([YES_NO])                                             # a new message of its session's that asks
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    assert C.stream_events(fleet.ctx) == [(CHAT, "open")]            # once


def test_a_discussions_chat_that_a_page_took_out_stays_out_through_every_page_after_it(tmp_path):
    fleet = Bound(tmp_path, "Which constraints matter to you?")      # the discussion's own turn asks for his words
    fleet.tick([])
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    fleet.tick([line(0)])                                            # the session went on, and only reports
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    head = R.head_seq(fleet.ctx.db)
    paged(fleet, [line(n) for n in range(1, 6)])
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    assert C.stream_events(fleet.ctx, head) == []


class Read(R.ProseFleet):
    """`ProseFleet` over production's context with the model's reader (`test_currency.modelled`), its session
    personal work, so that a page's text may be given to the model."""

    def __init__(self, tmp_path, number, *, held=True):
        self.ctx, self.model = C.modelled(tmp_path, lambda turn: number, held=held)
        self.sessions = {R.PROSE_SESSION: R.DEV_PROSE}
        self.minute = 20
        self.now = R.T0
        self.engine = Engine(self.ctx, self.sources([]))


@pytest.mark.parametrize("number,enters", [(0.92, True), (ASKS_AT_LEAST, True), (ASKS_AT_LEAST - 0.01, False),
                                           (0.03, False)])
def test_a_page_waits_out_of_the_stream_for_the_models_reading_and_enters_only_on_a_confident_one(
        tmp_path, number, enters):
    fleet = Read(tmp_path, number)
    fleet.tick([R.PROSE_PAGE])
    assert get_item(fleet.ctx.db, CHAT)["positron"] is False
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")   # no reading yet: nothing enters
    fleet.tick([R.PROSE_PAGE])
    assert C.stream_events(fleet.ctx) == []
    C.answered(fleet.ctx, fleet.model)
    fleet.tick([R.PROSE_PAGE])
    fleet.tick([R.PROSE_PAGE])
    assert (lifecycle(fleet.ctx) == ("open", "rest", None)) is enters
    assert C.stream_events(fleet.ctx) == ([(CHAT, "open")] if enters else [])
    assert fleet.model.turns == [R.PROSE_TEXT]                       # one reading, of the page's text alone


def test_the_model_keeps_out_a_page_that_the_fixed_rule_would_let_in_and_lets_in_one_that_it_would_not(tmp_path):
    # The fixed rule reads the last sentence's form; where a turn may be given to the model, the model decides.
    waits = {**R.PROSE_PAGE, "question": "The migration is written. Tell me in your own words what the old index "
                                         "was for before I run it."}
    fleet = Read(tmp_path, 0.92, held=False)
    fleet.tick([waits])
    C.answered(fleet.ctx, fleet.model)
    fleet.tick([waits])
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    other = Read(tmp_path / "other", 0.03, held=False)
    other.tick([R.PROSE_PAGE])
    C.answered(other.ctx, other.model)
    other.tick([R.PROSE_PAGE])
    other.tick([R.PROSE_PAGE])
    assert lifecycle(other.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    assert C.stream_events(other.ctx) == []


def test_at_the_first_start_under_the_rule_the_open_chats_that_fail_it_leave_with_no_notification(tmp_path):
    # J93, the lead's call 5: chats that entered under the old rule, a question mark anywhere being enough, and
    # the scanner's pages, which no rule judged, leave at the first tick; none of them notifies as it goes.
    ctx, posts = C.ha_ctx(tmp_path)
    old = {"d1e2f3a4-1794030001": ("discussion", None, "The lanes are merged. Shall I go on?"),
           "d1e2f3a4-1794030002": ("discussion", None, "All of it is pushed. What would you like me to do next?"),
           "d1e2f3a4-1794030003": ("conductor", "question", "nix-config 14:00Z active, nothing blocked"),
           "d1e2f3a4-1794030004": ("discussion", "question", "ares fleet 14:00Z active"),
           "d1e2f3a4-1794030005": ("discussion", None, "The lanes are merged. Where should the reader go next?"),
           "d1e2f3a4-1794030007": ("conductor", "question", "The lanes are merged. Shall I push them now?"),
           "d1e2f3a4-1794030006": ("conductor", None, "Done.")}     # John's own conversation: not judged
    for session, (source, kind, ask) in old.items():
        chat = C.chat_of(ctx, session, source=source, ask=ask)
        chat["native"]["kind"] = kind
        C.put_item(ctx.db, chat, ctx.clock.now(), ctx.tag_key)
    C.ha_due(ctx)
    del posts[:]

    def listing(at):
        return C.FakeSources(now=at, sessions=C.SESSIONS, hosts={"hera": C.HostState(True, 0.0, at)}, stewards={})

    now = ctx.clock.now()
    engine = Engine(ctx, listing(now))
    C.ticks(engine, listing(now), listing(now + 10))
    left = {session: C.state_of(ctx, f"chat:{session}")[2] for session in old}
    assert left == {"d1e2f3a4-1794030001": "nothing_asked", "d1e2f3a4-1794030002": "nothing_asked",
                    "d1e2f3a4-1794030003": "nothing_asked", "d1e2f3a4-1794030004": "nothing_asked",
                    "d1e2f3a4-1794030005": None, "d1e2f3a4-1794030006": None, "d1e2f3a4-1794030007": None}
    C.ha_step(ctx, 30)
    C.ha_step(ctx, 60)
    assert posts == []                                              # four closes, and not one notification
