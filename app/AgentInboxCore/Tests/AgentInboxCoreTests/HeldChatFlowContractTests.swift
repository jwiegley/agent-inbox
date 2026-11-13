import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The answer flow's held Chat (C3.3 "`POST /v1/items/{item_id}/chat`" via `router-chat` and `no-then-chat`, and "A Reply's
/// and a held Chat's text in the app", §9.5, C11.1, C11.2): Chat about this held and naming its chat; No, then chat held
/// with its text, which an Undo puts back; text that looks like a command asked about first, then sent under the same
/// `message_id`; never queued offline; a changed via keeps the text; a via this call does not carry; a risky item's held Chat
/// goes from the screen; a lost No, then chat sent again under its `message_id`; an Undo during a lost held Chat taken
/// through its hold of op `chat`.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct HeldChatFlowContractTests {
    let clock = TestClock()
    let zone = TimeZone(identifier: "America/Los_Angeles")!
    let poll = "qna:2b3b5c56de32"
    let permission = "qna:4e7a1c9b0d2f"
    let steward = "stq:ingest-steward:ingest-2"
    let fastTests = "Run only the fast tests: pytest -q -m 'not slow'."

    /// What the flow reads at every write, changed between writes.
    @MainActor final class Knobs {
        var connection: ConnectionState
        init(_ connection: ConnectionState) { self.connection = connection }
    }

    // MARK: Helpers

    func item(_ id: String) -> Item {
        Fixtures.manifestItems("dialog-basic").first { $0.id == id }!
    }

    func make(_ t: any HTTPTransport, knobs: Knobs? = nil) throws -> (AnswerFlow, Outbox, InboxStore) {
        let clock = self.clock, knobs = knobs ?? Knobs(.live(lastHeard: clock.now))
        let store = try InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { clock.now })
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { HoldPolicy.holdMs(seconds: 3, voiceOver: false) },
            connection: { knobs.connection }, now: { clock.now }, timeZone: zone, deviceId: "7c1e2b9a40d3")
        return (flow, outbox, store)
    }

    func fake() -> FakeGateway { FakeGateway(fixture: "dialog-basic", now: { [clock] in clock.now }) }

    func body(_ r: HTTPRequest) -> [String: Any] { (try? JSONSerialization.jsonObject(with: r.body) as? [String: Any]) ?? [:] }

    /// The body of each held Chat on `id` that reached `fake`, in order.
    func chatBodies(_ fake: FakeGateway, _ id: String) -> [[String: Any]] {
        fake.requests.filter { $0.method == "POST" && $0.path == "/v1/items/\(id)/chat" }.map(body)
    }

    func heldId(_ result: FlowResult) -> String? {
        if case .held(let id) = result { id } else { nil }
    }

    /// One sync of the fake's own from 0, as the app's first would read it.
    func syncPage(_ fake: FakeGateway) async throws -> SyncResponse {
        let request = HTTPRequest(method: "GET", path: "/v1/sync", query: "after=0&audit_after=0&build=dev", headers: [:],
                                  body: Data())
        return try WireCoding.decoder.decode(SyncResponse.self, from: try await fake.send(request, via: .lan, timeout: .seconds(1)).body)
    }

    /// Each item's latest snapshot in hera's log.
    func syncedItems(_ fake: FakeGateway) async throws -> [Item] {
        var latest: [String: Item] = [:]
        for event in try await syncPage(fake).events.compactMap(\.value) {
            if case .item(let item) = event.payload { latest[item.id] = item }
        }
        return latest.keys.sorted().compactMap { latest[$0] }
    }

    /// Each hold's latest state in hera's log.
    func syncedHolds(_ fake: FakeGateway) async throws -> [Hold] {
        var latest: [String: Hold] = [:]
        for event in try await syncPage(fake).events.compactMap(\.value) {
            if case .hold(let hold) = event.payload { latest[hold.holdId] = hold }
        }
        return latest.keys.sorted().compactMap { latest[$0] }
    }

    /// Waits, 2 ms at a time and for at most 60 s, until `ready` holds (F27).
    func until(_ ready: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while !ready() {
            try #require(ContinuousClock.now < deadline, "waited 60 s")
            try await Task.sleep(for: .milliseconds(2))
        }
    }

    // MARK: Held

    @Test func chatAboutThisIsHeldAndNamesItsChat() async throws {
        let fake = fake(), (f, outbox, store) = try make(fake)
        let chat = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        #expect(heldId(chat.result) != nil && chat.chatId == "chat:0a1b2c3d-1794000000" && !chat.asksCommand)
        #expect(f.strip?.text == "Chat · ares-pipeline · Undo" && f.strip?.undoable == true)
        #expect(f.sending == [poll] && f.sendingLines[poll] == "Sending")
        let sent = try #require(chatBodies(fake, poll).last)
        #expect(sent["text"] is NSNull && sent["as_command"] as? Bool == false && sent["hold_ms"] as? Int == 3000)
        #expect(sent["display_digest"] as? String == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a")
        #expect(sent.keys.sorted() == ["as_command", "display_digest", "hold_ms", "message_id", "text"])
        #expect(try outbox.all().isEmpty && f.sheetDrafts[poll] == nil && store.draft(chatId: poll) == nil)
        #expect(try await syncedHolds(fake).filter { $0.target == poll }.map(\.op) == [.chat])
        clock.advance(3); fake.advance(to: clock.now)
        f.itemsChanged(try await syncedItems(fake))
        #expect(f.sending.isEmpty && f.sheetDrafts[poll] == nil)
    }

    @Test func noThenChatIsHeldWithItsText() async throws {
        let fake = fake(), (f, _, store) = try make(fake)
        let chat = await f.heldChat(on: item(permission), text: fastTests, asCommand: false)
        #expect(heldId(chat.result) != nil && chat.chatId == "chat:c3d4e5f6-1794010000" && !chat.asksCommand)
        #expect(f.strip?.text == "No, then chat · ingest-worker-2 · Undo")
        let sent = try #require(chatBodies(fake, permission).last)
        #expect(sent["text"] as? String == fastTests && sent["as_command"] as? Bool == false)
        let first = try #require(sent["message_id"] as? String)
        #expect(try f.sheetDrafts[permission] == nil && store.draft(chatId: permission) == nil)
        await f.undo()
        f.holdsChanged(try await syncedHolds(fake))
        let back = try #require(f.sheetDrafts[permission])
        #expect(back.form == .noThenChat && back.text == fastTests && back.line == nil && back.messageId != first)
        #expect(try f.sending.isEmpty && store.draft(chatId: permission) == fastTests)
    }

    // MARK: A command

    @Test func aCommandLikeTextAsksFirstThenGoesUnderTheSameId() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        let asked = await f.heldChat(on: item(permission), text: "/compact", asCommand: false)
        #expect(asked == HeldChat(result: .refused(line: "Send as a command?"), chatId: nil, asksCommand: true))
        let kept = try #require(f.sheetDrafts[permission])
        #expect(kept.form == .noThenChat && kept.text == "/compact" && f.sending.isEmpty)
        let confirmed = await f.heldChat(on: item(permission), text: "/compact", asCommand: true)
        #expect(heldId(confirmed.result) != nil && confirmed.chatId == "chat:c3d4e5f6-1794010000" && !confirmed.asksCommand)
        let bodies = chatBodies(fake, permission)
        #expect(bodies.count == 2 && bodies.compactMap { $0["message_id"] as? String } == [kept.messageId, kept.messageId])
        #expect(bodies.map { $0["as_command"] as? Bool } == [false, true])
    }

    /// M6, M25, M30: the gate is hera's `looks_like_command`, the first non-blank character, so that a command after a
    /// space asks first, as hera does, and John's Yes then goes as a command rather than being asked again for ever.
    @Test func aCommandAfterASpaceAsksFirstAndKeepsJohnsYes() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        let asked = await f.heldChat(on: item(permission), text: " /compact", asCommand: false)
        #expect(asked == HeldChat(result: .refused(line: "Send as a command?"), chatId: nil, asksCommand: true))
        let confirmed = await f.heldChat(on: item(permission), text: " /compact", asCommand: true)
        #expect(heldId(confirmed.result) != nil && !confirmed.asksCommand)
        #expect(chatBodies(fake, permission).map { $0["as_command"] as? Bool } == [false, true])
        #expect(ReplyText.looksLikeCommand("  !ls") && ReplyText.looksLikeCommand("\u{200B}/x"))
        #expect(!ReplyText.looksLikeCommand("a /x") && !ReplyText.looksLikeCommand(""))
    }

    /// M12, R8: the sheet, as it asks `Send as a command?`, clears the line it would show under the field, which would
    /// repeat the question and stay after it; the text and its `message_id` stay, so that the Yes, or a later Send, goes
    /// under the same id.
    @Test func cancellingTheCommandQuestionClearsTheSheetsLine() async throws {
        let fake = fake(), (f, _, store) = try make(fake)
        _ = await f.heldChat(on: item(permission), text: "/compact", asCommand: false)
        let asked = try #require(f.sheetDrafts[permission])
        #expect(asked.line == "Send as a command?")
        f.clearSheetLine(of: permission)
        let cleared = try #require(f.sheetDrafts[permission])
        #expect(cleared.line == nil && cleared.text == "/compact" && cleared.messageId == asked.messageId)
        #expect(try store.draft(chatId: permission) == "/compact")
        f.clearSheetLine(of: poll)
        #expect(f.sheetDrafts[poll] == nil, "an item with no draft gets none")
    }

    /// `as_command` is `true` only for text that starts with `!` or `/` (C3.3), whatever the caller asks.
    @Test func plainTextNeverGoesAsACommand() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        #expect(heldId(await f.heldChat(on: item(permission), text: fastTests, asCommand: true).result) != nil)
        #expect(chatBodies(fake, permission).map { $0["as_command"] as? Bool } == [false])
    }

    // MARK: Never queued

    @Test func aHeldChatIsNeverQueuedOffline() async throws {
        let fake = fake(), (f, outbox, store) = try make(fake, knobs: Knobs(.offline(lastSynced: clock.now)))
        let no = await f.heldChat(on: item(permission), text: fastTests, asCommand: false)
        #expect(no == HeldChat(result: .refused(line: "Not sent · Send"), chatId: nil, asksCommand: false))
        #expect(f.sheetDrafts[permission]?.text == fastTests && f.sheetDrafts[permission]?.line == "Not sent · Send")
        #expect(try store.draft(chatId: permission) == fastTests)
        let chat = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        #expect(chat == HeldChat(result: .refused(line: "Not sent · Send"), chatId: nil, asksCommand: false))
        #expect(try f.sheetDrafts[poll] == nil && store.draft(chatId: poll) == nil)
        #expect(try fake.requests.isEmpty && outbox.all().isEmpty && f.queued.isEmpty && f.sending.isEmpty)
    }

    /// A No, then chat whose call came back with no answer keeps its text, and goes again under the same `message_id`, which
    /// hera replays.
    @Test func aLostNoThenChatGoesAgainUnderItsMessageId() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(permission)/chat", accepting: true)
        let (f, outbox, _) = try make(held)
        let first = Task { await f.heldChat(on: item(permission), text: fastTests, asCommand: false) }
        try await held.arrived()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        #expect(await first.value == HeldChat(result: .refused(line: "Not sent · Send"), chatId: nil, asksCommand: false))
        let kept = try #require(f.sheetDrafts[permission])
        #expect(try kept.line == "Not sent · Send" && kept.form == .noThenChat && outbox.all().isEmpty && f.sending.isEmpty)
        let again = await f.heldChat(on: item(permission), text: fastTests, asCommand: false)
        #expect(heldId(again.result) != nil && again.chatId == "chat:c3d4e5f6-1794010000")
        let ids = chatBodies(fake, permission).map { $0["message_id"] as? String }
        #expect(ids.count == 2 && Set(ids) == [kept.messageId])
        #expect(try await syncedHolds(fake).filter { $0.op == .chat && $0.target == permission }.map(\.state) == [.held])
    }

    /// A Chat about this whose call came back with no answer, though hera took it, goes again on John's tap under the same
    /// `message_id` while the item and its digest are unchanged (C3.3), so that hera replays its 202 with the chat and the
    /// hold; once a 202 has bound that id, the next Chat about this goes under a new one.
    @Test func aLostChatAboutThisGoesAgainUnderItsMessageId() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/chat", accepting: true)
        let (f, outbox, _) = try make(held)
        let first = Task { await f.heldChat(on: item(poll), text: nil, asCommand: false) }
        try await held.arrived()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        #expect(await first.value == HeldChat(result: .refused(line: "Not sent · Send"), chatId: nil, asksCommand: false))
        #expect(try f.sheetDrafts[poll] == nil && outbox.all().isEmpty && f.sending.isEmpty)
        let again = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        #expect(heldId(again.result) != nil && again.chatId == "chat:0a1b2c3d-1794000000")
        let ids = chatBodies(fake, poll).compactMap { $0["message_id"] as? String }
        #expect(ids.count == 2 && Set(ids).count == 1)
        #expect(try await syncedHolds(fake).filter { $0.op == .chat && $0.target == poll }.map(\.state) == [.held])
        await f.undo()
        f.holdsChanged(try await syncedHolds(fake))
        try await until { f.sending.isEmpty }
        _ = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        let later = chatBodies(fake, poll).compactMap { $0["message_id"] as? String }
        #expect(later.count == 3 && later[2] != ids[0])
    }

    /// A Chat about this that hera refused goes again under the same `message_id`, since a refusal binds nothing (C3.1), and
    /// one whose item's digest changed goes under a new one.
    @Test func aRefusedChatAboutThisGoesAgainUnderItsMessageIdUntilTheDigestChanges() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        let changedLine = "Item changed: look again."
        for _ in 0..<3 {
            fake.script("POST", "/v1/items/\(poll)/chat", status: 409,
                        json: #"{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}"#)
        }
        #expect(await f.heldChat(on: item(poll), text: nil, asCommand: false).result == .refused(line: changedLine))
        #expect(await f.heldChat(on: item(poll), text: nil, asCommand: false).result == .refused(line: changedLine))
        var changed = item(poll)
        changed.asker.title = "ares-pipeline-2"
        #expect(DisplayDigest.compute(for: changed) != DisplayDigest.compute(for: item(poll)))
        #expect(await f.heldChat(on: changed, text: nil, asCommand: false).result == .refused(line: changedLine))
        let ids = chatBodies(fake, poll).compactMap { $0["message_id"] as? String }
        #expect(ids.count == 3 && ids[0] == ids[1] && ids[2] != ids[0])
        #expect(f.sheetDrafts[poll] == nil && f.sending.isEmpty)
    }

    /// S3: a refused No, then chat shows hera's line on the strip; Chat about this, which carries no sheet, leaves the line
    /// to the screen that asked (`ChatOpening`), so that it is not shown twice.
    @Test func aRefusedNoThenChatShowsItsLineOnTheStrip() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        let line = "Item changed: look again."
        for target in [permission, poll] {
            fake.script("POST", "/v1/items/\(target)/chat", status: 409,
                        json: #"{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}"#)
        }
        #expect(await f.heldChat(on: item(permission), text: fastTests, asCommand: false).result == .refused(line: line))
        #expect(f.strip?.text == line)
        clock.advance(2); f.tick(now: clock.now)
        #expect(await f.heldChat(on: item(poll), text: nil, asCommand: false).result == .refused(line: line))
        #expect(f.strip == nil)
    }

    /// S6: the item of a Chat about this whose call was lost is fed to the flow (`itemsToWatch`, which `InboxApp.refresh`
    /// feeds), so that a sync showing hera took it binds its id: once its hold has settled refused, the item open again with
    /// the same digest, the very next tap goes under a new `message_id` and is placed.
    @Test func aLostChatAboutThisHeraTookIsLearnedAndTheNextTapGoesAnew() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/chat", accepting: true)
        let (f, _, _) = try make(held)
        let first = Task { await f.heldChat(on: item(poll), text: nil, asCommand: false) }
        try await held.arrived()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        _ = await first.value
        #expect(f.itemsToWatch == [poll])
        fake.nextTextOutcome(.draftMismatch)
        clock.advance(3); fake.advance(to: clock.now)
        f.itemsChanged(try await syncedItems(fake))
        #expect(f.itemsToWatch.isEmpty)
        let again = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        #expect(heldId(again.result) != nil && again.chatId == "chat:0a1b2c3d-1794000000")
        let ids = chatBodies(fake, poll).compactMap { $0["message_id"] as? String }
        #expect(ids.count == 2 && ids[0] != ids[1])
    }

    /// S6 and M17: with no sync between, the next tap replays the call hera took, whose receipt is final: that is not a
    /// held Chat, so no chat is named to push, and its line shows; the tap after goes under a new id.
    @Test func aReplayWhoseReceiptIsFinalIsNotHeld() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/chat", accepting: true)
        let (f, _, _) = try make(held)
        let mismatch = "Not sent: the typed text did not match; nothing entered"
        let first = Task { await f.heldChat(on: item(poll), text: nil, asCommand: false) }
        try await held.arrived()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        _ = await first.value
        fake.nextTextOutcome(.draftMismatch)
        clock.advance(3); fake.advance(to: clock.now)
        let replayed = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        #expect(replayed == HeldChat(result: .refused(line: mismatch), chatId: nil, asksCommand: false))
        #expect(f.strip?.text == mismatch && f.sending.isEmpty)
        let third = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        #expect(heldId(third.result) != nil)
        let ids = chatBodies(fake, poll).compactMap { $0["message_id"] as? String }
        #expect(ids.count == 3 && ids[0] == ids[1] && ids[2] != ids[0])
    }

    /// R1: a No, then chat sent again under its id once hera took it on a lost call and recorded it is hera's replay, whose
    /// receipt does not put the text back: neither held nor refused, so that the sheet closes on `.uncertain` with no chat
    /// named to push and no draft kept, and the strip reads the receipt's line.
    @Test func aReplayedNoThenChatHeraRecordedClosesTheSheet() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(permission)/chat", accepting: true)
        let (f, _, store) = try make(held)
        let first = Task { await f.heldChat(on: item(permission), text: fastTests, asCommand: false) }
        try await held.arrived()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        _ = await first.value
        #expect(f.sheetDrafts[permission]?.text == fastTests)
        clock.advance(3); fake.advance(to: clock.now)
        let replayed = await f.heldChat(on: item(permission), text: fastTests, asCommand: false)
        #expect(replayed == HeldChat(result: .uncertain(line: "✓ Recorded"), chatId: nil, asksCommand: false))
        #expect(try f.sheetDrafts[permission] == nil && store.draft(chatId: permission) == nil && f.sending.isEmpty)
        #expect(f.strip?.text == "✓ Recorded" && f.strip?.undoable == false)
    }

    /// R6: hera's `Send as a command?` is the sheet's to ask, so the strip, which says what became of the send once the
    /// sheet is closed, reads `Not sent · Send` and never the question.
    @Test func aCommandQuestionLeavesNotSentOnTheStrip() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        let asked = await f.heldChat(on: item(permission), text: "/compact", asCommand: false)
        #expect(asked == HeldChat(result: .refused(line: "Send as a command?"), chatId: nil, asksCommand: true))
        #expect(f.strip?.text == "Not sent · Send" && f.strip?.undoable == false && f.strip?.target == permission)
        #expect(f.sheetDrafts[permission]?.text == "/compact" && f.sending.isEmpty)
    }

    /// The triage's Task 6 minor: an Undo during a lost Chat about this, honoured once a sync shows its hold, binds the id
    /// hera took, so that the next tap goes under a new one.
    @Test func anUndoneLostChatAboutThisBindsItsId() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/chat", accepting: true)
        let (f, _, _) = try make(held)
        let chatting = Task { await f.heldChat(on: item(poll), text: nil, asCommand: false) }
        try await held.arrived()
        await f.undo()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        _ = await chatting.value
        f.holdsChanged(try await syncedHolds(fake))
        try await until { fake.requests.contains { $0.method == "DELETE" } }
        f.holdsChanged(try await syncedHolds(fake))
        try await until { f.sending.isEmpty }
        #expect(f.itemsToWatch.isEmpty)
        let again = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        #expect(heldId(again.result) != nil)
        let ids = chatBodies(fake, poll).compactMap { $0["message_id"] as? String }
        #expect(ids.count == 2 && ids[0] != ids[1])
    }

    /// M17: a held Chat whose Undo John asked for while its call was out, cancelled as soon as the 202 came, is not held:
    /// no chat is named to push.
    @Test func aHeldChatUndoneDuringItsCallIsNotHeld() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/chat")
        let (f, _, _) = try make(held)
        let chatting = Task { await f.heldChat(on: item(poll), text: nil, asCommand: false) }
        try await held.arrived()
        await f.undo()
        held.release()
        #expect(await chatting.value == HeldChat(result: .refused(line: "Not sent · Send"), chatId: nil, asksCommand: false))
        #expect(f.sending.isEmpty && fake.requests.contains { $0.method == "DELETE" })
    }

    /// An Undo tapped while a Chat about this was out, whose 202 is then lost, takes the hold of op `chat` that a sync's holds
    /// show as its own, and undoes it.
    @Test func anUndoDuringALostHeldChatCancelsTheHoldASyncShows() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/chat", accepting: true)
        let (f, _, _) = try make(held)
        let chatting = Task { await f.heldChat(on: item(poll), text: nil, asCommand: false) }
        try await held.arrived()
        await f.undo()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        let chat = await chatting.value
        guard case .uncertain(let line) = chat.result else { Issue.record("not uncertain"); return }
        #expect(line.hasPrefix("Offline · last synced") && chat.chatId == nil && f.sending == [poll])
        #expect(fake.requests.allSatisfy { $0.method != "DELETE" })
        let hold = try #require(try await syncedHolds(fake).first { $0.op == .chat && $0.target == poll })
        f.holdsChanged(try await syncedHolds(fake))
        try await until { fake.requests.contains { $0.method == "DELETE" && $0.path == "/v1/holds/\(hold.holdId)" } }
        f.holdsChanged(try await syncedHolds(fake))
        try await until { f.sending.isEmpty }
        #expect(f.sheetDrafts[poll] == nil)
    }

    // MARK: Refused

    @Test func aHeldChatOnAChangedViaKeepsTheText() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        fake.script("POST", "/v1/items/\(permission)/chat", status: 409,
                    json: #"{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}"#)
        let chat = await f.heldChat(on: item(permission), text: fastTests, asCommand: false)
        #expect(chat == HeldChat(result: .refused(line: "Item changed: look again."), chatId: nil, asksCommand: false))
        let kept = try #require(f.sheetDrafts[permission])
        #expect(kept.form == .noThenChat && kept.text == fastTests && kept.line == "Item changed: look again.")
        #expect(f.sending.isEmpty)
    }

    @Test func aViaThisCallDoesNotCarryNeedsThePane() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        let onSteward = await f.heldChat(on: item(steward), text: nil, asCommand: false)
        #expect(onSteward == HeldChat(result: .refused(line: "Needs the pane for now"), chatId: nil, asksCommand: false))
        var disabled = item(permission)
        disabled.escapes.chat = Escape(enabled: false, via: nil, reason: "Answer in Discord for now")
        #expect(await f.heldChat(on: disabled, text: fastTests, asCommand: false).result
                == .refused(line: "Answer in Discord for now"))
        #expect(f.sheetDrafts[permission]?.text == fastTests && f.sheetDrafts[steward] == nil)
        #expect(await f.heldChat(on: item(permission), text: "a\nb", asCommand: false).result
                == .refused(line: "One line only: no line break or tab."))
        // A text that does not fit the item's via: a No, then chat sheet on what is now Chat about this keeps its text, and
        // No, then chat with no text has nothing to send.
        #expect(await f.heldChat(on: item(poll), text: fastTests, asCommand: false).result
                == .refused(line: "Needs the pane for now"))
        #expect(f.sheetDrafts[poll]?.form == .noThenChat && f.sheetDrafts[poll]?.text == fastTests)
        let other = try make(fake).0
        #expect(await other.heldChat(on: item(permission), text: nil, asCommand: false).result
                == .refused(line: "Nothing to send."))
        #expect(other.sheetDrafts.isEmpty && fake.requests.isEmpty)
    }

    // MARK: Undo's outcome

    /// M8, the flow's half: whether an Undo took effect, waits, or was refused is a value the flow returns, so that a held
    /// Chat's screen goes back to its item only after an Undo that took effect or waits, and stays after `Too late to undo`.
    @Test func undoSaysWhatBecameOfIt() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        #expect(await f.undo() == .nothing)
        _ = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        #expect(await f.undo() == .undone)

        _ = await f.heldChat(on: item(permission), text: fastTests, asCommand: false)
        clock.advance(4)
        #expect(await f.undo() == .nothing, "past its hold, no Undo is offered")

        let held = Holding(fake, holding: "/v1/items/\(poll)/chat")
        let (g, _, _) = try make(held)
        let chatting = Task { await g.heldChat(on: item(poll), text: nil, asCommand: false) }
        try await held.arrived()
        #expect(await g.undo() == .waiting)
        held.release()
        _ = await chatting.value
    }

    /// M8: hera's `Too late to undo: already sent.` is the Undo's outcome, as the strip says.
    @Test func undoTooLateIsRefusedWithHerasLine() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        _ = await f.heldChat(on: item(poll), text: nil, asCommand: false)
        fake.script("DELETE", "/v1/holds/", status: 409,
                    json: #"{"error": {"code": "hold_applied", "reason": "Too late to undo: already sent.", "args": {}, "retry_after_s": null}}"#)
        #expect(await f.undo() == .refused(line: "Too late to undo: already sent."))
    }

    // MARK: Positron (C1.6)

    /// The triage's Positron held-Chat test, Review Focus 5's No, then chat half (the flow's part; the app's is
    /// `DialogAppContractTests.aPositronNoThenChatsTextAndTitleGoAtBackground`): a Positron item's No, then chat text is in
    /// memory only and goes at background.
    @Test func aPositronNoThenChatDraftStaysInMemoryAndGoesAtBackground() async throws {
        var positron = item(permission)
        positron.positron = true
        let (f, _, store) = try make(fake(), knobs: Knobs(.offline(lastSynced: clock.now)))
        #expect(await f.heldChat(on: positron, text: fastTests, asCommand: false).result == .refused(line: "Not sent · Send"))
        #expect(try f.sheetDrafts[permission]?.positron == true && store.draft(chatId: permission) == nil)
        f.forgetPositronDrafts()
        #expect(f.sheetDrafts.isEmpty)
    }

    // MARK: Capabilities

    /// S7, M4: a copy that carries R8's one-time answers but not No, then chat (`r8` true, `no_then_chat` false), as the
    /// director's landing candidate does: hera serves the permission dialog's answers and its Chat disabled, so the answers
    /// go, Chat is refused at the tap, and Health names R8 as answers only.
    @Test func r8WithoutNoThenChatAnswersTheDialogAndDisablesItsChat() async throws {
        let copy = try WireCoding.decoder.decode(RouterCopy.self, from: Data(#"{"commit":null,"approved_at":null,"commits_since":0,"files_changed":0,"drift":false,"capabilities":{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":false}}"#.utf8))
        #expect(copy.capabilities?.r8 == true && copy.capabilities?.noThenChat == false)
        #expect(Lines.capabilityNames(copy.capabilities) == "R1 R2 R6 R8 (answers only)")
        var dialog = item(permission)
        dialog.escapes.chat = Escape(enabled: false, via: nil, reason: "Needs the pane for now")
        #expect(EscapeAction.chat(for: dialog) == .none)
        let fake = fake(), (f, _, _) = try make(fake)
        #expect(await f.heldChat(on: dialog, text: fastTests, asCommand: false).result == .refused(line: "Needs the pane for now"))
        #expect(chatBodies(fake, permission).isEmpty)
        #expect(heldId(await f.answer(dialog, key: "1", condition: nil, path: .screen)) != nil)
    }

    // MARK: Risk

    @Test func aRiskyItemsHeldChatGoesFromTheScreen() async throws {
        let fake = fake(), (f, outbox, _) = try make(fake)
        #expect(item(permission).risk.level == .risky)
        let chat = await f.heldChat(on: item(permission), text: fastTests, asCommand: false)
        #expect(heldId(chat.result) != nil && chat.chatId == "chat:c3d4e5f6-1794010000")
        let sent = try #require(chatBodies(fake, permission).last)
        #expect(sent["path"] == nil && sent.keys.sorted() == ["as_command", "display_digest", "hold_ms", "message_id", "text"])
        #expect(try outbox.all().isEmpty)
    }
}
