import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What `AnswerFlowTests` leaves open about the answer flow (§6.5 to §6.8, §9.5, C2.3, C3.1, C3.3, C11.1, C11.2, CC-18): the
/// setting and the connection read at every write, each local refusal and its order, offline and lost answers that may not
/// wait, a second answer, the strip from the tap to the 202 and to each outcome, an outcome behind a newer Undo, holds that
/// end, every write's call and line, undo's rules, an Undo hera refuses, a second Undo while one is under way, an Undo the
/// store cannot carry out, the flush's statuses and its wait, the review's send, and the strip's lines.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20). To
/// make the store fail, it adds a trigger to the database file through SQLite's own C API (`InboxStoreContractTests.sql`).
@MainActor @Suite struct AnswerFlowContractTests {
    let clock = TestClock()
    let zone = TimeZone(identifier: "America/Los_Angeles")!
    let poll = "qna:2b3b5c56de32"
    let chat = "chat:48d63b54-1793914207"
    let stq = "stq:ingest-steward:ingest-2"

    /// What the flow reads at every write, changed between writes.
    @MainActor final class Knobs {
        var seconds = 3
        var voiceOver = false
        var connection: ConnectionState
        init(_ connection: ConnectionState) { self.connection = connection }
    }

    // MARK: Helpers

    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.streamBasicItems().first { $0.id == id }!
        change(&item)
        return item
    }

    func make(_ t: any HTTPTransport, store: InboxStore? = nil, knobs: Knobs? = nil) throws -> (AnswerFlow, Outbox, Knobs) {
        let clock = self.clock, knobs = knobs ?? Knobs(.live(lastHeard: clock.now))
        let store = try store ?? InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { clock.now })
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { HoldPolicy.holdMs(seconds: knobs.seconds, voiceOver: knobs.voiceOver) },
            connection: { knobs.connection }, now: { clock.now }, timeZone: zone, deviceId: "7c1e2b9a40d3")
        return (flow, outbox, knobs)
    }

    func fake() -> FakeGateway { FakeGateway(now: { [clock] in clock.now }) }

    func body(_ r: HTTPRequest) -> [String: Any] { (try? JSONSerialization.jsonObject(with: r.body) as? [String: Any]) ?? [:] }

    func posts(_ t: ScriptedTransport) -> [HTTPRequest] { t.sent.map(\.request).filter { $0.method == "POST" } }

    /// A 202 for `op` on `target`, due at `due`, with `receipt` as the JSON of its receipt.
    func accepted(_ hold: String, op: String = "answer", target: String = "qna:2b3b5c56de32",
                  due: String = "2026-11-07T22:20:08.000Z", receipt: String = "null") -> String {
        #"{"hold_id": "\#(hold)", "due_at": "\#(due)", "op": "\#(op)", "target": "\#(target)", "answer_id": null, "message_id": null, "replayed": false, "receipt": \#(receipt)}"#
    }

    func refusal(_ code: String, _ reason: String, retryAfter: String = "null") -> String {
        #"{"error": {"code": "\#(code)", "reason": "\#(reason)", "args": {}, "retry_after_s": \#(retryAfter)}}"#
    }

    /// `item` with the app's answer `answerId` standing at `state`, whose line is `text`.
    func settled(_ id: String, answerId: String?, _ state: ReceiptState, _ text: String?) -> Item {
        item(id) {
            $0.stream = nil
            $0.answer = Answer(
                answerId: answerId, by: .app, deviceId: "7c1e2b9a40d3", via: nil, path: "screen", choice: "1", condition: nil,
                text: nil, givenAt: WireTime(date: clock.now), holdId: nil, dueAt: nil,
                receipt: Receipt(state: state, code: nil, text: text, at: nil), decision: nil)
        }
    }

    func hold(_ id: String, _ op: HoldOp, _ target: String, _ state: HoldState, reason: String? = nil) -> Hold {
        Hold(holdId: id, deviceId: "7c1e2b9a40d3", op: op, target: target, targets: nil, state: state,
             dueAt: WireTime(date: clock.now + 3), reason: reason.map { Reason(code: "not_sent_restart", text: $0, at: WireTime(date: clock.now)) })
    }

    func heldId(_ result: FlowResult) -> String? {
        if case .held(let id) = result { id } else { nil }
    }

    /// An answer to the poll queued by two lost attempts, under a transport that answers nothing else yet.
    func queuedAnswer() async throws -> (AnswerFlow, Outbox, ScriptedTransport) {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, outbox, _) = try make(t)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        return (f, outbox, t)
    }

    /// Waits, 2 ms at a time and for at most 60 s, until `ready` holds, so that a test acts once a request has gone and while
    /// its answer is on its way, rather than after a guessed sleep. The bound only ends a test that would hang (F27).
    func until(_ ready: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while !ready() {
            try #require(ContinuousClock.now < deadline, "waited 60 s")
            try await Task.sleep(for: .milliseconds(2))
        }
    }

    func deletes(_ t: ScriptedTransport) -> [String] {
        t.sent.map(\.request).filter { $0.method == "DELETE" }.map(\.path)
    }

    /// The 200 of `DELETE /v1/holds/{id}`.
    func cancelledHold(_ id: String, op: String, target: String) -> String {
        #"{"hold_id": "\#(id)", "state": "cancelled", "op": "\#(op)", "target": "\#(target)"}"#
    }

    /// A store in a directory of its own, with its database file's path for `InboxStoreContractTests.sql`.
    func onDisk() throws -> (store: InboxStore, path: String, directory: URL) {
        let directory = FileManager.default.temporaryDirectory.appending(path: "AnswerFlowContractTests-\(UUID().uuidString)")
        let store = try InboxStore.open(at: directory, protector: NoProtection())
        return (store, directory.appending(path: "inbox.sqlite").path(percentEncoded: false), directory)
    }

    /// Makes the store refuse to remove any outbox entry, as a store that cannot write does; `keepNoMore` lifts it.
    static let keepEntries = "CREATE TRIGGER keep BEFORE DELETE ON outbox BEGIN SELECT RAISE(ABORT, 'kept'); END"
    static let keepNoMore = "DROP TRIGGER keep"

    // MARK: What every write reads

    @Test func theSettingVoiceOverAndTheConnectionReachEveryWrite() async throws {
        let f0 = fake(); let (f, _, knobs) = try make(f0)
        #expect(f.holdMs == 3000 && f.connection == .live(lastHeard: clock.now))
        _ = await f.write(.read, item: item(poll))
        knobs.voiceOver = true
        _ = await f.write(.noise, item: item("page:0123456789abcdef0123456789abcdef"))
        knobs.seconds = 9
        _ = await f.answer(item(stq), key: "A", condition: nil, path: .screen)
        knobs.seconds = 0; knobs.voiceOver = false
        _ = await f.write(.digest(steward: "nix-steward"))
        #expect(f0.requests.map { body($0)["hold_ms"] as? Int } == [3000, 6000, 10_000, 0] && f.holdMs == 0)
        knobs.connection = .offline(lastSynced: nil)
        #expect(f.connection == .offline(lastSynced: nil))
        #expect(await f.write(.read, item: item(chat)) == .refused(line: "Offline") && f0.requests.count == 4)
    }

    // MARK: Refusals before anything is sent (C11.1)

    @Test func eachLocalRefusalInItsOrder() async throws {
        let f0 = fake(); let (f, _, _) = try make(f0)
        let cases: [(Item, AnswerPath, String)] = [
            // A value this build does not know comes first, even on a risky item from a swipe.
            (item("qna:4a5b6c7d8e9f") { $0.kind = ItemKind(rawValue: "survey") }, .swipe, "Answer in the pane."),
            (item(poll) { $0.risk.level = RiskLevel(rawValue: "severe") }, .swipe, "Answer in the pane."),
            (item("qna:4a5b6c7d8e9f"), .swipe, "Risky: answer it on the item screen."),
            (item("qna:7d0e4b1c9a2f"), .swipe, "Risky: answer it on the item screen."),
            (item("qna:9f3c0d1e2a4b"), .screen, "Answer in the pane."),
            (item("qna:7d0e4b1c9a2f"), .screen, "Answer in the pane."),
            (item(poll) { $0.fingerprint = nil }, .screen, "Answer in the pane."),
            (item(poll) { $0.native.routerId = nil }, .keyboard, "Answer in the pane."),
        ]
        for (target, path, line) in cases {
            #expect(await f.answer(target, key: "1", condition: nil, path: path) == .refused(line: line), "\(target.id) \(path)")
            #expect(f.strip == Strip(text: line, undoable: false, tone: .neutral, target: target.id, until: clock.now + 2))
        }
        #expect(f0.requests.isEmpty && f.sending.isEmpty && f.queued.isEmpty)
        // A risky item takes a keyboard's answer, which arms and confirms (§6.7).
        #expect(heldId(await f.answer(item("qna:4a5b6c7d8e9f"), key: "2", condition: nil, path: .keyboard)) != nil)
        #expect(body(f0.requests[0])["path"] as? String == "keyboard")
    }

    // MARK: Offline, and lost on the way (§9.5)

    @Test func offlineOnlyARoutineAnswerThatIsNotPositronsWaits() async throws {
        let f0 = fake(); let (f, outbox, _) = try make(f0, knobs: Knobs(.offline(lastSynced: clock.now)))
        #expect(await f.answer(item("qna:4a5b6c7d8e9f"), key: "1", condition: nil, path: .screen)
            == .refused(line: "Offline: answer it when hera is reachable."))
        #expect(await f.answer(item(poll) { $0.positron = true }, key: "1", condition: nil, path: .screen)
            == .refused(line: "Offline: answer it when hera is reachable."))
        #expect(try outbox.all().isEmpty && f.queued.isEmpty)
        #expect(await f.answer(item(poll), key: "2", condition: nil, path: .swipe) == .queued)
        #expect(f.strip == Strip(text: "Queued: sends when hera answers", undoable: true, tone: .neutral, target: poll, until: clock.now + 2))
        let entry = try #require(try outbox.all().first)
        #expect(entry.target == poll && entry.key == "2" && entry.path == .swipe && entry.givenAt == WireTime(date: clock.now) && entry.holdMs == 3000)
        #expect(Ids.isUUID(entry.id) && f.queued == [poll] && f.sending.isEmpty && f0.requests.isEmpty)
    }

    /// Ruling on F9 (this test pinned the refusal before it): a lost answer that may not wait, risky, protected or a Positron
    /// item's, may be held on hera all the same, so it is uncertain, never refused and never kept in the outbox. Its item
    /// stays `sending`, a second answer is refused, and the strip says `Uncertain: check the session`, in warning. A sync
    /// settles it: one served at least 60 s after the request that shows the item without the answer drops it with
    /// `Offline: answer it when hera is reachable.`, an earlier one keeps it; a hold of it is taken as its own, with no DELETE,
    /// and its receipt settles it; and an Undo John asks for meanwhile waits for that hold, whose DELETE then goes.
    @Test func aLostAnswerThatMayNotWaitIsUncertain() async throws {
        let risky = "qna:4a5b6c7d8e9f", holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", uncertain = "Uncertain: check the session"
        func lost(_ target: Item) async throws -> (AnswerFlow, Outbox, ScriptedTransport) {
            let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
            t.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: target.id))
            let (f, outbox, _) = try make(t)
            #expect(await f.answer(target, key: "1", condition: nil, path: .screen) == .uncertain(line: uncertain), "\(target.id)")
            #expect(try outbox.all().isEmpty && f.sending == [target.id] && f.queued.isEmpty && posts(t).count == 2)
            #expect(f.strip == Strip(text: uncertain, undoable: false, tone: .warning, target: target.id, until: clock.now + 2))
            return (f, outbox, t)
        }
        let (f, _, t) = try await lost(item(risky))
        let line = Lines.answered(key: "1", title: item(risky).asker.title ?? risky)
        #expect(await f.answer(item(risky), key: "2", condition: nil, path: .screen) == .refused(line: line))
        f.itemsChanged([item(risky)], serverTime: syncedAfter(59))
        #expect(f.sending == [risky], "a sync 59 s on keeps it")
        f.itemsChanged([item(risky)], serverTime: syncedAfter(60))
        #expect(f.sending.isEmpty && deletes(t).isEmpty && posts(t).count == 2)
        #expect(f.strip == Strip(text: "Offline: answer it when hera is reachable.", undoable: false, tone: .neutral, target: risky, until: clock.now + 2))

        // A Positron item's: the same, and nothing of it is kept.
        _ = try await lost(item(poll) { $0.positron = true })

        // hera holds it: the hold is taken with no DELETE, and its receipt settles it.
        let (g, _, u) = try await lost(item(risky))
        let answerId = try firstAnswerId(u)
        g.holdsChanged([hold(holdId, .answer, risky, .held)])
        g.holdsChanged([hold(holdId, .answer, risky, .applied)])
        #expect(g.sending == [risky] && deletes(u).isEmpty)
        g.itemsChanged([settled(risky, answerId: answerId, .recorded, "✓ Recorded")])
        #expect(g.sending.isEmpty && g.strip?.text == "✓ Recorded" && deletes(u).isEmpty)

        // The item names its hold: the same.
        let (h, _, v) = try await lost(item(risky))
        h.itemsChanged([heldAnswer(risky, answerId: try firstAnswerId(v), holdId: holdId)])
        #expect(h.sending == [risky] && deletes(v).isEmpty)

        // John asks to undo it meanwhile: the Undo waits for its hold, whose DELETE then goes.
        let (k, _, w) = try await lost(item(risky))
        await k.undo()
        #expect(deletes(w).isEmpty)
        k.holdsChanged([hold(holdId, .answer, risky, .held)])
        try await until { k.sending.isEmpty }
        #expect(deletes(w) == ["/v1/holds/\(holdId)"])
    }

    /// The re-review of slice C: a lost answer that may not wait takes only a hold this device placed. Another device's held
    /// answer hold on its item is not its own, nor is that hold's end; the other device's answer, recorded, shows the item
    /// without this one, so a sync 60 s on drops it, and its item leaves `sending`, with no DELETE.
    @Test func aLostUncertainAnswerTakesNoOtherDevicesHold() async throws {
        let risky = "qna:4a5b6c7d8e9f", theirs = "0a1b2c3d4e5f", holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, _, _) = try make(t)
        #expect(await f.answer(item(risky), key: "1", condition: nil, path: .screen) == .uncertain(line: "Uncertain: check the session"))
        var other = hold(holdId, .answer, risky, .held)
        other.deviceId = theirs
        f.holdsChanged([other])
        other.state = .applied
        f.holdsChanged([other])
        var answered = settled(risky, answerId: "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", .recorded, "\u{2713} Recorded")
        answered.answer?.deviceId = theirs
        f.itemsChanged([answered], serverTime: syncedAfter(59))
        #expect(f.sending == [risky], "a sync 59 s on keeps it")
        f.itemsChanged([answered], serverTime: syncedAfter(60))
        #expect(f.sending.isEmpty && deletes(t).isEmpty)
    }

    /// The re-review of slice C: a Digest names no target the device can know, so while another Digest waits for its 202, a
    /// held Digest hold may be that one's, and an undone Digest whose call was lost does not take it, nor DELETE it. Once no
    /// other waits, its own hold is taken, and its DELETE goes.
    @Test func anUndoneLostDigestTakesNoHoldWhileAnotherDigestAwaitsItsReply() async throws {
        let mine = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", sibling = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        let t = ScriptedTransport()
        let first = t.gate("POST", "/v1/stewards/nix-steward/digest"), second = t.gate("POST", "/v1/stewards/mail-steward/digest")
        t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        t.on("POST", "/v1/stewards/mail-steward/digest", status: 202,
             json: accepted(sibling, op: "digest", target: "chat:mail-steward-1794000000"))
        t.on("DELETE", "/v1/holds/\(sibling)", status: 200, json: cancelledHold(sibling, op: "digest", target: "chat:mail-steward-1794000000"))
        t.on("DELETE", "/v1/holds/\(mine)", status: 200, json: cancelledHold(mine, op: "digest", target: "chat:nix-steward-1794000000"))
        let (f, _, _) = try make(t)
        let undone = Task { await f.write(.digest(steward: "nix-steward")) }
        try await first.arrived()
        await f.undo()
        let other = Task { await f.write(.digest(steward: "mail-steward")) }
        try await second.arrived()
        first.open()
        _ = await undone.value
        f.holdsChanged([hold(sibling, .digest, "chat:mail-steward-1794000000", .held)])
        try await Task.sleep(for: .milliseconds(200))
        #expect(deletes(t).isEmpty, "the sibling's hold is not the undone Digest's")
        second.open()
        _ = await other.value
        f.holdsChanged([hold(mine, .digest, "chat:nix-steward-1794000000", .held)])
        try await until { deletes(t).count == 1 }
        #expect(deletes(t) == ["/v1/holds/\(mine)"])
    }

    /// Ruling on F8: a live answer whose call is lost keeps its write under the Queued strip, its `answer_id`, its request's
    /// start and the hold hera reported meanwhile, its item `queued` and no longer `sending`. Its Undo takes it out of the
    /// outbox and waits for a sync, its item `sending` again, so that a hold hera placed for the lost request is undone once
    /// a sync shows it, by the hold or by the item's answer, or at once when it was reported while the call was out. An answer
    /// queued offline at the tap never left the device: its Undo only takes it out of the outbox.
    @Test func aLostLiveAnswerKeepsItsWriteUnderTheQueuedStrip() async throws {
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", offline = "Offline · last synced 14:20"
        func undone() async throws -> (AnswerFlow, Outbox, ScriptedTransport) {
            let (f, outbox, t) = try await queuedAnswer()
            t.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: poll))
            #expect(f.strip == Strip(text: "Queued: sends when hera answers", undoable: true, tone: .neutral, target: poll, until: clock.now + 2))
            #expect(try f.sending.isEmpty && f.queued == [poll] && outbox.all().map(\.id) == [firstAnswerId(t)])
            await f.undo()
            #expect(try outbox.all().isEmpty && f.queued.isEmpty && f.sending == [poll] && deletes(t).isEmpty)
            #expect(f.strip == Strip(text: offline, undoable: false, tone: .neutral, target: poll, until: clock.now + 2))
            return (f, outbox, t)
        }
        let (f, _, t) = try await undone()
        f.holdsChanged([hold(holdId, .answer, poll, .held)])
        try await until { f.sending.isEmpty }
        #expect(deletes(t) == ["/v1/holds/\(holdId)"])

        let (g, _, u) = try await undone()
        g.itemsChanged([heldAnswer(poll, answerId: try firstAnswerId(u), holdId: holdId)])
        try await until { g.sending.isEmpty }
        #expect(deletes(u) == ["/v1/holds/\(holdId)"])

        // A sync a minute on that shows the item without the answer drops it, with no DELETE.
        let (h, _, v) = try await undone()
        h.itemsChanged([item(poll)], serverTime: syncedAfter(60))
        #expect(h.sending.isEmpty && deletes(v).isEmpty)

        // The hold was reported while the call was out: the Undo's DELETE goes at once.
        let w = ScriptedTransport()
        let posted = w.gate("POST", "/v1/items/\(poll)/answer")
        w.fail(.lan, with: .lost)
        w.fail(.wg, with: .lost)
        w.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: poll))
        let (k, _, _) = try make(w)
        let answering = Task { await k.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await posted.arrived()
        k.holdsChanged([hold(holdId, .answer, poll, .held)])
        posted.open()
        #expect(await answering.value == .queued && deletes(w).isEmpty)
        await k.undo()
        try await until { k.sending.isEmpty }
        #expect(deletes(w) == ["/v1/holds/\(holdId)"])

        // Queued offline at the tap: the Undo only takes it out.
        let x = ScriptedTransport()
        let (m, kept, _) = try make(x, knobs: Knobs(.offline(lastSynced: clock.now)))
        #expect(await m.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        await m.undo()
        #expect(try kept.all().isEmpty && m.queued.isEmpty && m.sending.isEmpty && m.strip == nil && x.sent.isEmpty)
    }

    // MARK: A second answer (the standing ruling)

    @Test func aSecondAnswerToAnItemOnItsWayIsRefused() async throws {
        let f0 = fake(); let (f, _, _) = try make(f0)
        _ = await f.answer(item(poll), key: "1", condition: nil, path: .screen)
        let shown = f.strip
        #expect(await f.answer(item(poll), key: "2", condition: nil, path: .screen) == .refused(line: "Answered 1 · ares-pipeline · Undo"))
        #expect(f.strip == shown && f0.requests.count == 1 && f.sending == [poll])

        let (queuedFlow, outbox, t) = try await queuedAnswer()
        #expect(await queuedFlow.answer(item(poll), key: "2", condition: nil, path: .screen) == .refused(line: "Queued: sends when hera answers"))
        #expect(try outbox.all().count == 1 && posts(t).count == 2)
    }

    @Test func aReopenedOutboxMarksItsItemsQueued() async throws {
        let dir = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        do {
            let o = Outbox(store: try .open(at: dir, protector: NoProtection()))
            try o.enqueueAnswer(item: item(poll), key: "1", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: WireTime(date: clock.now), holdMs: 3000)
            try o.enqueueMessage(chat: item(chat), messageId: Ids.newUUID(), text: "hi", givenAt: WireTime(date: clock.now), holdMs: 3000)
        }
        let f0 = fake(); let (f, _, _) = try make(f0, store: try .open(at: dir, protector: NoProtection()))
        #expect(f.queued == [poll])
        #expect(await f.answer(item(poll), key: "2", condition: nil, path: .screen) == .refused(line: "Queued: sends when hera answers"))
        #expect(f0.requests.isEmpty)
    }

    // MARK: The strip, from the tap to the outcome (§6.5, C11.2)

    @Test func theLineShowsAtOnceThenTheReceiptAndItsDueTime() async throws {
        let t = ScriptedTransport(), id = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due = WireTime(string: "2026-11-07T22:20:08.123Z")!
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(id, due: due.string,
             receipt: #"{"state": "held", "code": null, "text": "Answered 1 · Undo", "at": null}"#))
        // Ruling on timing in tests (Task 25b): a gate holds the POST while the strip is read, where a sleep raced a delay.
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        let (f, _, _) = try make(t)
        let answering = Task { await f.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await posted.arrived()
        #expect(f.strip == Strip(text: "Answered 1 · ares-pipeline · Undo", undoable: true, tone: .neutral, target: poll, until: nil))
        #expect(f.sending == [poll])
        posted.open()
        #expect(await answering.value == .held(holdId: id))
        // The held strip names its hold (ruling on Task 34's Undo, Task 35b).
        #expect(f.strip == Strip(text: "Answered 1 · Undo", undoable: true, tone: .neutral, target: poll, until: due.date, holdId: id))
        f.tick(now: WireTime(millis: due.millis - 1).date); #expect(f.strip != nil)
        f.tick(now: due.date); #expect(f.strip == nil && f.sending == [poll])
    }

    @Test func eachFinalReceiptShowsForTwoSecondsInItsTone() async throws {
        let cases: [(ReceiptState, String, StripTone)] = [
            (.recorded, "✓ Recorded", .success), (.applied, "✓ Applied", .success),
            (.unconfirmed, "⚠ Unconfirmed: check the pane", .warning), (.uncertain, "Uncertain: check the session", .warning),
            (.sent, "Sent · the steward applies it at its next turn", .neutral),
            (.awaitingConfirmation, "Sent; the display has not caught up", .neutral), (.refused, "Not sent: item changed", .neutral),
            (.notApplied, "Default applied 17:00Z: hold; your 1 was not applied", .neutral),
            (.dropped, "Not sent: already answered in the pane (2)", .neutral),
        ]
        for (state, text, tone) in cases {
            let f0 = fake(); let (f, _, _) = try make(f0)
            _ = await f.answer(item(poll), key: "1", condition: nil, path: .screen)
            let id = body(f0.requests[0])["answer_id"] as? String
            f.itemsChanged([settled(poll, answerId: id, .held, "Answered 1 · ares-pipeline · Undo"), settled(poll, answerId: id, .sending, "Sending 1")])
            #expect(f.sending == [poll] && f.strip?.undoable == true, "\(state.rawValue): not final yet")
            f.itemsChanged([settled(poll, answerId: Ids.newUUID(), state, text), item(stq)])
            #expect(f.sending == [poll], "\(state.rawValue): another answer's receipt is not this one's")
            f.itemsChanged([settled(poll, answerId: id, state, text)])
            #expect(f.strip == Strip(text: text, undoable: false, tone: tone, target: poll, until: clock.now + 2) && f.sending.isEmpty,
                    "\(state.rawValue)")
        }
    }

    @Test func anOutcomeWaitsBehindANewerUndo() async throws {
        let f0 = fake(); let (f, _, _) = try make(f0), notice = "page:0123456789abcdef0123456789abcdef"
        _ = await f.answer(item(poll), key: "1", condition: nil, path: .screen)
        let id = body(f0.requests[0])["answer_id"] as? String
        _ = await f.write(.read, item: item(notice))
        let newer = f.strip
        f.itemsChanged([settled(poll, answerId: id, .recorded, "✓ Recorded")])
        #expect(f.strip == newer && newer?.text == "Marked read · director · Undo" && f.sending == [notice])
    }

    // MARK: Holds that end (C2.3)

    @Test func holdsThatEndSettleTheirWrites() async throws {
        let f0 = fake(); let (f, _, _) = try make(f0), notice = "page:0123456789abcdef0123456789abcdef"
        let read = try #require(heldId(await f.write(.read, item: item(notice))))
        f.holdsChanged([hold(read, .read, notice, .held), hold("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", .read, notice, .applied)])
        #expect(f.sending == [notice], "a hold still held, and one this flow did not place, settle nothing")
        f.holdsChanged([hold(read, .read, notice, .applied)])
        #expect(f.sending.isEmpty)

        let done = try #require(heldId(await f.write(.done(chatId: chat), item: item(chat))))
        #expect(f.sending == [chat])
        f.holdsChanged([hold(done, .done, chat, .dropped, reason: "Not sent: gateway restarted")])
        #expect(f.sending.isEmpty)
        #expect(f.strip == Strip(text: "Not sent: gateway restarted", undoable: false, tone: .neutral, target: chat, until: clock.now + 2))

        // F26: the fake still holds the first notice under its Mark read, as hera would, so Not a question goes to the other.
        let other = "page:00112233445566778899aabbccddeeff"
        let noise = try #require(heldId(await f.write(.noise, item: item(other))))
        f.holdsChanged([hold(noise, .read, other, .cancelled)])
        #expect(f.sending.isEmpty && f.strip == nil)

        let answer = try #require(heldId(await f.answer(item(poll), key: "1", condition: nil, path: .screen)))
        f.holdsChanged([hold(answer, .answer, poll, .applied)])
        #expect(f.sending == [poll], "an answer waits for its receipt")
        await f.undo()
        #expect(f0.requests.last?.method == "POST", "an applied hold is not undone")
    }

    @Test func aHoldThatEndsBeforeIts202StillSettles() async throws {
        let t = ScriptedTransport(), id = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", notice = "page:0123456789abcdef0123456789abcdef"
        t.on("POST", "/v1/items/\(notice)/read", status: 202, json: accepted(id, op: "read", target: notice))
        // Ruling on timing in tests (Task 25b): a gate holds the POST until the hold's end has come, where a sleep raced a
        // delay.
        let posted = t.gate("POST", "/v1/items/\(notice)/read")
        let (f, _, _) = try make(t)
        let writing = Task { await f.write(.read, item: item(notice)) }
        try await posted.arrived()
        f.holdsChanged([hold(id, .read, notice, .applied)])
        #expect(f.sending == [notice])
        posted.open()
        #expect(await writing.value == .held(holdId: id) && f.sending.isEmpty)
    }

    // MARK: Each write (C3.3, C3.4; appendix A)

    @Test func eachWriteCallsItsEndpointWithItsLine() async throws {
        let notices = ["page:0123456789abcdef0123456789abcdef", "page:00112233445566778899aabbccddeeff"]
        let digest = try #require(DisplayDigest.compute(for: item(stq)))
        // M20: a Digest's and a `D-n undo`'s holds name the steward's chat, as hera's do (this named the steward).
        let nixChat = "chat:5e6f7a8b-1794003600"
        let cases: [(WriteOp, Item?, String, String, String, String, Set<String>)] = [
            (.read, item("qna:7d0e4b1c9a2f"), "/v1/items/qna:7d0e4b1c9a2f/read", #"{"hold_ms":3000,"read":true,"reason":"read"}"#,
             "Marked read · Positron item · Undo", "qna:7d0e4b1c9a2f", ["qna:7d0e4b1c9a2f"]),
            (.noise, item(notices[0]), "/v1/items/\(notices[0])/read", #"{"hold_ms":3000,"read":true,"reason":"noise"}"#,
             "Noise · director · Undo", notices[0], [notices[0]]),
            (.unread, item(poll), "/v1/items/\(poll)/read", #"{"hold_ms":3000,"read":false,"reason":null}"#,
             "Marked unread · ares-pipeline · Undo", poll, []),
            (.more, item(stq), "/v1/items/\(stq)/more", #"{"hold_ms":3000}"#, "More · ingest-2 · Undo", stq, []),
            (.drop, item(stq), "/v1/items/\(stq)/drop", #"{"confirmed":true,"display_digest":"\#(digest)","hold_ms":3000}"#,
             "Drop · ingest-2 · Undo", stq, []),
            (.undoDecision(steward: "nix-steward", decision: "D-3"), item("stq:nix-steward:nix-4"), "/v1/decisions/nix-steward/D-3/undo",
             #"{"confirmed":true,"hold_ms":3000}"#, "D-3 undo · nix-steward · Undo", nixChat, []),
            (.done(chatId: chat), item(chat), "/v1/chats/\(chat)/done", #"{"hold_ms":3000}"#, "Done for now · ingest-worker-3 · Undo", chat, [chat]),
            (.digest(steward: "nix-steward"), nil, "/v1/stewards/nix-steward/digest", #"{"hold_ms":3000}"#, "Digest · nix-steward · Undo",
             nixChat, []),
            (.readBatch(notices), nil, "/v1/items/read", #"{"hold_ms":3000,"ids":["\#(notices[0])","\#(notices[1])"]}"#,
             "Marked read: 2 notices · Undo", notices[0], Set(notices)),
        ]
        for (op, target, path, sent, line, heldTarget, marks) in cases {
            let f0 = fake(); let (f, _, _) = try make(f0)
            if case .unread = op {
                // M21: hera takes an unread only of an item marked read, so the poll is marked read first, at once.
                let client = GatewayClient(transport: f0, identity: TestIdentity(), journal: nil, now: { [clock] in clock.now })
                _ = try await client.call(.read(itemId: poll, body: ReadBody(read: true, reason: "read", holdMs: 0)))
            }
            let held = heldId(await f.write(op, item: target))
            #expect(held != nil, "\(op)")
            let request = try #require(f0.requests.last)
            #expect(request.method == "POST" && request.path == path && String(decoding: request.body, as: UTF8.self) == sent, "\(op)")
            // The held strip names its hold (ruling on Task 34's Undo, Task 35b).
            #expect(f.strip == Strip(text: line, undoable: true, tone: .neutral, target: heldTarget, until: clock.now + 3, holdId: held),
                    "\(op)")
            #expect(f.sending == marks, "\(op)")
        }
    }

    @Test func aWriteTheDeviceCannotMakeIsRefused() async throws {
        let f0 = fake(); let (f, _, _) = try make(f0)
        #expect(await f.write(.drop, item: item(stq) { $0.marks.needsPane = "Answer in the pane" }) == .refused(line: "Answer in the pane."))
        #expect(await f.write(.read) == .refused(line: "Answer in the pane."))
        #expect(f0.requests.isEmpty && f.sending.isEmpty)
        let t = ScriptedTransport(); t.fail(.lan, with: .notConnected); t.fail(.wg, with: .notConnected)
        let (g, _, _) = try make(t)
        #expect(await g.write(.read, item: item(poll)) == .refused(line: "Offline · last synced 14:20"))
        #expect(g.sending.isEmpty && g.strip == Strip(text: "Offline · last synced 14:20", undoable: false, tone: .neutral, target: poll,
                                                      until: clock.now + 2))
    }

    // MARK: Undo (§6.6, C3.3)

    @Test func undoTakesBackTheNewestWriteWhileItCan() async throws {
        let f0 = fake(); let (f, _, _) = try make(f0), notice = "page:0123456789abcdef0123456789abcdef"
        _ = await f.write(.read, item: item(notice))
        let answer = try #require(heldId(await f.answer(item(poll), key: "1", condition: nil, path: .screen)))
        await f.undo()
        #expect(f0.requests.last?.path == "/v1/holds/\(answer)" && f.sending == [notice] && f.strip == nil)
        clock.advance(3)
        await f.undo()
        #expect(f0.requests.last?.path == "/v1/holds/\(answer)", "a hold at its due time is not undone")
    }

    @Test func tooLateToUndoShowsHerasLine() async throws {
        let t = ScriptedTransport(), id = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(id))
        t.on("DELETE", "/v1/holds/\(id)", status: 409, json: refusal("hold_applied", "Too late to undo: already sent."))
        let (f, _, _) = try make(t)
        _ = await f.answer(item(poll), key: "1", condition: nil, path: .screen)
        await f.undo()
        #expect(f.strip == Strip(text: "Too late to undo: already sent.", undoable: false, tone: .neutral, target: poll, until: clock.now + 2))
        #expect(f.sending == [poll])
        await f.undo()
        #expect(t.sent.filter { $0.request.method == "DELETE" }.count == 1)
    }

    @Test func undoTakesAQueuedAnswerOutOfTheOutboxWhileItsStripShows() async throws {
        let (f, outbox, t) = try await queuedAnswer()
        await f.undo()
        // Ruling on F8: the answer's call was lost, so hera may hold it; the Undo waits for a sync, which a hold it shows
        // undoes (`aLostLiveAnswerKeepsItsWriteUnderTheQueuedStrip`). It used to leave nothing behind.
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && f.sending == [poll] && t.sent.count == 2)
        #expect(f.strip?.text == "Offline · last synced 14:20" && f.strip?.undoable == false)
        let (g, kept, _) = try await queuedAnswer()
        clock.advance(2)
        await g.undo()
        #expect(try kept.all().count == 1 && g.queued == [poll])
    }

    @MainActor final class Calls { var count = 0 }

    /// Ruling on Task 34's Undo (Task 35b): the strip carries its hold's id once hera has given it, so that Undo under a held
    /// chat message is found by that id, not by a time two holds can share.
    @Test func theStripsUndoIsFoundByItsHoldsId() async throws {
        let id = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", other = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e"
        let due = WireTime(string: "2026-11-07T22:20:08.000Z")!
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(id, due: due.string))
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        let (f, _, _) = try make(t)
        let answering = Task { await f.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await posted.arrived()
        // Before the 202 the strip names no hold, and offers the Undo of none.
        #expect(f.strip?.holdId == nil && f.strip?.offersUndo(ofHold: id) == false)
        posted.open()
        #expect(await answering.value == .held(holdId: id))
        let strip = try #require(f.strip)
        #expect(strip.holdId == id && strip.until == due.date)
        #expect(strip.offersUndo(ofHold: id) && !strip.offersUndo(ofHold: other) && !strip.offersUndo(ofHold: nil))
        // A strip without Undo offers none, whatever hold it names.
        #expect(!Strip(text: "Answered 1", undoable: false, tone: .neutral, target: poll, until: due.date, holdId: id)
            .offersUndo(ofHold: id))
    }

    @Test func aTrackedWriteIsUndoneAndItsCancelRuns() async throws {
        let id = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", calls = Calls()
        let held = HoldAccepted(holdId: id, dueAt: WireTime(string: "2026-11-07T22:20:08.000Z")!, op: .message, target: chat, answerId: nil,
                                messageId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", replayed: false, receipt: nil)
        let t = ScriptedTransport()
        t.on("DELETE", "/v1/holds/\(id)", status: 200, json: #"{"hold_id": "\#(id)", "state": "cancelled", "op": "message", "target": "\#(chat)"}"#)
        let (f, _, _) = try make(t)
        f.track(held, text: "Message to ingest-worker-3 · Undo") { calls.count += 1 }
        // The tracked write's strip names its hold (ruling on Task 34's Undo, Task 35b).
        #expect(f.strip == Strip(text: "Message to ingest-worker-3 · Undo", undoable: true, tone: .neutral, target: chat, until: held.dueAt?.date,
                                 holdId: id))
        await f.undo()
        #expect(calls.count == 1 && f.strip == nil && t.sent.map(\.request.path) == ["/v1/holds/\(id)"])

        // The cancel's answer is lost; the hold's end says it was dropped.
        let lost = ScriptedTransport(); lost.fail(.lan, with: .lost); lost.fail(.wg, with: .lost)
        let (g, _, _) = try make(lost)
        g.track(held, text: "Message to ingest-worker-3 · Undo") { calls.count += 1 }
        await g.undo()
        #expect(calls.count == 1 && g.strip?.text == "Offline · last synced 14:20")
        g.holdsChanged([hold(id, .message, chat, .cancelled)])
        #expect(calls.count == 2)
        // The hold's own end says it was cancelled while hera's 200 is on its way: its cancel runs once, not twice. Ruling on
        // Task 25b's M-5 (Task 30b): a gate holds the DELETE while the end comes, where a 500 ms delay raced `until`.
        let both = ScriptedTransport()
        both.on("DELETE", "/v1/holds/\(id)", status: 200, json: cancelledHold(id, op: "message", target: chat))
        let deleting = both.gate("DELETE", "/v1/holds/\(id)")
        let (h, _, _) = try make(both)
        h.track(held, text: "Message to ingest-worker-3 · Undo") { calls.count += 1 }
        let undoing = Task { await h.undo() }
        try await deleting.arrived()
        h.holdsChanged([hold(id, .message, chat, .cancelled)])
        deleting.open()
        _ = await undoing.value
        h.holdsChanged([hold(id, .message, chat, .cancelled)])
        #expect(calls.count == 3 && deletes(both).count == 1 && h.strip == nil)
    }

    // MARK: An Undo hera refuses, a second Undo, and an Undo the store cannot carry out (review 1)

    /// A refused Undo settles its write by hera's answer, so that nothing stays `sending`. 409 `hold_applied`: the hold took
    /// effect, and its items leave `sending` as an applied hold's do. 404 `hold_not_found`: hera holds nothing for it, and its
    /// items leave `sending`, an answer's too, since no receipt will come. The hold's later end changes nothing, nothing is
    /// left to undo, and the item takes an answer again. Any other refusal leaves the hold as it stands, for Undo to try
    /// again.
    @Test func aRefusedUndoSettlesTheWriteByHerasAnswer() async throws {
        let id = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", second = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
        let notices = ["page:0123456789abcdef0123456789abcdef", "page:00112233445566778899aabbccddeeff"]
        let refusals = [(409, "hold_applied", "Too late to undo: already sent."), (404, "hold_not_found", "Nothing to undo.")]
        let cases: [(WriteOp, Item?, String, HoldOp, String, Set<String>)] = [
            (.read, item(poll), "/v1/items/\(poll)/read", .read, poll, [poll]),
            (.noise, item(notices[0]), "/v1/items/\(notices[0])/read", .read, notices[0], [notices[0]]),
            (.done(chatId: chat), item(chat), "/v1/chats/\(chat)/done", .done, chat, [chat]),
            (.readBatch(notices), nil, "/v1/items/read", .readBatch, notices[0], Set(notices)),
            // No marks; and the line names what the 202 named, here a chat, not the steward the tap named.
            (.digest(steward: "nix-steward"), nil, "/v1/stewards/nix-steward/digest", .digest, chat, []),
        ]
        for (op, target, path, holdOp, held, marks) in cases {
            for (status, code, reason) in refusals {
                let t = ScriptedTransport()
                t.on("POST", path, status: 202, json: accepted(id, op: holdOp.rawValue, target: held))
                t.on("DELETE", "/v1/holds/\(id)", status: status, json: refusal(code, reason))
                let (f, _, _) = try make(t)
                #expect(await f.write(op, item: target) == .held(holdId: id) && f.sending == marks, "\(op) \(status)")
                await f.undo()
                #expect(f.strip == Strip(text: reason, undoable: false, tone: .neutral, target: held, until: clock.now + 2),
                        "\(op) \(status)")
                #expect(f.sending.isEmpty, "\(op) \(status): its items leave sending")
                f.holdsChanged([hold(id, holdOp, held, .applied)])
                await f.undo()
                #expect(f.sending.isEmpty && deletes(t).count == 1, "\(op) \(status): nothing is left to undo")
            }
        }

        // The item takes an answer again: nothing of the Mark read is left to refuse it.
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(poll)/read", status: 202, json: accepted(id, op: "read", target: poll))
        t.on("DELETE", "/v1/holds/\(id)", status: 409, json: refusal("hold_applied", "Too late to undo: already sent."))
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(second))
        let (f, _, _) = try make(t)
        _ = await f.write(.read, item: item(poll))
        await f.undo()
        f.holdsChanged([hold(id, .read, poll, .applied)])
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .held(holdId: second))

        // An answer's Undo refused 404: its item leaves `sending` at once.
        let u = ScriptedTransport()
        u.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(id))
        u.on("DELETE", "/v1/holds/\(id)", status: 404, json: refusal("hold_not_found", "Nothing to undo."))
        let (g, _, _) = try make(u)
        _ = await g.answer(item(poll), key: "1", condition: nil, path: .screen)
        await g.undo()
        #expect(g.sending.isEmpty && g.strip?.text == "Nothing to undo.")

        // Refused for a reason of the request's own: the hold stands, and the next Undo drops it.
        let v = ScriptedTransport()
        v.on("POST", "/v1/items/\(poll)/read", status: 202, json: accepted(id, op: "read", target: poll))
        v.on("DELETE", "/v1/holds/\(id)", status: 429, json: refusal("rate_limited", "Too many requests: wait 1 s.", retryAfter: "1"))
        v.on("DELETE", "/v1/holds/\(id)", status: 200, json: cancelledHold(id, op: "read", target: poll))
        let (h, _, _) = try make(v)
        _ = await h.write(.read, item: item(poll))
        await h.undo()
        #expect(h.sending == [poll] && h.strip?.text == "Too many requests: wait 1 s.")
        await h.undo()
        #expect(h.sending.isEmpty && deletes(v).count == 2)
    }

    /// A write settles once, whichever comes first of its hold's end and hera's refusal of its Undo: the later one leaves its
    /// item alone, even when a new answer has made the item `sending` again meanwhile.
    @Test func aWriteSettlesOnceWhicheverWordComesFirst() async throws {
        let id = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", second = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
        let ends: [(HoldState, Int, String, String)] = [
            (.applied, 409, "hold_applied", "Too late to undo: already sent."), (.dropped, 404, "hold_not_found", "Nothing to undo."),
        ]
        for (state, status, code, reason) in ends {
            let t = ScriptedTransport()
            t.on("POST", "/v1/items/\(poll)/read", status: 202, json: accepted(id, op: "read", target: poll))
            t.on("DELETE", "/v1/holds/\(id)", status: status, json: refusal(code, reason))
            t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(second))
            // Ruling on Task 25b's M-5 (Task 30b): a gate holds the DELETE, where a 500 ms delay raced `until`.
            let deleting = t.gate("DELETE", "/v1/holds/\(id)")
            let (f, _, _) = try make(t)
            _ = await f.write(.read, item: item(poll))
            let undoing = Task { await f.undo() }
            try await deleting.arrived()
            f.holdsChanged([hold(id, .read, poll, state)])
            #expect(f.sending.isEmpty, "\(state.rawValue)")
            #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .held(holdId: second), "\(state.rawValue)")
            deleting.open()
            _ = await undoing.value
            #expect(f.sending == [poll], "\(state.rawValue): the answer stays sending until its receipt")
        }
    }

    /// An Undo asked before the 202 meets a hold that ended meanwhile: that end settles the write first. An applied hold's
    /// items leave `sending`, and its DELETE still goes, for hera's line on why it is too late. A dropped hold leaves nothing
    /// to undo, so no DELETE goes, and the strip says why it was not sent.
    @Test func anEarlyEndSettlesAWriteWhoseUndoWaitsForIts202() async throws {
        let id = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", notice = "page:0123456789abcdef0123456789abcdef"
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(notice)/read", status: 202, json: accepted(id, op: "read", target: notice))
        t.on("DELETE", "/v1/holds/\(id)", status: 409, json: refusal("hold_applied", "Too late to undo: already sent."))
        // Ruling on Task 25b's M-5 (Task 30b): a gate holds each POST, where a 500 ms delay raced `until`.
        let posted = t.gate("POST", "/v1/items/\(notice)/read")
        let (f, _, _) = try make(t)
        let writing = Task { await f.write(.read, item: item(notice)) }
        try await posted.arrived()
        await f.undo()
        #expect(f.strip == nil && f.sending == [notice])
        f.holdsChanged([hold(id, .read, notice, .applied)])
        posted.open()
        #expect(await writing.value == .held(holdId: id))
        #expect(f.sending.isEmpty && f.strip?.text == "Too late to undo: already sent." && deletes(t) == ["/v1/holds/\(id)"])

        let u = ScriptedTransport()
        u.on("POST", "/v1/items/\(notice)/read", status: 202, json: accepted(id, op: "read", target: notice))
        let held = u.gate("POST", "/v1/items/\(notice)/read")
        let (g, _, _) = try make(u)
        let dropping = Task { await g.write(.read, item: item(notice)) }
        try await held.arrived()
        await g.undo()
        g.holdsChanged([hold(id, .read, notice, .dropped, reason: "Not sent: gateway restarted")])
        held.open()
        #expect(await dropping.value == .held(holdId: id))
        #expect(g.sending.isEmpty && g.strip?.text == "Not sent: gateway restarted" && deletes(u).isEmpty)
    }

    /// A second Undo while one is under way undoes nothing older: the strip stops offering Undo at the first tap, and the
    /// write being undone keeps Undo's place until hera answers, before its 202 as after. Once that Undo has settled, the
    /// next takes the newest write still in its hold.
    @Test func aSecondUndoWhileOneIsUnderWayUndoesNothingOlder() async throws {
        let a = "11111111-2b4d-4e5f-8a9b-0c1d2e3f4a5b", b = "22222222-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
        let notice = "page:0123456789abcdef0123456789abcdef"
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(notice)/read", status: 202, json: accepted(a, op: "read", target: notice))
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(b))
        t.on("DELETE", "/v1/holds/\(b)", status: 200, json: cancelledHold(b, op: "answer", target: poll))
        t.on("DELETE", "/v1/holds/\(a)", status: 200, json: cancelledHold(a, op: "read", target: notice))
        // Ruling on Task 25b's M-5 (Task 30b): a gate holds the first DELETE, and then the POST, where a 500 ms delay raced
        // `until`.
        let deleting = t.gate("DELETE", "/v1/holds/\(b)")
        let (f, _, _) = try make(t)
        _ = await f.write(.read, item: item(notice))
        _ = await f.answer(item(poll), key: "1", condition: nil, path: .screen)
        let first = Task { await f.undo() }
        try await deleting.arrived()
        #expect(f.strip == nil, "the strip stops offering Undo once one is under way")
        await f.undo()
        deleting.open()
        _ = await first.value
        #expect(deletes(t) == ["/v1/holds/\(b)"] && f.sending == [notice])
        await f.undo()
        #expect(deletes(t) == ["/v1/holds/\(b)", "/v1/holds/\(a)"] && f.sending.isEmpty)

        let u = ScriptedTransport()
        u.on("POST", "/v1/items/\(notice)/read", status: 202, json: accepted(a, op: "read", target: notice))
        u.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(b))
        u.on("DELETE", "/v1/holds/\(b)", status: 200, json: cancelledHold(b, op: "answer", target: poll))
        let posted = u.gate("POST", "/v1/items/\(poll)/answer")
        let (g, _, _) = try make(u)
        _ = await g.write(.read, item: item(notice))
        let answering = Task { await g.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await posted.arrived()
        await g.undo()
        await g.undo()
        posted.open()
        #expect(await answering.value == .held(holdId: b))
        #expect(deletes(u) == ["/v1/holds/\(b)"] && g.sending == [notice])
    }

    /// The strip offers Undo only for a write that can still be undone: once its hold is applied, or dropped with no line to
    /// show, its Undo strip goes, so that no tap on it reaches an older write.
    @Test func aSettledWriteTakesItsUndoStripWithIt() async throws {
        let f0 = fake(); let (f, _, knobs) = try make(f0), notice = "page:0123456789abcdef0123456789abcdef"
        knobs.seconds = 5
        _ = await f.write(.read, item: item(notice))
        knobs.seconds = 1
        let answer = try #require(heldId(await f.answer(item(poll), key: "1", condition: nil, path: .screen)))
        #expect(f.strip?.undoable == true)
        f.holdsChanged([hold(answer, .answer, poll, .applied)])
        #expect(f.strip == nil && f.sending == [notice, poll])
        let done = try #require(heldId(await f.write(.done(chatId: chat), item: item(chat))))
        f.holdsChanged([hold(done, .done, chat, .dropped)])
        #expect(f.strip == nil && f.sending == [notice, poll])
    }

    /// An Undo the store cannot carry out reports nothing it has not done. A queued answer whose entry the store keeps keeps
    /// its write, its strip and Undo, so that a second tap takes it out once the store can. The answer is queued offline at
    /// the tap: one whose call was lost waits for a sync at its Undo instead (ruling on F8), so it queued that way before.
    @Test func aQueuedAnswerTheStoreKeepsKeepsItsUndo() async throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        let t = ScriptedTransport()
        let (f, outbox, _) = try make(t, store: store, knobs: Knobs(.offline(lastSynced: clock.now)))
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        let shown = try #require(f.strip)
        _ = try InboxStoreContractTests.sql(path, Self.keepEntries)
        await f.undo()
        #expect(try outbox.all().count == 1 && f.queued == [poll] && f.strip == shown)
        _ = try InboxStoreContractTests.sql(path, Self.keepNoMore)
        await f.undo()
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && f.strip == nil && t.sent.isEmpty)
    }

    /// An answer taken back on its way from the outbox, refused by a status that keeps it (503), which hera did not hold, or
    /// lost, which hera may hold, and whose entry the store keeps, still waits: `queued` names its item, and the strip says it
    /// waits, with Undo, so that John can take it back again.
    @Test func anAnswerTakenBackOnItsWayThatTheStoreKeepsStillWaits() async throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, outbox, _) = try make(t, store: store)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        t.on("POST", "/v1/items/\(poll)/answer", status: 503, json: refusal("writes_disabled", "Answers paused on hera."))
        // Ruling on Task 25b's M-5 (Task 30b): a gate holds the POST, where a 500 ms delay raced `until`; and the lost one
        // below meets its gate, where `LostLater` waited 500 ms.
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        _ = try InboxStoreContractTests.sql(path, Self.keepEntries)
        let flushing = Task { await f.flush() }
        try await posted.arrived()
        await f.undo()
        posted.open()
        await flushing.value
        #expect(try outbox.all().count == 1 && f.queued == [poll] && f.sending.isEmpty)
        #expect(f.strip == Strip(text: "Queued: sends when hera answers", undoable: true, tone: .neutral, target: poll, until: clock.now + 2))
        _ = try InboxStoreContractTests.sql(path, Self.keepNoMore)
        await f.undo()
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && f.strip == nil)

        // Lost on its way: the same.
        let (other, otherPath, otherDirectory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: otherDirectory) }
        let id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
        try Outbox(store: other).enqueueAnswer(item: item(poll), key: "1", condition: nil, path: .screen, answerId: id,
                                               givenAt: WireTime(date: clock.now), holdMs: 3000)
        let lost = ScriptedTransport()
        lost.fail(.lan, with: .lost)
        lost.fail(.wg, with: .lost)
        let reviewed = lost.gate("POST", "/v1/items/\(poll)/answer")
        let (g, kept, _) = try make(lost, store: other)
        _ = try InboxStoreContractTests.sql(otherPath, Self.keepEntries)
        let sending = Task { await g.sendFromReview(id) }
        try await reviewed.arrived()
        await g.undo()
        reviewed.open()
        #expect(await sending.value == .queued)
        // Ruling on Task 23's Undo before a 202 whose request is lost (Task 25b): hera may hold the answer, so its write
        // stays and its item `sending` until a sync decides, where this read `sending` empty before.
        #expect(try kept.all().map(\.id) == [id] && g.queued == [poll] && g.sending == [poll])
        #expect(g.strip == Strip(text: "Queued: sends when hera answers", undoable: true, tone: .neutral, target: poll, until: clock.now + 2))
        _ = try InboxStoreContractTests.sql(otherPath, Self.keepNoMore)
        await g.undo()
        #expect(try kept.all().isEmpty && g.queued.isEmpty && g.strip == nil)
        // Ruling on Task 25b's I-2 (Task 30b): only a sync served a minute after the request began drops the write.
        g.itemsChanged([item(poll)], serverTime: syncedAfter(60))
        #expect(g.sending.isEmpty, "a sync that shows the item without the answer drops its write")
    }

    // MARK: Each write by itself, an Undo whose request is lost, and a 2xx that cannot be read (rulings on Task 23, Task 25b)

    /// The `answer_id` of the first POST `t` was sent.
    func firstAnswerId(_ t: ScriptedTransport) throws -> String {
        let first = try #require(posts(t).first)
        return try #require(body(first)["answer_id"] as? String)
    }

    /// `item` holding the app's answer `answerId` in its hold `holdId`, as a sync shows it.
    func heldAnswer(_ id: String, answerId: String?, holdId: String) -> Item {
        item(id) {
            $0.stream = nil
            $0.state = .held
            $0.answer = Answer(
                answerId: answerId, by: .app, deviceId: "7c1e2b9a40d3", via: nil, path: "screen", choice: "1", condition: nil,
                text: nil, givenAt: WireTime(date: clock.now), holdId: holdId, dueAt: WireTime(date: clock.now + 3),
                receipt: Receipt(state: .held, code: nil, text: "Answered 1 · ares-pipeline · Undo", at: nil), decision: nil)
        }
    }

    /// Ruling on Task 23's in-flight slot: each write on its way is tracked by itself, not by its item. A Mark read on an item
    /// whose answer is on its way, refused or accepted and settled, leaves the answer's `sending` mark and its receipt's
    /// tracking as they were, and a second answer is still refused with the answer's own line.
    @Test func aWriteOnAnItemWithAnAnswerOnItsWayLeavesTheAnswerAlone() async throws {
        let answerHold = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", readHold = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        let held = #"{"state": "held", "code": null, "text": "Answered 1 · Undo", "at": null}"#
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(answerHold, receipt: held))
        t.on("POST", "/v1/items/\(poll)/read", status: 409, json: refusal("item_changed", "Item changed: look again."))
        let (f, _, _) = try make(t)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .held(holdId: answerHold))
        let answerId = try firstAnswerId(t)
        #expect(await f.write(.read, item: item(poll)) == .refused(line: "Item changed: look again."))
        #expect(f.sending == [poll], "a refused Mark read leaves the answer's mark")
        #expect(await f.answer(item(poll), key: "2", condition: nil, path: .screen) == .refused(line: "Answered 1 · Undo"))
        f.itemsChanged([settled(poll, answerId: answerId, .recorded, "✓ Recorded")])
        #expect(f.sending.isEmpty && f.strip?.text == "✓ Recorded", "the answer's receipt still settles it")

        let u = ScriptedTransport()
        u.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(answerHold, receipt: held))
        u.on("POST", "/v1/items/\(poll)/read", status: 202, json: accepted(readHold, op: "read", target: poll))
        let (g, _, _) = try make(u)
        _ = await g.answer(item(poll), key: "1", condition: nil, path: .screen)
        let id = try firstAnswerId(u)
        #expect(heldId(await g.write(.read, item: item(poll))) == readHold && g.sending == [poll])
        #expect(await g.answer(item(poll), key: "2", condition: nil, path: .screen) == .refused(line: "Answered 1 · Undo"),
                "the first write's line")
        g.holdsChanged([hold(readHold, .read, poll, .applied)])
        #expect(g.sending == [poll], "the Mark read's hold applied, and the answer still waits for its receipt")
        g.itemsChanged([settled(poll, answerId: id, .recorded, "✓ Recorded")])
        #expect(g.sending.isEmpty, "the Mark read did not take the answer's tracking")
    }

    /// The poll answered, undone before the 202, and the request lost on both listeners, with the DELETE of `holdId` scripted:
    /// the flow, its outbox, the transport, and the answer's id.
    func lostAfterUndo(holdId: String = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b") async throws
        -> (AnswerFlow, Outbox, ScriptedTransport, String)
    {
        let t = ScriptedTransport()
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        t.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: poll))
        let (f, outbox, _) = try make(t)
        let answering = Task { await f.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await posted.arrived()
        await f.undo()
        posted.open()
        #expect(await answering.value == .uncertain(line: Lines.offline(lastSynced: Lines.hm(clock.now, zone))))
        let answerId = try firstAnswerId(t)
        return (f, outbox, t, answerId)
    }

    /// hera's `server_time` `seconds` after the clock's now, when the requests of a test began.
    func syncedAfter(_ seconds: Double) -> WireTime {
        WireTime(date: clock.now + seconds)
    }

    /// Ruling on Task 23's Undo before a 202 whose request is then lost: hera may have taken the answer, so the Undo stays
    /// pending. The strip says the device is offline, the write is kept, its item stays `sending` and nothing is queued, and
    /// a second answer is refused. When a sync shows hera holds it, by the answer's hold in `holdsChanged` or the item's
    /// answer in `itemsChanged`, the DELETE goes at once, as it would on the 202; past its hold, it can no longer be undone,
    /// and the strip says so (`Too late to undo: already sent.`) while its receipt settles it; a sync served at least 60 s
    /// after the request began that shows the item without that answer drops the write (ruling on Task 25b's I-2, Task 30b).
    @Test func anUndoBeforeA202WhoseRequestIsLostWaitsForASync() async throws {
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", offline = "Offline · last synced 14:20"
        let (f, outbox, t, _) = try await lostAfterUndo()
        #expect(f.strip == Strip(text: offline, undoable: false, tone: .neutral, target: poll, until: clock.now + 2))
        #expect(try f.sending == [poll] && outbox.all().isEmpty && f.queued.isEmpty && deletes(t).isEmpty)
        #expect(await f.answer(item(poll), key: "2", condition: nil, path: .screen) == .refused(line: "Answered 1 · ares-pipeline · Undo"))
        await f.undo()
        #expect(deletes(t).isEmpty, "an Undo already asked is not asked again, and reaches nothing older")
        f.holdsChanged([hold(holdId, .answer, poll, .held)])
        try await until { !f.sending.contains(poll) }
        #expect(deletes(t) == ["/v1/holds/\(holdId)"])
        f.holdsChanged([hold(holdId, .answer, poll, .cancelled)])
        #expect(deletes(t).count == 1 && f.sending.isEmpty)

        // The item's answer shows it held: the same.
        let (g, _, u, answerId) = try await lostAfterUndo()
        g.itemsChanged([heldAnswer(poll, answerId: answerId, holdId: holdId)])
        try await until { !g.sending.contains(poll) }
        #expect(deletes(u) == ["/v1/holds/\(holdId)"])

        // The item without that answer, by a sync a minute after the request: hera never had it, and the write goes, with no
        // DELETE.
        let (h, _, v, _) = try await lostAfterUndo()
        h.itemsChanged([item(poll)], serverTime: syncedAfter(61))
        #expect(h.sending.isEmpty && deletes(v).isEmpty)
        _ = await h.answer(item(poll), key: "2", condition: nil, path: .screen)
        #expect(posts(v).count == 3, "the poll takes an answer again")

        // Past its hold already, its receipt final: it can no longer be undone, its receipt settles it, and the strip says the
        // Undo came too late.
        let tooLate = Strip(text: "Too late to undo: already sent.", undoable: false, tone: .neutral, target: poll, until: clock.now + 2)
        let (k, _, w, id) = try await lostAfterUndo()
        k.itemsChanged([settled(poll, answerId: id, .recorded, "✓ Recorded")])
        #expect(k.sending.isEmpty && k.strip == tooLate && deletes(w).isEmpty)

        // Past its hold, its receipt not final yet: the strip says so at once, and the item stays `sending` until the receipt
        // settles it, whose own line then shows.
        let (m, _, x, sentId) = try await lostAfterUndo()
        m.itemsChanged([settled(poll, answerId: sentId, .sending, "Sending 1")])
        #expect(m.sending == [poll] && m.strip == tooLate && deletes(x).isEmpty)
        #expect(await m.answer(item(poll), key: "2", condition: nil, path: .screen) == .refused(line: "Answered 1 · ares-pipeline · Undo"))
        m.itemsChanged([settled(poll, answerId: sentId, .recorded, "✓ Recorded")])
        #expect(m.sending.isEmpty && m.strip?.text == "✓ Recorded" && deletes(x).isEmpty)
        #expect(Lines.tooLateToUndo == "Too late to undo: already sent.")
    }

    /// Ruling on Task 25b's I-2 (Task 30b): a write whose Undo waits for a sync is dropped only by a sync served at least 60 s
    /// after its request began that shows the item without that answer. A sync hera served before it took a slow request
    /// shows nothing of it yet, so an earlier one keeps the write, and so does a frame of the stream or a refresh that gives no
    /// `server_time`; the feed gives the item each time, changed or not. Without the bound, a request that never reached hera
    /// would keep its item `sending` until the app was relaunched.
    @Test func aLostUndoIsDroppedOnlyByASyncAMinuteAfterItsRequest() async throws {
        let (f, _, t, _) = try await lostAfterUndo()
        f.itemsChanged([item(poll)])
        #expect(f.sending == [poll], "no server_time keeps it")
        f.itemsChanged([item(poll)], serverTime: syncedAfter(30))
        #expect(f.sending == [poll], "a sync 30 s on keeps it")
        f.itemsChanged([item(poll)], serverTime: syncedAfter(59.999))
        #expect(f.sending == [poll], "a sync 59.999 s on keeps it")
        f.itemsChanged([item("qna:4a5b6c7d8e9f")], serverTime: syncedAfter(61))
        #expect(f.sending == [poll], "a sync that does not show the item keeps it")
        f.itemsChanged([item(poll)], serverTime: syncedAfter(60))
        #expect(f.sending.isEmpty && deletes(t).isEmpty, "a sync 60 s on drops it")
        #expect(f.strip?.text == "Offline · last synced 14:20", "the drop shows nothing new")

        // A request that began later is measured from its own start.
        let (g, _, u, _) = try await lostAfterUndo()
        clock.advance(120)
        let (h, _, v, _) = try await lostAfterUndo()
        g.itemsChanged([item(poll)], serverTime: syncedAfter(0))
        h.itemsChanged([item(poll)], serverTime: syncedAfter(0))
        #expect(g.sending.isEmpty && h.sending == [poll] && deletes(u).isEmpty && deletes(v).isEmpty)
    }

    /// The same for an answer from the outbox: taken back on its way and its request lost, it leaves the outbox, and its
    /// write waits for a sync.
    @Test func anOutboxAnswerUndoneOnItsWayWhoseRequestIsLostWaitsForASync() async throws {
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
        let (f, outbox, t) = try await queuedAnswer()
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        t.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: poll))
        let flushing = Task { await f.flush() }
        try await posted.arrived()
        await f.undo()
        posted.open()
        await flushing.value
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && f.sending == [poll])
        #expect(f.strip?.text == "Offline · last synced 14:20" && f.strip?.undoable == false)
        f.holdsChanged([hold(holdId, .answer, poll, .held)])
        try await until { f.sending.isEmpty }
        #expect(deletes(t) == ["/v1/holds/\(holdId)"])
    }

    /// `op` on `target`, undone before its 202, and its request lost on both listeners, with the DELETE of `holdId` scripted;
    /// `reported` is reported while the call is out. The flow, the transport, and what the write returned.
    func lostWriteAfterUndo(
        _ op: WriteOp, item target: Item?, path: String, holdId: String = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b",
        reported: [Hold] = []
    ) async throws -> (AnswerFlow, ScriptedTransport, FlowResult) {
        let t = ScriptedTransport()
        let posted = t.gate("POST", path)
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        t.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "read", target: poll))
        let (f, _, _) = try make(t)
        let writing = Task { await f.write(op, item: target) }
        try await posted.arrived()
        await f.undo()
        f.holdsChanged(reported)
        posted.open()
        return (f, t, await writing.value)
    }

    /// Ruling on F23: every held write that is not an answer takes the lost Undo's path. John undoes a Mark read, a Drop, a
    /// Digest or a batch read before its 202, and the request is lost: hera may hold it, so the Undo waits for a sync, the
    /// items of a Mark read or a batch `sending` till then, and the strip says the device is offline. A held hold of the
    /// write's op on its target, the same ids for a batch, any target for a Digest, placed by this device, is taken and its
    /// DELETE goes at once, also when it was reported while the call was out; a hold of another op, another target, another
    /// batch or another device is not. A sync served at least 60 s after the request that brought no such hold drops it,
    /// with no DELETE.
    @Test func anUndoBeforeA202OfAnyWriteWhoseRequestIsLostWaitsForASync() async throws {
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", notice = "page:0123456789abcdef0123456789abcdef"
        let offline = FlowResult.uncertain(line: "Offline · last synced 14:20")
        func held(_ op: HoldOp, _ target: String, targets: [String]? = nil, device: String = "7c1e2b9a40d3") -> Hold {
            Hold(holdId: holdId, deviceId: device, op: op, target: target, targets: targets, state: .held,
                 dueAt: WireTime(date: clock.now + 3), reason: nil)
        }

        let (f, t, result) = try await lostWriteAfterUndo(.read, item: item(notice), path: "/v1/items/\(notice)/read")
        #expect(result == offline && f.sending == [notice] && deletes(t).isEmpty)
        #expect(f.strip?.text == "Offline · last synced 14:20" && f.strip?.undoable == false)
        f.holdsChanged([held(.read, poll), held(.unread, notice), held(.read, notice, device: "0a1b2c3d4e5f")])
        #expect(f.sending == [notice] && deletes(t).isEmpty, "another target, op or device is not its hold")
        f.holdsChanged([held(.read, notice)])
        try await until { f.sending.isEmpty }
        #expect(deletes(t) == ["/v1/holds/\(holdId)"])

        // Reported while the call was out: the DELETE goes once the Undo waits.
        let (g, u, _) = try await lostWriteAfterUndo(
            .drop, item: item(stq), path: "/v1/items/\(stq)/drop", reported: [held(.drop, stq)])
        try await until { deletes(u).count == 1 }
        #expect(deletes(u) == ["/v1/holds/\(holdId)"] && g.sending.isEmpty)

        // A Digest's hold names the steward's chat, which the device does not know: any target of its op is its own.
        let (h, v, _) = try await lostWriteAfterUndo(.digest(steward: "nix-steward"), item: nil, path: "/v1/stewards/nix-steward/digest")
        h.holdsChanged([held(.digest, "chat:48d63b54-1793914207")])
        try await until { deletes(v).count == 1 }

        // A batch's hold names its ids, in any order; another batch's is not its own.
        let ids = [notice, "page:fedcba9876543210fedcba9876543210"]
        let (k, w, _) = try await lostWriteAfterUndo(.readBatch(ids), item: nil, path: "/v1/items/read")
        k.holdsChanged([held(.readBatch, notice, targets: [notice])])
        #expect(deletes(w).isEmpty && k.sending == Set(ids))
        k.holdsChanged([held(.readBatch, ids[1], targets: ids.reversed())])
        try await until { k.sending.isEmpty }
        #expect(deletes(w) == ["/v1/holds/\(holdId)"])

        // No hold of it by a sync a minute on: it goes, with no DELETE.
        let (m, x, _) = try await lostWriteAfterUndo(.read, item: item(notice), path: "/v1/items/\(notice)/read")
        m.holdsChanged([], serverTime: syncedAfter(59))
        #expect(m.sending == [notice])
        m.holdsChanged([], serverTime: syncedAfter(60))
        #expect(m.sending.isEmpty && deletes(x).isEmpty)
    }

    /// Ruling on Task 23's 2xx that cannot be read: hera took the write, so it is neither lost nor queued. It settles
    /// uncertain: C11.2's `Uncertain: check the session` for 2 s, with no Undo, since the device does not know the hold. An
    /// answer stays `sending` until a sync settles it by its receipt; a write with no receipt to wait for leaves `sending`.
    /// An answer from the outbox leaves it, hera having bound its id. A DELETE's 2xx says the hold was dropped, read or not.
    @Test func aTwoHundredTheDeviceCannotReadSettlesUncertain() async throws {
        let uncertain = "Uncertain: check the session", unreadable = #"{"hold_id": 7}"#
        let notice = "page:0123456789abcdef0123456789abcdef"
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: unreadable)
        t.on("POST", "/v1/items/\(notice)/read", status: 202, json: "")
        let (f, outbox, _) = try make(t)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .uncertain(line: uncertain))
        #expect(f.strip == Strip(text: uncertain, undoable: false, tone: .warning, target: poll, until: clock.now + 2))
        #expect(try f.sending == [poll] && outbox.all().isEmpty && f.queued.isEmpty)
        await f.undo()
        #expect(deletes(t).isEmpty, "no Undo")
        #expect(await f.write(.read, item: item(notice)) == .uncertain(line: uncertain))
        #expect(f.sending == [poll], "the Mark read leaves sending at once")
        let answerId = try firstAnswerId(t)
        f.itemsChanged([settled(poll, answerId: answerId, .recorded, "✓ Recorded")])
        #expect(f.sending.isEmpty && f.strip?.text == "✓ Recorded")

        // From the outbox: it leaves it, and waits for its receipt.
        let (g, kept, u) = try await queuedAnswer()
        u.on("POST", "/v1/items/\(poll)/answer", status: 202, json: unreadable)
        await g.flush()
        #expect(try kept.all().isEmpty && g.queued.isEmpty && g.sending == [poll] && g.strip?.text == uncertain)

        // A message from the outbox: it leaves it.
        let v = ScriptedTransport()
        v.on("POST", "/v1/chats/\(chat)/messages", status: 202, json: unreadable)
        let (h, messages, _) = try make(v)
        try queueMessage(messages)
        await h.flush()
        #expect(try messages.all().isEmpty && h.strip?.text == uncertain && h.strip?.undoable == false)

        // A DELETE whose 200 cannot be read dropped the hold all the same.
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
        let w = ScriptedTransport()
        w.on("POST", "/v1/items/\(notice)/read", status: 202, json: accepted(holdId, op: "read", target: notice))
        w.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: "not json")
        let (k, _, _) = try make(w)
        _ = await k.write(.read, item: item(notice))
        await k.undo()
        #expect(k.sending.isEmpty && k.strip == nil && deletes(w) == ["/v1/holds/\(holdId)"])
    }

    /// An Undo asked before a 2xx that cannot be read waits for a sync, as after a lost request: hera holds the answer, and
    /// once a sync shows its hold the DELETE goes.
    @Test func anUndoBeforeA202ThatCannotBeReadWaitsForASync() async throws {
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", uncertain = "Uncertain: check the session"
        let t = ScriptedTransport()
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: "[]")
        t.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: poll))
        let (f, _, _) = try make(t)
        let answering = Task { await f.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await posted.arrived()
        await f.undo()
        posted.open()
        #expect(await answering.value == .uncertain(line: uncertain))
        #expect(f.sending == [poll] && f.strip?.text == uncertain && f.strip?.undoable == false && deletes(t).isEmpty)
        let answerId = try firstAnswerId(t)
        f.itemsChanged([heldAnswer(poll, answerId: answerId, holdId: holdId)])
        try await until { f.sending.isEmpty }
        #expect(deletes(t) == ["/v1/holds/\(holdId)"])
    }

    /// Task 25b review 1, I-1: hera may report an answer's hold while the call that placed it is still out, by the hold or
    /// by the item's answer, and reports it next at its end. The answer keeps that hold, so that an Undo that then waits for
    /// a sync, after a lost request or a 2xx that cannot be read, takes it at once and its DELETE goes, whether John asked to
    /// undo before the hold was reported or after; for an answer from the outbox too.
    @Test func aHoldReportedWhileTheCallIsOutIsUndoneOnceTheUndoWaits() async throws {
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
        let lines = ["lost": "Offline · last synced 14:20", "unreadable": "Uncertain: check the session"]
        for reply in ["lost", "unreadable"] {
            for byItem in [false, true] {
                for undoFirst in [true, false] {
                    let label = "\(reply), \(byItem ? "the item" : "the hold") reported \(undoFirst ? "after" : "before") the Undo"
                    let t = ScriptedTransport()
                    let posted = t.gate("POST", "/v1/items/\(poll)/answer")
                    if reply == "lost" {
                        t.fail(.lan, with: .lost)
                        t.fail(.wg, with: .lost)
                    } else {
                        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: "[]")
                    }
                    t.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: poll))
                    let (f, _, _) = try make(t)
                    let answering = Task { await f.answer(item(poll), key: "1", condition: nil, path: .screen) }
                    try await posted.arrived()
                    let answerId = try firstAnswerId(t)
                    func reportHeld() {
                        if byItem {
                            f.itemsChanged([heldAnswer(poll, answerId: answerId, holdId: holdId)])
                        } else {
                            f.holdsChanged([hold(holdId, .answer, poll, .held)])
                        }
                    }
                    if undoFirst {
                        await f.undo()
                        reportHeld()
                    } else {
                        reportHeld()
                        await f.undo()
                    }
                    #expect(deletes(t).isEmpty, "\(label): nothing goes before the reply")
                    posted.open()
                    #expect(await answering.value == .uncertain(line: lines[reply] ?? ""), "\(label)")
                    try await until { !f.sending.contains(poll) }
                    #expect(deletes(t) == ["/v1/holds/\(holdId)"], "\(label)")
                }
            }
        }

        // From the outbox: the same, and the entry leaves it.
        let (g, outbox, u) = try await queuedAnswer()
        let flushed = u.gate("POST", "/v1/items/\(poll)/answer")
        u.fail(.lan, with: .lost)
        u.fail(.wg, with: .lost)
        u.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: poll))
        let flushing = Task { await g.flush() }
        try await flushed.arrived()
        await g.undo()
        g.holdsChanged([hold(holdId, .answer, poll, .held)])
        flushed.open()
        await flushing.value
        try await until { g.sending.isEmpty }
        #expect(try outbox.all().isEmpty && g.queued.isEmpty && deletes(u) == ["/v1/holds/\(holdId)"])
    }

    /// The hold an answer keeps while its call is out undoes nothing else (Task 25b review 1, I-1): without an Undo, a lost
    /// answer waits in the outbox under its id as before; a 202 that does come back names the hold its Undo's DELETE goes
    /// to, whatever hold was reported meanwhile; a held answer hold on another item, a held hold of another op on the item,
    /// or a hold the item names for another answer, is not kept, so the Undo waits for a sync, which drops the write when it
    /// shows the item without the answer; and an answer hold's end reported meanwhile is kept as an early end, by which the
    /// 202 that names it settles the write.
    @Test func aHoldReportedWhileTheCallIsOutUndoesNothingElse() async throws {
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", reported = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        let t = ScriptedTransport()
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        let (f, outbox, _) = try make(t)
        let answering = Task { await f.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await posted.arrived()
        f.holdsChanged([hold(reported, .answer, poll, .held)])
        posted.open()
        #expect(await answering.value == .queued)
        #expect(try outbox.all().map(\.id) == [firstAnswerId(t)] && f.queued == [poll] && deletes(t).isEmpty)

        let u = ScriptedTransport()
        let accepting = u.gate("POST", "/v1/items/\(poll)/answer")
        u.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(holdId))
        u.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: poll))
        let (g, _, _) = try make(u)
        let answered = Task { await g.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await accepting.arrived()
        g.holdsChanged([hold(reported, .answer, poll, .held)])
        await g.undo()
        accepting.open()
        #expect(await answered.value == .held(holdId: holdId))
        #expect(deletes(u) == ["/v1/holds/\(holdId)"] && g.sending.isEmpty)

        // A DELETE would wait at its gate, so a hold taken in error would keep the write from the sync that drops it.
        let v = ScriptedTransport()
        let lost = v.gate("POST", "/v1/items/\(poll)/answer"), deleting = v.gate("DELETE", "/v1/holds/")
        v.fail(.lan, with: .lost)
        v.fail(.wg, with: .lost)
        let (h, _, _) = try make(v)
        let undone = Task { await h.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await lost.arrived()
        await h.undo()
        h.holdsChanged([hold(reported, .answer, stq, .held), hold("9b2d7e4f-1a3c-4e5b-8d6f-7a8b9c0d1e2f", .read, poll, .held)])
        h.itemsChanged([heldAnswer(poll, answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", holdId: reported)])
        lost.open()
        #expect(await undone.value == .uncertain(line: "Offline · last synced 14:20"))
        #expect(h.sending == [poll])
        // Ruling on Task 25b's I-2 (Task 30b): only a sync served a minute after the request began drops the write.
        h.itemsChanged([item(poll)], serverTime: syncedAfter(60))
        #expect(h.sending.isEmpty && deletes(v).isEmpty)
        deleting.open()

        let w = ScriptedTransport()
        let ending = w.gate("POST", "/v1/items/\(poll)/answer")
        w.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(holdId))
        let (k, _, _) = try make(w)
        let settling = Task { await k.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await ending.arrived()
        k.holdsChanged([hold(holdId, .answer, poll, .dropped, reason: "Not sent: gateway restarted")])
        ending.open()
        #expect(await settling.value == .held(holdId: holdId))
        #expect(k.sending.isEmpty && k.strip?.text == "Not sent: gateway restarted")
    }

    /// Ruling on Task 25b's N-1 (Task 30b), the re-review's two probes: the device's own earlier hold on the item is never
    /// taken for a later answer. John answers (hera holds it as H1), undoes it (H1 cancelled) and answers again, and undoes that
    /// before its reply, which is lost or cannot be read; a lagging stream brings H1's placement and its cancellation while the
    /// second call is out, or after its reply. The flow remembers H1 as its own, so H1's DELETE goes once, and the second
    /// answer's own hold, H2, is the one undone when the stream brings it.
    @Test(arguments: ["unreadable", "lost"], [true, false])
    func theDevicesOwnEarlierHoldIsNeverTakenForALaterAnswer(_ reply: String, whileOut: Bool) async throws {
        let h1 = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", h2 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        let label = "\(reply), H1 reported \(whileOut ? "while the call is out" : "after the reply")"
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(h1))
        t.on("DELETE", "/v1/holds/\(h1)", status: 200, json: cancelledHold(h1, op: "answer", target: poll))
        let (f, _, _) = try make(t)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .held(holdId: h1))
        await f.undo()
        #expect(f.sending.isEmpty && deletes(t) == ["/v1/holds/\(h1)"])

        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        if reply == "lost" {
            t.fail(.lan, with: .lost)
            t.fail(.wg, with: .lost)
        } else {
            t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: "[]")
        }
        t.on("DELETE", "/v1/holds/\(h1)", status: 404, json: refusal("hold_not_found", "Nothing to undo."))
        t.on("DELETE", "/v1/holds/\(h2)", status: 200, json: cancelledHold(h2, op: "answer", target: poll))
        let answering = Task { await f.answer(item(poll), key: "2", condition: nil, path: .screen) }
        try await posted.arrived()
        await f.undo()
        let lagging = [hold(h1, .answer, poll, .held), hold(h1, .answer, poll, .cancelled)]
        if whileOut { f.holdsChanged(lagging) }
        posted.open()
        _ = await answering.value
        if !whileOut { f.holdsChanged(lagging) }
        #expect(f.sending == [poll], "\(label): the second answer still waits for a sync")
        f.holdsChanged([hold(h2, .answer, poll, .held)])
        try await until { f.sending.isEmpty }
        #expect(deletes(t) == ["/v1/holds/\(h1)", "/v1/holds/\(h2)"], "\(label)")
        #expect(f.strip?.text != "Nothing to undo.", "\(label)")
    }

    /// A held answer hold kept for an answer while its call is out, when it is not the device's own, is let go once its
    /// cancellation is reported: a write with no hold id has sent no DELETE, so a cancelled hold is not its own. The Undo that
    /// then waits for a sync takes the answer's own hold when it comes (ruling on Task 25b's N-1, Task 30b).
    @Test func aCancelledEndLetsGoOfTheHoldKeptForAnAnswerWhileItsCallIsOut() async throws {
        let other = "9b2d7e4f-1a3c-4e5b-8d6f-7a8b9c0d1e2f", own = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        let t = ScriptedTransport()
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: "[]")
        t.on("DELETE", "/v1/holds/\(other)", status: 404, json: refusal("hold_not_found", "Nothing to undo."))
        t.on("DELETE", "/v1/holds/\(own)", status: 200, json: cancelledHold(own, op: "answer", target: poll))
        let (f, _, _) = try make(t)
        let answering = Task { await f.answer(item(poll), key: "1", condition: nil, path: .screen) }
        try await posted.arrived()
        await f.undo()
        f.holdsChanged([hold(other, .answer, poll, .held)])
        f.holdsChanged([hold(other, .answer, poll, .cancelled)])
        posted.open()
        #expect(await answering.value == .uncertain(line: "Uncertain: check the session"))
        #expect(f.sending == [poll])
        f.holdsChanged([hold(own, .answer, poll, .held)])
        try await until { f.sending.isEmpty }
        #expect(deletes(t) == ["/v1/holds/\(own)"])
    }

    // MARK: The outbox's sends (§9.5, CC-18)

    /// The poll's answer and then, a second later, the steward question's, both queued.
    func twoQueued() async throws -> (AnswerFlow, Outbox, ScriptedTransport) {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost, times: 2); t.fail(.wg, with: .lost, times: 2)
        let (f, outbox, _) = try make(t)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        clock.advance(1)
        #expect(await f.answer(item(stq), key: "A", condition: nil, path: .screen) == .queued)
        return (f, outbox, t)
    }

    @Test func aRefusalOfTheItemRemovesItsEntryAndTheFlushGoesOn() async throws {
        let (f, outbox, t) = try await twoQueued()
        t.on("POST", "/v1/items/\(poll)/answer", status: 409, json: refusal("item_changed", "Item changed: look again."))
        t.on("POST", "/v1/items/\(stq)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", target: stq))
        await f.flush()
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && f.sending == [stq] && posts(t).count == 6)
    }

    @Test func anyOtherFailureKeepsEveryEntryAndEndsTheFlush() async throws {
        for (status, json) in [(403, refusal("device_pending", "Confirm the code on hera.")), (500, refusal("internal", "Gateway error: nothing sent.")),
                               (503, refusal("writes_disabled", "Answers paused on hera.")), (410, refusal("resync", "Too far behind: reloading."))] {
            let (f, outbox, t) = try await twoQueued()
            // The steward question's Queued strip, with its Undo, has gone, which the flush's line would not replace (ruling
            // on F10's strip guard).
            clock.advance(2)
            t.on("POST", "/v1/items/\(poll)/answer", status: status, json: json)
            await f.flush()
            #expect(try outbox.all().count == 2 && f.queued == [poll, stq] && f.sending.isEmpty && posts(t).count == 5, "\(status)")
            #expect(f.strip?.undoable == false && f.strip?.until == clock.now + 2, "\(status)")
        }
        // The re-review of slice C: as above, the Queued strip has gone first, so that the strip asserted is the flush's own.
        let (f, outbox, t) = try await twoQueued()
        clock.advance(2)
        t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        await f.flush()
        #expect(try outbox.all().count == 2 && posts(t).count == 6 && f.strip?.text == "Queued: sends when hera answers")
        #expect(f.strip?.undoable == false && f.strip?.until == clock.now + 2)
    }

    /// M11 and the ruling on F26: for each item in `sending` the flow carries the line its bar reads, from the oldest write on
    /// its way to it: `Sending {key}` for an answer, live or from the outbox, and for any other write its own line, the
    /// device's at the tap, then the 202's `receipt.text`, without the ` · Undo` the strip's button stands for. The line goes
    /// when the item leaves `sending`.
    @Test func theFlowCarriesTheBarsLineForEachItemOnItsWay() async throws {
        let notice = "page:0123456789abcdef0123456789abcdef", read = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        let t = ScriptedTransport()
        let answered = t.gate("POST", "/v1/items/\(poll)/answer"), marked = t.gate("POST", "/v1/items/\(notice)/read")
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        let receipt = #"{"state": "held", "code": null, "text": "Marked read · director (hera) · Undo", "at": null}"#
        t.on("POST", "/v1/items/\(notice)/read", status: 202, json: accepted(read, op: "read", target: notice, receipt: receipt))
        let (f, _, _) = try make(t)
        let answering = Task { await f.answer(item(poll), key: "2", condition: nil, path: .screen) }
        try await answered.arrived()
        let marking = Task { await f.write(.read, item: item(notice)) }
        try await marked.arrived()
        #expect(f.sendingLines == [poll: "Sending 2", notice: "Marked read · director"])
        marked.open()
        _ = await marking.value
        #expect(f.sendingLines[notice] == "Marked read · director (hera)", "the 202's receipt, without its Undo")
        answered.open()
        _ = await answering.value
        f.holdsChanged([hold(read, .read, notice, .applied)])
        #expect(f.sending == [poll] && f.sendingLines == [poll: "Sending 2"])

        // From the outbox: `Sending {key}`, not its offline line.
        let (g, _, u) = try await queuedAnswer()
        clock.advance(2)
        let flushed = u.gate("POST", "/v1/items/\(poll)/answer")
        u.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        let flushing = Task { await g.flush() }
        try await flushed.arrived()
        #expect(g.sendingLines == [poll: "Sending 1"] && g.strip?.text == "Sending 1, given 14:20 offline")
        flushed.open()
        await flushing.value
    }

    /// M12: a second answer to an item whose answer waits for review is refused with that answer's line under `Not sent
    /// ({n}) · Review`, not `Queued: sends when hera answers`, which it will not.
    @Test func aSecondAnswerToAnItemWaitingForReviewNamesItsReviewLine() async throws {
        let (f, _, t) = try await queuedAnswer()
        #expect(await f.answer(item(poll), key: "2", condition: nil, path: .screen) == .refused(line: "Queued: sends when hera answers"))
        clock.advance(600)
        #expect(await f.answer(item(poll), key: "2", condition: nil, path: .screen) == .refused(line: "Answer 1, given 14:20 offline"))
        #expect(f.queued == [poll] && posts(t).count == 2)
    }

    /// A 503 of C11.1's that names `args`.
    func paused(_ code: String, _ reason: String, args: String) -> String {
        #"{"error": {"code": "\#(code)", "reason": "\#(reason)", "args": \#(args), "retry_after_s": null}}"#
    }

    /// A health that reports `down` unreachable and `paused` paused, every other host reachable.
    func health(down: [String] = [], up: [String] = [], paused: [String] = []) -> Health {
        let hosts = down.map { HostHealth(host: $0, reachable: false, since: nil, openItems: 0, blockingItems: 0) }
            + up.map { HostHealth(host: $0, reachable: true, since: nil, openItems: 0, blockingItems: 0) }
        let writes = Writes(
            enabled: true, killSwitch: false, breaker: Breaker(tripped: false, since: nil, cause: nil),
            paused: paused.map { PausedPath(path: $0, cause: "router_drift", since: nil) })
        return Health(at: nil, gateway: nil, scanner: nil, hosts: hosts, sources: nil, writes: writes, routerCopy: nil,
                      notifier: nil, executors: nil, builds: nil, reconciliation: nil)
    }

    /// Ruling on F10: a 503 that concerns only its target, `host_unreachable`, `target_paused` or `router_drift`, keeps its
    /// entry, and the flush passes over it and every later entry in the scope it names, its item's host, its item's session,
    /// or the write path, and goes on to the next. The entries passed over keep their order, a chat's messages too. A scope
    /// comes back once the health reports it back after reporting it down, or at the next foreground; a health that only
    /// repeats itself brings nothing back. Any other 503 still ends the flush.
    @Test func aRefusalForItsTargetPassesOverItsScopeAndTheFlushGoesOn() async throws {
        let clioPoll = "qna:c1c2c3c4c5c6", nix = "stq:nix-steward:nix-4", hold = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
        let store = try InboxStore.inMemory()
        // The clio poll asks in the poll's session, so that a pause of that session reaches it.
        let clio = item(clioPoll) { $0.asker.sessionId = "0a1b2c3d-1794000000" }
        try store.upsert(items: [item(poll), item(stq), item(nix), clio, item(chat)])
        let t = ScriptedTransport(), knobs = Knobs(.offline(lastSynced: clock.now))
        let (f, outbox, _) = try make(t, store: store, knobs: knobs)
        for (target, key) in [(clio, "1"), (item(poll), "1"), (item(stq), "A")] {
            #expect(await f.answer(target, key: key, condition: nil, path: .screen) == .queued)
            clock.advance(1)
        }
        try queueMessage(outbox, "first", id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10")
        clock.advance(1)
        try queueMessage(outbox, "second", id: "1a9f6b63-4d2e-4c9f-8b88-6e3d9f2a7c21")
        knobs.connection = .live(lastHeard: clock.now)
        func posted(_ path: String) -> Int { posts(t).filter { $0.path == path }.count }
        let clioPath = "/v1/items/\(clioPoll)/answer", pollPath = "/v1/items/\(poll)/answer"
        let stqPath = "/v1/items/\(stq)/answer", chatPath = "/v1/chats/\(chat)/messages"

        // clio is unreachable: its entry stays, and the rest go on; the discussion path is paused, so the chat's first message
        // stays and its second is not sent before it.
        t.on("POST", clioPath, status: 503, json: paused("host_unreachable", "clio unreachable: answer when it is back.", args: #"{"host": "clio"}"#))
        t.on("POST", pollPath, status: 202, json: accepted(hold))
        t.on("POST", stqPath, status: 202, json: accepted("4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", target: stq))
        t.on("POST", chatPath, status: 503, json: paused("router_drift", "Answers paused on discussion until you approve the refresh.", args: #"{"path": "discussion"}"#))
        await f.flush()
        #expect(posted(clioPath) == 1 && posted(pollPath) == 1 && posted(stqPath) == 1 && posted(chatPath) == 1)
        #expect(try outbox.all().map(\.target) == [clioPoll, chat, chat] && f.queued == [clioPoll])

        // A health that says clio is reachable, as it did before, brings nothing back; nor does the path still paused.
        f.healthChanged(health(up: ["clio"], paused: ["discussion"]))
        await f.flush()
        #expect(posted(clioPath) == 1 && posted(chatPath) == 1, "both scopes are still passed over")
        // clio reported down, then back: its entry goes; the path no longer paused: the chat's messages go, in their order.
        f.healthChanged(health(down: ["clio"], paused: ["discussion"]))
        f.healthChanged(health(up: ["clio"], paused: ["discussion"]))
        t.on("POST", clioPath, status: 202, json: accepted("5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e", target: clioPoll))
        t.on("POST", chatPath, status: 202, json: accepted("7e4f1c3a-0d5f-4b8c-9e3a-4f5b6c7d8e9f", op: "message", target: chat))
        await f.flush()
        #expect(posted(clioPath) == 2 && posted(chatPath) == 1, "the path is still paused")
        f.healthChanged(health())
        await f.flush()
        let texts = posts(t).filter { $0.path == chatPath }.map { body($0)["text"] as? String }
        #expect(try texts == ["first", "first", "second"] && outbox.all().isEmpty)

        // A session paused: the poll's session reaches the clio poll, whatever its host; the next foreground brings it back.
        let u = ScriptedTransport(), again = Knobs(.offline(lastSynced: clock.now))
        let (g, kept, _) = try make(u, store: store, knobs: again)
        for target in [item(poll), clio, item(stq)] {
            _ = await g.answer(target, key: target.id == stq ? "A" : "1", condition: nil, path: .screen)
            clock.advance(1)
        }
        again.connection = .live(lastHeard: clock.now)
        u.on("POST", pollPath, status: 503, json: paused("target_paused", "Answers to ares-pipeline paused after a refusal: check the pane.", args: #"{"title": "ares-pipeline"}"#))
        u.on("POST", stqPath, status: 202, json: accepted(hold, target: stq))
        await g.flush()
        #expect(try posts(u).map(\.path) == [pollPath, stqPath] && kept.all().map(\.target) == [poll, clioPoll])
        g.cameToFront()
        u.on("POST", pollPath, status: 503, json: paused("writes_disabled", "Answers paused on hera.", args: "{}"))
        await g.flush()
        #expect(posts(u).map(\.path) == [pollPath, stqPath, pollPath], "any other 503 ends the flush")
    }

    /// Ruling on F10's strip guard: a flush's strip and its outcomes, and an Undo's late refusal or offline line, never
    /// replace a newer write's live Undo strip, and that strip's Undo still undoes its own write.
    @Test func aFlushOrALateUndoLineLeavesANewerWritesUndoStripAlone() async throws {
        let live = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", flushed = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        let clioPoll = "qna:c1c2c3c4c5c6", clioPath = "/v1/items/\(clioPoll)/answer"
        let store = try InboxStore.inMemory()
        try store.upsert(items: [item(clioPoll)])
        let t = ScriptedTransport(), knobs = Knobs(.offline(lastSynced: clock.now))
        let (f, _, _) = try make(t, store: store, knobs: knobs)
        #expect(await f.answer(item(clioPoll), key: "1", condition: nil, path: .screen) == .queued)
        clock.advance(3)
        knobs.connection = .live(lastHeard: clock.now)
        t.on("POST", "/v1/items/\(stq)/answer", status: 202, json: accepted(live, target: stq, due: "2026-11-07T22:20:14.000Z"))
        t.on("DELETE", "/v1/holds/\(live)", status: 200, json: cancelledHold(live, op: "answer", target: stq))
        #expect(await f.answer(item(stq), key: "A", condition: nil, path: .screen) == .held(holdId: live))
        let shown = try #require(f.strip)
        #expect(shown.undoable && shown.holdId == live)

        t.on("POST", clioPath, status: 503, json: paused("host_unreachable", "clio unreachable: answer when it is back.", args: #"{"host": "clio"}"#))
        await f.flush()
        #expect(f.strip == shown, "a refusal of the flush's")
        f.cameToFront()
        t.on("POST", clioPath, status: 202, json: accepted(flushed, target: clioPoll, due: "2026-11-07T22:20:12.000Z"))
        await f.flush()
        #expect(f.strip == shown, "the flush's own strip")
        await f.undo()
        #expect(deletes(t) == ["/v1/holds/\(live)"], "the strip's Undo undoes the write it shows")

        // An Undo's late refusal and its lost DELETE leave a newer write's strip alone.
        for reply in ["refused", "lost"] {
            let u = ScriptedTransport(), first = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e"
            u.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(first, due: "2026-11-07T22:20:14.000Z"))
            u.on("POST", "/v1/items/\(stq)/answer", status: 202, json: accepted(live, target: stq, due: "2026-11-07T22:20:14.000Z"))
            u.on("DELETE", "/v1/holds/\(first)", status: 409, json: refusal("hold_applied", "Too late to undo: already sent."))
            let deleting = u.gate("DELETE", "/v1/holds/\(first)")
            let (g, _, _) = try make(u)
            _ = await g.answer(item(poll), key: "1", condition: nil, path: .screen)
            let undoing = Task { await g.undo() }
            try await deleting.arrived()
            _ = await g.answer(item(stq), key: "A", condition: nil, path: .screen)
            let newer = try #require(g.strip)
            if reply == "lost" {
                // The DELETE held at its gate meets these once it is let go.
                u.fail(.lan, with: .lost)
                u.fail(.wg, with: .lost)
            }
            deleting.open()
            _ = await undoing.value
            #expect(g.strip == newer && newer.holdId == live, "\(reply)")
        }
    }

    /// M32: the flush passes over an entry already on its way, as one John sent from the review a moment before, whose
    /// entry stays in the outbox until its 202: it never goes twice.
    @Test func theFlushPassesOverAnEntryTheReviewHasOnItsWay() async throws {
        let t = ScriptedTransport(), knobs = Knobs(.offline(lastSynced: clock.now))
        let (f, outbox, _) = try make(t, knobs: knobs)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        let id = try #require(try outbox.all().first?.id)
        knobs.connection = .live(lastHeard: clock.now)
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        let reviewing = Task { await f.sendFromReview(id) }
        try await posted.arrived()
        await f.flush()
        #expect(posts(t).count == 1, "the flush sends nothing for it")
        posted.open()
        #expect(try heldId(await reviewing.value) != nil && posts(t).count == 1 && outbox.all().isEmpty)
    }

    @Test func theFlushSaysWhatItSendsAndWaitsOutRetryAfter() async throws {
        let (f, outbox, t) = try await queuedAnswer()
        let id = try #require(try outbox.all().first?.id)
        t.on("POST", "/v1/items/\(poll)/answer", status: 429, json: refusal("rate_limited", "Too many requests: wait 5 s.", retryAfter: "5"))
        await f.flush()
        #expect(f.strip?.text == "Too many requests: wait 5 s.")
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        clock.advance(4); await f.flush()
        #expect(posts(t).count == 3, "not before retry_after_s")
        clock.advance(1)
        // Ruling on timing in tests (Task 25b): a gate holds the POST while the strip is read, where a sleep raced a delay.
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        let flushing = Task { await f.flush() }
        try await posted.arrived()
        #expect(f.strip == Strip(text: "Sending 1, given 14:20 offline", undoable: true, tone: .neutral, target: poll, until: nil))
        posted.open()
        await flushing.value
        #expect(try posts(t).count == 4 && body(posts(t)[3])["answer_id"] as? String == id && outbox.all().isEmpty && f.sending == [poll])
        f.itemsChanged([settled(poll, answerId: id, .recorded, "✓ Recorded")])
        #expect(f.sending.isEmpty && f.strip?.text == "✓ Recorded")
    }

    @Test func anAnswerUndoneOnItsWayFromTheOutboxDoesNotWaitAgain() async throws {
        let (f, outbox, t) = try await queuedAnswer()
        t.on("POST", "/v1/items/\(poll)/answer", status: 503, json: refusal("writes_disabled", "Answers paused on hera."))
        // Ruling on timing in tests (Task 25b): a gate holds the POST, so the Undo lands while it is on its way.
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        let flushing = Task { await f.flush() }
        try await posted.arrived()
        await f.undo()
        posted.open()
        await flushing.value
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && f.sending.isEmpty && f.strip == nil && posts(t).count == 3)
    }

    /// Ruling on Task 25b's M-1 (Task 30b): an answer John undid never goes from the outbox. The Undo of a queued answer takes
    /// its entry out; when the store keeps the entry, the flow remembers the answer as undone for the pairing's life, and a
    /// later flush sends nothing for it, and takes it out once the store lets it.
    @Test func aQueuedAnswerJohnUndidNeverGoesFromTheOutbox() async throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, outbox, _) = try make(t, store: store)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        _ = try InboxStoreContractTests.sql(path, Self.keepEntries)
        await f.undo()
        #expect(try outbox.all().count == 1 && f.queued == [poll], "the store kept it")
        clock.advance(3)
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        await f.flush()
        #expect(posts(t).count == 2, "the flush sends nothing for it")
        _ = try InboxStoreContractTests.sql(path, Self.keepNoMore)
        await f.flush()
        // Ruling on F8: the answer's call was lost, so its Undo waits for a sync, its item `sending` till then.
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && posts(t).count == 2 && f.sending == [poll])
    }

    /// Ruling on Task 30b's review (Task 35b): an answer John undid is not sent from the review either. Send under `Not sent
    /// ({n}) · Review` is refused with `Nothing to send.` and sends nothing for it, and its entry leaves once the store lets it.
    @Test func anAnswerJohnUndidIsNotSentFromTheReview() async throws {
        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, outbox, _) = try make(t, store: store)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        let id = try #require(try outbox.all().first?.id)
        _ = try InboxStoreContractTests.sql(path, Self.keepEntries)
        await f.undo()
        #expect(try outbox.all().count == 1 && f.queued == [poll], "the store kept it")
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        _ = try InboxStoreContractTests.sql(path, Self.keepNoMore)
        #expect(await f.sendFromReview(id) == .refused(line: "Nothing to send."))
        // Ruling on F8: the answer's call was lost, so its Undo waits for a sync, its item `sending` till then.
        #expect(try posts(t).count == 2 && outbox.all().isEmpty && f.queued.isEmpty && f.sending == [poll])
    }

    /// The same for an answer from the outbox that John undid on its way (ruling on Task 25b's M-1, Task 30b): its entry
    /// leaves at the Undo, and when the store keeps it and the request is lost, the next flush does not send it again, so that
    /// a sync showing the first request held cannot have the stale Undo delete an answer sent anew.
    @Test func anOutboxAnswerJohnUndidOnItsWayIsNotSentAgain() async throws {
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
        let (f, outbox, t) = try await queuedAnswer()
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(holdId))
        t.on("DELETE", "/v1/holds/\(holdId)", status: 200, json: cancelledHold(holdId, op: "answer", target: poll))
        let flushing = Task { await f.flush() }
        try await posted.arrived()
        await f.undo()
        #expect(try outbox.all().isEmpty && f.queued.isEmpty, "the entry leaves at the Undo")
        posted.open()
        await flushing.value
        #expect(deletes(t) == ["/v1/holds/\(holdId)"] && f.sending.isEmpty)

        let (store, path, directory) = try onDisk()
        defer { try? FileManager.default.removeItem(at: directory) }
        let u = ScriptedTransport(); u.fail(.lan, with: .lost); u.fail(.wg, with: .lost)
        let (g, kept, _) = try make(u, store: store)
        #expect(await g.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        let flushed = u.gate("POST", "/v1/items/\(poll)/answer")
        u.fail(.lan, with: .lost)
        u.fail(.wg, with: .lost)
        _ = try InboxStoreContractTests.sql(path, Self.keepEntries)
        let resending = Task { await g.flush() }
        try await flushed.arrived()
        await g.undo()
        flushed.open()
        await resending.value
        #expect(try kept.all().count == 1 && g.sending == [poll], "the store kept it, and the write waits for a sync")
        clock.advance(3)
        u.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted(holdId))
        await g.flush()
        #expect(posts(u).count == 4, "the next flush does not send it again")
    }

    @Test func anOldAnswerGoesOnlyOnJohnsTap() async throws {
        let (f, outbox, t) = try await queuedAnswer()
        let id = try #require(try outbox.all().first?.id)
        clock.advance(600)
        await f.flush()
        #expect(try posts(t).count == 2 && outbox.review(now: WireTime(date: clock.now)).map(\.id) == [id])
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due: "2026-11-07T22:30:08.000Z"))
        #expect(await f.sendFromReview(id) == .held(holdId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        let sent = body(try #require(posts(t).last))
        #expect(sent["answer_id"] as? String == id && sent["outbox"] as? Bool == true && sent["given_at"] as? String == "2026-11-07T22:20:05.000Z")
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && f.sending == [poll])
        #expect(await f.sendFromReview(id) == .refused(line: "Nothing to send."))
    }

    /// John's Discard under `Not sent ({n}) · Review` (§9.5; the stream screen's sheet, Task 32) takes the answer out of the
    /// outbox unsent, and its item is no longer queued, so that it can be answered again. An answer sent from the review a
    /// moment before, still on its way, stays: it may reach hera.
    @Test func anOldAnswerJohnDiscardsNeverGoesAndItsItemCanBeAnsweredAgain() async throws {
        let (f, outbox, t) = try await queuedAnswer()
        let id = try #require(try outbox.all().first?.id)
        clock.advance(600)
        #expect(f.queued == [poll])
        #expect(f.discardFromReview(id))
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && posts(t).count == 2)
        #expect(!f.discardFromReview(id), "nothing is left to discard")
        await f.flush()
        #expect(posts(t).count == 2, "a discarded answer never goes")
        try queueMessage(outbox)
        #expect(try !f.discardFromReview("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10") && outbox.all().count == 1, "a message is no answer")

        let (g, kept, u) = try await queuedAnswer()
        let other = try #require(try kept.all().first?.id)
        clock.advance(600)
        u.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due: "2026-11-07T22:40:08.000Z"))
        let posted = u.gate("POST", "/v1/items/\(poll)/answer")
        let sending = Task { await g.sendFromReview(other) }
        try await posted.arrived()
        #expect(try !g.discardFromReview(other) && kept.all().map(\.id) == [other] && g.queued == [poll])
        posted.open()
        #expect(await sending.value == .held(holdId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        #expect(try kept.all().isEmpty && g.queued.isEmpty)
    }

    // MARK: The outbox's messages, and text put back (rulings on Task 23's due messages and on text put back, Task 25b)

    /// One text the flow put back into a chat, through `putBack`.
    struct PutBack: Equatable {
        let chatId: String
        let text: String
        let line: String?
    }

    /// What `putBack` was given, and what it answers: whether a chat's model took the text.
    @MainActor final class PutBacks {
        var calls: [PutBack] = []
        var taken = true
    }

    /// `putBacks` as the flow's `putBack`, as `InboxApp` sets it.
    func route(_ f: AnswerFlow, to putBacks: PutBacks) {
        f.putBack = { chatId, text, line in
            putBacks.calls.append(PutBack(chatId: chatId, text: text, line: line))
            return putBacks.taken
        }
    }

    /// The chat's message `text` in the outbox under `id`, given now with a hold of 6 s.
    func queueMessage(_ outbox: Outbox, _ text: String = "Keep it greppable.", id: String = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10")
        throws
    {
        try outbox.enqueueMessage(chat: item(chat), messageId: id, text: text, givenAt: WireTime(date: clock.now), holdMs: 6000)
    }

    /// A due message goes as its own body, `MessageBody`, with no `outbox` key: under its stored `message_id` and with its
    /// stored `hold_ms`, whatever the setting now says, to its chat. hera's 202 takes it out of the outbox and is tracked as
    /// a fresh send's is: `Message to {title} · Undo` until the hold's `due_at`. Its Undo puts the text back into its chat,
    /// with no line.
    @Test func aDueMessageGoesUnderItsIdAndItsHoldAndItsUndoPutsItBack() async throws {
        let hold = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
        let t = ScriptedTransport()
        t.on("POST", "/v1/chats/\(chat)/messages", status: 202, json: accepted(hold, op: "message", target: chat))
        t.on("DELETE", "/v1/holds/\(hold)", status: 200, json: cancelledHold(hold, op: "message", target: chat))
        let (f, outbox, _) = try make(t), putBacks = PutBacks()
        route(f, to: putBacks)
        try queueMessage(outbox)
        await f.flush()
        let sent = try #require(posts(t).first)
        #expect(posts(t).count == 1 && sent.path == "/v1/chats/\(chat)/messages")
        #expect(String(decoding: sent.body, as: UTF8.self)
            == #"{"as_command":false,"confirm":null,"hold_ms":6000,"message_id":"\#(id)","shown_message_id":null,"text":"Keep it greppable."}"#)
        #expect(try outbox.all().isEmpty && f.queued.isEmpty && f.sending.isEmpty)
        // The strip names the message's hold (ruling on Task 34's Undo, Task 35b).
        #expect(f.strip == Strip(text: "Message to ingest-worker-3 · Undo", undoable: true, tone: .neutral, target: chat,
                                 until: WireTime(string: "2026-11-07T22:20:08.000Z")!.date, holdId: hold))
        await f.undo()
        #expect(deletes(t) == ["/v1/holds/\(hold)"] && f.strip == nil)
        #expect(putBacks.calls == [PutBack(chatId: chat, text: "Keep it greppable.", line: nil)])
        #expect(await f.sendFromReview(id) == .refused(line: "Nothing to send.") && posts(t).count == 1)
    }

    /// A due message carries what its entry kept from the tap (C3.4): the `shown_message_id` it was enqueued with.
    @Test func aDueMessageCarriesTheMessageNamedAtItsTap() async throws {
        let hold = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
        let t = ScriptedTransport()
        t.on("POST", "/v1/chats/\(chat)/messages", status: 202, json: accepted(hold, op: "message", target: chat))
        let (f, outbox, _) = try make(t)
        try outbox.enqueueMessage(chat: item(chat), messageId: id, text: "Keep it greppable.", givenAt: WireTime(date: clock.now),
                                  holdMs: 6000, shownMessageId: "m-999")
        await f.flush()
        #expect(String(decoding: try #require(posts(t).first).body, as: UTF8.self)
            == #"{"as_command":false,"confirm":null,"hold_ms":6000,"message_id":"\#(id)","shown_message_id":"m-999","text":"Keep it greppable."}"#)
    }

    /// A message hera refuses for itself (400, 404, 409, 413, 422) leaves the outbox, and its text goes back to its chat with
    /// `Not sent · Send`; the strip shows hera's reason, and the flush goes on. Any other refusal, or a call no listener
    /// answers, keeps it in the outbox, puts nothing back, and ends the flush.
    @Test func aMessageRefusedForItselfGoesBackToItsChatAndAnyOtherFailureKeepsIt() async throws {
        for status in [400, 404, 409, 413, 422] {
            let t = ScriptedTransport()
            t.on("POST", "/v1/chats/\(chat)/messages", status: status, json: refusal("text_too_long", "Too long: at most 4000 characters."))
            t.on("POST", "/v1/items/\(stq)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", target: stq))
            let (f, outbox, _) = try make(t), putBacks = PutBacks()
            route(f, to: putBacks)
            try queueMessage(outbox)
            clock.advance(1)
            try outbox.enqueueAnswer(item: item(stq), key: "A", condition: nil, path: .screen, answerId: Ids.newUUID(),
                                     givenAt: WireTime(date: clock.now), holdMs: 3000)
            await f.flush()
            #expect(putBacks.calls == [PutBack(chatId: chat, text: "Keep it greppable.", line: "Not sent · Send")], "\(status)")
            #expect(try outbox.all().isEmpty && posts(t).count == 2 && f.sending == [stq], "\(status): the flush goes on")
        }
        for (status, code) in [(401, "signature_stale"), (403, "device_pending"), (429, "rate_limited"), (500, "internal"),
                               (503, "writes_disabled")] {
            let t = ScriptedTransport()
            t.on("POST", "/v1/chats/\(chat)/messages", status: status, json: refusal(code, "Answers paused on hera."))
            let (f, outbox, _) = try make(t), putBacks = PutBacks()
            route(f, to: putBacks)
            try queueMessage(outbox)
            clock.advance(1)
            try outbox.enqueueAnswer(item: item(stq), key: "A", condition: nil, path: .screen, answerId: Ids.newUUID(),
                                     givenAt: WireTime(date: clock.now), holdMs: 3000)
            await f.flush()
            #expect(putBacks.calls.isEmpty && posts(t).count == 1 && f.sending.isEmpty, "\(status): the flush ends")
            #expect(try outbox.all().count == 2 && f.strip?.text == "Answers paused on hera." && f.strip?.undoable == false, "\(status)")
        }
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, outbox, _) = try make(t), putBacks = PutBacks()
        route(f, to: putBacks)
        try queueMessage(outbox)
        await f.flush()
        #expect(try putBacks.calls.isEmpty && outbox.all().count == 1 && f.strip?.text == "Queued: sends when hera answers")
    }

    /// With no open chat to take it, `putBack` unset or answering false, the flow puts the text into the chat's stored
    /// draft itself, before the words the draft keeps, on a line of their own.
    @Test func textNoOpenChatTakesGoesToItsStoredDraft() async throws {
        for taken in [nil, false] {
            let store = try InboxStore.inMemory()
            let t = ScriptedTransport()
            t.on("POST", "/v1/chats/\(chat)/messages", status: 422, json: refusal("empty_text", "Nothing to send."))
            let (f, outbox, _) = try make(t, store: store), putBacks = PutBacks()
            if let taken {
                putBacks.taken = taken
                route(f, to: putBacks)
            }
            try store.setDraft("And the 2025 archive.", chatId: chat)
            try queueMessage(outbox)
            await f.flush()
            #expect(try store.draft(chatId: chat) == "Keep it greppable.\nAnd the 2025 archive.", "\(String(describing: taken))")
            #expect(try putBacks.calls.count == (taken == nil ? 0 : 1) && outbox.all().isEmpty)
        }
    }

    /// Ruling on entries that cannot be sent (Task 25b): an answer entry missing its key, its path or its digest is taken
    /// out of the outbox at the flush, with nothing shown, so that its item is not queued for ever, and the flush goes on.
    /// The stored `hold_ms` is what a flushed answer sends, whatever the setting says now.
    @Test func anAnswerEntryThatCannotBeSentLeavesTheOutbox() async throws {
        for field in ["key", "path", "display_digest"] {
            let (store, path, directory) = try onDisk()
            defer { try? FileManager.default.removeItem(at: directory) }
            let t = ScriptedTransport()
            t.on("POST", "/v1/items/\(stq)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", target: stq))
            let outbox = Outbox(store: store), broken = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
            try outbox.enqueueAnswer(item: item(poll), key: "1", condition: nil, path: .screen, answerId: broken,
                                     givenAt: WireTime(date: clock.now), holdMs: 3000)
            clock.advance(1)
            try outbox.enqueueAnswer(item: item(stq), key: "A", condition: nil, path: .screen, answerId: Ids.newUUID(),
                                     givenAt: WireTime(date: clock.now), holdMs: 6000)
            _ = try InboxStoreContractTests.sql(path, "UPDATE outbox SET json = json_remove(json, '$.\(field)') WHERE id = '\(broken)'")
            let (f, kept, _) = try make(t, store: store)
            #expect(f.queued == [poll, stq], "\(field)")
            await f.flush()
            let sent = try #require(posts(t).first)
            #expect(posts(t).count == 1 && sent.path == "/v1/items/\(stq)/answer" && body(sent)["hold_ms"] as? Int == 6000, "\(field)")
            #expect(try kept.all().isEmpty && f.queued.isEmpty && f.sending == [stq], "\(field)")
            #expect(f.strip?.text == "Sending A, given 14:20 offline", "\(field)")
        }
    }

    // MARK: The lines

    /// While the strip offers Undo, the line it draws leaves off the ` · Undo` its button stands for, so that Undo shows once;
    /// any other line is drawn as it stands (ruling on Task 33's strip, Task 35b).
    @Test func theStripsLineLeavesOffTheUndoItsButtonStandsFor() async throws {
        func strip(_ text: String, undoable: Bool) -> Strip {
            Strip(text: text, undoable: undoable, tone: .neutral, target: poll, until: nil)
        }
        #expect(strip("Answered 1 · ares-pipeline · Undo", undoable: true).line == "Answered 1 · ares-pipeline")
        #expect(strip("Marked read: 2 notices · Undo", undoable: true).line == "Marked read: 2 notices")
        #expect(strip("Answered 1 · ares-pipeline · Undo", undoable: false).line == "Answered 1 · ares-pipeline · Undo")
        #expect(strip("Queued: sends when hera answers", undoable: true).line == "Queued: sends when hera answers")
        #expect(strip("✓ Recorded", undoable: false).line == "✓ Recorded")
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        let (f, _, _) = try make(t)
        _ = await f.answer(item(poll), key: "1", condition: nil, path: .screen)
        #expect(f.strip?.text == "Answered 1 · ares-pipeline · Undo" && f.strip?.line == "Answered 1 · ares-pipeline")
    }

    /// Ruling on Task 35b's strip and hera's `receipt.text`: the strip drops exactly the trailing ` · Undo` segment of a held
    /// receipt's line while it draws the Undo button, for hera's own text as for the device's templates, and trims nothing else
    /// of it: a ` · Undo` that is not the last segment stays, and a text that does not end in it is drawn as hera sent it.
    @Test func theStripDropsOnlyTheTrailingUndoSegmentOfHerasOwnReceiptText() async throws {
        func held(_ text: String) -> String {
            #"{"state": "held", "code": null, "text": "\#(text)", "at": null}"#
        }
        for (sent, drawn) in [
            ("Answered 1 · Undo", "Answered 1"),
            ("Answered 1 · Undo · ares-pipeline", "Answered 1 · Undo · ares-pipeline"),
            ("Answered 1 · Undo · Undo", "Answered 1 · Undo"),
            ("Answered 1 · undo", "Answered 1 · undo"),
            ("Answered 1 ·Undo", "Answered 1 ·Undo"),
        ] {
            let t = ScriptedTransport()
            t.on("POST", "/v1/items/\(poll)/answer", status: 202,
                 json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", receipt: held(sent)))
            let (f, _, _) = try make(t)
            _ = await f.answer(item(poll), key: "1", condition: nil, path: .screen)
            #expect(f.strip?.text == sent, "hera's text is kept as it was sent")
            #expect(f.strip?.undoable == true && f.strip?.line == drawn, "\(sent)")
        }
    }

    @Test func theHoldAndTheStripsLines() {
        #expect(HoldPolicy.holdMs(seconds: -1, voiceOver: true) == 0 && HoldPolicy.holdMs(seconds: 5, voiceOver: false) == 5000)
        #expect(HoldPolicy.holdMs(seconds: 6, voiceOver: false) == 5000 && HoldPolicy.holdMs(seconds: 4, voiceOver: true) == 8000)
        #expect(Lines.answered(key: "A", title: "ares-pipeline") == "Answered A · ares-pipeline · Undo")
        #expect(Lines.sendingOffline(key: "A", givenAt: "14:02") == "Sending A, given 14:02 offline")
        #expect(Lines.markedRead("t") == "Marked read · t · Undo" && Lines.noise("t") == "Noise · t · Undo")
        #expect(Lines.markedUnread("t") == "Marked unread · t · Undo" && Lines.doneForNow("t") == "Done for now · t · Undo")
        #expect(Lines.more(qId: "nix-4") == "More · nix-4 · Undo" && Lines.drop(qId: "nix-4") == "Drop · nix-4 · Undo")
        #expect(Lines.digest(steward: "nix-steward") == "Digest · nix-steward · Undo")
        #expect(Lines.decisionUndo("D-3", steward: "nix-steward") == "D-3 undo · nix-steward · Undo")
        #expect(Lines.markedReadNotices(3) == "Marked read: 3 notices · Undo" && Lines.markedReadNotices(1) == "Marked read: 1 notice · Undo")
        #expect(Lines.messageTo("ingest-worker-3") == "Message to ingest-worker-3 · Undo")
        #expect(Lines.riskyPath == "Risky: answer it on the item screen." && Lines.riskyOutbox == "Offline: answer it when hera is reachable.")
        #expect(Lines.answerInThePane == "Answer in the pane." && Lines.nothingToSend == "Nothing to send.")
    }

    // MARK: A replay whose hold hera no longer keeps (M1, M42)

    /// M1, M42: hera's replay of a write whose hold it has pruned carries `due_at` null. The 202 is read, not taken for one the
    /// device cannot read: an answer settles by its final receipt, and the strip offers no Undo and shows no countdown.
    @Test func aReplayedAnswerWhoseHoldIsGoneSettlesByItsReceipt() async throws {
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(poll)/answer", status: 202, json: #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": null, "op": "answer", "target": "\#(poll)", "answer_id": null, "message_id": null, "replayed": true, "receipt": {"state": "recorded", "code": null, "text": "\u2713 Recorded", "at": null}}"#)
        let (f, _, _) = try make(t)
        let result = await f.answer(item(poll), key: "1", condition: nil, path: .screen)
        #expect(result == .held(holdId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        #expect(f.strip?.text == "\u{2713} Recorded" && f.strip?.undoable == false && f.strip?.tone == .success)
        #expect(f.sending.isEmpty && f.strip?.until == clock.now.addingTimeInterval(2))
    }

    /// M1, M42: a write other than an answer replayed so is over: no Undo, no countdown to a hold that ended long ago, and its
    /// items leave `sending`.
    @Test func aReplayedWriteWhoseHoldIsGoneOffersNoUndo() async throws {
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/\(poll)/read", status: 202, json: #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": null, "op": "read", "target": "\#(poll)", "answer_id": null, "message_id": null, "replayed": true, "receipt": null}"#)
        let (f, _, _) = try make(t)
        #expect(await f.write(.read, item: item(poll)) == .held(holdId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        #expect(f.strip?.undoable == false && f.strip?.until == clock.now.addingTimeInterval(2) && f.sending.isEmpty)
        #expect(f.strip?.text.hasPrefix("Marked read") == true)
    }
}
