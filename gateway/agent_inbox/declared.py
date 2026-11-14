"""Declared questions in the engine (design §4.4, §12.4 E; contracts C8.12; G-20): the store's row for each record
judged, the sweep of hera's spool that begins a tick's reading, and the judging of the records that wait, which the
engine mixes in (`Declared`).

Each record ends in exactly one verdict, accepted or dropped, and its id is then a row of the store's `declarations`,
so that a file that could not be removed, or that is written again under the same id, is passed over. `sweep` reads
the spool and drops what is malformed or out of its time; the records it returns wait, each still its file in the
spool, for what its session says next. A dropped record changes nothing, and its row holds no text.

**The judging** (`Declared._judge_declarations`, C8.12's steps 3 to 5), once a tick, every time of it the snapshot's:
- **Binding.** While hera's last listing failed, every record waits. Else a record is its session's when hera's own
  listing holds exactly one session under the record's tmux session, neither stopped nor archived: none, or more than
  one, is `unbound`, and a conductor's session takes none, `conductor`.
- **Waiting.** At most WAITING_MOST records of one session wait: of more, those with the latest `at` are `too_many`.
- **The session's next response decides.** The session's last response is read at each tick, by the version of the
  one kept. Once its timestamp is at or after a record's `at`, one `question` read of the session, made at most once
  in QUESTION_PACE_S, confirms it: `completed`, with a body that holds the response. Then the record whose ask that
  body holds word for word is accepted, the one with the latest `at` where it holds more than one, and every other
  record that the response could decide is `not_asked`. A record declared after the response waits for the next.
- **Positive evidence only** (C1.8). A response with no timestamp, a read of it that failed, an identity that could
  not be had, a `question` read that is `pending` or `held`, a launcher that failed, and a body that does not hold
  the response each prove nothing: the record waits, and is read again.

An accepted declaration with options is its `ask:` item (`shape.declared.shape_ask`), written with its row, which
keeps the record and what the response was known by, so that the later parts of this module can tell when the
session has moved on.

**One with no options is its session's chat's** (`Declared._accept_chat`; C8.12, "Prose with no options"): the chat
takes the response as the agent's next message, unless the scanner's page of the question came first and is the
chat's newest already, and from then on carries what was declared (`shape.declared.decorate_chat`), which the engine
puts on at every write of the chat (`Engine._store`, by `standing`). The row keeps what the decoration changes as it
stood before it (`prior`), which is taken once, at the acceptance, from the chat with nothing declared on it: a
second declaration on a chat that still carries one ends the first (`end`) and takes the chat with the first's
decoration off, so that what is put back is never a declared chat's fields. The risk that the row keeps is the
chat's own for the agent message that is its newest at the acceptance, the response or the page that came first, and
never the first declaration's, which was for another message (`shape.declared.own_risk`). A declaration that makes
the chat notify is an arrival of its own (`notify.policy.arrive_again`), whether or not it changed the chat.

**The cap** (`capped`; C8.12, "The cap on time-sensitive declarations"; the coordinator's ruling 11): at most one open
item of a session is time-sensitive by declaration. Each acceptance judges it first in its transaction, against the
store as it then stands, before it ends or supersedes anything, so that a declaration that ends the session's
time-sensitive one is itself taken without it. A capped declaration is taken as it states in everything else: its
row keeps `capped`, by which its `ask:` item was shaped and its chat is decorated at every later write
(`shape.declared.overlay`), and `declare.capped` is logged with the record's id and its session's.

Nothing a declaration says is logged: `declare.dropped` carries the record's id, the reason, one of DROP_REASONS, and
for `malformed` the field, one of `readers.declarations.FAILURES`, never a name or a value that the record chose; and
`declare.accepted` the record's id, its session's id, the verdict, and the names of what the record states
(`Declaration.stated`)."""
import copy
import hashlib
import json
import sqlite3
from dataclasses import dataclass

from agent_inbox.clock import parse_ts, ts
from agent_inbox.context import Context
from agent_inbox.executors.conductor import _with_reply, empty, following, made_chat
from agent_inbox.lifecycle import reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.notify.policy import arrive_again
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.declarations import FAILURES, FILES_A_TICK, Declaration, Spool, parse
from agent_inbox.readers.scanstate import HERA
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.declared import PRIOR, holds_ask, own_risk, shape_ask, undecorate
from agent_inbox.sources import Output, Snapshot
from agent_inbox.store import IN_FLIGHT_STATES, get_item, newest_message, put_message, txn
from agent_inbox.withdrawal import _BROUGHT_BACK

AHEAD_S = 60.0  # a record whose `at` is more than this ahead of the gateway's clock is expired
WAIT_S = 600.0  # a record waits this long from its `at` for its session to ask, and is expired after
WAITING_MOST = 4  # the records of one session that wait at once
QUESTION_PACE_S = 10.0  # one `question` read of a session in this long, for its declarations
_PROSE_KEY = "prose:"  # the source key of a prose question's page in its chat, before the page's key (`prose_message`)
_DECLARED_KEY = "declared:"  # the source key of the response that a declaration made its chat's message, before its id
DROP_REASONS = ("malformed", "expired", "unbound", "conductor", "too_many", "not_asked")  # C8.12's, in its order


def judged(db: sqlite3.Connection, record_id: str) -> bool:
    """Whether the record of this id has its verdict, accepted or dropped: the store holds its row."""
    return db.execute("SELECT 1 FROM declarations WHERE id = ?", (record_id,)).fetchone() is not None


def standing(db: sqlite3.Connection, item_id: str) -> sqlite3.Row | None:
    """The accepted declaration that stands on the item `item_id`, its row whole: one whose verdict is `item`, `card`
    or `chat`, whose item is this one, and that has not ended; the newest by when it was judged where there is more
    than one. None for an item that no declaration stands on."""
    return db.execute("SELECT * FROM declarations WHERE item_id = ? AND verdict IN ('item', 'card', 'chat') "
                      "AND ended_at IS NULL ORDER BY judged_at DESC, rowid DESC LIMIT 1", (item_id,)).fetchone()


def end(db: sqlite3.Connection, declaration_id: str, now: float, *, winner: dict | None = None) -> None:
    """End the declaration `declaration_id` at `now`, in the caller's transaction: it stands on its item no longer
    (`standing`). `winner` is C3.1's winner of the item where its close names one, kept as JSON; None for none."""
    db.execute("UPDATE declarations SET ended_at = ?, winner = ? WHERE id = ?",
               (now, None if winner is None else json.dumps(winner, ensure_ascii=False), declaration_id))


def capped(db: sqlite3.Connection, session_id: str) -> bool:
    """Whether C8.12's cap takes the time-sensitivity of a declaration of the session `session_id` accepted now: an
    open item of the session is time-sensitive by declaration, its `time_sensitive.how` `declared`, which only an
    `ask:` item, a decorated card and the session's chat have. Open is C8.12's "Which items count as open", as
    `store.open_items` reads it: in the unread stream, or out of it `held`, `sending` or `awaiting_confirmation`. An
    item marked read does not count, nor one that left the stream any other way, nor one whose time-sensitivity no
    declaration gave. It is asked only for a declaration that states `--time-sensitive`, and is the one place that
    judges the cap, the one to change should the ruling be reversed (the coordinator's ruling 11)."""
    return db.execute(
        "SELECT 1 FROM items WHERE session_id = ? "
        "AND (stream IS NOT NULL OR state IN (SELECT value FROM json_each(?))) "
        "AND CASE WHEN json_valid(data) THEN json_extract(data, '$.time_sensitive.how') END = 'declared' LIMIT 1",
        (session_id, json.dumps(IN_FLIGHT_STATES))).fetchone() is not None


def _judged_among(db: sqlite3.Connection, record_ids: list[str]) -> set[str]:
    """Those of `record_ids` that are judged (`judged`), in one read of the store."""
    rows = db.execute("SELECT id FROM declarations WHERE id IN (SELECT value FROM json_each(?))",
                      (json.dumps(record_ids),))
    return {row["id"] for row in rows}


def drop(ctx: Context, spool: Spool, record_id: str, reason: str, now: float, *, session_id: str | None = None,
         field: str | None = None) -> None:
    """Drop the record `record_id` for `reason`, one of DROP_REASONS: write its row, the verdict `dropped` with the
    reason, the session it was bound to when one is known, when it was judged, `now`, and no record; then remove its
    file from `spool`; then log `declare.dropped` with the id, the reason and, for `malformed`, `field`, the name of
    its first failure. The row's `at` is the record's own, read from its file while that still holds a record that
    C8.12 takes, as a record that waited does, and `now` for one that could not be read so.

    A record already judged keeps the verdict it has: its file is removed again, and nothing is written or logged. A
    reason outside DROP_REASONS, a `malformed` without a field of `FAILURES`, and a field given for any other reason
    are a ValueError, before anything is written or removed, so that neither the row nor the log can hold a text."""
    if reason not in DROP_REASONS:
        raise ValueError("a drop's reason is one of C8.12's six")
    if not (field in FAILURES if reason == "malformed" else field is None):
        raise ValueError("a malformed record is dropped with the field of its first failure, and no other with one")
    at = now
    data = spool.read(record_id)
    if data is not None:
        try:
            at = parse(data, record_id).at
        except ValueError:
            pass
    with txn(ctx.db):
        first = ctx.db.execute("INSERT OR IGNORE INTO declarations (id, session_id, at, verdict, reason, judged_at) "
                               "VALUES (?, ?, ?, 'dropped', ?, ?)",
                               (record_id, session_id, at, reason, now)).rowcount == 1
    spool.remove(record_id)
    if first:
        log_event("declare.dropped", id=record_id, reason=reason, **({} if field is None else {"field": field}))


def sweep(ctx: Context, spool: Spool, now: float) -> list[Declaration]:
    """One tick's reading of `spool`: the records that wait, by `(at, id)`, the order they are judged in whatever the
    order of their files' names, which are random (C8.12).

    Over the spool's ids, in name order: one already judged is passed over, and its file removed again; of the rest
    the first FILES_A_TICK are read, and the others left as they are for the next tick. A file that gives no bytes, as
    a directory under a record's name, is dropped `malformed` with the field `file`, and its id is then a judged one,
    passed over at every later tick though the entry cannot be removed. A record that fails a check is dropped
    `malformed` with the name of the first (`readers.declarations.failure`). One whose `at` is more than AHEAD_S after
    `now`, or more than WAIT_S before it, is dropped `expired`, whenever it is read. The rest wait: each is still its
    file, read again at the next tick, so that a restart loses none and counts its WAIT_S from the same `at`."""
    record_ids = spool.names()
    done = _judged_among(ctx.db, record_ids) if record_ids else set()
    for record_id in record_ids:
        if record_id in done:
            spool.remove(record_id)
    waiting = []
    for record_id in [record_id for record_id in record_ids if record_id not in done][:FILES_A_TICK]:
        data = spool.read(record_id)
        if data is None:
            drop(ctx, spool, record_id, "malformed", now, field="file")
            continue
        try:
            declaration = parse(data, record_id)
        except ValueError as failed:
            drop(ctx, spool, record_id, "malformed", now, field=failed.args[0])
            continue
        if declaration.at - now > AHEAD_S or now - declaration.at > WAIT_S:
            drop(ctx, spool, record_id, "expired", now)
        else:
            waiting.append(declaration)
    return sorted(waiting, key=lambda declaration: (declaration.at, declaration.id))


@dataclass(frozen=True)
class Reading:
    """What a `question` read of a session says for its declared questions (`reading`)."""
    kind: str  # `completed`, `pending` or `nothing`
    request_id: str | None = None  # of a `completed` read: the request that the response answers
    message_id: str | None = None  # of a `completed` read: the response's own message
    body: str | None = None  # of a `completed` read: the response whole, every text block of it, as written


def reading(result: dict) -> Reading:
    """What `result`, a `question` read (`Sources.question`), means for a declared question: the one place that says
    so, and the one function to change should a Pi or Codex questionnaire report otherwise than C8.12 assumes (the
    coordinator's ruling 13, whose second check stays open).

    `completed` with a `request_id`, a `message_id` and a `body` that are each text is `Reading("completed", ...)`:
    the session's last response, complete. `pending` is `Reading("pending")`: the session is at work, or a question
    of its own is open. `held`, a launcher's failure, a `completed` read that lacks one of the three, and anything
    else are `Reading("nothing")`, which proves nothing."""
    outcome = result.get("outcome") if isinstance(result, dict) else None
    if outcome == "pending":
        return Reading("pending")
    if outcome == "completed":
        request_id, message_id, body = result.get("request_id"), result.get("message_id"), result.get("body")
        if isinstance(request_id, str) and isinstance(message_id, str) and isinstance(body, str):
            return Reading("completed", request_id, message_id, body)
    return Reading("nothing")


def _holds_response(content: str | None, body: str) -> bool:
    """Whether `body`, a `question` read's message whole, holds `content`, the response as `session output` gave it,
    each run of white space made one space in both (C8.12): agent-deck gives the last text block of a Claude message,
    and the reader all its text blocks. A response of no text, or of white space alone, is held by nothing, since
    every body would hold it, and that confirms no response."""
    found = " ".join((content or "").split())
    return bool(found) and found in " ".join(body.split())


def _sha256(text: str) -> str:
    """The SHA-256 of `text` as UTF-8, in hex; a lone surrogate, which JSON can carry, is encoded as it stands, as
    the log's hashes encode one (`logrule`), so that no response fails to hash."""
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()


class Declared:
    """The judging of the declared questions that wait, mixed into the engine as its private methods, as `Withdrawal`
    is. It uses the engine's context and sources, its `_store` and its `_bound`. What it keeps between ticks
    (`_declared_begin`) is in memory and costs nothing to lose but a read."""

    def _declared_begin(self) -> None:
        """What is kept between ticks, made empty: each session's last response as a `read` gave it, by which the next
        read asks (`--if-version`), and when each session's last `question` read for a declaration was made."""
        self._outputs: dict[str, Output] = {}  # by session id: its last `read` Output
        self._question_at: dict[str, float] = {}  # by session id: the time of its last `question` read

    async def _judge_declarations(self, snap: Snapshot) -> None:
        """One tick's judging of the spool that the engine's sources read (`Sources.spool`): the sweep, which drops
        what is malformed or out of its time whatever hera's listing says; then, unless hera's last listing failed,
        the binding of each record that waits and the judging of each session's by its next response
        (`_judge_session`). Every time it judges by is `snap.now`."""
        spool = self.sources.spool()
        waiting = sweep(self.ctx, spool, snap.now)
        hera = snap.hosts.get(HERA)
        if hera is None or not hera.reachable:
            return
        for session, records in self._bind(spool, waiting, snap):
            await self._judge_session(spool, session, records, snap.now)

    def _bind(self, spool: Spool, waiting: list[Declaration],
              snap: Snapshot) -> list[tuple[Session, list[Declaration]]]:
        """Each session with the records of `waiting` that are its own and still wait, by `(at, id)` as `waiting` is
        (C8.12's steps 3 and 4). A record is bound to the one session of hera's own listing, a row of no remote, whose
        `tmux_session` is the record's, neither `stopped` nor `archived`: with none, or more than one, it is dropped
        `unbound`; and with one that the listing names a conductor's (a `conductor_name` that is not empty, as
        `executors.conductor.conductor_name_of` reads one), `conductor`. Of a session's records, those past the
        first WAITING_MOST are dropped `too_many`, the latest `at` first."""
        own = [session for session in snap.sessions.values()
               if session.remote is None and session.status != "stopped" and not session.archived]
        bound: dict[str, tuple[Session, list[Declaration]]] = {}
        for declaration in waiting:
            sessions = [session for session in own if session.tmux_session == declaration.tmux_session]
            if len(sessions) != 1:
                drop(self.ctx, spool, declaration.id, "unbound", snap.now)
            elif sessions[0].conductor_name:
                drop(self.ctx, spool, declaration.id, "conductor", snap.now, session_id=sessions[0].id)
            else:
                bound.setdefault(sessions[0].id, (sessions[0], []))[1].append(declaration)
        for session, records in bound.values():
            for declaration in reversed(records[WAITING_MOST:]):
                drop(self.ctx, spool, declaration.id, "too_many", snap.now, session_id=session.id)
            del records[WAITING_MOST:]
        return list(bound.values())

    async def _response(self, session: Session) -> Output | None:
        """The session's last response, read now by the version of the one kept (`Sources.output`); None for a read
        that gives none. A `read` is kept in the place of the one before it; `unchanged` says that the one kept
        stands, and is it; `unconfirmed` says nothing of the one kept, which is dropped, so that the next read is made
        in full; and after a read that `failed` the one kept is kept, and nothing is given."""
        kept = self._outputs.get(session.id)
        out = await self.sources.output(session, None if kept is None else kept.version)
        if out.outcome == "unchanged":
            return kept
        if out.outcome == "read":
            self._outputs[session.id] = out
            return out
        if out.outcome == "unconfirmed":
            self._outputs.pop(session.id, None)
        return None

    async def _judge_session(self, spool: Spool, session: Session, records: list[Declaration], now: float) -> None:
        """Judge `records`, those of `session` that wait, by its last response (C8.12's step 5, "A completed
        response"). The response decides the records whose `at` its timestamp is at or after; with none, or with no
        timestamp, no further read is made. For them the session's identity and one `question` read are taken, at
        most once in QUESTION_PACE_S for the session, an identity that could not be had counting as the read made.
        Only a read that is `completed` (`reading`) with a body that holds the response (`_holds_response`) decides:
        of those records, the ones whose ask the body holds word for word (`holds_ask`) are candidates, the one with
        the latest `at`, ties the greater id, is accepted (`_accept`), and each of the others is dropped `not_asked`,
        as all are when there is no candidate."""
        out = await self._response(session)
        if out is None or out.timestamp is None:
            return
        decided = [declaration for declaration in records if declaration.at <= out.timestamp]
        if not decided:
            return
        last = self._question_at.get(session.id)
        if last is not None and now - last < QUESTION_PACE_S:
            return
        self._question_at[session.id] = now
        identity = await self.sources.identity(session)
        if identity is None:
            return
        read = reading(await self.sources.question(identity, session.tool))
        if read.kind != "completed" or not _holds_response(out.content, read.body):
            return
        asked = [declaration for declaration in decided if holds_ask(declaration.ask, read.body)]
        accepted = max(asked, key=lambda declaration: (declaration.at, declaration.id), default=None)
        if accepted is not None:
            self._accept(spool, accepted, session, out, read, now)
        for declaration in decided:
            if declaration is not accepted:
                drop(self.ctx, spool, declaration.id, "not_asked", now, session_id=session.id)

    def _accept(self, spool: Spool, declaration: Declaration, session: Session, out: Output, read: Reading,
                now: float) -> None:
        """Accept `declaration`, which `session`'s response `out` asked, as `read` confirmed (C8.12): in one
        transaction its row, the verdict with the session, the item, when it was judged, the record
        (`Declaration.as_json`) and what the response was known by, its timestamp, its request and its message, its
        `content_version`, and the SHA-256 of its content only where the read carried no version; and what it makes.
        The cap is judged first in that transaction (`capped`), for a declaration that states `--time-sensitive`,
        against the session's items as the store then holds them, before anything of this acceptance is written,
        and the row keeps it. With options the declaration makes its `ask:` item (`shape_ask`), the verdict `item`;
        with none it is its session's chat's (`_accept_chat`), the verdict `chat`; each without its time-sensitivity
        where the cap takes it, and as it states in everything else. Then its file is removed, and
        `declare.accepted` logged with the record's id, the session's, the verdict and the names of what it states,
        and after it `declare.capped`, with the record's id and the session's, where the cap took its
        time-sensitivity. A record already judged keeps the verdict it has: its file is removed again, and nothing
        is written or logged."""
        response = {"timestamp": out.timestamp, "request_id": read.request_id, "message_id": read.message_id,
                    "content_version": out.version,
                    "content_sha256": _sha256(out.content) if out.version is None else None}
        verdict = "item" if declaration.options else "chat"
        with txn(self.ctx.db):
            first = not judged(self.ctx.db, declaration.id)
            capped_now = first and declaration.time_sensitive and capped(self.ctx.db, session.id)
            if first and declaration.options:
                item = shape_ask(declaration, session=session, since=out.timestamp, body=read.body,
                                 positron_hosts=self.ctx.cfg.positron_hosts, bound=self._bound(session.id),
                                 capped=capped_now)
                _keep(self.ctx.db, declaration, session, verdict, item["id"], now, response, capped=capped_now)
                self._store(item, None, now)
            elif first:
                self._accept_chat(declaration, session, out, read, response, now, capped_now)
        spool.remove(declaration.id)
        if first:
            log_event("declare.accepted", id=declaration.id, session=session.id, verdict=verdict,
                      **dict.fromkeys(declaration.stated(), True))
        if capped_now:
            log_event("declare.capped", id=declaration.id, session=session.id)

    def _accept_chat(self, declaration: Declaration, session: Session, out: Output, read: Reading, response: dict,
                     now: float, capped_now: bool) -> None:
        """In `_accept`'s transaction: `declaration`, which has no options, made its session's chat's (C8.12, "Prose
        with no options"). `capped_now` is the cap as `_accept` judged it, before anything here: with it the chat is
        decorated without the declaration's time-sensitivity, though the declaration whose time-sensitivity capped
        it is the one that this ends.

        The chat is the stored `chat:<session>` as the catalog's row of its session now has it
        (`executors.conductor.following`), or, where the store holds none, one made now as a call's is
        (`made_chat`, `empty`), by the direct route until the tick's discussions shape it. A declaration that still
        stands on it (`standing`) is ended first (`end`), and its decoration taken off: the fields of PRIOR by its
        own `prior` (`undecorate`), but the risk, which is the chat's own as the chat now stands
        (`shape.declared.own_risk`), since the `prior` of the first kept the risk of the message that was the newest
        at its own acceptance, and another may be the newest by now. Then the response joins the chat as the agent's
        message (`_with_response`), stored under `declared:<the record's id>`: its text the `question` read's body,
        sanitized as every text of a session's is (C0.4), in Markdown, its ask the declared ask, at the response's
        timestamp. None is added where the scanner's page of the question came first (`_page_came_first`): that
        page is the declared message, and the chat stays as the page left it.

        The row is the verdict `chat` with the chat's id and, as `prior`, the fields of PRIOR as the chat then has
        them, nothing declared on it. So the risk kept is the chat's own for its newest agent message, in each of
        the three cases: the response's, read by `_with_response`, where the response joins as the newest; the
        page's, as its fold left it, where the page came first; and that of a message newer than the response, as
        its maker left it, where the response joins behind it. The declaration adds its floor to that and no more,
        so that no acceptance lowers the risk that the chat's own rules give its newest message (C8.12: raised,
        never lowered), and ending this declaration by that `prior` puts back no less while that message is still
        the newest (`shape.declared.undecorate` says what holds after it is not). The chat is
        written by the engine's one write (`_store`), which decorates it by the new row, the cap that the row keeps
        with it. Where the declaration makes the chat notify, saying `--blocking`, or `--time-sensitive` within the
        cap, the chat arrives again for the notifier (`notify.policy.arrive_again`; C7.8), also where the write
        changed nothing of it, as where the page came first to a chat that carried the same already. One that says
        `--time-sensitive` alone and is capped makes the chat notify nothing, and is no arrival."""
        db, chat_id = self.ctx.db, f"chat:{session.id}"
        chat = before = get_item(db, chat_id)
        if chat is None:
            chat = empty(made_chat(session, None, now, binding=None, positron_hosts=self.ctx.cfg.positron_hosts), now)
        else:
            chat = following(chat, session, None, positron_hosts=self.ctx.cfg.positron_hosts)
        stands = standing(db, chat_id)
        if stands is not None:
            chat = {**undecorate(chat, json.loads(stands["prior"])), "risk": own_risk(chat)}
            end(db, stands["id"], now)
        message = None
        if not _page_came_first(newest_message(db, chat_id, "agent"), out.timestamp):
            message = blank_message(chat_id, None, "agent", ts(out.timestamp))
            message.update(text=sanitize(read.body), format="markdown", ask=declaration.ask)
            chat = _with_response(chat, message)
        _keep(db, declaration, session, "chat", chat_id, now, response, capped=capped_now,
              prior={key: chat[key] for key in PRIOR})
        written = self._store(chat, before, now)
        if message is not None:
            put_message(db, message, now, f"{_DECLARED_KEY}{declaration.id}", written["positron"])
        if declaration.blocking or (declaration.time_sensitive and not capped_now):
            arrive_again(db, chat_id)


def _keep(db: sqlite3.Connection, declaration: Declaration, session: Session, verdict: str, item_id: str, now: float,
          response: dict, *, capped: bool, prior: dict | None = None) -> None:
    """In the caller's transaction: the row of `declaration`, accepted at `now` with `verdict`, `item`, `card` or
    `chat`: its session, its own `at`, the item it made or decorated, the record (`Declaration.as_json`), what the
    response that asked was known by (`response`), and for a chat what stood on it before (`prior`), each as JSON;
    and `capped`, whether the cap took its time-sensitivity at the acceptance, which every later decoration by this
    row reads (`shape.declared.overlay`)."""
    db.execute("INSERT INTO declarations (id, session_id, at, verdict, item_id, judged_at, record, response, capped, "
               "prior) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
               (declaration.id, session.id, declaration.at, verdict, item_id, now,
                json.dumps(declaration.as_json(), ensure_ascii=False), json.dumps(response, ensure_ascii=False),
                int(capped), None if prior is None else json.dumps(prior, ensure_ascii=False)))


def _page_came_first(newest: tuple[str, dict] | None, asked_at: float) -> bool:
    """Whether the scanner's page of a declared question came before its declaration's acceptance (C8.12, "One wait,
    one row"): the chat's newest agent message, `newest` (`store.newest_message`), is a prose question's page, in
    the pane's format and kept under its page's key (CC-9), that the gateway first read at or after `asked_at`, the
    timestamp of the response that asked. It is known by that time and by being the newest, never by its text, which
    is the pane's and may be wrapped."""
    if newest is None:
        return False
    source_key, message = newest
    return (message["format"] == "pane" and source_key.startswith(_PROSE_KEY)
            and parse_ts(message["at"]) >= asked_at)


def _with_response(chat: dict, message: dict) -> dict:
    """`chat` with `message`, the response that asked a declared question, as the agent's message, as a copy (C8.12):
    John's turn, and back in its run when it was done for now or answered in the pane (§7.3). While no agent message
    of the chat is newer, it joins as the reply to an ask of John's own does (`executors.conductor._with_reply`): the
    chat's `since` and newest agent message its time, the chat's ask, chips and own risk its own (C1.1, C1.2), and an
    earlier prose question's hold on withdrawal's rule 3 ended (CC-9). A response older than the chat's newest agent
    message, one that the gateway stamped when it read it, joins behind that message, which the chat goes on
    showing."""
    newest = chat["chat"]["last_agent_at"]
    if newest is None or parse_ts(message["at"]) >= parse_ts(newest):
        return _with_reply(chat, message, "john", bring_back=True)
    out = copy.deepcopy(chat)
    out["chat"]["turn"] = "john"
    if out["state"] in _BROUGHT_BACK:
        out = reopen(out)
    out["stream"] = stream_of(out)
    return out
