import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What John reads when an answer of his settles (§6.5, §6.8, §12.4 B, step 4, C1.2, C8.2, C11.2), on the manifest
/// `fleet-basic`, whose fake serves each item as hera does: a card's plain answer that the router refused under an open
/// box, `open` again; and a steward's question, whose answer is `sent` when its hold ends and `applied` only at the
/// steward's next turn. The strip is the flow's and shows on every screen; the bar is `AnswerBar.make`'s, the same on
/// the item screen, pinned in a chat and on a detail.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct SettledAnswerContractTests {
    let poll = "qna:2b3b5c56de32"
    let question = "stq:nix-steward:nix-4"
    let sentLine = "Sent · the steward applies it at its next turn"

    // MARK: Helpers

    /// A fake over `fleet-basic`, an app over it, synced, with its flow, and the clock they share.
    struct World {
        let fake: FakeGateway
        let clock: TestClock
        let app: InboxApp
        let flow: AnswerFlow
    }

    func world() async throws -> World {
        let clock = TestClock()
        let fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let app = try await declaredApp(fake, clock)
        await app.networkChanged()
        return World(fake: fake, clock: clock, app: app, flow: try #require(app.flow))
    }

    /// Moves the clock and the fake's engine on by `seconds`, and has the app sync what that brought.
    func advance(_ w: World, _ seconds: TimeInterval) async {
        w.clock.advance(seconds); w.fake.advance(to: w.clock.now)
        await w.app.networkChanged()
    }

    /// The item `id` as `w`'s store holds it.
    func stored(_ w: World, _ id: String) throws -> Item {
        try #require(try w.app.store.item(id: id))
    }

    /// Waits until `w`'s store holds the item `id` as `ready` wants it.
    func until(_ w: World, _ id: String, _ ready: @escaping (Item) -> Bool) async throws {
        try await declaredUntil { try w.app.store.item(id: id).map(ready) ?? false }
    }

    func isHeld(_ result: FlowResult) -> Bool {
        if case .held = result { true } else { false }
    }

    /// The bar of `item` on the item screen while the screen shows `version`.
    func bar(_ item: Item, read version: Item, in w: World) -> AnswerBar {
        ShownScreen.make(
            item: item, version: version, now: w.clock.now, timeZone: losAngeles, size: .standard, local: w.app.local).bar
    }

    /// The fake's log gains the steward's question as `change` makes it, as hera would write it for an answer the app
    /// did not give.
    func emit(_ w: World, at: String, _ change: (inout [String: Any]) -> Void) async throws {
        let page = try await declaredClient(w.fake, w.clock).call(.sync(
            after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
        var item = try #require(
            try JSONSerialization.jsonObject(with: Fixtures.data("steward-nix-ready")) as? [String: Any])
        item["seq"] = page.head + 1
        item["rev"] = page.head + 1
        item["stream"] = NSNull()
        change(&item)
        let data = String(decoding: try JSONSerialization.data(withJSONObject: item), as: UTF8.self)
        w.fake.emit(#"{"seq": \#(page.head + 1), "at": "\#(at)", "type": "item", "data": \#(data)}"#)
        await w.app.networkChanged()
    }

    /// An answer `A` to the steward's question that this device did not give, with `receipt`.
    func answer(by: String, device: String?, via: String?, path: String, receipt: [String: Any]) -> [String: Any] {
        ["answer_id": "0d1e2f3a-4b5c-4d6e-8f70-112233445566", "by": by, "device_id": device ?? NSNull(), "via": via ?? NSNull(),
         "path": path, "choice": "A", "condition": NSNull(), "text": NSNull(), "given_at": "2026-11-07T22:20:06.000Z",
         "hold_id": NSNull(), "due_at": NSNull(), "receipt": receipt, "decision": NSNull()]
    }

    func receipt(_ state: String, _ text: String, at: String) -> [String: Any] {
        ["state": state, "code": NSNull(), "text": text, "at": at]
    }

    // MARK: A card refused under an open box (G8 of the fix wave's re-review)

    /// C8.2's `box_open`: the receipt's line shows on the strip, the card is `open` again in its run with no reason, its
    /// options take an answer again, and the app sent nothing by itself.
    @Test func aCardRefusedUnderAnOpenBoxShowsItsLineAndTakesAnAnswerAgain() async throws {
        let w = try await world()
        let read = try stored(w, poll)
        w.fake.nextAnswerRefused(.boxOpen)
        #expect(isHeld(await w.flow.answer(read, key: "1", condition: nil, path: .screen)))
        await advance(w, 3)
        try await declaredUntil { w.flow.sending.isEmpty }
        let line = "Not sent: a box is open in the session; answer it there first"
        #expect(w.flow.strip?.text == line && w.flow.strip?.tone == .neutral && w.flow.strip?.undoable == false)
        let back = try stored(w, poll)
        #expect(back.state == .open && back.stream == read.stream && back.reason == nil)
        #expect(back.answer?.receipt.state == .refused && back.answer?.receipt.code == "box_open")
        #expect(bar(back, read: read, in: w) == bar(read, read: read, in: w))
        if case .options(let buttons, _, _, _, _, _, _) = bar(back, read: read, in: w) {
            #expect(!buttons.isEmpty && buttons.allSatisfy(\.enabled))
        } else {
            Issue.record("the card that came back offers no options: \(bar(back, read: read, in: w))")
        }
        func answers() -> [HTTPRequest] {
            w.fake.requests.filter { $0.method == "POST" && $0.path == "/v1/items/\(poll)/answer" }
        }
        #expect(answers().count == 1)
        // The second answer is taken, and the router records it.
        #expect(isHeld(await w.flow.answer(back, key: "1", condition: nil, path: .screen)))
        #expect(answers().count == 2)
        await advance(w, 3)
        try await declaredUntil { w.flow.sending.isEmpty }
        #expect(w.flow.strip?.text == "✓ Recorded" && w.flow.strip?.tone == .success)
        #expect(try stored(w, poll).state == .answered)
    }

    // MARK: A steward's question (RR1 of the first runs on the development gateway)

    /// The fake serves a steward's question as hera does: the letter typed, the receipt is `sent` and the item
    /// `sending` still; the steward's next turn, the engine's next tick, closes it `answered` with the receipt
    /// `applied`.
    @Test func theFakeSendsAStewardsAnswerAndAppliesItAtTheNextTick() async throws {
        let clock = TestClock()
        let fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let c = declaredClient(fake, clock)
        func latest() async throws -> Item? {
            try await c.call(.sync(after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
                .events.compactMap(\.value).compactMap { if case .item(let item) = $0.payload { item } else { nil } }
                .last { $0.id == question }
        }
        let asked = try #require(try await latest())
        let body = AnswerBody(
            answerId: Ids.newUUID(), choice: "A", condition: nil, displayDigest: asked.displayDigest,
            givenAt: WireTime(date: clock.now), holdMs: 3000, outbox: false, path: .screen)
        _ = try await c.call(.answer(itemId: question, body: body))
        clock.advance(3); fake.advance(to: clock.now)
        let sent = try #require(try await latest())
        #expect(sent.state == .sending && sent.stream == nil && sent.reason == nil)
        #expect(sent.answer?.receipt.state == .sent && sent.answer?.receipt.text == sentLine)
        #expect(sent.answer?.holdId == nil && sent.answer?.dueAt == nil)
        // A replay of the call answers with the receipt as it stands.
        #expect(try await c.call(.answer(itemId: question, body: body)).receipt?.state == .sent)
        clock.advance(4); fake.advance(to: clock.now)
        let applied = try #require(try await latest())
        #expect(applied.state == .answered && applied.stream == nil)
        #expect(applied.reason?.code == "answered" && applied.reason?.text == "Answered A · 7 s")
        #expect(applied.answer?.receipt.state == .applied && applied.answer?.receipt.text == "✓ Applied")
        #expect(applied.answer?.receipt.at == WireTime(date: clock.now) && applied.answer?.answerId == body.answerId)
        #expect(applied.escapes.reply == nil)
        #expect(try await c.call(.answer(itemId: question, body: body)).receipt?.state == .applied)
    }

    /// The ruling on RR1: an answer John gave on this device shows its receipt's line when it settles, a steward's
    /// `✓ Applied` as a card's `✓ Recorded`: on the strip, for 2 s, in the confirmed tone, wherever he is by then. The
    /// bar reads the gateway's lines throughout, the same on the item screen, pinned in the steward's chat and on its
    /// detail: `Sending A`, the receipt's `Sent · …` while the steward has not applied it, then the reason the item
    /// closed on.
    @Test func aStewardsAppliedAnswerShowsOnTheStripAsACardsRecordedDoes() async throws {
        let w = try await world()
        let read = try stored(w, question)
        #expect(isHeld(await w.flow.answer(read, key: "A", condition: nil, path: .screen)))
        #expect(w.flow.strip?.text == "Answered A · nix-steward · Undo" && w.flow.strip?.undoable == true)

        // The hold ends: the letter is typed, and the steward has yet to apply it.
        await advance(w, 3)
        try await declaredUntil { w.flow.sending.isEmpty }
        #expect(w.flow.strip?.text == sentLine && w.flow.strip?.tone == .neutral && w.flow.strip?.undoable == false)
        let sent = try stored(w, question)
        #expect(sent.state == .sending && sent.answer?.receipt.state == .sent)
        #expect(bar(sent, read: read, in: w) == .resolved(line: sentLine))
        // The line's 2 s pass, and nothing stands on the strip while the steward works.
        w.clock.advance(2); w.flow.tick(now: w.clock.now)
        #expect(w.flow.strip == nil)

        // The steward's turn: the receipt is `applied`, and the strip says so, once.
        await advance(w, 5)
        try await until(w, question) { $0.state == .answered }
        try await declaredUntil { w.flow.strip != nil }
        #expect(w.flow.strip?.text == "✓ Applied" && w.flow.strip?.tone == .success && w.flow.strip?.undoable == false)
        #expect(w.flow.strip?.target == question)
        let applied = try stored(w, question)
        #expect(applied.answer?.receipt.state == .applied && applied.reason?.text == "Answered A · 10 s")

        // The bar, wherever the question is drawn: the line it closed on, with Next in a chat and none on a detail.
        let closed = AnswerBar.resolved(line: "Answered A · 10 s")
        #expect(bar(applied, read: read, in: w) == closed)
        let pinned = ChatModel.pinned(open: [], drawn: [read], stored: [applied])
        #expect(pinned.map(\.id) == [question] && bar(pinned[0], read: read, in: w) == closed)
        #expect(DetailPanels.drawn([applied]).map(\.id) == [question])
        #expect(DetailPanels.next(on: closed, onDetail: true) == nil && DetailPanels.next(on: closed, onDetail: false) == .hosts)

        // The line goes after its 2 s and does not come back with a later sync of the same item.
        w.clock.advance(2); w.flow.tick(now: w.clock.now)
        #expect(w.flow.strip == nil)
        await advance(w, 30)
        #expect(w.flow.strip == nil)
    }

    /// A sync that brings the applied receipt at once, the app having been away while the steward worked, shows the one
    /// line: `✓ Applied`.
    @Test func anAnswerAppliedBeforeTheAppLooksShowsAppliedAlone() async throws {
        let w = try await world()
        let read = try stored(w, question)
        #expect(isHeld(await w.flow.answer(read, key: "A", condition: nil, path: .screen)))
        w.clock.advance(3); w.fake.advance(to: w.clock.now)
        w.clock.advance(5); w.fake.advance(to: w.clock.now)
        await w.app.networkChanged()
        try await declaredUntil { w.flow.sending.isEmpty }
        #expect(w.flow.strip?.text == "✓ Applied" && w.flow.strip?.tone == .success)
        w.clock.advance(2); w.flow.tick(now: w.clock.now)
        await advance(w, 30)
        #expect(w.flow.strip == nil)
    }

    /// The steward's default won after John's letter was typed (§12.4 B, step 4): the receipt's own line shows as it
    /// settles, in no confirmed tone, and the question is back in its run.
    @Test func anAnswerSentThatADefaultOvertookShowsItsLine() async throws {
        let w = try await world()
        let read = try stored(w, question)
        #expect(isHeld(await w.flow.answer(read, key: "A", condition: nil, path: .screen)))
        await advance(w, 3)
        try await declaredUntil { w.flow.sending.isEmpty }
        let sent = try stored(w, question)
        w.clock.advance(2); w.flow.tick(now: w.clock.now)
        let line = "Default applied 17:00Z: hold; your A was not applied"
        let own = try #require(sent.answer)
        try await emit(w, at: "2026-11-07T22:20:12.000Z") { item in
            item["state"] = "not_applied"; item["stream"] = "blocking"
            item["reason"] = ["code": "not_applied", "text": line, "at": "2026-11-07T22:20:12.000Z"]
            var answer = self.answer(by: "app", device: own.deviceId, via: nil, path: "screen",
                                     receipt: ["state": "not_applied", "code": NSNull(), "text": line, "at": "2026-11-07T22:20:12.000Z"])
            answer["answer_id"] = own.answerId
            item["answer"] = answer
        }
        try await until(w, question) { $0.state == .notApplied }
        try await declaredUntil { w.flow.strip != nil }
        #expect(w.flow.strip?.text == line && w.flow.strip?.tone == .neutral)
        #expect(bar(try stored(w, question), read: read, in: w) == .settled(line: line))
    }

    /// The ruling's other half: an answer given from a notification, or on another device, shows the winner's line on
    /// the bar, as before, and nothing on this device's strip, whose write it was not.
    @Test func anAnswerGivenElsewhereShowsItsWinnersLineAndNoReceipt() async throws {
        struct Elsewhere {
            var by: String, device: String?, via: String?, path: String, closed: String
        }
        let rows = [
            Elsewhere(by: "ha", device: "ha", via: "iphone", path: "notification", closed: "Answered A from the iPhone"),
            Elsewhere(by: "app", device: "aa11bb22cc33", via: nil, path: "screen", closed: "Answered A · 9 s"),
        ]
        for row in rows {
            let w = try await world()
            let read = try stored(w, question)
            try await emit(w, at: "2026-11-07T22:20:09.000Z") { item in
                item["state"] = "sending"
                item["answer"] = answer(by: row.by, device: row.device, via: row.via, path: row.path,
                                        receipt: receipt("sent", sentLine, at: "2026-11-07T22:20:09.000Z"))
            }
            try await until(w, question) { $0.state == .sending }
            #expect(w.flow.strip == nil, "\(row.by)")
            #expect(bar(try stored(w, question), read: read, in: w) == .resolved(line: sentLine), "\(row.by)")
            try await emit(w, at: "2026-11-07T22:20:15.000Z") { item in
                item["state"] = "answered"
                item["reason"] = ["code": "answered", "text": row.closed, "at": "2026-11-07T22:20:15.000Z"]
                item["answer"] = answer(by: row.by, device: row.device, via: row.via, path: row.path,
                                        receipt: receipt("applied", "✓ Applied", at: "2026-11-07T22:20:15.000Z"))
            }
            try await until(w, question) { $0.state == .answered }
            #expect(w.flow.strip == nil, "\(row.by)")
            let closed = try stored(w, question)
            #expect(closed.answer?.receipt.text == "✓ Applied", "\(row.by)")
            #expect(bar(closed, read: read, in: w) == .resolved(line: row.closed), "\(row.by)")
            let pinned = ChatModel.pinned(open: [], drawn: [read], stored: [closed])
            #expect(pinned.map(\.id) == [question] && bar(pinned[0], read: read, in: w) == .resolved(line: row.closed))
        }
    }
}
