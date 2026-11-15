import AgentInboxCore
import CryptoKit
import Foundation

/// The gateway on hera, in process, for the tests of everything that talks to it and for the app's fixture mode.
///
/// It simulates the parts of the gateway that the app sees: the event log, holds, receipts and pairing. It verifies no
/// signature, and checks the display digest of a Reply and a held Chat alone; it records every request that reaches it.
/// Its log starts as the fixture's events, and every write the app makes appends events to it, which `GET /v1/sync` serves
/// and `GET /v1/stream` pushes.
///
/// What stays hera's alone, for `script`: the switches that come before idempotency (`writes_disabled`, `breaker_tripped`,
/// `router_drift`, `target_paused`, `host_unreachable`) and the device's rate (C3.1); the sanitizer's credential masks
/// (C0.4), so that a text is held as typed but for the code points the sanitizer removes; and the loose readings of a
/// steward's grammar (`checkStewardText`). The router's row of a card, which hera reads and the fake has no store of, is
/// what a test sets (`routerRow(of:_:)`), else what the card's fixture implies; the catalog is the fake's own
/// (`isListed`), less the sessions a test drops (`catalogDrops(session:)`). Of a declared question (C8.12), the spool, the
/// acceptance and its word-for-word match, the cap on time-sensitive declarations, supersession and a page joining an
/// `ask:` item: the fixture holds each declared item as accepted, and a test that needs another shape `emit`s it. Of the
/// handover of what the chat showed (C3.4, C8.3, C8.4): the equivalence of a message shown after a hold with the one it
/// repeats, the rule after a hold (`NOT_SHOWN`), `ANOTHER_TURNS_SEND`, the 20 s rule of a turn handed over with nothing,
/// the session's reply to a turn the director took, the post after a hold, and the log line `handover.held`; of the
/// direct route's wait for the discussion's own writer (C8.6), a turn that the director took and that waits for its
/// reply, and a Discord turn, of which the fake has none; and of a notification's reply, everything. A test that needs a message after a hold calls `discussionSays` with a `shown:`
/// source.
///
/// Time is the injected clock's, and it moves only when a test says so: a hold takes effect at the first `advance(to:)` that
/// reaches its `due_at`. The counts and the health snapshot are the fixture's and do not follow the writes. An item a write
/// closes, answered, marked read or otherwise out of its run, takes a closed item's escapes, as hera's `lifecycle.close`
/// gives them (C1.2); Mark unread brings it back with its Reply and its Chat present and disabled, and the next `advance`,
/// which stands for a tick of hera's engine, gives back those it had. That tick also has each stored chat follow the
/// catalog's row of its session (CC-9), which `catalogLists` sets; `proseQuestion` pages a prose question into a chat.
/// And on a manifest whose copy carries the marker `handover` (`health.router_copy.capabilities.handover` `true`; C8.9),
/// the tick is the director's too: it takes or holds each discussion turn that was `saved` since the last one
/// (`directorBinds`). A message's hold that falls due at one `advance` is so bound at the next.
///
/// What each request does:
/// - `GET /v1/sync`: the log's events after `after`, at most `limit`, with `next`, `head` and `more`; the fixture's counts and
///   health; an empty audit chain and roster; `server_time` now. Between a `POST /v1/pair` and `confirmPairing()` it is refused
///   with 403 `device_pending`, and so is the stream.
/// - `GET /v1/stream`: the events after `after`, a `counts` frame and a `health` frame, then each event the log gains, as
///   `id:`, `event:` and `data:` lines, and a `: keepalive` comment on every `advance`.
/// - Either with an `after` above the head is 410 `resync` (C2.5), and a query out of hera's form (a count that is no count
///   or out of its range, a parameter given twice, a history cursor this fake did not give) is 400 `malformed` (M23).
/// - `GET /v1/items?state=open`, `/v1/history`, `/v1/items?ids=` and `/v1/items/{id}`: the log's newest snapshots. `?ids=`
///   (at most 50, each once) and `{id}` carry a Positron item's text set, and `{id}` the context.
/// Every held write needs its `hold_ms`, an integer from 0 to 10,000, else 422 `invalid_hold`, and its 202 carries a
/// `receipt` only for an answer, a Reply and a held Chat. Every held write is logged in hera's order (C2.1; F25): its `hold` event, `held`, before any item it takes; when it falls
/// due, the `hold` event `applied` before what it changes; and at an undo each item it took, back as it was, before the `hold`
/// event `cancelled`.
/// - `POST /v1/items/{id}/answer`: 202 held, and the item `held` with `stream` null. The same `answer_id` and body again is 202
///   `replayed`; another `answer_id` on a held item is 409 `already_answered`. When the hold is due, the item is `sending`
///   with C11.2's `Sending {key}`, then `answered` with `✓ Recorded`, or as the router refused it where a test says so
///   (`nextAnswerRefused`; C8.2's table), `box_open` leaving it `open` again. A steward's question's, a `stq:` item's,
///   stays `sending` with the receipt `sent`, `Sent · the steward applies it at its next turn`, and the next
///   `advance` after it, the engine's next tick, in which the steward's turn has come, closes it `answered`, `Answered
///   {key} · {secs} s`, with the receipt `applied`, `✓ Applied` (§12.4 B, C1.2). A declared poll's, an `ask:` item's, whose label
///   goes by the direct route, then ends as `nextDeclaredAnswerOutcome` says (`DeclaredAnswerOutcome`; C8.12's table):
///   `answered` so; `uncertain` in its run with `Uncertain: check the session`; back `open` in its run with no reason
///   and the receipt `refused`, `not_sent`, `Not sent`; or `refused` out of the stream, the receipt `refused`, `changed`,
///   its question gone, after which a later answer to it is 409 `already_answered` with a winner not known, `Already
///   answered in the pane.`, and nothing is held (`questionGone`), while a Reply on it is 422 `not_answerable`.
/// - `POST /v1/items/{id}/reply` and `POST /v1/items/{id}/chat` with a `message_id`, the held Chat: refused in hera's order
///   (C3.3), the digest checked against the item's, the text against its field's placeholder and, on a card of a steward's
///   own session, the steward's grammar, and the row's mark read for the answer's `choice`; an id is bound to its call, and
///   a replay whose hold was pruned (`pruneHolds()`) carries `due_at` `null`; 202 held, op `reply` or `chat`, with C11.2's
///   `Replied · {title} · Undo`, `Chat · {title} · Undo` or `No, then chat · {title} · Undo`, and for a Chat its
///   `chat_id`, the session's chat made out of the stream when the log holds none. When the hold is due, the item is
///   `sending` with `Sending`, then as `nextTextOutcome` says (`TextOutcome`, `RouterRefusal`): `answered` (`Answered
///   (text)`, `Continued in the chat`, `Answered {key}, then chat`) with `✓ Recorded`; back `open` with `draft_mismatch`;
///   `uncertain` with `⚠ Unconfirmed: check the pane`; `awaiting_confirmation`, until `rowSettles(_:typed:)`;
///   `resolved_elsewhere`, `Question gone`, with `Not sent`, for a dialog that expired; or `refused` in its run, with the
///   reason and the mark its refusal leaves. A recorded Chat opens its chat on the question, which then asks nothing, and
///   a No, then chat adds John's text, `sent`, `held_no_reply`, `held_uncertain` or as the direct route's send ends; the
///   chat's turn is the agent's while the session's next turn is awaited, which `sessionReplies` brings.
/// - `DELETE /v1/holds/{id}`: before the hold is due by the clock, 200 `cancelled` and each item it took back as it was,
///   and the same body again for a hold cancelled already; after, 409 `hold_applied`, which takes effect then if no
///   `advance` has reached it; and 404 `hold_not_found`, `Nothing to undo.`, for a hold the gateway dropped, because its
///   item closed on outside evidence or its message was sent nothing, as for one it does not know (hera's `Holds.cancel`).
/// - `POST /v1/items/{id}/read`, `/v1/items/read` and `/v1/chats/{id}/done`: 202 held, and each item they take `held` with
///   `stream` and `reason` null while the hold lasts (F26: a Mark read takes any item not marked read already, a batch each
///   such notice, a Done an open chat); when the hold is due, the item is `marked_read` or `done_for_now`. `…/more`,
///   `…/drop`, `/v1/stewards/{name}/digest` and `/v1/decisions/{steward}/{decision}/undo`: 202 held, and no item changes.
/// - `POST /v1/chats/{id}/messages`: 202, a `message` event from John, `in_hold`, withheld for a Positron chat, whose
///   words only `GET /v1/chats/{id}/messages` serves (C1.6); when the hold is due, `sending`, then `saved` on the
///   discussion route, and on the direct route (`chat.route` `conductor`) as `nextSendOutcome` says (`SendOutcome`):
///   `sent` with `Sent; no reply matched yet`, the chat's turn the agent's, and `replied` once `sessionReplies` brings the
///   session's next turn, or `held_unsent` with Send again and the rest. A chat out of the stream with no reason comes
///   back into its run as the message goes. A message the direct route `sent`, a Send again's and a No, then chat's text
///   among them, closes each `ask:` item of the chat's session that is `open`, or `held` under a hold still pending,
///   `answered` with `Answered (text)`, the hold then dropped with `Not sent: already answered on {device name}` (C8.12;
///   `closeOnEvidence`), and its winner then this device with no choice; one `uncertain`, `refused`, marked read or
///   closed is left as it is. And it ends the declaration of a chat whose `shape` is `declared`: `derived`, nothing
///   blocking, nothing time-sensitive, no deadline, in the `rest` run where it was in the blocking one, and a risk
///   that stood on the declared floor routine again (`undeclared`), as the agent's next message, a Done for now
///   that takes effect and a withdrawal of the chat end it too, C8.12's four cases.
///   The discussion route's `saved` closes and ends nothing. 409 `already_answered` while a held Chat on an item of the
///   chat's session is under way, and a message already in its hold then is sent nothing: its hold is dropped and it
///   reads `Not sent`. The text is checked as hera checks it: `empty_text`, `text_too_long`, `confirm_command` whatever
///   the session's tool, and a steward's grammar on the direct route. `GET /v1/chats/{id}/messages` serves
///   `chat-messages.json` and the messages posted since.
///   Its `shown_message_id` (C3.4, CC-74) is checked with the body's shape, on either route: given, it is `null` or
///   `m-` and a seq, else 400 `malformed`; a body without the key is taken. In a chat whose route is `discussion` the
///   fake captures at the acceptance, and never after, the director's name for the message named (`captured(_:)`): by
///   the source of the chat's agent message of that id, which a manifest's message entry names (`source`) or
///   `discussionSays` gives, `opening:<discussion>` for `disc:<discussion>`, `answer:<event>` for `reply:<event>`, a
///   `later:` or `shown:` key as it stands; `other` for a message with no source, a name that C8.4's pattern refuses, a
///   `null`, and an id that names no agent message of the chat; and for a body without the key, the name of the chat's
///   newest agent message, by `at`, then `seq`, `other` where it has none. With the name it keeps the capture's kind,
///   as hera does (`capturedKind(_:)`). A replay captures nothing anew, whatever its body names, and a chat that binds
///   no discussion captures nothing. A message whose kind is `not_directors`, written under a message that the
///   director does not hold which is the chat's newest agent message, as a prose question's page and the session's
///   reply to an earlier such message, goes by the direct route while the copy carries `handover` (C3.4, CC-75): it
///   binds no discussion, meets a steward's grammar, and ends as `nextSendOutcome` says, `sent` by default, with
///   `sessionReplies` bringing its reply; but while a message of John's to the chat's discussion is in its hold,
///   `sending` or `saved`, nothing is typed and it reads `held_unsent`, `Held: nothing sent`, with Send again (C8.6
///   "One writer at a time"). Every other message goes to its discussion. While the
///   copy carries `handover`, the tick after the `saved` is the director's (C8.4): N is the chat's newest agent message
///   that has a source and binds the turn's own discussion, and a turn whose capture is no `other` and names N is
///   taken, `sent`, `Sent {time_s}` at the tick's time in hera's zone, `sent_at` that time and `saved_at` kept; any
///   other is held, `held_unsent`, `Held: nothing sent`, with Send again. The fake then types nothing, brings no reply
///   and shows no message. Without the marker nothing is bound, and the message stays `saved`.
/// - `POST /v1/chats/{id}/messages/{message_id}/resend`, Send again: refused in hera's order (C3.4); 202 held, op `resend`,
///   John's new message under `resend_id` with the original's text, `in_hold`, and the original's `resend` false; when
///   the hold is due, the new message `sending`, then by the route that held the original: a discussion's turn held
///   before its send, the message that binds its discussion, as that discussion's next turn, `saved`; any other as a
///   send of the direct route ends. An undo cancels it and offers the original's Send again, as a drop for a held Chat
///   under way does. Its `shown_message_id` is checked and, for a discussion's turn, captured as a message's is, under
///   the `resend_id`: what its own body names, never what the original's did (C3.4), and the director's tick takes or
///   holds the new message by it; where that capture is of the kind `not_directors` while the copy carries `handover`,
///   the new message binds none and goes by the direct route instead, as a first send would (CC-75).
/// - `POST /v1/chats` and `POST /v1/items/{id}/chat` with `{}`, the only body it takes without a `message_id`: the
///   chat of any session the fake's catalog lists, which stands for hera's: the sessions the log's items that are no
///   chat name, the served fleet's sessions and conductors and the manifest's `sessions` (422 `chat_unavailable` for
///   any other, a stored chat's included once nothing else lists its session, as hera's `session_chat` asks its
///   catalog first). The stored chat is returned as it stands; one made is logged once, out of the stream
///   (`done_for_now` with no reason, John's turn), its asker a conductor's or the fleet's row where the fleet lists
///   the session, and `created` is true then (C3.4). `{}` refuses an item whose
///   Chat is null or disabled, 422 `chat_unavailable`, and one whose Chat is held (via `router-chat` or `no-then-chat`),
///   409 `item_changed`; a `chat:` item opens itself and a steward question its steward's chat, which, when this call
///   makes it, is the one chat made in the stream: `open` in its `rest` run, as hera's `_open_chat` stores `new_chat`
///   (M24). Digest and `D-n undo` hold the steward's chat (M20), and a steward the served fleet does not list is 404
///   `not_a_steward`.
/// - `GET /v1/fleet`: the snapshot served (C3.7), which starts as the file the manifest's optional `fleet` names, and as
///   `fleet-slice1.json` for a manifest without one, so that every such manifest stands for a gateway before the dashboard:
///   `{fleet_rev, at, conductors}` alone. `setFleet` replaces it, and `emitFleetFrame` sends its `fleet` frame. It is
///   served as the catalog has it now (`served`): less the sessions a test dropped, with the rows a test listed, and,
///   once a test asks (`fleetFollowsClock`), with its `at` and what hera keeps reading moved to the clock.
/// - `GET /v1/sessions?ids=`, `/v1/sessions/{id}` and `/v1/stewards/{name}`, the fleet's three reads (C3.7), while the
///   snapshot served has `sessions`; without them each is 404 `not_found`, as an older gateway answers a path that is no
///   route of its. The on-screen read: the asked sessions the fleet lists, in the request's order, each once, with `said`,
///   `said_at` and `doing` from `fleet-reads.json`, `doing` `null` where the entry's `idle_work` says that its line is a
///   watcher's, a monitor's or a background shell's, and `as_of`, when the read behind `said` was made: now for a session
///   of a `reachable` host, the time of its last such read for one whose host no longer is, the entry's own `as_of`
///   where it writes one, and `null`, with no said line, for a session never read, one `fleet-reads.json` lacks among
///   them (`sessionRead`); no `ids`, more than 50, or an id out of C0.5's form is 400 `malformed`.
///   A session's detail: its row of the fleet, those four, its `doing` whatever its kind, and its `last_response`, and
///   `at` now; an id out of C0.5's form is 400 `malformed`, and one the fleet does not list 404 `session_not_listed`. A
///   steward's detail: its Conductor of the fleet with the `members` and `decisions` of `fleet-reads.json`, and its
///   `digest` only with `digest=1`, or, for a steward whose entry has `digest_asks`, what that list gives each such ask
///   in turn, a refusal among them; any other query is 400 `malformed`, and a name that is no steward of the fleet's 404
///   `not_a_steward`.
/// - `GET /v1/sessions/{id}/pane` (`pane.json`, captured now), and `/v1/router` and `/v1/builds`, which start as their
///   files: the router's head is a commit it does not list, one outside the six files, and the builds' diff is altered.
/// - `POST /v1/router/approve` and `/v1/builds/approve`: as hera judges the phone's (C3.5): the head alone, 409 `review_stale`
///   for another listed commit, 422 `unknown_commit` for any other, 422 `review_altered` while a diff is altered, 409
///   `already_approved`; one it takes moves the review on, as hera's does. The roster calls: 200. `POST /v1/presence`: 204.
///   `POST /v1/refresh`: 202. `POST /v1/pair`: 202 with the comparison code of C6.3.
///
/// An item leaves on the gateway's own evidence only when a test says so (`withdraws(_:_:)`; C1.8, C8.10, C8.12): the
/// item closes `resolved_elsewhere` with C1.5's reason, or `cleared` with `Hold ended {time}`; a hold still `held` that
/// took it is then dropped, its event `dropped` with the reason `resolved` and C11.2's line, which an answer's
/// `answer.receipt` carries too, in an event of the item ahead of the hold's, as hera writes them, but for a batch of
/// notices marked read, whose hold stays and marks the notices it still holds; and a later answer's 409
/// `already_answered` names the winner kept, the pane or one not known.
///
/// Anything scripted wins over all of it, and anything else is answered 404 `not_found`.
public final class FakeGateway: HTTPTransport, @unchecked Sendable {
    private let lock = NSLock()
    // Every access goes through `lock`.
    private var gateway: Gateway

    /// A gateway whose log is the events of the fixture `<fixture>.json` (`stream-basic`, the one the plan names). `now`
    /// stamps what the gateway stamps: `due_at`, `server_time`, `captured_at` and the events its writes append.
    public init(fixture: String = "stream-basic", now: @escaping @Sendable () -> Date) {
        gateway = Gateway(fixture: fixture, now: now)
    }

    /// Every request that reached the gateway, in order. An attempt that `fail` turned into a transport error is not one.
    public var requests: [HTTPRequest] {
        lock.withLock { gateway.requests }
    }

    /// How many of the streams `GET /v1/stream` opened are still open: a client that stopped its live loop holds none (M49).
    public var openStreams: Int {
        lock.withLock { gateway.streams.count }
    }

    /// Moves the gateway's time to `date`: every hold due by then takes effect, in the order of their due times, and a
    /// keepalive goes to every open stream.
    public func advance(to date: Date) {
        lock.withLock { gateway.advance(to: date) }
    }

    /// Appends `event`, a whole event as it travels, `{"seq": 1013, "at": "…", "type": "item", "data": {…}}`, to the log and
    /// pushes it to every open stream. Its `seq` must be above the log's head, and its `data` is kept as written. A malformed
    /// event is a mistake in the test and stops it.
    public func emit(_ event: String) {
        lock.withLock { gateway.emit(event) }
    }

    /// Replaces the snapshot `GET /v1/fleet` serves with `json`, a whole snapshot as it travels (C3.7). The three reads, the
    /// catalog and the conductors go on from it. It sends no frame: `emitFleetFrame` does. A snapshot that is no JSON is a
    /// mistake in the test and stops it.
    public func setFleet(_ json: String) {
        lock.withLock { gateway.fleet = parse(Data(json.utf8)) }
    }

    /// Whether the snapshot `GET /v1/fleet` serves follows the fake's clock, which it does not until a test asks: its
    /// `at` is then the clock's, and each source's `as_of`, each `reachable` host's and that host's sessions' are moved
    /// on by the time from the snapshot's own `at` to the clock, so that what hera keeps reading is no older than the
    /// fixture wrote it. An unreachable host's listing and its sessions' stay, as does every other time. Without it the
    /// snapshot's times stand as written however far the clock moves, which the tests that pin them rely on.
    public func fleetFollowsClock(_ follows: Bool = true) {
        lock.withLock { gateway.fleetFollowsClock = follows }
    }

    /// Sends the `fleet` frame (C2.4) to every open stream: `event: fleet` with `{"fleet_rev", "at"}`, the served
    /// snapshot's revision and the clock, its keys sorted as the fake writes every event's data, and no `id:`. It is no
    /// event of the log, so no sync serves it.
    public func emitFleetFrame() {
        lock.withLock { gateway.emitFleetFrame() }
    }

    /// Sets what the router does with the next Reply or held Chat whose hold falls due; after it, `recorded` again.
    public func nextTextOutcome(_ outcome: TextOutcome) {
        lock.withLock { gateway.textOutcome = outcome }
    }

    /// Sets what the direct route's next send ends as, a message's on a chat of route `conductor`, a Send again's or a No,
    /// then chat's text that the router did not type (C8.6, C2.2); after it, `sent` again.
    public func nextSendOutcome(_ outcome: SendOutcome) {
        lock.withLock { gateway.sendOutcome = outcome }
    }

    /// Has the router refuse the next plain answer to a card whose hold falls due, as `refusal` says (C8.2's table):
    /// the receipt and the item as a Reply's or a held Chat's refusal leaves them (`RouterRefusal`), `boxOpen` leaving
    /// the card `open` again. After it, `recorded` again. An answer to a declared poll or to a steward's question,
    /// neither of which the router carries, takes none of it.
    public func nextAnswerRefused(_ refusal: RouterRefusal) {
        lock.withLock { gateway.answerRefusal = refusal }
    }

    /// Sets what the direct route does with the next `ask:` item's answer whose hold falls due, the send of the chosen
    /// option's label (C8.12's table); after it, `recorded` again. An answer to any other item takes none of it.
    public func nextDeclaredAnswerOutcome(_ outcome: DeclaredAnswerOutcome) {
        lock.withLock { gateway.declaredOutcome = outcome }
    }

    /// The gateway withdraws the item `itemId` on its own evidence, now (C1.8, C8.10, C8.12), as `how` says
    /// (`Withdrawal`). The item closes, out of the stream, with C1.5's reason at now. Then a hold still `held` that took
    /// the item is dropped: an answer that the hold placed takes the receipt `dropped`, `resolved`, with C11.2's line,
    /// `Not sent: already answered in the pane` for `answeredInPane` and `Not sent` for the other two, held no more, and
    /// the hold's event follows, `dropped` with the reason `resolved` and the same line; an Undo of it is then 404
    /// `hold_not_found`. A batch of notices marked read keeps its hold, which marks the others when it falls due. A
    /// later answer's 409 `already_answered` names the winner kept: the pane for `answeredInPane`, one not known for
    /// `resolvedInSession`, each with no choice. An id the log lacks, or an item that is neither in the stream nor
    /// `held` by a hold still pending, is a mistake in the test and stops it.
    public func withdraws(_ itemId: String, _ how: Withdrawal) {
        lock.withLock { gateway.withdraws(itemId, how) }
    }

    /// The router's row settles the Reply or the held Chat that left the item `itemId` `awaiting_confirmation`, `recorded`
    /// (C8.2, C8.8 "A Reply or a held Chat settled from the row"): the item closes `answered`, and a held Chat's chat opens
    /// on the question. `typed` is what the row says of a No, then chat's text: `true`, the row's `with typed text`, writes
    /// John's message `sent`; `nil`, a row that cannot tell, writes it `held_uncertain`, never sent by the gateway (C3.3).
    /// An item that awaits no row is a mistake in the test and stops it.
    public func rowSettles(_ itemId: String, typed: Bool?) {
        lock.withLock { gateway.rowSettles(itemId, typed: typed) }
    }

    /// The session `session` completes its next turn (C2.2, C3.3): `text`, what it said, joins its chat as the agent's
    /// message, `format` `markdown`, with `ask` the question it ends with, or no message joins when it said nothing more
    /// (`nil`); each of John's messages that waited for a reply, sent by the direct route or typed by the router, turns
    /// `replied`; and the chat is John's turn, back in its run if it was done for now, asking `ask` with `quickReplies` as
    /// its chips. A message that joins ends the declaration of a chat whose `shape` is `declared`, as a message of John's
    /// that is sent does (C8.12); a turn that said nothing ends none. A session with no stored chat changes nothing.
    public func sessionReplies(_ session: String, text: String?, ask: String? = nil, quickReplies: [String] = []) {
        lock.withLock { gateway.sessionReplies(session, text: text, ask: ask, quickReplies: quickReplies) }
    }

    /// Sets what the router's row of the card `itemId` reads, which a Reply's and a held Chat's `choice` come from (C3.3,
    /// C8.1): the rows its snapshot marks, or a row that cannot be read. A card no test sets one for reads as its fixture
    /// implies (`RouterRow`).
    public func routerRow(of itemId: String, _ row: RouterRow) {
        lock.withLock { gateway.rows[itemId] = row }
    }

    /// The catalog, which the fake's stands for, no longer lists `session`, whatever items name it: its chat is no longer
    /// opened, a held Chat on a card of it is 422 `chat_unavailable`, and Send again of one of its messages 422
    /// `resend_needs_pane` (C3.3, C3.4). The fleet is of the same catalog (C3.7): the session leaves the served
    /// snapshot, its host's `listed` and the on-screen read, its detail is 404 `session_not_listed`, and a Conductor
    /// whose session it was is served with no `session_id` and no `chat_id`, not `running`, under its own name.
    public func catalogDrops(session: String) {
        lock.withLock { _ = gateway.unlisted.insert(session) }
    }

    /// The catalog now lists `session` with this row, as a listing of its host brings it (C1.2, CC-9), and the stored chat
    /// of the session follows it at once, as hera's does at its engine's next tick, in an `item` event when anything of it
    /// moved: a chat made with the route `pane` takes the direct route, the row's asker, `escapes.chat` enabled and no
    /// needs-pane mark; and its `positron` is the row's, in either direction, the chat withheld while it is Positron's
    /// (C1.6). Where the served fleet lists the session, its row there takes this title, tool, host and Positron mark
    /// too, and a session that was dropped is back in it.
    public func catalogLists(
        session: String, title: String, tool: String = "claude", host: String = "hera", positron: Bool = false
    ) {
        lock.withLock { gateway.catalogLists(session: session, title: title, tool: tool, host: host, positron: positron) }
    }

    /// The scanner pages a prose question of `session` (CC-9): it joins the session's chat as the agent's message, `format`
    /// `pane`, its text the page's `detail` and its `ask` the question, at the time of this asking, and the chat is John's
    /// turn, back in its run if it was done for now, asking `ask` with `quickReplies` as its chips. The same words asked
    /// again join the chat again, as a message of their own. A session the catalog does not list changes nothing.
    public func proseQuestion(session: String, detail: String, ask: String, quickReplies: [String] = []) {
        lock.withLock { gateway.proseQuestion(session: session, detail: detail, ask: ask, quickReplies: quickReplies) }
    }

    /// What hera captured at the acceptance of John's message or Send again `messageId`, its `message_id` or its
    /// `resend_id` (C3.4 "What the gateway captures"): the director's name for the message that the write named,
    /// `opening:<discussion>`, `answer:<event>`, `later:<discussion>:<digest>` or `shown:<discussion>:<digest>`, or
    /// `other`. `nil` for a write in a chat that no discussion binds, on which nothing is captured, for a Send again of
    /// a message of the direct route's, and for an id that no accepted write carries.
    public func captured(_ messageId: String) -> String? {
        lock.withLock { gateway.captures[messageId]?.name }
    }

    /// The kind of what hera captured at the acceptance of the write `messageId` (C3.4), by which the write is routed
    /// and `handover.held` counts: `own_discussion` or `another_discussion` for a name of the director's; and for the
    /// name `other`, `not_directors`, the one kind that goes by the direct route (CC-75), `not_newest`, `none`,
    /// `unknown` or `unnamed`. `nil` where `captured(_:)` is.
    public func capturedKind(_ messageId: String) -> String? {
        lock.withLock { gateway.captures[messageId]?.kind }
    }

    /// A row of the director's store makes a message in the discussion chat `chatId`, now (C8.3), and its `message_id` is
    /// returned. `source` is the key the gateway stores the message under, by which a capture names it: `disc:<discussion>`,
    /// a discussion's opening question; `reply:<event>`, the session's reply to the turn of that event;
    /// `later:<discussion>:<digest>`, a later message; `shown:<discussion>:<digest>`, a message shown after a hold. The
    /// message is the agent's, `format` `markdown`, with `text` and `ask`, its `binding` the discussion its source names,
    /// or the chat's for a reply; and the chat follows it as it follows any newest agent message: John's turn, back in its
    /// run if it was done for now, asking `ask` with `quickReplies` as its chips. A chat the log does not hold, one whose
    /// route is not `discussion`, and a source of no such form are mistakes in the test and stop it.
    @discardableResult
    public func discussionSays(
        _ chatId: String, source: String, text: String, ask: String? = nil, quickReplies: [String] = []
    ) -> String {
        lock.withLock { gateway.discussionSays(chatId, source: source, text: text, ask: ask, quickReplies: quickReplies) }
    }

    /// Forgets every hold that is no longer pending, as hera prunes a hold some time after it was applied, cancelled or
    /// dropped: a replay of the write that placed one then carries `due_at` `null` (C3.1), and its Undo finds no hold.
    public func pruneHolds() {
        lock.withLock { gateway.pruneHolds() }
    }

    /// Confirms the pairing at hera's terminal, so that `GET /v1/sync` stops answering 403 `device_pending`.
    public func confirmPairing() {
        lock.withLock { gateway.pairing = .confirmed }
    }

    /// Queues a response with `status` and `json` as its body, for the first request after it whose method is `method` and
    /// whose path starts with `path`. Responses are used once each, in the order they were queued, and a request they match
    /// gets nothing else.
    public func script(_ method: String, _ path: String, status: Int, json: String) {
        lock.withLock { gateway.scripted.append(Scripted(method: method, path: path, status: status, body: Data(json.utf8))) }
    }

    /// Makes the next `times` requests to `listener` fail with `error`, before the gateway sees them.
    public func fail(_ listener: Listener, with error: TransportError, times: Int) {
        lock.withLock { gateway.failures[listener, default: []] += Array(repeating: error, count: times) }
    }

    public func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
        let reply = try lock.withLock { try gateway.answer(request, via: listener) }
        return HTTPResponse(status: reply.status, body: reply.body, listener: listener)
    }

    /// `GET /v1/stream` stays open until the caller stops reading it. A scripted answer, or any other request, comes back as
    /// `ScriptedTransport` returns one: a 2xx body as its lines, any other status with its body and no lines.
    public func lines(_ request: HTTPRequest, via listener: Listener) async throws
        -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
    {
        let id = UUID()
        return try lock.withLock {
            try gateway.open(request, via: listener, as: id) { [weak self] in self?.closeStream(id) }
        }
    }

    private func closeStream(_ id: UUID) {
        lock.withLock { gateway.streams[id] = nil }
    }
}

/// What the router does with a Reply or a held Chat when its hold falls due (C8.2's table, C8.8's, C3.3).
public enum TextOutcome: Equatable, Sendable {
    /// `recorded`, the text typed, the write's baseline kept: a No, then chat's message `sent`, and the chat's turn the
    /// agent's until the session's next turn (`FakeGateway.sessionReplies`).
    case recorded
    /// `recorded` with `body_typed` false: a No, then chat's message goes by the direct route, `sending` and then as that
    /// send ends (`FakeGateway.nextSendOutcome`).
    case recordedNotTyped
    /// `recorded`, the text typed, with no baseline kept: a No, then chat's message is `held_no_reply` at once, and the
    /// chat's turn John's, since no reply can be matched (C2.2).
    case recordedNoBaseline
    /// `refused` with `draft_mismatch`: the draft did not verify and was cleared, nothing entered; the item is `open` again.
    case draftMismatch
    /// `unconfirmed`: the item is left `uncertain`.
    case unconfirmed
    /// `awaiting_confirmation`: the item waits, out of the stream, for its row to settle it (`FakeGateway.rowSettles`).
    case awaitingConfirmation
    /// `expired`, the dialog's own timer: the receipt `refused`, `not_sent`, `Not sent`, the item closed
    /// `resolved_elsewhere`, `Question gone`, John's text left on its answer (C8.8 "A dialog about to expire").
    case expired
    /// `refused` for another reason (`RouterRefusal`).
    case refused(RouterRefusal)
}

/// Why the router refused a Reply or a held Chat (C8.2's table, C8.8's), each with the receipt's code and line and what it
/// leaves of the item, as hera's `executors.router` maps it.
public enum RouterRefusal: Equatable, Sendable {
    /// `changed`: `That question changed or was answered locally. No input sent.`; the item `refused` in its run.
    case changed
    /// `session_changed`: `Changed in the pane: re-reading`; the item `refused`, marked `rereading`.
    case sessionChanged
    /// `label_mismatch`: `Labels differ: answer in the pane`; the item `refused`, its `needs_pane` mark that line.
    case labelMismatch
    /// `no_text_path`, the form no longer offering the row: the receipt's code `changed`; the item `refused`, marked
    /// `rereading`.
    case noTextPath
    /// `always_allow`: the receipt's code `not_sent`, `Not sent`; the item `refused`.
    case alwaysAllow
    /// `claimed`, another answer holding the row, in the pane with the option `key`, or unknown (`nil`): the receipt's
    /// text the winner's line, and the item following the row, `resolved_elsewhere`, `Answered in the pane`.
    case claimed(key: String?)
    /// `box_open`, AR1's guard on the app path (C8.2 step 9): pi-ask-user's box or Pi's input form is open in the
    /// session, over the question. The receipt's line is `Not sent: a box is open in the session; answer it there
    /// first`, and the item is `open` again in its run with no reason, its row `pending` still. Every op can end so,
    /// a card's plain answer among them (`FakeGateway.nextAnswerRefused`).
    case boxOpen
}

/// What a send of the direct route ends as (C8.6, C2.2, C11.4; hera's `executors.conductor.delivery_of`).
public enum SendOutcome: Equatable, Sendable {
    /// `sent`, `Sent; no reply matched yet`: the chat's turn is the agent's until its reply.
    case sent
    /// `sent`, `Queued; the session is working`: a working Claude session queued it.
    case queued
    /// `held_unsent`, `Not sent: a menu or a draft is open in the session`, with Send again.
    case notSentMenu
    /// `held_unsent`, `Not sent: the session is working`, with Send again.
    case notSentWorking
    /// `held_unsent`, `Held: nothing sent`, with Send again: the session changed before anything was typed.
    case sessionChanged
    /// `held_uncertain`, `Held: input may have landed; check the session`.
    case uncertain
    /// `session_stopped`, `Session stopped {time}; your message was not sent`.
    case sessionStopped
    /// `refused`, `Not sent`.
    case refused
}

/// What the direct route does with a declared poll's answer when its hold falls due: the send of the chosen option's
/// label into the session (C8.12's table), each with the receipt and what it leaves of the `ask:` item.
public enum DeclaredAnswerOutcome: Equatable, Sendable {
    /// Sent: the receipt `recorded`, `✓ Recorded`; the item `answered`, `Answered {key} · {secs} s`.
    case recorded
    /// Queued behind a working session's turn, or any other outcome that may have typed: the receipt `uncertain`,
    /// `Uncertain: check the session`; the item `uncertain` in its run, never retried.
    case uncertain
    /// Nothing typed: the receipt `refused`, `not_sent`, `Not sent`; the item back `open` in its run, with no reason.
    case notSent
    /// The response that asked changed: the receipt `refused`, `changed`, `That question changed or was answered locally.
    /// No input sent.`; the item `refused`, its question gone, out of the stream, with the reason `refused`. A later
    /// answer to it is then 409 `already_answered`, its winner not known, and takes no outcome.
    case changed
}

/// How the gateway withdraws an item on its own evidence (C1.8), which `FakeGateway.withdraws(_:_:)` stands for.
public enum Withdrawal: Equatable, Sendable {
    /// Rule 7, the transcript watch: `resolved_elsewhere`, `Answered in the pane`; the winner the pane, with no choice.
    case answeredInPane
    /// Rule 5, a declared question's session moved on (C8.12): `resolved_elsewhere`, `Resolved in the session`, or for
    /// a chat `Answered in the pane`, its declaration ended; no winner is known.
    case resolvedInSession
    /// Rule 6, a held page's hold ended (C8.10): `cleared`, `Hold ended {time}`, the time in hera's zone.
    case holdEnded
}

/// What the router's row of a card reads when a Reply or a held Chat is taken (C3.3, C8.1), which the fake has no store
/// of: a test sets it (`FakeGateway.routerRow(of:_:)`). A `qna:` card none is set for reads as its fixture implies: "Type
/// something." the row after its options, "Chat about this" the one after that, and the dialog's No its last option whose
/// label begins `No`, else its last.
public enum RouterRow: Equatable, Sendable {
    /// The row cannot be read: 409 `item_changed`.
    case unreadable
    /// The numbers of the rows the snapshot marks: `escapes.text`, `escapes.chat` and `one_time.no`, `nil` for one it does
    /// not mark, for which the call that needs it is 409 `item_changed`.
    case marks(text: String?, chat: String?, no: String?)
}

// MARK: - The gateway's state

private struct Scripted {
    let method: String
    let path: String
    let status: Int
    let body: Data
}

private struct Reply {
    let status: Int
    let body: Data
}

/// A refusal, as C0.6's body.
private struct Refusal: Error {
    let reply: Reply
}

private enum PairingState {
    case unpaired, pending, confirmed
}

/// One entry of the event log (C2.1).
private struct LoggedEvent {
    let seq: Int
    let at: WireTime
    let type: String
    let data: JSONValue

    var json: JSONValue {
        obj(["seq": num(seq), "at": stamp(at), "type": .string(type), "data": data])
    }

    /// The stream's frame (C2.4): `id:`, `event:`, `data:` with the whole event on one line, and the empty line that ends it.
    var frame: [String] {
        ["id: \(seq)", "event: \(type)", "data: " + String(decoding: CanonicalJSON.encode(json), as: UTF8.self), ""]
    }
}

/// A write that waits out its hold (C3.1, C2.3).
private struct HoldRecord {
    enum Effect {
        case answer(key: String)
        case read(code: String, text: String)
        case unread
        case readBatch
        case done
        case message(chatId: String, messageId: String)
        /// A Reply (C3.3).
        case reply
        /// A held Chat (C3.3): the session's chat, whether it is a No, then chat, the row the router chooses, John's text.
        case heldChat(chatId: String, noThenChat: Bool, key: String, text: String?)
        /// Send again (C3.4): the new message `messageId` of `chatId`, and the `original` it sends again.
        case resend(chatId: String, messageId: String, original: String)
        case nothing
    }

    let id: String
    let op: String
    let target: String
    var targets: [String]?
    let dueAt: WireTime
    var state = "held"
    let effect: Effect
    /// Each item the write took `held`, by its id, as it was before: undoing the hold puts each back (hera's `prior_state`,
    /// F26). An answer's item, a Reply's, a held Chat's, a Mark read's, a batch's notices and a Done's chat.
    var before: [String: JSONValue] = [:]
    var answerId: String?
    var messageId: String?
    /// The receipt's text and code while the hold lasts: an answer's, a Reply's or a held Chat's.
    var heldText: String?
    var heldCode: String?
    /// An answer's, a Reply's or a held Chat's receipt once its hold took effect, as its outcome left it, or once the
    /// hold was dropped because its item closed on outside evidence (`closeOnEvidence`).
    var settled: JSONValue?
    /// An answer's tap, from which its `Answered {key} · {secs} s` counts (M22), and whether it came from the outbox, which
    /// its `Sending` line says.
    var givenAt: WireTime?
    var outbox = false
    /// When it was placed, at which a write that holds an item and is no answer wins it (hera's `_write_holding`).
    var placedAt = WireTime(millis: 0)
    /// C2.3's Reason of a hold that was dropped.
    var dropReason: JSONValue = .null

    init(op: String, target: String, dueAt: WireTime, effect: Effect) {
        id = Ids.newUUID()
        self.op = op
        self.target = target
        self.dueAt = dueAt
        self.effect = effect
    }

    /// The target and a batch's targets, each once, in their order.
    var named: [String] {
        var seen: Set<String> = []
        return ([target] + (targets ?? [])).filter { seen.insert($0).inserted }
    }
}

/// What hera captures at the acceptance of a write in a chat that a discussion binds (C3.4): the director's name for
/// the message named, or `other`; that message's id where the write named an agent message of the chat; and the kind,
/// by which the write is routed and the log counts (C8.4).
private struct Capture {
    let name: String
    let named: String?
    let kind: String
}

/// A pattern matched against the whole string, as hera's `fullmatch`. `NSRegularExpression` and not `Regex`: a `Regex`
/// is not `Sendable`, so Swift 6 refuses it as a static constant.
private struct WholeMatch {
    private let regex: NSRegularExpression

    /// `\A` and `\z`, not `^` and `$`: `$` also matches before a final line break.
    init(_ pattern: String) {
        regex = try! NSRegularExpression(pattern: "\\A(?:\(pattern))\\z")
    }

    func matches(_ string: String) -> Bool {
        regex.firstMatch(in: string, range: NSRange(location: 0, length: string.utf16.count)) != nil
    }
}

/// What an `answer_id` or a `message_id` was accepted with, and the hold it made (C3.1, CC-18).
private struct Binding {
    /// The call that bound the id: a replay is of the same call (hera's `replay_bound`).
    let op: String
    let tuple: JSONValue
    let holdId: String
}

/// The text set of C1.6 for the Positron item of the fixture.
private struct PositronText {
    let id: String
    let title: String
    let ask: String
    let context: String?
    let options: JSONValue
}

private struct Gateway {
    /// The device that is paired, and that every write of the app comes from (the id of the plan's `TestIdentity`).
    static let deviceId = "7c1e2b9a40d3"
    /// The leaf pin of vector P1, which the comparison code of a pairing covers.
    static let pin = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
    /// hera's zone, which composes the times in the gateway's lines (C11.0).
    static let zone = TimeZone(identifier: "America/Los_Angeles")!

    let now: @Sendable () -> Date
    var requests: [HTTPRequest] = []
    var scripted: [Scripted] = []
    var failures: [Listener: [TransportError]] = [:]
    var streams: [UUID: AsyncThrowingStream<String, any Error>.Continuation] = [:]
    /// When the last pane was captured, which the next capture follows.
    var lastPaneCapture: Date?
    var pairing = PairingState.unpaired
    /// What the router does with the next Reply or held Chat whose hold falls due.
    var textOutcome = TextOutcome.recorded
    /// What the direct route's next send ends as.
    var sendOutcome = SendOutcome.sent
    /// What the direct route does with the next `ask:` item's answer whose hold falls due.
    var declaredOutcome = DeclaredAnswerOutcome.recorded
    /// How the router refuses the next plain answer to a card whose hold falls due; `nil` records it.
    var answerRefusal: RouterRefusal?
    /// The answers typed into a steward's session that it has not applied yet, by the `stq:` item's id: the hold that
    /// placed each, its letter and its tap. The engine's next tick has the steward apply them (`tick`).
    var stewardSent: [String: (holdId: String, key: String, given: WireTime)] = [:]
    /// The winner of each item that closed on outside evidence without its own answer, by item id (`closeOnEvidence`):
    /// what a later answer's 409 names, whatever answer the item still carries (C3.1, C1.8, C8.12), for as long as the
    /// item stays out of the stream: one that comes back into its run, by a write of the fake's or an event a test
    /// emits, has it no longer (`add`).
    var winners: [String: JSONValue] = [:]
    /// The chats whose recorded held Chat waits for the session's next turn, its continuation poll (C3.3), by chat id.
    var continuations: Set<String> = []
    /// John's messages that wait for a reply, `sent` by the direct route or typed by the router, by chat id, in the order
    /// they were sent (hera's `conductor_sends` in state `sent`).
    var waiting: [String: [String]] = [:]
    /// The words of each message of a Positron chat, by chat id and message id, which its events withhold and the chat's
    /// messages serve (C1.6).
    var words: [String: [String: JSONValue]] = [:]

    var log: [LoggedEvent]
    /// Each item's context, which only `GET /v1/items/{id}` carries.
    let contexts: [String: String]
    let counts: JSONValue
    let health: JSONValue
    let positron: PositronText?
    /// The manifest's `sessions`, each `{"session_id", "title", "host", "tool"}`: sessions hera's catalog lists that no item of
    /// the log names.
    let sessions: [JSONValue]
    /// The chats the manifest logs, whose messages `chat-messages.json` holds (`messageList`; M3).
    let manifestChats: Set<String>
    /// The snapshot `GET /v1/fleet` serves (C3.7): the file the manifest's `fleet` names, `fleet-slice1.json` for a manifest
    /// without one, until `setFleet` replaces it.
    var fleet: JSONValue

    var holds: [String: HoldRecord] = [:]
    var holdOrder: [String] = []
    /// The escapes each item had before it closed, by its id, which the tick after it comes back gives it again
    /// (`closing`, `shapeAgain`): the fake's stand-in for the shaper that hera's engine runs on the item's source.
    var escapesBeforeClose: [String: JSONValue] = [:]
    var bindings: [String: Binding] = [:]
    /// The holds hera no longer stores, by id (`pruneHolds`): kept here only for what a replay still answers (C3.1).
    var pruned: Set<String> = []
    /// What each card's router row reads, by item id, where a test set it (`RouterRow`).
    var rows: [String: RouterRow] = [:]
    /// The sessions the catalog no longer lists, whatever names them (`FakeGateway.catalogDrops(session:)`).
    var unlisted: Set<String> = []
    /// Whether the served snapshot's `at` and the times of what hera keeps reading follow the clock
    /// (`FakeGateway.fleetFollowsClock`).
    var fleetFollowsClock = false
    /// How many asks for each steward's DIGEST.md the fake has answered, by the steward's name (`stewardDetail`).
    var digestAsks: [String: Int] = [:]
    /// When the said read last read each session whose `fleet-reads.json` entry writes no `as_of` of its own, by session
    /// id (`sessionRead`): the clock at the last on-screen read or detail that named it while its host was reachable.
    var saidReadAt: [String: WireTime] = [:]
    /// The catalog's row of each session a test listed (`FakeGateway.catalogLists`), by session id: `{"session_id",
    /// "title", "host", "tool"}`, as the manifest's `sessions` hold them, and whether its group and host make it
    /// Positron's.
    var listed: [String: (row: JSONValue, positron: Bool)] = [:]
    /// Each chat that turned Positron as it was before, by chat id, for what its withheld form no longer holds when it
    /// turns back.
    var personalForms: [String: JSONValue] = [:]
    /// The items back in their run after a close, whose escapes fail closed until the engine's next tick shapes them again
    /// (C1.2), by id; `escapesBeforeClose` keeps what that tick gives back.
    var awaitingShape: Set<String> = []
    /// The originals a Send again stands for, by `message_id`: one accepted whose hold was neither undone nor dropped
    /// (hera's `sent_again`; C3.4).
    var sentAgain: Set<String> = []
    /// The source key of each agent message that a row of the director's store made, by `message_id` (C8.3):
    /// `disc:<discussion>`, `reply:<event>`, `later:<discussion>:<digest>` or `shown:<discussion>:<digest>`, as a
    /// manifest's message entry names it (`source`) or `discussionSays` gives it. No served form carries it, the wire's
    /// message having no such field.
    var sources: [String: String] = [:]
    /// Whether the approved copy carries the handover (C8.9): the manifest's
    /// `health.router_copy.capabilities.handover` is `true`.
    let handover: Bool
    /// What hera captured at the acceptance of each write in a chat that a discussion binds, by the write's id, a
    /// `message_id` or a `resend_id` (C3.4): the director's name for the message named, or `other`, that message's id
    /// where the write named an agent message of the chat, and the capture's kind (`Capture`).
    var captures: [String: Capture] = [:]
    /// The writes that go by the direct route in a chat that a discussion binds, by the write's id (C3.4, CC-75): a
    /// message whose capture is of the kind `not_directors`, accepted while the copy carries the handover.
    var directed: Set<String> = []
    /// The discussion turns `saved` that the director has not bound yet, in the order saved (`directorBinds`).
    var unbound: [(chatId: String, messageId: String)] = []
    /// John's text of a held Reply or a No, then chat on a Positron item, by item id, which no stored or pushed form
    /// carries and the calls that return the text set serve (C1.6).
    var answerTexts: [String: (answerId: String, text: String)] = [:]
    var approvals = 0
    /// The name the pairing gave this device, by which a 409 `already_answered` names it (C11.1).
    var deviceName = "iPhone"
    /// The two reviews as `GET /v1/router` and `GET /v1/builds` serve them now, by name: their files at first, then as each
    /// approval leaves them (M45). The router's lists two optional copy files, each of which one side lacks, with `null` for
    /// that side's hash (C3.2): one HEAD adds, and one the approved copy holds that HEAD has dropped.
    var reviews: [String: JSONValue]

    /// Reads the fixture's manifest: its events, each the item of a file with the event's `seq` as its own (C1.1), and the
    /// context moved out of the snapshot (C2.1) and kept for the call that returns it; its `messages`, each a message of
    /// `chat-messages.json` named by its id, logged as a `message` event at the message's `at` (C2.2; M46), and, where
    /// the entry has a `source`, the key the director's row made it under, kept aside by the message's id (`sources`);
    /// its optional `sessions`, which the fake's catalog lists beside the sessions of its items and of the fleet; its
    /// optional `fleet`, the name of the snapshot file it serves; and whether its copy carries the handover (`handover`).
    init(fixture: String, now: @escaping @Sendable () -> Date) {
        self.now = now
        reviews = ["router": parse(Fixtures.data("router")), "builds": parse(Fixtures.data("builds"))]
        let manifest = parse(Fixtures.data(fixture))
        guard let entries = manifest["events"]?.arrayValue, let counts = manifest["counts"] else {
            preconditionFailure("FakeGateway: \(fixture).json holds no events and counts")
        }
        var log: [LoggedEvent] = []
        var contexts: [String: String] = [:]
        var chats: Set<String> = []
        for entry in entries {
            let item = parse(Fixtures.data(entry["item"]?.stringValue ?? ""))
            guard let seq = entry["seq"]?.intValue, let id = item["id"]?.stringValue,
                  let at = item["since"]?.stringValue.flatMap(WireTime.init(string:))
            else { preconditionFailure("FakeGateway: \(fixture).json has an event that names no item file") }
            if item["chat"]?.isNull == false { chats.insert(id) }
            contexts[id] = item["context"]?.stringValue
            log.append(LoggedEvent(seq: seq, at: at, type: "item", data: item.setting("seq", num(seq)).setting("context", .null)))
        }
        let messages = parse(Fixtures.data("chat-messages"))["messages"]?.arrayValue ?? []
        for entry in manifest["messages"]?.arrayValue ?? [] {
            guard let seq = entry["seq"]?.intValue, let message = messages.first(where: { $0["message_id"] == entry["message"] }),
                  let at = message["at"]?.stringValue.flatMap(WireTime.init(string:))
            else { preconditionFailure("FakeGateway: \(fixture).json names a message chat-messages.json does not hold") }
            log.append(LoggedEvent(seq: seq, at: at, type: "message", data: message.setting("seq", num(seq))))
            if let id = message["message_id"]?.stringValue { sources[id] = entry["source"]?.stringValue }
        }
        log.sort { $0.seq < $1.seq }
        self.log = log
        self.contexts = contexts
        self.counts = counts
        health = manifest["health"] ?? .null
        handover = health["router_copy"]?["capabilities"]?["handover"] == .bool(true)
        sessions = manifest["sessions"]?.arrayValue ?? []
        manifestChats = chats
        fleet = parse(Fixtures.data(manifest["fleet"]?.stringValue ?? "fleet-slice1"))
        let text = parse(Fixtures.data("positron-text"))
        positron = text["id"]?.stringValue.map {
            PositronText(id: $0, title: text["title"]?.stringValue ?? "", ask: text["ask"]?.stringValue ?? "",
                         context: text["context"]?.stringValue, options: text["options"] ?? .array([]))
        }
    }

    var head: Int {
        log.last?.seq ?? 0
    }

    var currentTime: WireTime {
        WireTime(date: now())
    }

    // MARK: Requests

    /// Records the request and answers it: a failure queued for `listener` first, which the gateway never sees; then a
    /// scripted response; then the gateway's own behaviour.
    mutating func answer(_ request: HTTPRequest, via listener: Listener) throws -> Reply {
        try failIfQueued(for: listener)
        requests.append(request)
        return takeScripted(for: request) ?? handle(request)
    }

    mutating func open(
        _ request: HTTPRequest, via listener: Listener, as id: UUID, onClose: @escaping @Sendable () -> Void
    ) throws -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>) {
        try failIfQueued(for: listener)
        requests.append(request)
        let reply: Reply
        if let scripted = takeScripted(for: request) {
            reply = scripted
        } else if request.method == "GET" && request.path == "/v1/stream" {
            let after: Int
            do throws(Refusal) {
                if pairing == .pending { throw pendingRefusal }
                after = try count(Query(request.query), "after")
                try checkCursor(after)
            } catch {
                return (error.reply.status, error.reply.body, AsyncThrowingStream { $0.finish() })
            }
            // The replay, then a `counts` frame and a `health` frame, as hera's stream sends them after it (C2.4; M23); the
            // fake's counts and health never change, so neither is sent again.
            var replay = log.filter { $0.seq > after }.flatMap(\.frame)
            replay += ["event: counts", "data: " + String(decoding: CanonicalJSON.encode(counts), as: UTF8.self), ""]
            if !health.isNull {
                replay += ["event: health", "data: " + String(decoding: CanonicalJSON.encode(health), as: UTF8.self), ""]
            }
            let stream = AsyncThrowingStream<String, any Error> { continuation in
                replay.forEach { continuation.yield($0) }
                streams[id] = continuation
                continuation.onTermination = { _ in onClose() }
            }
            return (200, nil, stream)
        } else {
            reply = notFound.reply
        }
        guard (200..<300).contains(reply.status) else { return (reply.status, reply.body, AsyncThrowingStream { $0.finish() }) }
        let text = String(decoding: reply.body, as: UTF8.self)
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false).dropLast()
        return (reply.status, nil, AsyncThrowingStream { continuation in
            lines.forEach { continuation.yield(String($0)) }
            continuation.finish()
        })
    }

    private mutating func failIfQueued(for listener: Listener) throws {
        if let error = failures[listener]?.first {
            failures[listener]?.removeFirst()
            throw error
        }
    }

    private mutating func takeScripted(for request: HTTPRequest) -> Reply? {
        guard let index = scripted.firstIndex(where: { $0.method == request.method && request.path.hasPrefix($0.path) }) else {
            return nil
        }
        let response = scripted.remove(at: index)
        return Reply(status: response.status, body: response.body)
    }

    private mutating func handle(_ request: HTTPRequest) -> Reply {
        do throws(Refusal) {
            return try route(request)
        } catch {
            return error.reply
        }
    }

    /// The call of C3 that `request` is, with the ids of its path.
    private mutating func route(_ request: HTTPRequest) throws(Refusal) -> Reply {
        let segments = request.path.split(separator: "/").map { String($0).removingPercentEncoding ?? String($0) }
        func path(_ pattern: String) -> [String]? {
            let expected = pattern.split(separator: "/").map(String.init)
            guard expected.count == segments.count else { return nil }
            var ids: [String] = []
            for (want, got) in zip(expected, segments) {
                if want == "*" { ids.append(got) } else if want != got { return nil }
            }
            return ids
        }
        let query = Query(request.query)
        switch request.method {
        case "GET":
            if path("v1/sync") != nil { return try sync(query) }
            if path("v1/items") != nil { return try items(query) }
            if let ids = path("v1/items/*") { return try item(ids[0]) }
            if path("v1/history") != nil { return try history(query) }
            if let ids = path("v1/chats/*/messages") { return try messages(chat: ids[0], query) }
            // The fleet's three reads are routes only of a gateway whose snapshot has `sessions` (C3.7 "An older gateway").
            if fleet["sessions"]?.arrayValue != nil {
                if path("v1/sessions") != nil { return try sessionsRead(query) }
                if let ids = path("v1/sessions/*") { return try sessionDetail(ids[0]) }
                if let ids = path("v1/stewards/*") { return try stewardDetail(ids[0], query: request.query) }
            }
            if let ids = path("v1/sessions/*/pane") { return pane(session: ids[0]) }
            if path("v1/fleet") != nil { return reply(200, served) }
            if path("v1/router") != nil { return reply(200, reviews["router"] ?? .null) }
            if path("v1/builds") != nil { return reply(200, reviews["builds"] ?? .null) }
        case "POST":
            if path("v1/pair") != nil { return try pair(request) }
            if path("v1/presence") != nil { return Reply(status: 204, body: Data()) }
            if path("v1/refresh") != nil {
                return reply(202, obj(["request_id": .string(Ids.newUUID()), "requested_at": stamp(currentTime)]))
            }
            if path("v1/router/approve") != nil { return try approve(request, review: "router") }
            if path("v1/builds/approve") != nil { return try approve(request, review: "builds") }
            if let ids = path("v1/devices/*/approve") { return device(ids[0], revoked: false) }
            if let ids = path("v1/devices/*/revoke") { return device(ids[0], revoked: true) }
            if path("v1/breaker/reset") != nil {
                return reply(200, obj(["breaker": obj(["tripped": .bool(false), "since": .null, "cause": .null])]))
            }
            if let ids = path("v1/items/*/answer") { return try answerItem(ids[0], request) }
            if let ids = path("v1/items/*/read") { return try readItem(ids[0], request) }
            if path("v1/items/read") != nil { return try readBatch(request) }
            if let ids = path("v1/items/*/more") { return try stewardCall("more", ids[0], request) }
            if let ids = path("v1/items/*/drop") { return try stewardCall("drop", ids[0], request) }
            if let ids = path("v1/items/*/reply") { return try replyItem(ids[0], request) }
            if let ids = path("v1/chats/*/messages/*/resend") { return try resend(chat: ids[0], message: ids[1], request) }
            if let ids = path("v1/items/*/chat") { return try chat(fromItem: ids[0], request) }
            if path("v1/chats") != nil { return try openChat(request) }
            if let ids = path("v1/chats/*/messages") { return try postMessage(chat: ids[0], request) }
            if let ids = path("v1/chats/*/done") { return try done(ids[0], request) }
            if let ids = path("v1/stewards/*/digest") { return try digest(ids[0], request) }
            if let ids = path("v1/decisions/*/*/undo") { return try undoDecision(ids[0], ids[1], request) }
        case "DELETE":
            if let ids = path("v1/holds/*") { return try cancelHold(ids[0]) }
        default:
            break
        }
        throw notFound
    }

    // MARK: Time

    mutating func advance(to date: Date) {
        tick(at: WireTime(date: date))
        applyDue(upTo: WireTime(date: date))
        push([": keepalive \(WireTime(date: date).string)", ""])
    }

    mutating func emit(_ text: String) {
        let event = parse(Data(text.utf8))
        guard let seq = event["seq"]?.intValue, seq > head, let at = event["at"]?.stringValue.flatMap(WireTime.init(string:)),
              let type = event["type"]?.stringValue, let data = event["data"]
        else { preconditionFailure("FakeGateway.emit: not an event whose seq follows the log's head \(head)") }
        add(LoggedEvent(seq: seq, at: at, type: type, data: data))
    }

    /// The `fleet` frame (C2.4, CC-52) to every open stream: the served snapshot's revision and the clock, and no `id:`.
    func emitFleetFrame() {
        let frame = obj(["fleet_rev": fleet["fleet_rev"] ?? .null, "at": stamp(currentTime)])
        push(["event: fleet", "data: " + String(decoding: CanonicalJSON.encode(frame), as: UTF8.self), ""])
    }

    /// Takes effect every hold that is due by `time`, the earliest first.
    private mutating func applyDue(upTo time: WireTime) {
        let due = holdOrder.enumerated().filter { holds[$0.element]!.state == "held" && holds[$0.element]!.dueAt <= time }
        for (_, id) in due.sorted(by: { (holds[$0.element]!.dueAt, $0.offset) < (holds[$1.element]!.dueAt, $1.offset) }) {
            apply(id)
        }
    }

    // MARK: The log

    /// Appends `event` to the log and pushes it to every open stream. An item that the event carries in the stream
    /// again is no longer the close's that kept a winner for it (`winners`): the winner goes, so that a later 409 names
    /// whoever decides the item from here on, as hera names a winner from the item as it stands (`_winner`).
    private mutating func add(_ event: LoggedEvent) {
        if event.type == "item", event.data["stream"]?.isNull == false, let id = event.data["id"]?.stringValue {
            winners[id] = nil
        }
        log.append(event)
        push(event.frame)
    }

    private mutating func append(_ type: String, _ data: JSONValue, at: WireTime) {
        add(LoggedEvent(seq: head + 1, at: at, type: type, data: data))
    }

    private func push(_ lines: [String]) {
        for continuation in streams.values {
            lines.forEach { continuation.yield($0) }
        }
    }

    /// The newest snapshot of the item `id`.
    private func snapshot(_ id: String) -> JSONValue? {
        log.last { $0.type == "item" && $0.data["id"]?.stringValue == id }?.data
    }

    /// The newest snapshot of each item, in the order of the events that carry them.
    private var snapshots: [JSONValue] {
        var newest: [String: Int] = [:]
        for (index, event) in log.enumerated() where event.type == "item" {
            if let id = event.data["id"]?.stringValue { newest[id] = index }
        }
        return newest.values.sorted().map { log[$0].data }
    }

    /// Appends the item `id` as `change` makes it, with its next `rev` and the new event's `seq`, and the escapes its new
    /// state gives it (`closing`).
    private mutating func changeItem(_ id: String, at: WireTime, _ change: (JSONValue) -> JSONValue) {
        guard let current = snapshot(id) else { return }
        let changed = closing(change(current), from: current)
        append("item", next(changed, after: current), at: at)
    }

    /// C1.2's states in which an item keeps the escapes it has (hera's `lifecycle.ESCAPES_KEPT`).
    private static let escapesKept: Set<String> = ["open", "refused", "uncertain", "held", "sending", "awaiting_confirmation"]

    /// `changed`, the next version of `current`, with the escapes its state gives it (C1.2; S1). An item that leaves the
    /// states that keep their escapes takes a closed item's, as hera's `lifecycle.close` gives them
    /// (`escapes.closed_escapes`): no Reply, and its Chat, where it has one, its session's chat, unheld
    /// (`sessionChatEscape`), so that the history's Chat never places a held Chat on a menu or a dialog that is gone. An
    /// item that comes back into those states, as Mark unread brings it back `open`, does not take back at once the
    /// escapes it had: they fail closed (`reopenedEscapes`) until the engine's next tick shapes the item again
    /// (`shapeAgain`), which gives it those it had before the close. A chat keeps its own.
    private mutating func closing(_ changed: JSONValue, from current: JSONValue) -> JSONValue {
        guard changed["chat"]?.isNull != false, let id = changed["id"]?.stringValue else { return changed }
        let kept = Self.escapesKept.contains(current["state"]?.stringValue ?? "")
        let keeps = Self.escapesKept.contains(changed["state"]?.stringValue ?? "")
        if kept, !keeps, let escapes = changed["escapes"] {
            // One closed again before the tick that would have shaped it keeps what it had before its first close.
            if !awaitingShape.contains(id) { escapesBeforeClose[id] = current["escapes"] }
            awaitingShape.remove(id)
            var closed = escapes.setting("reply", .null)
            if escapes["chat"]?.isNull == false {
                closed = closed.setting("chat", sessionChatEscape(changed["asker"]?["session_id"]?.stringValue))
            }
            return changed.setting("escapes", closed)
        }
        if !kept, keeps {
            // An item the log held closed from the start has no escapes the fake knows to give back: its own stay failed
            // closed, as hera's would until its source shaped it.
            if escapesBeforeClose[id] != nil { awaitingShape.insert(id) }
            return changed.setting("escapes", Self.reopenedEscapes(changed))
        }
        return changed
    }

    /// An escape the form offers and no route carries: present, disabled, `via` null (C1.2).
    private static let off = obj(["enabled": .bool(false), "via": .null, "reason": .string("Needs the pane for now")])

    /// The escapes of `item` back in its run after a close gave it a closed item's (hera's `escapes.reopened_escapes`):
    /// an item with no Chat keeps them; a router card takes its form's with no route to carry them, no Reply for a
    /// permission dialog or a prose yes/no, else Reply and Chat present and disabled; a declared question's `ask:`
    /// item, which never has a Reply, keeps none, its Chat present and disabled until the tick serves it as its
    /// session's chat again (C1.2; F4 of phase 2D's whole-branch review); any other item has both present and
    /// disabled.
    private static func reopenedEscapes(_ item: JSONValue) -> JSONValue {
        guard let escapes = item["escapes"], escapes["chat"]?.isNull == false else { return item["escapes"] ?? .null }
        let id = item["id"]?.stringValue ?? ""
        let textByChat = ["permission", "prose-yesno"].contains(item["source"]?.stringValue ?? "")
        let noReply = id.hasPrefix("ask:") || (id.hasPrefix("qna:") && textByChat)
        return escapes.setting("reply", noReply ? .null : off).setting("chat", off)
    }

    /// The engine's tick, at `time`: each item back in its run since the last one is shaped again, taking the escapes it
    /// had before its close (C1.2), in an `item` event; each stored chat follows the catalog's row of its session
    /// (`followCatalog`; CC-9); each answer typed into a steward's session since the last one is applied, the
    /// steward's turn having come (`stewardApplies`); and, where the copy carries the handover, the director takes or
    /// holds each discussion turn `saved` since the last one (`directorBinds`).
    private mutating func tick(at time: WireTime) {
        stewardApplies(at: time)
        directorBinds(at: time)
        for id in awaitingShape.sorted() {
            awaitingShape.remove(id)
            guard let escapes = escapesBeforeClose.removeValue(forKey: id),
                  Self.escapesKept.contains(snapshot(id)?["state"]?.stringValue ?? "")
            else { continue }
            changeItem(id, at: time) { $0.setting("escapes", escapes) }
        }
        for chat in snapshots where chat["chat"]?.isNull == false {
            if let id = chat["id"]?.stringValue, id.hasPrefix("chat:") { followCatalog(id, at: time) }
        }
    }

    /// The steward applies each answer typed into its session (§12.4 B, step 4, C1.2; hera's `executors.steward.settle`,
    /// `_applied`): the item, `sending` still under that answer, closes `answered`, its reason C1.5's `Answered {key} ·
    /// {secs} s`, counted from the tap, and the answer's receipt is `applied`, `✓ Applied`. One that is no longer so,
    /// closed meanwhile or answered again, is left as it is.
    private mutating func stewardApplies(at time: WireTime) {
        for id in stewardSent.keys.sorted() {
            guard let sent = stewardSent.removeValue(forKey: id), let item = snapshot(id),
                  item["state"]?.stringValue == "sending", item["answer"]?["receipt"]?["state"]?.stringValue == "sent",
                  item["answer"]?["answer_id"]?.stringValue == holds[sent.holdId]?.answerId
            else { continue }
            let secs = max(0, Int(((Double(time.millis - sent.given.millis)) / 1000).rounded()))
            let receipt = receiptJSON("applied", text: "✓ Applied", at: time)
            changeItem(id, at: time) {
                Self.closed($0, "answered", reasonJSON("answered", "Answered \(sent.key) · \(secs) s", at: time))
                    .setting(["answer", "receipt"], receipt)
            }
            holds[sent.holdId]?.settled = receipt
        }
    }

    /// The director's tick (C8.4 "A turn handed over with what the chat showed"), only where the copy carries the
    /// handover (C8.9): each discussion turn still `saved`, a message's or a Send again's, in the order saved. N is the
    /// newest, by `at` and then `seq`, of the chat's agent messages that have a source and whose `binding` is the turn's
    /// own. Where the turn's capture is no `other` and the message it named is N, the director takes the turn: `sent`,
    /// C11.4's `Sent {time_s}` at `time` in hera's zone, `sent_at` that time, `saved_at` kept. Any other it holds before
    /// its send: `held_unsent`, `Held: nothing sent`, with Send again. Either way the message alone changes: the fake
    /// types nothing, and the session's reply and the message shown after a hold are a test's to bring
    /// (`discussionSays`). Without the marker nothing is bound and each turn stays `saved`.
    private mutating func directorBinds(at time: WireTime) {
        guard handover else { return }
        let turns = unbound
        unbound = []
        for turn in turns {
            guard let saved = message(turn.chatId, turn.messageId), saved["delivery"]?["state"]?.stringValue == "saved" else {
                continue
            }
            let questions = agentMessages(of: turn.chatId).filter {
                sources[$0["message_id"]?.stringValue ?? ""] != nil && $0["binding"] == saved["binding"]
            }
            let newest = Self.newest(questions)?["message_id"]?.stringValue
            let capture = captures[turn.messageId]
            let taken = capture.map { $0.name != "other" && $0.named == newest } ?? false
            changeMessage(turn.chatId, turn.messageId, at: time) { message in
                taken
                    ? message.setting(["delivery", "state"], .string("sent"))
                        .setting(["delivery", "line"], .string("Sent \(Lines.hms(time.date, Self.zone))"))
                        .setting(["delivery", "sent_at"], stamp(time))
                    : message.setting(["delivery", "state"], .string("held_unsent"))
                        .setting(["delivery", "line"], .string("Held: nothing sent"))
                        .setting(["delivery", "resend"], .bool(true))
            }
        }
    }

    /// The agent's messages of the chat `chatId`, each in its newest copy: `from` `agent`, and no divider (C2.2).
    private func agentMessages(of chatId: String) -> [JSONValue] {
        messageList(chat: chatId).filter { $0["from"]?.stringValue == "agent" && $0["divider"]?.isNull != false }
    }

    /// The newest of `messages` by the order in which a chat lists its messages, `at` and then `seq` (C3.2); `nil` of none.
    private static func newest(_ messages: [JSONValue]) -> JSONValue? {
        messages.max {
            ($0["at"]?.stringValue ?? "", $0["seq"]?.intValue ?? 0) < ($1["at"]?.stringValue ?? "", $1["seq"]?.intValue ?? 0)
        }
    }

    /// What hera captures at the acceptance of a write whose body is `body`, in the chat `chatId`, a turn of which
    /// would go to `discussion` (C3.4 "What the gateway captures"; hera's `executors.discussion.capture`). The message
    /// named is the chat's agent message whose id `shown_message_id` gives, or, for a body without the key, the chat's
    /// newest agent message. A message of one of the director's rows, by its source (`sources`), is named:
    /// `opening:<discussion>` for `disc:<discussion>`, `answer:<event>` for `reply:<event>`, and a `later:` or `shown:`
    /// key as it stands, its kind `own_discussion` where the message binds `discussion` and `another_discussion` where
    /// it binds another; one whose name C8.4's pattern refuses is `other`, `unnamed` (`Self.directorsName`). Every other
    /// case is `other` too, under the kind that says why: `not_directors` for a message that came by none of the
    /// director's rows, one with no source, as a prose question's page and a reply of the direct route's, while it is
    /// the chat's newest agent message, and `not_newest` once the chat has taken one since; `none` for a key of `null`
    /// and, without the key, a chat with no agent message; `unknown` for an id that names no agent message of the chat.
    private func capture(in chatId: String, _ body: JSONValue, discussion: JSONValue) -> Capture {
        let agents = agentMessages(of: chatId)
        let newest = Self.newest(agents)
        let given = body["shown_message_id"]
        let named = given.map { key in agents.first { $0["message_id"] == key } } ?? newest
        guard let named, let id = named["message_id"]?.stringValue else {
            return Capture(name: "other", named: nil, kind: given.map { $0.isNull ? "none" : "unknown" } ?? "none")
        }
        let source = sources[id] ?? ""
        let directors = ["disc:", "later:", "shown:"].contains { source.hasPrefix($0) }
            || (source.hasPrefix("reply:") && !source.hasPrefix("reply:send:"))
        guard directors else {
            let stands = newest?["message_id"]?.stringValue == id
            return Capture(name: "other", named: id, kind: stands ? "not_directors" : "not_newest")
        }
        let name: String = if source.hasPrefix("disc:") {
            "opening:" + source.dropFirst("disc:".count)
        } else if source.hasPrefix("reply:") {
            "answer:" + source.dropFirst("reply:".count)
        } else {
            source
        }
        guard Self.directorsName.matches(name) else { return Capture(name: "other", named: id, kind: "unnamed") }
        return Capture(name: name, named: id, kind: named["binding"] == discussion ? "own_discussion" : "another_discussion")
    }

    /// C8.4's one pattern of `shown`, less `other`: the director's own name for a question that a reply may answer.
    private static let directorsName = WholeMatch(
        "opening:[0-9a-f]{24}"
            + "|answer:(?:[0-9]+|app:(?:[0-9a-f]{12}|ha:(?:iphone|watch)):"
            + "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})"
            + "|(?:later|shown):[0-9a-f]{24}:[0-9a-f]{16}")

    /// Whether a write whose capture is `capture` goes by the direct route though a discussion binds its chat (C3.4,
    /// CC-75; hera's `routed_direct`): its kind is `not_directors`, and the copy carries the handover.
    private func routedDirect(_ capture: Capture) -> Bool {
        handover && capture.kind == "not_directors"
    }

    /// Whether a writer of the discussion route stands before a send of the direct route into the chat `chatId` (C8.6
    /// "One writer at a time"; hera's `_other_writer`): the chat binds a discussion, and a message of John's that binds
    /// one is in its hold, `sending`, or `saved` and not yet bound by the director's tick. A turn that the director
    /// took, `sent`, which on hera waits for its reply and holds the direct route too, does not here: the fake brings
    /// no reply to it, and would hold every later send.
    private func otherWriter(in chatId: String) -> Bool {
        guard let chat = self.chat(chatId), chat["chat"]?["binding"]?.isNull == false else { return false }
        return messageList(chat: chatId).contains {
            $0["from"]?.stringValue == "john" && $0["binding"]?.stringValue != nil
                && ["in_hold", "sending", "saved"].contains($0["delivery"]?["state"]?.stringValue ?? "")
        }
    }

    /// The Chat of an item that is its session's chat, unheld, by C1.2's order (hera's `escapes.session_chat_escape`): via
    /// `discussion` while the session's stored chat holds a discussion binding, else via `conductor` while the fake's catalog
    /// lists the session, else present and disabled with `Needs the pane for now`.
    private func sessionChatEscape(_ session: String?) -> JSONValue {
        let off = Self.off
        guard let session else { return off }
        let chat = snapshot("chat:\(session)")?["chat"]
        if chat?["route"]?.stringValue == "discussion", chat?["binding"]?.isNull == false {
            return obj(["enabled": .bool(true), "via": .string("discussion"), "reason": .null])
        }
        return isListed(session) ? obj(["enabled": .bool(true), "via": .string("conductor"), "reason": .null]) : off
    }

    /// The newest copy of the message `messageId` of `chatId`, from the log or `chat-messages.json` (`messageList`).
    private func message(_ chatId: String, _ messageId: String) -> JSONValue? {
        messageList(chat: chatId).first { $0["message_id"]?.stringValue == messageId }
    }

    private mutating func changeMessage(_ chatId: String, _ messageId: String, at: WireTime, _ change: (JSONValue) -> JSONValue) {
        guard let current = message(chatId, messageId) else { return }
        append("message", next(change(current), after: current), at: at)
    }

    /// `changed` as the next version of `current`: its `rev` plus 1, and the `seq` of the event that will carry it.
    private func next(_ changed: JSONValue, after current: JSONValue) -> JSONValue {
        changed.setting("rev", num((current["rev"]?.intValue ?? 0) + 1)).setting("seq", num(head + 1))
    }

    // MARK: Reads

    /// The query's `name` as an integer from `low` to `high` in ASCII digits alone, or `default` when it is not given; any other
    /// text, one given twice, and a missing one with no default are 400 `malformed`, as hera's `_count` and `_one` are (M23).
    private func count(_ query: Query, _ name: String, default fallback: Int? = nil, low: Int = 0,
                       high: Int = 9_007_199_254_740_991) throws(Refusal) -> Int {
        let text = try one(query, name)
        if text == nil, let fallback { return fallback }
        guard let text, text.wholeMatch(of: /[0-9]{1,16}/) != nil, let n = Int(text), (low...high).contains(n) else {
            throw malformed
        }
        return n
    }

    /// The query's `name`, `nil` when it is not given; one given twice is 400 `malformed` (hera's `_one`).
    private func one(_ query: Query, _ name: String) throws(Refusal) -> String? {
        let values = query.all(name)
        guard values.count <= 1 else { throw malformed }
        return values.first
    }

    /// The cursor `after` of a sync or the stream checked as hera's `_check_cursor` checks it (C2.5; M23): one above the head
    /// names no event of this log, 410 `resync`; nothing has been compacted, so `oldest` is 0.
    private func checkCursor(_ after: Int) throws(Refusal) {
        guard after <= head else {
            throw refusal(410, "resync", "Too far behind: reloading.", args: obj(["oldest": num(0), "head": num(head)]))
        }
    }

    private func sync(_ query: Query) throws(Refusal) -> Reply {
        if pairing == .pending { throw pendingRefusal }
        let after = try count(query, "after")
        let limit = try count(query, "limit", default: 500, low: 1, high: 500)
        _ = try count(query, "audit_after")
        try checkCursor(after)
        let later = log.filter { $0.seq > after }
        let page = Array(later.prefix(limit))
        return reply(200, obj([
            "events": .array(page.map(\.json)),
            "next": num(page.last?.seq ?? after), "head": num(head), "more": .bool(later.count > page.count),
            "audit": obj(["records": .array([]), "head": num(0), "more": .bool(false),
                          "base": obj(["seq": num(0), "hash": .string(String(repeating: "0", count: 64))])]),
            "roster": .array([]),
            "counts": counts, "health": health,
            "server_time": stamp(currentTime),
        ]))
    }

    /// An item in the stream, or one that a hold keeps out of it for now (the gateway's `open_items`).
    private func isOpen(_ item: JSONValue) -> Bool {
        if item["stream"]?.isNull == false { return true }
        return ["held", "sending", "awaiting_confirmation"].contains(item["state"]?.stringValue ?? "")
    }

    /// `item` with the text set that C1.6 withholds: John's text of the held Reply or No, then chat a Positron item holds,
    /// which the fake keeps aside (`answerTexts`), and, when it is the Positron item whose text the fixture holds, that.
    private func withText(_ item: JSONValue, context: Bool) -> JSONValue {
        var item = item
        if item["positron"] == .bool(true), let kept = answerTexts[item["id"]?.stringValue ?? ""],
           item["answer"]?["answer_id"]?.stringValue == kept.answerId {
            item = item.setting(["answer", "text"], .string(kept.text))
        }
        guard item["positron"] == .bool(true), let text = positron, item["id"]?.stringValue == text.id else { return item }
        let shown = item.setting("withheld", .bool(false)).setting(["asker", "title"], .string(text.title))
            .setting("ask", .string(text.ask)).setting("options", text.options)
        return context ? shown.setting("context", str(text.context)) : shown
    }

    /// The open items (`state=open`) or the rows on screen (`ids=`), whichever one the query names, else 400 `malformed`; the
    /// rows at most 50, none empty, each served once in the order asked, an unknown one left out (hera's `items`; M23).
    private func items(_ query: Query) throws(Refusal) -> Reply {
        let state = try one(query, "state"), ids = try one(query, "ids")
        guard (state == nil) != (ids == nil), state == nil || state == "open" else { throw malformed }
        if let ids {
            let wanted = ids.split(separator: ",", omittingEmptySubsequences: false).map(String.init)
            guard wanted.count <= 50, !wanted.contains("") else { throw malformed }
            var seen: Set<String> = []
            let found = wanted.filter { seen.insert($0).inserted }.compactMap { snapshot($0) }
            return reply(200, obj(["items": .array(found.map { withText($0, context: false) })]))
        }
        return reply(200, obj(["items": .array(snapshots.filter(isOpen)), "head": num(head)]))
    }

    private func item(_ id: String) throws(Refusal) -> Reply {
        guard let found = snapshot(id) else { throw notFound }
        var whole = withText(found, context: true)
        if whole["context"]?.isNull != false, let context = contexts[id] {
            whole = whole.setting("context", .string(context))
        }
        return reply(200, obj(["item": whole]))
    }

    /// The items that left the stream, newest `reason.at` first, from `since`, matching `q` in what they say. A `since` that is
    /// no timestamp, a `limit` outside 1 to 200 and a `cursor` this call did not give are 400 `malformed` (M23).
    private func history(_ query: Query) throws(Refusal) -> Reply {
        let since: WireTime
        if let text = try one(query, "since") {
            guard let time = WireTime(string: text) else { throw malformed }
            since = time
        } else {
            since = WireTime(millis: 0)
        }
        let needle = try one(query, "q")?.lowercased()
        let limit = try count(query, "limit", default: 100, low: 1, high: 200)
        let cursor = try one(query, "cursor")
        guard cursor.map({ $0.wholeMatch(of: /[0-9]{1,9}/) != nil }) ?? true else { throw malformed }
        let left = snapshots.filter { item in
            guard !isOpen(item), let at = item["reason"]?["at"]?.stringValue.flatMap(WireTime.init(string:)), at >= since else {
                return false
            }
            guard let needle else { return true }
            return said(by: item).contains { $0.lowercased().contains(needle) }
        }.sorted { ($0["reason"]?["at"]?.stringValue ?? "") > ($1["reason"]?["at"]?.stringValue ?? "") }
        let start = min(cursor.flatMap { Int($0) } ?? 0, left.count)
        let page = Array(left.dropFirst(start).prefix(limit))
        let more = start + page.count < left.count
        return reply(200, obj(["items": .array(page), "next_cursor": more ? .string(String(start + page.count)) : .null,
                               "head": num(head)]))
    }

    /// What a search of the history reads: the ask, the title and the reason, and a Positron item's text set.
    private func said(by item: JSONValue) -> [String] {
        let shown = withText(item, context: false)
        let labels = (shown["options"]?.arrayValue ?? []).compactMap { $0["label"]?.stringValue }
        return [shown["ask"]?.stringValue, shown["asker"]?["title"]?.stringValue, item["reason"]?["text"]?.stringValue]
            .compactMap { $0 } + labels
    }

    /// The messages of `chat`, those of `chat-messages.json` and those posted since, newest first by their place, `at` with
    /// ties by `seq`, as hera's `get_messages` orders them (C3.2; F22 point 5, M24): a change to a message gives it a new seq
    /// and keeps its `at`. `before` is the seq of one of the chat's messages, as a device read it, found by the seq it has or
    /// by the event that carried it under that seq, and the page holds the newest `limit` of those placed before it; a seq
    /// that names none of them has none before it. `limit` is 1 to 200, 100 when not given; any other, and a `before` below
    /// 1, are 400 `malformed`.
    private func messages(chat: String, _ query: Query) throws(Refusal) -> Reply {
        let before = try one(query, "before") == nil ? nil : try count(query, "before", low: 1)
        let limit = try count(query, "limit", default: 100, low: 1, high: 200)
        let all = messageList(chat: chat).map(withWords)
        func place(_ message: JSONValue) -> (String, Int) {
            (message["at"]?.stringValue ?? "", message["seq"]?.intValue ?? 0)
        }
        var placed = all
        if let before {
            let named = all.first { $0["seq"]?.intValue == before } ?? log.first {
                $0.seq == before && $0.type == "message" && $0.data["chat_id"]?.stringValue == chat
            }.flatMap { event in all.first { $0["message_id"] == event.data["message_id"] } }
            guard let named else { return reply(200, obj(["messages": .array([]), "more": .bool(false)])) }
            let at = (named["at"]?.stringValue ?? "", before)
            placed = all.filter { place($0) < at }
        }
        let newest = placed.sorted { place($0) > place($1) }
        return reply(200, obj(["messages": .array(Array(newest.prefix(limit))), "more": .bool(newest.count > limit)]))
    }

    /// `message` with its text and its ask, where its events withhold them and the fake keeps them aside (`words`), as the
    /// chat's messages serve a Positron chat's (C1.6, C3.2).
    private func withWords(_ message: JSONValue) -> JSONValue {
        guard message["withheld"] == .bool(true),
              let kept = words[message["chat_id"]?.stringValue ?? ""]?[message["message_id"]?.stringValue ?? ""]
        else { return message }
        return message.setting("text", kept["text"] ?? .null).setting("ask", kept["ask"] ?? .null)
            .setting("withheld", .bool(false))
    }

    /// Logs `message`, new, for the chat `chatId`: as it is, or, for a Positron chat's (`positron`), withheld, its text and
    /// its ask `null` in the event and kept aside for the chat's messages to serve (C1.6).
    private mutating func appendMessage(_ message: JSONValue, positron: Bool, at: WireTime) {
        guard positron, let chatId = message["chat_id"]?.stringValue, let id = message["message_id"]?.stringValue else {
            return append("message", message, at: at)
        }
        words[chatId, default: [:]][id] = obj(["text": message["text"] ?? .null, "ask": message["ask"] ?? .null])
        append("message", message.setting("text", .null).setting("ask", .null).setting("withheld", .bool(true)), at: at)
    }

    /// The messages of `chat`, each in its newest copy: those of `chat-messages.json`, for a chat the manifest logs, and
    /// those the log carries. A chat the fake made holds none of the file's, which another manifest's chat of that id holds
    /// (C3.4; M3).
    private func messageList(chat: String) -> [JSONValue] {
        var byId: [String: JSONValue] = [:]
        let fixture = manifestChats.contains(chat) ? parse(Fixtures.data("chat-messages"))["messages"]?.arrayValue ?? [] : []
        for message in fixture where message["chat_id"]?.stringValue == chat {
            byId[message["message_id"]?.stringValue ?? ""] = message
        }
        for event in log where event.type == "message" && event.data["chat_id"]?.stringValue == chat {
            byId[event.data["message_id"]?.stringValue ?? ""] = event.data
        }
        return Array(byId.values)
    }

    /// `pane.json`, as captured now from the session named in the path. Each capture is later than the one before, a second
    /// on at least, as hera's are, though the clock stands still, as fixture mode's frozen one does: a read the app makes
    /// again shows a later `as of` (ruling on Task 36's pane test).
    private mutating func pane(session: String) -> Reply {
        let pane = parse(Fixtures.data("pane"))
        let at = max(now(), lastPaneCapture.map { $0 + 1 } ?? .distantPast)
        lastPaneCapture = at
        return reply(200, obj(["session_id": .string(session), "text": pane["text"] ?? .string(""),
                               "captured_at": stamp(WireTime(date: at)), "lines": pane["lines"] ?? num(0)]))
    }

    // MARK: The fleet's reads

    /// The snapshot as `GET /v1/fleet` serves it now (C3.7): `fleet`, the one the manifest named or a test set, as the
    /// fake's catalog has it at this moment, so that the fleet and the chats are of one catalog, as hera's are.
    ///
    /// A session a test dropped (`unlisted`) is not among its `sessions`, its host lists one fewer, and a Conductor
    /// whose session it was has `session_id` and `chat_id` `null`, `running` false and its own name as `title`, as the
    /// gateway serves a conductor with no session. A session a test listed (`listed`) has that row's title, tool, host
    /// and Positron mark. And while `fleetFollowsClock`, `at` is the clock's, and each source's `as_of`, each
    /// `reachable` host's and its sessions' are moved on by the time from `fleet`'s own `at` to the clock.
    private var served: JSONValue {
        guard !unlisted.isEmpty || !listed.isEmpty || fleetFollowsClock, case .object(var members) = fleet else { return fleet }
        var dropped: [String: Int] = [:]
        if let rows = members["sessions"]?.arrayValue {
            members["sessions"] = .array(rows.compactMap { row in
                let id = row["id"]?.stringValue ?? ""
                guard !unlisted.contains(id) else {
                    dropped[row["host"]?.stringValue ?? "", default: 0] += 1
                    return nil
                }
                guard let known = listed[id] else { return row }
                return ["title", "tool", "host"].reduce(row.setting("positron", .bool(known.positron))) {
                    $0.setting($1, known.row[$1] ?? .null)
                }
            })
        }
        if let hosts = members["hosts"]?.arrayValue, !dropped.isEmpty {
            members["hosts"] = .array(hosts.map { host in
                guard let gone = dropped[host["host"]?.stringValue ?? ""], let count = host["listed"]?.intValue else { return host }
                return host.setting("listed", num(max(0, count - gone)))
            })
        }
        if let conductors = members["conductors"]?.arrayValue {
            members["conductors"] = .array(conductors.map { conductor in
                guard let session = conductor["session_id"]?.stringValue, unlisted.contains(session) else { return conductor }
                return conductor.setting("session_id", .null).setting("chat_id", .null).setting("running", .bool(false))
                    .setting("title", conductor["name"] ?? .null)
            })
        }
        if fleetFollowsClock, let at = members["at"]?.stringValue.flatMap(WireTime.init(string:)) {
            let offset = currentTime.millis - at.millis
            func moved(_ value: JSONValue) -> JSONValue {
                guard let time = value["as_of"]?.stringValue.flatMap(WireTime.init(string:)) else { return value }
                return value.setting("as_of", stamp(WireTime(millis: time.millis + offset)))
            }
            members["at"] = stamp(currentTime)
            if case .object(let sources)? = members["sources"] { members["sources"] = .object(sources.mapValues(moved)) }
            let hosts = members["hosts"]?.arrayValue ?? []
            let reachable = Set(hosts.filter { $0["reachable"]?.boolValue == true }.compactMap { $0["host"]?.stringValue })
            func movedIfReachable(_ key: String) -> (JSONValue) -> JSONValue {
                { reachable.contains($0[key]?.stringValue ?? "") ? moved($0) : $0 }
            }
            if members["hosts"] != nil { members["hosts"] = .array(hosts.map(movedIfReachable("host"))) }
            if let sessions = members["sessions"]?.arrayValue { members["sessions"] = .array(sessions.map(movedIfReachable("host"))) }
        }
        return .object(members)
    }

    /// The served fleet's row of the session `id` (C3.7's Session); `nil` for one it does not list, a session a test
    /// dropped among them.
    private func fleetSession(_ id: String) -> JSONValue? {
        served["sessions"]?.arrayValue?.first { $0["id"]?.stringValue == id }
    }

    /// What the on-screen read and a session's detail say of the session of `row` (C3.7): `said`, `said_at`, `doing` and
    /// `last_response` from `fleet-reads.json`, and `as_of`, when the read that `said` comes from was made, `null` when
    /// none has been, as hera's said read has it.
    ///
    /// A session `fleet-reads.json` lacks is one hera has not read: every value is `null`. One whose entry writes its
    /// `as_of` is served as written, a time or `null`: the read hera made of a session before its host stopped being
    /// reachable, or one it never made. Any other is read now while its host is `reachable`, so its `as_of` is the
    /// clock's (`saidReadAt` keeps it); on a host that is not, hera reads nothing and serves what its last read of the
    /// session brought, with that read's time. A session never read has no said line, no last response and no `as_of`;
    /// its `doing` stands, since that is its row's and no read's.
    ///
    /// `doing` is the session's doing line as its detail serves it (C11.9). For the on-screen read, `onScreen`, it is
    /// `null` where the entry's `idle_work` is true: its line is then of the idle-work kinds, a watcher, a monitor or a
    /// background shell, which leave a session at its prompt, and the on-screen read names a session's own work alone,
    /// so that its row shows what it said (the ruling on F12 of the dashboard's whole-branch review).
    private mutating func sessionRead(_ row: JSONValue, onScreen: Bool = false)
        -> (said: JSONValue, saidAt: JSONValue, doing: JSONValue, lastResponse: JSONValue, asOf: JSONValue)
    {
        let id = row["id"]?.stringValue ?? ""
        guard let read = parse(Fixtures.data("fleet-reads"))["sessions"]?[id] else { return (.null, .null, .null, .null, .null) }
        let host = fleet["hosts"]?.arrayValue?.first { $0["host"] == row["host"] }
        let asOf: JSONValue
        if let written = read["as_of"] {
            asOf = written
        } else {
            if host?["reachable"]?.boolValue == true { saidReadAt[id] = currentTime }
            asOf = stamp(saidReadAt[id])
        }
        let doing = onScreen && read["idle_work"]?.boolValue == true ? .null : read["doing"] ?? .null
        guard !asOf.isNull else { return (.null, .null, doing, .null, .null) }
        return (read["said"] ?? .null, read["said_at"] ?? .null, doing, read["last_response"] ?? .null, asOf)
    }

    /// `GET /v1/sessions?ids=`, the on-screen read (C3.7, CC-53): the asked sessions the fleet lists, in the request's
    /// order, each once, one it does not list left out. No `ids`, more than 50, or an id out of C0.5's form is 400
    /// `malformed`.
    private mutating func sessionsRead(_ query: Query) throws(Refusal) -> Reply {
        guard let ids = try one(query, "ids") else { throw malformed }
        let wanted = ids.split(separator: ",", omittingEmptySubsequences: false).map(String.init)
        guard wanted.count <= 50, wanted.allSatisfy({ Ids.isItemId("chat:\($0)") }) else { throw malformed }
        var seen: Set<String> = [], served: [JSONValue] = []
        for row in wanted.filter({ seen.insert($0).inserted }).compactMap(fleetSession) {
            let read = sessionRead(row, onScreen: true)
            served.append(obj(["id": row["id"] ?? .null, "said": read.said, "said_at": read.saidAt, "doing": read.doing,
                               "as_of": read.asOf]))
        }
        return reply(200, obj(["sessions": .array(served), "at": stamp(currentTime)]))
    }

    /// `GET /v1/sessions/{session_id}`, a session's detail (C3.7, CC-54): its row as the snapshot serves it, the on-screen
    /// read's values and its last response. An id out of C0.5's form is 400 `malformed`; one the fleet does not list, 404
    /// `session_not_listed`.
    private mutating func sessionDetail(_ id: String) throws(Refusal) -> Reply {
        guard Ids.isItemId("chat:\(id)") else { throw malformed }
        guard let row = fleetSession(id) else { throw refusal(404, "session_not_listed", "Session not listed.") }
        let read = sessionRead(row)
        return reply(200, obj(["session": row, "said": read.said, "said_at": read.saidAt, "doing": read.doing,
                               "last_response": read.lastResponse, "as_of": read.asOf, "at": stamp(currentTime)]))
    }

    /// `GET /v1/stewards/{name}`, a steward's detail (C3.7, CC-55): its Conductor as the snapshot serves it, and the
    /// `members` and `decisions` `fleet-reads.json` holds for it, none for a steward it lacks; its `digest` only when the
    /// query is `digest=1`, else `null`. Any other query is 400 `malformed`; a name that is no steward of the fleet's, 404
    /// `not_a_steward`.
    ///
    /// A steward whose entry has `digest_asks` is served them in turn, one for each ask of `digest=1`, the last one at
    /// every ask after it: an entry's `refused`, `{status, code, reason}`, is hera's refusal of that ask, and any other
    /// entry's `digest` is the digest served, `null` for a steward with no DIGEST.md. So one fixture steward shows each
    /// end of John's ask.
    private mutating func stewardDetail(_ name: String, query: String) throws(Refusal) -> Reply {
        guard query.isEmpty || query == "digest=1" else { throw malformed }
        guard let conductor = steward(name) else { throw notASteward }
        let read = parse(Fixtures.data("fleet-reads"))["stewards"]?[name]
        var digest = query.isEmpty ? .null : read?["digest"] ?? .null
        if !query.isEmpty, let asks = read?["digest_asks"]?.arrayValue, !asks.isEmpty {
            let ask = asks[min(digestAsks[name, default: 0], asks.count - 1)]
            digestAsks[name, default: 0] += 1
            if let refused = ask["refused"], !refused.isNull {
                throw refusal(refused["status"]?.intValue ?? 503, refused["code"]?.stringValue ?? "",
                              refused["reason"]?.stringValue ?? "")
            }
            digest = ask["digest"] ?? .null
        }
        return reply(200, obj(["conductor": conductor, "members": read?["members"] ?? .array([]),
                               "decisions": read?["decisions"] ?? .array([]), "digest": digest]))
    }

    // MARK: Pairing, approvals and the roster

    private mutating func pair(_ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        guard let code = body["code"]?.stringValue, let sigKey = body["sig_key"]?.stringValue,
              let rosterKey = body["roster_key"]?.stringValue
        else { throw malformed }
        pairing = .pending
        deviceName = body["name"]?.stringValue ?? deviceName
        return reply(202, obj([
            "device_id": .string(Self.deviceId), "state": .string("pending"), "awaiting": .array([.string("terminal")]),
            "comparison_code": .string(ComparisonCode.compute(code: code, sigKey: sigKey, rosterKey: rosterKey, pin: Self.pin)),
            "gateway": .string("hera"), "env": .string("dev"),
        ]))
    }

    /// An approval of the review `name` as hera judges the phone's (C3.5; `gitrepo.check_approval` with `listed_only`; F22
    /// point 1), in hera's order: a body with no commit of C0.5's form is 400 `malformed`; before the first approval, and for a
    /// commit that is neither the review's head nor one it lists, 422 `unknown_commit`; a listed commit that is not the head,
    /// 409 `review_stale`; the head while a diff is altered, 422 `review_altered`; the approved commit again, 409
    /// `already_approved`. One it takes moves the review on as hera's does (M45): its head is approved, by this device, and it
    /// lists no commit and no change since, each file HEAD holds with the copy's hash now HEAD's and an empty diff.
    private mutating func approve(_ request: HTTPRequest, review name: String) throws(Refusal) -> Reply {
        guard let commit = try object(of: request)["commit"]?.stringValue, Ids.isCommit(commit) else { throw malformed }
        let unknownCommit = refusal(422, "unknown_commit", "Unknown commit.")
        guard let review = reviews[name], let approved = review["approved"]?["commit"]?.stringValue else { throw unknownCommit }
        let files = review["files"]?.arrayValue ?? []
        if commit != review["head"]?.stringValue {
            let listed = review["commits"]?.arrayValue?.contains { $0["commit"]?.stringValue == commit } == true
            throw listed ? refusal(409, "review_stale", "The review changed: look again.") : unknownCommit
        }
        if review["diff_altered"]?.boolValue == true || files.contains(where: { $0["diff_altered"]?.boolValue == true }) {
            throw refusal(422, "review_altered", "Masked or invisible content in the diff: approve it at hera's terminal.")
        }
        if commit == approved { throw refusal(409, "already_approved", "Already approved.") }
        approvals += 1
        var moved = review
            .setting("approved", obj([
                "commit": .string(commit), "approved_at": stamp(currentTime), "approved_by": .string("device:\(Self.deviceId)"),
            ]))
            .setting("commits", .array([]))
        if name == "router" {
            // The copy holds what HEAD holds: a file HEAD lacks is no file of either, and is listed no more (C3.2).
            let held = files.filter { ($0["head_sha256"] ?? .null) != .null }
            moved = moved.setting("files", .array(held.map { file in
                file.setting("approved_sha256", file["head_sha256"] ?? .null).setting("diff", .string(""))
                    .setting("diff_truncated", .bool(false)).setting("diff_altered", .bool(false))
            }))
        } else {
            moved = moved.setting("diff", .string("")).setting("diff_truncated", .bool(false))
                .setting("diff_altered", .bool(false))
        }
        reviews[name] = moved
        return reply(200, obj(["commit": .string(commit), "approved_at": stamp(currentTime), "audit_seq": num(approvals)]))
    }

    /// The device of an approval or a revocation, made up from its id: the roster of a sync stays empty.
    private func device(_ id: String, revoked: Bool) -> Reply {
        let sha = { (key: String) in SHA256.hash(data: Data("\(key):\(id)".utf8)).hex }
        return reply(200, obj(["device": obj([
            "device_id": .string(id), "name": .string("iPad"), "platform": .string("ipados"),
            "key_storage": .string("secure-enclave"), "roster_guard": .string("biometry"),
            "state": .string(revoked ? "revoked" : "active"), "awaiting": .array([]),
            "rekey_pending": .bool(false),
            "paired_at": stamp(currentTime), "revoked_at": revoked ? stamp(currentTime) : .null,
            "approved_by": .string("device:\(Self.deviceId)"), "sig_key_sha256": .string(sha("sig")),
            "roster_key_sha256": .string(sha("roster")), "build": .null,
        ])]))
    }

    // MARK: Holds

    /// `hold_ms` of a held write's body, an integer from 0 to 10,000 (C3.1), else 422 `invalid_hold`: a body that lacks it
    /// is refused so too, since a key the body lacks reads as null (CC-3; hera's `_hold_ms`).
    private func holdMs(_ body: JSONValue) throws(Refusal) -> Int {
        guard let ms = body["hold_ms"]?.intValue, (0...10_000).contains(ms) else {
            throw refusal(422, "invalid_hold", "The hold must be 0 to 10 seconds.")
        }
        return ms
    }

    /// `shown_message_id` of a message's or a Send again's body in its form (C3.4, CC-74), a part of the body's shape on
    /// either route: `null`, or `m-` and a seq (`Ids.isAgentMessageId`), else 400 `malformed`. A body without the key is
    /// in its form, as a build that names no message sends it.
    private func checkShown(_ body: JSONValue) throws(Refusal) {
        guard let shown = body["shown_message_id"], !shown.isNull else { return }
        guard let id = shown.stringValue, Ids.isAgentMessageId(id) else { throw malformed }
    }

    private func due(in ms: Int) -> WireTime {
        WireTime(millis: currentTime.millis + Int64(ms))
    }

    /// Takes the hold in and logs its `hold` event, `held`, as hera's `Holds.place` announces a hold before the write changes
    /// the items it takes (C2.1; F25): so the event comes ahead of each item it holds.
    private mutating func place(_ hold: HoldRecord) {
        var hold = hold
        hold.placedAt = currentTime
        holds[hold.id] = hold
        holdOrder.append(hold.id)
        append("hold", holdEvent(hold), at: currentTime)
    }

    /// Answers 202 with the hold `id`, placed already. A hold of 0 takes effect at once (C3.1).
    private mutating func accept(_ id: String) -> Reply {
        if let hold = holds[id], hold.dueAt <= currentTime { apply(id) }
        return reply(202, accepted(holds[id]!, replayed: false))
    }

    /// Places `hold`, takes each item of `taking` `held` with no reason and out of the stream, as hera's `_held_by_write` does
    /// (C1.4; F26), keeping each as it was for an undo, and answers 202.
    private mutating func hold(_ hold: HoldRecord, taking: [String] = []) -> Reply {
        var hold = hold
        for id in taking {
            if let item = snapshot(id) { hold.before[id] = item }
        }
        place(hold)
        for id in taking {
            changeItem(id, at: currentTime) {
                $0.setting("state", .string("held")).setting("stream", .null).setting("reason", .null)
            }
        }
        return accept(hold.id)
    }

    /// C3.1's 202 body, with the `receipt` of an answer, a Reply or a held Chat, which no other write's carries, a message's
    /// and a Send again's among them (C3.1, C3.4), and a held Chat's `chat_id` (C3.3); `due_at` is `null` for a hold hera
    /// no longer stores (`pruned`).
    private func accepted(_ hold: HoldRecord, replayed: Bool) -> JSONValue {
        var body = obj([
            "hold_id": .string(hold.id), "due_at": pruned.contains(hold.id) ? .null : stamp(hold.dueAt),
            "op": .string(hold.op), "target": .string(hold.target),
            "answer_id": str(hold.answerId), "message_id": str(hold.messageId), "replayed": .bool(replayed),
        ])
        if ["answer", "reply", "chat"].contains(hold.op) { body = body.setting("receipt", receiptNow(of: hold)) }
        guard case .heldChat(let chatId, _, _, _) = hold.effect else { return body }
        return body.setting("chat_id", .string(chatId))
    }

    private func receiptNow(of hold: HoldRecord) -> JSONValue {
        switch hold.state {
        case "applied": hold.settled ?? receiptJSON("recorded", text: "✓ Recorded", at: hold.dueAt)
        case "dropped": hold.settled ?? receiptJSON("dropped", code: "not_sent", text: "Not sent", at: nil)
        case "cancelled": receiptJSON("cancelled", text: nil, at: nil)
        default: receiptJSON("held", code: hold.heldCode, text: hold.heldText, at: hold.placedAt)
        }
    }

    /// More or Drop on the steward question `id` (C3.3; hera's `_more`, `_drop`, `_steward_question`; M21), which hold it and
    /// change no item, refused in hera's order: for a Drop, a `display_digest` that is no text, 400 `malformed`; `hold_ms`;
    /// 404 `not_found`; an item that is no steward question, 422 `not_answerable`; one taken, 409 `already_answered`; for a
    /// Drop, `confirmed: true`, else 422 `needs_confirmation`, and a digest not of C5.1's form, 400 `malformed`; and a steward
    /// with no conductor session, 422 `chat_unavailable`. Whether the steward is ready, and the digest the item has, are hera's
    /// evidence, for `script`.
    private mutating func stewardCall(_ op: String, _ id: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        if op == "drop", body["display_digest"]?.stringValue == nil { throw malformed }
        let ms = try holdMs(body)
        guard let item = snapshot(id) else { throw notFound }
        guard id.hasPrefix("stq:") else { throw refused("not_answerable") }
        if taken(item) { throw alreadyAnswered(item) }
        if op == "drop" {
            guard body["confirmed"]?.boolValue == true else { throw refused("needs_confirmation") }
            guard body["display_digest"]?.stringValue?.wholeMatch(of: /[0-9a-f]{64}/) != nil else { throw malformed }
        }
        guard stewardSession(String(id.split(separator: ":")[1]), asking: item) != nil else { throw chatUnavailable }
        return hold(HoldRecord(op: op, target: id, dueAt: due(in: ms), effect: .nothing))
    }

    /// A Reply (C3.3; hera's `dialog.accept_reply`), checked in hera's order: the body's shape, `message_id` a UUID, `text`
    /// a string and `display_digest` 64 hex, else 400 `malformed`; `hold_ms`; a replay by `message_id` over the item, the
    /// text and the digest; 404 `not_found`; a taken item, 409 `already_answered`; an `escapes.reply` not enabled, 422
    /// `not_answerable`, one via `steward-condition`, 422 `use_answer_bar`, and one by any other via but `router-text`, 422
    /// `not_answerable`; a digest other than the item's, 409 `item_changed`; the text's own checks (`oneLine`), then 422
    /// `placeholder_text` for the field's own placeholder; for a card of a steward's own session the steward's grammar
    /// (`checkSteward`); and the row's mark, 409 `item_changed` while the card's row cannot be read or marks no "Type
    /// something." row (`marked`). Accepted, it holds the item with an answer of path `text`, its choice that row's number.
    private mutating func replyItem(_ id: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        guard let messageId = body["message_id"]?.stringValue, Ids.isUUID(messageId), let text = body["text"]?.stringValue,
              let digest = body["display_digest"]?.stringValue, digest.wholeMatch(of: /[0-9a-f]{64}/) != nil
        else { throw malformed }
        let ms = try holdMs(body)
        let tuple = JSONValue.array([.string(id), .string(text), .string(digest)])
        if let replayed = try replay(messageId, tuple, op: "reply") { return replayed }
        guard let item = snapshot(id) else { throw notFound }
        if taken(item) { throw alreadyAnswered(item) }
        let escape = item["escapes"]?["reply"]
        guard escape?["enabled"]?.boolValue == true else { throw refused("not_answerable") }
        if escape?["via"]?.stringValue == "steward-condition" { throw refused("use_answer_bar") }
        guard escape?["via"]?.stringValue == "router-text" else { throw refused("not_answerable") }
        guard digest == item["display_digest"]?.stringValue else { throw refused("item_changed") }
        let line = try oneLine(text)
        if line == Self.textPlaceholder { throw refused("placeholder_text") }
        try checkSteward(of: item, chat: nil, text: line)
        guard let choice = marked(item, \.text) else { throw refused("item_changed") }
        var hold = HoldRecord(op: "reply", target: id, dueAt: due(in: ms), effect: .reply)
        hold.heldCode = "reply"
        hold.heldText = heldLine("Replied", item)
        return holdText(hold, messageId: messageId, item: item, tuple: tuple, path: "text", choice: choice, text: line)
    }

    /// The texts that draw exactly as their field does when it is empty (C8.8; hera's `sanitize._PLACEHOLDERS`): a menu's
    /// "Type something." row, and a permission dialog's No row, with ` (esc)` or without.
    private static let textPlaceholder = "Type something."
    private static let noPlaceholders = ["and tell Claude what to do differently", "and tell Claude what to do differently (esc)"]

    /// The numbers of the rows the router's row of a card marks (`RouterRow`).
    private struct Marks {
        var text: String?
        var chat: String?
        var no: String?
    }

    /// The number of the row that the router row of `item` marks as `which`, `nil` where the row cannot be read or marks
    /// none (hera's `_marked_choice`): as a test set it (`rows`), else, for a `qna:` card, as its fixture implies, "Type
    /// something." after its options, "Chat about this" after that, and the No its last option whose label begins `No`,
    /// else its last. An item that is no card has no row.
    private func marked(_ item: JSONValue, _ which: KeyPath<Marks, String?>) -> String? {
        guard let id = item["id"]?.stringValue else { return nil }
        if let row = rows[id] {
            guard case .marks(let text, let chat, let no) = row else { return nil }
            return Marks(text: text, chat: chat, no: no)[keyPath: which]
        }
        guard id.hasPrefix("qna:") else { return nil }
        let options = withText(item, context: false)["options"]?.arrayValue ?? []
        let no = options.last { $0["label"]?.stringValue?.hasPrefix("No") == true } ?? options.last
        return Marks(text: String(options.count + 1), chat: String(options.count + 2),
                     no: no?["key"]?.stringValue)[keyPath: which]
    }

    /// `POST /v1/items/{id}/chat`: the held Chat for a body with a `message_id`; else the Chat that types nothing, which
    /// takes `{}` alone, any other body being 400 `malformed` (C3.3: the body's form says which form the app showed).
    private mutating func chat(fromItem id: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        if body["message_id"] != nil { return try heldChat(id, body) }
        guard body.objectValue?.isEmpty == true else { throw malformed }
        return try chatFromItem(id)
    }

    /// A held Chat (C3.3; hera's `dialog.accept_held_chat`), checked in hera's order: the body's shape, as a Reply's with
    /// `text` a string or null and `as_command` a bool, else 400 `malformed`; `hold_ms`; a replay by `message_id` over the
    /// item, the text and the digest; 404 `not_found`; a taken item, 409 `already_answered`; an `escapes.chat` null or
    /// disabled, 422 `chat_unavailable`; one via `conductor` or `discussion`, 409 `item_changed`; a card with no session, or
    /// one the catalog no longer lists, whose chat cannot be opened, 422 `chat_unavailable`; via `router-chat` a text or
    /// `as_command` true, and via `no-then-chat` no text, 400 `malformed`; a digest other than the item's, 409
    /// `item_changed`; for `no-then-chat` the text's own checks (`oneLine`), 422 `placeholder_text` for the No row's
    /// placeholder words, 422 `confirm_command` for text whose first non-blank character is `!` or `/` without
    /// `as_command` (hera's `looks_like_command`), and for a card of a steward's own session the steward's grammar
    /// (`checkSteward`); and the row's mark, 409 `item_changed` while the card's row cannot be read or marks no row for
    /// the via (`marked`). Accepted, it holds the item with an answer of path `chat` and the row the router will choose:
    /// the snapshot's `escapes.chat` for `router-chat`, and its `one_time.no` for `no-then-chat`.
    private mutating func heldChat(_ id: String, _ body: JSONValue) throws(Refusal) -> Reply {
        guard let messageId = body["message_id"]?.stringValue, Ids.isUUID(messageId),
              let digest = body["display_digest"]?.stringValue, digest.wholeMatch(of: /[0-9a-f]{64}/) != nil,
              let given = body["text"], given.isNull || given.stringValue != nil, let asCommand = body["as_command"]?.boolValue
        else { throw malformed }
        let ms = try holdMs(body)
        let tuple = JSONValue.array([.string(id), given, .string(digest)])
        if let replayed = try replay(messageId, tuple, op: "chat") { return replayed }
        guard let item = snapshot(id) else { throw notFound }
        if taken(item) { throw alreadyAnswered(item) }
        let escape = item["escapes"]?["chat"]
        guard escape?["enabled"]?.boolValue == true else { throw chatUnavailable }
        let via = escape?["via"]?.stringValue
        guard via == "router-chat" || via == "no-then-chat" else { throw refused("item_changed") }
        guard let session = item["asker"]?["session_id"]?.stringValue, isListed(session) else { throw chatUnavailable }
        let noThenChat = via == "no-then-chat"
        var text = given.stringValue
        if noThenChat ? text == nil : (text != nil || asCommand) { throw malformed }
        guard digest == item["display_digest"]?.stringValue else { throw refused("item_changed") }
        let chatId = "chat:\(session)"
        if noThenChat, let given = text {
            let line = try oneLine(given)
            if Self.noPlaceholders.contains(line) { throw refused("placeholder_text") }
            // hera's `looks_like_command`, of the line `outbound` returned: its first non-blank character.
            if line.hasPrefix("!") || line.hasPrefix("/"), !asCommand { throw refused("confirm_command") }
            try checkSteward(of: item, chat: snapshot(chatId), text: line)
            text = line
        }
        guard let key = marked(item, noThenChat ? \.no : \.chat) else { throw refused("item_changed") }
        var hold = HoldRecord(op: "chat", target: id, dueAt: due(in: ms),
                              effect: .heldChat(chatId: chatId, noThenChat: noThenChat, key: key, text: text))
        hold.heldCode = noThenChat ? "no_then_chat" : "chat"
        hold.heldText = heldLine(noThenChat ? "No, then chat" : "Chat", item)
        return holdText(hold, messageId: messageId, item: item, tuple: tuple, path: "chat", choice: key, text: text)
    }

    /// The 202 again for an `answer_id`, `message_id` or `resend_id` that the call `op` bound already with `tuple`, its
    /// `due_at` `null` once the hold is no longer stored (`accepted`); `nil` for one not bound; 422 `idempotency_mismatch`
    /// for one bound with another tuple or by another call, since a Reply's and a held Chat's ids share the device's id
    /// space with its messages (C3.1, CC-18; hera's `replay_bound`).
    private func replay(_ messageId: String, _ tuple: JSONValue, op: String) throws(Refusal) -> Reply? {
        guard let bound = bindings[messageId] else { return nil }
        guard bound.op == op, bound.tuple == tuple, let hold = holds[bound.holdId] else { throw idempotencyMismatch }
        return reply(202, accepted(hold, replayed: true))
    }

    /// Forgets every hold no longer pending (`FakeGateway.pruneHolds()`).
    mutating func pruneHolds() {
        pruned.formUnion(holds.values.filter { $0.state != "held" }.map(\.id))
    }

    /// The most a Reply's or a No, then chat's text holds, in Unicode scalars (CC-24, CC-50).
    private static let textMost = 2000


    /// The most a message's text holds (CC-24).
    private static let messageMost = 4000

    /// `text` as hera's `sanitize` leaves it, but for its credential masks, which the fake does not model: CRLF and CR made
    /// LF, and C0.4's forbidden code points taken out (`ReplyText.isRemoved`).
    private static func sanitized(_ text: String) -> String {
        let lf = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        var clean = String.UnicodeScalarView()
        clean.append(contentsOf: lf.unicodeScalars.filter { !ReplyText.isRemoved($0) })
        return String(clean)
    }

    /// The text John typed, sanitized, ready to send, as hera's `sanitize.outbound` returns it: more than 16,000 scalars as
    /// sent, 422 `text_too_long` unread; nothing but white space left, 422 `empty_text`; and over `most` Unicode scalars,
    /// 422 `text_too_long`, either naming `most` as its `n`.
    private func outbound(_ text: String, most: Int) throws(Refusal) -> String {
        let tooLong = refusal(422, "text_too_long", "Too long: at most \(most) characters.", args: obj(["n": num(most)]))
        if text.unicodeScalars.count > 16_000 { throw tooLong }
        let clean = Self.sanitized(text)
        if clean.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { throw refused("empty_text") }
        if clean.unicodeScalars.count > most { throw tooLong }
        return clean
    }

    /// Whether a composer would take `text`, as `outbound` returned it, as a command: its first non-blank character is `!`
    /// or `/` (hera's `looks_like_command`), whatever the session's tool (C3.4).
    private static func looksLikeCommand(_ text: String) -> Bool {
        let first = text.unicodeScalars.first { !$0.properties.isWhitespace }
        return first == "!" || first == "/"
    }

    /// A Reply's or a No, then chat's text checked as hera's `sanitize.one_line` checks it (C3.3; the ruling on Task 2's
    /// parked one_line): `outbound`'s refusals at 2,000 (CC-24, CC-50), each judged on the text sanitized; then any
    /// control character (category Cc) or U+2028 or U+2029 in the text as sent, 422 `one_line`. Returns the line hera
    /// holds, shows and types: the sanitized text trimmed, each run of spaces made one.
    private func oneLine(_ text: String) throws(Refusal) -> String {
        let sanitized = try outbound(text, most: Self.textMost)
        if text.unicodeScalars.contains(where: {
            $0 == "\u{2028}" || $0 == "\u{2029}" || $0.properties.generalCategory == .control
        }) {
            throw refused("one_line")
        }
        return sanitized.trimmingCharacters(in: .whitespacesAndNewlines).replacing(/\ {2,}/, with: " ")
    }

    // MARK: A steward's grammar (C8.6, C11.6)

    /// The steward whose own session `session` is, and its topic where the chat knows it (hera's `dialog.steward_of`), by
    /// the union of what names one, so that the check fails closed: the asker of `chat`, else of the session's stored
    /// chat, by its `steward` or by a `conductor` of a steward's form; else the fleet's row of the session. `nil` for a
    /// session none of them names a steward's.
    private func steward(of session: String, chat: JSONValue?) -> (name: String, topic: String?)? {
        let asker = (chat ?? snapshot("chat:\(session)"))?["asker"]
        let listed = conductors.first { $0["session_id"]?.stringValue == session }
        let fleet = listed?["role"]?.stringValue == "steward" ? listed?["name"]?.stringValue : nil
        for name in [asker?["steward"]?.stringValue, asker?["conductor"]?.stringValue, fleet] {
            if let name, name.wholeMatch(of: /[a-z0-9][a-z0-9-]{0,40}-steward/) != nil {
                return (name, asker?["topic"]?.stringValue)
            }
        }
        return nil
    }

    /// C3.3's check of a Reply's or a No, then chat's `text`, as it will be typed, on a card of a steward's own session
    /// (hera's `_check_steward`): the steward's grammar, with nothing confirmed, since neither body has `confirm`.
    private func checkSteward(of item: JSONValue, chat: JSONValue?, text: String) throws(Refusal) {
        guard let session = item["asker"]?["session_id"]?.stringValue, let steward = steward(of: session, chat: chat) else {
            return
        }
        try checkStewardText(text, confirm: nil, steward: steward.name, topic: steward.topic)
    }

    /// C8.6's three answer patterns, verbatim, case-insensitive, each matched against a whole line (hera's
    /// `grammar.ANSWER_PATTERNS`).
    nonisolated(unsafe) private static let answerPatterns: [Regex<AnyRegexOutput>] = [
        #"\s*[a-z0-9-]+-[0-9]+\s+(?:[a-z](?:\s.*)?|more|drop)\s*"#,
        #"\s*digest\s*"#,
        #"\s*rate\s+(?:[a-z0-9-]+-[0-9]+|d-[0-9]+)\s+(?:useful|noise)\s*"#,
    ].map { try! Regex($0).ignoresCase() }

    /// C11.6's effect of each control, by its word (hera's `vocab.CONTROL_EFFECTS`).
    private static let controlEffects = [
        "pause": "pause {steward}: it stops nudging and offering", "resume": "resume {steward}",
        "close": "close the topic +{topic}", "drop": "drop {name} from the topic and orphan its items",
        "undo": "undo decision D-{n}", "purpose": "change the topic's purpose", "members": "add members to the topic",
        "add": "add members to the topic", "channel": "change the steward's channel",
    ]

    /// Refuses text bound for `steward` that is no instruction, as hera's `grammar.check_steward_text` does for the
    /// grammar's plain forms (C8.6, C3.4): 422 `use_answer_bar` when a line of it, at LF, is in the answer grammar
    /// (`answerPatterns`), whatever `confirm` says; else 422 `confirm_control`, with `args.control` and `args.effect`,
    /// C11.6's line for the steward and its topic, for the first line that is a control `confirm` does not name
    /// (`control(of:)`). hera reads each line more loosely besides, past the marks, the emphasis, the quotation marks and
    /// the addressee a reader may read past (`nix-4: a`, `**pause**`, `nix-steward: pause`): those readings are hera's
    /// alone, for `script`.
    private func checkStewardText(_ text: String, confirm: String?, steward: String, topic: String?) throws(Refusal) {
        let lines = Self.sanitized(text).split(separator: "\n", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespaces) }
        if lines.contains(where: { line in Self.answerPatterns.contains { (try? $0.wholeMatch(in: line)) != nil } }) {
            throw refused("use_answer_bar")
        }
        for line in lines {
            guard let found = Self.control(of: line), found.control != confirm else { continue }
            var effect = Self.controlEffects[found.control] ?? found.control
            if topic == nil { effect = effect.replacingOccurrences(of: " +{topic}", with: "") }
            for (name, value) in ["steward": steward, "topic": topic ?? "", "name": found.argument, "n": found.argument] {
                effect = effect.replacingOccurrences(of: "{\(name)}", with: value)
            }
            throw refusal(422, "confirm_control", "Confirm: \(effect).",
                          args: obj(["control": .string(found.control), "effect": .string(effect)]))
        }
    }

    /// The control that `line` is, by its first word, in any case, and its argument (hera's `grammar.control_of`, its plain
    /// forms): `channel`, `purpose`, `members`, `add`, `pause`, `resume` or `close`, whatever follows; `drop` followed by a
    /// name, its argument; and `D-<n> undo`, its argument `<n>`. `nil` for any other line.
    private static func control(of line: String) -> (control: String, argument: String)? {
        guard let word = line.prefixMatch(of: /(\w+(?:-\w+)*)(.*)/) else { return nil }
        let first = word.1.lowercased(), rest = word.2.split(whereSeparator: \.isWhitespace)
        if ["channel", "purpose", "members", "add", "pause", "resume", "close"].contains(first) { return (first, "") }
        if first == "drop", word.2.first?.isWhitespace == true, !rest.isEmpty { return ("drop", rest.joined(separator: " ")) }
        if let decision = first.wholeMatch(of: /d-([0-9]+)/), rest.first?.lowercased() == "undo" {
            return ("undo", String(decision.1))
        }
        return nil
    }

    /// C11.2's `held` line of a Reply or a held Chat, `{verb} · {title} · Undo`, its title left out for a Positron item or
    /// one whose asker has none (C11.0), as an answer's is.
    private func heldLine(_ verb: String, _ item: JSONValue) -> String {
        let title = item["positron"] == .bool(true) ? nil : item["asker"]?["title"]?.stringValue
        return title.map { "\(verb) · \($0) · Undo" } ?? "\(verb) · Undo"
    }

    /// Takes a Reply or a held Chat in, as hera's `accept_reply` and `accept_held_chat` do (C3.3): `message_id` bound to
    /// `tuple`; the hold placed, and announced, first; a held Chat's session chat made when the log holds none, out of the
    /// stream; then the item `held`, its answer the call's, `answer_id` the `message_id` and `given_at` now, John's text
    /// withheld for a Positron item (C1.6).
    private mutating func holdText(
        _ hold: HoldRecord, messageId: String, item: JSONValue, tuple: JSONValue, path: String, choice: String, text: String?
    ) -> Reply {
        var hold = hold
        hold.before[hold.target] = item
        hold.messageId = messageId
        bindings[messageId] = Binding(op: hold.op, tuple: tuple, holdId: hold.id)
        let positron = item["positron"] == .bool(true)
        answerTexts[hold.target] = positron ? text.map { (messageId, $0) } : nil
        let answer = obj([
            "answer_id": .string(messageId), "by": .string("app"), "device_id": .string(Self.deviceId), "via": .null,
            "path": .string(path), "choice": .string(choice), "condition": .null, "text": positron ? .null : str(text),
            "given_at": stamp(currentTime), "hold_id": .string(hold.id), "due_at": stamp(hold.dueAt),
            "receipt": receiptJSON("held", code: hold.heldCode, text: hold.heldText, at: currentTime), "decision": .null,
        ])
        place(hold)
        if case .heldChat(let chatId, _, _, _) = hold.effect, let asker = item["asker"] {
            logChat(chatId, asker: asker, positron: positron)
        }
        changeItem(hold.target, at: currentTime) {
            $0.setting("state", .string("held")).setting("stream", .null).setting("reason", .null).setting("answer", answer)
        }
        return accept(hold.id)
    }

    /// Send again (C3.4, CC-20; hera's `_resend`), checked in hera's order: `resend_id` a UUID and `shown_message_id` in
    /// its form (`checkShown`), else 400 `malformed`; `hold_ms`; a replay by `resend_id` over the chat and the
    /// original's `message_id`; 404 `not_found` for no chat; a chat
    /// held or being sent (a Done for now holds it), 409 `already_answered`, and while a held Chat on an item of its
    /// session is under way (`heldChat(of:)`), 409 `already_answered` with that Chat as the winner (C3.3); an original
    /// whose delivery does not offer Send again, and one a Send again stands for, accepted and neither undone nor dropped,
    /// whatever its delivery then says (`sentAgain`), 409 `resend_unavailable`; then the checks of the route that the
    /// Send again goes by (hera's `_resend_route`; John's decisions of 2026-11-14 and of 2026-11-15). A discussion's
    /// turn held before its send, the message whose `binding` names its discussion, captures what its own body names,
    /// under `resend_id` (`capture`; CC-74), after the replay's return, so that a replay changes none, and goes again
    /// as a new turn of that discussion: its one check, `needs_pane` while the approved copy lacks R2, is hera's
    /// evidence, which `script` stands for. Where that capture is of the direct route's kind while the copy carries
    /// the handover (`routedDirect`; CC-75), it goes by the direct route instead, under that route's checks, a
    /// steward's grammar on the original's text among them. A message that binds none is the direct route's, and
    /// captures nothing: a chat whose session the catalog no longer lists is 422 `resend_needs_pane`, and
    /// `host_unreachable` is `script`'s. Accepted, it holds the chat, op `resend`, stores John's new message under
    /// `resend_id` with the original's text, `in_hold`, its `binding` the original's discussion where it goes to that
    /// discussion and none where the direct route carries it, and turns the original's `resend` false.
    private mutating func resend(chat chatId: String, message original: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        guard let resendId = body["resend_id"]?.stringValue, Ids.isUUID(resendId) else { throw malformed }
        try checkShown(body)
        let ms = try holdMs(body)
        let tuple = JSONValue.array([.string(chatId), .string(original)])
        if let replayed = try replay(resendId, tuple, op: "resend") { return replayed }
        followCatalog(chatId, at: currentTime)
        guard let chat = self.chat(chatId) else { throw notFound }
        if ["held", "sending"].contains(chat["state"]?.stringValue ?? "") { throw alreadyAnswered(chat) }
        if let held = chat["chat"]?["session_id"]?.stringValue.flatMap(heldChat(of:)) { throw alreadyAnswered(held) }
        guard let sent = message(chatId, original), sent["delivery"]?["resend"] == .bool(true), !sentAgain.contains(original)
        else { throw refused("resend_unavailable") }
        // A discussion's turn captures what the chat shows at this tap, against its own discussion, and goes again as
        // a turn of it unless that capture is of the direct route's kind (hera's `_resend_captured`, `_resend_route`).
        let captured = sent["binding"]?.stringValue == nil ? nil : capture(in: chatId, body, discussion: sent["binding"] ?? .null)
        let discussion = captured.map(routedDirect) ?? true ? nil : sent["binding"]?.stringValue
        if discussion == nil {
            guard let session = chat["chat"]?["session_id"]?.stringValue, isListed(session) else {
                throw refused("resend_needs_pane")
            }
            if captured != nil, let steward = steward(of: session, chat: chat), let words = withWords(sent)["text"]?.stringValue {
                try checkStewardText(words, confirm: nil, steward: steward.name, topic: steward.topic)
            }
        }
        var hold = HoldRecord(op: "resend", target: chatId, dueAt: due(in: ms),
                              effect: .resend(chatId: chatId, messageId: resendId, original: original))
        hold.messageId = resendId
        bindings[resendId] = Binding(op: "resend", tuple: tuple, holdId: hold.id)
        captures[resendId] = captured
        sentAgain.insert(original)
        // hera's `_accept`: the hold is placed, and announced, before the messages change (F25).
        place(hold)
        appendMessage(johnsMessage(
            chatId: chatId, messageId: resendId, text: withWords(sent)["text"] ?? .null, binding: str(discussion),
            delivery: deliveryJSON("in_hold", holdId: hold.id, dueAt: hold.dueAt), at: currentTime),
            positron: chat["positron"] == .bool(true), at: currentTime)
        changeMessage(chatId, original, at: currentTime) { $0.setting(["delivery", "resend"], .bool(false)) }
        return accept(hold.id)
    }

    /// The chat `id` names, whole: an item whose id is a chat's and that carries `chat`; `nil` for any other.
    private func chat(_ id: String) -> JSONValue? {
        guard id.hasPrefix("chat:"), let item = snapshot(id), item["chat"]?.isNull == false else { return nil }
        return item
    }

    /// Done for now (C3.4; hera's `_done`): `hold_ms`; 404 `not_found` for an id that names no chat; 409 `already_answered`
    /// for a chat out of the stream, held or being sent among them (M21). An open chat is `held` while the hold lasts, and a
    /// chat in another state of its run is left as it is (F26).
    private mutating func done(_ chatId: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let ms = try holdMs(try object(of: request))
        guard let chat = self.chat(chatId) else { throw notFound }
        if chat["stream"]?.isNull != false { throw alreadyAnswered(chat) }
        let taking = chat["state"]?.stringValue == "open" ? [chatId] : []
        return hold(HoldRecord(op: "done", target: chatId, dueAt: due(in: ms), effect: .done), taking: taking)
    }

    /// Mark read, Not a question, or with `read` false an unread (C3.3; hera's `_read_given`, `_markable`; M21): `read` true
    /// with `reason` `read` or `noise`, or false with `reason` null, else 400 `malformed`; `hold_ms`; then the item
    /// (`markable`).
    private mutating func readItem(_ id: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        guard let read = body["read"]?.boolValue else { throw malformed }
        let reason = body["reason"] ?? .null
        guard read ? ["read", "noise"].contains(reason.stringValue ?? "") : reason.isNull else { throw malformed }
        let ms = try holdMs(body)
        let item = try markable(snapshot(id), read: read)
        let effect: HoldRecord.Effect = if !read {
            .unread
        } else if body["reason"]?.stringValue == "noise" {
            .read(code: "noise", text: "Noise")
        } else {
            .read(code: "marked_read", text: "Marked read")
        }
        // A Mark read takes its item `held`, but one marked read already, which it leaves as it is (hera's `_takes`; F26); an
        // unread leaves its item marked read while it is held.
        let taking = read && item["state"]?.stringValue != "marked_read" ? [id] : []
        return hold(HoldRecord(op: read ? "read" : "unread", target: id, dueAt: due(in: ms), effect: effect), taking: taking)
    }

    /// Hera's `_markable`: 404 `not_found`; a chat, 422 `use_done`; an item held or being sent, 409 `already_answered`; for an
    /// unread, an item no longer marked read, 409 `item_changed`; for a Mark read, an item neither in the stream nor marked
    /// read already, 409 `already_answered`.
    private func markable(_ item: JSONValue?, read: Bool) throws(Refusal) -> JSONValue {
        guard let item else { throw notFound }
        let state = item["state"]?.stringValue ?? ""
        if item["id"]?.stringValue?.hasPrefix("chat:") == true { throw refused("use_done") }
        if ["held", "sending"].contains(state) { throw alreadyAnswered(item) }
        if !read, state != "marked_read" { throw refused("item_changed") }
        if read, item["stream"]?.isNull != false, state != "marked_read" { throw alreadyAnswered(item) }
        return item
    }

    /// A batch of notices marked read (C3.3; hera's `_batch_given`, `_mark_batch`; M21): `ids` a list of 1 to 200 strings,
    /// each kept once in its order, else 400 `malformed`; `hold_ms`; then 404 `not_found` for any id that names no item, 422
    /// `notices_only` for any that is no notice, and each `markable`.
    private mutating func readBatch(_ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        guard let given = body["ids"]?.arrayValue, (1...200).contains(given.count) else { throw malformed }
        let strings = given.compactMap(\.stringValue)
        guard strings.count == given.count, let first = strings.first else { throw malformed }
        var seen: Set<String> = []
        let ids = strings.filter { seen.insert($0).inserted }
        let ms = try holdMs(body)
        let items = ids.compactMap { snapshot($0) }
        guard items.count == ids.count else { throw notFound }
        guard items.allSatisfy({ $0["kind"]?.stringValue == "notice" }) else { throw refused("notices_only") }
        for item in items { _ = try markable(item, read: true) }
        var hold = HoldRecord(op: "read-batch", target: first, dueAt: due(in: ms), effect: .readBatch)
        hold.targets = ids
        let taking = ids.filter { snapshot($0).map { $0["state"]?.stringValue != "marked_read" } ?? false }
        return self.hold(hold, taking: taking)
    }

    /// An answer, checked in hera's order (`_given`, `_check_item`; M21): the body's shape, 400 `malformed`, and its
    /// `hold_ms`; a replay; then the item: 404 `not_found`; 409 `already_answered` for one held, being sent or decided
    /// (`taken`); 422 `not_answerable` for a kind but poll and yes/no; the choice, 422 `invalid_choice` for none of its
    /// options, checked before the mark, so that a permission dialog's always-allow key, which a needs-pane card never
    /// serves, is refused as no option (C1.2); a needs-pane mark, 409 `labels_differ` for the labels' line, else 422
    /// `needs_pane`; an option its own reason disables refused by that reason; a condition on an item that is no steward question, 422 `condition_not_allowed`; and
    /// for a risky or protected item a swipe, 422 `risky_path`, or the outbox, 422 `risky_outbox`. The display digest and a
    /// steward's readiness are hera's evidence, which `script` stands for.
    private mutating func answerItem(_ id: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        guard let answerId = body["answer_id"]?.stringValue, Ids.isUUID(answerId), let key = body["choice"]?.stringValue,
              body["condition"].map({ $0.isNull || $0.stringValue != nil }) ?? true,
              let digest = body["display_digest"]?.stringValue, digest.wholeMatch(of: /[0-9a-f]{64}/) != nil,
              body["given_at"]?.stringValue.flatMap(WireTime.init(string:)) != nil, body["outbox"]?.boolValue != nil,
              let path = body["path"]?.stringValue, ["screen", "swipe", "keyboard"].contains(path)
        else { throw malformed }
        let ms = try holdMs(body)
        let tuple = JSONValue.array([.string(id), .string(key), body["condition"] ?? .null, body["display_digest"] ?? .null,
                                     body["path"] ?? .null])
        if let replayed = try replay(answerId, tuple, op: "answer") { return replayed }
        guard let item = snapshot(id) else { throw notFound }
        if taken(item) || questionGone(item) { throw alreadyAnswered(item) }
        guard ["poll", "yesno"].contains(item["kind"]?.stringValue ?? "") else { throw refused("not_answerable") }
        let options = withText(item, context: false)["options"]?.arrayValue ?? []
        guard let chosen = options.first(where: { $0["key"]?.stringValue == key }) else { throw refused("invalid_choice") }
        if let mark = item["marks"]?["needs_pane"]?.stringValue {
            throw refused(mark == Self.labelsDiffer ? "labels_differ" : "needs_pane")
        }
        if chosen["enabled"]?.boolValue == false {
            let reason = chosen["disabled_reason"]?.stringValue ?? ""
            throw refused(Self.disabledBy[reason] ?? "choice_needs_pane")
        }
        if body["condition"]?.stringValue != nil, !id.hasPrefix("stq:") { throw refused("condition_not_allowed") }
        if item["risk"]?["level"]?.stringValue != "routine" {
            if path == "swipe" { throw refused("risky_path") }
            if body["outbox"]?.boolValue == true { throw refused("risky_outbox") }
        }
        let positron = item["positron"] == .bool(true)
        // C1.6 withholds `asker.title` from every stored or pushed form, as C1.5 drops `{default}`, so the receipt of a Positron
        // answer leaves the title out, in the 202 and in the stored `answer.receipt` (the gateway plan's reading of C11.2), and
        // so does that of an item whose asker shows no title (hera's HELD_UNTITLED; M22).
        let title = positron ? nil : item["asker"]?["title"]?.stringValue
        let text = title.map { "Answered \(key) · \($0) · Undo" } ?? "Answered \(key) · Undo"
        var hold = HoldRecord(op: "answer", target: id, dueAt: due(in: ms), effect: .answer(key: key))
        hold.before[id] = item
        hold.answerId = answerId
        hold.heldText = text
        hold.givenAt = body["given_at"]?.stringValue.flatMap(WireTime.init(string:)) ?? currentTime
        hold.outbox = body["outbox"]?.boolValue == true
        bindings[answerId] = Binding(op: "answer", tuple: tuple, holdId: hold.id)
        let given = body["given_at"] ?? stamp(currentTime)
        let answer = obj([
            "answer_id": .string(answerId), "by": .string("app"), "device_id": .string(Self.deviceId), "via": .null,
            "path": body["path"] ?? .null, "choice": .string(key), "condition": positron ? .null : body["condition"] ?? .null,
            "text": .null, "given_at": given, "hold_id": .string(hold.id), "due_at": stamp(hold.dueAt),
            "receipt": receiptJSON("held", text: text, at: currentTime), "decision": .null,
        ])
        // hera's `_accept`: the hold is placed, and announced, before the item that holds the answer (F25).
        place(hold)
        changeItem(id, at: currentTime) {
            $0.setting("state", .string("held")).setting("stream", .null).setting("reason", .null).setting("answer", answer)
        }
        return accept(hold.id)
    }

    /// C1.4's states in which an item's own answer is under way or has decided it, and those in which another decided it:
    /// either is taken, as hera's `_taken` reads them (an item marked read stays answerable, its source being hera's evidence).
    private static let ownAnswer = ["held", "sending", "answered", "awaiting_confirmation", "uncertain"]
    private static let decidedElsewhere = ["not_applied", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy"]

    /// Whether another write holds `item` or it is decided (hera's `_taken` with no store, its source unread), which
    /// every call that takes an item asks: an answer, a Reply, a held Chat, More and Drop.
    private func taken(_ item: JSONValue) -> Bool {
        let state = item["state"]?.stringValue ?? ""
        return Self.ownAnswer.contains(state) || Self.decidedElsewhere.contains(state)
    }

    /// Whether `item` is a declared question's `ask:` item `refused` out of the stream: its own answer's check closed
    /// it, its question gone (C8.12's `changed` row), which ended its declaration. The answer call alone takes such
    /// an item for decided (hera passes its store to `_taken` there and nowhere else), once no declaration stands on
    /// it, so that no later answer is held, sent `changed` again, or by an Undo put back `open` for good (F3 and M6 of
    /// phase 2D's whole-branch review); its winner is not known (`alreadyAnswered`). A Reply and a held Chat on it
    /// fall to their own escape checks (G5 of the fix wave's re-review). The fake keeps no declarations: the state
    /// says it, since only that close leaves an `ask:` item so.
    private func questionGone(_ item: JSONValue) -> Bool {
        item["id"]?.stringValue?.hasPrefix("ask:") == true && item["state"]?.stringValue == "refused"
            && item["stream"]?.isNull != false
    }

    /// C3.1's 409 for a taken `item` (hera's `_already_answered`): its winner beside it, and as args its choice, the item's
    /// default and its Positron flag, a Positron item's default left out (C1.6); the line by the winner's `by`, C11.1's six
    /// (M22). The winner is the one kept for an item that closed on outside evidence, a message of John's or a withdrawal
    /// (`winners`; C8.12, C1.8); else the Mark read, batch or Done for now that holds the item, by this device, with no
    /// choice; else the answer the item holds or was decided by, at its tap, a Reply and a Chat on a menu with no choice
    /// (C3.1); else an unknown one.
    private func alreadyAnswered(_ item: JSONValue) -> Refusal {
        let winner: JSONValue
        let answer = item["answer"] ?? .null
        if let kept = winners[item["id"]?.stringValue ?? ""] {
            winner = kept
        } else if item["state"]?.stringValue == "held", answer["hold_id"]?.stringValue == nil,
           let holding = holdOrder.reversed().compactMap({ holds[$0] }).first(where: {
               $0.state == "held" && ["read", "read-batch", "done"].contains($0.op)
                   && $0.named.contains(item["id"]?.stringValue ?? "")
           }) {
            winner = obj(["by": .string("app"), "device_id": .string(Self.deviceId), "via": .null, "choice": .null,
                          "at": stamp(holding.placedAt)])
        } else if Self.ownAnswer.contains(item["state"]?.stringValue ?? ""), !answer.isNull {
            // hera's `_winning_choice`: a Reply, whose row is "Type something.", and a Chat on a menu, whose row is "Chat
            // about this", win with no choice, neither row being an option the card showed; a No, then chat keeps its No's.
            let path = answer["path"]?.stringValue
            let text = answer["text"]?.stringValue ?? answerTexts[item["id"]?.stringValue ?? ""]?.text
            let noChoice = path == "text" || (path == "chat" && text == nil)
            winner = obj(["by": answer["by"] ?? .string("unknown"), "device_id": answer["device_id"] ?? .null,
                          "via": answer["via"] ?? .null, "choice": noChoice ? .null : answer["choice"] ?? .null,
                          "at": answer["given_at"] ?? stamp(currentTime)])
        } else {
            winner = obj(["by": .string("unknown"), "device_id": .null, "via": .null, "choice": .null,
                          "at": item["reason"]?["at"] ?? stamp(currentTime)])
        }
        let positron = item["positron"] == .bool(true)
        let key = winner["choice"]?.stringValue
        let dflt = item["default"]?["text"]?.stringValue
        var args: [String: JSONValue] = ["key": str(key), "positron": .bool(positron)]
        if !positron { args["default"] = str(dflt) }
        return refusal(409, "already_answered", winnerLine(winner, default: positron ? nil : dflt), args: .object(args),
                       beside: ["winner": winner])
    }

    /// C11.1's line of `already_answered` for `winner` (hera's `already_answered_line`): by its `by`, the key left out when the
    /// choice is unknown; this device named by the name its pairing gave, any other as `another device`.
    private func winnerLine(_ winner: JSONValue, default dflt: String?) -> String {
        let key = winner["choice"]?.stringValue.flatMap { $0.isEmpty ? nil : $0 }
        switch winner["by"]?.stringValue {
        case "discord": return key.map { "Already answered on Discord: \($0)." } ?? "Already answered on Discord."
        case "app":
            let device = winner["device_id"]?.stringValue == Self.deviceId ? deviceName : "another device"
            return key.map { "Already answered on \(device): \($0)." } ?? "Already answered on \(device)."
        case "ha": return key.map { "Already answered from a notification: \($0)." } ?? "Already answered from a notification."
        case "policy": return "Approved by your standing policy."
        case "steward-default":
            let at = winner["at"]?.stringValue.flatMap(WireTime.init(string:)) ?? currentTime
            let hhmm = Lines.hm(at.date, TimeZone(identifier: "UTC")!)
            return dflt.map { "Default applied \(hhmm)Z: \($0)." } ?? "Default applied \(hhmm)Z."
        default: return key.map { "Already answered in the pane (\($0))." } ?? "Already answered in the pane."
        }
    }

    /// An Undo (C3.3; hera's `Holds.cancel`): 404 `hold_not_found`, `Nothing to undo.`, for a hold the fake does not
    /// hold, one pruned among them, and for one the gateway dropped, before it took effect, its item having closed on
    /// outside evidence (`closeOnEvidence`), or as its applier sent nothing (`beginSend`), which leaves nothing to undo;
    /// 409 `hold_applied` for one that took effect, which one due by the clock does first; else 200 `cancelled`, each
    /// item the hold took, still `held`, back as it was, and the same body again for a hold cancelled already.
    private mutating func cancelHold(_ id: String) throws(Refusal) -> Reply {
        guard var hold = holds[id], !pruned.contains(id) else { throw refusal(404, "hold_not_found", "Nothing to undo.") }
        if hold.state == "held", hold.dueAt <= currentTime {
            apply(id)
            hold = holds[id]!
        }
        if hold.state == "dropped" { throw refusal(404, "hold_not_found", "Nothing to undo.") }
        if hold.state == "applied" { throw refusal(409, "hold_applied", "Too late to undo: already sent.") }
        if hold.state == "held" {
            hold.state = "cancelled"
            holds[id] = hold
            let at = currentTime
            // hera's `_release`: each item the write took, still `held`, back as it was, each with its own event, before the
            // hold's (F26).
            for target in hold.named {
                guard let before = hold.before[target], snapshot(target)?["state"]?.stringValue == "held" else { continue }
                changeItem(target, at: at) { _ in before }
            }
            switch hold.effect {
            case .message(let chatId, let messageId):
                changeMessage(chatId, messageId, at: at) { $0.setting("delivery", deliveryJSON("cancelled")) }
            case .resend(let chatId, let messageId, let original):
                changeMessage(chatId, messageId, at: at) { $0.setting("delivery", deliveryJSON("cancelled")) }
                changeMessage(chatId, original, at: at) { $0.setting(["delivery", "resend"], .bool(true)) }
                sentAgain.remove(original)
            default:
                break
            }
            append("hold", holdEvent(hold), at: at)
        }
        return reply(200, obj(["hold_id": .string(id), "state": .string("cancelled"), "op": .string(hold.op),
                               "target": .string(hold.target)]))
    }

    /// Takes the hold `id` effect, at its due time (C2.3), in hera's order (F25): the `hold` event `applied` first, as
    /// `Holds._begin` announces it before the applier runs; then an answer's item `sending`, with C11.2's `Sending {key}`, as
    /// `_apply_answer` sets it before its executor, and `answered` with `✓ Recorded`, or as the router refused it
    /// (`nextAnswerRefused`); for an `ask:` item, as the send of its label ends (`nextDeclaredAnswerOutcome`; C8.12's
    /// table); for a steward's question, `sending` still with the receipt `sent`, until the engine's next tick has the
    /// steward apply it (`stewardApplies`); a message `sending`, as `_apply_message`
    /// sets it, and then `saved` on the discussion route (M24), where it waits for the director to bind it (`unbound`,
    /// `directorBinds`), or as the direct route's send ends (`sendDirect`), unless a held Chat on its session is under
    /// way, when it is sent nothing (`beginSend`); a Reply's and a held Chat's item as
    /// the router's outcome leaves it (`settleText`); and the items of every other write as their appliers leave them.
    private mutating func apply(_ id: String) {
        guard var hold = holds[id], hold.state == "held" else { return }
        hold.state = "applied"
        holds[id] = hold
        let at = hold.dueAt
        append("hold", holdEvent(hold), at: at)
        switch hold.effect {
        case .answer(let key):
            let given = hold.givenAt ?? at
            let sending = hold.outbox ? Lines.sendingOffline(key: key, givenAt: Lines.hm(given.date, Self.zone))
                : Lines.sending(key: key)
            changeItem(hold.target, at: at) {
                $0.setting("state", .string("sending")).setting("stream", .null)
                    .setting(["answer", "receipt"], receiptJSON("sending", text: sending, at: at))
                    .setting(["answer", "hold_id"], .null).setting(["answer", "due_at"], .null)
            }
            if hold.target.hasPrefix("stq:") {
                // A steward's question (§12.4 B, C1.2): the letter is typed into the steward's session, and the receipt is
                // `sent`, the item `sending` still, until the steward applies it at its next turn (`tick`).
                let receipt = receiptJSON("sent", text: Self.sentToSteward, at: at)
                changeItem(hold.target, at: at) { $0.setting(["answer", "receipt"], receipt) }
                holds[id]?.settled = receipt
                stewardSent[hold.target] = (id, key, given)
                break
            }
            if !hold.target.hasPrefix("ask:"), let refusal = answerRefusal {
                // The router refused the card's plain answer (C8.2's table), which only this hold takes.
                answerRefusal = nil
                let refused = refusalWrite(refusal, at: at)
                let inRun = ["open", "uncertain", "refused"].contains(refused.state)
                changeItem(hold.target, at: at) { item in
                    var out = item.setting("state", .string(refused.state))
                        .setting("stream", inRun ? .string(Self.run(of: item)) : .null)
                        .setting("reason", refused.reason).setting(["answer", "receipt"], refused.receipt)
                    for (mark, value) in refused.marks { out = out.setting(["marks", mark], value) }
                    return out
                }
                holds[id]?.settled = refused.receipt
                break
            }
            let secs = max(0, Int(((Double(at.millis - given.millis)) / 1000).rounded()))
            // An `ask:` item's label goes by the direct route, and its send ends as the test set it (C8.12's table), which
            // only this hold takes; any other answer is recorded.
            var outcome = DeclaredAnswerOutcome.recorded
            if hold.target.hasPrefix("ask:") { swap(&outcome, &declaredOutcome) }
            let (state, inRun, reason, receipt): (String, Bool, JSONValue, JSONValue) = switch outcome {
            case .recorded:
                ("answered", false, reasonJSON("answered", "Answered \(key) · \(secs) s", at: at),
                 receiptJSON("recorded", text: "✓ Recorded", at: at))
            case .uncertain:
                ("uncertain", true, reasonJSON("uncertain", Self.uncertainLine, at: at),
                 receiptJSON("uncertain", text: Self.uncertainLine, at: at))
            case .notSent:
                ("open", true, .null, receiptJSON("refused", code: "not_sent", text: "Not sent", at: at))
            case .changed:
                ("refused", false, reasonJSON("refused", "Changed or answered in the pane; nothing sent", at: at),
                 receiptJSON("refused", code: "changed", text: Self.changedLine, at: at))
            }
            changeItem(hold.target, at: at) { item in
                item.setting("state", .string(state)).setting("stream", inRun ? .string(Self.run(of: item)) : .null)
                    .setting("reason", reason).setting(["answer", "receipt"], receipt)
            }
            holds[id]?.settled = receipt
        case .read(let code, let text):
            markRead(hold.target, reasonJSON(code, text, at: at), at: at)
        case .unread:
            changeItem(hold.target, at: at) {
                $0.setting("state", .string("open")).setting("stream", .string(Self.run(of: $0))).setting("reason", .null)
            }
        case .readBatch:
            // hera's `_apply_read_batch`: each notice while it is still as the batch left it, `held` where the batch
            // took it, else marked read already; one that left meanwhile, withdrawn in the hold, is passed over.
            for target in hold.named {
                let left = hold.before[target] == nil ? "marked_read" : "held"
                guard snapshot(target)?["state"]?.stringValue == left else { continue }
                markRead(target, reasonJSON("marked_read", "Marked read", at: at), at: at)
            }
        case .done:
            // A chat out of the stream carries its declaration no longer (C8.12), which hera's next tick takes off.
            let line = "Done for now \(Lines.hm(at.date, Self.zone))"
            changeItem(hold.target, at: at) {
                Self.undeclared($0).setting("state", .string("done_for_now")).setting("stream", .null)
                    .setting("reason", reasonJSON("done_for_now", line, at: at))
            }
        case .message(let chatId, let messageId):
            guard beginSend(hold, chatId, messageId, original: nil, at: at), let chat = self.chat(chatId) else { break }
            // By the route it was accepted for: the chat's, or the direct route for a reply under a message that the
            // director does not hold (`directed`; C3.4, CC-75).
            if chat["chat"]?["route"]?.stringValue == "conductor" || directed.contains(messageId) {
                sendDirect(chatId, messageId, at: at)
            } else {
                changeMessage(chatId, messageId, at: at) {
                    $0.setting("delivery", deliveryJSON("saved", line: "Saved", savedAt: at))
                }
                unbound.append((chatId, messageId))
            }
        case .resend(let chatId, let messageId, let original):
            // Send again goes by the route that its acceptance settled (C3.4): one that binds its original's discussion
            // is that discussion's next turn, `saved` as a first send is; any other is the direct route's.
            guard beginSend(hold, chatId, messageId, original: original, at: at) else { break }
            if message(chatId, messageId)?["binding"]?.stringValue != nil {
                changeMessage(chatId, messageId, at: at) {
                    $0.setting("delivery", deliveryJSON("saved", line: "Saved", savedAt: at))
                }
                unbound.append((chatId, messageId))
            } else {
                sendDirect(chatId, messageId, at: at)
            }
        case .reply:
            settleText(hold, at: at)
        case .heldChat(let chatId, let noThenChat, _, let text):
            let outcome = settleText(hold, at: at)
            let typed: Bool? = switch outcome {
            case .recorded, .recordedNoBaseline: true
            case .recordedNotTyped: false
            default: nil
            }
            guard typed != nil, let item = hold.before[hold.target] else { break }
            chatRecorded(chatId, item: item, messageId: hold.messageId, text: noThenChat ? text : nil, typed: typed,
                         baseline: outcome != .recordedNoBaseline, at: at)
        case .nothing:
            break
        }
    }

    /// The run an item open in the stream takes: `blocking` for a blocking one, else `rest` (C1.4).
    private static func run(of item: JSONValue) -> String {
        item["blocking"]?["value"] == .bool(true) ? "blocking" : "rest"
    }

    /// The first step of a message's or a Send again's applier (hera's `_apply_message`), and whether the send goes on.
    /// While a held Chat on an item of the chat's session is under way, the message, accepted before that Chat, is sent
    /// nothing (C3.3): its hold is dropped `not_sent`, it reads `refused`, `Not sent`, and a Send again's `original`
    /// offers Send again once more. Otherwise the message is `sending`, and a chat out of the stream with no reason, one
    /// just made, comes back into its run as John's message goes (C3.4).
    private mutating func beginSend(
        _ hold: HoldRecord, _ chatId: String, _ messageId: String, original: String?, at: WireTime
    ) -> Bool {
        guard let chat = self.chat(chatId) else { return false }
        if chat["chat"]?["session_id"]?.stringValue.flatMap(heldChat(of:)) != nil {
            changeMessage(chatId, messageId, at: at) { $0.setting("delivery", deliveryJSON("refused", line: "Not sent")) }
            if let original {
                changeMessage(chatId, original, at: at) { $0.setting(["delivery", "resend"], .bool(true)) }
                sentAgain.remove(original)
            }
            holds[hold.id]?.state = "dropped"
            holds[hold.id]?.dropReason = reasonJSON("not_sent", "Not sent", at: at)
            append("hold", holdEvent(holds[hold.id]!), at: at)
            return false
        }
        changeMessage(chatId, messageId, at: at) { $0.setting("delivery", deliveryJSON("sending", line: "Sending")) }
        if chat["state"]?.stringValue == "done_for_now", chat["reason"]?.isNull != false {
            changeItem(chatId, at: at) {
                $0.setting("state", .string("open")).setting("stream", .string(Self.run(of: $0))).setting("reason", .null)
            }
        }
        return true
    }

    /// The direct route's send of John's message `messageId`, `sending` in the chat `chatId` (C8.6, C2.2; hera's
    /// `delivery_of`), as `nextSendOutcome` says: `sent`, `Sent; no reply matched yet` or `Queued; the session is working`,
    /// the message then waiting for its reply (`waiting`); `held_unsent` with Send again; `held_uncertain`;
    /// `session_stopped`, its time in hera's zone; or `refused`, `Not sent`. A message `sent` closes the session's open
    /// `ask:` items and ends its chat's declaration (`johnsMessageSent`; C8.12). The chat's turn follows (`turnFollows`).
    /// Into a chat that a discussion binds, a send that a writer of the discussion route stands before is not made
    /// (`otherWriter`; C8.6): `held_unsent`, `Held: nothing sent`, with Send again.
    private mutating func sendDirect(_ chatId: String, _ messageId: String, at: WireTime) {
        if otherWriter(in: chatId) {
            // One writer at a time (C8.6): nothing is typed, and the outcome that a test set stays for the next send.
            changeMessage(chatId, messageId, at: at) {
                $0.setting("delivery", deliveryJSON("held_unsent", line: "Held: nothing sent", resend: true))
            }
            turnFollows(chatId, at: at)
            return
        }
        let outcome = sendOutcome
        sendOutcome = .sent
        let delivery = switch outcome {
        case .sent: deliveryJSON("sent", line: "Sent; no reply matched yet", sentAt: at)
        case .queued: deliveryJSON("sent", line: "Queued; the session is working", sentAt: at)
        case .notSentMenu:
            deliveryJSON("held_unsent", line: "Not sent: a menu or a draft is open in the session", resend: true)
        case .notSentWorking: deliveryJSON("held_unsent", line: "Not sent: the session is working", resend: true)
        case .sessionChanged: deliveryJSON("held_unsent", line: "Held: nothing sent", resend: true)
        case .uncertain: deliveryJSON("held_uncertain", line: "Held: input may have landed; check the session")
        case .sessionStopped:
            deliveryJSON("session_stopped",
                         line: "Session stopped \(Lines.hm(at.date, Self.zone)); your message was not sent")
        case .refused: deliveryJSON("refused", line: "Not sent")
        }
        changeMessage(chatId, messageId, at: at) { $0.setting("delivery", delivery) }
        if outcome == .sent || outcome == .queued {
            waiting[chatId, default: []].append(messageId)
            johnsMessageSent(chatId, at: at)
        }
        turnFollows(chatId, at: at)
    }

    /// What a message of John's that the direct route sent to the session of the chat `chatId`, at `at`, brings about
    /// beside its own delivery (C8.12 "Pinned in the chat as a menu is", "The winner of an `ask:` item"). Each `ask:` item
    /// of the session that is `open`, or `held` under a hold still pending, closes `answered`, `Answered (text)`, John
    /// having answered in his own words: the hold is dropped by that close, `Not sent: already answered on {device
    /// name}`, so that no letter follows his words, and the winner kept is this device, with no choice, at the send
    /// (`closeOnEvidence`). One `uncertain`, `refused`, marked read or closed is left as it is, for the session's own
    /// evidence. And the chat's declaration ends (`undeclared`).
    private mutating func johnsMessageSent(_ chatId: String, at: WireTime) {
        guard let chat = self.chat(chatId), let session = chat["chat"]?["session_id"]?.stringValue else { return }
        let winner = obj(["by": .string("app"), "device_id": .string(Self.deviceId), "via": .null, "choice": .null,
                          "at": stamp(at)])
        for item in snapshots where item["asker"]?["session_id"]?.stringValue == session {
            guard let id = item["id"]?.stringValue, id.hasPrefix("ask:") else { continue }
            let state = item["state"]?.stringValue
            guard state == "open" || (state == "held" && isHeldByPendingHold(id)) else { continue }
            closeOnEvidence(id, winner: winner, at: at) {
                Self.closed($0, "answered", reasonJSON("answered_text", "Answered (text)", at: at))
            }
        }
        if chat["shape"]?.stringValue == "declared" { changeItem(chatId, at: at, Self.undeclared) }
    }

    /// `chat` with its declaration ended (C8.12 "What was declared stands while the declared question does"; hera's
    /// `shape.declared.undecorate`): `derived` again, nothing blocking, nothing time-sensitive and no deadline, in the
    /// `rest` run where it was in the blocking one. Its risk is the chat's own again: one that stood on the declared
    /// floor, its rule `declared-protected` or `declared-risky`, is routine with no rule, which stands for hera's
    /// reading of the chat's ask by C1.2's rules, of which the fake has none; one under a rule of the chat's own
    /// stays, as does the context's word. The four endings call it: John's message sent (`johnsMessageSent`), the
    /// agent's next message joined (`sessionReplies`), the chat out of the stream (`apply`'s Done for now, `withdraws`)
    /// and the session moved on (`withdraws`). A chat that carries no declaration is as it was, and so is an item
    /// that is no chat: a card's decoration lasts while its router row does.
    private static func undeclared(_ chat: JSONValue) -> JSONValue {
        guard chat["chat"]?.isNull == false, chat["shape"]?.stringValue == "declared" else { return chat }
        var out = chat.setting("shape", .string("derived"))
            .setting("blocking", obj(["value": .bool(false), "how": .null, "blocks": .null]))
            .setting("time_sensitive", obj(["value": .bool(false), "how": .null])).setting("deadline", .null)
        if ["declared-protected", "declared-risky"].contains(chat["risk"]?["rule"]?.stringValue ?? "") {
            out = out.setting(["risk", "level"], .string("routine")).setting(["risk", "rule"], .null)
        }
        return chat["stream"]?.stringValue == "blocking" ? out.setting("stream", .string("rest")) : out
    }

    // MARK: Items that leave on outside evidence (C1.8, C8.12)

    /// Whether a hold still pending took the item `id` `held` (`HoldRecord.before`).
    private func isHeldByPendingHold(_ id: String) -> Bool {
        holds.values.contains { $0.state == "held" && $0.before[id] != nil }
    }

    /// `item` out of the stream in `state`, with `reason`.
    private static func closed(_ item: JSONValue, _ state: String, _ reason: JSONValue) -> JSONValue {
        item.setting("state", .string(state)).setting("stream", .null).setting("reason", reason)
    }

    /// Closes the item `id` on evidence that is no answer of its own, at `at`, as `close` makes it (C3.1 "If the item
    /// resolves during the hold", C1.8, C8.12), in the order hera writes it (M13 of phase 2D's whole-branch review). First
    /// the item, through `closing`, its answer as its hold left it, as the engine's `_close` writes the item before it
    /// tells the hold manager. Then each hold still `held` that took the item is dropped (`Holds._drop`): an answer that
    /// the hold placed takes the receipt `dropped`, `resolved`, with C11.2's line, `Not sent: ` and C11.1's line for
    /// `winner` with its first letter lowered and its closing period dropped, or `Not sent` alone for no winner and for
    /// one not known, and is held no more, its `hold_id` and `due_at` `null`, in an event of the item; an item with no
    /// answer of that hold keeps what it has; and the hold's event follows, `dropped` with the reason `resolved` and the
    /// same line. A batch of notices marked read is not dropped (hera's `Applier.drop_when_resolved`, false for
    /// `read-batch` alone; M5 and M9): one notice's end is no reason to drop the others', so its hold stays `held`, an
    /// Undo of it still gives back the notices it holds, and its applier passes over the one that left (`apply`). A
    /// `winner` given is kept for the 409 of a later answer (`alreadyAnswered`).
    private mutating func closeOnEvidence(
        _ id: String, winner: JSONValue?, at: WireTime, _ close: (JSONValue) -> JSONValue
    ) {
        let known = winner.flatMap { $0["by"]?.stringValue == "unknown" ? nil : $0 }
        let line = known.map { "Not sent: " + Self.afterNotSent(winnerLine($0, default: nil)) } ?? "Not sent"
        let receipt = receiptJSON("dropped", code: "resolved", text: line, at: at)
        changeItem(id, at: at, close)
        for holdId in holdOrder {
            guard let hold = holds[holdId], hold.state == "held", hold.op != "read-batch", hold.before[id] != nil
            else { continue }
            holds[holdId]?.state = "dropped"
            holds[holdId]?.dropReason = reasonJSON("resolved", line, at: at)
            holds[holdId]?.settled = receipt
            if snapshot(id)?["answer"]?["hold_id"]?.stringValue == holdId {
                changeItem(id, at: at) {
                    $0.setting(["answer", "receipt"], receipt).setting(["answer", "hold_id"], .null)
                        .setting(["answer", "due_at"], .null)
                }
            }
            append("hold", holdEvent(holds[holdId]!), at: at)
        }
        if let winner { winners[id] = winner }
    }

    /// A winner's line as it follows `Not sent: ` (C11.2's `dropped`, `resolved`): its first letter lowered and its
    /// closing period dropped.
    private static func afterNotSent(_ line: String) -> String {
        let body = line.hasSuffix(".") ? line.dropLast() : line[...]
        return body.prefix(1).lowercased() + body.dropFirst()
    }

    /// The gateway withdraws `itemId` on its own evidence, now (`FakeGateway.withdraws`; C1.8's rules 5, 6 and 7): the
    /// item `resolved_elsewhere` with C1.5's reason, its winner the pane's (rule 7) or one not known (rule 5), each with
    /// no choice and `at` now; or `cleared`, `Hold ended {time}` in hera's zone, with no winner (rule 6). A chat that
    /// rule 5 takes out of the stream leaves as a chat does, `Answered in the pane` (C8.12 "The session moved on";
    /// hera's `_chat_leaves`), and a chat that leaves either way carries its declaration no longer (`undeclared`).
    mutating func withdraws(_ itemId: String, _ how: Withdrawal) {
        guard let item = snapshot(itemId),
              item["stream"]?.isNull == false || (item["state"]?.stringValue == "held" && isHeldByPendingHold(itemId))
        else { preconditionFailure("FakeGateway.withdraws: \(itemId) is no item in the stream or held by a pending hold") }
        let at = currentTime
        func winner(_ by: String) -> JSONValue {
            obj(["by": .string(by), "device_id": .null, "via": .null, "choice": .null, "at": stamp(at)])
        }
        switch how {
        case .answeredInPane:
            closeOnEvidence(itemId, winner: winner("pane"), at: at) {
                Self.closed(Self.undeclared($0), "resolved_elsewhere",
                            reasonJSON("answered_in_pane", "Answered in the pane", at: at))
            }
        case .resolvedInSession:
            let reason = item["chat"]?.isNull == false ? reasonJSON("answered_in_pane", "Answered in the pane", at: at)
                : reasonJSON("resolved_in_session", "Resolved in the session", at: at)
            closeOnEvidence(itemId, winner: winner("unknown"), at: at) {
                Self.closed(Self.undeclared($0), "resolved_elsewhere", reason)
            }
        case .holdEnded:
            let line = "Hold ended \(Lines.hm(at.date, Self.zone))"
            closeOnEvidence(itemId, winner: nil, at: at) { Self.closed($0, "cleared", reasonJSON("cleared", line, at: at)) }
        }
    }

    /// The chat's turn as its sends make it (C1.2; hera's `_turn_of`): the agent's while a continuation or a send to it
    /// waits for the session's reply, else John's.
    private func turn(of chatId: String) -> String {
        continuations.contains(chatId) || waiting[chatId]?.isEmpty == false ? "agent" : "john"
    }

    /// Writes the stored chat's turn as its sends now make it, when it changed (hera's `_turn_follows`).
    private mutating func turnFollows(_ chatId: String, at: WireTime) {
        let turn = turn(of: chatId)
        guard let chat = self.chat(chatId), chat["chat"]?["turn"]?.stringValue != turn else { return }
        changeItem(chatId, at: at) { $0.setting(["chat", "turn"], .string(turn)) }
    }

    /// A Reply's or a held Chat's item when its hold takes effect, as the router's outcome, `nextTextOutcome`, leaves it
    /// (C3.3, C8.8): first `sending` with C11.0's `Sending`, as the appliers set it before they call the router; then as
    /// the outcome writes it (`write`). Returns the outcome, which only this hold takes.
    @discardableResult
    private mutating func settleText(_ hold: HoldRecord, at: WireTime) -> TextOutcome {
        let outcome = textOutcome
        textOutcome = .recorded
        changeItem(hold.target, at: at) {
            $0.setting("state", .string("sending")).setting("stream", .null)
                .setting(["answer", "receipt"], receiptJSON("sending", text: "Sending", at: at))
                .setting(["answer", "hold_id"], .null).setting(["answer", "due_at"], .null)
        }
        write(outcome, of: hold, at: at)
        return outcome
    }

    /// The receipt of `outcome` and the item in the outcome's state, as hera's `executors.router` writes them (C8.2's
    /// table, C8.8's; `OUTCOMES`, `_moved`): `recorded` closes the item `answered`, its reason the answer's path's,
    /// `Answered (text)`, `Continued in the chat` or `Answered {key}, then chat`; `draft_mismatch` puts it back `open` in
    /// its run with no reason; `unconfirmed` leaves it `uncertain` in its run, with the reason `uncertain`;
    /// `awaiting_confirmation` takes it out of the stream until its row settles it; `expired` closes it
    /// `resolved_elsewhere`, `Question gone`, with `Not sent`; another answer's claim leaves it to follow the row,
    /// `Answered in the pane`; and any other refusal leaves it `refused` in its run, with the reason `refused` and the
    /// mark its reason sets, `rereading` or the labels' `needs_pane`. An item so closed takes a closed item's escapes
    /// (`closing`).
    private mutating func write(_ outcome: TextOutcome, of hold: HoldRecord, at: WireTime) {
        var state = "refused", marks: [(String, JSONValue)] = []
        var reason = reasonJSON("refused", "Changed or answered in the pane; nothing sent", at: at)
        var receipt: JSONValue
        switch outcome {
        case .recorded, .recordedNotTyped, .recordedNoBaseline:
            state = "answered"
            receipt = receiptJSON("recorded", text: "✓ Recorded", at: at)
            switch hold.effect {
            case .heldChat(_, true, let key, _): reason = reasonJSON("answered_chat", "Answered \(key), then chat", at: at)
            case .heldChat: reason = reasonJSON("answered_chat", "Continued in the chat", at: at)
            default: reason = reasonJSON("answered_text", "Answered (text)", at: at)
            }
        case .draftMismatch:
            state = "open"
            reason = .null
            receipt = receiptJSON("refused", code: "draft_mismatch",
                                  text: "Not sent: the typed text did not match; nothing entered", at: at)
        case .unconfirmed:
            state = "uncertain"
            reason = reasonJSON("uncertain", Self.uncertainLine, at: at)
            receipt = receiptJSON("unconfirmed", text: "⚠ Unconfirmed: check the pane", at: at)
        case .awaitingConfirmation:
            state = "awaiting_confirmation"
            reason = reasonJSON("awaiting_confirmation", "Sent; the display has not caught up", at: at)
            receipt = receiptJSON("awaiting_confirmation", text: "Sent; the display has not caught up", at: at)
        case .expired:
            state = "resolved_elsewhere"
            reason = reasonJSON("question_gone", "Question gone", at: at)
            receipt = receiptJSON("refused", code: "not_sent", text: "Not sent", at: at)
        case .refused(let refusal):
            (state, reason, receipt, marks) = refusalWrite(refusal, at: at)
        }
        let inRun = ["open", "uncertain", "refused"].contains(state)
        changeItem(hold.target, at: at) { item in
            var out = item.setting("state", .string(state)).setting("stream", inRun ? .string(Self.run(of: item)) : .null)
                .setting("reason", reason).setting(["answer", "receipt"], receipt)
            for (mark, value) in marks { out = out.setting(["marks", mark], value) }
            return out
        }
        holds[hold.id]?.settled = receipt
    }

    /// What a refusal of the router's leaves of the item it refused, and the receipt (C8.2's table, C8.8's; hera's
    /// `executors.router.OUTCOMES`), for every op, a plain answer among them: another answer's claim leaves the item
    /// to follow the row, `resolved_elsewhere`, `Answered in the pane`; an open box leaves it `open` again with no
    /// reason, its row `pending` still; and any other leaves it `refused`, with the reason `refused` and the mark its
    /// code sets, `rereading` or the labels' `needs_pane`.
    private func refusalWrite(
        _ refusal: RouterRefusal, at: WireTime
    ) -> (state: String, reason: JSONValue, receipt: JSONValue, marks: [(String, JSONValue)]) {
        let refused = reasonJSON("refused", "Changed or answered in the pane; nothing sent", at: at)
        switch refusal {
        case .claimed(let key):
            let reason = reasonJSON(
                "answered_in_pane", key.map { "Answered in the pane: \($0)" } ?? "Answered in the pane", at: at)
            let winner = obj(["by": .string("pane"), "choice": str(key)])
            let text = key == nil ? "Already answered in the pane" : winnerLine(winner, default: nil)
            return ("resolved_elsewhere", reason, receiptJSON("refused", code: "claimed", text: text, at: at), [])
        case .boxOpen:
            return ("open", .null, receiptJSON("refused", code: "box_open", text: Self.boxOpenLine, at: at), [])
        case .changed:
            return ("refused", refused, receiptJSON("refused", code: "changed", text: Self.changedLine, at: at), [])
        case .noTextPath:
            return ("refused", refused, receiptJSON("refused", code: "changed", text: Self.changedLine, at: at),
                    [("rereading", .bool(true))])
        case .sessionChanged:
            return ("refused", refused,
                    receiptJSON("refused", code: "session_changed", text: "Changed in the pane: re-reading", at: at),
                    [("rereading", .bool(true))])
        case .labelMismatch:
            return ("refused", refused, receiptJSON("refused", code: "label_mismatch", text: Self.labelsDiffer, at: at),
                    [("needs_pane", .string(Self.labelsDiffer))])
        case .alwaysAllow:
            return ("refused", refused, receiptJSON("refused", code: "not_sent", text: "Not sent", at: at), [])
        }
    }

    /// C11.2's line of a receipt `refused` with `changed`.
    private static let changedLine = "That question changed or was answered locally. No input sent."
    /// C11.2's line of a receipt `refused` with `box_open`.
    private static let boxOpenLine = "Not sent: a box is open in the session; answer it there first"
    /// C11.2's line of a receipt `sent`, a steward's answer typed and not yet applied.
    private static let sentToSteward = "Sent · the steward applies it at its next turn"
    /// C1.5's line of the reason `uncertain`, and C11.2's of the receipt `uncertain`.
    private static let uncertainLine = "Uncertain: check the session"

    /// The router's row settles the write that left `itemId` `awaiting_confirmation`, `recorded` (`FakeGateway.rowSettles`).
    mutating func rowSettles(_ itemId: String, typed: Bool?) {
        guard snapshot(itemId)?["state"]?.stringValue == "awaiting_confirmation",
              let hold = holdOrder.reversed().compactMap({ holds[$0] }).first(where: {
                  $0.target == itemId && $0.state == "applied" && ["reply", "chat"].contains($0.op)
              })
        else { preconditionFailure("FakeGateway.rowSettles: \(itemId) awaits no row") }
        let at = currentTime
        write(.recorded, of: hold, at: at)
        guard case .heldChat(let chatId, let noThenChat, _, let text) = hold.effect, let item = hold.before[itemId] else {
            return
        }
        chatRecorded(chatId, item: item, messageId: hold.messageId, text: noThenChat ? text : nil, typed: typed,
                     baseline: true, at: at)
    }

    /// A held Chat recorded, as hera's `dialog.chat_recorded` writes it (C3.3): the item's `ask`, and for a permission
    /// dialog a blank line and its `command.text`, as the chat's next agent message, `format` `plain`, with no `ask` of its
    /// own; with a `baseline`, the continuation that carries the session's next turn, but for a No, then chat whose text
    /// goes by the direct route (`typed` false); for a No, then chat, John's message under the call's `message_id`: `sent`
    /// when the router typed it, waiting for that turn, or `held_no_reply` at once with no baseline; `sending`, and then as
    /// the direct route's send ends, when it did not (`sendDirect`); and `held_uncertain` when the row that settled it
    /// cannot tell (`typed` `nil`). The chat takes the question as its newest agent message, back in its run, asking
    /// nothing and offering no chip (`withReply`), its turn the agent's while a continuation or a send waits, else
    /// John's. Both messages are withheld in their events when the item or the chat is Positron's (C1.6).
    private mutating func chatRecorded(
        _ chatId: String, item: JSONValue, messageId: String?, text: String?, typed: Bool?, baseline: Bool, at: WireTime
    ) {
        guard let chat = self.chat(chatId) else { return }
        let positron = item["positron"] == .bool(true) || chat["positron"] == .bool(true)
        var question = item["ask"]?.stringValue ?? ""
        if item["source"]?.stringValue == "permission", let command = item["command"]?["text"]?.stringValue {
            question += "\n\n" + command
        }
        appendMessage(agentsMessage(chatId: chatId, text: question, format: "plain", ask: nil, at: at), positron: positron,
                      at: at)
        if baseline, !(text != nil && typed == false) { continuations.insert(chatId) }
        if let text, let messageId {
            let delivery = switch typed {
            case true?:
                baseline ? deliveryJSON("sent", line: "Sent; no reply matched yet", sentAt: at)
                    : deliveryJSON("held_no_reply", line: "Held: no reply yet; check the session", sentAt: at)
            case false?: deliveryJSON("sending", line: "Sending")
            case nil: deliveryJSON("held_uncertain", line: "Held: input may have landed; check the session")
            }
            appendMessage(johnsMessage(chatId: chatId, messageId: messageId, text: .string(text), binding: .null,
                                       delivery: delivery, at: at), positron: positron, at: at)
            if typed == true, baseline { waiting[chatId, default: []].append(messageId) }
        }
        let turn = turn(of: chatId)
        changeItem(chatId, at: at) { Self.withReply($0, at: at, ask: nil, quickReplies: [], turn: turn) }
        if text != nil, typed == false, let messageId { sendDirect(chatId, messageId, at: at) }
    }

    /// An agent's message of `chatId` (C2.2), the gateway's own: its id `m-` and the seq of the event that will carry it.
    private func agentsMessage(chatId: String, text: String, format: String, ask: String?, at: WireTime) -> JSONValue {
        obj([
            "chat_id": .string(chatId), "message_id": .string("m-\(head + 1)"), "seq": num(head + 1), "rev": num(1),
            "from": .string("agent"), "via": .null, "device_id": .null, "at": stamp(at), "text": .string(text),
            "format": .string(format), "ask": str(ask), "binding": .null, "divider": .null,
            "after_other_input": .bool(false), "delivery": .null, "withheld": .bool(false),
        ])
    }

    /// `chat` with its newest agent message, written at `at` (hera's `_with_reply`, with `bring_back`): its `since` and
    /// `last_agent_at` the message's time, its `ask` the message's own and `quickReplies` its chips, a message with no ask
    /// leaving the chat asking nothing; its `turn`; back `open` in its run, no longer parked, when it was done for now or
    /// answered in the pane; and the digest that goes with its new ask (`digested`). The risk, which hera assesses from
    /// the ask again, is left as it was. A Positron chat's ask and chips stay withheld (C1.6).
    private static func withReply(_ chat: JSONValue, at: WireTime, ask: String?, quickReplies: [String], turn: String) -> JSONValue {
        let positron = chat["positron"] == .bool(true)
        let out = chat.setting("since", stamp(at)).setting("ask", positron ? .null : str(ask))
            .setting(["chat", "last_agent_at"], stamp(at))
            .setting(["chat", "quick_replies"], .array(positron ? [] : quickReplies.map(JSONValue.string)))
        return digested(broughtBack(out.setting(["chat", "turn"], .string(turn))), ask: ask)
    }

    /// `chat` back `open` in its run, no longer parked, when it was done for now or answered in the pane (§7.3; hera's
    /// `_BROUGHT_BACK`, `lifecycle.reopen`); as it is otherwise, its `stream` its state's.
    private static func broughtBack(_ chat: JSONValue) -> JSONValue {
        let state = chat["state"]?.stringValue
        let back = state == "done_for_now"
            || (state == "resolved_elsewhere" && chat["reason"]?["code"]?.stringValue == "answered_in_pane")
        guard back else { return chat }
        return chat.setting("state", .string("open")).setting("reason", .null).setting("stream", .string(Self.run(of: chat)))
            .setting(["marks", "returned"], .bool(false)).setting(["chat", "parked"], .bool(false))
    }

    /// `chat` with the display digest of what it shows (C5.1), which covers its `ask`: `ask` is the one it shows, which a
    /// Positron chat's stored form withholds.
    private static func digested(_ chat: JSONValue, ask: String?) -> JSONValue {
        let shown = chat.setting("withheld", .bool(false)).setting("ask", str(ask))
        guard let typed = try? WireCoding.decoder.decode(Item.self, from: CanonicalJSON.encode(shown)),
              let digest = DisplayDigest.compute(for: typed)
        else { preconditionFailure("FakeGateway: the chat item has no display digest") }
        return chat.setting("display_digest", .string(digest))
    }

    /// The session's next completed turn (`FakeGateway.sessionReplies`; hera's `_replied`, `_with_reply`). The agent's
    /// message that joins the chat ends its declaration (`undeclared`; C8.12).
    mutating func sessionReplies(_ session: String, text: String?, ask: String?, quickReplies: [String]) {
        let chatId = "chat:\(session)"
        guard let chat = self.chat(chatId) else { return }
        let at = currentTime
        if let text {
            appendMessage(agentsMessage(chatId: chatId, text: text, format: "markdown", ask: ask, at: at),
                          positron: chat["positron"] == .bool(true), at: at)
        }
        for messageId in waiting[chatId] ?? [] {
            changeMessage(chatId, messageId, at: at) {
                $0.setting(["delivery", "state"], .string("replied")).setting(["delivery", "line"], .null)
                    .setting(["delivery", "replied_at"], stamp(at))
            }
        }
        waiting[chatId] = nil
        continuations.remove(chatId)
        changeItem(chatId, at: at) { chat in
            let turned = chat.setting(["chat", "turn"], .string("john"))
            // A turn that said nothing changes the turn alone, and brings the chat back as a reply does (hera's `_with_reply`).
            return text == nil ? Self.broughtBack(turned)
                : Self.withReply(Self.undeclared(chat), at: at, ask: ask, quickReplies: quickReplies, turn: "john")
        }
    }

    private mutating func markRead(_ id: String, _ reason: JSONValue, at: WireTime) {
        changeItem(id, at: at) { $0.setting("state", .string("marked_read")).setting("stream", .null).setting("reason", reason) }
    }

    private func holdEvent(_ hold: HoldRecord) -> JSONValue {
        obj(["hold_id": .string(hold.id), "device_id": .string(Self.deviceId), "op": .string(hold.op),
             "target": .string(hold.target), "targets": hold.targets.map { .array($0.map(JSONValue.string)) } ?? .null,
             "state": .string(hold.state), "due_at": stamp(hold.dueAt), "reason": hold.dropReason])
    }

    // MARK: Chats

    /// John's message (C3.4; hera's `_message_given`, `_check_chat`; M21): the body's shape, `shown_message_id` in its
    /// form among it (`checkShown`), 400 `malformed`; `hold_ms`; a
    /// replay; then 404 `not_found` for an id that names no chat; 409 `already_answered` for a chat held or being sent, and
    /// while a held Chat on an item of the chat's session is under way (`heldChat(of:)`), its winner that Chat (C3.3); 422
    /// `needs_pane` for a chat with no text path, a `pane` route or a discussion that binds none; and the text's own
    /// checks (`outbound`): 422 `empty_text`, 422 `text_too_long` above 4,000, 422 `confirm_command` for text whose first
    /// non-blank character is `!` or `/` without `as_command`, whatever the session's tool and the chat's route, and for a
    /// steward's chat by the direct route the steward's grammar (`checkStewardText`), a control going once `confirm` names
    /// it. The message holds the text as it will be typed, sanitized. A chat out of the stream comes back into its run when
    /// the message goes (`apply`). In a chat whose route is `discussion` it captures what the body names, under
    /// `message_id` (`capture`; CC-74), after the replay's return, so that a replay changes none; in a chat that binds no
    /// discussion nothing is captured. A message whose capture is of the direct route's kind, while the copy carries the
    /// handover, goes by the direct route (`routedDirect`; CC-75): it meets the steward's grammar as a message of that
    /// route does, binds no discussion, and is kept in `directed` for its applier.
    private mutating func postMessage(chat chatId: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        guard let messageId = body["message_id"]?.stringValue, Ids.isUUID(messageId), let text = body["text"]?.stringValue,
              let asCommand = body["as_command"]?.boolValue, body["confirm"].map({ $0.isNull || $0.stringValue != nil }) ?? true
        else { throw malformed }
        try checkShown(body)
        let ms = try holdMs(body)
        let tuple = JSONValue.array([.string(chatId), .string(text)])
        if let replayed = try replay(messageId, tuple, op: "message") { return replayed }
        followCatalog(chatId, at: currentTime)
        guard let chat = self.chat(chatId) else { throw notFound }
        if ["held", "sending"].contains(chat["state"]?.stringValue ?? "") { throw alreadyAnswered(chat) }
        if let held = chat["chat"]?["session_id"]?.stringValue.flatMap(heldChat(of:)) { throw alreadyAnswered(held) }
        let route = chat["chat"]?["route"]?.stringValue
        if route != "conductor" && !(route == "discussion" && chat["chat"]?["binding"]?.isNull == false) {
            throw refused("needs_pane")
        }
        // The capture is read before the route's checks, since it decides the route (hera's `captured_of`, `route_of`).
        let captured = route == "discussion" ? capture(in: chatId, body, discussion: chat["chat"]?["binding"] ?? .null) : nil
        let direct = route == "conductor" || (captured.map(routedDirect) ?? false)
        let typed = try outbound(text, most: Self.messageMost)
        if Self.looksLikeCommand(typed), !asCommand { throw refused("confirm_command") }
        if direct, let session = chat["chat"]?["session_id"]?.stringValue, let steward = steward(of: session, chat: chat) {
            try checkStewardText(typed, confirm: body["confirm"]?.stringValue, steward: steward.name, topic: steward.topic)
        }
        var hold = HoldRecord(op: "message", target: chatId, dueAt: due(in: ms),
                              effect: .message(chatId: chatId, messageId: messageId))
        hold.messageId = messageId
        bindings[messageId] = Binding(op: "message", tuple: tuple, holdId: hold.id)
        captures[messageId] = captured
        if direct, route == "discussion" { directed.insert(messageId) }
        // hera's `_accept`: the hold is placed, and announced, before John's message is stored (F25).
        place(hold)
        appendMessage(johnsMessage(
            chatId: chatId, messageId: messageId, text: .string(typed),
            binding: direct ? .null : chat["chat"]?["binding"] ?? .null,
            delivery: deliveryJSON("in_hold", holdId: hold.id, dueAt: hold.dueAt), at: currentTime),
            positron: chat["positron"] == .bool(true), at: currentTime)
        return accept(hold.id)
    }

    /// One of John's messages (C2.2), as the fake stores it, from the app on this device: `seq` the next event's and `rev` 1,
    /// with its `text`, `binding`, `delivery` and `at`; `appendMessage` withholds a Positron chat's.
    private func johnsMessage(
        chatId: String, messageId: String, text: JSONValue, binding: JSONValue, delivery: JSONValue, at: WireTime
    ) -> JSONValue {
        obj([
            "chat_id": .string(chatId), "message_id": .string(messageId), "seq": num(head + 1), "rev": num(1),
            "from": .string("john"), "via": .string("app"), "device_id": .string(Self.deviceId), "at": stamp(at),
            "text": text, "format": .string("plain"), "ask": .null, "binding": binding, "divider": .null,
            "after_other_input": .bool(false), "delivery": delivery, "withheld": .bool(false),
        ])
    }

    /// `POST /v1/items/{id}/chat` with `{}`, as hera's `_open_chat` (C3.3), in hera's order: 404 `not_found`; an `escapes.chat`
    /// null or disabled, 422 `chat_unavailable`; one whose Chat is held, via `router-chat` or `no-then-chat`, 409
    /// `item_changed`, so that the app reads it again. A `chat:` item returns its own id; a steward question opens its
    /// steward's conductor chat, `chat:<session>` of the session the fake's catalog names for the steward its id names
    /// (`stewardSession`); any other item opens its session's chat as `POST /v1/chats` does (`sessionChat`). A chat made so is
    /// logged out of the stream, and `created` is then true (C3.4), but for a steward question's, which is made as hera's
    /// `new_chat` makes it, `open` in its `rest` run (M24).
    private mutating func chatFromItem(_ id: String) throws(Refusal) -> Reply {
        guard let item = snapshot(id) else { throw notFound }
        guard let escape = item["escapes"]?["chat"], escape["enabled"]?.boolValue == true else { throw chatUnavailable }
        if ["router-chat", "no-then-chat"].contains(escape["via"]?.stringValue ?? "") { throw refused("item_changed") }
        if id.hasPrefix("chat:") { return opened(id, created: false) }
        if id.hasPrefix("stq:") {
            let steward = String(id.split(separator: ":")[1])
            guard let found = stewardSession(steward, asking: item) else { throw chatUnavailable }
            // hera's `_open_chat` stores `new_chat`, in its run, not made empty as `POST /v1/chats` makes it (M24).
            let created = logConductorChat(
                session: found.session, title: steward, host: found.host, conductor: steward, steward: steward,
                topic: found.topic, inStream: true)
            return opened("chat:\(found.session)", created: created)
        }
        guard let session = item["asker"]?["session_id"]?.stringValue, let chat = sessionChat(session) else {
            throw chatUnavailable
        }
        return opened(chat.id, created: chat.created)
    }

    /// `POST /v1/chats`, as hera's `_open` (C3.4): a session of C0.5's form, else 400 `malformed`; one the fake's catalog does
    /// not list, 422 `chat_unavailable`; else its chat (`sessionChat`), `created` saying whether this call made it.
    private mutating func openChat(_ request: HTTPRequest) throws(Refusal) -> Reply {
        guard let session = try object(of: request)["session"]?.stringValue, Ids.isItemId("chat:\(session)") else {
            throw malformed
        }
        guard let chat = sessionChat(session) else { throw chatUnavailable }
        return opened(chat.id, created: chat.created)
    }

    /// The 200 of an unheld Chat and of `POST /v1/chats` (C3.3, C3.4).
    private func opened(_ chatId: String, created: Bool) -> Reply {
        reply(200, obj(["chat_id": .string(chatId), "created": .bool(created)]))
    }

    /// The chat of the session `session`, as hera's `conductor.session_chat` opens it (C3.4): `nil` for a session the fake's
    /// catalog does not list (`isListed`), asked first, as hera asks its catalog before it reads its store, so that a
    /// stored chat whose session is no longer listed is not opened either (R7); else the one the log holds, as it stands;
    /// else one made now and logged out of the stream (`logChat`), a conductor's or a steward's as its conductor, from the
    /// fleet's Conductor; that of any other session the fleet lists with its row's title, host, tool, group and Positron
    /// mark, a Positron session's title withheld, as every stored form of its chat is (C1.6); and any other's from the
    /// asker of the newest item that names the session, or else from the manifest's `sessions`.
    private mutating func sessionChat(_ session: String) -> (id: String, created: Bool)? {
        guard isListed(session) else { return nil }
        let id = "chat:\(session)"
        if snapshot(id) != nil {
            followCatalog(id, at: currentTime)
            return (id, false)
        }
        if let conductor = conductors.first(where: { $0["session_id"]?.stringValue == session }),
           let name = conductor["name"]?.stringValue {
            let steward = conductor["role"]?.stringValue == "steward"
            logConductorChat(
                session: session, title: conductor["title"]?.stringValue ?? name, host: conductor["host"]?.stringValue ?? "hera",
                conductor: name, steward: steward ? name : nil, topic: conductor["topic"]?.stringValue)
        } else if let row = fleetSession(session) {
            let positron = row["positron"] == .bool(true)
            logChat(id, asker: obj([
                "session_id": .string(session), "title": positron ? .null : row["title"] ?? .null, "tool": row["tool"] ?? .null,
                "host": row["host"] ?? .null, "group": row["group"] ?? .null, "conductor": .null, "steward": .null,
                "topic": .null,
            ]), positron: positron)
        } else if let item = snapshots.last(where: { $0["asker"]?["session_id"]?.stringValue == session }),
                  let asker = item["asker"] {
            logChat(id, asker: asker, positron: item["positron"] == .bool(true))
        } else if let listed = listed[session]?.row ?? sessions.first(where: { $0["session_id"]?.stringValue == session }) {
            logChat(id, asker: obj([
                "session_id": .string(session), "title": listed["title"] ?? .null, "tool": listed["tool"] ?? .null,
                "host": listed["host"] ?? .null, "group": .null, "conductor": .null, "steward": .null, "topic": .null,
            ]), positron: false)
        } else {
            return nil
        }
        return (id, true)
    }

    /// Whether the fake's catalog, which stands for hera's, lists the session `session`: a session an item of the log that
    /// is no chat names as its asker's, a session or a conductor's of the served fleet, or one of the manifest's
    /// `sessions`. A chat names its session without listing it, so that a chat whose session nothing else names is one
    /// hera no longer lists (the ruling on Task 3's parked `resend_needs_pane`); and a session a test dropped is listed
    /// by none of them (`unlisted`).
    private func isListed(_ session: String) -> Bool {
        guard !unlisted.contains(session) else { return false }
        return snapshots.contains { $0["chat"]?.isNull != false && $0["asker"]?["session_id"]?.stringValue == session }
            || fleetSession(session) != nil
            || conductors.contains { $0["session_id"]?.stringValue == session }
            || sessions.contains { $0["session_id"]?.stringValue == session } || listed[session] != nil
    }

    /// The item of the session `session` whose held Chat is under way, `held`, `sending` or `awaiting_confirmation` with an
    /// answer of path `chat`, as the gateway plan's `dialog.held_chat_of` finds it (C3.3); `nil` for none.
    private func heldChat(of session: String) -> JSONValue? {
        snapshots.first {
            $0["asker"]?["session_id"]?.stringValue == session && $0["answer"]?["path"]?.stringValue == "chat"
                && ["held", "sending", "awaiting_confirmation"].contains($0["state"]?.stringValue ?? "")
        }
    }

    /// The conductors of the served fleet, which stand for the conductor sessions of hera's catalog.
    private var conductors: [JSONValue] {
        served["conductors"]?.arrayValue ?? []
    }

    /// The served fleet's Conductor of the steward `name`; `nil` for a name it does not list as a steward.
    private func steward(_ name: String) -> JSONValue? {
        conductors.first { $0["name"]?.stringValue == name && $0["role"]?.stringValue == "steward" }
    }

    private var notASteward: Refusal {
        refusal(404, "not_a_steward", "No such steward.")
    }

    /// The conductor session of the steward `name`, as hera's `conductor_session` reads it from its catalog: the fleet's
    /// conductor of that name, with its host and topic; else, for a steward the fleet does not list, the session that
    /// `question`, one of its questions, names, which the fake's catalog holds too. `nil` for none.
    private func stewardSession(_ name: String, asking question: JSONValue? = nil)
        -> (session: String, host: String, topic: String?)?
    {
        if let conductor = conductors.first(where: { $0["name"]?.stringValue == name }) {
            return conductor["session_id"]?.stringValue.map {
                ($0, conductor["host"]?.stringValue ?? "hera", conductor["topic"]?.stringValue)
            }
        }
        guard let asker = question?["asker"], asker["steward"]?.stringValue == name,
              let session = asker["session_id"]?.stringValue
        else { return nil }
        return (session, asker["host"]?.stringValue ?? "hera", asker["topic"]?.stringValue)
    }

    /// The chat a Digest or a `D-n undo` of the steward `name` holds (C2.3, C3.4; M20), as hera's `place_typed` targets it:
    /// `chat:<session>` of the steward's conductor session. A name the fleet does not list as a steward is 404
    /// `not_a_steward`; one listed with no session, 422 `chat_unavailable`.
    private func stewardChat(_ name: String) throws(Refusal) -> String {
        guard let conductor = steward(name) else { throw notASteward }
        guard let session = conductor["session_id"]?.stringValue else { throw chatUnavailable }
        return "chat:\(session)"
    }

    /// Digest from the steward `name` (C3.4; hera's `_digest`): `hold_ms`, then the steward (`stewardChat`); its hold holds
    /// the steward's chat and changes no item.
    private mutating func digest(_ name: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let ms = try holdMs(try object(of: request))
        let chat = try stewardChat(name)
        return hold(HoldRecord(op: "digest", target: chat, dueAt: due(in: ms), effect: .nothing))
    }

    /// `D-n undo` of the steward `steward`'s decision (C3.4; hera's `_undo`), refused in hera's order: `hold_ms`; the steward
    /// (`stewardChat`, its chat's session checked last); a decision not of C0.5's form, 404 `unknown_decision` (which decisions
    /// DECISIONS.md holds is hera's evidence, for `script`); and `confirmed: true`, else 422 `needs_confirmation`. Its hold
    /// holds the steward's chat and changes no item.
    private mutating func undoDecision(_ steward: String, _ decision: String, _ request: HTTPRequest) throws(Refusal) -> Reply {
        let body = try object(of: request)
        let ms = try holdMs(body)
        guard self.steward(steward) != nil else { throw notASteward }
        guard decision.wholeMatch(of: /D-[1-9][0-9]{0,5}/) != nil else {
            throw refusal(404, "unknown_decision", "No such decision.")
        }
        guard body["confirmed"]?.boolValue == true else { throw refusal(422, "needs_confirmation", "Confirm first.") }
        let chat = try stewardChat(steward)
        return hold(HoldRecord(op: "undo-decision", target: chat, dueAt: due(in: ms), effect: .nothing))
    }

    /// Logs the conductor's chat item (`logChat`), as hera's `new_chat` makes it, in the stream's `rest` run when `inStream`;
    /// says whether it did.
    @discardableResult
    private mutating func logConductorChat(
        session: String, title: String, host: String, conductor: String?, steward: String?, topic: String?,
        inStream: Bool = false
    ) -> Bool {
        let asker = obj(["session_id": .string(session), "title": .string(title), "tool": .string("claude"),
                         "host": .string(host), "group": .string("conductor"), "conductor": str(conductor),
                         "steward": str(steward), "topic": str(topic)])
        return logChat("chat:\(session)", asker: asker, positron: false, inStream: inStream)
    }

    /// Logs the chat item `id` of the session `asker` names (C1.3: source `conductor`, route `conductor` with no binding,
    /// John's turn, no ask) unless the log has that chat; says whether it did. It holds no message and is out of the stream
    /// until John sends or the agent writes, `done_for_now` with no reason, as every chat `POST /v1/chats` or a Chat makes
    /// (C3.3, C3.4); but `open` in the `rest` run when `inStream`, as Chat on a steward question makes its steward's (M24).
    /// A Positron session's is withheld, digested as shown.
    @discardableResult
    private mutating func logChat(_ id: String, asker: JSONValue, positron: Bool, inStream: Bool = false) -> Bool {
        guard snapshot(id) == nil, let session = asker["session_id"]?.stringValue else { return false }
        let at = currentTime
        let conductor = asker["conductor"]?.stringValue, steward = asker["steward"]?.stringValue
        let chat = obj([
            "id": .string(id), "seq": num(head + 1), "rev": num(1), "kind": .string("chat"), "source": .string("conductor"),
            "shape": .string("derived"), "positron": .bool(positron), "withheld": .bool(false),
            "asker": asker,
            "since": stamp(at), "ask": .null, "context": .null, "context_format": .string("markdown"), "options": .array([]),
            "escapes": obj(["reply": .null, "chat": obj(["enabled": .bool(true), "via": .string("conductor"), "reason": .null]),
                            "more": .null, "drop": .null]),
            "blocking": obj(["value": .bool(false), "how": .null, "blocks": .null]),
            "time_sensitive": obj(["value": .bool(false), "how": .null]), "deadline": .null, "default": .null,
            "risk": obj(["level": .string("routine"), "rule": .null, "context_word": .null]), "command": .null,
            "fingerprint": .null, "display_digest": .string(""),
            "native": obj(["router_id": .null, "router_status": .null, "question_index": .null, "tool_use_id": .null,
                           "steward": str(steward), "q_id": .null, "discussion_ids": .array([]), "request_id": .null,
                           "dedupe_key": .null, "location": str(conductor.map { "local/conductor-\($0)" })]),
            "form": .null,
            "chat": obj(["session_id": .string(session), "route": .string("conductor"), "binding": .null, "turn": .string("john"),
                         "parked": .bool(false), "live_line": .null, "quick_replies": .array([]), "last_agent_at": .null]),
            "state": .string(inStream ? "open" : "done_for_now"), "stream": inStream ? .string("rest") : .null,
            "reason": .null, "answer": .null,
            "marks": obj(["needs_pane": .null, "still_open": .bool(false), "reread_at": .null, "rereading": .bool(false),
                          "returned": .bool(false)]),
            "notice_action": .null, "tag": .string(String(SHA256.hash(data: Data(id.utf8)).hex.prefix(16))), "notified": .null,
        ])
        guard let typed = try? WireCoding.decoder.decode(Item.self, from: CanonicalJSON.encode(chat)),
              let digest = DisplayDigest.compute(for: typed)
        else { preconditionFailure("FakeGateway: the chat item has no display digest") }
        append("item", chat.setting("display_digest", .string(digest)).setting("withheld", .bool(positron)), at: at)
        return true
    }

    // MARK: Chats that follow the catalog, and prose questions (CC-9)

    /// The catalog lists `session` with this row, and its stored chat follows (`FakeGateway.catalogLists`).
    mutating func catalogLists(session: String, title: String, tool: String, host: String, positron: Bool) {
        unlisted.remove(session)
        listed[session] = (obj(["session_id": .string(session), "title": .string(title), "host": .string(host),
                                "tool": .string(tool)]), positron)
        followCatalog("chat:\(session)", at: currentTime)
    }

    /// The stored chat `chatId` made to follow the catalog's row of its session as it reads now, written, in an `item`
    /// event, when anything of it moved (hera's `executors.conductor.follow_catalog`, `following`; CC-9). A chat whose
    /// session the catalog does not list keeps what it has. A chat the direct route made (`source` `conductor`) with no
    /// text path, `chat.route` `pane`, takes the direct route: the asker of the catalog's row, `escapes.chat` enabled and
    /// no needs-pane mark, in whatever state it is; and one of a conductor's or a steward's own session whose asker does
    /// not name it takes the fleet's name, with a steward's topic. Every chat takes its session's `positron` where a
    /// test's row says it (`listed`): one that turns Positron is withheld (`withheld`), and one that turns back shows
    /// again what it showed, with the row's title.
    private mutating func followCatalog(_ chatId: String, at: WireTime) {
        guard let chat = self.chat(chatId), let session = chat["chat"]?["session_id"]?.stringValue, isListed(session) else {
            return
        }
        var out = chat
        let conductor = conductors.first { $0["session_id"]?.stringValue == session }
        if chat["source"]?.stringValue == "conductor" {
            let name = conductor?["name"]?.stringValue
            let steward = conductor?["role"]?.stringValue == "steward" ? name : nil
            let pane = chat["chat"]?["route"]?.stringValue == "pane"
            let unnamed = name != nil && (chat["asker"]?["conductor"]?.stringValue != name
                                          || chat["asker"]?["steward"]?.stringValue != steward)
            if pane, let row = listed[session]?.row ?? sessions.first(where: { $0["session_id"]?.stringValue == session }) {
                for key in ["title", "host", "tool"] { out = out.setting(["asker", key], row[key] ?? .null) }
            }
            if pane {
                out = out.setting(["chat", "route"], .string("conductor")).setting(["chat", "binding"], .null)
                    .setting(["escapes", "chat"], obj(["enabled": .bool(true), "via": .string("conductor"), "reason": .null]))
                    .setting(["marks", "needs_pane"], .null)
            }
            if unnamed {
                out = out.setting(["asker", "conductor"], str(name)).setting(["asker", "steward"], str(steward))
                    .setting(["asker", "group"], .string("conductor"))
                if let topic = conductor?["topic"]?.stringValue, steward != nil {
                    out = out.setting(["asker", "topic"], .string(topic))
                }
            }
        }
        if let known = listed[session], known.positron != (chat["positron"] == .bool(true)) {
            if known.positron {
                personalForms[chatId] = out
                out = Self.withheld(out)
            } else {
                let had = personalForms.removeValue(forKey: chatId)
                out = out.setting("positron", .bool(false)).setting("withheld", .bool(false))
                    .setting(["asker", "title"], known.row["title"] ?? .null)
                    .setting("ask", had?["ask"] ?? .null).setting(["native", "location"], had?["native"]?["location"] ?? .null)
                    .setting(["chat", "quick_replies"], had?["chat"]?["quick_replies"] ?? .array([]))
            }
        }
        guard out != chat else { return }
        let ask = (personalForms[chatId] ?? out)["ask"]?.stringValue
        changeItem(chatId, at: at) { _ in Self.digested(out, ask: ask) }
    }

    /// `chat` as every stored or pushed form carries a Positron chat (C1.6): `withheld`, and `null` in its text set, the
    /// asker's title, the ask, the location, the live line and the chips.
    private static func withheld(_ chat: JSONValue) -> JSONValue {
        chat.setting("positron", .bool(true)).setting("withheld", .bool(true)).setting(["asker", "title"], .null)
            .setting("ask", .null).setting(["native", "location"], .null).setting(["chat", "live_line"], .null)
            .setting(["chat", "quick_replies"], .array([]))
    }

    /// The scanner pages a prose question of `session` (`FakeGateway.proseQuestion`; hera's fold of a prose page, CC-9).
    mutating func proseQuestion(session: String, detail: String, ask: String, quickReplies: [String]) {
        guard let chatId = sessionChat(session)?.id, let chat = self.chat(chatId) else { return }
        let at = currentTime
        appendMessage(agentsMessage(chatId: chatId, text: detail, format: "pane", ask: ask, at: at),
                      positron: chat["positron"] == .bool(true), at: at)
        changeItem(chatId, at: at) { Self.withReply($0, at: at, ask: ask, quickReplies: quickReplies, turn: "john") }
    }

    /// A row of the director's store makes a message in the discussion chat `chatId` (`FakeGateway.discussionSays`;
    /// C8.3): the gateway's own agent message (`agentsMessage`), `format` `markdown`, its `binding` the discussion that
    /// `source` names, `disc:<discussion>`, `later:<discussion>:<digest>` or `shown:<discussion>:<digest>`, or the
    /// chat's for a `reply:<event>`; its source kept by its id (`sources`), for the capture and the director's tick; and
    /// the chat following it as it follows any newest agent message (`withReply`), John's turn. Returns the message's id.
    mutating func discussionSays(_ chatId: String, source: String, text: String, ask: String?, quickReplies: [String]) -> String {
        guard let chat = self.chat(chatId), chat["chat"]?["route"]?.stringValue == "discussion" else {
            preconditionFailure("FakeGateway.discussionSays: \(chatId) is no stored chat of the route discussion")
        }
        let parts = source.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
        let binding: JSONValue
        switch (parts[0], parts.count) {
        case ("disc", 2), ("later", 3), ("shown", 3):
            binding = .string(parts[1])
        case ("reply", 2...):
            binding = chat["chat"]?["binding"] ?? .null
        default:
            preconditionFailure("FakeGateway.discussionSays: \(source) is no source key of the director's rows")
        }
        let at = currentTime
        let message = agentsMessage(chatId: chatId, text: text, format: "markdown", ask: ask, at: at).setting("binding", binding)
        guard let id = message["message_id"]?.stringValue else { preconditionFailure("FakeGateway: a message with no id") }
        sources[id] = source
        appendMessage(message, positron: chat["positron"] == .bool(true), at: at)
        changeItem(chatId, at: at) { Self.withReply($0, at: at, ask: ask, quickReplies: quickReplies, turn: "john") }
        return id
    }

    // MARK: Refusals

    private var notFound: Refusal {
        refusal(404, "not_found", "Item not found.")
    }

    private var malformed: Refusal {
        refusal(400, "malformed", "Malformed request.")
    }

    private var idempotencyMismatch: Refusal {
        refusal(422, "idempotency_mismatch", "That answer was already sent with different content.")
    }

    private var chatUnavailable: Refusal {
        refusal(422, "chat_unavailable", "Chat with this session in the pane for now.")
    }

    /// C11.1's status and line of each refusal the fake gives by its code alone (hera's `vocab.REFUSALS`).
    private static let refusals: [String: (Int, String)] = [
        "not_answerable": (422, "Needs the pane for now."),
        "needs_pane": (422, "Answer in the pane."),
        "labels_differ": (409, "Labels differ: answer in the pane."),
        "steward_not_ready": (422, "Answer in the pane or on Discord: the steward has not read the app's label yet."),
        "invalid_choice": (422, "Not one of its options."),
        "choice_needs_pane": (422, "This option needs the pane."),
        "condition_not_allowed": (422, "A condition goes only with a steward's letter."),
        "risky_path": (422, "Risky: answer it on the item screen."),
        "risky_outbox": (422, "Offline: answer it when hera is reachable."),
        "use_done": (422, "A chat leaves with Done for now."),
        "notices_only": (422, "Only notices can be marked read together."),
        "item_changed": (409, "Item changed: look again."),
        "needs_confirmation": (422, "Confirm first."),
        "use_answer_bar": (422, "Use the answer bar."),
        "confirm_command": (422, "Send as a command?"),
        "empty_text": (422, "Nothing to send."),
        "placeholder_text": (422, "That is the field's own placeholder: word it differently."),
        "one_line": (422, "One line only: no line break or tab."),
        "resend_needs_pane": (422, "Not sent: the session is no longer listed."),
        "resend_unavailable": (409, "Nothing to send again."),
    ]

    /// The refusal `code` with its line, and no args (C0.6).
    private func refused(_ code: String) -> Refusal {
        let (status, reason) = Self.refusals[code] ?? (400, "Malformed request.")
        return refusal(status, code, reason)
    }

    /// The needs-pane mark, or an option's reason, where the labels differ (C8.2's `label_mismatch`), and the refusal of a
    /// choice of an option by the reason that disables it (hera's `_DISABLED`).
    private static let labelsDiffer = "Labels differ: answer in the pane"
    private static let disabledBy = [
        labelsDiffer: "labels_differ", "Answer in the pane": "needs_pane",
        "Answer in the pane or on Discord: the steward has not read the app's label yet": "steward_not_ready",
    ]

    private var pendingRefusal: Refusal {
        refusal(403, "device_pending", "Confirm the code on hera.", args: obj(["awaiting": .array([.string("terminal")])]))
    }

    /// The body of a request, which must be a JSON object.
    private func object(of request: HTTPRequest) throws(Refusal) -> JSONValue {
        guard let body = try? JSONDecoder().decode(JSONValue.self, from: request.body), body.objectValue != nil else {
            throw malformed
        }
        return body
    }
}

// MARK: - JSON

/// The query of a request, percent-decoded.
private struct Query {
    private let pairs: [(name: String, value: String)]

    init(_ raw: String) {
        pairs = raw.split(separator: "&").map { pair in
            let parts = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
            let value = parts.count > 1 ? parts[1] : ""
            return (parts[0].removingPercentEncoding ?? parts[0], value.removingPercentEncoding ?? value)
        }
    }

    subscript(name: String) -> String? {
        pairs.first { $0.name == name }?.value
    }

    /// Every value given for `name`, in order.
    func all(_ name: String) -> [String] {
        pairs.filter { $0.name == name }.map(\.value)
    }

    func int(_ name: String) -> Int? {
        self[name].flatMap { Int($0) }
    }
}

/// `data` as the JSON the wire carries. The fixture files and the events of `emit` are written by hand, so a mistake in one
/// stops the test.
private func parse(_ data: Data) -> JSONValue {
    guard let value = try? JSONDecoder().decode(JSONValue.self, from: data) else {
        preconditionFailure("FakeGateway: not JSON the wire carries")
    }
    return value
}

/// A JSON object of `members`, for the bodies the gateway sends.
private func obj(_ members: KeyValuePairs<String, JSONValue>) -> JSONValue {
    .object(Dictionary(members.map { ($0.key, $0.value) }, uniquingKeysWith: { _, last in last }))
}

/// An integer.
private func num(_ n: Int) -> JSONValue {
    .int(Int64(n))
}

/// A string, or `null` for none.
private func str(_ text: String?) -> JSONValue {
    text.map(JSONValue.string) ?? .null
}

/// A timestamp's wire string, or `null` for none.
private func stamp(_ time: WireTime?) -> JSONValue {
    time.map { .string($0.string) } ?? .null
}

private func reply(_ status: Int, _ value: JSONValue) -> Reply {
    Reply(status: status, body: CanonicalJSON.encode(value))
}

/// C0.6's body, every key present.
private func refusal(
    _ status: Int, _ code: String, _ reason: String, args: JSONValue = .object([:]), beside: [String: JSONValue] = [:]
) -> Refusal {
    var body: [String: JSONValue] = [
        "error": obj(["code": .string(code), "reason": .string(reason), "args": args, "retry_after_s": .null]),
    ]
    body.merge(beside) { _, new in new }
    return Refusal(reply: reply(status, .object(body)))
}

/// C1.2's Receipt.
private func receiptJSON(_ state: String, code: String? = nil, text: String?, at: WireTime?) -> JSONValue {
    obj(["state": .string(state), "code": str(code), "text": str(text), "at": stamp(at)])
}

/// C1.5's Reason.
private func reasonJSON(_ code: String, _ text: String, at: WireTime) -> JSONValue {
    obj(["code": .string(code), "text": .string(text), "at": stamp(at)])
}

/// C2.2's Delivery of one of John's messages.
private func deliveryJSON(
    _ state: String, line: String? = nil, holdId: String? = nil, dueAt: WireTime? = nil, savedAt: WireTime? = nil,
    sentAt: WireTime? = nil, resend: Bool = false
) -> JSONValue {
    obj(["state": .string(state), "wait": .null, "line": str(line), "hold_id": str(holdId), "due_at": stamp(dueAt),
         "saved_at": stamp(savedAt), "sent_at": stamp(sentAt), "replied_at": .null, "resend": .bool(resend)])
}

extension JSONValue {
    fileprivate var intValue: Int? {
        if case .int(let n) = self { Int(n) } else { nil }
    }

    fileprivate var boolValue: Bool? {
        if case .bool(let flag) = self { flag } else { nil }
    }

    fileprivate var arrayValue: [JSONValue]? {
        if case .array(let elements) = self { elements } else { nil }
    }

    fileprivate var objectValue: [String: JSONValue]? {
        if case .object(let members) = self { members } else { nil }
    }

    fileprivate var isNull: Bool {
        self == .null
    }

    /// This object with `key` set to `value`.
    fileprivate func setting(_ key: String, _ value: JSONValue) -> JSONValue {
        guard case .object(var members) = self else { preconditionFailure("FakeGateway: not an object") }
        members[key] = value
        return .object(members)
    }

    /// This object with the member at `path` set to `value`.
    fileprivate func setting(_ path: [String], _ value: JSONValue) -> JSONValue {
        guard let key = path.first else { return value }
        return setting(key, path.count == 1 ? value : (self[key] ?? .object([:])).setting(Array(path.dropFirst()), value))
    }
}
