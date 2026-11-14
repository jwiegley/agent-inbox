import Foundation
import GRDB
import Synchronization

/// A key of the store's meta table, which keeps one value per key as JSON. The raw value is the key as stored.
///
/// `InboxStore.apply(_:)` writes `cursor`, `counts`, `health`, `roster` and `audit`, and `InboxStore.prune(now:)` reads
/// `verifiedAuditAt`. The other keys belong to the code that writes them.
public enum MetaKey: String, Sendable {
    /// An `Int`: the `next` of the last sync page applied (C2.4). `InboxStore.cursor()` reads it as 0 until one is.
    case cursor
    /// The last `Counts` (C2.6).
    case counts
    /// The last `Health` (C10.1).
    case health
    /// The last roster, a `[Device]` (C6.5).
    case roster
    case pairing
    /// The last `AuditCheckpoint` (C2.4, C4.5).
    case audit
    case settings
    /// A `[String]`: the ids of the devices this device does not alarm on (§13.3). `SyncEngine` seeds it with the whole
    /// roster at its first successful sync and raises `unseen` for any other active device afterwards; a device this device
    /// approves goes in it before the approval is sent (`InboxStore.recordKnownDevice(_:)`, F13).
    case knownDevices
    case faceIDState, lastRefreshRequestAt
    /// A `RosterGuard`: what guards the `roster` key the pairing in force enrolled (C4.4), saved with `faceIDState`, which
    /// holds that guard's enrolment (`Platform.enrolmentState(of:)`). A pairing saved before the guard existed has none, read
    /// as `biometry`.
    case rosterGuard
    /// An `Int`, 0 when none is kept: how many Face ID enrolments saved at pairing had their `faceid` alarm raised before a
    /// pairing or a rekey saved the next. It numbers the alarm (`DeviceAlarm.faceIDChanged(at:epoch:)`), so that a change of
    /// the enrolment after a rekey raises an alarm of its own (ruling carried to Task 31).
    case faceIDEpoch
    /// A `WireTime`: when the last sync that verified the audit to its head ended, by the device's clock; `SyncEngine` takes
    /// it at launch as the last time hera was heard. It is no floor for the journal: an answer signed before it can still
    /// reach the audit after the read that sync verified.
    case lastSyncAt
    /// A `WireTime`: hera's `server_time` on the last sync page whose audit the device verified to its head (§12.9). A
    /// journal row stays until it was signed more than 600 s before it (`InboxStore.prune(now:)`).
    case verifiedAuditAt
    /// A `Bool`, `true` while the keys of a pairing hera revoked are still to be discarded: `InboxApp` notes it when
    /// `KeyRing.discard()` fails at the revocation, after the wipe, and discards them at the next launch or foreground, while no
    /// pairing is stored (ruling on Task 30's discard, Task 30b).
    case keysToDiscard
    /// An `Int`, 0 when none is kept: how many `410 resync`s replaced the cache, each emptying every chat's stored messages
    /// (`InboxStore.replaceAll`). A chat whose messages were refilled at an earlier epoch, or never, is refilled when it
    /// opens (C3.2, F12).
    case resyncEpoch
    /// A `[String: Int]`: for each chat refilled since the last resync, the resync epoch it was refilled at (F12).
    case chatRefills
    /// A `Bool`, `true` once a Mac's companions were seen to differ from those saved at pairing (`faceIDState`) while Apple
    /// Watch approval guards the `roster` key: kept until a pairing or a rekey saves the enrolment anew, so that the
    /// roster's refusal outlives the `faceid` alarm, which goes 30 days after its acknowledgement (§13.3, C4.4;
    /// `InboxApp.companionChangedSincePairing`).
    case companionChanged
}

/// What one page of a sync, or one frame of the live stream, brings: `InboxStore.apply(_:)` writes it in one transaction.
public struct SyncBatch: Sendable {
    /// Item snapshots, in the order of their events.
    public var items: [Item]
    public var messages: [ChatMessage]
    public var holds: [Hold]
    /// The whole roster, or `nil` to keep the stored one.
    public var roster: [Device]?
    /// The new cursor: the page's `next` (C2.4).
    public var next: Int
    /// `nil` keeps the stored counts.
    public var counts: Counts?
    /// `nil` keeps the stored health.
    public var health: Health?
    /// The checkpoint after the page's audit records, or `nil` to keep the stored one.
    public var audit: AuditCheckpoint?

    public init(
        items: [Item], messages: [ChatMessage], holds: [Hold], roster: [Device]?, next: Int, counts: Counts?, health: Health?,
        audit: AuditCheckpoint?
    ) {
        self.items = items
        self.messages = messages
        self.holds = holds
        self.roster = roster
        self.next = next
        self.counts = counts
        self.health = health
        self.audit = audit
    }
}

/// Everything the device keeps between launches, in one SQLite database (§12.6, §13.7): the items and chat messages the
/// syncs bring, the holds, the outbox, the device's own marks, the journal of the ids it signed (§12.9), its time log, its
/// alarms and the meta values. `Schema` makes the tables, and `prune(now:)` applies `Retention`'s rules.
///
/// The gateway decides every item's state and its place in the unread stream (C1.1). The store keeps each snapshot as it
/// arrives, as its `WireCoding` JSON, so every string stays as it came (C0.4), and copies out only the columns it looks rows
/// up by. A Positron item is kept only in its `withheldForm()` and with no context, and a message of its chat with no text or
/// ask, whichever call writes them (C1.6, §13.13). The write of a chat's first Positron snapshot also takes the messages
/// queued for that chat out of the outbox, which never holds a Positron chat's (C3.4), and hands them out once, in memory
/// (`takeMessagesTurnedPositron()`).
/// Each call reads or writes in one transaction.
public final class InboxStore: AnswerJournal, Sendable {
    private let writer: any DatabaseWriter
    private let skipped = Mutex(0)
    /// The outbox's messages removed as their chat's first Positron snapshot was written, oldest first, in memory only,
    /// until they are taken (`takeMessagesTurnedPositron()`) or the store is wiped.
    private let turned = Mutex<[OutboxEntry]>([])

    /// How many stored rows a read skipped since the store was opened, because they could not be read, as a row a later
    /// build wrote: each read skips such a row and counts it, so that the rest still reads, and the next sync or resync
    /// replaces it (M10).
    public var unreadableRows: Int {
        skipped.withLock { $0 }
    }

    /// A store over `writer`'s database, brought to the current schema first.
    public init(writer: any DatabaseWriter) throws {
        try Schema.migrator.migrate(writer)
        self.writer = writer
    }

    /// The store kept in `directory`, as `inbox.sqlite`. It creates the directory when it is missing, excludes it from
    /// backups and has `protector` protect it, both before SQLite creates any file there, so the database and its write-ahead
    /// log are made under that protection (§13.7) and no backup carries them past retention or the revocation wipe (F17).
    /// When either cannot be set, it throws without opening or creating a database.
    public static func open(at directory: URL, protector: any FileProtector) throws -> InboxStore {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var excluded = directory
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try excluded.setResourceValues(values)
        try protector.protect(directory: directory)
        return try InboxStore(writer: DatabasePool(
            path: directory.appending(path: "inbox.sqlite").path(percentEncoded: false), configuration: configuration))
    }

    /// Every connection overwrites what a delete frees (`secure_delete`), so that what retention cuts and a wipe removes
    /// does not stay readable in free pages (§13.7; M29).
    private static var configuration: Configuration {
        var configuration = Configuration()
        configuration.prepareDatabase { db in try db.execute(sql: "PRAGMA secure_delete = ON") }
        return configuration
    }

    /// Removes the damaged stores moved aside in `directory` as `inbox.sqlite.{time}.broken`, with their write-ahead logs and
    /// shared memory (`InboxApp`'s open of a damaged store): those moved aside at `before` or earlier, by the `{time}` in
    /// their name, or every one for `nil`, as a revocation's wipe asks (M30). One whose time cannot be read counts as old. Nothing
    /// else in the directory is touched; a file that cannot be removed throws.
    public static func removeBrokenStores(in directory: URL, before: Date?) throws {
        let files = FileManager.default
        for name in try files.contentsOfDirectory(atPath: directory.path(percentEncoded: false)) {
            guard let stamp = brokenStamp(name) else { continue }
            if let before, let movedAt = movedAt(stamp), movedAt > before { continue }
            try files.removeItem(at: directory.appending(path: name))
        }
    }

    /// The `{time}` of `inbox.sqlite.{time}.broken`, `-wal` or `-shm`, as written (`20261107T222005.000Z`); `nil` for any
    /// other name.
    private static func brokenStamp(_ name: String) -> Substring? {
        let prefix = "inbox.sqlite.", marker = ".broken"
        guard name.hasPrefix(prefix), let end = name.range(of: marker, options: .backwards),
              ["", "-wal", "-shm"].contains(String(name[end.upperBound...]))
        else { return nil }
        return name[name.index(name.startIndex, offsetBy: prefix.count)..<end.lowerBound]
    }

    /// The time a `{time}` stamp names, the `WireTime` string with its `-` and `:` taken out; `nil` when it reads as none.
    private static func movedAt(_ stamp: Substring) -> Date? {
        let s = Array(stamp)
        guard s.count == 20, s[8] == "T" else { return nil }
        let text = String(s[0..<4]) + "-" + String(s[4..<6]) + "-" + String(s[6..<8]) + "T" + String(s[9..<11]) + ":"
            + String(s[11..<13]) + ":" + String(s[13...])
        return WireTime(string: text)?.date
    }

    /// Whether `error`, thrown by `open(at:protector:)`, says the database's file is damaged, not a database or corrupt, so
    /// that it can never open as it stands. A file the device cannot reach now, as while it is locked (§13.7), says nothing of
    /// the kind.
    static func isDamaged(_ error: any Error) -> Bool {
        guard let error = error as? DatabaseError else { return false }
        return error.resultCode == .SQLITE_NOTADB || error.resultCode == .SQLITE_CORRUPT
    }

    /// A store in memory, which goes with it: for tests, and for a run of the app on its fixtures.
    public static func inMemory() throws -> InboxStore {
        try InboxStore(writer: DatabaseQueue(configuration: configuration))
    }

    /// The database itself, for code in this module that reads or writes a table the calls below do not cover.
    var dbWriter: any DatabaseWriter {
        writer
    }

    // MARK: What a sync brings

    /// Writes a page or a frame in one transaction: its items, messages and holds, the cursor, and the roster, counts, health
    /// and audit checkpoint it carries, each only when it carries one. Every value's JSON is encoded before the transaction
    /// opens, so that the database's one writer is held for the SQL alone and the main actor's writes do not wait behind a
    /// large page's encoding (M38).
    public func apply(_ batch: SyncBatch) throws {
        let items = try batch.items.map(StoredItem.init)
        let messages = try batch.messages.map { ($0, try StoredJSON.text($0)) }
        let holds = try batch.holds.map { ($0, try StoredJSON.text($0)) }
        var metas: [(MetaKey, String)] = [(.cursor, try StoredJSON.text(batch.next))]
        if let roster = batch.roster { metas.append((.roster, try StoredJSON.text(roster))) }
        if let counts = batch.counts { metas.append((.counts, try StoredJSON.text(counts))) }
        if let health = batch.health { metas.append((.health, try StoredJSON.text(health))) }
        if let audit = batch.audit { metas.append((.audit, try StoredJSON.text(audit))) }
        let removed = try writer.write { db in
            var removed: [OutboxEntry] = []
            for item in items {
                try Self.write(item, in: db, removing: &removed)
            }
            for (message, json) in messages {
                try Self.write(message, json: json, in: db)
            }
            for (hold, json) in holds {
                try db.execute(
                    sql: "INSERT OR REPLACE INTO hold (holdId, dueAt, json) VALUES (?, ?, ?)",
                    arguments: [hold.holdId, hold.dueAt.millis, json])
            }
            for (key, json) in metas {
                try db.execute(sql: "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", arguments: [key.rawValue, json])
            }
            return removed
        }
        noteTurned(removed)
    }

    /// Writes each item over any stored snapshot of it. A context saved for an item stays, unless the item is Positron's.
    public func upsert(items: [Item]) throws {
        let stored = try items.map(StoredItem.init)
        let removed = try writer.write { db in
            var removed: [OutboxEntry] = []
            for item in stored {
                try Self.write(item, in: db, removing: &removed)
            }
            return removed
        }
        noteTurned(removed)
    }

    /// Replaces the cache after a `410 resync` (C2.5): clears the items, the chat messages and the holds, writes `open` and
    /// `history`, and sets the cursor to `head`. Every chat now needs its messages refilled (F12): the resync epoch moves on
    /// and no chat counts as refilled at it. The device's own marks, its journal, its alarms and the other meta values stay.
    public func replaceAll(open: [Item], history: [Item], head: Int) throws {
        let items = try (open + history).map(StoredItem.init)
        let removed = try writer.write { db in
            var removed: [OutboxEntry] = []
            try db.execute(sql: "DELETE FROM item; DELETE FROM message; DELETE FROM hold")
            for item in items {
                try Self.write(item, in: db, removing: &removed)
            }
            try Self.setMeta(.cursor, head, in: db)
            let epoch = try Self.meta(.resyncEpoch, as: Int.self, in: db) ?? 0
            try Self.setMeta(.resyncEpoch, epoch + 1, in: db)
            try Self.setMeta(.chatRefills, [String: Int]?.none, in: db)
            return removed
        }
        noteTurned(removed)
    }

    // MARK: A chat that turns Positron, and the outbox (C1.6, C3.4)

    /// The outbox's messages the store removed as it wrote their chat's first Positron snapshot (`write(_:in:removing:)`),
    /// oldest first, each handed out once: the answer flow takes them at each change it hears of, and gives each text
    /// back to its chat's composer, in memory (`AnswerFlow`). Until then they are held here, in memory only, on no stored
    /// form.
    func takeMessagesTurnedPositron() -> [OutboxEntry] {
        turned.withLock { entries in
            defer { entries = [] }
            return entries
        }
    }

    /// Keeps `removed`, the outbox's messages a write's transaction removed, once it has committed, until they are taken.
    private func noteTurned(_ removed: [OutboxEntry]) {
        guard !removed.isEmpty else { return }
        turned.withLock { $0 += removed }
    }

    // MARK: The refill of a chat after a resync (C3.2, F12)

    /// The resync epoch the chat `chatId` is to be refilled to, or `nil` when it needs no refill: no resync has emptied the
    /// store's messages, or the chat was refilled since the last.
    public func refillEpoch(chatId: String) throws -> Int? {
        try writer.read { db in
            let epoch = try Self.meta(.resyncEpoch, as: Int.self, in: db) ?? 0
            let refills = try Self.meta(.chatRefills, as: [String: Int].self, in: db) ?? [:]
            return epoch > 0 && refills[chatId] != epoch ? epoch : nil
        }
    }

    /// Keeps `messages`, the chat `chatId`'s from `GET /v1/chats/{id}/messages`, merged with those stored by message id: a
    /// message stored with a higher `seq`, as a sync or the stream may have brought meanwhile, stays. Then, when `epoch` is
    /// still the store's resync epoch, the chat counts as refilled at it; a resync since leaves it to be refilled again.
    ///
    /// A chat whose stored item retention has cut, or whose `leftAt` is more than 7 days before `now`, keeps its messages
    /// withheld, their `text` and `ask` blanked, as `Retention` leaves them, in the refill's own transaction: a chat opened
    /// from the history after its content's days does not get its text back on disk (§13.7; the re-review of slice A).
    public func refill(_ messages: [ChatMessage], chatId: String, epoch: Int, now: WireTime) throws {
        let encoded = try messages.filter { $0.chatId == chatId }.map { ($0, try StoredJSON.text($0)) }
        try writer.write { db in
            let contentIsOver = try Bool.fetchOne(
                db, sql: "SELECT EXISTS (SELECT 1 FROM item WHERE id = ? AND (pruned = 1 OR leftAt < ?))",
                arguments: [chatId, now.millis - Retention.content]) ?? false
            for (whole, json) in encoded {
                let (message, kept) = contentIsOver
                    ? try Self.withheldForm(of: whole, json: json) : try Self.storedForm(of: whole, json: json, in: db)
                try db.execute(
                    sql: """
                        INSERT INTO message (chatId, messageId, seq, at, json) VALUES (?, ?, ?, ?, ?)
                        ON CONFLICT(chatId, messageId) DO UPDATE SET seq = excluded.seq, at = excluded.at, json = excluded.json
                            WHERE excluded.seq >= message.seq
                        """,
                    arguments: [message.chatId, message.messageId, message.seq, message.at.millis, kept])
            }
            guard try Self.meta(.resyncEpoch, as: Int.self, in: db) == epoch else { return }
            var refills = try Self.meta(.chatRefills, as: [String: Int].self, in: db) ?? [:]
            refills[chatId] = epoch
            try Self.setMeta(.chatRefills, refills, in: db)
        }
    }

    // MARK: Items

    /// The items in the unread stream, those whose `stream` is not `nil` (C1.1), by `stream`, then oldest `since` first,
    /// then by id.
    public func unreadItems() throws -> [Item] {
        try values(Item.self, "SELECT json FROM item WHERE stream IS NOT NULL ORDER BY stream, since, id")
    }

    /// The items that left the unread stream at `since` or later, by their `reason.at`, newest first, then by id: the read
    /// history (§5.4).
    public func historyItems(since: WireTime) throws -> [Item] {
        try values(Item.self, "SELECT json FROM item WHERE leftAt >= ? ORDER BY leftAt DESC, id", [since.millis])
    }

    public func item(id: String) throws -> Item? {
        try values(Item.self, "SELECT json FROM item WHERE id = ?", [id]).first
    }

    /// The item whose notification tag is `tag` (C7.1), which an Open link names.
    public func item(tag: String) throws -> Item? {
        try values(Item.self, "SELECT json FROM item WHERE tag = ? LIMIT 1", [tag]).first
    }

    /// Keeps `context`, from a fetch of the whole item at `rev`, for the stored item `itemId`. It is ignored for an item
    /// that is not stored, for a Positron item, which keeps no text (C1.6), and for an item retention has cut to its withheld
    /// form, whose content's days are over (§13.7).
    public func saveContext(_ context: String, format: ContextFormat?, for itemId: String, rev: Int) throws {
        try writer.write { db in
            try db.execute(sql: """
                UPDATE item SET context = ?, contextFormat = ?, contextRev = ? WHERE id = ? AND positron = 0 AND pruned = 0
                """, arguments: [context, format?.rawValue, rev, itemId])
        }
    }

    /// The context kept for `itemId`, with its format and the item's `rev` when it was fetched; `nil` when none is kept.
    public func context(for itemId: String) throws -> (text: String, format: ContextFormat?, rev: Int)? {
        try writer.read { db in
            let sql = "SELECT context, contextFormat, contextRev FROM item WHERE id = ?"
            guard let row = try Row.fetchOne(db, sql: sql, arguments: [itemId]),
                  let text: String = row["context"], let rev: Int = row["contextRev"]
            else { return nil }
            let format: String? = row["contextFormat"]
            return (text, format.map { ContextFormat(rawValue: $0) }, rev)
        }
    }

    // MARK: Chats and holds

    /// The chat's messages, oldest `at` first, then by `seq`.
    public func messages(chatId: String) throws -> [ChatMessage] {
        try values(ChatMessage.self, "SELECT json FROM message WHERE chatId = ? ORDER BY at, seq, messageId", [chatId])
    }

    /// Every hold kept, earliest `dueAt` first.
    public func holds() throws -> [Hold] {
        try values(Hold.self, "SELECT json FROM hold ORDER BY dueAt, holdId")
    }

    // MARK: Meta

    /// The sync cursor, 0 until a sync sets it.
    public func cursor() throws -> Int {
        try meta(.cursor, as: Int.self) ?? 0
    }

    /// The value kept under `key`, or `nil` when none is. A value is kept as its `WireCoding` JSON, so `T` must read back
    /// what `WireCoding` writes of it.
    public func meta<T: Codable>(_ key: MetaKey, as type: T.Type) throws -> T? {
        try writer.read { db in try Self.meta(key, as: type, in: db) }
    }

    /// Keeps `value` under `key`, or removes the key for `nil`.
    public func setMeta<T: Codable>(_ key: MetaKey, _ value: T?) throws {
        try writer.write { db in try Self.setMeta(key, value, in: db) }
    }

    // MARK: The known devices (§13.3; F13)

    /// Records `deviceId` among the known devices (`MetaKey.knownDevices`), kept sorted as the seeds keep them, before this
    /// device approves it, and says whether it added the id: not when the set holds it already, nor when no set is kept, as
    /// before the first sync after a pairing seeds it with hera's whole roster, which then covers the device; an absent set
    /// stays absent.
    public func recordKnownDevice(_ deviceId: String) throws -> Bool {
        try writer.write { db in
            guard var known = try Self.meta(.knownDevices, as: [String].self, in: db), !known.contains(deviceId) else {
                return false
            }
            known.append(deviceId)
            try Self.setMeta(.knownDevices, known.sorted(), in: db)
            return true
        }
    }

    /// Takes `deviceId` out of the known devices, when they hold it: an approval `recordKnownDevice(_:)` recorded that
    /// definitely never went, refused by hera or never signed.
    public func forgetKnownDevice(_ deviceId: String) throws {
        try writer.write { db in
            guard let known = try Self.meta(.knownDevices, as: [String].self, in: db), known.contains(deviceId) else { return }
            try Self.setMeta(.knownDevices, known.filter { $0 != deviceId }, in: db)
        }
    }

    // MARK: The device's own marks

    /// Notes that John opened the item, for the stream's unopened dot.
    public func markOpened(_ itemId: String) throws {
        try writer.write { db in
            try db.execute(sql: """
                INSERT INTO localMark (id, opened) VALUES (?, 1) ON CONFLICT(id) DO UPDATE SET opened = 1
                """, arguments: [itemId])
        }
    }

    public func openedIds() throws -> Set<String> {
        try writer.read { db in Set(try String.fetchAll(db, sql: "SELECT id FROM localMark WHERE opened = 1")) }
    }

    /// The `seq` of the newest message John has seen in the chat, or `nil`.
    public func lastReadSeq(chatId: String) throws -> Int? {
        try writer.read { db in try Int.fetchOne(db, sql: "SELECT lastReadSeq FROM localMark WHERE id = ?", arguments: [chatId]) }
    }

    public func setLastReadSeq(_ seq: Int, chatId: String) throws {
        try writer.write { db in
            try db.execute(sql: """
                INSERT INTO localMark (id, lastReadSeq) VALUES (?, ?)
                ON CONFLICT(id) DO UPDATE SET lastReadSeq = excluded.lastReadSeq
                """, arguments: [chatId, seq])
        }
    }

    /// The text John left unsent in the chat's composer, or `nil`.
    public func draft(chatId: String) throws -> String? {
        try writer.read { db in try String.fetchOne(db, sql: "SELECT draft FROM localMark WHERE id = ?", arguments: [chatId]) }
    }

    /// Keeps the chat's draft as it stands, or clears it for `nil`. The store cannot tell a Positron chat's id from another,
    /// so its caller never passes a Positron chat's draft (C1.6).
    public func setDraft(_ text: String?, chatId: String) throws {
        try writer.write { db in
            try db.execute(sql: """
                INSERT INTO localMark (id, draft) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET draft = excluded.draft
                """, arguments: [chatId, text])
        }
    }

    // MARK: Alarms

    /// Every alarm kept, acknowledged or not, earliest raised first.
    public func alarms() throws -> [DeviceAlarm] {
        try values(DeviceAlarm.self, "SELECT json FROM alarm ORDER BY raisedAt, id")
    }

    /// Keeps `alarm`, unless an alarm with its id is already kept: one finding raises one alarm however many syncs find it.
    public func raise(_ alarm: DeviceAlarm) throws {
        try writer.write { db in
            try db.execute(sql: """
                INSERT OR IGNORE INTO alarm (id, kind, raisedAt, acknowledgedAt, json) VALUES (?, ?, ?, ?, ?)
                """, arguments: [
                    alarm.id, alarm.kind.rawValue, alarm.raisedAt.millis, alarm.acknowledgedAt?.millis, StoredJSON.text(alarm),
                ])
        }
    }

    /// Marks the alarm `alarmId` acknowledged at `at`. An id that is not kept is ignored. Acknowledging an audit that ends
    /// before the checkpoint (`AlarmKind.chainRewound`, F14) also resets the checkpoint, in the same transaction, so that the
    /// next sync verifies from the base; the alarm stays, as the record.
    public func acknowledge(alarmId: String, at: WireTime) throws {
        try writer.write { db in
            let sql = "SELECT json FROM alarm WHERE id = ?"
            guard let json = try String.fetchOne(db, sql: sql, arguments: [alarmId]) else { return }
            var alarm = try StoredJSON.value(DeviceAlarm.self, from: json)
            alarm.acknowledgedAt = at
            try db.execute(
                sql: "UPDATE alarm SET acknowledgedAt = ?, json = ? WHERE id = ?",
                arguments: [at.millis, StoredJSON.text(alarm), alarmId])
            if alarm.kind == .chainRewound {
                try Self.setMeta(.audit, AuditCheckpoint?.none, in: db)
            }
        }
    }

    /// Resets the audit checkpoint and empties the journal together, as a pairing to another gateway does (F7: its wipe;
    /// F14), so that the next sync verifies the audit from the base and no journal row of the old chain stays.
    public func resetAuditCheckpointAndJournal() throws {
        try writer.write { db in
            try Self.setMeta(.audit, AuditCheckpoint?.none, in: db)
            try db.execute(sql: "DELETE FROM journal")
        }
    }

    // MARK: Retention

    /// Applies `Retention`'s rules at `now`, in one transaction. A row that cannot be read and that the rules delete is
    /// counted in `unreadableRows`.
    public func prune(now: WireTime) throws {
        let unreadable = try writer.write { db in
            try Retention.prune(db, now: now, verifiedAuditAt: Self.meta(.verifiedAuditAt, as: WireTime.self, in: db))
        }
        noteUnreadable(unreadable)
    }

    /// Empties every table, as the first sync after a revocation does (§13.7): the checkpoint and the journal go together.
    /// Then nothing of what it removed stays on disk (M29): the deletes overwrote what they freed (`secure_delete`), the
    /// write-ahead log is checkpointed into the file, the file is vacuumed, and the log, which the vacuum wrote, is
    /// checkpointed again and truncated. The wipe itself has worked once its transaction has, so a step after it that fails,
    /// as while a read holds the log, does not fail the wipe, whose callers go on to forget the pairing: what the deletes
    /// freed is overwritten already, and the log's old frames go at SQLite's next checkpoint.
    public func wipe() throws {
        try writer.write { db in
            for table in Schema.tables {
                try db.execute(sql: "DELETE FROM \(table)")
            }
        }
        turned.withLock { $0 = [] }
        try? writer.writeWithoutTransaction { db in
            try db.execute(sql: "PRAGMA wal_checkpoint(TRUNCATE)")
            try db.execute(sql: "VACUUM")
            try db.execute(sql: "PRAGMA wal_checkpoint(TRUNCATE)")
        }
    }

    // MARK: The journal (§12.9)

    /// Records that the device signed `id` at `at`. Recording an id again is not an error: its row keeps its first kind, and
    /// its `signedAt` becomes the later of the two times, so the prune counts from the latest signing.
    public func record(_ id: String, kind: JournalKind, at: WireTime) throws {
        try writer.write { db in
            try db.execute(
                sql: """
                    INSERT INTO journal (id, kind, signedAt) VALUES (?, ?, ?)
                        ON CONFLICT (id) DO UPDATE SET signedAt = max(signedAt, excluded.signedAt)
                    """,
                arguments: [id, kind.rawValue, at.millis])
        }
    }

    public func contains(_ id: String) throws -> Bool {
        try writer.read { db in
            try Bool.fetchOne(db, sql: "SELECT EXISTS (SELECT 1 FROM journal WHERE id = ?)", arguments: [id]) ?? false
        }
    }

    // MARK: Rows

    /// The values the query's one column holds as JSON, in its order; a row that cannot be read is skipped and counted.
    private func values<T: Decodable>(_ type: T.Type, _ sql: String, _ arguments: StatementArguments = []) throws -> [T] {
        readable(type, try writer.read { db in try String.fetchAll(db, sql: sql, arguments: arguments) })
    }

    /// The values `texts` hold as JSON, in order: each that cannot be read is skipped and counted in `unreadableRows` (M10).
    func readable<T: Decodable>(_ type: T.Type, _ texts: [String]) -> [T] {
        let values = texts.compactMap { try? StoredJSON.value(type, from: $0) }
        noteUnreadable(texts.count - values.count)
        return values
    }

    /// Counts `count` rows that could not be read (`unreadableRows`).
    func noteUnreadable(_ count: Int) {
        guard count > 0 else { return }
        skipped.withLock { $0 += count }
    }

    /// An item as the store keeps it, a Positron item in its withheld form, with its JSON, encoded before a write's
    /// transaction opens (M38).
    private struct StoredItem {
        let item: Item
        let json: String

        init(_ item: Item) throws {
            self.item = item.positron ? item.withheldForm() : item
            json = try StoredJSON.text(self.item)
        }
    }

    /// Writes `stored` over any stored snapshot of its item, with the columns the store looks it up by. A Positron item is
    /// written in its withheld form and loses any context and any draft saved for it; and one the store did not hold as
    /// Positron until now, a chat that turns Positron or one whose first stored snapshot this is, loses the text of the
    /// messages kept of it, each withheld from then on (`withholdMessages`; C1.6), and the messages queued for it leave the
    /// outbox in the same transaction, added to `removed` (`removeQueuedMessages`; C3.4). The new snapshot is whole, so the
    /// row is no longer `pruned`.
    private static func write(_ stored: StoredItem, in db: Database, removing removed: inout [OutboxEntry]) throws {
        let kept = stored.item
        let leftAt = kept.stream == nil ? kept.reason?.at.millis : nil
        let held = kept.positron ? try Bool.fetchOne(db, sql: "SELECT positron FROM item WHERE id = ?", arguments: [kept.id]) : nil
        // Its first Positron snapshot: the store held it as personal, or held no row of it.
        let turnsPositron = kept.positron && held != true
        try db.execute(sql: """
            INSERT INTO item (id, seq, rev, json, stream, since, leftAt, tag, host, positron)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET seq = excluded.seq, rev = excluded.rev, json = excluded.json, stream = excluded.stream,
                since = excluded.since, leftAt = excluded.leftAt, tag = excluded.tag, host = excluded.host,
                positron = excluded.positron, pruned = 0
            """, arguments: [
                kept.id, kept.seq, kept.rev, stored.json, kept.stream?.rawValue, kept.since.millis, leftAt, kept.tag,
                kept.asker.host, kept.positron,
            ])
        if kept.positron {
            try db.execute(
                sql: "UPDATE item SET context = NULL, contextFormat = NULL, contextRev = NULL WHERE id = ?", arguments: [kept.id])
            // An item that turns Positron loses the draft kept for it, a sheet's or a chat composer's (C1.6; S4).
            try db.execute(sql: "UPDATE localMark SET draft = NULL WHERE id = ? AND draft IS NOT NULL", arguments: [kept.id])
        }
        if turnsPositron {
            try withholdMessages(of: kept.id, in: db)
            removed += try removeQueuedMessages(to: kept.id, in: db)
        }
    }

    /// Removes the messages the outbox holds for the chat `chatId`, and returns them, oldest first, for a chat that turns
    /// Positron: the outbox is a stored form, which keeps nothing of a Positron chat's, and the app never sends to one
    /// from it (C1.6, C3.4). Answers are left: the outbox takes none for a chat. A row that cannot be read names no chat
    /// the store can tell, and stays.
    private static func removeQueuedMessages(to chatId: String, in db: Database) throws -> [OutboxEntry] {
        let rows = try Row.fetchAll(
            db, sql: "SELECT id, json FROM outbox WHERE kind = ? ORDER BY givenAt, id",
            arguments: [OutboxEntry.Kind.message.rawValue])
        var removed: [OutboxEntry] = []
        for row in rows {
            let id: String = row["id"], json: String = row["json"]
            guard let entry = try? StoredJSON.value(OutboxEntry.self, from: json), entry.target == chatId else { continue }
            try db.execute(sql: "DELETE FROM outbox WHERE id = ?", arguments: [id])
            removed.append(entry)
        }
        return removed
    }

    /// Withholds every message the store keeps of the chat `chatId`, its `text` and `ask` blanked (`withheldForm`), for a
    /// chat that turns Positron, and for one whose messages came before any snapshot of it: what it said is Positron's
    /// from then on, and stays on no stored form (C1.6). A message that cannot be read is deleted, since it cannot be
    /// withheld.
    private static func withholdMessages(of chatId: String, in db: Database) throws {
        let rows = try Row.fetchAll(db, sql: "SELECT messageId, json FROM message WHERE chatId = ?", arguments: [chatId])
        for row in rows {
            let messageId: String = row["messageId"], json: String = row["json"]
            guard let message = try? StoredJSON.value(ChatMessage.self, from: json) else {
                try db.execute(sql: "DELETE FROM message WHERE chatId = ? AND messageId = ?", arguments: [chatId, messageId])
                continue
            }
            let (_, withheld) = try withheldForm(of: message, json: json)
            if withheld != json {
                try db.execute(sql: "UPDATE message SET json = ? WHERE chatId = ? AND messageId = ?",
                               arguments: [withheld, chatId, messageId])
            }
        }
    }

    /// Writes `message`, whose JSON is `json`, over any stored copy of it, in its stored form (`storedForm`).
    private static func write(_ message: ChatMessage, json: String, in db: Database) throws {
        let (kept, keptJSON) = try storedForm(of: message, json: json, in: db)
        try db.execute(
            sql: "INSERT OR REPLACE INTO message (chatId, messageId, seq, at, json) VALUES (?, ?, ?, ?, ?)",
            arguments: [kept.chatId, kept.messageId, kept.seq, kept.at.millis, keptJSON])
    }

    /// `message` as the store keeps it, with its JSON: withheld, its `text` and `ask` blanked, when the store holds its chat
    /// as a Positron item, whatever the message says of itself, as `write(_:in:)` keeps a Positron item (C1.6; M31, M44);
    /// else as it came, with `json`, encoded before the transaction (M38). The chat is read in the write's own transaction,
    /// so a page that brings the chat and its message withholds both. Only a Positron chat's message hera served whole, which
    /// `_served` never does, is encoded here, inside the transaction.
    private static func storedForm(
        of message: ChatMessage, json: String, in db: Database
    ) throws -> (message: ChatMessage, json: String) {
        let sql = "SELECT positron FROM item WHERE id = ?"
        guard try Bool.fetchOne(db, sql: sql, arguments: [message.chatId]) == true else { return (message, json) }
        return try withheldForm(of: message, json: json)
    }

    /// `message`, whose JSON is `json`, withheld, its `text` and `ask` blanked, with its JSON.
    private static func withheldForm(of message: ChatMessage, json: String) throws -> (message: ChatMessage, json: String) {
        if message.withheld && message.text == nil && message.ask == nil { return (message, json) }
        var withheld = message
        withheld.text = nil
        withheld.ask = nil
        withheld.withheld = true
        return (withheld, try StoredJSON.text(withheld))
    }

    private static func meta<T: Decodable>(_ key: MetaKey, as type: T.Type, in db: Database) throws -> T? {
        let sql = "SELECT value FROM meta WHERE key = ?"
        guard let value = try String.fetchOne(db, sql: sql, arguments: [key.rawValue]) else { return nil }
        return try StoredJSON.value(type, from: value)
    }

    private static func setMeta<T: Encodable>(_ key: MetaKey, _ value: T?, in db: Database) throws {
        if let value {
            try db.execute(
                sql: "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", arguments: [key.rawValue, StoredJSON.text(value)])
        } else {
            try db.execute(sql: "DELETE FROM meta WHERE key = ?", arguments: [key.rawValue])
        }
    }
}

/// How the store keeps a value in a text column: as its `WireCoding` JSON, which keeps every string as it arrived (C0.4).
enum StoredJSON {
    static func text(_ value: some Encodable) throws -> String {
        String(decoding: try WireCoding.encoder.encode(value), as: UTF8.self)
    }

    static func value<T: Decodable>(_ type: T.Type, from text: String) throws -> T {
        try WireCoding.decoder.decode(type, from: Data(text.utf8))
    }
}
