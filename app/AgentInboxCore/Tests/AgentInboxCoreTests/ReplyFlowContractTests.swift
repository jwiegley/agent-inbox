import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The answer flow's Reply and the sheet draft (C3.3 "A Reply's and a held Chat's text in the app", §9.5, C1.6, C11.1, C11.2):
/// a Reply held, undone and recorded; the text refused at the tap and kept; a lost Reply sent again under its `message_id`,
/// and one hera took meanwhile; an Undo during a lost Reply; never queued offline, and never sent past an answer queued for
/// its item; a refused receipt and a dropped hold put the text back, an unconfirmed receipt does not; a refused Reply found
/// after a relaunch; hera's refusal; a steward's Reply; a Positron item's draft in memory only.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct ReplyFlowContractTests {
    let clock = TestClock()
    let zone = TimeZone(identifier: "America/Los_Angeles")!
    let poll = "qna:2b3b5c56de32"
    let steward = "stq:ingest-steward:ingest-2"
    let mismatch = "Not sent: the typed text did not match; nothing entered"

    /// What the flow reads at every write, changed between writes.
    @MainActor final class Knobs {
        var connection: ConnectionState
        init(_ connection: ConnectionState) { self.connection = connection }
    }

    // MARK: Helpers

    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.manifestItems("dialog-basic").first { $0.id == id }!
        change(&item)
        return item
    }

    func make(_ t: any HTTPTransport, store: InboxStore? = nil, knobs: Knobs? = nil) throws -> (AnswerFlow, Outbox, Knobs) {
        let clock = self.clock, knobs = knobs ?? Knobs(.live(lastHeard: clock.now))
        let store = try store ?? InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { clock.now })
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { HoldPolicy.holdMs(seconds: 3, voiceOver: false) },
            connection: { knobs.connection }, now: { clock.now }, timeZone: zone, deviceId: "7c1e2b9a40d3")
        return (flow, outbox, knobs)
    }

    func fake() -> FakeGateway { FakeGateway(fixture: "dialog-basic", now: { [clock] in clock.now }) }

    func body(_ r: HTTPRequest) -> [String: Any] { (try? JSONSerialization.jsonObject(with: r.body) as? [String: Any]) ?? [:] }

    func heldId(_ result: FlowResult) -> String? {
        if case .held(let id) = result { id } else { nil }
    }

    /// The `message_id` of each Reply to `id` that reached `fake`, in order.
    func replyIds(_ fake: FakeGateway, _ id: String) -> [String?] {
        fake.requests.filter { $0.path == "/v1/items/\(id)/reply" }.map { body($0)["message_id"] as? String }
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

    /// The poll with this device's Reply `answerId` of `text`, its receipt `state`.
    func answered(_ answerId: String, text: String?, _ state: ReceiptState, code: String? = nil, line: String? = nil,
                  deviceId: String = "7c1e2b9a40d3", holdId: String? = nil) -> Item {
        item(poll) {
            $0.answer = Answer(
                answerId: answerId, by: .app, deviceId: deviceId, via: nil, path: "text", choice: nil, condition: nil,
                text: text, givenAt: WireTime(date: clock.now), holdId: holdId, dueAt: nil,
                receipt: Receipt(state: state, code: code, text: line, at: nil), decision: nil)
        }
    }

    // MARK: Held, undone, recorded

    @Test func aReplyIsHeldUndoableAndRecorded() async throws {
        let fake = fake(), store = try InboxStore.inMemory(), (f, outbox, _) = try make(fake, store: store)
        let result = await f.reply(item(poll), text: "Rename the columns only; keep the index as it is.")
        #expect(heldId(result) != nil)
        #expect(f.strip?.text == "Replied · ares-pipeline · Undo" && f.strip?.undoable == true)
        #expect(f.sending == [poll] && f.sendingLines[poll] == "Sending")
        let sent = body(fake.requests.last { $0.path == "/v1/items/\(poll)/reply" }!)
        #expect(sent["text"] as? String == "Rename the columns only; keep the index as it is." && sent["hold_ms"] as? Int == 3000)
        #expect(sent["display_digest"] as? String == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a")
        #expect(sent.keys.sorted() == ["display_digest", "hold_ms", "message_id", "text"])
        #expect(try outbox.all().isEmpty && f.sheetDrafts[poll] == nil && store.draft(chatId: poll) == nil)
        clock.advance(3); fake.advance(to: clock.now)
        f.itemsChanged(try await syncedItems(fake))        // the poll answered, reason "Answered (text)", receipt ✓ Recorded
        #expect(f.sending.isEmpty && f.strip?.text == "✓ Recorded" && f.sheetDrafts[poll] == nil)
    }

    @Test func undoingAReplyPutsTheTextBackUnderANewId() async throws {
        let fake = fake(), store = try InboxStore.inMemory(), (f, _, _) = try make(fake, store: store)
        #expect(heldId(await f.reply(item(poll), text: "Both, one migration.")) != nil)
        let first = try #require(replyIds(fake, poll).first ?? nil)
        await f.undo()
        f.holdsChanged(try await syncedHolds(fake))
        let back = try #require(f.sheetDrafts[poll])
        #expect(back.text == "Both, one migration." && back.line == nil && back.messageId != first && back.form == .reply)
        #expect(try f.sending.isEmpty && store.draft(chatId: poll) == "Both, one migration.")
    }

    // MARK: Refused at the tap

    /// Review Focus 1.
    @Test func aLineBreakIsRefusedAtTheTapAndKept() async throws {
        for text in ["Rename the columns\nonly", "a\u{2028}b", "a\u{2029}b", "a\tb", "a\rb"] {
            let fake = fake(), (f, _, _) = try make(fake)
            #expect(await f.reply(item(poll), text: text) == .refused(line: "One line only: no line break or tab."))
            #expect(f.sheetDrafts[poll]?.text == text && fake.requests.allSatisfy { !$0.path.hasSuffix("/reply") })
            #expect(f.sheetDrafts[poll]?.line == "One line only: no line break or tab.")
        }
        let (f, _, _) = try make(fake())
        #expect(await f.reply(item(poll), text: String(repeating: "é", count: 2001)) == .refused(line: "Too long: at most 2000 characters."))
        #expect(await f.reply(item(poll), text: "  ") == .refused(line: "Nothing to send."))
        #expect(ReplyText.refusal(String(repeating: "a", count: 2000)) == nil)
        #expect(ReplyText.refusal("a\u{0B}b") == "One line only: no line break or tab.")
        #expect(ReplyText.refusal("a\u{85}b") == "One line only: no line break or tab.")
        #expect(ReplyText.refusal("\n") == "Nothing to send.")
        #expect(ReplyText.refusal(String(repeating: "\n", count: 2001) + "a") == "Too long: at most 2000 characters.")
        #expect(ReplyText.limit == 2000)
    }

    /// The ruling on Task 2's parked one_line (S5, M2, M10, M20): the check at the tap refuses hera's whole set, any
    /// control character (Cc) or U+2028 or U+2029, with the same line, keeping every character; and decides `Nothing to
    /// send.` and the limit on the text with hera's removed set (C0.4) taken out, as `sanitize.one_line` does.
    @Test func everyControlCharacterIsRefusedAtTheTapAndKept() async throws {
        for text in ["a\u{0001}b", "a\u{1B}[0mb", "a\u{7F}b", "a\u{0}b", "a\u{85}b", "a\u{9F}b", "a\u{0C}b"] {
            let fake = fake(), (f, _, _) = try make(fake)
            #expect(await f.reply(item(poll), text: text) == .refused(line: "One line only: no line break or tab."),
                    "\(text.unicodeScalars.map(\.value))")
            #expect(f.sheetDrafts[poll]?.text == text && fake.requests.allSatisfy { !$0.path.hasSuffix("/reply") })
        }
        for text in ["\u{0001}", "\u{200B}", " \u{200B}\u{1} ", "\u{E0041}\u{FEFF}", "\r\n"] {
            #expect(ReplyText.refusal(text) == "Nothing to send.", "\(text.unicodeScalars.map(\.value))")
        }
        // A format character inside a text is taken out before it is judged: no one_line for it, and nothing refused.
        #expect(ReplyText.refusal("a\u{200B}b\u{00AD}c") == nil)
    }

    /// M29, S5's limit: the limit counts Unicode scalars (a decomposed é is two), of the text with hera's removed set
    /// taken out, so that emoji joined by U+200D, which hera removes, count as hera counts them.
    @Test func theLimitCountsTheScalarsHeraKeeps() {
        #expect(ReplyText.refusal(String(repeating: "e\u{301}", count: 1001)) == "Too long: at most 2000 characters.")
        #expect(ReplyText.refusal(String(repeating: "e\u{301}", count: 1000)) == nil)
        #expect(ReplyText.refusal(String(repeating: "a\u{200D}", count: 1500)) == nil)
        #expect(ReplyText.refusal(String(repeating: "a\u{200D}", count: 2001)) == "Too long: at most 2000 characters.")
        // hera refuses a text of more than 16,000 scalars as typed before it sanitizes it.
        #expect(ReplyText.refusal(String(repeating: "\u{200B}", count: 16_001)) == "Too long: at most 2000 characters.")
    }

    @Test func aStewardsReplyIsNotThisCall() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        #expect(await f.reply(item(steward), text: "A if green") == .refused(line: "Needs the pane for now"))
        #expect(fake.requests.allSatisfy { !$0.path.hasSuffix("/reply") } && f.sheetDrafts[steward]?.text == "A if green")
        let disabled = item(poll) { $0.escapes.reply = Escape(enabled: false, via: nil, reason: "Answer in Discord for now") }
        #expect(await f.reply(disabled, text: "x") == .refused(line: "Answer in Discord for now"))
    }

    @Test func offlineAReplyIsNeverQueued() async throws {
        let fake = fake(), (f, outbox, _) = try make(fake, knobs: Knobs(.offline(lastSynced: clock.now)))
        #expect(await f.reply(item(poll), text: "Both.") == .refused(line: "Not sent · Send"))
        #expect(try fake.requests.isEmpty && outbox.all().isEmpty && f.queued.isEmpty && f.sending.isEmpty)
        #expect(f.sheetDrafts[poll]?.text == "Both." && f.sheetDrafts[poll]?.line == "Not sent · Send")
    }

    @Test func aReplyWaitsOutAnAnswerQueuedForItsItem() async throws {
        let fake = fake(), knobs = Knobs(.offline(lastSynced: clock.now)), (f, _, _) = try make(fake, knobs: knobs)
        #expect(await f.answer(item(poll), key: "1", condition: nil, path: .screen) == .queued)
        knobs.connection = .live(lastHeard: clock.now)
        guard case .refused(let line) = await f.answer(item(poll), key: "2", condition: nil, path: .screen) else {
            Issue.record("a second answer was not refused"); return
        }
        #expect(await f.reply(item(poll), text: "Both.") == .refused(line: line))
        #expect(f.sheetDrafts[poll]?.text == "Both." && replyIds(fake, poll).isEmpty)
    }

    // MARK: Lost

    /// Review Focus 2: hera takes the first call and its 202 is lost on both listeners; the second Send goes under the same
    /// message_id and is hera's replay.
    @Test func aLostReplyGoesAgainUnderItsMessageId() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/reply", accepting: true)
        let (f, outbox, _) = try make(held)
        let first = Task { await f.reply(item(poll), text: "Both, one migration.") }
        try await held.arrived()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        #expect(await first.value == .refused(line: "Not sent · Send"))
        let kept = try #require(f.sheetDrafts[poll])
        #expect(try kept.line == "Not sent · Send" && outbox.all().isEmpty && f.sending.isEmpty)
        #expect(heldId(await f.reply(item(poll), text: "Both, one migration.")) != nil)
        let ids = replyIds(fake, poll)
        #expect(ids.count == 2 && Set(ids) == [kept.messageId])
        // hera's replay (202 replayed: true): its log holds one hold of op reply on the poll.
        #expect(try await syncedHolds(fake).filter { $0.op == .reply && $0.target == poll }.map(\.state) == [.held])
    }

    /// The triage's Task 5 minor: the kept `message_id` stands for the same item, digest and text (CC-18), so a text John
    /// edits after a lost call goes under a new one, which hera, holding the first, refuses with its line, the edited text
    /// kept in the sheet; a sync that shows hera took the first leaves the edited one there.
    @Test func anEditedTextAfterALostCallGoesUnderANewId() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/reply", accepting: true)
        let (f, _, _) = try make(held)
        let first = Task { await f.reply(item(poll), text: "Both, one migration.") }
        try await held.arrived()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        #expect(await first.value == .refused(line: "Not sent · Send"))
        let kept = try #require(f.sheetDrafts[poll])
        f.keepTyping("Both, two migrations.", for: item(poll), form: .reply)
        #expect(f.sheetDrafts[poll]?.messageId != kept.messageId)
        guard case .refused(let line) = await f.reply(item(poll), text: "Both, two migrations.") else {
            Issue.record("the edited text was not refused"); return
        }
        #expect(line.hasPrefix("Already answered") && f.sheetDrafts[poll]?.text == "Both, two migrations.")
        let ids = replyIds(fake, poll)
        #expect(ids.count == 2 && ids[0] == kept.messageId && ids[1] != kept.messageId)
        f.itemsChanged(try await syncedItems(fake))
        #expect(f.sheetDrafts[poll]?.text == "Both, two migrations.")
    }

    /// The same rule when the sheet hands the edited text to the Send without a keystroke the flow saw.
    @Test func aDifferentTextSentAfterALostCallGoesUnderANewId() async throws {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, _, _) = try make(t)
        _ = await f.reply(item(poll), text: "Both, one migration.")
        let kept = try #require(f.sheetDrafts[poll])
        t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        _ = await f.reply(item(poll), text: "Both, one migration.")
        #expect(f.sheetDrafts[poll]?.messageId == kept.messageId)
        t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        _ = await f.reply(item(poll), text: "Both, two migrations.")
        #expect(f.sheetDrafts[poll]?.messageId != kept.messageId && f.sheetDrafts[poll]?.text == "Both, two migrations.")
    }

    @Test func aReplyHeraTookWhileTheCallWasLostClearsItsDraft() async throws {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, _, _) = try make(t)
        #expect(await f.reply(item(poll), text: "Both, one migration.") == .refused(line: "Not sent · Send"))
        let kept = try #require(f.sheetDrafts[poll])
        f.itemsChanged([item(poll)])
        #expect(f.sheetDrafts[poll] == kept)
        f.itemsChanged([answered(kept.messageId, text: "Both, one migration.", .held)])
        #expect(f.sheetDrafts[poll] == nil)
    }

    @Test func aLostReplyHeraThenRefusedComesBackWithItsLine() async throws {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, _, _) = try make(t)
        _ = await f.reply(item(poll), text: "Both, one migration.")
        let kept = try #require(f.sheetDrafts[poll])
        f.itemsChanged([answered(kept.messageId, text: "Both, one migration.", .refused, code: "draft_mismatch", line: mismatch)])
        let back = try #require(f.sheetDrafts[poll])
        #expect(back.text == "Both, one migration." && back.line == mismatch && back.messageId != kept.messageId)
    }

    /// Review Focus 2: an Undo tapped while the call was out, whose 202 is then lost, is honoured once a sync shows the hold.
    @Test func anUndoDuringALostReplyCancelsTheHoldASyncShows() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/reply", accepting: true)
        let (f, _, _) = try make(held)
        let replying = Task { await f.reply(item(poll), text: "Both, one migration.") }
        try await held.arrived()
        await f.undo()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        guard case .uncertain(let line) = await replying.value else { Issue.record("not uncertain"); return }
        #expect(line.hasPrefix("Offline · last synced"))
        let callId = try #require(replyIds(fake, poll).first ?? nil)
        #expect(f.sending == [poll] && f.sheetDrafts[poll]?.messageId == callId)
        #expect(fake.requests.allSatisfy { $0.method != "DELETE" })
        let holdId = try #require(try await syncedItems(fake).first { $0.id == poll }?.answer?.holdId)
        f.itemsChanged(try await syncedItems(fake))
        try await until { fake.requests.contains { $0.method == "DELETE" && $0.path == "/v1/holds/\(holdId)" } }
        f.holdsChanged(try await syncedHolds(fake))
        try await until { f.sending.isEmpty }
        let back = try #require(f.sheetDrafts[poll])
        #expect(back.text == "Both, one migration." && back.line == nil && back.messageId != callId)
    }

    /// S3: a lost Reply's outcome shows on the strip, so that a sheet closed during the call does not end it silently.
    @Test func aLostReplyShowsItsLineOnTheStrip() async throws {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, _, _) = try make(t)
        #expect(await f.reply(item(poll), text: "Both, one migration.") == .refused(line: "Not sent · Send"))
        #expect(f.strip?.text == "Not sent · Send" && f.strip?.undoable == false && f.strip?.target == poll)
        clock.advance(2); f.tick(now: clock.now)
        #expect(f.strip == nil)
    }

    /// S3: hera's refusal of a Reply shows its line on the strip, as an answer's does.
    @Test func aRefusedReplyShowsHerasLineOnTheStrip() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        fake.script("POST", "/v1/items/\(poll)/reply", status: 409,
                    json: #"{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}"#)
        #expect(await f.reply(item(poll), text: "Both.") == .refused(line: "Item changed: look again."))
        #expect(f.strip?.text == "Item changed: look again." && f.sheetDrafts[poll]?.text == "Both.")
    }

    /// M16, the flow's half: hera's 2xx that cannot be read settles `.uncertain`, and the flow keeps no text, since it may
    /// have been typed; the sheet closes on it (slice B).
    @Test func anUnreadableReplyIsUncertainAndKeepsNoText() async throws {
        let t = ScriptedTransport(), store = try InboxStore.inMemory()
        t.on("POST", "/v1/items/\(poll)/reply", status: 202, json: "{}")
        let (f, _, _) = try make(t, store: store)
        f.keepTyping("Both.", for: item(poll), form: .reply)
        #expect(await f.reply(item(poll), text: "Both.") == .uncertain(line: "Uncertain: check the session"))
        #expect(try f.sheetDrafts[poll] == nil && store.draft(chatId: poll) == nil && f.sending == [poll])
        #expect(f.strip?.text == "Uncertain: check the session")
    }

    /// M17: a Reply John undid while its call was out, cancelled as soon as the 202 came, is not held: the sheet keeps its
    /// text, back under a new id.
    @Test func aReplyUndoneDuringItsCallIsNotHeld() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/reply")
        let (f, _, _) = try make(held)
        let replying = Task { await f.reply(item(poll), text: "Both.") }
        try await held.arrived()
        await f.undo()
        held.release()
        #expect(await replying.value == .refused(line: "Not sent · Send"))
        let first = try #require(replyIds(fake, poll).first ?? nil)
        #expect(f.sheetDrafts[poll]?.text == "Both." && f.sheetDrafts[poll]?.messageId != first && f.sending.isEmpty)
    }

    /// M17: a Reply sent again under its id after hera took it on a lost call and its receipt became final is hera's replay,
    /// not a held Reply: the receipt's line, and the text back under a new id.
    @Test func aReplayedReplyWhoseReceiptIsFinalIsNotHeld() async throws {
        let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/reply", accepting: true)
        let (f, _, _) = try make(held)
        let first = Task { await f.reply(item(poll), text: "Both.") }
        try await held.arrived()
        fake.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        _ = await first.value
        let kept = try #require(f.sheetDrafts[poll])
        fake.nextTextOutcome(.draftMismatch)
        clock.advance(3); fake.advance(to: clock.now)
        #expect(await f.reply(item(poll), text: "Both.") == .refused(line: mismatch))
        #expect(replyIds(fake, poll) == [kept.messageId, kept.messageId])
        let back = try #require(f.sheetDrafts[poll])
        #expect(back.text == "Both." && back.line == mismatch && back.messageId != kept.messageId && f.sending.isEmpty)
    }

    /// R1: hera's replay of a Reply whose final receipt does not put the text back, `recorded` or `unconfirmed`, is neither
    /// held nor refused. The text may be in the pane (C3.3), so the flow keeps no draft and answers `.uncertain`, on which
    /// the sheet closes without saying the Reply was placed, and the strip reads the receipt's line.
    @Test func aReplayedReplyWhoseReceiptKeepsTheTextClosesTheSheet() async throws {
        for (outcome, line) in [(TextOutcome.recorded, "✓ Recorded"), (.unconfirmed, "⚠ Unconfirmed: check the pane")] {
            let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/reply", accepting: true)
            let store = try InboxStore.inMemory(), (f, _, _) = try make(held, store: store)
            let first = Task { await f.reply(item(poll), text: "Both.") }
            try await held.arrived()
            fake.fail(.wg, with: .lost, times: 1)
            held.release(failing: .lost)
            _ = await first.value
            let kept = try #require(f.sheetDrafts[poll])
            fake.nextTextOutcome(outcome)
            clock.advance(3); fake.advance(to: clock.now)
            #expect(await f.reply(item(poll), text: "Both.") == .uncertain(line: line), "\(outcome)")
            #expect(replyIds(fake, poll) == [kept.messageId, kept.messageId])
            #expect(try f.sheetDrafts[poll] == nil && store.draft(chatId: poll) == nil && f.sending.isEmpty, "\(outcome)")
            #expect(f.strip?.text == line && f.strip?.undoable == false, "\(outcome)")
        }
    }

    /// R1: the same for a receipt `uncertain`, whether hera still keeps the replayed hold or no longer does (`due_at` null);
    /// and a receipt that carries no line leaves the device's own, `Uncertain: check the session`, on the strip, so that the
    /// sheet never closes on nothing.
    @Test func aReplayedReplyWhoseReceiptIsUncertainClosesTheSheet() async throws {
        let line = "⚠ Uncertain: check the pane"
        let cases = [
            (due: #""2026-11-07T22:20:08.123Z""#, state: "uncertain", text: "\"\(line)\"", shown: line),
            (due: "null", state: "uncertain", text: "\"\(line)\"", shown: line),
            (due: "null", state: "recorded", text: "null", shown: "Uncertain: check the session"),
        ]
        for c in cases {
            let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
            let store = try InboxStore.inMemory(), (f, _, _) = try make(t, store: store)
            #expect(await f.reply(item(poll), text: "Both.") == .refused(line: "Not sent · Send"))
            let kept = try #require(f.sheetDrafts[poll])
            t.on("POST", "/v1/items/\(poll)/reply", status: 202, json: """
                {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": \(c.due), "op": "reply", "target": "\(poll)",
                 "answer_id": null, "message_id": "\(kept.messageId)", "replayed": true,
                 "receipt": {"state": "\(c.state)", "code": null, "text": \(c.text), "at": null}}
                """)
            #expect(await f.reply(item(poll), text: "Both.") == .uncertain(line: c.shown), "\(c)")
            #expect(try f.sheetDrafts[poll] == nil && store.draft(chatId: poll) == nil && f.sending.isEmpty, "\(c)")
            #expect(f.strip?.text == c.shown && f.strip?.undoable == false, "\(c)")
        }
    }

    // MARK: Receipts and holds

    @Test func aRefusedReceiptPutsTheTextBackAndAnUnconfirmedOneDoesNot() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        fake.nextTextOutcome(.draftMismatch)
        #expect(heldId(await f.reply(item(poll), text: "Both, one migration.")) != nil)
        let first = try #require(replyIds(fake, poll).first ?? nil)
        clock.advance(3); fake.advance(to: clock.now)
        f.itemsChanged(try await syncedItems(fake))
        #expect(f.strip?.text == mismatch && f.sending.isEmpty)
        let back = try #require(f.sheetDrafts[poll])
        #expect(back.text == "Both, one migration." && back.line == mismatch && back.messageId != first)

        let other = FakeGateway(fixture: "dialog-basic", now: { [clock] in clock.now }), (g, _, _) = try make(other)
        other.nextTextOutcome(.unconfirmed)
        #expect(heldId(await g.reply(item(poll), text: "Both, one migration.")) != nil)
        clock.advance(3); other.advance(to: clock.now)
        g.itemsChanged(try await syncedItems(other))
        #expect(g.strip?.text == "⚠ Unconfirmed: check the pane" && g.sheetDrafts[poll] == nil)
    }

    /// M26: a receipt `refused` with `changed`, the router's for a form with no text path, puts the text back with its line,
    /// as `draft_mismatch` does.
    @Test func aChangedReceiptPutsTheTextBack() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        fake.nextTextOutcome(.refused(.noTextPath))
        #expect(heldId(await f.reply(item(poll), text: "Both, one migration.")) != nil)
        clock.advance(3); fake.advance(to: clock.now)
        f.itemsChanged(try await syncedItems(fake))
        let back = try #require(f.sheetDrafts[poll])
        #expect(back.text == "Both, one migration." && f.sending.isEmpty)
        #expect(back.line == "That question changed or was answered locally. No input sent.")
    }

    /// M28: a receipt `uncertain` does not put the text back, since it may have been entered (C3.3), through a sync after a
    /// lost call as after a relaunch.
    @Test func anUncertainReceiptDoesNotPutTheTextBack() async throws {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, _, _) = try make(t)
        _ = await f.reply(item(poll), text: "Both, one migration.")
        let kept = try #require(f.sheetDrafts[poll])
        f.itemsChanged([answered(kept.messageId, text: "Both, one migration.", .uncertain, line: "⚠ Uncertain: check the pane")])
        #expect(f.sheetDrafts[poll] == nil)
        let (g, _, _) = try make(fake())
        let x = "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b"
        #expect(g.sheetDraft(for: answered(x, text: "Both.", .uncertain, line: "⚠ Uncertain: check the pane"), form: .reply) == nil)
    }

    /// M31: a receipt `dropped` puts the text back with its line, whether it settles the write on its way, reaches a draft
    /// kept after a lost call, or is found after a relaunch.
    @Test func aDroppedReceiptPutsTheTextBack() async throws {
        let line = "Not sent: hera restarted"
        let fake = fake(), (f, _, _) = try make(fake)
        let holdId = try #require(heldId(await f.reply(item(poll), text: "Both.")))
        let sent = try #require(replyIds(fake, poll).first ?? nil)
        f.itemsChanged([answered(sent, text: "Both.", .dropped, line: line, holdId: holdId)])
        #expect(f.sheetDrafts[poll]?.text == "Both." && f.sheetDrafts[poll]?.line == line && f.sending.isEmpty)

        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (g, _, _) = try make(t)
        _ = await g.reply(item(poll), text: "Both.")
        let kept = try #require(g.sheetDrafts[poll])
        g.itemsChanged([answered(kept.messageId, text: "Both.", .dropped, line: line)])
        #expect(g.sheetDrafts[poll]?.line == line && g.sheetDrafts[poll]?.messageId != kept.messageId)

        let (h, _, _) = try make(fake)
        let x = "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b"
        #expect(h.sheetDraft(for: answered(x, text: "Both.", .dropped, line: line), form: .reply)?.line == line)
    }

    /// M31: an Undo hera answers 404 `hold_not_found`, holding nothing for it, puts the text back.
    @Test func anUndoHeraHoldsNothingForPutsTheTextBack() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        #expect(heldId(await f.reply(item(poll), text: "Both.")) != nil)
        fake.script("DELETE", "/v1/holds/", status: 404,
                    json: #"{"error": {"code": "hold_not_found", "reason": "Nothing to undo.", "args": {}, "retry_after_s": null}}"#)
        await f.undo()
        #expect(f.sheetDrafts[poll]?.text == "Both." && f.sending.isEmpty)
    }

    /// M31: a Reply hera refused, sent again once its item's digest changed, goes under a new `message_id`.
    @Test func aChangedDigestTakesANewId() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        fake.script("POST", "/v1/items/\(poll)/reply", status: 409,
                    json: #"{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}"#)
        _ = await f.reply(item(poll), text: "Both.")
        let kept = try #require(f.sheetDrafts[poll])
        let changed = item(poll) { $0.asker.title = "ares-pipeline-2" }
        fake.script("POST", "/v1/items/\(poll)/reply", status: 409,
                    json: #"{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}"#)
        _ = await f.reply(changed, text: "Both.")
        #expect(replyIds(fake, poll).count == 2 && replyIds(fake, poll).last != kept.messageId)
    }

    @Test func aDroppedHoldPutsTheTextBackWithItsReason() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        let holdId = try #require(heldId(await f.reply(item(poll), text: "Both, one migration.")))
        let dropped = Hold(holdId: holdId, deviceId: "7c1e2b9a40d3", op: .reply, target: poll, targets: nil, state: .dropped,
                           dueAt: WireTime(date: clock.now + 3), reason: Reason(code: "not_sent_restart", text: "Not sent: hera restarted", at: WireTime(date: clock.now)))
        f.holdsChanged([dropped])
        let back = try #require(f.sheetDrafts[poll])
        #expect(back.text == "Both, one migration." && back.line == "Not sent: hera restarted" && f.sending.isEmpty)
    }

    @Test func aHeraRefusalKeepsTheIdAndShowsItsLine() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        let reason = "hera unreachable: answer when it is back."
        fake.script("POST", "/v1/items/\(poll)/reply", status: 503,
                    json: #"{"error": {"code": "host_unreachable", "reason": "\#(reason)", "args": {}, "retry_after_s": null}}"#)
        #expect(await f.reply(item(poll), text: "Both.") == .refused(line: reason))
        let kept = try #require(f.sheetDrafts[poll])
        #expect(kept.line == reason && kept.text == "Both." && f.sending.isEmpty)
        #expect(heldId(await f.reply(item(poll), text: "Both.")) != nil)
        #expect(replyIds(fake, poll) == [kept.messageId, kept.messageId])
    }

    // MARK: Relaunch

    @Test func aRefusedReplyFoundAfterARelaunchReopensItsText() async throws {
        let x = "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b"
        let refused = answered(x, text: "Both, one migration.", .refused, code: "draft_mismatch", line: mismatch)
        let store = try InboxStore.inMemory(), (f, _, _) = try make(fake(), store: store)
        let draft = try #require(f.sheetDraft(for: refused, form: .reply))
        #expect(draft.text == "Both, one migration." && draft.messageId != x && draft.line == mismatch && draft.form == .reply)
        #expect(try store.draft(chatId: poll) == "Both, one migration.")
        #expect(f.sheetDraft(for: refused, form: .reply) == draft && f.sheetDrafts[poll] == draft)
        f.keepTyping("", for: refused, form: .reply)
        #expect(try f.sheetDrafts[poll] == nil && store.draft(chatId: poll) == nil)
        #expect(f.sheetDraft(for: refused, form: .reply) == nil)

        let theirs = answered(x, text: "Both.", .refused, code: "draft_mismatch", line: mismatch, deviceId: "aaaaaaaaaaaa")
        let unconfirmed = answered(x, text: "Both.", .unconfirmed, line: "⚠ Unconfirmed: check the pane")
        for (it, form) in [(theirs, SheetDraft.Form.reply), (refused, .noThenChat), (unconfirmed, .reply)] {
            let (g, _, _) = try make(fake())
            #expect(g.sheetDraft(for: it, form: form) == nil)
        }
    }

    @Test func aDraftTypedOutlivesTheFlowInTheStore() async throws {
        let store = try InboxStore.inMemory()
        func flow() -> AnswerFlow {
            let clock = self.clock
            let client = GatewayClient(transport: fake(), identity: TestIdentity(), journal: store, now: { clock.now })
            return AnswerFlow(client: client, outbox: Outbox(store: store), holdMs: { 3000 },
                              connection: { .live(lastHeard: clock.now) }, now: { clock.now }, timeZone: zone, deviceId: "7c1e2b9a40d3")
        }
        let f = flow()
        f.keepTyping("Rename only", for: item(poll), form: .reply)
        let typed = try #require(f.sheetDrafts[poll])
        #expect(try typed.line == nil && store.draft(chatId: poll) == "Rename only")
        let g = flow()
        let read = try #require(g.sheetDraft(for: item(poll), form: .reply))
        #expect(read.text == "Rename only" && read.messageId != typed.messageId && read.form == .reply)
        #expect(g.sheetDraft(for: item(poll), form: .noThenChat) == nil)
    }

    // MARK: Positron (C1.6)

    /// Review Focus 5, the flow's part.
    @Test func aPositronDraftStaysInMemoryAndGoesAtBackground() async throws {
        let offline = Knobs(.offline(lastSynced: clock.now))
        let store = try InboxStore.inMemory(), (f, _, _) = try make(fake(), store: store, knobs: offline)
        let positron = item(poll) { $0.positron = true }
        #expect(await f.reply(positron, text: "Both.") == .refused(line: "Not sent · Send"))
        #expect(try f.sheetDrafts[poll]?.positron == true && store.draft(chatId: poll) == nil)
        f.forgetPositronDrafts()
        #expect(f.sheetDrafts[poll] == nil)

        let other = try InboxStore.inMemory(), (g, _, _) = try make(fake(), store: other, knobs: offline)
        #expect(await g.reply(item(poll), text: "Both.") == .refused(line: "Not sent · Send"))
        #expect(try other.draft(chatId: poll) == "Both." && g.sheetDrafts[poll]?.positron == false)
        g.forgetPositronDrafts()
        #expect(try g.sheetDrafts[poll]?.text == "Both." && other.draft(chatId: poll) == "Both.")
    }

    /// S4: a draft's Positron flag is judged every time: once a sync shows its item Positron, the store's copy goes and the
    /// draft is in memory only, gone at the next purge.
    @Test func aDraftWhoseItemTurnsPositronLeavesTheStore() throws {
        let store = try InboxStore.inMemory(), (f, _, _) = try make(fake(), store: store)
        f.keepTyping("Rename only", for: item(poll), form: .reply)
        #expect(try store.draft(chatId: poll) == "Rename only" && !f.isPositronNow(poll))
        let positron = item(poll) { $0.positron = true }
        f.itemsChanged([positron])
        #expect(try f.sheetDrafts[poll]?.positron == true && store.draft(chatId: poll) == nil && f.isPositronNow(poll))
        // A keystroke in the sheet still open, with the item it was opened on, keeps the draft out of the store.
        f.keepTyping("Rename only, please", for: item(poll), form: .reply)
        #expect(try f.sheetDrafts[poll]?.text == "Rename only, please" && store.draft(chatId: poll) == nil)
        f.forgetPositronDrafts()
        #expect(try f.sheetDrafts[poll] == nil && store.draft(chatId: poll) == nil)
    }

    /// S4: a Reply sent once its item is Positron leaves no earlier personal copy of the draft in the store.
    @Test func aPositronReplyLeavesNoPersonalCopyInTheStore() async throws {
        let store = try InboxStore.inMemory(), (f, _, _) = try make(fake(), store: store)
        f.keepTyping("old text", for: item(poll), form: .reply)
        #expect(try store.draft(chatId: poll) == "old text")
        let positron = item(poll) { $0.positron = true }
        #expect(heldId(await f.reply(positron, text: "new text")) != nil)
        #expect(try store.draft(chatId: poll) == nil && f.sheetDrafts[poll] == nil)
    }

    /// S4: the views ask, at background, whether a request's item is Positron now: its draft or its stored snapshot says so.
    @Test func aStoredPositronSnapshotMakesTheItemPositronNow() throws {
        let store = try InboxStore.inMemory(), (f, _, _) = try make(fake(), store: store)
        #expect(!f.isPositronNow(poll))
        try store.apply(SyncBatch(items: [item(poll) { $0.positron = true }], messages: [], holds: [], roster: nil, next: 1,
                                  counts: nil, health: nil, audit: nil))
        #expect(f.isPositronNow(poll))
    }

    /// M18: a Positron Reply hera took on a lost call stays in memory, out of the sheet, until its receipt is final: put
    /// back when refused, dropped once recorded, and gone at background either way.
    @Test func aPositronReplyHeraTookOnALostCallIsKeptUntilItsReceipt() async throws {
        func positron(_ answered: Item) -> Item {
            var item = answered
            item.positron = true
            item.answer?.text = nil
            return item
        }
        for (final, back) in [(ReceiptState.refused, true), (.recorded, false)] {
            let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
            let store = try InboxStore.inMemory(), (f, _, _) = try make(t, store: store)
            #expect(await f.reply(item(poll) { $0.positron = true }, text: "Both.") == .refused(line: "Not sent · Send"))
            let kept = try #require(f.sheetDrafts[poll])
            f.itemsChanged([positron(answered(kept.messageId, text: nil, .held))])
            #expect(f.sheetDrafts[poll] == nil && f.itemsToWatch == [poll])
            f.itemsChanged([positron(answered(kept.messageId, text: nil, .sending))])
            #expect(f.sheetDrafts[poll] == nil && f.itemsToWatch == [poll])
            f.itemsChanged([positron(answered(kept.messageId, text: nil, final, line: final == .refused ? mismatch : "✓ Recorded"))])
            #expect(try f.itemsToWatch.isEmpty && store.draft(chatId: poll) == nil)
            if back {
                let draft = try #require(f.sheetDrafts[poll])
                #expect(draft.text == "Both." && draft.line == mismatch && draft.positron && draft.messageId != kept.messageId)
            } else {
                #expect(f.sheetDrafts[poll] == nil)
            }
        }
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); t.fail(.wg, with: .lost)
        let (f, _, _) = try make(t)
        _ = await f.reply(item(poll) { $0.positron = true }, text: "Both.")
        let kept = try #require(f.sheetDrafts[poll])
        f.itemsChanged([positron(answered(kept.messageId, text: nil, .held))])
        f.forgetPositronDrafts()
        #expect(f.itemsToWatch.isEmpty)
        f.itemsChanged([positron(answered(kept.messageId, text: nil, .refused, line: mismatch))])
        #expect(f.sheetDrafts.isEmpty)
    }

    /// C1.6: a purge while a Positron item's Reply is held leaves no text for its Undo to put back.
    @Test func aPositronReplyUndoneAfterThePurgePutsNothingBack() async throws {
        let fake = fake(), (f, _, _) = try make(fake)
        let positron = item(poll) { $0.positron = true }
        #expect(heldId(await f.reply(positron, text: "Both.")) != nil)
        f.forgetPositronDrafts()
        await f.undo()
        #expect(f.sending.isEmpty && f.sheetDrafts.isEmpty)
    }

    @Test func theShownTitleIsTheAskersUnlessWithheld() {
        #expect(AnswerFlow.shownTitle(of: item(poll)) == "ares-pipeline")
        #expect(AnswerFlow.shownTitle(of: item(poll) { $0.asker.title = nil }) == nil)
        #expect(AnswerFlow.shownTitle(of: item("qna:7d0e4b1c9a2f")) == nil)
        #expect(AnswerFlow.shownTitle(of: item("qna:7d0e4b1c9a2f").withText(from: "positron-text")) == "pos-train")
    }
}
