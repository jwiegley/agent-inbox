import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@MainActor @Suite struct AnswerFlowTests {
    let clock = TestClock()
    func item(_ id: String) -> Item { Fixtures.streamBasicItems().first { $0.id == id }! }
    func flow(_ t: any HTTPTransport, voiceOver: Bool = false, online: Bool = true) throws -> (AnswerFlow, Outbox) {
        let store = try InboxStore.inMemory(), outbox = Outbox(store: store), clock = self.clock
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { clock.now })
        let f = AnswerFlow(client: client, outbox: outbox, holdMs: { HoldPolicy.holdMs(seconds: 3, voiceOver: voiceOver) },
                           connection: { online ? .live(lastHeard: clock.now) : .offline(lastSynced: clock.now) },
                           now: { clock.now }, timeZone: TimeZone(identifier: "America/Los_Angeles")!)
        return (f, outbox)
    }
    func body(_ r: HTTPRequest) -> [String: Any] { (try? JSONSerialization.jsonObject(with: r.body) as? [String: Any]) ?? [:] }

    /// F18: the strip's `{title}` follows the row's rule: `Positron item` only for a withheld Positron item; a personal item
    /// retention cut keeps its session's title.
    @Test func theStripsTitleIsPositronItemOnlyForAWithheldPositronItem() {
        var cut = item("qna:2b3b5c56de32"); cut.withheld = true; cut.positron = false
        var positron = cut; positron.positron = true
        #expect(AnswerFlow.title(of: cut) == "ares-pipeline" && AnswerFlow.title(of: positron) == "Positron item")
    }
    @Test func holdPolicy() {
        #expect(HoldPolicy.holdMs(seconds: 3, voiceOver: false) == 3000 && HoldPolicy.holdMs(seconds: 3, voiceOver: true) == 6000)
        #expect(HoldPolicy.holdMs(seconds: 9, voiceOver: true) == 10_000 && HoldPolicy.holdMs(seconds: 0, voiceOver: false) == 0)
    }
    @Test func tapHoldsThenShowsTheOutcome() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now }); let (f, _) = try flow(fake)
        guard case .held = await f.answer(item("qna:2b3b5c56de32"), key: "1", condition: nil, path: .screen) else { Issue.record("held"); return }
        #expect(f.strip?.text == "Answered 1 · ares-pipeline · Undo" && f.strip?.undoable == true && f.sending == ["qna:2b3b5c56de32"])
        let b = body(fake.requests.last!)
        #expect(b["hold_ms"] as? Int == 3000 && b["path"] as? String == "screen" && b["outbox"] as? Bool == false)
        #expect(b["display_digest"] as? String == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a" && Ids.isUUID(b["answer_id"] as! String))
        var done = item("qna:2b3b5c56de32"); done.stream = nil; done.state = .answered
        done.answer = Answer(answerId: b["answer_id"] as? String, by: .app, deviceId: "7c1e2b9a40d3", via: nil, path: "screen", choice: "1", condition: nil, text: nil,
                             givenAt: WireTime(date: clock.now), holdId: nil, dueAt: nil, receipt: Receipt(state: .recorded, code: nil, text: "✓ Recorded", at: nil), decision: nil)
        clock.advance(3.1); f.tick(now: clock.now)
        #expect(f.strip == nil && f.sending == ["qna:2b3b5c56de32"])
        f.itemsChanged([done])
        #expect(f.strip?.text == "✓ Recorded" && f.strip?.tone == .success && f.sending.isEmpty)
        f.tick(now: clock.now + 2.1); #expect(f.strip == nil)
    }
    @Test func undoInsideTheHold() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now }); let (f, _) = try flow(fake)
        _ = await f.answer(item("qna:2b3b5c56de32"), key: "1", condition: nil, path: .screen)
        await f.undo()
        #expect(fake.requests.last?.method == "DELETE" && f.strip == nil && f.sending.isEmpty)
    }
    @Test func undoBeforeThe202() async throws {
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "answer", "target": "qna:2b3b5c56de32", "answer_id": null, "message_id": null, "replayed": false}"#)
        t.on("DELETE", "/v1/holds/6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", status: 200, json: #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "state": "cancelled", "op": "answer", "target": "qna:2b3b5c56de32"}"#)
        // Ruling on timing in tests (Task 25b): a gate holds the POST, so the Undo lands before its 202 however busy the
        // machine is, where a 50 ms sleep raced a 200 ms delay.
        let posted = t.gate("POST", "/v1/items/qna:2b3b5c56de32/answer")
        let (f, _) = try flow(t)
        let answering = Task { await f.answer(item("qna:2b3b5c56de32"), key: "1", condition: nil, path: .screen) }
        try await posted.arrived(); await f.undo(); posted.open(); _ = await answering.value
        #expect(t.sent.map(\.request.method) == ["POST", "DELETE"])
    }
    @Test func riskyNeverFromASwipe() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now }); let (f, _) = try flow(fake)
        #expect(await f.answer(item("qna:4a5b6c7d8e9f"), key: "1", condition: nil, path: .swipe) == .refused(line: "Risky: answer it on the item screen."))
        #expect(fake.requests.isEmpty)
    }
    @Test func alreadyAnsweredNamesTheWinner() async throws {
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 409, json: #"{"error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null}, "winner": {"by": "discord", "device_id": null, "via": null, "choice": "2", "at": "2026-11-07T22:19:58.000Z"}}"#)
        let (f, _) = try flow(t)
        #expect(await f.answer(item("qna:2b3b5c56de32"), key: "1", condition: nil, path: .screen) == .refused(line: "Already answered on Discord: 2."))
        #expect(f.strip?.text == "Already answered on Discord: 2." && f.sending.isEmpty)
    }
    @Test func lostAcceptanceReusesAnswerId() async throws {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, outbox) = try flow(t)
        #expect(await f.answer(item("qna:2b3b5c56de32"), key: "1", condition: nil, path: .screen) == .queued)
        #expect(try f.strip?.text == "Queued: sends when hera answers" && (outbox.all()).count == 1)
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "answer", "target": "qna:2b3b5c56de32", "answer_id": null, "message_id": null, "replayed": true}"#)
        await f.flush()
        let posts = t.sent.map(\.request).filter { $0.method == "POST" }.map(body)
        #expect(Set(posts.map { $0["answer_id"] as! String }).count == 1 && posts.last?["outbox"] as? Bool == true)
        #expect(try outbox.all().isEmpty)
    }
    @Test func writesAreHeldToo() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now }); let (f, _) = try flow(fake)
        _ = await f.write(.read, item: item("qna:2b3b5c56de32"))
        #expect(f.strip?.text == "Marked read · ares-pipeline · Undo" && body(fake.requests.last!)["reason"] as? String == "read")
        let (offline, _) = try flow(fake, online: false)
        #expect(await offline.write(.noise, item: item("qna:2b3b5c56de32")) == .refused(line: "Offline · last synced 14:20"))
    }
    @Test func refusedWritesLeaveSending() async throws {
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/chat:48d63b54-1793914207/read", status: 422, json: #"{"error": {"code": "use_done", "reason": "A chat leaves with Done for now.", "args": {}, "retry_after_s": null}}"#)
        let (f, _) = try flow(t)
        #expect(await f.write(.read, item: item("chat:48d63b54-1793914207")) == .refused(line: "A chat leaves with Done for now."))
        #expect(f.strip?.text == "A chat leaves with Done for now." && f.sending.isEmpty)
    }
    @Test func digestNeedsNoItem() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now }); let (f, _) = try flow(fake)
        guard case .held = await f.write(.digest(steward: "nix-steward")) else { Issue.record("held"); return }
        #expect(f.strip?.text == "Digest · nix-steward · Undo" && fake.requests.last?.path == "/v1/stewards/nix-steward/digest")
    }
    func queuedThenFlushed(status: Int, json: String) async throws -> Int {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, outbox) = try flow(t)
        #expect(await f.answer(item("qna:2b3b5c56de32"), key: "1", condition: nil, path: .screen) == .queued)
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: status, json: json)
        await f.flush()
        return try outbox.all().count
    }
    @Test func flushKeepsTheEntryOnAStaleClock() async throws {
        #expect(try await queuedThenFlushed(status: 401, json: #"{"error": {"code": "signature_stale", "reason": "Request refused: this device's clock is off by more than a minute.", "args": {}, "retry_after_s": null}}"#) == 1)
    }
    @Test func flushKeepsTheEntryWhenRateLimited() async throws {
        #expect(try await queuedThenFlushed(status: 429, json: #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 5 s.", "args": {}, "retry_after_s": 5}}"#) == 1)
    }
    /// Writes a message to `chat` straight into the outbox's table, as `Outbox.enqueueMessage` wrote one before it
    /// refused a chat the store's own row holds as Positron (FR7): the row a build before that left there, from a model
    /// that had not yet heard of the chat's turn.
    func leave(_ id: String, _ text: String, to chat: Item, givenAt: WireTime, in outbox: Outbox) throws {
        let entry = OutboxEntry(
            id: id, kind: .message, target: chat.id, key: nil, condition: nil, path: nil, displayDigest: nil, text: text,
            title: chat.asker.title ?? chat.id, run: chat.stream, givenAt: givenAt, holdMs: 3000)
        let json = try StoredJSON.text(entry).replacingOccurrences(of: "'", with: "''")
        try outbox.store.dbWriter.write {
            try $0.execute(sql: "INSERT INTO outbox (id, kind, givenAt, state, json) VALUES ('\(id)', 'message', \(givenAt.millis), 'queued', '\(json)')")
        }
    }

    /// Round FR, FR1: a message the outbox kept past its 600 s, whose chat the store holds as Positron, goes back in memory
    /// only, for the chat's composer, never into the chat's stored draft (C1.6); a personal chat's goes there as before.
    /// A message the store's own write took out as its chat turned is handed on by that write alone, once.
    @Test func anExpiredMessageOfAChatTheStoreHoldsAsPositronGoesBackInMemoryOnly() throws {
        let (f, outbox) = try flow(ScriptedTransport()), store = outbox.store
        let chat = item("chat:48d63b54-1793914207"), old = WireTime(date: clock.now - 700)
        var positron = chat; positron.positron = true
        try store.upsert(items: [positron])
        // The outbox takes none from a snapshot that says personal still (FR7): this one a build before that left.
        #expect(throws: OutboxRefusal.positron) {
            try outbox.enqueueMessage(chat: chat, messageId: "m-1", text: "Migrate it.", givenAt: old, holdMs: 3000)
        }
        try leave("m-1", "Migrate it.", to: chat, givenAt: old, in: outbox)
        let entry = try #require(try outbox.expiredMessages(now: WireTime(date: clock.now)).first)
        #expect(f.moveBack(entry, text: "Migrate it.", line: Lines.notSentSend))
        #expect(try outbox.all().isEmpty && store.draft(chatId: chat.id) == nil)
        #expect(f.strip?.text == "Not sent · Send" && f.strip?.undoable == false && f.strip?.target == chat.id)
        #expect(f.takeTextsBack(for: chat.id) == ["Migrate it."] && f.takeTextsBack(for: chat.id).isEmpty)
        #expect(!f.moveBack(entry, text: "Migrate it.", line: Lines.notSentSend) && f.takeTextsBack(for: chat.id).isEmpty)

        try store.upsert(items: [chat])
        try outbox.enqueueMessage(chat: chat, messageId: "m-2", text: "Keep it greppable.", givenAt: old, holdMs: 3000)
        let personal = try #require(try outbox.expiredMessages(now: WireTime(date: clock.now)).first)
        #expect(f.moveBack(personal, text: "Keep it greppable.", line: Lines.notSentSend))
        #expect(try outbox.all().isEmpty && store.draft(chatId: chat.id) == "Keep it greppable.")
        #expect(f.takeTextsBack(for: chat.id).isEmpty)

        // The store's write takes a queued message out as the chat turns: a move back of the same entry finds nothing.
        try store.setDraft(nil, chatId: chat.id)
        try outbox.enqueueMessage(chat: chat, messageId: "m-3", text: "Size least.", givenAt: old, holdMs: 3000)
        let taken = try #require(try outbox.expiredMessages(now: WireTime(date: clock.now)).first)
        try store.upsert(items: [positron])
        #expect(try outbox.all().isEmpty)
        #expect(!f.moveBack(taken, text: "Size least.", line: Lines.notSentSend) && f.takeTextsBack(for: chat.id).isEmpty)
        f.holdsChanged([])
        #expect(try f.takeTextsBack(for: chat.id) == ["Size least."] && store.draft(chatId: chat.id) == nil)
    }

    /// Round FR, FR1: an outbox message whose chat the store holds as Positron is never sent (C3.4), however it came to
    /// be there, as one a build left before the outbox refused it (FR7): the flush takes it out and gives its text back
    /// in memory, with `Not sent · Send` on the strip, and sends another chat's.
    @Test func aMessageLeftInTheOutboxForAChatTheStoreHoldsAsPositronIsNeverSent() async throws {
        let chat = item("chat:48d63b54-1793914207"), given = WireTime(date: clock.now)
        var positron = chat; positron.positron = true
        var other = chat; other.id = "chat:0a1b2c3d-1794000000"
        let t = ScriptedTransport()
        t.on("POST", "/v1/chats/\(other.id)/messages", status: 202, json: #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "message", "target": "chat:0a1b2c3d-1794000000", "answer_id": null, "message_id": null, "replayed": false}"#)
        let (f, outbox) = try flow(t), store = outbox.store
        try store.upsert(items: [positron, other])
        try leave("m-1", "Migrate it.", to: chat, givenAt: given, in: outbox)
        try outbox.enqueueMessage(chat: other, messageId: "m-2", text: "Skip the slow ones.", givenAt: given, holdMs: 3000)
        #expect(try outbox.all().map(\.id) == ["m-1", "m-2"])
        await f.flush()
        #expect(t.sent.map(\.request.path) == ["/v1/chats/\(other.id)/messages"] && body(t.sent[0].request)["message_id"] as? String == "m-2")
        #expect(try outbox.all().isEmpty && store.draft(chatId: chat.id) == nil)
        #expect(f.takeTextsBack(for: chat.id) == ["Migrate it."] && f.takeTextsBack(for: chat.id).isEmpty)

        // Alone in the outbox: the strip says it was not sent.
        let (g, alone) = try flow(ScriptedTransport())
        try alone.store.upsert(items: [positron])
        try leave("m-3", "Size least.", to: chat, givenAt: given, in: alone)
        await g.flush()
        #expect(try alone.all().isEmpty && g.takeTextsBack(for: chat.id) == ["Size least."])
        #expect(g.strip?.text == "Not sent · Send" && g.strip?.undoable == false && g.strip?.target == chat.id)
    }

    /// Round FR, FR1: the flow takes what the store removed from the outbox at a chat's turn whenever it hears of a
    /// change, of items or of holds, and before a flush; a wipe leaves the store nothing to hand over; and a flow whose
    /// pairing has ended takes it and keeps none of it.
    @Test func theFlowTakesWhatTheStoreRemovedAtEachChangeAndBeforeAFlush() async throws {
        let (f, outbox) = try flow(ScriptedTransport()), store = outbox.store
        let chat = item("chat:48d63b54-1793914207")
        var positron = chat; positron.positron = true
        /// A message queued for the chat while it is personal, and the chat's turn to Positron after it.
        func queuedThenTurned(_ text: String) throws {
            try store.upsert(items: [chat])
            try outbox.enqueueMessage(chat: chat, messageId: Ids.newUUID(), text: text, givenAt: WireTime(date: clock.now), holdMs: 3000)
            try store.upsert(items: [positron])
            #expect(try outbox.all().isEmpty)
        }
        try queuedThenTurned("One.")
        #expect(f.takeTextsBack(for: chat.id).isEmpty && f.strip == nil, "nothing until the flow hears of a change")
        f.itemsChanged([])
        #expect(f.takeTextsBack(for: chat.id) == ["One."] && f.strip?.text == "Not sent · Send")
        try queuedThenTurned("Two.")
        f.holdsChanged([])
        #expect(f.takeTextsBack(for: chat.id) == ["Two."])
        try queuedThenTurned("Three.")
        await f.flush()
        #expect(f.takeTextsBack(for: chat.id) == ["Three."])
        try queuedThenTurned("Four.")
        try store.wipe()
        f.holdsChanged([])
        #expect(f.takeTextsBack(for: chat.id).isEmpty)
        // The pairing ends while the flow keeps one text and the store another.
        try queuedThenTurned("Five.")
        f.holdsChanged([])
        try queuedThenTurned("Six.")
        f.close()
        f.holdsChanged([])
        #expect(f.takeTextsBack(for: chat.id).isEmpty && store.takeMessagesTurnedPositron().isEmpty)
    }
    @Test func reopenedOutboxSendsOnce() async throws {
        let dir = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString), clock = self.clock
        // Ruling on the brief tests' hygiene (Task 25b): the directory goes when the test ends, and the first POST is taken
        // through #require, so a flush that sends nothing fails here instead of trapping on an index.
        defer { try? FileManager.default.removeItem(at: dir) }
        let t60 = WireTime(string: "2026-11-07T22:19:05.000Z")!, t700 = WireTime(string: "2026-11-07T22:08:25.000Z")!
        do {
            let o = Outbox(store: try .open(at: dir, protector: NoProtection()))
            try o.enqueueAnswer(item: item("qna:2b3b5c56de32"), key: "1", condition: nil, path: .screen, answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: t60, holdMs: 3000)
            try o.enqueueAnswer(item: item("stq:ingest-steward:ingest-2"), key: "A", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: t700, holdMs: 3000)
        }
        let store = try InboxStore.open(at: dir, protector: NoProtection()), outbox = Outbox(store: store), fake = FakeGateway(now: { clock.now })
        let f = AnswerFlow(client: GatewayClient(transport: fake, identity: TestIdentity(), journal: store, now: { clock.now }), outbox: outbox,
                           holdMs: { 3000 }, connection: { .live(lastHeard: clock.now) }, now: { clock.now }, timeZone: .gmt)
        await f.flush(); await f.flush()
        let posts = fake.requests.filter { $0.method == "POST" }.map(body)
        let first = try #require(posts.first)
        #expect(posts.count == 1 && first["outbox"] as? Bool == true)
        #expect(first["answer_id"] as? String == "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10" && first["given_at"] as? String == "2026-11-07T22:19:05.000Z")
        #expect(try outbox.review(now: WireTime(date: clock.now)).map(\.target) == ["stq:ingest-steward:ingest-2"])
    }
}
