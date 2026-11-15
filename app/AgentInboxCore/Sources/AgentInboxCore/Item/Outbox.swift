import GRDB

/// An answer or a chat message given while hera could not be reached, waiting in the outbox (§9.5, §12.6). It keeps what every
/// send repeats, so that hera takes each send for the same write (CC-18), every string as John wrote it or the item gave it
/// (C0.4). It is signed only when it is sent.
public struct OutboxEntry: Codable, Equatable, Identifiable, Sendable {
    /// An answer to an item (`POST /v1/items/{id}/answer`, C3.3), or a message to a chat (`POST /v1/chats/{id}/messages`,
    /// C3.4).
    public enum Kind: String, Codable, Sendable {
        case answer, message
    }

    /// The `answer_id` or `message_id`, kept for every resend, so that hera takes each send for the same answer or message
    /// (CC-18).
    public let id: String
    public let kind: Kind
    /// The item an answer goes to, or the chat a message goes to.
    public let target: String
    /// An answer's option key; `nil` for a message.
    public let key: String?
    /// A steward answer's condition; `nil` for any other answer and for a message.
    public let condition: String?
    /// Where the answer was given; `nil` for a message.
    public let path: AnswerPath?
    /// An answer's display digest (C5), computed from the item as John saw it when he answered: hera refuses the answer if
    /// the item has changed since. `nil` for a message.
    public let displayDigest: String?
    /// A message's text; `nil` for an answer.
    public let text: String?
    /// The asker's title as the item gave it, or the item's id when it gave none.
    public let title: String
    /// The run the item was in when the entry was given; `nil` for an item in none.
    public let run: StreamRun?
    /// The tap, by the device's clock: the `given_at` every send of an answer carries (C3.3).
    public let givenAt: WireTime
    /// The write's `hold_ms`, as the setting gave it then (§6.6).
    public let holdMs: Int
    /// A message's `shown_message_id` (C3.4): the newest agent message its chat listed at the tap, which every send of the
    /// entry carries, whatever the chat has taken since. `nil` when the chat listed none, for an answer, and for an entry
    /// kept by a build that named no message, whose row has no such key.
    public let shownMessageId: String?

    public init(
        id: String, kind: Kind, target: String, key: String?, condition: String?, path: AnswerPath?, displayDigest: String?,
        text: String?, title: String, run: StreamRun?, givenAt: WireTime, holdMs: Int, shownMessageId: String? = nil
    ) {
        self.id = id
        self.kind = kind
        self.target = target
        self.key = key
        self.condition = condition
        self.path = path
        self.displayDigest = displayDigest
        self.text = text
        self.title = title
        self.run = run
        self.givenAt = givenAt
        self.holdMs = holdMs
        self.shownMessageId = shownMessageId
    }
}

/// Why the outbox refuses an entry: it never holds anything of a Positron item's, a risky or protected answer, or an answer
/// the device cannot send (§9.5, §13.13, SEC-3).
public enum OutboxRefusal: Error, Equatable, Sendable {
    /// The item or chat is Positron's, so nothing of it may be stored (C1.6).
    case positron
    /// A risky or protected answer is refused at the tap and never waits offline (C11.1's `risky_outbox`).
    case riskyOrProtected
    /// The device cannot answer the item: it holds a value this build does not know, needs the pane, or has no digest the
    /// device can compute (`deviceCanAct`), or an answer to it already waits here.
    case cannotAnswer
}

/// The answers and chat messages given while hera could not be reached (§9.5, §12.6), each kept as its JSON in the store's
/// `outbox` table, so that they outlive the app.
///
/// An entry given within 600 s of now, either way, is sent by itself once hera answers: `due` lists it. Past that, younger
/// or older, an answer waits under `Not sent ({n}) · Review` and goes only on John's tap (`review`, `notSentCounts`), and a
/// message goes back to its composer with `Not sent · Send` (`expiredMessages`). An entry dated more than 600 s ahead was
/// given by a clock set back since, and the device cannot tell how long ago the tap was, so it never goes by itself (ruling
/// on Task 22's `due` and the clock, Task 25b; §9.5). The outbox sends nothing itself: whoever sends an entry, or moves it
/// back, removes it. Revocation empties it. A chat that turns Positron takes its messages with it: the store's write of the
/// chat's first Positron snapshot removes them here in its own transaction (`InboxStore`), and the answer flow gives their
/// texts back to the chat's composer, in memory, and never sends an entry whose chat the store holds as Positron (C1.6,
/// C3.4); and it takes no message for a chat the store holds as Positron (`enqueueMessage`). Each call reads or writes in
/// one transaction.
///
/// A message's entry keeps what its chat showed at the tap (`shownMessageId`), and every send of the entry carries that
/// value, however long after the tap and whatever the chat has taken since (C3.4). It lives in the entry's own JSON, so the
/// table has no column for it and the schema no migration, and `OutboxEntry` is `Codable` by synthesis, with no decoding of
/// its own: `WireCoding`'s encoder leaves a `nil` out and its decoder reads a missing key as `nil`. So a row written by a
/// build that named no message reads as naming none, and "an entry that the outbox kept from a build that named no message
/// holds no value and is sent with `null`, never without the key" (C3.4).
public final class Outbox: Sendable {
    /// How far from now an entry's `givenAt` may be, either way, for it to go by itself: 600 s, in milliseconds.
    private static let window: Int64 = 600_000

    /// The store that keeps the entries, where the flow also puts back a message's text, in its chat's draft, when no open
    /// chat takes it.
    let store: InboxStore

    public init(store: InboxStore) {
        self.store = store
    }

    // MARK: Entering

    /// Keeps John's answer `key` to `item`, given at `givenAt`, with the digest of `item` as he saw it.
    ///
    /// The checks run in this order, and the first that fails throws:
    /// 1. An item that holds a value this build does not know: `.cannotAnswer`. This comes first, as on every path to an
    ///    answer, so that a risk level this build does not know is never read as routine.
    /// 2. A Positron item, its fetched copy too: `.positron` (C1.6).
    /// 3. A risky or protected item: `.riskyOrProtected` (SEC-3).
    /// 4. An item that needs the pane, or whose digest the device cannot compute: `.cannotAnswer`.
    /// 5. An item that already has an answer waiting here: `.cannotAnswer`. Hera takes one answer to an item and refuses a
    ///    different one with `already_answered` (C3.1), so the second would be lost when it went.
    ///
    /// An `answerId` already in the outbox throws the database's error and leaves that entry as it was.
    public func enqueueAnswer(
        item: Item, key: String, condition: String?, path: AnswerPath, answerId: String, givenAt: WireTime, holdMs: Int
    ) throws {
        if item.hasUnknownValues { throw OutboxRefusal.cannotAnswer }
        if item.positron { throw OutboxRefusal.positron }
        // After the first check the level is one the contracts list, so anything but routine is risky or protected.
        if item.risk.level != .routine { throw OutboxRefusal.riskyOrProtected }
        guard item.deviceCanAct, let digest = DisplayDigest.compute(for: item) else { throw OutboxRefusal.cannotAnswer }
        let entry = OutboxEntry(
            id: answerId, kind: .answer, target: item.id, key: key, condition: condition, path: path, displayDigest: digest,
            text: nil, title: Self.title(of: item), run: item.stream, givenAt: givenAt, holdMs: holdMs)
        try store.dbWriter.write { db in
            let waiting = try Self.entries(in: db, "SELECT json FROM outbox WHERE kind = ?", [OutboxEntry.Kind.answer.rawValue])
            if waiting.contains(where: { $0.target == item.id }) { throw OutboxRefusal.cannotAnswer }
            try Self.insert(entry, in: db)
        }
    }

    /// Keeps John's message `text` to `chat`, given at `givenAt`. A Positron chat, its fetched copy too, is refused
    /// `.positron` (C1.6), and so is a chat the store's own row holds as Positron, whatever `chat` says, as the snapshot
    /// of a model that has not heard of the chat's turn: the row is read in the write's own transaction, so that the
    /// store's write of the turn, which empties the outbox of the chat's messages, and this one are ordered by the one
    /// writer, and no message of a Positron chat's is left here after it. A chat takes any number of messages, each
    /// under its own id; a `messageId` already in the outbox throws the database's error and leaves that entry as it was.
    /// `shownMessageId` is what the chat showed at the tap, the newest agent message it listed or `nil` for none, which
    /// the entry keeps for every send of it (C3.4).
    public func enqueueMessage(
        chat: Item, messageId: String, text: String, givenAt: WireTime, holdMs: Int, shownMessageId: String? = nil
    ) throws {
        if chat.positron { throw OutboxRefusal.positron }
        let entry = OutboxEntry(
            id: messageId, kind: .message, target: chat.id, key: nil, condition: nil, path: nil, displayDigest: nil, text: text,
            title: Self.title(of: chat), run: chat.stream, givenAt: givenAt, holdMs: holdMs, shownMessageId: shownMessageId)
        try store.dbWriter.write { db in
            if try Bool.fetchOne(db, sql: "SELECT positron FROM item WHERE id = ?", arguments: [chat.id]) == true {
                throw OutboxRefusal.positron
            }
            try Self.insert(entry, in: db)
        }
    }

    // MARK: Reading, at `now`

    /// The entries of both kinds given within 600 s of `now`, either way, which go by themselves once hera answers: younger
    /// than 600 s, or dated no more than 600 s after `now`, by a clock set back since.
    public func due(now: WireTime) throws -> [OutboxEntry] {
        try entries(
            "SELECT json FROM outbox WHERE givenAt > ? AND givenAt <= ? ORDER BY givenAt, id",
            [now.millis - Self.window, now.millis + Self.window])
    }

    /// The answers 600 s old or older, or dated more than 600 s after `now`, which wait under `Not sent ({n}) · Review` and
    /// go only on John's tap.
    public func review(now: WireTime) throws -> [OutboxEntry] {
        try outsideTheWindow(.answer, now: now)
    }

    /// The messages 600 s old or older, or dated more than 600 s after `now`, which go back to their composer with `Not sent
    /// · Send`. Reading them removes none.
    public func expiredMessages(now: WireTime) throws -> [OutboxEntry] {
        try outsideTheWindow(.message, now: now)
    }

    /// The answers of `review`, counted by run, for the `Not sent ({n}) · Review` row that heads each run. An answer to an
    /// item that was in no run counts under `.rest`, so that every answer waiting for review has a row to be reached from.
    public func notSentCounts(now: WireTime) throws -> [StreamRun: Int] {
        try review(now: now).reduce(into: [:]) { counts, entry in counts[entry.run ?? .rest, default: 0] += 1 }
    }

    /// Every entry, whatever its age.
    public func all() throws -> [OutboxEntry] {
        try entries("SELECT json FROM outbox ORDER BY givenAt, id")
    }

    // MARK: Leaving

    /// Removes the entry `id`, once it is sent, discarded or moved back to its composer. An id that is not kept is ignored.
    public func remove(id: String) throws {
        try store.dbWriter.write { db in try db.execute(sql: "DELETE FROM outbox WHERE id = ?", arguments: [id]) }
    }

    /// Removes the entry `id`, and says whether the outbox held it: `false` when another write removed it first, as the
    /// store's does when the entry's chat turns Positron, so that a text taken out of the outbox is handed on by the one
    /// write that removed it.
    func take(id: String) throws -> Bool {
        try store.dbWriter.write { db in
            try db.execute(sql: "DELETE FROM outbox WHERE id = ?", arguments: [id])
            return db.changesCount > 0
        }
    }

    /// Moves the outbox's message `id` back to its chat while no model of the chat is open (M35): in one write, the entry
    /// leaves the outbox and its text joins the chat's stored draft, before what the draft keeps, on a line of its own
    /// (`ChatModel.putBack(_:inStoredDraftOf:store:)`'s rule), so that the text is never in neither. Returns `false`, and
    /// changes nothing, when no message is kept under `id` or it has no text. The caller never passes a message whose chat
    /// the store holds as Positron (`AnswerFlow.moveBack`; C1.6).
    public func moveMessageToDraft(id: String) throws -> Bool {
        try store.dbWriter.write { db in
            let sql = "SELECT json FROM outbox WHERE id = ? AND kind = ?"
            guard let json = try String.fetchOne(db, sql: sql, arguments: [id, OutboxEntry.Kind.message.rawValue]) else {
                return false
            }
            let entry = try StoredJSON.value(OutboxEntry.self, from: json)
            guard let text = entry.text else { return false }
            let chatId = entry.target
            let kept = try String.fetchOne(db, sql: "SELECT draft FROM localMark WHERE id = ?", arguments: [chatId]) ?? ""
            try db.execute(sql: "DELETE FROM outbox WHERE id = ?", arguments: [id])
            try db.execute(sql: """
                INSERT INTO localMark (id, draft) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET draft = excluded.draft
                """, arguments: [chatId, ChatModel.composer(putting: text, before: kept)])
            return true
        }
    }

    /// Removes every entry, as revocation does (§9.5).
    public func empty() throws {
        try store.dbWriter.write { db in try db.execute(sql: "DELETE FROM outbox") }
    }

    // MARK: Rows

    /// The title an entry keeps of `item`: the asker's title, or the item's id when the item gives none.
    private static func title(of item: Item) -> String {
        item.asker.title ?? item.id
    }

    /// Writes `entry` as a new row. The row's `state` is `queued` for every entry: whether one goes by itself or waits for
    /// John is a matter of its age, which each read decides at its `now`.
    private static func insert(_ entry: OutboxEntry, in db: Database) throws {
        try db.execute(
            sql: "INSERT INTO outbox (id, kind, givenAt, state, json) VALUES (?, ?, ?, 'queued', ?)",
            arguments: [entry.id, entry.kind.rawValue, entry.givenAt.millis, StoredJSON.text(entry)])
    }

    /// The entries of `kind` that `due` does not list at `now`: 600 s old or older, or dated more than 600 s after it.
    private func outsideTheWindow(_ kind: OutboxEntry.Kind, now: WireTime) throws -> [OutboxEntry] {
        try entries(
            "SELECT json FROM outbox WHERE kind = ? AND (givenAt <= ? OR givenAt > ?) ORDER BY givenAt, id",
            [kind.rawValue, now.millis - Self.window, now.millis + Self.window])
    }

    /// The entries the query's one column holds as JSON, in its order, in a transaction of their own.
    private func entries(_ sql: String, _ arguments: StatementArguments = []) throws -> [OutboxEntry] {
        try store.dbWriter.read { db in try Self.entries(in: db, sql, arguments) }
    }

    private static func entries(in db: Database, _ sql: String, _ arguments: StatementArguments) throws -> [OutboxEntry] {
        try String.fetchAll(db, sql: sql, arguments: arguments).map { try StoredJSON.value(OutboxEntry.self, from: $0) }
    }
}
