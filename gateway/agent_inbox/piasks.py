"""The items of the Pi sessions' pending `ask_user` calls (the contracts' C8.13; C1.8's rule 13): registration and
withdrawal of what `readers.pinative` reads of each session's own file, as a mixin of the engine's.

**A goal draft's too.** A Pi session's pending `propose_goal_draft` call (C8.23) comes to this mixin as any
pending call does, and only once the reader has seen its dialog whole on the session's screen
(`readers.pinative.PiNative._goal_screened`); its item is shaped by `shape.goaldraft` and lives by every rule
below.

**Claude sessions' too.** A Claude session's open `AskUserQuestion` call (C8.14) is read by the same reader, from
the session's transcript (`readers.claudenative`), and has the same item under every rule below: what is said here
of a Pi session's call, its box, its file and its result is said of a Claude session's call, its dialog, its
transcript and its `tool_result`. Only the shaper differs, chosen by what the reading holds (`_shaped`), since the
two tools' calls hold different things. The names here, and the store's key, are from when Pi's were the only ones.

**What is registered.** The reader keeps, in the background, a reading of each listed Pi session, with the time of
its read; a tick takes them as they stand and never waits for a read. A session whose reading is `pending` has the
call's item (`shape.piask.shape_pi_ask`), in the blocking run, unless the box has a row already (below); and so
has a reading of `none` with a request of the agent's that stands while a turn which began by itself runs (`_shown`;
CC-274). Any other reading of `none`, one of `unknown`, and no reading at all open nothing.

**One row, not two.** While a session is stopped inside `ask_user` it shows one box, so an open router card of that
session, a `qna:` item whose asker is the session, in the stream or with its answer on its way, is that same box as
the director's scanner read it. One of the two is the row (`_card_is_row`):

- **The call's item, where the inbox answers it** (C8.15, C8.16): the reading is exact and a tap answers it, so the card
  gives way, `superseded`, for as long as the call's item stands, in the stream or with John's answer on its way.
  It gives way too where neither can be answered, the card for want of an approved router and the call for what it
  asks: the call's item says the whole question and says why.
- **The card**, where it can be answered and the call's item cannot (a call of several questions that the gateway
  does not answer a question at a time, C8.18, or one that takes several choices); and where John's answer to the
  card is on its way, whatever the call's item could do. While the card is the row no
  item is made for the call, and one that stands already closes `superseded`. When the card has gone and a read of the
  session's file that began after the gateway saw it gone still finds the call pending, the call's item is made, or
  comes back; a reading older than that may be of the box that the card's own answer has since closed, and brings
  nothing.

**An answered question does not come back** (John's J90; the coordinator's ruling of 2026-12-02; C8.13). A new card
whose row the router made while a call's own item of its session stood is that call's late copy (`_copy_of_call`):
it is stored closed, `superseded`, and is never in the stream, whether the call is pending still or was answered
since. The two rules above ask for a reading that shows the call pending when the card is judged; a card that waited
out its bound, as every Claude menu's does for a join that no copy gives, was judged after John had answered, and was
shown. The stored item stays after its call is answered, and says whose box the row was.

The scanner's own page of the box, a question's `page:` item of the session, cannot be answered and says less, so it
closes `superseded` while the call's item stands. Where the scanner pages the box as a prose question, which the
engine would fold into the session's chat (CC-9), the page is folded nowhere while a reading shows a call of the
session pending, nor after it while the passes go on listing that page (`_calls_page`); and a chat that took such a question before the call was read leaves `superseded`
while the call's item or a card stands, and does not come back with the question's going
(`currency.Currency._under_question`).

**A call of several questions** that the inbox answers a question at a time (C8.18) is one item, a form, shaped
at the step that the store keeps for it (`formsteps`): the reading says only that the call is pending, and the
executor, which alone looks at the screen, keeps where the dialog stands.

**A Code Mode session's question** (C8.20) comes to this mixin as any pending call does: the reader has read its
dialog from the terminal's screen, under the transcript's word that a script which asks is running, and gives it as
a reading `pending` whose call is marked so (`readers.pinative.PiNative._screened`). Nothing here looks at a screen.

**One call, one form** (the review of CC-176, 2026-12-09). A task list's review has several forms, each an item
of its own: the whole review's, which is the first page's alone, and each page's (`readers.goaldialogs`). Which
one a reading shows turns with the page that stands, and with what the record says of the goal's own tasks. So,
for one call: while John's answer to one form is held or being sent (`_IN_HAND`), no other form is made, whatever
the readings show, the pages that the gateway's own walk turns among them; and once an answer to a form has
settled, a reading that is older than that settling makes no form and brings none back: it may show the page
that the answer's own key has since left (`_review_forms`, `_form_waits`). The reading that comes after it makes
the one form that the screen then calls for.

**What withdraws it** (rule 13). A reading that shows the item's call pending no more, `none`, or `pending` with
another call, and the item's no request that stands still (`Reading.standing`; CC-274), closes it
`Answered at the terminal`: the call's result is in the file, an answer or a cancel, or the session has gone on. A
reading of `unknown`, and none, close nothing. An item that left so comes back when a later
read shows the same call pending again, which only a read that was wrong can be followed by (`_BACK_FROM`). A
session that is gone takes its item by rule 9,
and gives it back while the call still stands (`Withdrawal._held_open`, which reads `held` here). Rules 10 to 12
never judge it: it is a `poll`, no chat and no notice.

**A question whose answer was not delivered comes back** (CC-167; John's J189; C8.21). An answer of John's that
could not be delivered is kept and tried again, its item `delivering`, out of the stream: his answer is on its
way, and the question is not given to him again (J90). Once the tries have ended the item is `undelivered`, and
till CC-167 it stayed so for as long as its call stood, in no row but its notice's: registration took it for an
answer still on its way (`_ON_ITS_WAY`), whatever the session's record went on showing. Now a reading that shows
the item's own call pending opens it again in its run, with its own escapes and with the earlier answer and its
receipt on it, `Not delivered: <reason>` (`_register_native`, `redelivery.returned`). It stays for as long as
the record holds the call pending, as any call's item does, and a call that the record shows over closes it
`Answered at the terminal` and never brings it back (rule 13, which judges `undelivered` items too). A reading
that proves nothing brings nothing back.

**A session that ended with its box open** and is listed no more takes its item by rule 9, after that rule's two
minutes; but at once where the reader has also proved its tmux pane gone (`_ended_with_its_pane`,
`readers.pinative.PiNative.ended`): a row that John cannot answer does not wait, and a listing that merely
dropped a live session's row proves no pane gone.

**A call that can have no result.** Pi writes a `toolResult` for a call that John answers, cancels or aborts: the
agent's loop leaves no call without one. It writes none where the process is killed inside the box, and a session
that is resumed afterwards writes none either: the missing result is made up only in what it next sends its model,
never in the file, so the file shows the call pending until the session's next message, with no box on any screen.
The file cannot say that; the catalog can. A listing that shows the session `stopped` or `queued`
(`shape.fleet.halted`, C3.8's Halted) says that the process which held the box has ended, and the box with it: every
call of that session known till then is over (`_ended`), its item closes `Session ended` at once and never comes
back, and it makes none and holds no chat out, whatever the file goes on showing. The calls that are over are kept
in the store. What this does not see is a process killed and started again between two listings.

What the mixin keeps between ticks in memory costs nothing to lose: for each session whose box had a card, when the
card was first seen gone; for each session, the item of the call that it last showed pending; and the scanner's
pages that were a call's box, without which one pass begun before an answer may fold its page once.
"""
import copy
import json
import re
from dataclasses import replace

from agent_inbox import redelivery
from agent_inbox.clock import parse_ts
from agent_inbox.lifecycle import reopen
from agent_inbox.logrule import log_event
from agent_inbox.model import broker_owned
from agent_inbox.formsteps import Progress, read_forms
from agent_inbox.readers import claudenative
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.codexnative import CodexApproval, CodexAsked
from agent_inbox.readers.pinative import UNREAD_AFTER_S, GoalAsked, Reading
from agent_inbox.readers.scanstate import HERA
from agent_inbox.readers.selectscreen import SelectAsked
from agent_inbox.readers.wardenheld import WardenAsked, WardenHeld
from agent_inbox.shape.cards import classify
from agent_inbox.shape.claudeask import shape_claude_ask
from agent_inbox.shape.codexask import shape_codex_approval, shape_codex_ask
from agent_inbox.readers.goaldialogs import PAGE_CALL, TASKS_CALL, QuestAsked, ReviewAsked, TasksAsked, call_of
from agent_inbox.shape.goalask import shape_quest, shape_review, shape_tasks
from agent_inbox.shape.goaldraft import shape_goal_draft
from agent_inbox.shape.limitmenu import shape_limit_menu
from agent_inbox.shape.fleet import halted
from agent_inbox.shape.piask import NATIVE_TEXT, native_id, shape_pi_ask
from agent_inbox.shape.selectdialog import shape_select_dialog
from agent_inbox.shape.suggestedask import is_suggested, shape_suggested
from agent_inbox.shape.wardendialog import shape_warden_dialog
from agent_inbox.shape.wardenhold import is_hold, shape_warden_hold
from agent_inbox.sources import Snapshot
from agent_inbox.store import IN_FLIGHT_STATES, get_item, meta_get, meta_set, open_items, txn
from agent_inbox.suggested import RESUME, RESUMABLE, Suggested
from agent_inbox.vocab import EDITOR_HOLDS, EDITOR_OPEN

# Settled before it is shown (the module's docstring; John's decision of 2026-12-01, J91). How long a new card or
# a new page of the scanner's waits for a reading of its session that is newer than itself: two rounds of the
# reader of its host (`readers.pinative`: 10 s on hera, 30 s for a remote) and a tick. And how long a new call's
# item that no tap answers waits for a scanner's pass begun after the call was first read.
SETTLE_LOCAL_S, SETTLE_REMOTE_S = 25.0, 65.0
SETTLE_PASS_S = 75.0
_READ_TOOLS = ("pi", "claude")  # the tools whose sessions' own records the reader reads, wherever they are
# Why no call's own item claims a card that is shown (`NativeAsks._unclaimed`), a code of this fixed list:
# `not_read`, its session is none that a reader reads, no reader at all, a session that the catalog does not list,
# or a tool whose record the reader does not read; `no_reading`, the reader has no reading of it; `none`, a reading
# newer than the card's row that finds no call pending, and `none_old`, one no newer than it; `unknown`, a reading
# that proves nothing, as `unknown.<cause>` with the reader's own cause where it is a code and `unknown.other`
# where it is not; and of a reading that shows a call pending, `pending_old`, one no newer than the card's row,
# `pending_over`, a call that is over though its file shows it, `pending_unshaped`, one that no item could be
# made of, and `pending_card_is_row`, the card being the row of the box by the module's "One row, not two".
CARD_WHY: tuple[str, ...] = ("not_read", "no_reading", "none", "none_old", "unknown", "unknown.<cause>",
                             "unknown.other", "pending_old", "pending_over", "pending_unshaped",
                             "pending_card_is_row")
_CAUSE = re.compile(r"[a-z][a-z0-9-]{0,31}")  # a reader's cause that may stand in a code as it is
# The causes of a reading `unknown` that say the reader finds no record of the session to read at all
# (`readers.pinative`): no later reading will show a call of it, so nothing waits for one.
_NO_RECORD = ("no-directory", "no-file", "not-a-session-id", "no-destination", "directory-unreadable",
              "directory-not-owned", "directory-too-large", "no-header", "no-path", "path-refused",
              "file-not-owned", "several-files", "too-many-directories")

ENDED = "pi_calls_ended"  # meta's key: the ids of the items of the calls whose session was seen halted, oldest first
ENDED_MOST = 500  # and no more of them than this: the oldest are dropped
FRESH_S = 24 * 3600.0  # a message that suggests replies and is older than this when it is first seen makes no poll
# What a message that suggests replies makes (`_suggestion`)
INERT, ACTED, LATER, STANDS = "inert", "acted", "later", "stands"

# The closes that the call's item comes back from at registration, when a read later than the close shows its call
# pending: the card that took its place has gone, and a read that said `none` wrongly, as where the directory's
# newest file was for a moment another Pi process's while the box stood open, is followed by one that shows the same
# call pending again.
_BACK_FROM = ("superseded", "answered_in_pane")
# The states of a call's item while John's answer to it is on its way (C8.15), kept for another try among them, and
# once its tries have ended (C8.21): it is still the row of the session's box.
_ON_ITS_WAY = ("held", "sending", "delivering", "undelivered")
_KEPT = ("delivering", "undelivered")  # of those, the two that the session's own record may still close (rule 13)
# And the two in which a key of that answer may still be sent: no other form of its call's review is made meanwhile
_IN_HAND = ("held", "sending")


def is_native(item: dict) -> bool:
    """Whether `item` is the item of a session's own call, a Pi session's `ask_user` or a Claude session's
    `AskUserQuestion`: a `page:` item that names its call, as no page of the scanner's does."""
    return item["id"].startswith("page:") and item["native"].get("tool_use_id") is not None


def _shaped(session: Session, asked: object, *, positron_hosts: tuple[str, ...], first_seen: float,
            progress: Progress | None = None) -> dict:
    """The item of the call `asked` of `session`: a Claude session's `AskUserQuestion` call by its own shaper
    (C8.14), a Pi session's `ask_user` call by its own (C8.13), and its goal draft's call, whose dialog the
    reader saw whole, by that one's (C8.23); a Claude session's rate-limit options menu by its own (C8.24); a
    call that pi-warden held in a Pi session, and that waits on the user's reply, by its own
    (`shape.wardenhold`), and one that its dialog asks about, which the reader saw whole, by that one's
    (`shape.wardendialog`); a Codex session's `request_user_input` call by its own (`shape.codexask`, C8.27), and
    a call that Codex asks an approval for, whose dialog the reader saw whole, by that module's other (C8.28); the
    tab that pi-goal-x's questionnaire shows and its task list's confirmation, each by its own (`shape.goalask`;
    C8.29); a select dialog that a script's call opened, which the reader saw the same twice, by its own
    (`shape.selectdialog`; CC-231); the replies that a session's newest message tells John to send, by its own
    (`shape.suggestedask`; CC-234); a call of several questions at the step that `progress` says (C8.18)."""
    shape = shape_claude_ask if isinstance(asked, claudenative.Asked) else \
        shape_codex_ask if isinstance(asked, CodexAsked) else \
        shape_codex_approval if isinstance(asked, CodexApproval) else \
        shape_limit_menu if isinstance(asked, claudenative.LimitAsked) else \
        shape_warden_hold if isinstance(asked, WardenHeld) else \
        shape_warden_dialog if isinstance(asked, WardenAsked) else \
        shape_select_dialog if isinstance(asked, SelectAsked) else \
        shape_suggested if isinstance(asked, Suggested) else \
        shape_goal_draft if isinstance(asked, GoalAsked) else \
        shape_quest if isinstance(asked, QuestAsked) else \
        shape_tasks if isinstance(asked, TasksAsked) else \
        shape_review if isinstance(asked, ReviewAsked) else shape_pi_ask
    if shape in (shape_claude_ask, shape_pi_ask):  # the two whose call may be a form's, at a step
        return shape(session, asked, positron_hosts=positron_hosts, first_seen=first_seen, progress=progress)
    return shape(session, asked, positron_hosts=positron_hosts, first_seen=first_seen)


shaped = _shaped  # for the executor, which shapes a form anew at the step that its answer left it at


def _shown(reading: Reading) -> Reading:
    """`reading` as an item is made of it: pending with the request that stands while a turn which began by itself runs
    (`Reading.standing`; CC-274), so that he has its buttons then too, since such a turn follows most requests at once
    and may run for an hour; any other as it is. For the item alone: a card of that session's is no copy of it."""
    if reading.state != "none" or reading.standing is None or reading.opening is not None:
        return reading
    return replace(reading, state="pending", asked=reading.standing, stood=True)


def _cards(items: list[dict]) -> dict[str, list[dict]]:
    """The open router cards among `items`, the open items, by their session."""
    found: dict[str, list[dict]] = {}
    for item in items:
        if item["id"].startswith("qna:"):
            found.setdefault(item["asker"]["session_id"], []).append(item)
    return found


def _answers(item: dict) -> bool:
    """Whether a tap can answer `item` as it is shaped: no mark keeps it for the terminal, and an option is
    enabled; or, for a call's own item, its Reply is, so that words of John's own answer it, typed by the gateway
    itself (C8.19; a question with no options has no other way, CC-166)."""
    reply = item.get("escapes", {}).get("reply") or {}
    # A box seen at its editor of a typed answer (CC-168) is a call that the inbox answers still: where its box
    # stands is the screen's word of a moment, and never changes which of a call's item and a card is the row
    return item["marks"]["needs_pane"] is None and (
        bool(item.get("direct")) or any(option["enabled"] or option["disabled_reason"] in (EDITOR_OPEN, EDITOR_HOLDS)
            for option in item["options"] or ())
        or (reply.get("enabled") is True and reply.get("via") == NATIVE_TEXT))


def _card_is_row(native: dict, cards: list[dict], *, standing: bool = True) -> bool:
    """Whether, of `native`, a call's own item as it is shaped or stored, and `cards`, the open router cards of its
    session, the card is the one row of the box (the module's "One row, not two"): never with no card; always while
    a card's answer is on its way, or its outcome unsettled, its state other than `open`; and else only where a
    card can be answered and the call's item cannot, whichever tool's the session is. But where the call's item
    does not stand yet, `standing` false, a card that is in the stream and that a tap answers was shown first, and
    keeps the row whatever the call's item could do: no row is shown and then replaced by another that does no
    more (J91)."""
    if not cards or broker_owned(native):
        return False
    if any(card["state"] != "open" for card in cards):
        return True
    if not standing and any(_answers(card) and card["stream"] is not None for card in cards):
        return True
    return not _answers(native) and any(_answers(card) for card in cards)


def _stood_at(call: dict, at: float) -> bool:
    """Whether `call`, a call's own item as the store holds it, stood at `at` or closed only after it, and spoke
    for its box: it stands still, in the stream, in any state, or out of it with John's answer on its way or kept
    (`_ON_ITS_WAY`); or it closed, its reason stamped at or after `at`. But never one that closed `superseded`:
    it gave way to a card that was the row of its box, and says nothing of whose box a card's is."""
    if call["stream"] is not None or call["state"] in _ON_ITS_WAY:
        return True
    reason = call["reason"]
    return reason is not None and reason["code"] != "superseded" and parse_ts(reason["at"]) >= at


def _merged(stored: dict | None, item: dict) -> dict:
    """`item` as it is stored over `stored` (`engine.merge`): what the call says, and the lifecycle's own kept."""
    from agent_inbox.engine import merge  # the engine's module, which mixes this one in
    return merge(stored, item)


class NativeAsks:
    """Registration and withdrawal of the Pi sessions' `ask_user` items, mixed into the engine as its private
    methods. They use the engine's context, its `_store` and its `_close`."""

    def _native_begin(self) -> None:
        self._native: dict[str, tuple[Reading, float]] = {}  # this tick's readings, by session id
        self._unread: dict[str, float] = {}  # the remotes the reader's command is failing for, and since when
        self._pane_gone: frozenset[str] = frozenset()  # the sessions whose pane the reader proved gone, this tick
        # By session id, while its box has had a router card: None while the card stands, then the time of the
        # tick that first saw it gone.
        self._card_gone_at: dict[str, float | None] = {}
        self._last_call: dict[str, str] = {}  # by session id: the item's id of the call it last showed pending
        self._ended: frozenset[str] | None = None  # the store's ENDED, once read
        # By session id: the keys of the scanner's prose pages that were a pending call's box, for as long as the
        # passes go on listing them (`_calls_page`).
        self._boxes_paged: dict[str, set[str]] = {}
        # Settled before it is shown (J91): when each new card (by its row's id) and each new page (by its item's
        # id) was first seen while no reading newer than it had come, and when each new call that no tap answers
        # (by its item's id) was first read.
        self._waiting_since: dict[str, float] = {}
        self._shaped_calls: dict[str, dict] | None = None  # this tick's pending calls' items, once shaped

    def _read_native(self) -> None:
        """Take the reader's readings as they stand, for this tick, before anything is registered, so that the
        cards and the calls' items are judged by one reading; none where the context has no reader, or where it
        fails. And with them the remotes that its command is failing for, each with when that began
        (`PiNative.failing`)."""
        reader = self.ctx.pinative
        self._shaped_calls = None
        try:
            self._native = {} if reader is None else reader.readings()
        except Exception as error:
            log_event("piasks.readings_failed", error=type(error).__name__.lower())
            self._native = {}
        try:
            self._unread = {} if reader is None else reader.failing()
        except Exception as error:
            log_event("piasks.readings_failed", error=type(error).__name__.lower())
            self._unread = {}
        try:  # the sessions whose pane the reader proved gone (`PiNative.ended`); a reader that says none has none
            said = getattr(reader, "ended", None)
            self._pane_gone = frozenset(said()) if callable(said) else frozenset()
        except Exception as error:
            log_event("piasks.readings_failed", error=type(error).__name__.lower())
            self._pane_gone = frozenset()

    def _tell_menus(self, snap: Snapshot) -> None:
        """Tell the reader which Claude sessions the router holds an open card of a menu for, as this tick's
        snapshot read its store: by session id, the newest such row's id and when the router made it
        (`PiNative.menus`). The reader looks at the pane of such a session while its transcript reads `none`,
        for the dialog of a question whose line Claude Code has not written yet (`readers.menuscreen`; CC-178).
        It is told of the router's row, not of the card's item: an item waits to be settled before it is
        stored (J91), and the look is what would settle it. A reader that takes no such word is told nothing,
        and neither is any at a tick that could not read the router's store: what it was last told stands."""
        from agent_inbox.withdrawal import OPEN_ROWS  # which imports this module
        told = getattr(self.ctx.pinative, "menus", None)
        if not callable(told) or snap.router_rows is None:
            return
        cards: dict[str, tuple[str, float]] = {}
        for row in snap.router_rows:
            session_id = row.identity.get("session")
            session = snap.sessions.get(session_id) if isinstance(session_id, str) else None
            if row.status not in OPEN_ROWS or session is None or session.tool != "claude" \
                    or classify(row.snapshot)[0] != "menu":
                continue
            if session.id not in cards or row.created > cards[session.id][1]:
                cards[session.id] = (row.id, row.created)
        told(cards)

    def _is_read(self, session: Session | None) -> bool:
        """Whether `session` is one whose own record the gateway's reader reads: a Pi or a Claude session of any
        host, and a Codex session of this host where the reader has what reads one (`readers.codexnative`,
        C8.27). Not a session that the catalog does not list, nor any where the gateway has no reader."""
        reader = self.ctx.pinative
        if reader is None or session is None:
            return False
        return session.tool in _READ_TOOLS or (
            session.tool == "codex" and session.host == HERA and getattr(reader, "codex", None) is not None)

    def _awaits_reading(self, key: str, since: float, session: Session | None, now: float) -> bool:
        """Whether something new of `session`'s that the scanner or the router saw at `since`, a card or a page,
        named `key`, is still to wait before it is stored at all (the module's "Settled before it is shown"):
        its session is one that the reader reads, no reading of it that proves anything is newer than `since`,
        and its bound from this gateway's first sight of it has not passed. A session that no reader reads, one
        that the catalog does not list, one whose record the reader does not find at all (`_NO_RECORD`), as a
        fixture session's of the development fleet, and a gateway with no reader wait for nothing. Nor does a
        session of a host that the reader has failed to read for UNREAD_AFTER_S, Health's `pi-unread-<host>`
        state: no reading of it is coming, so nothing will claim its box, and its card is shown at first sight."""
        if not self._is_read(session):
            self._waiting_since.pop(key, None)
            return False
        unread = self._unread.get(session.host)
        if unread is not None and now - unread >= UNREAD_AFTER_S:
            self._waiting_since.pop(key, None)
            return False
        reading, at = self._native.get(session.id, (None, 0.0))
        if reading is not None and reading.state == "unknown" and reading.cause in _NO_RECORD:
            self._waiting_since.pop(key, None)
            return False  # the reader finds no record of this session: no call's item will ever claim its box
        first = self._waiting_since.setdefault(key, now)
        bound = SETTLE_LOCAL_S if session.remote is None else SETTLE_REMOTE_S
        if (reading is not None and reading.state != "unknown" and at > since) or now - first >= bound:
            self._waiting_since.pop(key, None)
            return False
        return True

    def _settled_since(self, session: Session | None, since: float) -> bool:
        """Whether a reading of `session` that proves something is newer than `since`."""
        reading, at = (None, 0.0) if session is None else self._native.get(session.id, (None, 0.0))
        return reading is not None and reading.state != "unknown" and at > since

    def _calls_shaped(self, snap: Snapshot) -> dict[str, dict]:
        """This tick's pending calls' items as they are shaped, by session id, and those of the requests that stand
        while a turn runs (`_shown`), for the sessions that the catalog lists; made once a tick, by whoever asks first,
        a card's registration or the calls' own."""
        if self._shaped_calls is not None:
            return self._shaped_calls
        shaped: dict[str, dict] = {}
        forms = None  # where each form stands (C8.18), read once, and only where a call is pending
        for session_id, (reading, _) in self._native.items():
            session, reading = snap.sessions.get(session_id), _shown(reading)
            if session is None or reading.state != "pending" or self._suggestion(session_id, reading) in (INERT, LATER):
                continue
            try:
                forms = read_forms(self.ctx.db) if forms is None else forms
                shaped[session_id] = _shaped(session, reading.asked, positron_hosts=self.ctx.cfg.positron_hosts,
                                             first_seen=snap.now,
                                             progress=forms.get(native_id(session_id, reading.asked.call_id)))
            except Exception as error:
                log_event("shape.failed", item=f"pi-ask:{session_id}", error=type(error).__name__.lower())
        self._shaped_calls = shaped
        return shaped

    def _call_claims(self, card: dict, session: Session | None, since: float, snap: Snapshot) -> bool:
        """Whether the box of `card`, a new card that the router made at `since`, is a call's whose own item is
        the row: a reading of its session newer than the card shows a call pending, and that call's item, as it
        is shaped now, is the row before the card (`_card_is_row`). Such a card is stored closed, `superseded`,
        and is never in the stream, though the call's item is stored only later in the same tick (J91)."""
        if session is None or not self._settled_since(session, since) or self._pending(session.id) is None:
            return False  # (nor where a turn runs: the card is a dialog of that turn's; CC-274)
        native = self._calls_shaped(snap).get(session.id)
        return native is not None and not _card_is_row(native, [card])

    def _unclaimed(self, session: Session | None, since: float, snap: Snapshot) -> str:
        """Why no call's own item claims the box of a new router card of `session`, which the router made at `since`
        and which is stored as an item of its own, in the stream: a code of CARD_WHY, read from this tick's reading
        of its session as `_row_before` and `_call_claims` read it. For the log's line of such a card
        (`card.unclaimed`, with the item's id and this code and nothing else; the coordinator's ruling of
        2026-12-04): a card is often a question that John can meet only at the terminal, and nothing said
        whether its session had no call, or had one that the reader did not read in time."""
        if not self._is_read(session):
            return "not_read"
        reading, at = self._native.get(session.id, (None, 0.0))
        if reading is None:
            return "no_reading"
        if reading.state == "unknown":
            if reading.cause is None:
                return "unknown"
            return "unknown." + reading.cause if _CAUSE.fullmatch(str(reading.cause)) else "unknown.other"
        if reading.state != "pending":
            return "none" if at > since else "none_old"
        if at <= since:
            return "pending_old"
        if self._pending(session.id) is None:
            return "pending_over"
        if self._calls_shaped(snap).get(session.id) is None:
            return "pending_unshaped"
        return "pending_card_is_row"

    def _stands(self, item_id: str) -> bool:
        """Whether the call's item `item_id` stands: in the stream, or with John's answer on its way."""
        stored = get_item(self.ctx.db, item_id)
        return stored is not None and ((stored["stream"] is not None and stored["state"] == "open")
                                       or stored["state"] in _ON_ITS_WAY)

    def _awaits_pass(self, item_id: str, snap: Snapshot) -> bool:
        """Whether a new call's item that no tap answers is still to wait before it is stored: a card that a tap
        does answer may yet take its box, which only the scanner's next pass can say, so it waits for a pass
        begun after the call was first read, and no longer than SETTLE_PASS_S. Where no approved router copy
        answers a card at all (`copycaps`, R1), none can, and it waits for nothing."""
        if not self._caps.r1:
            return False  # no approved copy answers a card: none can take the box from the call's item
        first = self._waiting_since.setdefault("call:" + item_id, snap.now)
        passed = None if snap.state is None else snap.state.pass_result
        if (passed is not None and passed.started_at > first) or snap.now - first >= SETTLE_PASS_S:
            return False
        return True

    def _pending(self, session_id: object) -> tuple[str, float] | None:
        """The id of the item of the call that this tick's reading shows pending for the session, and the time of
        that reading; None for any other reading, for none, and for a call that is over though its file still
        shows it (`_over`)."""
        reading, at = self._native.get(session_id, (None, 0.0))
        if reading is None or reading.state != "pending" \
                or self._suggestion(session_id, reading) in (INERT, ACTED, LATER):
            return None
        item_id = native_id(session_id, reading.asked.call_id)
        return None if self._over(item_id) else (item_id, at)

    def _suggestion(self, session_id: object, reading: Reading) -> str | None:
        """What a reading that shows the replies of the session's newest message (`suggested.Suggested`; CC-234)
        makes. INERT, no poll at all: where a question that the agent declared (`ask:`) stands, in the stream or
        with his answer on its way, or closed after the message was written, having taken its place; where the
        message's one reply is `/goal-resume` and the session's goal, as the reader keeps it, is neither paused nor
        blocked; where its session was seen halted since (`_over`), as any call's; and where the store holds no item
        of it and the message was older than FRESH_S when it was first seen, its chat staying as it is. ACTED where
        its item was closed by his act, answered (Stay blocked among his answers) or marked read (Not a question
        among those): the message's ask is over, no poll comes back for it, Mark read's return neither
        (`_native_held`), and no chat row (`_acted_on`). LATER where a message that asks for `/goal-resume` alone comes
        while the gateway is about to send that by itself, after his reply or his own (`executors.goalresume`; CC-244):
        no poll and no chat row while that is so, and its poll once it has failed; and where one comes that asks for the
        words which he has just had sent from a box (`goalresume.say`; CC-274). STANDS otherwise. None for any
        other reading. A newer message makes its own."""
        if not isinstance(reading.asked, Suggested):
            return None
        item_id, reader = native_id(session_id, reading.asked.call_id), self.ctx.pinative
        resume_only = reading.asked.replies == (RESUME,)
        goal = reader.goals().get(session_id) if resume_only and hasattr(reader, "goals") else None
        stored = get_item(self.ctx.db, item_id)
        if stored is not None and stored["stream"] is None and stored["state"] in ("answered", "marked_read"):
            return ACTED  # first of all: it holds though the session was halted since
        if self._over(item_id) or (resume_only and getattr(goal, "state", None) not in RESUMABLE):
            return INERT
        if stored is None:
            from agent_inbox.executors import goalresume  # which builds on this module
            if goalresume.on_its_way(self.ctx.db, session_id) if resume_only \
                    else goalresume.saying(self.ctx.db, session_id) in reading.asked.replies:
                return LATER
        db, now, asked = self.ctx.db, self.ctx.clock.now(), reading.asked.asked_at
        if db.execute("SELECT 1 FROM items WHERE session_id = ? AND id >= 'ask:' AND id < 'ask;' AND (stream IS NOT "
                      "NULL OR state IN (SELECT value FROM json_each(?)) OR closed_at >= ?) LIMIT 1",
                      (session_id, json.dumps(IN_FLIGHT_STATES), now if asked is None else asked)).fetchone():
            return INERT
        return INERT if stored is None and asked is not None and now - asked > FRESH_S else STANDS

    def _acted_on(self, session_id: object) -> bool:
        """Whether this tick's reading of the session shows a message whose poll he acted on, or is not to see yet
        (`_suggestion`, ACTED and LATER):
        its chat stays out of the stream while that message is the session's newest
        (`currency.Currency._under_question`), and not where a later one of the agent's says something else."""
        reading, _ = self._native.get(session_id, (None, 0.0))
        return reading is not None and reading.state == "pending" and not reading.stood \
            and self._suggestion(session_id, reading) in (ACTED, LATER)

    def _review_forms(self, session_id: str, item: dict) -> list[dict]:
        """Every item that the store holds of the task list's review that `item`, a call's own item as it is
        shaped, is a form of: the whole review's and each page's of the same call of the same session, `item`'s
        own among them (the module's "One call, one form"). None for an item that is no such form."""
        asked_id = item["native"]["tool_use_id"]
        if not isinstance(asked_id, str) or not asked_id.startswith((TASKS_CALL, PAGE_CALL)):
            return []
        call = call_of(asked_id)
        rows = self.ctx.db.execute("SELECT data FROM items WHERE session_id = ? AND id >= 'page:' AND id < 'page;'",
                                   (session_id,)).fetchall()
        found = []
        for row in rows:
            one = json.loads(row["data"])
            other = one["native"].get("tool_use_id")
            if isinstance(other, str) and other.startswith((TASKS_CALL, PAGE_CALL)) and call_of(other) == call:
                found.append(one)
        return found

    @staticmethod
    def _form_waits(forms: list[dict], read_at: float) -> str | None:
        """Why a form of a task list's review that is not stored, or is closed, is not to be made, or brought
        back, of a reading read at `read_at`, `forms` being every stored item of that review (`_review_forms`);
        None where it may be. `in_hand`: John's answer to a form is held or being sent. `read_before`: an
        answer to a form, this one or another, had its receipt after the reading was read: the answer of a
        device, whose receipt the executor stamps as it settles, and not rule 13's close, which has none."""
        if any(one["state"] in _IN_HAND for one in forms):
            return "in_hand"
        for one in forms:
            receipt = (one["answer"] or {}).get("receipt")
            if isinstance(receipt, dict) and receipt.get("at") is not None and read_at < parse_ts(receipt["at"]):
                return "read_before"
        return None

    def _warden_holds(self, session_id: object) -> bool:
        """Whether this tick's reading of the session shows a call that pi-warden held waiting on the user
        (`readers.wardenheld`), or the replies that its newest message suggests, unless that message makes no poll
        (`_suggestion`; CC-234): a question with no box, which the agent asked in its own words, so that the
        session's chat holds the same question whatever brought its newest message there
        (`currency.Currency._under_question`)."""
        reading, _ = self._native.get(session_id, (None, 0.0))
        if reading is None or reading.state != "pending" or reading.stood:
            return False  # (nor where the session's newest words are not the question's; CC-274)
        return (isinstance(reading.asked, WardenHeld)
                or self._suggestion(session_id, reading) in (ACTED, LATER, STANDS))

    def _over(self, item_id: str) -> bool:
        """Whether the call of the item `item_id` is over because its session was seen halted (the module's "A
        call that can have no result")."""
        if self._ended is None:
            try:
                kept = json.loads(meta_get(self.ctx.db, ENDED) or "[]")
            except ValueError:
                kept = []
            self._ended = frozenset(one for one in kept if isinstance(one, str)) if isinstance(kept, list) \
                else frozenset()
        return item_id in self._ended

    def _note_halted(self, snap: Snapshot) -> None:
        """Each call of a session that this tick's listing shows halted is over: the call that the session last
        showed pending, whether it had an item or a card for its row, and every item of a call of that session
        that the store holds. Written only when one is new, the newest ENDED_MOST kept."""
        stopped = [session_id for session_id, session in snap.sessions.items() if halted(session)]
        if not stopped:
            return
        found = [self._last_call[session_id] for session_id in stopped if session_id in self._last_call]
        rows = self.ctx.db.execute(
            "SELECT id FROM items WHERE session_id IN (SELECT value FROM json_each(?)) AND id >= 'page:' AND "
            "id < 'page;' AND json_extract(data, '$.native.tool_use_id') IS NOT NULL ORDER BY seq",
            (json.dumps(stopped),)).fetchall()
        new = [item_id for item_id in dict.fromkeys([*found, *(row["id"] for row in rows)]) if not self._over(item_id)]
        if not new:
            return
        try:
            kept = json.loads(meta_get(self.ctx.db, ENDED) or "[]")
        except ValueError:
            kept = []
        kept = [*(one for one in kept if isinstance(one, str)), *new][-ENDED_MOST:] if isinstance(kept, list) else new
        with txn(self.ctx.db):
            meta_set(self.ctx.db, ENDED, json.dumps(kept, separators=(",", ":")))
        self._ended = frozenset(kept)

    def _register_native(self, snap: Snapshot) -> None:
        """The item of each pending call of a session that the catalog lists, where it is the row of its box and no
        card is (the module's "One row, not two"), each session in a guard of its own; and what gives way to a
        call's item that stands, in the stream or with John's answer on its way, closed `superseded`: the scanner's
        question pages of its session, and the session's open cards, those that stood before it; a card that the
        router raises while it stands is refused at its registration (`_row_before`). An item stored already takes
        what the call now says; one that closed `superseded`, or `Answered at the terminal` on a read that this one
        contradicts, comes back, in the stream with its own escapes (`_BACK_FROM`); and so does one whose answer
        was not delivered and whose tries have ended, `undelivered`, with that answer's receipt on it (CC-167; the
        module's "A question whose answer was not delivered comes back"); one closed for any other reason,
        or marked read, stays as it is."""
        self._note_halted(snap)
        for session_id, (reading, _) in self._native.items():
            if reading.state == "pending":
                self._last_call[session_id] = native_id(session_id, reading.asked.call_id)
        items = open_items(self.ctx.db)
        cards = _cards(items)
        shaped = self._calls_shaped(snap)
        pending_now = {"call:" + item["id"] for item in shaped.values()}
        for key in [key for key in self._waiting_since if key.startswith("call:") and key not in pending_now]:
            del self._waiting_since[key]  # a call that is pending no more, and was never shown
        # The sessions whose box has a card for its row: those with a card and no call's item to stand before it.
        carded = {session_id for session_id, own in cards.items()
                  if session_id not in shaped
                  or _card_is_row(shaped[session_id], own, standing=self._stands(shaped[session_id]["id"]))}
        for session_id in carded:
            self._card_gone_at[session_id] = None
        for session_id in [session_id for session_id in self._card_gone_at if session_id not in carded]:
            if self._pending(session_id) is None or session_id in cards:
                del self._card_gone_at[session_id]  # nothing left to tell apart, or the call's item is the row now
            elif self._card_gone_at[session_id] is None:
                self._card_gone_at[session_id] = snap.now
        standing = set()  # (not one whose turn runs: a card or a page of it is another question; `_shown`)
        for session_id, item in shaped.items():
            try:
                if session_id in carded:
                    continue
                gone_at = self._card_gone_at.get(session_id)
                if gone_at is not None and self._native[session_id][1] < gone_at:
                    continue  # read before the card was seen gone: it may be the box that the card's answer closed
                if self._over(item["id"]):
                    continue  # its session was seen halted since: the box is gone, whatever the file shows
                stored = get_item(self.ctx.db, item["id"])
                if stored is None or (stored["stream"] is None and stored["state"] not in _ON_ITS_WAY):
                    # To be made, or brought back: not while another form of its review is in hand, nor of a
                    # reading older than an answer to that review (the module's "One call, one form")
                    waits = self._form_waits(self._review_forms(session_id, item), self._native[session_id][1])
                    if waits == "in_hand":
                        standing.add(session_id)  # the box's row is the form that his answer is on its way to
                    if waits is not None:
                        continue
                if stored is None and not _answers(item) and self._awaits_pass(item["id"], snap):
                    continue  # a card that a tap answers may yet take its box: not shown before that is known (J91)
                self._waiting_since.pop("call:" + item["id"], None)
                if stored is not None and stored["stream"] is None:
                    if stored["state"] == "undelivered":
                        # Its answer's tries ended and the record still holds its call pending: the question is
                        # John's to answer again, with the line of the answer that was not delivered (CC-167)
                        back = reopen(_merged(stored, item), returned=stored["marks"]["returned"])
                        written = self._store({**back, "escapes": copy.deepcopy(item["escapes"])}, stored, snap.now)
                        redelivery.returned(self.ctx, written, snap.now)
                        standing.add(session_id)
                        continue
                    if stored["state"] in _ON_ITS_WAY:
                        standing.add(session_id)  # John's answer to it is on its way: it is still the box's row
                        continue
                    if stored["state"] != "resolved_elsewhere" or stored["reason"]["code"] not in _BACK_FROM:
                        continue
                    if self._native[session_id][1] < parse_ts(stored["reason"]["at"]):
                        continue  # read before that close: it may show the box that has since been answered (CC-237)
                    back = reopen(_merged(stored, item))
                    self._store({**back, "escapes": copy.deepcopy(item["escapes"])}, stored, snap.now)
                else:
                    self._store(_merged(stored, item), stored, snap.now)
                standing.add(session_id)
            except Exception as error:
                log_event("shape.failed", item=f"pi-ask:{session_id}", error=type(error).__name__.lower())
        standing = {session_id for session_id in standing if self._native[session_id][0].state == "pending"}
        for item in items:
            try:
                if (item["stream"] is None or item["state"] != "open"
                        or item["asker"]["session_id"] not in standing):
                    continue
                if item["id"].startswith("qna:") or (
                        item["id"].startswith("page:") and not is_native(item)
                        and item["native"].get("kind") == "question"):
                    self._close(item, "resolved_elsewhere", "superseded", snap.now, None)
            except Exception as error:
                log_event("shape.failed", item=item["id"], error=type(error).__name__.lower())

    def _calls_page(self, session_id: str, key: str) -> bool:
        """Whether the prose question that the scanner pages for the session `session_id` under the page key `key`
        is the box of a call of its own: this tick's reading shows a call of the session pending (`_pending`),
        or the page was such a box's at an earlier pass and the passes have listed it ever since
        (`_pages_listed`), as a pass begun before the call was answered still does. While a session is stopped
        inside its call it shows that one box, so the page is the scanner's reading of it: it is folded into no
        chat and makes no `page:` item (`Engine._register_pages`), whether the call's item or a card is the row,
        and whether or not John has marked it read."""
        if self._pending(session_id) is not None:
            self._boxes_paged.setdefault(session_id, set()).add(key)
            return True
        return key in self._boxes_paged.get(session_id, ())

    def _pages_listed(self, listed: set[tuple[str, str]]) -> None:
        """Forget each page that was a call's box (`_calls_page`) and that the pass just registered no longer
        lists, `listed` being its pages as session and key: the question has left the pane, and the same words
        paged again are a new asking."""
        kept = {session_id: {key for key in keys if (session_id, key) in listed}
                for session_id, keys in self._boxes_paged.items()}
        self._boxes_paged = {session_id: keys for session_id, keys in kept.items() if keys}

    def _row_before(self, card: dict) -> bool:
        """Whether a call's own item of `card`'s session stands, in the stream or with John's answer on its way,
        this tick's reading of the session shows that same call pending, and the item is the row of the box
        before `card`, a router card as it is shaped (`_card_is_row`): such a card is stored closed at its
        registration, `superseded`, and is never in the stream (`Engine._register_card`). While the reader proves
        nothing of the session, and in the tick where an answered call's item is not yet withdrawn, the stored
        item alone refuses no card: it is registered as any card is."""
        session_id = card["asker"]["session_id"]
        pending = self._pending(session_id)
        return pending is not None and any(
            is_native(item) and item["id"] == pending[0] and item["asker"]["session_id"] == session_id
            and ((item["stream"] is not None and item["state"] == "open") or item["state"] in _ON_ITS_WAY)
            and not _card_is_row(item, [card]) for item in open_items(self.ctx.db))

    def _copy_of_call(self, card: dict, made: float) -> bool:
        """Whether `card`, a new router card as it is shaped, whose row the router made at `made`, is the late
        copy of a call's box whose own item the store holds: an item of the card's session stood when the row was
        made, begun at or before `made` and either standing still, in the stream or with John's answer on its way
        or kept, or closed at or after `made`; it shows as many options as the card and the same question's index;
        and it, not the card, is the row of the box (`_card_is_row`). Such a card is stored closed at its
        registration, `superseded`, and is never in the stream (`Engine._register_card`), whether the call is
        pending still or was answered since.

        That last is what `_row_before` and `_call_claims` cannot say, since each asks for a reading that shows
        the call pending now: a card that waited out its bound for a transcript join that no copy gives, as every
        Claude menu's does with none approved, came to be judged after John had answered the call, was claimed by
        nothing, and was shown: an answered question back to be answered again (John's J90; the coordinator's
        ruling of 2026-12-02). The stored item stays after its call is answered, and says whose box the row was.

        A card that differs from the call's item in any of these is a new question and is shown as before: a row
        made after the item closed, another count of options, another question's index, or a box whose row the
        card is. A card that no join has placed in a form names the index 0, so of a form's steps only the one
        that the item shows at that index is taken for its copy."""
        session_id = card["asker"]["session_id"]
        if session_id is None:
            return False
        rows = self.ctx.db.execute("SELECT data FROM items WHERE session_id = ? AND id >= 'page:' AND id < 'page;'",
                                   (session_id,)).fetchall()
        for row in rows:
            call = json.loads(row["data"])
            if not is_native(call) or parse_ts(call["since"]) > made or not _stood_at(call, made):
                continue
            # A broker owns the session's sole dialog throughout this interval. Its choices are the signed
            # spec's, which its item carries as options too where one tap answers it (CC-222): no count is asked.
            if broker_owned(call):
                return True
            if len(call["options"] or ()) != len(card["options"] or ()):
                continue
            if (call["native"].get("question_index") or 0) != (card["native"].get("question_index") or 0):
                continue
            if not _card_is_row(call, [card]):
                log_event("piasks.card_is_copy", card=card["id"], call=call["id"], state=call["state"])
                return True
        return False

    def _native_evidence(self, snap: Snapshot) -> None:
        """Rule 13: each call's item that is `open` in the stream, or whose answer is kept for another try or
        was not delivered (`delivering`, `undelivered`; C8.21), closed `Answered at the terminal`, with the pane as
        its winner, once this tick's reading of its session shows its call pending no more, or `Session moved on`, with
        none, for what is answered by a message of the user's where the record shows that nobody answered; closed
        `superseded` while its call is pending and a router card is the row of its session's box (`_card_is_row`), or
        another box of the session's own stands before the request that it is (`Reading.standing`); and closed
        `Session ended`, whatever
        the reading, once its session was seen halted (`_note_halted`). A reading of `unknown`, and none, say
        nothing else. Each item is judged in a guard of its own."""
        from agent_inbox.withdrawal import pane_winner  # the engine's other mixin's module, which imports this one
        items = open_items(self.ctx.db)
        cards = _cards(items)
        for item in items:
            try:
                if not is_native(item) or not ((item["state"] == "open" and item["stream"] is not None)
                                               or item["state"] in _KEPT):
                    continue
                session_id = item["asker"]["session_id"]
                if self._over(item["id"]):  # the process that held the box ended (`_note_halted`)
                    self._close(item, "resolved_elsewhere", "session_ended", snap.now, None)
                    continue
                if self._ended_with_its_pane(session_id, item, snap):
                    self._close(item, "resolved_elsewhere", "session_ended", snap.now, None)
                    continue
                reading, _ = self._native.get(session_id, (None, 0.0))
                if reading is None or reading.state == "unknown":
                    continue
                if reading.state != "pending" or native_id(session_id, reading.asked.call_id) != item["id"]:
                    if reading.standing is not None \
                            and native_id(session_id, reading.standing.call_id) == item["id"]:
                        if reading.state == "pending":  # a box of the session's own stands before it
                            self._close(item, "resolved_elsewhere", "superseded", snap.now, None)
                        continue  # a turn that began by itself runs, and answers nothing (CC-274)
                    if (is_hold(item) or is_suggested(item)) and reading.went_on_from(parse_ts(item["since"])):
                        # nobody answered it (CC-256)
                        self._close(item, "resolved_elsewhere", "moved_on", snap.now, None)
                        continue
                    self._close(item, "resolved_elsewhere", "answered_in_pane", snap.now,
                                pane_winner(snap.now))
                elif self._suggestion(session_id, reading) == INERT:  # a question that the agent declared stands
                    self._close(item, "resolved_elsewhere", "superseded", snap.now, None)
                elif _card_is_row(item, cards.get(session_id, [])):
                    self._close(item, "resolved_elsewhere", "superseded", snap.now, None)
            except Exception as error:
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())

    def _ended_with_its_pane(self, session_id: object, item: dict, snap: Snapshot) -> bool:
        """Whether the session of `item`, a call's own item, ended and took its box with it, by two proofs that
        agree (C1.8's rule 9): this tick's listing of its host was got and lacks the session, or shows it
        archived; and the reader, asked that host's tmux server, found no pane of it (`PiNative.ended`). Then the
        item leaves at once, `Session ended`, and waits out no two minutes, which are for a listing that drops a
        live session's row: no question can be open in a pane that is gone. It comes back as any item that left
        with its session does, when the session is listed again with its call pending."""
        if session_id not in self._pane_gone:
            return False
        session = snap.sessions.get(session_id)
        if session is not None and not session.archived:
            return False
        host = snap.hosts.get(item["asker"]["host"] if session is None else session.host)
        return host is not None and host.reachable  # its last listing was got

    def _native_held(self, item: dict) -> bool | None:
        """Whether the call of `item`, a call's item out of the stream, is still pending by this tick's reading of
        its session; None while that reading proves nothing, or there is none; and never for a call that is over
        (`_over`), nor for the poll of a message's suggested replies (`_suggestion`)."""
        if self._over(item["id"]) or is_suggested(item):  # his act on a message's poll ended its ask (CC-234)
            return False
        session_id = item["asker"]["session_id"]
        reading, _ = self._native.get(session_id, (None, 0.0))
        if reading is None or reading.state == "unknown":
            return None
        reading = _shown(reading)
        return reading.state == "pending" and native_id(session_id, reading.asked.call_id) == item["id"]
