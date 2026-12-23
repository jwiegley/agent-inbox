"""The item's lifecycle (design §4.7, §5.1, §5.3, §9.8; contracts C1.4, C1.5 and C2.6): the run of the unread stream
that an item's state puts it in, a change of state with its reason, the return to the stream, Mark read, the counts
that sync and the event stream serve, and the number that a paired page's title and its tab's icon carry, as the
store's items give it (`inbox_badge`; CC-220), which the gateway's indicator follows and each push carries as its
`badge` (CC-224).

The gateway decides the stream (C1.1, CC-8), and these are its rules. No function here changes its argument: each
returns a copy, for the engine and the writes to store. Nothing here assumes that an item which left the stream stays
out of it: `reopen` brings any item back, and the store clears its `closed_at` when it does.
"""
import copy
from collections.abc import Iterable

from agent_inbox.clock import ts
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape.escapes import closed_escapes, reopened_escapes
from agent_inbox.shape.pages import LOCAL_ONLY
from agent_inbox.vocab import (CHAT_UNDER_QUESTION, POSITRON_REASONS, REASONS, TYPED_ANSWER, line,
                               positron_line)

# C1.4's states, and the three that keep an item in its run of the unread stream. `refused` stays in its run only
# while its question is open (`stream_of`).
_STATES = frozenset({"open", "held", "sending", "answered", "awaiting_confirmation", "uncertain", "refused",
                     "not_applied", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "marked_read",
                     "done_for_now", "cleared", "delivering", "undelivered"})
RUN_STATES = frozenset({"open", "uncertain", "not_applied"})
# The states in which an item keeps the escapes it has (C1.2): in its run, its question open, or with an answer in
# flight. `close` gives an item in any other state the escapes of a closed item (`escapes.closed_escapes`).
ESCAPES_KEPT = frozenset({"open", "refused", "uncertain", "held", "sending", "awaiting_confirmation", "delivering",
                          "undelivered"})

# §4.7: a question or a prose chat that John marks read comes back to the stream once; a notice never does. A prose
# chat comes back 4 hours on, the stewards' own re-page rhythm. A question, an item of kind `poll` or `yesno`, one
# that lists no option among them, comes back 30 minutes on (John's J241 of 2026-12-17; CC-205): "so an accidental
# Mark read can't hide a live question for long".
MARK_READ_RETURN_S = 14400
QUESTION_RETURN_S = 1800
_QUESTIONS = ("poll", "yesno")

# C2.6: the group of the Inbox page that a row of each kind counts in; a row of any other kind counts as a notice.
_GROUPS = {"poll": "questions", "yesno": "questions", "chat": "chats"}

# John's word of 2026-12-03: "Just omit all conductor and steward messages altogether." What a conductor or a steward
# asks or says is no row of the Inbox, and nothing counts it or notifies of it (`said`): it is read on that
# steward's or conductor's own screen in the Fleet, and in the history. The sources that are theirs by the source
# alone: a steward's question. C1.3's `conductor` is not one: it is the wire's name for the gateway's direct route,
# which every chat that no discussion made has, an ordinary session's and its prose question's among them (CC-9); a
# conductor's own chat, and a steward's, is told by its asker.
SAID_SOURCES = ("steward",)
# `said` as SQL, over a row of the table `items`, for the queries that read the stream without parsing each item.
SAID_SQL = ("(items.source IN (" + ", ".join(f"'{source}'" for source in SAID_SOURCES) + ") "
            "OR json_extract(items.data, '$.asker.conductor') IS NOT NULL "
            "OR json_extract(items.data, '$.asker.steward') IS NOT NULL)")

# J272 (CC-248): an item of a session that he flagged, in the stream, which the store stamps (`store.put_item`), as
# SQL over a row of the table `items`; and what is no row of the Inbox for either cause (`unlisted`).
FLAGGED_SQL = "json_extract(items.data, '$.asker.flagged') IS NOT NULL"
UNLISTED_SQL = f"({SAID_SQL} OR {FLAGGED_SQL})"

# The arguments of a reason whose words may come from a session's or a steward's files (DECISIONS.md is read raw),
# which close cleans before it copies them into the text, as every served string is (C0.4).
_QUOTED = ("default", "key")


def said(item: dict) -> bool:
    """Whether `item` is one that a conductor or a steward asks or says (John's word of 2026-12-03): its asker names
    a conductor or a steward, as the item of a conductor's or a steward's own session does, a question, a chat or a
    notice, or its source is a steward's (SAID_SOURCES). Such an item keeps the `stream` that its state gives it,
    since the Fleet's screens of a steward and of a conductor list their open questions by it; but it is counted
    nowhere (`counts`) and nothing notifies of it (`notify.policy.level_of`). It is the page's own rule for what is no
    row of the Inbox, less the source `conductor` (SAID_SOURCES)."""
    asker = item["asker"]
    return asker["conductor"] is not None or asker["steward"] is not None or item["source"] in SAID_SOURCES


def flagged(item: dict) -> bool:
    """Whether `item` is of a session that John flagged as his to deal with at the computer, while it is in the stream:
    the store's stamp, `asker.flagged` (J272, CC-248). Read off the item alone, so that a dict of a query's own making
    with no asker is none."""
    return (item.get("asker") or {}).get("flagged") is True


def unlisted(item: dict) -> bool:
    """Whether `item`, whatever its stream, is no row of the Inbox, is counted nowhere and notifies nobody: a
    conductor's or a steward's (`said`; John's word of 2026-12-03), or one of a flagged session (`flagged`; J272,
    CC-248). It keeps its stream and its whole life; it is only not shown. Its SQL twin is UNLISTED_SQL."""
    return said(item) or flagged(item)


def stream_of(item: dict, *, question_open: bool = True) -> str | None:
    """The run of the unread stream that `item`'s state puts it in (C1.4): `blocking` when its `blocking.value` holds,
    else `rest`, for a state of RUN_STATES, and for `refused` while its question is open, which only the caller can
    tell (`question_open`); None, out of the stream, for every other state. Nothing else moves an item between the two
    runs: a time-sensitive item and an uncertain answer keep the one their blocking gives them (§4.5, §5.1)."""
    state = item["state"]
    if state in RUN_STATES or (state == "refused" and question_open):
        return "blocking" if item["blocking"]["value"] else "rest"
    return None


def close(item: dict, state: str, code: str, now: float, tz: str, *, variant: int = 0, reach: dict | None = None,
          **args: object) -> dict:
    """`item` in `state` for the reason `code` (C1.5), as a copy: its `stream` follows the new state (`stream_of`, its
    question taken as open), and its `reason` is `{code, text, at}`, stamped `now`. `uncertain`, `not_applied`,
    `refused` and `open` keep the item in its run, as `open` does with `not_sent_restart` when a restart dropped the
    item's hold (C1.4, §4.7); every other state takes it out of the stream.

    The text is the code's C1.5 text number `variant`, in the table's order (`vocab.REASONS`), filled from `args` by
    `vocab.line`; `{time}` is `now` unless `args` gives it, and prints as `HH:MM` in the zone `tz`. The `default` and
    the `key` it quotes are cleaned first, their escape sequences stripped and then sanitized, since a steward's
    default comes from DECISIONS.md as written. `reason.code` is the C1.5 code whatever the variant (C0.2). For a
    Positron item, a code whose text quotes the default (`default_applied`, `dropped`, `not_applied`) takes its fixed
    Positron text instead (`vocab.positron_line`), so a default given is not printed (C1.6). A state outside C1.4 is a
    ValueError, a code outside C1.5 a KeyError, a variant that its code lacks an IndexError, and a placeholder with no
    value a KeyError.

    In a state outside ESCAPES_KEPT the item takes the escapes of a closed item (`escapes.closed_escapes`, C1.2): no
    Reply, and its Chat its session's chat, unheld, by `reach`, the caller's `{"listed", "bound"}` for the item's
    session (`escapes.reach`, or the engine's tick). Read here, at the close, and never again. With no `reach` the
    Chat fails closed, present and disabled."""
    if state not in _STATES:
        raise ValueError(f"not a state of C1.4: {state!r}")
    if variant < 0:  # the row refuses a variant past its end itself, but would take a negative one from its end
        raise IndexError(f"no variant {variant} of {code!r}: C1.5's texts are numbered from 0")
    template = REASONS[code][variant]
    values = {"time": ts(now), **args}
    values.update({name: sanitize(strip_ansi(values[name])) for name in _QUOTED if isinstance(values.get(name), str)})
    out = copy.deepcopy(item)
    out["state"] = state
    out["stream"] = stream_of(out)
    text = (positron_line(code, tz, **values) if item["positron"] and code in POSITRON_REASONS
            else line(template, tz, **values))
    out["reason"] = {"code": code, "text": text, "at": ts(now)}
    if state not in ESCAPES_KEPT:
        out["escapes"] = closed_escapes(out, **(reach or {"listed": False, "bound": False}))
    return out


def delivering(item: dict) -> dict:
    """`item` while an answer of John's that was not delivered is kept for another try (C1.4, C8.21), as a copy:
    `delivering`, out of the stream, with no reason and no hold; its escapes its own."""
    out = copy.deepcopy(item)
    out.update(state="delivering", reason=None)
    if out["answer"] is not None:
        out["answer"].update(hold_id=None, due_at=None)
    out["stream"] = stream_of(out)
    return out


def reopen(item: dict, *, returned: bool = False) -> dict:
    """`item` back in its run of the unread stream, as a copy: state `open` with no reason (C1.4: back after an undo,
    an agent's new message, or Mark read's return). `marks.returned` says whether this is Mark read's return
    (`returned`), so the mark holds only while the item is back for that reason. A chat is no longer parked, since only
    a chat done for now is (C1.2, C1.4). An item whose close gave it a closed item's escapes, its state outside
    ESCAPES_KEPT, has them fail closed until its shaper gives it its own again (`escapes.reopened_escapes`); one in
    ESCAPES_KEPT, a held item given back among them, keeps its own."""
    out = copy.deepcopy(item)
    if item["state"] not in ESCAPES_KEPT:
        out["escapes"] = reopened_escapes(out)
    out.update(state="open", reason=None)
    out["marks"]["returned"] = returned
    if out["chat"] is not None:
        out["chat"]["parked"] = False
    out["stream"] = stream_of(out)
    return out


def mark_read(item: dict, now: float, tz: str, *, noise: bool, return_at: float | None = None,
              reach: dict | None = None) -> tuple[dict, float | None]:
    """`item` marked read, as a copy in state `marked_read` with the reason `Marked read`, or `Noise` for Not a question
    (`noise`, §6.10); and when it comes back to the stream, for the caller to keep with `store.set_return_at`. A
    question or a prose chat comes back once, since its session still waits on it (§4.7): a question, of kind `poll`
    or `yesno`, 30 minutes on (QUESTION_RETURN_S; J241, CC-205), and a prose chat 4 hours on (MARK_READ_RETURN_S).
    `return_at` is the return the store holds for it already, which stands, whichever time gave it. None, no return,
    for an item that has come back once already (`marks.returned`; the coordinator's ruling on Task 24), for Not a
    question, which says that nothing waits on John, and for a notice, which never returns. `reach` is `close`'s, for
    the escapes of the item marked read."""
    out = close(item, "marked_read", "noise" if noise else "marked_read", now, tz, reach=reach)
    if noise or item["kind"] == "notice" or item["marks"]["returned"]:
        return out, None
    if return_at is not None:
        return out, return_at
    return out, now + (QUESTION_RETURN_S if item["kind"] in _QUESTIONS else MARK_READ_RETURN_S)


def counts(items: Iterable[dict], unreachable: set[str]) -> dict:
    """C2.6's counts over `items`, from each item's stored `stream`, never from its state (C1.1), and never of an
    item that a conductor or a steward asks or says (`said`), which no number here counts: `unread`, every row of
    the unread stream, those on unreachable hosts included; `blocking` and `rest`, each run's rows; `questions`,
    `chats` and `notices`, the same rows by kind, the Inbox page's three groups: those of kind `poll` or `yesno`,
    those of kind `chat`, and those of every other kind, so that the three add up to `unread`; `badge`, the rows
    that are blocking or time-sensitive on a host not in `unreachable` (§5.3, §9.8); `check`, the rows in state
    `uncertain`; and `unreachable`, the number of rows of each host in `unreachable` that has any, by host. The keys are
    in C2.4's order. A stream outside the two runs is a KeyError."""
    runs = {"blocking": 0, "rest": 0}
    groups = {"questions": 0, "chats": 0, "notices": 0}
    badge = check = 0
    away: dict[str, int] = {}
    for item in items:
        if item["stream"] is None or unlisted(item):
            continue
        runs[item["stream"]] += 1
        groups[_GROUPS.get(item["kind"], "notices")] += 1
        if item["state"] == "uncertain":
            check += 1
        host = item["asker"]["host"]
        if host in unreachable:
            away[host] = away.get(host, 0) + 1
        elif item["blocking"]["value"] or item["time_sensitive"]["value"]:
            badge += 1
    return {"unread": runs["blocking"] + runs["rest"], **runs, **groups, "badge": badge, "check": check,
            "unreachable": dict(sorted(away.items()))}


def inbox_row(item: dict) -> bool:
    """Whether `item` is one that the paired page's Inbox lists: the page's own rule of what is a row, mirrored here
    (web/src/core/stream/model.ts, `arrange` and its `rowOfTheInbox`; CC-220, John's J242 of 2026-12-19). The page
    decides its rows by itself, from the items that hera serves; this is hera's copy of that rule, for the one number
    she needs of it (`inbox_badge`), and it changes whenever the page's does. An item is a row when all of these
    hold:

    - it is in the stream: its stored `stream` is not None (C1.1);
    - no conductor and no steward asks or says it (J125, J131): its `asker.conductor` and its `asker.steward` are
      both None. This is the page's `said`, by the asker ALONE, and not `said` above, which also takes a source of
      SAID_SOURCES: the page reads no source, so an item of a steward's source that named no steward would be a
      row there, and is one here;
    - its session is not flagged: it has no `asker.flagged` (`flagged`; J272, CC-248);
    - it is not the director's word that a Pi session's goal draft could not be verified (J148): a chat whose `ask`
      holds the director's fixed words (`shape.pages.LOCAL_ONLY`), found anywhere in it, as the page finds them;
    - and John can do something with it here (J123, J189, CC-170), which is any one of: it stands among the notices,
      an item of any kind but `poll`, `yesno` and `chat` (_GROUPS), which is told to him whatever it offers; it has
      no `marks.needs_pane`; its mark is `vocab.TYPED_ANSWER`, a session's own question that only his words answer;
      or it is a chat whose mark is `vocab.CHAT_UNDER_QUESTION`, which stays the row it was while its session
      stands in a question. Every other item that needs its terminal is no row.

    The host is not asked: an item on a host that the catalog marks unreachable is no row of its own on the page,
    which gathers it under its host's row, and the page's number counts the gathered items with the rows
    (`StreamView.listed`). So such an item is counted here like any other, where C2.6's `badge` leaves it out."""
    if item["stream"] is None:
        return False
    asker, needs = item["asker"], item["marks"]["needs_pane"]
    if asker["conductor"] is not None or asker["steward"] is not None or flagged(item):
        return False
    if item["kind"] == "chat" and LOCAL_ONLY in (item["ask"] or ""):
        return False
    return (_GROUPS.get(item["kind"], "notices") == "notices" or needs is None or needs == TYPED_ANSWER
            or (item["kind"] == "chat" and needs == CHAT_UNDER_QUESTION))


def inbox_badge(items: Iterable[dict]) -> int:
    """The number that a paired page's title and its tab's icon would carry over `items` (web/src/core/app/nav.ts,
    `carried` and `listedCarried`; J126, J228): how many of them the Inbox lists (`inbox_row`), those gathered under
    an unreachable host's row among them. It is not C2.6's `badge`, the blocking and time-sensitive rows on
    reachable hosts, nor its `unread`, which counts the items that only a terminal answers and that are no rows
    (J123). The gateway's indicator is lit while it is above 0 (`indicator.Indicator`; CC-220), and each push
    carries it as its `badge`, which the service worker sets the app badge to (`notify.push.PushSender._badge`;
    J250, CC-224).

    It is the page's number as the STORE gives it, so it leaves out what only a page knows, each of which takes a
    row off ONE page, none of which hera can read, and not all of which pass in a moment (CC-221; audit-61's F4:
    this said that each lasted the seconds of a press):

    - a press whose calls are still out: the page lists no row of an item it is sending (`local.sending`), and none
      of a chat that a press on the fleet's summary is writing to (`local.quiet`; J198). Each lasts the seconds of
      its calls, and ends in a write that hera takes, which moves the item's `stream`, or in the row back on the
      page;
    - an answer that waits in a page's outbox (`local.queued`; J100): the page lists no row of its item and counts
      it in no number, and hera, who has not been given the answer, holds the item open in the stream. That lasts
      for as long as that page cannot reach her, as when Clio is off hera's network, and ends when the outbox is
      delivered or emptied;
    - a row that the list keeps off until a Positron item's text is in hand (`keepsOff`; CC-217), 1.5 to 3 s;
    - a review whose one button is Submit answers, which the page submits for him and does not list
      (web/src/core/stream/submits.ts, `submitOnly`). It is left out on purpose, and no rule here stands in for
      it: hera takes such a review herself in the write that would have stored it open, so that it is never in the
      stream at all (`executors.ownsubmit`), and one that IS in the stream is one that her own submit did not take
      or could not deliver: its answer came to nothing, it was tried already as it reads, or the switches refuse
      an answer. The page lists that one too, by the answer on it (`cameBack`) or once its own submit is refused
      (`unsubmitted`), which is the page's own memory and no field of the item; until then the page's number is
      one under this one. On a page that is shown and hears hera that is 3.5 s at the most, before its own try.
      A page that is NOT shown, a tab in the background, does not try at all (web/src/core/app/session.ts,
      `#autoSubmit`, which returns where the page is not visible), and neither lists nor counts the review until
      it is shown again, however long that is.

    Each of the four errs towards a light that is lit over a page that carries no number, which is the side to
    err on while a question may wait. So this number and one page's can differ for the seconds of a press or of a
    drawing, for as long as an answer waits in that page's outbox, and for as long as a tab in the background
    holds such a review; whether either is above 0 differs only while the one row left is in one of these. And
    the indicator itself follows this number late, both ways: by the hold of two readings
    (`indicator.HOLD_STEPS`) it is lit 5 to 10 s after the first row is stored and dark 5 to 10 s after the last
    has left, and its command's own time comes after that."""
    return sum(1 for item in items if inbox_row(item))
