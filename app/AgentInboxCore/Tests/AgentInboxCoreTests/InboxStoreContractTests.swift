import Foundation
import SQLite3
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What `InboxStoreTests` leaves open about the store (§12.6, §13.7, C1.6, rulings S1120-12 and M24): the schema as `v1`
/// makes it; the protection the database's files get; that a page is written in one transaction and keeps what it does not
/// carry; that the Positron guard holds on every write and no file holds the text; the stream's and the history's rows;
/// the context, the messages, the holds, the meta, the marks, the alarms and the journal; every retention rule at its
/// boundaries; and what a resync and a wipe keep.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
/// What that API does not show, the schema, a row's columns and the time log's rows, it reads from the database file through
/// SQLite's own C API, apart from GRDB.
@Suite struct InboxStoreContractTests {
    let day: Int64 = 86_400_000
    let now = WireTime(string: "2026-11-07T22:20:05.000Z")!

    // MARK: Helpers

    /// The poll fixture as the item `id`, in the stream, with a tag of its own.
    func poll(_ id: String) throws -> Item {
        var item = try WireCoding.decoder.decode(Item.self, from: Fixtures.data("c17-poll"))
        item.id = id
        item.tag = String(id.suffix(16))
        return item
    }

    /// The poll fixture as the item `id`, out of the stream since `at`.
    func left(_ id: String, at: WireTime) throws -> Item {
        var item = try poll(id)
        item.stream = nil
        item.state = .markedRead
        item.reason = Reason(code: "marked_read", text: "Marked read", at: at)
        return item
    }

    /// `days` days and `millis` milliseconds before `now`.
    func ago(_ days: Int64, plus millis: Int64 = 0) -> WireTime {
        WireTime(millis: now.millis - days * day - millis)
    }

    func message(_ chatId: String, _ messageId: String, at: WireTime, seq: Int = 1, text: String = "Which constraints matter?")
        -> ChatMessage
    {
        ChatMessage(chatId: chatId, messageId: messageId, seq: seq, rev: 1, from: .agent, via: nil, deviceId: nil, at: at, text: text,
                    format: .markdown, ask: "Which?", binding: "disc-1", divider: nil, afterOtherInput: false, delivery: nil,
                    withheld: false)
    }

    func hold(_ holdId: String, dueAt: WireTime) -> Hold {
        Hold(holdId: holdId, deviceId: "7c1e2b9a40d3", op: .answer, target: "qna:2b3b5c56de32", targets: nil, state: .held, dueAt: dueAt,
             reason: nil)
    }

    func alarm(_ id: String, raisedAt: WireTime, acknowledgedAt: WireTime? = nil) -> DeviceAlarm {
        DeviceAlarm(id: id, kind: .chainBroken, text: "The audit chain broke at record 9.", raisedAt: raisedAt,
                    acknowledgedAt: acknowledgedAt)
    }

    func page(items: [Item] = [], messages: [ChatMessage] = [], holds: [Hold] = [], next: Int = 0) -> SyncBatch {
        SyncBatch(items: items, messages: messages, holds: holds, roster: nil, next: next, counts: nil, health: nil, audit: nil)
    }

    /// Protects nothing: the tests that open a store on disk and do not look at its protection.
    struct Unprotected: FileProtector {
        func protect(directory: URL) throws {}
    }

    struct ProtectionRefused: Error, Equatable {}

    /// Refuses to protect anything.
    struct RefusingProtector: FileProtector {
        func protect(directory: URL) throws { throw ProtectionRefused() }
    }

    /// A store in a new directory under the temporary directory, with the path of its database file. The caller removes
    /// `directory`.
    func onDisk(_ protector: any FileProtector = Unprotected()) throws -> (store: InboxStore, path: String, directory: URL) {
        let directory = FileManager.default.temporaryDirectory.appending(path: "InboxStoreContractTests-\(UUID().uuidString)")
        let store = try InboxStore.open(at: directory, protector: protector)
        return (store, directory.appending(path: "inbox.sqlite").path(percentEncoded: false), directory)
    }

    struct SQLiteFailure: Error, CustomStringConvertible {
        let description: String
    }

    /// Runs `statement` on the database file at `path` through SQLite's C API, on a connection of its own, and returns each
    /// row's columns as text, `nil` for NULL.
    static func sql(_ path: String, _ statement: String) throws -> [[String?]] {
        var db: OpaquePointer?
        defer { sqlite3_close(db) }
        guard sqlite3_open_v2(path, &db, SQLITE_OPEN_READWRITE, nil) == SQLITE_OK else {
            throw SQLiteFailure(description: "open \(path): \(String(cString: sqlite3_errmsg(db)))")
        }
        var prepared: OpaquePointer?
        defer { sqlite3_finalize(prepared) }
        guard sqlite3_prepare_v2(db, statement, -1, &prepared, nil) == SQLITE_OK else {
            throw SQLiteFailure(description: "prepare \(statement): \(String(cString: sqlite3_errmsg(db)))")
        }
        var rows: [[String?]] = []
        while true {
            let step = sqlite3_step(prepared)
            if step == SQLITE_DONE { return rows }
            guard step == SQLITE_ROW else {
                throw SQLiteFailure(description: "step \(statement): \(String(cString: sqlite3_errmsg(db)))")
            }
            rows.append((0..<sqlite3_column_count(prepared)).map { column in
                sqlite3_column_text(prepared, column).map { String(cString: $0) }
            })
        }
    }

    // MARK: The schema

    /// `v1` makes the nine tables with the brief's columns, keys and defaults, the three indexes on `item`, and nothing else.
    @Test func theSchemaIsV1() throws {
        let (_, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        func columns(_ table: String) throws -> [String] {
            try Self.sql(path, "PRAGMA table_info(\(table))").map { row in
                "\(row[1]!) \(row[2]!) \(row[3]!) \(row[4] ?? "-") \(row[5]!)"
            }
        }
        #expect(try columns("item") == [
            "id TEXT 0 - 1", "seq INTEGER 1 - 0", "rev INTEGER 1 - 0", "json TEXT 1 - 0", "stream TEXT 0 - 0",
            "since INTEGER 1 - 0", "leftAt INTEGER 0 - 0", "tag TEXT 1 - 0", "host TEXT 1 - 0", "positron INTEGER 1 - 0",
            "context TEXT 0 - 0", "contextFormat TEXT 0 - 0", "contextRev INTEGER 0 - 0", "pruned INTEGER 1 0 0",
        ])
        #expect(try columns("message") == [
            "chatId TEXT 1 - 1", "messageId TEXT 1 - 2", "seq INTEGER 1 - 0", "at INTEGER 1 - 0", "json TEXT 1 - 0",
        ])
        #expect(try columns("hold") == ["holdId TEXT 0 - 1", "dueAt INTEGER 1 - 0", "json TEXT 1 - 0"])
        #expect(try columns("outbox") == [
            "id TEXT 0 - 1", "kind TEXT 1 - 0", "givenAt INTEGER 1 - 0", "state TEXT 1 - 0", "json TEXT 1 - 0",
        ])
        #expect(try columns("localMark") == ["id TEXT 0 - 1", "opened INTEGER 1 0 0", "lastReadSeq INTEGER 0 - 0", "draft TEXT 0 - 0"])
        #expect(try columns("journal") == ["id TEXT 0 - 1", "kind TEXT 1 - 0", "signedAt INTEGER 1 - 0"])
        #expect(try columns("timing") == ["rowid INTEGER 0 - 1", "itemId TEXT 1 - 0", "openedAt INTEGER 1 - 0", "json TEXT 1 - 0"])
        #expect(try columns("alarm") == [
            "id TEXT 0 - 1", "kind TEXT 1 - 0", "raisedAt INTEGER 1 - 0", "acknowledgedAt INTEGER 0 - 0", "json TEXT 1 - 0",
        ])
        #expect(try columns("meta") == ["key TEXT 0 - 1", "value TEXT 1 - 0"])

        let indexes = try Self.sql(path, "SELECT name FROM pragma_index_list('item') WHERE origin = 'c'").map { $0[0]! }
        let indexed = try Set(indexes.map { index in
            try Self.sql(path, "SELECT name FROM pragma_index_info('\(index)') ORDER BY seqno").map { $0[0]! }.joined(separator: ",")
        })
        #expect(indexed == ["stream,since", "tag", "leftAt"])
        #expect(try Self.sql(path, "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL") == [["3"]])
        let timing = try Self.sql(path, "SELECT sql FROM sqlite_master WHERE name = 'timing'").first?.first ?? nil
        #expect(timing?.contains("AUTOINCREMENT") == true)
        let tables = try Self.sql(path, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map { $0[0]! }
        #expect(tables == [
            "alarm", "grdb_migrations", "hold", "item", "journal", "localMark", "message", "meta", "outbox", "sqlite_sequence",
            "timing",
        ])
        #expect(try Self.sql(path, "SELECT identifier FROM grdb_migrations") == [["v1"]])
    }

    /// Times are integer milliseconds; items, messages, holds, alarms and meta values are kept as `WireCoding` JSON; and the
    /// lookup columns copy the item.
    @Test func rowsKeepMillisecondsAndWireCodingJSON() throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        let item = try left("qna:aaaaaaaaaaaa", at: ago(1))
        try store.apply(SyncBatch(items: [item, try poll("qna:bbbbbbbbbbbb")], messages: [message("chat:c", "m-1", at: ago(2), seq: 4)],
                                  holds: [hold("h-1", dueAt: ago(3))], roster: nil, next: 12, counts: nil, health: nil, audit: nil))
        try store.raise(alarm("chain:9", raisedAt: ago(4)))
        try store.record("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .resend, at: ago(5))

        let row = try Self.sql(path, """
            SELECT typeof(since), since, leftAt, stream, tag, host, positron, seq, rev, pruned FROM item WHERE id = 'qna:aaaaaaaaaaaa'
            """)
        #expect(row == [["integer", "\(item.since.millis)", "\(ago(1).millis)", nil, "qna:aaaaaaaaaaaa", "hera", "0", "1042", "1", "0"]])
        #expect(try Self.sql(path, "SELECT leftAt, stream FROM item WHERE id = 'qna:bbbbbbbbbbbb'") == [[nil, "blocking"]])
        let json = try #require(try Self.sql(path, "SELECT json FROM item WHERE id = 'qna:aaaaaaaaaaaa'").first?.first ?? nil)
        #expect(json.contains(#""display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a""#))
        #expect(!json.contains("displayDigest"))
        #expect(try Self.sql(path, "SELECT seq, at FROM message") == [["4", "\(ago(2).millis)"]])
        #expect(try Self.sql(path, "SELECT json LIKE '%\"chat_id\":\"chat:c\"%' FROM message") == [["1"]])
        #expect(try Self.sql(path, "SELECT dueAt, json LIKE '%\"hold_id\":\"h-1\"%' FROM hold") == [["\(ago(3).millis)", "1"]])
        #expect(try Self.sql(path, "SELECT kind, raisedAt, acknowledgedAt, json LIKE '%\"raised_at\"%' FROM alarm")
                == [["chainBroken", "\(ago(4).millis)", nil, "1"]])
        #expect(try Self.sql(path, "SELECT kind, signedAt FROM journal") == [["resend", "\(ago(5).millis)"]])
        #expect(try Self.sql(path, "SELECT value FROM meta WHERE key = 'cursor'") == [["12"]])
    }

    // MARK: Opening

    /// `CompleteFileProtector` gives the directory `.complete`, and the database and its write-ahead log, made after it,
    /// inherit it (§13.7). SQLite may give its shared-memory file a lesser class: on macOS 26 it is
    /// `.completeUntilFirstUserAuthentication`. That file is the write-ahead log's index and holds no row.
    ///
    /// The Simulator takes the protection and keeps no class, so there the test checks only that the store opens with it.
    @Test func theDatabaseFilesAreCompletelyProtected() throws {
        let parent = FileManager.default.temporaryDirectory.appending(path: "InboxStoreContractTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: parent) }
        let directory = parent.appending(path: "store")
        let store = try InboxStore.open(at: directory, protector: CompleteFileProtector())
        try store.upsert(items: [try poll("qna:2b3b5c56de32")])
        func protection(_ file: String) throws -> FileProtectionType? {
            let url = file.isEmpty ? directory : directory.appending(path: file)
            return try FileManager.default.attributesOfItem(atPath: url.path(percentEncoded: false))[.protectionKey] as? FileProtectionType
        }
        #expect(try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false)).sorted()
                == ["inbox.sqlite", "inbox.sqlite-shm", "inbox.sqlite-wal"])
        #if !targetEnvironment(simulator)
        #expect(try protection("") == .complete && protection("inbox.sqlite") == .complete && protection("inbox.sqlite-wal") == .complete)
        let index = try protection("inbox.sqlite-shm")
        #expect(index == .complete || index == .completeUntilFirstUserAuthentication)
        #endif
    }

    /// F17: the store's directory is excluded from backups, set before SQLite makes any file there, so that no iCloud or
    /// Finder backup carries the cache past §13.7's retention and the revocation wipe. The exclusion on the directory covers
    /// every file in it, the write-ahead log and its index included.
    @Test func theStoreIsExcludedFromBackups() throws {
        let parent = FileManager.default.temporaryDirectory.appending(path: "InboxStoreContractTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: parent) }
        let directory = parent.appending(path: "store")
        let store = try InboxStore.open(at: directory, protector: Unprotected())
        try store.upsert(items: [try poll("qna:2b3b5c56de32")])
        var fresh = directory
        fresh.removeAllCachedResourceValues()
        #expect(try fresh.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true)
        // The protector runs on a directory already excluded, before any file is made.
        let watched = parent.appending(path: "watched")
        let seen = ExclusionSeen()
        _ = try InboxStore.open(at: watched, protector: seen)
        #expect(seen.excluded == true && seen.files == [])
    }

    /// F18: retention cuts an item out of the stream for more than 7 days to its withheld form; a personal one keeps its
    /// session's title, as metadata the 30 days keep, so its history row names the session; a Positron one still reads
    /// `Positron item`.
    @Test func aPrunedPersonalItemKeepsItsTitleAndAPrunedPositronItemDoesNot() throws {
        let s = try InboxStore.inMemory()
        let personal = try left("qna:aaaaaaaaaaaa", at: ago(8))
        var positron = try left("qna:bbbbbbbbbbbb", at: ago(8))
        positron.positron = true
        try s.upsert(items: [personal, positron])
        try s.prune(now: now)
        let none = LocalState(sending: [], queued: [], notSent: [:], opened: [])
        let cut = try #require(try s.item(id: "qna:aaaaaaaaaaaa"))
        #expect(cut.withheld && cut.ask == nil && cut.asker.title == personal.asker.title && cut.asker.title != nil)
        #expect(RowPresentation.make(item: cut, local: none, now: now.date, timeZone: .gmt).title == personal.asker.title)
        let positronCut = try #require(try s.item(id: "qna:bbbbbbbbbbbb"))
        #expect(positronCut.asker.title == nil)
        #expect(RowPresentation.make(item: positronCut, local: none, now: now.date, timeZone: .gmt).title == "Positron item")
    }

    /// M10: a stored row that cannot be read, as one a later build wrote, is skipped and counted, in the items, the holds
    /// and the time log alike, so that the rest still reads; the next sync or resync replaces it. An item or message row that
    /// cannot be read goes, counted, once its chat's content is more than 7 days out of the stream, since retention cannot cut
    /// it to its withheld form (the re-review of slice A).
    @Test func aRowThatCannotBeReadIsSkippedAndCounted() throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        try store.apply(page(items: [try poll("qna:aaaaaaaaaaaa"), try poll("qna:bbbbbbbbbbbb")],
                             holds: [hold("h-1", dueAt: ago(1)), hold("h-2", dueAt: ago(2))]))
        let log = TimingLog(store: store, now: { [now] in now.date })
        try log.opened(try poll("qna:aaaaaaaaaaaa"))
        try log.closed("qna:aaaaaaaaaaaa", outcome: "left", key: nil, path: nil)
        try log.opened(try poll("qna:bbbbbbbbbbbb"))
        try log.closed("qna:bbbbbbbbbbbb", outcome: "left", key: nil, path: nil)
        #expect(store.unreadableRows == 0)
        _ = try Self.sql(path, "UPDATE item SET json = '{\"v\": 99}' WHERE id = 'qna:bbbbbbbbbbbb'")
        _ = try Self.sql(path, "UPDATE hold SET json = 'not json' WHERE holdId = 'h-1'")
        _ = try Self.sql(path, "UPDATE timing SET json = '[]' WHERE itemId = 'qna:aaaaaaaaaaaa'")
        #expect(try store.unreadItems().map(\.id) == ["qna:aaaaaaaaaaaa"] && store.unreadableRows == 1)
        #expect(try store.holds().map(\.holdId) == ["h-2"] && store.unreadableRows == 2)
        #expect(try log.records(since: ago(1)).map(\.itemId) == ["qna:bbbbbbbbbbbb"] && store.unreadableRows == 3)
        #expect(try store.item(id: "qna:bbbbbbbbbbbb") == nil && store.unreadableRows == 4)
        try log.corrected(itemId: "qna:aaaaaaaaaaaa")
        let old = "chat:cccccccc-1794000000"
        try store.apply(page(items: [try left(old, at: ago(8))],
                             messages: [message(old, "m-1", at: ago(9)), message(old, "m-2", at: ago(9), seq: 2)]))
        _ = try Self.sql(path, "UPDATE item SET json = '{\"v\": 99}' WHERE id = '\(old)'")
        _ = try Self.sql(path, "UPDATE message SET json = 'not json' WHERE messageId = 'm-1'")
        let before = store.unreadableRows
        try store.prune(now: now)
        #expect(store.unreadableRows == before + 2)
        #expect(try Self.sql(path, "SELECT id FROM item WHERE id = '\(old)'").isEmpty)
        #expect(try Self.sql(path, "SELECT messageId FROM message WHERE chatId = '\(old)'") == [["m-2"]])
        let cut = try #require(try store.messages(chatId: old).first)
        #expect(cut.withheld && cut.text == nil && cut.ask == nil)
        try store.prune(now: WireTime(millis: now.millis + 40 * day))
    }

    /// M29: a wipe leaves none of what it removed in the database file or its write-ahead log: deletes overwrite what they
    /// free (`secure_delete`), and after the wipe the log is checkpointed and truncated and the file vacuumed.
    @Test func aWipeLeavesNoneOfItsRowsOnDisk() throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        let secret = "zq-wipe-marker-7d0e4b1c"
        try store.apply(page(messages: (0..<40).map { message("chat:c", "m-\($0)", at: ago(1), seq: $0, text: "\(secret) \($0)") }))
        try store.setDraft(secret, chatId: "chat:c")
        func leftOnDisk() -> Bool {
            ["", "-wal"].contains { suffix in
                let data = (try? Data(contentsOf: URL(filePath: path + suffix))) ?? Data()
                return data.range(of: Data(secret.utf8)) != nil
            }
        }
        #expect(leftOnDisk())
        try store.wipe()
        #expect(!leftOnDisk())
        #expect(try store.messages(chatId: "chat:c").isEmpty && store.draft(chatId: "chat:c") == nil)
    }

    /// M30: a damaged store moved aside as `inbox.sqlite.{time}.broken`, with its log and shared memory, goes once it is 7
    /// days old, and every one of them goes at a revocation's wipe (`nil`); nothing else in the directory is touched.
    @Test func brokenStoresGoAfterSevenDaysOrAtOnce() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "InboxStoreContractTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let old = "inbox.sqlite.20261031T222005.000Z.broken", fresh = "inbox.sqlite.20261106T222005.000Z.broken"
        let names = [old, old + "-wal", old + "-shm", fresh, fresh + "-wal", "inbox.sqlite", "inbox.sqlite-wal", "other.broken"]
        for name in names {
            try Data("x".utf8).write(to: directory.appending(path: name))
        }
        func listed() throws -> [String] {
            try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false)).sorted()
        }
        try InboxStore.removeBrokenStores(in: directory, before: ago(7).date)
        #expect(try listed() == [fresh, fresh + "-wal", "inbox.sqlite", "inbox.sqlite-wal", "other.broken"].sorted())
        try InboxStore.removeBrokenStores(in: directory, before: nil)
        #expect(try listed() == ["inbox.sqlite", "inbox.sqlite-wal", "other.broken"])
    }

    /// A protection that cannot be set fails the open, and no database is created.
    @Test func aRefusedProtectionOpensNothing() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "InboxStoreContractTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        #expect(throws: ProtectionRefused.self) { try InboxStore.open(at: directory, protector: RefusingProtector()) }
        #expect(try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false)).isEmpty)
    }

    /// What one store wrote, the next one over the same directory reads.
    @Test func everythingOutlivesTheStoreThatWroteIt() throws {
        let (store, _, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        try store.apply(SyncBatch(items: [try poll("qna:2b3b5c56de32")], messages: [message("chat:c", "m-1", at: ago(1))],
                                  holds: [hold("h-1", dueAt: ago(1))], roster: nil, next: 9, counts: nil, health: nil, audit: nil))
        try store.saveContext("ctx", format: .pane, for: "qna:2b3b5c56de32", rev: 1)
        try store.markOpened("qna:2b3b5c56de32")
        try store.setDraft("half a thought", chatId: "chat:c")
        try store.raise(alarm("faceid", raisedAt: ago(1)))
        try store.record("x", kind: .message, at: ago(1))
        let reopened = try InboxStore.open(at: directory, protector: Unprotected())
        #expect(try reopened.item(id: "qna:2b3b5c56de32") == poll("qna:2b3b5c56de32") && reopened.cursor() == 9)
        #expect(try reopened.context(for: "qna:2b3b5c56de32")?.text == "ctx" && reopened.messages(chatId: "chat:c").count == 1)
        #expect(try reopened.holds().map(\.holdId) == ["h-1"] && reopened.openedIds() == ["qna:2b3b5c56de32"])
        #expect(try reopened.draft(chatId: "chat:c") == "half a thought" && reopened.alarms().map(\.id) == ["faceid"])
        #expect(try reopened.contains("x"))
    }

    // MARK: A sync's page

    /// `apply` writes what the page carries and keeps what it does not: a `nil` roster, counts, health or checkpoint leaves the
    /// stored one, and the cursor is always the page's `next`.
    @Test func aPageKeepsWhatItDoesNotCarry() throws {
        let s = try InboxStore.inMemory()
        let device = Device(deviceId: "7c1e2b9a40d3", name: "iPhone", platform: "ios", keyStorage: "secure-enclave", state: .active,
                            awaiting: [], pairedAt: ago(9), revokedAt: nil, approvedBy: "terminal",
                            sigKeySha256: String(repeating: "a", count: 64), rosterKeySha256: String(repeating: "b", count: 64),
                            build: BuildReport(commit: "dev", profileExpiresAt: nil))
        let counts = Counts(unread: 3, blocking: 1, rest: 2, badge: 1, check: 0, unreachable: ["Clio": 2])
        let health = Health(at: ago(0), gateway: GatewayInfo(env: "prod", commit: String(repeating: "c", count: 40), startedAt: nil),
                            scanner: nil, hosts: nil, sources: ["router_store": "ok"], writes: nil, routerCopy: nil, notifier: nil,
                            executors: ["router": 1], builds: nil, reconciliation: nil)
        let checkpoint = AuditCheckpoint(seq: 905, hash: String(repeating: "d", count: 64))
        try s.apply(SyncBatch(items: [], messages: [], holds: [], roster: [device], next: 20, counts: counts, health: health,
                              audit: checkpoint))
        try s.apply(SyncBatch(items: [], messages: [], holds: [], roster: nil, next: 7, counts: nil, health: nil, audit: nil))
        #expect(try s.cursor() == 7 && s.meta(.roster, as: [Device].self) == [device] && s.meta(.counts, as: Counts.self) == counts)
        #expect(try s.meta(.health, as: Health.self) == health && s.meta(.audit, as: AuditCheckpoint.self) == checkpoint)
        try s.apply(SyncBatch(items: [], messages: [], holds: [], roster: [], next: 8, counts: nil, health: nil, audit: nil))
        #expect(try s.meta(.roster, as: [Device].self) == [])
    }

    /// A page that fails part way writes nothing: its items, the cursor and the counts stay as they were.
    @Test func aPageIsOneTransaction() throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        let counts = Counts(unread: 1, blocking: 1, rest: 0, badge: 1, check: 0, unreachable: [:])
        try store.apply(SyncBatch(items: [], messages: [], holds: [], roster: nil, next: 5, counts: counts, health: nil, audit: nil))
        _ = try Self.sql(path, "CREATE TRIGGER refuse BEFORE INSERT ON hold BEGIN SELECT RAISE(ABORT, 'refused'); END")
        #expect(throws: (any Error).self) {
            try store.apply(SyncBatch(items: [try poll("qna:2b3b5c56de32")], messages: [], holds: [hold("h-1", dueAt: ago(0))],
                                      roster: nil, next: 9, counts: nil, health: nil, audit: nil))
        }
        #expect(try store.item(id: "qna:2b3b5c56de32") == nil && store.cursor() == 5 && store.meta(.counts, as: Counts.self) == counts)
        _ = try Self.sql(path, "DROP TRIGGER refuse")
        _ = try Self.sql(path, "CREATE TRIGGER refuse BEFORE INSERT ON meta BEGIN SELECT RAISE(ABORT, 'refused'); END")
        try store.upsert(items: [try poll("qna:aaaaaaaaaaaa")])
        #expect(throws: (any Error).self) { try store.replaceAll(open: [], history: [], head: 50) }
        #expect(try store.item(id: "qna:aaaaaaaaaaaa") != nil)
    }

    /// A newer snapshot replaces the item, its lookup columns and all, and keeps the context saved for it; a change to a
    /// message or a hold replaces it by its ids.
    @Test func aNewerSnapshotReplacesAndKeepsTheContext() throws {
        let s = try InboxStore.inMemory()
        try s.upsert(items: [try poll("qna:2b3b5c56de32")])
        try s.saveContext("ctx", format: .markdown, for: "qna:2b3b5c56de32", rev: 1)
        var newer = try left("qna:2b3b5c56de32", at: ago(1))
        newer.rev = 2
        newer.ask = "Only file (2)?"
        newer.tag = "0123456789abcdef"
        try s.apply(page(items: [newer]))
        #expect(try s.item(id: "qna:2b3b5c56de32") == newer && s.unreadItems().isEmpty && s.item(tag: "0123456789abcdef") == newer)
        #expect(try s.item(tag: "qna:2b3b5c56de32") == nil && s.historyItems(since: ago(2)) == [newer])
        let kept = try #require(try s.context(for: "qna:2b3b5c56de32"))
        #expect(kept.text == "ctx" && kept.format == .markdown && kept.rev == 1)

        var changed = message("chat:c", "m-1", at: ago(1), text: "first")
        try s.apply(page(messages: [changed], holds: [hold("h-1", dueAt: ago(1))]))
        changed.text = "second"
        var applied = hold("h-1", dueAt: ago(1))
        applied.state = .applied
        try s.apply(page(messages: [changed], holds: [applied]))
        #expect(try s.messages(chatId: "chat:c") == [changed] && s.holds() == [applied])
    }

    // MARK: The Positron guard (C1.6, §13.13)

    /// M31, M44: a message of a chat the store holds as Positron's is kept withheld, its text and ask blanked, however it
    /// arrives, in the same transaction as the chat when the page carries both; a personal chat's message is kept whole.
    @Test func aPositronChatsMessageIsKeptWithheld() throws {
        let s = try InboxStore.inMemory()
        var positron = try poll("chat:aaaaaaaa-1794000000")
        positron.positron = true
        try s.apply(page(items: [positron], messages: [message("chat:aaaaaaaa-1794000000", "m-1", at: ago(1))]))
        try s.apply(page(messages: [message("chat:aaaaaaaa-1794000000", "m-2", at: ago(1), seq: 2)]))
        try s.apply(page(messages: [message("chat:personal-1794000000", "m-3", at: ago(1))]))
        for kept in try s.messages(chatId: "chat:aaaaaaaa-1794000000") {
            #expect(kept.withheld && kept.text == nil && kept.ask == nil, "\(kept.messageId)")
        }
        #expect(try s.messages(chatId: "chat:aaaaaaaa-1794000000").count == 2)
        let personal = try #require(try s.messages(chatId: "chat:personal-1794000000").first)
        #expect(!personal.withheld && personal.text == "Which constraints matter?" && personal.ask == "Which?")
    }

    /// `apply` and `replaceAll` keep a Positron item in its withheld form as `upsert` does, and an item that becomes
    /// Positron's loses the context saved for it.
    @Test func everyWriteKeepsAPositronItemWithheld() throws {
        let s = try InboxStore.inMemory()
        var applied = try poll("qna:aaaaaaaaaaaa")
        applied.positron = true
        try s.apply(page(items: [applied]))
        var history = try left("qna:bbbbbbbbbbbb", at: ago(1))
        history.positron = true
        var open = try poll("qna:cccccccccccc")
        open.positron = true
        try s.replaceAll(open: [open], history: [history], head: 3)
        try s.upsert(items: [try poll("qna:dddddddddddd")])
        try s.saveContext("personal context", format: .markdown, for: "qna:dddddddddddd", rev: 1)
        var turned = try poll("qna:dddddddddddd")
        turned.positron = true
        try s.upsert(items: [turned])
        for (id, written) in [("qna:bbbbbbbbbbbb", history), ("qna:cccccccccccc", open), ("qna:dddddddddddd", turned)] {
            #expect(try s.item(id: id) == written.withheldForm(), "\(id)")
        }
        #expect(try s.item(id: "qna:aaaaaaaaaaaa") == nil, "replaceAll clears what apply wrote")
        #expect(try s.context(for: "qna:dddddddddddd") == nil)
        try s.saveContext("secret", format: .markdown, for: "qna:dddddddddddd", rev: 2)
        #expect(try s.context(for: "qna:dddddddddddd") == nil)

        try s.apply(page(items: [applied]))
        #expect(try s.item(id: "qna:aaaaaaaaaaaa") == applied.withheldForm())
    }

    /// No file of the database holds a Positron item's text, written through any call, nor a context saved for one; the
    /// same search finds a personal item's text, so it can see what it looks for.
    @Test func noFileHoldsPositronText() throws {
        let (store, _, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        func positron(_ id: String) throws -> Item {
            var item = try poll(id)
            item.positron = true
            item.context = "I compared the two migration files."
            return item
        }
        try store.upsert(items: [try positron("qna:aaaaaaaaaaaa")])
        try store.apply(page(items: [try positron("qna:bbbbbbbbbbbb")]))
        try store.replaceAll(open: [try positron("qna:cccccccccccc")], history: [try positron("qna:dddddddddddd")], head: 4)
        try store.saveContext("A secret context", format: .markdown, for: "qna:cccccccccccc", rev: 1)
        var personal = try poll("qna:eeeeeeeeeeee").withheldForm()
        personal.withheld = false
        personal.ask = "A personal ask"
        try store.upsert(items: [personal])
        try store.saveContext("A personal context", format: .markdown, for: "qna:eeeeeeeeeeee", rev: 1)
        var bytes = Data()
        for file in try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false)) {
            bytes += try Data(contentsOf: directory.appending(path: file))
        }
        for text in ["A personal ask", "A personal context"] {
            #expect(bytes.range(of: Data(text.utf8)) != nil, "\(text)")
        }
        for text in ["ares-pipeline", "Write the migration", "Rewrites the index", "I compared the two", "A secret context"] {
            #expect(bytes.range(of: Data(text.utf8)) == nil, "\(text)")
        }
    }

    // MARK: Reading items

    /// The unread stream is every item whose `stream` is set, a value this build does not list included, by `stream`, then
    /// oldest `since`, then id; the history is the items that left at `since` or later, newest first.
    @Test func theStreamAndTheHistory() throws {
        let s = try InboxStore.inMemory()
        func inRun(_ id: String, _ run: StreamRun, since: WireTime) throws -> Item {
            var item = try poll(id)
            item.stream = run
            item.since = since
            return item
        }
        let a = try inRun("qna:aaaaaaaaaaaa", .rest, since: ago(9)), b = try inRun("qna:bbbbbbbbbbbb", .blocking, since: ago(1))
        let c = try inRun("qna:cccccccccccc", .blocking, since: ago(2)), d = try inRun("qna:dddddddddddd", .blocking, since: ago(1))
        let e = try inRun("qna:eeeeeeeeeeee", "urgent", since: ago(3))
        let early = try left("qna:111111111111", at: ago(3)), middle = try left("qna:222222222222", at: ago(2))
        let late = try left("qna:333333333333", at: ago(1)), tie = try left("qna:000000000000", at: ago(1))
        try s.upsert(items: [a, b, c, d, e, early, middle, late, tie])
        #expect(try s.unreadItems() == [c, b, d, a, e])
        #expect(try s.historyItems(since: ago(2)) == [tie, late, middle])
        #expect(try s.historyItems(since: ago(2, plus: -1)) == [tie, late])
        #expect(try s.item(id: "qna:999999999999") == nil && s.item(tag: "9999999999999999") == nil)
    }

    // MARK: Contexts, messages, holds

    /// A context comes back with its format, or none, and the `rev` it was saved at, byte for byte; an item that is not
    /// stored keeps none.
    @Test func aContextKeepsItsFormatRevAndBytes() throws {
        let s = try InboxStore.inMemory()
        try s.upsert(items: [try poll("qna:aaaaaaaaaaaa"), try poll("qna:bbbbbbbbbbbb")])
        let text = "cafe\u{301} and caf\u{e9}  \r\n"
        try s.saveContext(text, format: nil, for: "qna:aaaaaaaaaaaa", rev: 3)
        try s.saveContext("$ make test", format: "terminal", for: "qna:bbbbbbbbbbbb", rev: 7)
        try s.saveContext("orphan", format: .plain, for: "qna:cccccccccccc", rev: 1)
        let a = try #require(try s.context(for: "qna:aaaaaaaaaaaa"))
        #expect(Array(a.text.unicodeScalars) == Array(text.unicodeScalars) && a.format == nil && a.rev == 3)
        let b = try #require(try s.context(for: "qna:bbbbbbbbbbbb"))
        #expect(b.format?.rawValue == "terminal" && b.format?.isKnown == false && b.rev == 7)
        #expect(try s.context(for: "qna:cccccccccccc") == nil && s.item(id: "qna:cccccccccccc") == nil)
    }

    /// Every string of an item and a message comes back scalar for scalar (C0.4).
    @Test func textComesBackAsItWent() throws {
        let s = try InboxStore.inMemory()
        var item = try poll("qna:aaaaaaaaaaaa")
        item.ask = " cafe\u{301}\u{200B} / \"x\"\t"
        item.asker.title = "caf\u{e9}-steward "
        item.options?[0].label = "\u{FEFF}A\u{301}"
        var chat = message("chat:c", "m-1", at: ago(1), text: "line 1\r\nline 2 \u{2028} e\u{301}")
        chat.ask = "e\u{301}?"
        try s.apply(page(items: [item], messages: [chat]))
        try s.setDraft(" e\u{301} draft\n", chatId: "chat:c")
        let back = try #require(try s.item(id: "qna:aaaaaaaaaaaa"))
        #expect(back.ask.map { Array($0.unicodeScalars) } == item.ask.map { Array($0.unicodeScalars) })
        #expect(back.asker.title.map { Array($0.unicodeScalars) } == item.asker.title.map { Array($0.unicodeScalars) })
        #expect(back.options?[0].label.map { Array($0.unicodeScalars) } == item.options?[0].label.map { Array($0.unicodeScalars) })
        let message = try #require(try s.messages(chatId: "chat:c").first)
        #expect(message.text.map { Array($0.unicodeScalars) } == chat.text.map { Array($0.unicodeScalars) })
        #expect(message.ask.map { Array($0.unicodeScalars) } == chat.ask.map { Array($0.unicodeScalars) })
        #expect(try s.draft(chatId: "chat:c").map { Array($0.unicodeScalars) } == Array(" e\u{301} draft\n".unicodeScalars))
    }

    /// A chat's messages run oldest `at` first, then by `seq`, whatever order they came in; another chat's are not among
    /// them. Holds run by `dueAt`.
    @Test func messagesAndHoldsInTheirOrder() throws {
        let s = try InboxStore.inMemory()
        let late = message("chat:c", "m-9", at: ago(1), seq: 1), second = message("chat:c", "m-5", at: ago(2), seq: 5)
        let first = message("chat:c", "m-3", at: ago(2), seq: 3), other = message("chat:d", "m-1", at: ago(3), seq: 1)
        try s.apply(page(messages: [late, second, other, first], holds: [hold("h-b", dueAt: ago(1)), hold("h-a", dueAt: ago(2))]))
        #expect(try s.messages(chatId: "chat:c") == [first, second, late] && s.messages(chatId: "chat:x").isEmpty)
        #expect(try s.holds().map(\.holdId) == ["h-a", "h-b"])
    }

    // MARK: Meta, marks, alarms, journal

    /// A meta value round-trips under its key; `nil` removes it; the keys are stored under their case names.
    @Test func metaValues() throws {
        let s = try InboxStore.inMemory()
        let pairing = Pairing(gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443),
                              wg: HostPort(host: "10.100.0.1", port: 7443), pin: String(repeating: "a", count: 64),
                              deviceId: "7c1e2b9a40d3", name: "iPhone", keysEnrolled: true)
        try s.setMeta(.pairing, pairing)
        try s.setMeta(.faceIDState, Data([1, 2]))
        try s.setMeta(.cursor, 41)
        #expect(try s.meta(.pairing, as: Pairing.self) == pairing && s.meta(.faceIDState, as: Data.self) == Data([1, 2]))
        try s.setMeta(.pairing, nil as Pairing?)
        try s.setMeta(.cursor, nil as Int?)
        #expect(try s.meta(.pairing, as: Pairing.self) == nil && s.cursor() == 0 && s.meta(.faceIDState, as: Data.self) == Data([1, 2]))
        #expect(try s.meta(.settings, as: Int.self) == nil)
        let keys: [MetaKey] = [.cursor, .counts, .health, .roster, .pairing, .audit, .settings, .knownDevices, .faceIDState,
                               .lastRefreshRequestAt, .lastSyncAt, .verifiedAuditAt]
        #expect(keys.map(\.rawValue) == ["cursor", "counts", "health", "roster", "pairing", "audit", "settings", "knownDevices",
                                         "faceIDState", "lastRefreshRequestAt", "lastSyncAt", "verifiedAuditAt"])
    }

    /// Each mark is kept per id, and setting one leaves the others.
    @Test func marksArePerIdAndIndependent() throws {
        let s = try InboxStore.inMemory()
        #expect(try s.openedIds().isEmpty && s.lastReadSeq(chatId: "chat:c") == nil && s.draft(chatId: "chat:c") == nil)
        try s.setDraft("draft", chatId: "chat:c")
        try s.setLastReadSeq(5, chatId: "chat:c")
        try s.markOpened("chat:c")
        try s.markOpened("qna:2b3b5c56de32")
        try s.markOpened("qna:2b3b5c56de32")
        #expect(try s.openedIds() == ["chat:c", "qna:2b3b5c56de32"] && s.draft(chatId: "chat:c") == "draft")
        #expect(try s.lastReadSeq(chatId: "chat:c") == 5 && s.lastReadSeq(chatId: "qna:2b3b5c56de32") == nil)
        try s.setLastReadSeq(3, chatId: "chat:c")
        try s.setDraft(nil, chatId: "chat:c")
        #expect(try s.lastReadSeq(chatId: "chat:c") == 3 && s.draft(chatId: "chat:c") == nil && s.openedIds().contains("chat:c"))
        try s.setDraft("", chatId: "chat:d")
        #expect(try s.draft(chatId: "chat:d") == "" && !s.openedIds().contains("chat:d"))
    }

    /// An alarm keeps its first raising, alarms run by when they were raised, and an acknowledgement is kept.
    @Test func alarmsKeepTheFirstAndTheirAcknowledgement() throws {
        let s = try InboxStore.inMemory()
        let first = alarm("chain:9", raisedAt: ago(1))
        try s.raise(first)
        try s.raise(DeviceAlarm(id: "chain:9", kind: .strangerAnswer, text: "again", raisedAt: ago(0), acknowledgedAt: nil))
        let earlier = alarm("unseen:0123456789ab", raisedAt: ago(2))
        try s.raise(earlier)
        #expect(try s.alarms() == [earlier, first])
        try s.acknowledge(alarmId: "chain:9", at: ago(0))
        try s.acknowledge(alarmId: "faceid", at: ago(0))
        var acknowledged = first
        acknowledged.acknowledgedAt = ago(0)
        #expect(try s.alarms() == [earlier, acknowledged])
        try s.raise(first)
        #expect(try s.alarms() == [earlier, acknowledged])
    }

    /// An id is another id in another case, and a repeat keeps the first row's kind and moves its time to the later of the two
    /// (ruling on Task 15b's I1, Task 20b): the prune counts from the latest signing, and an earlier time never moves it back.
    @Test func theJournalKeepsItsFirstKindAndItsLatestSigning() throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        try store.record("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .answer, at: ago(2))
        try store.record("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .resend, at: ago(1))
        #expect(try store.contains("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10") && !store.contains("0F8E5A52-3C1D-4B8E-9A77-5D2C8E1F6B10"))
        #expect(try !store.contains("0f8e5a52"))
        #expect(try Self.sql(path, "SELECT kind, signedAt FROM journal") == [["answer", "\(ago(1).millis)"]])
        // An earlier time leaves it; a time one millisecond later moves it.
        try store.record("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .message, at: ago(2))
        #expect(try Self.sql(path, "SELECT kind, signedAt FROM journal") == [["answer", "\(ago(1).millis)"]])
        try store.record("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .answer, at: WireTime(millis: ago(1).millis + 1))
        #expect(try Self.sql(path, "SELECT kind, signedAt FROM journal") == [["answer", "\(ago(1).millis + 1)"]])
    }

    // MARK: Retention (§13.7)

    /// Out of the stream, an item is whole up to 7 days, withheld past 7 (keeping a personal item's title, F18: these
    /// pinned `withheldForm()` before) and gone past 30; in the stream, it is whole
    /// however old its `since` or its `reason`.
    @Test func itemsAtTheirBoundaries() throws {
        let s = try InboxStore.inMemory()
        var inStream = try poll("qna:000000000000")
        inStream.since = ago(400)
        inStream.reason = Reason(code: "marked_read", text: "Marked read", at: ago(400))
        let atSeven = try left("qna:777777777777", at: ago(7)), pastSeven = try left("qna:888888888888", at: ago(7, plus: 1))
        let atThirty = try left("qna:303030303030", at: ago(30)), pastThirty = try left("qna:313131313131", at: ago(30, plus: 1))
        try s.upsert(items: [inStream, atSeven, pastSeven, atThirty, pastThirty])
        for id in ["qna:000000000000", "qna:777777777777", "qna:888888888888"] {
            try s.saveContext("ctx", format: .markdown, for: id, rev: 1)
        }
        try s.prune(now: now)
        #expect(try s.item(id: "qna:000000000000") == inStream && s.context(for: "qna:000000000000")?.text == "ctx")
        #expect(try s.item(id: "qna:777777777777") == atSeven && s.context(for: "qna:777777777777")?.text == "ctx")
        #expect(try s.item(id: "qna:888888888888") == pastSeven.prunedForm() && s.context(for: "qna:888888888888") == nil)
        #expect(try s.item(id: "qna:303030303030") == atThirty.prunedForm())
        #expect(try s.item(id: "qna:313131313131") == nil)
    }

    /// A pruned item takes no context and a second prune changes nothing; a new snapshot of it is kept whole until the
    /// next prune, and one back in the stream stays whole.
    @Test func aPrunedItemStaysPrunedUntilANewSnapshot() throws {
        let s = try InboxStore.inMemory()
        let old = try left("qna:888888888888", at: ago(8))
        try s.upsert(items: [old])
        try s.prune(now: now)
        try s.saveContext("too late", format: .markdown, for: "qna:888888888888", rev: 1)
        #expect(try s.context(for: "qna:888888888888") == nil)
        try s.prune(now: now)
        #expect(try s.item(id: "qna:888888888888") == old.prunedForm() && s.context(for: "qna:888888888888") == nil)
        try s.upsert(items: [old])
        try s.saveContext("fetched again", format: .markdown, for: "qna:888888888888", rev: 1)
        #expect(try s.item(id: "qna:888888888888") == old && s.context(for: "qna:888888888888")?.text == "fetched again")
        try s.prune(now: now)
        #expect(try s.item(id: "qna:888888888888") == old.prunedForm() && s.context(for: "qna:888888888888") == nil)
        let back = try poll("qna:888888888888")
        try s.upsert(items: [back])
        try s.prune(now: now)
        #expect(try s.item(id: "qna:888888888888") == back)
    }

    /// A message follows its chat's item, not its own age: whole while the item is in the stream or left 7 days ago or
    /// less, emptied past 7, gone past 30; with no item, it is whole until 30 days after its `at` and gone after.
    @Test func messagesFollowTheirItem() throws {
        let s = try InboxStore.inMemory()
        var open = try poll("chat:aaaaaaaa-1794000000")
        open.since = ago(400)
        try s.upsert(items: [open, try left("chat:bbbbbbbb-1794000000", at: ago(7)),
                             try left("chat:cccccccc-1794000000", at: ago(7, plus: 1)),
                             try left("chat:dddddddd-1794000000", at: ago(30, plus: 1))])
        let inStream = message("chat:aaaaaaaa-1794000000", "m-1", at: ago(400))
        let atSeven = message("chat:bbbbbbbb-1794000000", "m-1", at: ago(9))
        let pastSeven = message("chat:cccccccc-1794000000", "m-1", at: ago(0))
        let pastThirty = message("chat:dddddddd-1794000000", "m-1", at: ago(0))
        let orphanAtThirty = message("chat:eeeeeeee-1794000000", "m-1", at: ago(30))
        let orphanPastThirty = message("chat:eeeeeeee-1794000000", "m-2", at: ago(30, plus: 1))
        let orphanRecent = message("chat:ffffffff-1794000000", "m-1", at: ago(8))
        try s.apply(page(messages: [inStream, atSeven, pastSeven, pastThirty, orphanAtThirty, orphanPastThirty, orphanRecent]))
        try s.prune(now: now)
        #expect(try s.messages(chatId: "chat:aaaaaaaa-1794000000") == [inStream])
        #expect(try s.messages(chatId: "chat:bbbbbbbb-1794000000") == [atSeven])
        var emptied = pastSeven
        emptied.text = nil
        emptied.ask = nil
        emptied.withheld = true
        #expect(try s.messages(chatId: "chat:cccccccc-1794000000") == [emptied])
        #expect(try s.messages(chatId: "chat:dddddddd-1794000000").isEmpty)
        #expect(try s.messages(chatId: "chat:eeeeeeee-1794000000") == [orphanAtThirty])
        #expect(try s.messages(chatId: "chat:ffffffff-1794000000") == [orphanRecent])
        try s.prune(now: now)
        #expect(try s.messages(chatId: "chat:cccccccc-1794000000") == [emptied])
    }

    /// A mark goes with its item and loses only its draft past 7 days; a mark whose item is not stored goes.
    @Test func marksGoWithTheirItem() throws {
        let s = try InboxStore.inMemory()
        try s.upsert(items: [try poll("chat:aaaaaaaa-1794000000"), try left("chat:bbbbbbbb-1794000000", at: ago(7)),
                             try left("chat:cccccccc-1794000000", at: ago(7, plus: 1)),
                             try left("chat:dddddddd-1794000000", at: ago(30, plus: 1))])
        for id in ["chat:aaaaaaaa-1794000000", "chat:bbbbbbbb-1794000000", "chat:cccccccc-1794000000", "chat:dddddddd-1794000000",
                   "chat:eeeeeeee-1794000000"] {
            try s.markOpened(id)
            try s.setLastReadSeq(4, chatId: id)
            try s.setDraft("draft", chatId: id)
        }
        try s.prune(now: now)
        #expect(try s.openedIds() == ["chat:aaaaaaaa-1794000000", "chat:bbbbbbbb-1794000000", "chat:cccccccc-1794000000"])
        #expect(try s.draft(chatId: "chat:aaaaaaaa-1794000000") == "draft" && s.draft(chatId: "chat:bbbbbbbb-1794000000") == "draft")
        #expect(try s.draft(chatId: "chat:cccccccc-1794000000") == nil && s.lastReadSeq(chatId: "chat:cccccccc-1794000000") == 4)
        #expect(try s.lastReadSeq(chatId: "chat:dddddddd-1794000000") == nil && s.lastReadSeq(chatId: "chat:eeeeeeee-1794000000") == nil)
    }

    /// Holds go 30 days after `dueAt`, time-log rows 30 days after `openedAt`, and acknowledged alarms 30 days after their
    /// acknowledgement; an alarm that stands is kept however old.
    @Test func holdsTimingAndAlarmsGoAfterThirtyDays() throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        try store.apply(page(holds: [hold("h-at", dueAt: ago(30)), hold("h-past", dueAt: ago(30, plus: 1))]))
        for (item, openedAt) in [("at", ago(30)), ("past", ago(30, plus: 1))] {
            _ = try Self.sql(path, "INSERT INTO timing (itemId, openedAt, json) VALUES ('\(item)', \(openedAt.millis), '{}')")
        }
        try store.raise(alarm("standing", raisedAt: ago(400)))
        try store.raise(alarm("acknowledged-at", raisedAt: ago(400)))
        try store.raise(alarm("acknowledged-past", raisedAt: ago(1)))
        try store.raise(alarm("acknowledged-lately", raisedAt: ago(400)))
        try store.acknowledge(alarmId: "acknowledged-at", at: ago(30))
        try store.acknowledge(alarmId: "acknowledged-past", at: ago(30, plus: 1))
        try store.acknowledge(alarmId: "acknowledged-lately", at: ago(1))
        try store.prune(now: now)
        #expect(try store.holds().map(\.holdId) == ["h-at"])
        #expect(try Self.sql(path, "SELECT itemId FROM timing") == [["at"]])
        #expect(try Set(store.alarms().map(\.id)) == ["standing", "acknowledged-at", "acknowledged-lately"])
    }

    /// A journal row goes only when both hold: it is more than 30 days old, and it was signed before the floor, 600 s before
    /// the audit the last sync verified to its head (`verifiedAuditAt`).
    @Test func theJournalNeedsBothConditions() throws {
        /// The `verifiedAuditAt` whose floor is `floor`.
        func audit(floor: WireTime) -> WireTime { WireTime(millis: floor.millis + 600_000) }
        let s = try InboxStore.inMemory()
        try s.record("31 days", kind: .message, at: ago(31))
        try s.record("30 days and 1 ms", kind: .answer, at: ago(30, plus: 1))
        try s.record("30 days", kind: .answer, at: ago(30))
        try s.record("1 day", kind: .resend, at: ago(1))
        try s.setMeta(.verifiedAuditAt, audit(floor: ago(31, plus: 1)))
        try s.prune(now: now)
        #expect(try ["31 days", "30 days and 1 ms", "30 days", "1 day"].allSatisfy { try s.contains($0) }, "none is older than the floor")
        try s.setMeta(.verifiedAuditAt, audit(floor: ago(30, plus: 1)))
        try s.prune(now: now)
        #expect(try !s.contains("31 days") && s.contains("30 days and 1 ms"), "as old as the floor is not older")
        try s.setMeta(.verifiedAuditAt, audit(floor: now))
        try s.prune(now: now)
        #expect(try !s.contains("30 days and 1 ms") && s.contains("30 days") && s.contains("1 day"))
    }

    // MARK: A resync and a wipe

    /// A resync replaces the items, messages and holds and sets the cursor; the marks, the journal, the alarms and the
    /// other meta values, the checkpoint among them, stay.
    @Test func aResyncKeepsWhatIsTheDevicesOwn() throws {
        let s = try InboxStore.inMemory()
        let checkpoint = AuditCheckpoint(seq: 905, hash: String(repeating: "d", count: 64))
        try s.apply(SyncBatch(items: [try poll("qna:aaaaaaaaaaaa")], messages: [message("chat:c", "m-1", at: ago(1))],
                              holds: [hold("h-1", dueAt: ago(1))], roster: nil, next: 10, counts: nil, health: nil, audit: checkpoint))
        try s.markOpened("qna:bbbbbbbbbbbb")
        try s.record("x", kind: .answer, at: ago(1))
        try s.raise(alarm("faceid", raisedAt: ago(1)))
        let open = try poll("qna:bbbbbbbbbbbb"), history = try left("qna:cccccccccccc", at: ago(1))
        try s.replaceAll(open: [open], history: [history], head: 2000)
        #expect(try s.item(id: "qna:aaaaaaaaaaaa") == nil && s.unreadItems() == [open] && s.historyItems(since: ago(2)) == [history])
        #expect(try s.messages(chatId: "chat:c").isEmpty && s.holds().isEmpty && s.cursor() == 2000)
        #expect(try s.openedIds() == ["qna:bbbbbbbbbbbb"] && s.contains("x") && s.alarms().map(\.id) == ["faceid"])
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == checkpoint)
    }

    /// A wipe empties every table of the database, the outbox and the time log among them, and the store goes on working.
    @Test func aWipeEmptiesEveryTable() throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        try store.apply(SyncBatch(items: [try poll("qna:aaaaaaaaaaaa")], messages: [message("chat:c", "m-1", at: ago(1))],
                                  holds: [hold("h-1", dueAt: ago(1))], roster: [], next: 10, counts: nil, health: nil,
                                  audit: AuditCheckpoint(seq: 1, hash: String(repeating: "e", count: 64))))
        try store.markOpened("qna:aaaaaaaaaaaa")
        try store.record("x", kind: .answer, at: ago(1))
        try store.raise(alarm("faceid", raisedAt: ago(1)))
        _ = try Self.sql(path, "INSERT INTO outbox (id, kind, givenAt, state, json) VALUES ('a', 'answer', 1794090000000, 'queued', '{}')")
        _ = try Self.sql(path, "INSERT INTO timing (itemId, openedAt, json) VALUES ('qna:aaaaaaaaaaaa', 1794090000000, '{}')")
        let tables = try Self.sql(path, """
            SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('grdb_migrations', 'sqlite_sequence')
            """).map { $0[0]! }
        #expect(tables.count == 9)
        for table in tables {
            #expect(try Self.sql(path, "SELECT count(*) FROM \(table)") != [["0"]], "\(table) was filled")
        }
        try store.wipe()
        for table in tables {
            #expect(try Self.sql(path, "SELECT count(*) FROM \(table)") == [["0"]], "\(table)")
        }
        #expect(try Self.sql(path, "SELECT identifier FROM grdb_migrations") == [["v1"]])
        try store.upsert(items: [try poll("qna:aaaaaaaaaaaa")])
        #expect(try store.unreadItems().count == 1 && InboxStore.open(at: directory, protector: Unprotected()).unreadItems().count == 1)
    }

    /// S4: an item that turns Positron loses the draft the store kept for it, a sheet's or a chat composer's (C1.6), and a
    /// personal item keeps its own.
    @Test func aPositronSnapshotTakesItsItemsStoredDraft() throws {
        let store = try InboxStore.inMemory()
        let personal = try poll("qna:aaaaaaaaaaaa"), other = try poll("qna:bbbbbbbbbbbb")
        try store.apply(page(items: [personal, other]))
        try store.setDraft("Rename only", chatId: personal.id)
        try store.setDraft("Keep it", chatId: other.id)
        var positron = personal
        positron.positron = true
        try store.apply(page(items: [positron]))
        #expect(try store.draft(chatId: personal.id) == nil && store.draft(chatId: other.id) == "Keep it")
    }

    /// Slice F, F2(f): a chat that turns Positron drops its text as an item's does (C1.6): the messages the store kept of it
    /// while it was personal are withheld from then on, their text and ask blanked, in the transaction that writes the
    /// chat's Positron snapshot; another chat's stay whole, and a chat that turns back keeps what is stored.
    @Test func aChatThatTurnsPositronLosesItsStoredMessagesText() throws {
        let store = try InboxStore.inMemory()
        let chat = try poll("chat:aaaaaaaa-1794000000"), other = try poll("chat:bbbbbbbb-1794000000")
        try store.apply(page(items: [chat, other], messages: [
            message(chat.id, "m-1", at: ago(1)), message(chat.id, "m-2", at: ago(1), seq: 2),
            message(other.id, "m-3", at: ago(1), seq: 3),
        ]))
        #expect(try store.messages(chatId: chat.id).allSatisfy { $0.text != nil && !$0.withheld })
        var positron = chat
        positron.positron = true
        positron.rev += 1
        try store.apply(page(items: [positron]))
        let kept = try store.messages(chatId: chat.id)
        #expect(kept.count == 2 && kept.allSatisfy { $0.withheld && $0.text == nil && $0.ask == nil })
        #expect(try store.messages(chatId: other.id).allSatisfy { $0.text == "Which constraints matter?" && !$0.withheld })
        var back = chat
        back.rev += 2
        try store.upsert(items: [back])
        #expect(try store.messages(chatId: chat.id).allSatisfy { $0.withheld && $0.text == nil })
        #expect(try store.item(id: chat.id)?.positron == false)
    }

    /// Round FR, FR5: messages the store kept of a chat it held no row of lose their text when the chat's first stored
    /// snapshot is Positron's, as a personal chat's do when it turns: the store withholds whenever it did not hold the chat
    /// as Positron already. A personal chat's first snapshot leaves its messages whole.
    @Test func messagesKeptBeforeAChatsFirstPositronSnapshotLoseTheirText() throws {
        let store = try InboxStore.inMemory()
        let chat = try poll("chat:aaaaaaaa-1794000000"), other = try poll("chat:bbbbbbbb-1794000000")
        try store.apply(page(messages: [message(chat.id, "m-1", at: ago(1)), message(other.id, "m-2", at: ago(1), seq: 2)]))
        #expect(try store.messages(chatId: chat.id).map(\.text) == ["Which constraints matter?"], "kept with no item row")
        var positron = chat
        positron.positron = true
        try store.apply(page(items: [positron, other]))
        let kept = try store.messages(chatId: chat.id)
        #expect(kept.count == 1 && kept.allSatisfy { $0.withheld && $0.text == nil && $0.ask == nil })
        #expect(try store.messages(chatId: other.id).allSatisfy { $0.text == "Which constraints matter?" && !$0.withheld })
    }

    /// Round FR, FR1 (C1.6, C3.4): the write of a chat's first Positron snapshot takes the messages queued for that chat
    /// out of the outbox, in its own transaction, so that a page that fails removes none; another chat's message and an
    /// answer wait on, and a later snapshot of either chat removes nothing more.
    @Test func aChatsFirstPositronSnapshotTakesItsQueuedMessagesOutOfTheOutbox() throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        let outbox = Outbox(store: store)
        let chat = try poll("chat:aaaaaaaa-1794000000"), other = try poll("chat:bbbbbbbb-1794000000")
        let question = try poll("qna:aaaaaaaaaaaa")
        try store.apply(page(items: [chat, other, question]))
        func queue(_ id: String, _ text: String, to chat: Item, ago millis: Int64) throws {
            try outbox.enqueueMessage(chat: chat, messageId: id, text: text, givenAt: ago(0, plus: millis), holdMs: 3000)
        }
        try queue("m-1", "Append speed most.", to: chat, ago: 4000)
        try queue("m-2", "Keep it greppable.", to: other, ago: 3000)
        try queue("m-3", "Size least.", to: chat, ago: 2000)
        try outbox.enqueueAnswer(
            item: question, key: "1", condition: nil, path: .screen, answerId: "a-1", givenAt: ago(0, plus: 1000), holdMs: 3000)
        var positron = chat
        positron.positron = true
        positron.rev += 1
        _ = try Self.sql(path, "CREATE TRIGGER refuse BEFORE INSERT ON hold BEGIN SELECT RAISE(ABORT, 'refused'); END")
        #expect(throws: (any Error).self) { try store.apply(page(items: [positron], holds: [hold("h-1", dueAt: ago(0))])) }
        #expect(try outbox.all().map(\.id) == ["m-1", "m-2", "m-3", "a-1"] && store.item(id: chat.id)?.positron == false)
        _ = try Self.sql(path, "DROP TRIGGER refuse")
        try store.apply(page(items: [positron]))
        #expect(try outbox.all().map(\.id) == ["m-2", "a-1"])
        #expect(try Self.sql(path, "SELECT id FROM outbox ORDER BY givenAt").map { $0[0] } == ["m-2", "a-1"])
        // A chat the store holds as Positron already, and a personal chat, lose nothing at their next snapshot. The
        // outbox takes no message for the first, even from a snapshot that has not heard of the turn (FR7): the row is
        // one a build before that left, queued here for the other chat and made this chat's in the table itself.
        try queue("m-4", "And append speed.", to: other, ago: 500)
        #expect(throws: OutboxRefusal.positron) { try queue("m-5", "Kept by a model that had not heard.", to: chat, ago: 400) }
        try queue("m-5", "Kept by a model that had not heard.", to: other, ago: 400)
        _ = try Self.sql(path, "UPDATE outbox SET json = replace(json, '\(other.id)', '\(chat.id)') WHERE id = 'm-5'")
        #expect(try outbox.all().last?.target == chat.id)
        positron.rev += 1
        var next = other
        next.rev += 1
        try store.apply(page(items: [positron, next]))
        #expect(try outbox.all().map(\.id) == ["m-2", "a-1", "m-4", "m-5"])
        // A resync writes every item anew, a chat's first Positron snapshot among them.
        try store.replaceAll(open: [positron, next, question], history: [], head: 30)
        #expect(try outbox.all().map(\.id) == ["m-2", "a-1", "m-4"])
    }

    /// F14 (for F7's pairing to another gateway): the checkpoint and the journal go together, and nothing else does.
    @Test func resettingTheAuditTakesTheCheckpointAndTheJournalOnly() throws {
        let store = try InboxStore.inMemory()
        try store.apply(SyncBatch(items: [try poll("qna:aaaaaaaaaaaa")], messages: [], holds: [], roster: nil, next: 10, counts: nil,
                                  health: nil, audit: AuditCheckpoint(seq: 905, hash: String(repeating: "e", count: 64))))
        try store.record("x", kind: .answer, at: ago(1))
        try store.raise(alarm("chain:905", raisedAt: ago(1)))
        try store.resetAuditCheckpointAndJournal()
        #expect(try store.meta(.audit, as: AuditCheckpoint.self) == nil && !store.contains("x"))
        #expect(try store.cursor() == 10 && store.unreadItems().count == 1 && store.alarms().map(\.id) == ["chain:905"])
    }
}

/// A protector that notes whether the directory it is asked to protect is already excluded from backups, and what it holds.
private final class ExclusionSeen: FileProtector, @unchecked Sendable {
    var excluded: Bool?
    var files: [String]?

    func protect(directory: URL) throws {
        var url = directory
        url.removeAllCachedResourceValues()
        excluded = try url.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup
        files = try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false))
    }
}
