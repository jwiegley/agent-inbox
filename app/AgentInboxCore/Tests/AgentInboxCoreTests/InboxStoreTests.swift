import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct InboxStoreTests {
    func item(_ name: String) throws -> Item { try WireCoding.decoder.decode(Item.self, from: Fixtures.data(name)) }
    let day: Int64 = 86_400_000
    let now = WireTime(string: "2026-11-07T22:20:05.000Z")!
    let counts = Counts(unread: 2, blocking: 2, rest: 0, badge: 1, check: 0, unreachable: [:])

    @Test func appliesAPage() throws {
        let s = try InboxStore.inMemory()
        try s.apply(SyncBatch(items: [try item("c17-poll"), try item("c17-positron")], messages: [], holds: [], roster: nil,
                              next: 1043, counts: counts, health: nil, audit: nil))
        #expect(try s.unreadItems().count == 2 && s.cursor() == 1043 && s.meta(.counts, as: Counts.self) == counts)
        #expect(try s.item(tag: "2805c8d5d9dfcc11")?.id == "qna:2b3b5c56de32")
    }
    @Test func positronTextIsNeverStored() throws {
        let s = try InboxStore.inMemory()
        var p = try item("c17-poll"); p.positron = true
        try s.upsert(items: [p])
        let back = try #require(try s.item(id: p.id))
        #expect(back.withheld && back.ask == nil && back.options == nil && back.asker.title == nil)
        try s.saveContext("secret", format: .markdown, for: p.id, rev: 1)
        #expect(try s.context(for: p.id) == nil)
    }
    @Test func retention() throws {
        let s = try InboxStore.inMemory()
        func left(_ id: String, daysAgo: Int64) throws -> Item {
            var i = try item("c17-poll"); i.id = id; i.tag = String(id.suffix(16)); i.stream = nil; i.state = .markedRead
            i.reason = Reason(code: "marked_read", text: "Marked read", at: WireTime(millis: now.millis - daysAgo * day)); return i
        }
        func message(_ chatId: String, daysAgo: Int64) -> ChatMessage {
            ChatMessage(chatId: chatId, messageId: "m-\(daysAgo)", seq: 1, rev: 1, from: .agent, via: nil, deviceId: nil,
                        at: WireTime(millis: now.millis - daysAgo * day), text: "Which constraints matter?", format: .plain, ask: "Which constraints matter?",
                        binding: nil, divider: nil, afterOtherInput: false, delivery: nil, withheld: false)
        }
        var old = try item("c17-poll"); old.id = "qna:aaaaaaaaaaaa"; old.tag = "aaaaaaaaaaaaaaaa"; old.since = WireTime(millis: now.millis - 40 * day)
        try s.upsert(items: [try left("qna:bbbbbbbbbbbb", daysAgo: 8), try left("qna:cccccccccccc", daysAgo: 31), old,
                             try left("chat:dddddddd-1794000000", daysAgo: 8)])
        try s.apply(SyncBatch(items: [], messages: [message("chat:dddddddd-1794000000", daysAgo: 8), message("chat:eeeeeeee-1794000000", daysAgo: 31)],
                              holds: [], roster: nil, next: 0, counts: nil, health: nil, audit: nil))
        try s.saveContext("ctx", format: .markdown, for: "qna:bbbbbbbbbbbb", rev: 1)
        try s.prune(now: now)
        let b = try #require(try s.item(id: "qna:bbbbbbbbbbbb"))
        #expect(try b.withheld && b.ask == nil && (try s.context(for: "qna:bbbbbbbbbbbb")) == nil)
        #expect(try s.item(id: "qna:cccccccccccc") == nil)
        #expect(try s.item(id: "qna:aaaaaaaaaaaa")?.ask == "Write the migration for file (2) only, or both?")
        #expect(try s.messages(chatId: "chat:dddddddd-1794000000").map(\.text) == [nil])
        #expect(try s.messages(chatId: "chat:eeeeeeee-1794000000").isEmpty)
    }
    @Test func journalKeepsTheFirstRowUntilALaterSync() throws {
        let s = try InboxStore.inMemory()
        try s.record("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .answer, at: WireTime(millis: now.millis - 31 * day))
        try s.record("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .answer, at: now)
        try s.prune(now: now)
        #expect(try s.contains("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"))
        // Ruling on Task 11's M24 finding (Task 15b): the floor is the verified audit's time less 600 s, never 'now' or lastSyncAt.
        // Ruling on Task 15b's I1 (Task 20b): the second record moved signedAt to `now`, so the row waits for a sync 31 days on.
        try s.setMeta(.verifiedAuditAt, now); try s.prune(now: now)
        #expect(try s.contains("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"))
        let later = WireTime(millis: now.millis + 31 * day)
        try s.setMeta(.verifiedAuditAt, later); try s.prune(now: later)
        #expect(try !s.contains("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"))
    }
    @Test func wipeLeavesNothing() throws {
        let s = try InboxStore.inMemory()
        try s.upsert(items: [try item("c17-poll")]); try s.setMeta(.cursor, 7); try s.record("x", kind: .answer, at: now)
        try s.wipe()
        #expect(try s.unreadItems().isEmpty && s.cursor() == 0 && !s.contains("x"))
    }
    @Test func reopensFromDiskAndProtectsFirst() throws {
        final class Recorder: FileProtector, @unchecked Sendable {
            var calls: [URL] = []; var databaseExisted: [Bool] = []
            func protect(directory: URL) throws {
                calls.append(directory)
                databaseExisted.append(FileManager.default.fileExists(atPath: directory.appending(path: "inbox.sqlite").path))
            }
        }
        let dir = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        let r = Recorder()
        do { try InboxStore.open(at: dir, protector: r).upsert(items: [try item("c17-poll")]) }
        #expect(try InboxStore.open(at: dir, protector: r).item(id: "qna:2b3b5c56de32") != nil)
        #expect(r.calls == [dir, dir] && r.databaseExisted == [false, true])
    }
}
