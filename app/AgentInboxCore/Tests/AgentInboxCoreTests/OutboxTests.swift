import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

struct NoProtection: FileProtector { func protect(directory: URL) throws {} }

@Suite struct OutboxTests {
    let now = WireTime(string: "2026-11-07T22:20:05.000Z")!
    func item(_ id: String) -> Item { Fixtures.streamBasicItems().first { $0.id == id }! }
    func ago(_ s: Int64) -> WireTime { WireTime(millis: now.millis - s * 1000) }

    @Test func refusesWhatItMustNotHold() throws {
        let o = Outbox(store: try .inMemory())
        #expect(throws: OutboxRefusal.riskyOrProtected) { try o.enqueueAnswer(item: item("qna:4a5b6c7d8e9f"), key: "1", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: now, holdMs: 3000) }
        #expect(throws: OutboxRefusal.positron) { try o.enqueueAnswer(item: item("qna:7d0e4b1c9a2f"), key: "1", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: now, holdMs: 3000) }
        var chat = item("chat:48d63b54-1793914207"); chat.positron = true
        #expect(throws: OutboxRefusal.positron) { try o.enqueueMessage(chat: chat, messageId: Ids.newUUID(), text: "hi", givenAt: now, holdMs: 3000) }
    }
    @Test func tenMinuteWindow() throws {
        let o = Outbox(store: try .inMemory())
        try o.enqueueAnswer(item: item("qna:2b3b5c56de32"), key: "1", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: ago(599), holdMs: 3000)
        try o.enqueueAnswer(item: item("stq:ingest-steward:ingest-2"), key: "A", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: ago(600), holdMs: 3000)
        try o.enqueueMessage(chat: item("chat:48d63b54-1793914207"), messageId: Ids.newUUID(), text: "hi", givenAt: ago(601), holdMs: 3000)
        #expect(try o.due(now: now).map(\.target) == ["qna:2b3b5c56de32"])
        #expect(try o.review(now: now).map(\.target) == ["stq:ingest-steward:ingest-2"] && o.notSentCounts(now: now) == [.blocking: 1])
        #expect(try o.expiredMessages(now: now).map(\.text) == ["hi"])
        try o.empty(); #expect(try o.all().isEmpty)
    }
    /// Ruling on Task 22's `due` and the clock (Task 25b): the window runs 600 s either side of now, so an answer dated far
    /// ahead, by a clock set back since the tap, waits for review instead of going by itself.
    @Test func theWindowRunsBothWaysFromNow() throws {
        let o = Outbox(store: try .inMemory())
        func ahead(_ s: Int64) -> WireTime { WireTime(millis: now.millis + s * 1000) }
        try o.enqueueAnswer(item: item("qna:2b3b5c56de32"), key: "1", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: ahead(601), holdMs: 3000)
        try o.enqueueAnswer(item: item("stq:ingest-steward:ingest-2"), key: "A", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: ahead(599), holdMs: 3000)
        try o.enqueueAnswer(item: item("qna:c1c2c3c4c5c6"), key: "1", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: ago(599), holdMs: 3000)
        #expect(try o.review(now: now).map(\.target) == ["qna:2b3b5c56de32"])
        #expect(try o.due(now: now).map(\.target) == ["qna:c1c2c3c4c5c6", "stq:ingest-steward:ingest-2"])
    }
    @Test func outboxSurvivesReopen() throws {
        let dir = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        // Ruling on the brief tests' hygiene (Task 25b): the directory goes when the test ends, and the entry is taken through
        // #require, so an outbox that comes back empty fails here instead of trapping on an index.
        defer { try? FileManager.default.removeItem(at: dir) }
        do {
            try Outbox(store: .open(at: dir, protector: NoProtection())).enqueueAnswer(item: item("qna:2b3b5c56de32"), key: "1", condition: nil,
                path: .screen, answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: ago(60), holdMs: 3000)
        }
        let all = try Outbox(store: .open(at: dir, protector: NoProtection())).all()
        let first = try #require(all.first)
        #expect(all.count == 1 && first.id == "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10" && first.givenAt == ago(60))
        #expect(first.displayDigest == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a")
    }
}
