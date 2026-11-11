import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What `OutboxTests` leaves open about the outbox (§9.5, §12.6, §13.13, SEC-3, C1.6): every refusal and the order of the
/// checks, a Positron item's fetched copy, a second answer to one item, an id given twice, what an entry keeps of its item
/// and of John's text, the 600 s boundary for each read and each kind, the order the reads list entries in, the counts by
/// run, removing and emptying, and every field of both kinds through a store opened again on disk.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct OutboxContractTests {
    let now = WireTime(string: "2026-11-07T22:20:05.000Z")!

    // MARK: Helpers

    /// The item `id` of `stream-basic.json`, as a sync serves it, changed by `change`.
    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.streamBasicItems().first { $0.id == id }!
        change(&item)
        return item
    }

    /// The routine router card in the blocking run, `ares-pipeline`'s.
    var poll: Item { item("qna:2b3b5c56de32") }

    /// The chat in the rest run, `ingest-worker-3`'s.
    var chat: Item { item("chat:48d63b54-1793914207") }

    /// `millis` milliseconds before `now`.
    func ago(millis: Int64) -> WireTime {
        WireTime(millis: now.millis - millis)
    }

    /// Answers `item` with `key` at `givenAt`, under `id`, and returns the id.
    @discardableResult
    func answer(_ outbox: Outbox, _ item: Item, key: String = "1", id: String = Ids.newUUID(), at givenAt: WireTime) throws
        -> String
    {
        try outbox.enqueueAnswer(item: item, key: key, condition: nil, path: .screen, answerId: id, givenAt: givenAt, holdMs: 3000)
        return id
    }

    /// Sends `text` to `chat` at `givenAt`, under `id`, and returns the id.
    @discardableResult
    func message(_ outbox: Outbox, _ text: String = "hi", to chat: Item? = nil, id: String = Ids.newUUID(), at givenAt: WireTime)
        throws -> String
    {
        try outbox.enqueueMessage(chat: chat ?? self.chat, messageId: id, text: text, givenAt: givenAt, holdMs: 3000)
        return id
    }

    /// Protects nothing: the outbox's tests on disk do not look at the store's protection, which `InboxStoreContractTests`
    /// covers.
    struct Unprotected: FileProtector {
        func protect(directory: URL) throws {}
    }

    // MARK: Refusals

    /// The checks run in their order: a value this build does not know, then Positron, then the risk, then what the device
    /// holds. Most items below would fail a later check too, so only the order gives the refusal named. Nothing refused is
    /// kept.
    @Test func theChecksRunInTheirOrder() throws {
        let o = Outbox(store: try .inMemory())
        let refusals: [(Item, OutboxRefusal, Comment)] = [
            (item("qna:7d0e4b1c9a2f") { $0.kind = "survey" }, .cannotAnswer,
             "a kind this build does not know, before Positron, the protected level and the withheld text"),
            (poll.with { $0.risk.level = "severe" }, .cannotAnswer, "a risk level this build does not know, never read as routine"),
            (item("qna:7d0e4b1c9a2f"), .positron, "a Positron item, before its protected level and its withheld text"),
            (poll.with { $0.positron = true }, .positron, "a Positron item's fetched copy, whose digest the device can compute"),
            (item("qna:9f3c0d1e2a4b"), .riskyOrProtected, "a risky dialog, before its mark that it needs the pane"),
            (poll.with { $0.risk.level = .protected }, .riskyOrProtected, "a protected item"),
            (poll.with { $0.risk.level = .risky; $0.fingerprint = nil }, .riskyOrProtected, "a risky item, before its digest"),
            (poll.with { $0.marks.needsPane = "Needs the pane for now" }, .cannotAnswer, "an item that needs the pane"),
            (poll.withheldForm(), .cannotAnswer, "an item withheld that is not Positron's"),
            (poll.with { $0.fingerprint = nil }, .cannotAnswer, "a router card without its fingerprint"),
            (poll.with { $0.native.routerId = nil }, .cannotAnswer, "a router card without its row id"),
        ]
        for (item, refusal, comment) in refusals {
            #expect(throws: refusal, comment) { try answer(o, item, at: now) }
        }
        #expect(try o.all().isEmpty)
    }

    /// A Positron chat takes no message, as it arrives withheld or as its fetched copy, and nothing of either is kept (C1.6).
    @Test func aPositronChatTakesNoMessage() throws {
        let o = Outbox(store: try .inMemory())
        let fetched = chat.with { $0.positron = true }
        #expect(throws: OutboxRefusal.positron) { try message(o, "the asker's words", to: fetched, at: now) }
        #expect(throws: OutboxRefusal.positron) { try message(o, "the asker's words", to: fetched.withheldForm(), at: now) }
        #expect(try o.all().isEmpty)
    }

    /// One item takes one waiting answer. A second, under a new id or under the first's, is refused, however old the first
    /// is, and the first stays as it was; another item is taken; once the first is removed, the item takes a new answer. A
    /// chat takes any number of messages.
    @Test func anItemTakesOneWaitingAnswer() throws {
        let o = Outbox(store: try .inMemory())
        let first = try answer(o, poll, key: "1", at: ago(millis: 700_000))
        #expect(throws: OutboxRefusal.cannotAnswer) { try answer(o, poll, key: "2", at: now) }
        #expect(throws: OutboxRefusal.cannotAnswer) { try answer(o, poll, key: "1", id: first, at: now) }
        let kept = try #require(try o.all().first)
        #expect(try o.all().count == 1 && kept.id == first && kept.key == "1" && kept.givenAt == ago(millis: 700_000))

        try answer(o, item("stq:ingest-steward:ingest-2"), key: "A", at: now)
        try o.remove(id: first)
        let second = try answer(o, poll, key: "2", at: now)
        #expect(try o.all().filter { $0.target == poll.id }.map(\.id) == [second])

        try message(o, "one", at: now)
        try message(o, "two", at: now)
        #expect(try o.all().filter { $0.kind == .message }.compactMap(\.text).sorted() == ["one", "two"])
    }

    /// An id already in the outbox is an error, whichever item or chat the second entry names, and the entry under it keeps
    /// what it was given with.
    @Test func anIdIsKeptOnce() throws {
        let o = Outbox(store: try .inMemory())
        let answerId = try answer(o, poll, key: "1", at: ago(millis: 60_000))
        #expect(throws: (any Error).self) { try answer(o, item("stq:ingest-steward:ingest-2"), key: "A", id: answerId, at: now) }
        let messageId = try message(o, "first", at: ago(millis: 60_000))
        #expect(throws: (any Error).self) { try message(o, "second", id: messageId, at: now) }
        #expect(throws: (any Error).self) { try message(o, "third", id: answerId, at: now) }

        let entries = try o.all()
        #expect(entries.map(\.id).sorted() == [answerId, messageId].sorted())
        #expect(entries.allSatisfy { $0.givenAt == ago(millis: 60_000) })
        #expect(entries.first { $0.id == answerId }?.target == poll.id)
        #expect(entries.first { $0.id == messageId }?.text == "first")
    }

    // MARK: What an entry keeps

    /// An answer keeps its id, John's key, condition and path, the time and the hold as given, the item's id, title and run,
    /// and the digest the device computes from the item it shows, not the one the gateway sent with it (C5). A message keeps
    /// its text and nothing of an answer's.
    @Test func anEntryKeepsWhatItWasGiven() throws {
        let o = Outbox(store: try .inMemory())
        let steward = item("stq:ingest-steward:ingest-2") { $0.displayDigest = String(repeating: "0", count: 64) }
        let digest = try #require(DisplayDigest.compute(for: steward))
        #expect(digest == item("stq:ingest-steward:ingest-2").displayDigest)
        try o.enqueueAnswer(item: steward, key: "A", condition: "only on andoria-08", path: .keyboard,
                            answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: ago(millis: 5_000), holdMs: 6000)
        try o.enqueueMessage(chat: chat, messageId: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", text: "Keep it greppable.",
                             givenAt: ago(millis: 4_000), holdMs: 0)
        #expect(try o.all() == [
            OutboxEntry(id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: .answer, target: "stq:ingest-steward:ingest-2", key: "A",
                        condition: "only on andoria-08", path: .keyboard, displayDigest: digest, text: nil, title: "ingest-steward",
                        run: .blocking, givenAt: ago(millis: 5_000), holdMs: 6000),
            OutboxEntry(id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", kind: .message, target: "chat:48d63b54-1793914207", key: nil,
                        condition: nil, path: nil, displayDigest: nil, text: "Keep it greppable.", title: "ingest-worker-3", run: .rest,
                        givenAt: ago(millis: 4_000), holdMs: 0),
        ])
    }

    /// An item that gives no title is named by its id, and an item in no run keeps none.
    @Test func anEntryWithoutTitleOrRun() throws {
        let o = Outbox(store: try .inMemory())
        try answer(o, poll.with { $0.asker.title = nil; $0.stream = nil }, at: now)
        try message(o, to: chat.with { $0.asker.title = nil }, at: now)
        let entries = try o.all()
        #expect(entries.map(\.title).sorted() == ["chat:48d63b54-1793914207", "qna:2b3b5c56de32"])
        #expect(entries.filter { $0.kind == .answer }.map(\.run) == [nil])
    }

    /// John's text and condition come back byte for byte (C0.4): a decomposed and a precomposed é and the Ångström sign and
    /// Å, which compare equal as Swift strings, a CRLF, a tab, spaces at both ends, a character outside the Basic
    /// Multilingual Plane, quotes and a backslash.
    @Test func textIsKeptByteForByte() throws {
        let o = Outbox(store: try .inMemory())
        let text = " Cafe\u{301} caf\u{E9}\r\n\tline two \u{1D11E} \"quoted\" \\ end  "
        let condition = "only if \u{212B} or \u{C5} "
        try o.enqueueAnswer(item: item("stq:ingest-steward:ingest-2"), key: "A", condition: condition, path: .screen,
                            answerId: Ids.newUUID(), givenAt: now, holdMs: 3000)
        try message(o, text, at: now)
        let entries = try o.all()
        #expect(entries.compactMap(\.text).map { Array($0.utf8) } == [Array(text.utf8)])
        #expect(entries.compactMap(\.condition).map { Array($0.utf8) } == [Array(condition.utf8)])
    }

    // MARK: Reading at `now`

    /// An entry goes by itself while it is younger than 600 s, to the millisecond, and while it is dated no more than 600 s
    /// after `now`, by a clock set back since. At 600 s old, or more than 600 s ahead, an answer waits for review and a
    /// message goes back to its composer, and neither read lists the other kind. Reading removes nothing.
    ///
    /// Ruling on Task 22's `due` and the clock (Task 25b): `ahead`, `farAhead` and `farMessage` stand at the window's far
    /// edge, where one entry 30 s ahead stood for any entry given after `now`, and went by itself however far ahead it was.
    @Test func theWindowIsSixHundredSecondsToTheMillisecond() throws {
        let o = Outbox(store: try .inMemory())
        let young = try answer(o, poll, at: ago(millis: 599_999))
        let old = try answer(o, item("stq:ingest-steward:ingest-2"), key: "A", at: ago(millis: 600_000))
        let ahead = try answer(o, item("qna:c1c2c3c4c5c6"), at: WireTime(millis: now.millis + 600_000))
        let farAhead = try answer(o, item("page:0123456789abcdef0123456789abcdef"), at: WireTime(millis: now.millis + 600_001))
        let youngMessage = try message(o, "young", at: ago(millis: 599_999))
        let oldMessage = try message(o, "old", at: ago(millis: 600_000))
        let farMessage = try message(o, "far", at: WireTime(millis: now.millis + 600_001))

        #expect(Set(try o.due(now: now).map(\.id)) == [young, ahead, youngMessage])
        #expect(try o.review(now: now).map(\.id) == [old, farAhead])
        #expect(try o.expiredMessages(now: now).map(\.id) == [oldMessage, farMessage])

        let aMillisecondLater = WireTime(millis: now.millis + 1)
        #expect(Set(try o.due(now: aMillisecondLater).map(\.id)) == [ahead, farAhead, farMessage])
        #expect(Set(try o.review(now: aMillisecondLater).map(\.id)) == [young, old])
        #expect(Set(try o.expiredMessages(now: aMillisecondLater).map(\.id)) == [youngMessage, oldMessage])
        #expect(try o.notSentCounts(now: now) == [.blocking: 1, .rest: 1])
        #expect(try o.all().count == 7)
    }

    /// Every read lists its entries oldest `givenAt` first, then by id, whatever order they were given in. In each read
    /// below the ids run against the times, and two entries share a time.
    @Test func entriesComeOldestFirstThenById() throws {
        let o = Outbox(store: try .inMemory())
        func uuid(_ prefix: String) -> String { prefix + "000000-0000-4000-8000-000000000000" }
        // For review: an answer 700 s old, and two 900 s old.
        try answer(o, poll, id: uuid("a3"), at: ago(millis: 700_000))
        try answer(o, item("stq:ingest-steward:ingest-2"), key: "A", id: uuid("c3"), at: ago(millis: 900_000))
        try answer(o, item("qna:c1c2c3c4c5c6"), id: uuid("b3"), at: ago(millis: 900_000))
        // Back to the composer: two messages 700 s old, and one 900 s old.
        try message(o, id: uuid("b2"), at: ago(millis: 700_000))
        try message(o, id: uuid("c2"), at: ago(millis: 900_000))
        try message(o, id: uuid("a2"), at: ago(millis: 700_000))
        // Due: a message 5 s old, and a message and an answer 1 s old.
        try message(o, id: uuid("e1"), at: ago(millis: 5_000))
        try message(o, id: uuid("d1"), at: ago(millis: 1_000))
        try answer(o, item("stq:nix-steward:nix-4"), key: "A", id: uuid("f1"), at: ago(millis: 1_000))

        #expect(try o.review(now: now).map(\.id) == ["b3", "c3", "a3"].map(uuid))
        #expect(try o.expiredMessages(now: now).map(\.id) == ["c2", "a2", "b2"].map(uuid))
        #expect(try o.due(now: now).map(\.id) == ["e1", "d1", "f1"].map(uuid))
        #expect(try o.all().map(\.id) == ["b3", "c2", "c3", "a2", "a3", "b2", "e1", "d1", "f1"].map(uuid))
    }

    /// The counts are `review`'s answers by run: the blocking and the rest apart, nothing younger than 600 s, no message,
    /// and an answer to an item that was in no run under the rest, so that their sum is always `review`'s count.
    @Test func notSentCountsAreTheReviewByRun() throws {
        let o = Outbox(store: try .inMemory())
        let old = ago(millis: 900_000)
        try answer(o, poll, at: old)
        try answer(o, item("stq:ingest-steward:ingest-2"), key: "A", at: old)
        try answer(o, poll.with { $0.id = "qna:aaaaaaaaaaaa"; $0.stream = .rest }, at: old)
        try answer(o, poll.with { $0.id = "qna:bbbbbbbbbbbb"; $0.stream = nil }, at: old)
        try answer(o, item("qna:c1c2c3c4c5c6"), at: ago(millis: 30_000))
        try message(o, at: old)

        #expect(try o.notSentCounts(now: now) == [.blocking: 2, .rest: 2])
        #expect(try o.notSentCounts(now: now).values.reduce(0, +) == o.review(now: now).count)
        #expect(try o.notSentCounts(now: ago(millis: 600_000)) == [:])
        // Ruling on Task 22's `due` and the clock (Task 25b): 1,000 s before `now`, the answer given 970 s after that is
        // dated beyond the window and counts, where this read `[:]` before; those given 100 s after it are due.
        #expect(try o.notSentCounts(now: ago(millis: 1_000_000)) == [.blocking: 1])
    }

    // MARK: Leaving

    /// `remove` takes only the entry it names, of either kind, and an id not kept changes nothing. `empty` takes every entry,
    /// young and old, and the outbox takes new ones after.
    @Test func removeTakesOneAndEmptyTakesAll() throws {
        let o = Outbox(store: try .inMemory())
        let answerId = try answer(o, poll, at: now)
        let oldAnswer = try answer(o, item("stq:ingest-steward:ingest-2"), key: "A", at: ago(millis: 900_000))
        let messageId = try message(o, at: now)

        try o.remove(id: Ids.newUUID())
        #expect(try o.all().count == 3)
        try o.remove(id: messageId)
        #expect(Set(try o.all().map(\.id)) == [answerId, oldAnswer])
        try o.remove(id: answerId)
        #expect(try o.all().map(\.id) == [oldAnswer])

        try message(o, at: now)
        try o.empty()
        #expect(try o.all().isEmpty && o.due(now: now).isEmpty && o.review(now: now).isEmpty && o.notSentCounts(now: now).isEmpty)
        try answer(o, poll, at: now)
        #expect(try o.all().count == 1)
    }

    // MARK: On disk

    /// Every field of both kinds comes back from the store opened again, and each row is `queued`, with its kind and its
    /// time in the columns the store's schema gives them. Reopened, the reads list what they listed before.
    @Test func everyFieldSurvivesReopening() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "OutboxContractTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let written: [OutboxEntry]
        do {
            let o = Outbox(store: try .open(at: directory, protector: Unprotected()))
            try o.enqueueAnswer(item: item("stq:ingest-steward:ingest-2"), key: "B", condition: "only on andoria-08", path: .keyboard,
                                answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: ago(millis: 700_000), holdMs: 6000)
            try o.enqueueMessage(chat: chat, messageId: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", text: "Keep it greppable.",
                                 givenAt: ago(millis: 60_000), holdMs: 0)
            written = try o.all()
        }
        let reopened = Outbox(store: try .open(at: directory, protector: Unprotected()))
        #expect(try written.count == 2 && reopened.all() == written)
        #expect(try reopened.review(now: now).map(\.id) == ["0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"])
        #expect(try reopened.due(now: now).map(\.id) == ["4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"])

        // The rows as SQLite holds them, read apart from GRDB by the store's own contract suite's reader.
        let path = directory.appending(path: "inbox.sqlite").path(percentEncoded: false)
        #expect(try InboxStoreContractTests.sql(path, "SELECT id, kind, givenAt, state FROM outbox ORDER BY givenAt") == [
            ["0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "answer", "\(ago(millis: 700_000).millis)", "queued"],
            ["4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "message", "\(ago(millis: 60_000).millis)", "queued"],
        ])
    }

    /// M35: a message that goes back to its chat with no model of the chat open leaves the outbox and joins the chat's stored
    /// draft, before what the draft keeps, in one write; one that has left already moves nothing, and the draft stays.
    @Test func aMessageMovesToItsDraftInOneWrite() throws {
        let store = try InboxStore.inMemory(), o = Outbox(store: store)
        let id = try message(o, "Keep it greppable.", at: ago(millis: 700_000))
        try store.setDraft("and the tests", chatId: chat.id)
        #expect(try o.moveMessageToDraft(id: id))
        #expect(try o.all().isEmpty && store.draft(chatId: chat.id) == "Keep it greppable.\nand the tests")
        #expect(try !o.moveMessageToDraft(id: id))
        #expect(try store.draft(chatId: chat.id) == "Keep it greppable.\nand the tests")
        let second = try message(o, "Second.", to: item("chat:48d63b54-1793914207"), at: ago(millis: 700_000))
        try store.setDraft(nil, chatId: chat.id)
        #expect(try o.moveMessageToDraft(id: second) && store.draft(chatId: chat.id) == "Second.")
    }
}

extension Item {
    /// A copy of the item changed by `change`.
    fileprivate func with(_ change: (inout Item) -> Void) -> Item {
        var item = self
        change(&item)
        return item
    }
}
