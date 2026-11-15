import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The fake gateway's declared questions, withdrawals and held page (C8.12, C1.8, C8.10), on the manifest
/// `declared-basic`: a declared poll's answer by the answer call, what each outcome of the label's send leaves, what a
/// message of John's that is sent closes and ends, and how an item the gateway withdraws leaves, with the hold it drops
/// and the winner a later answer is told.
///
/// It imports `AgentInboxCore` without `@testable`, as `DialogFakeGatewayTests` does, so it compiles only against the
/// public API.
@Suite struct DeclaredFakeGatewayTests {
    func setup() -> (FakeGateway, GatewayClient, TestClock) {
        let clock = TestClock(); let fake = FakeGateway(fixture: "declared-basic", now: { clock.now })
        return (fake, declaredClient(fake, clock), clock)
    }
    func sync(_ c: GatewayClient, after: Int = 0) async throws -> SyncResponse {
        try await c.call(.sync(after: after, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
    }
    func latest(_ c: GatewayClient, _ id: String) async throws -> Item? {
        try await sync(c).events.compactMap(\.value).compactMap { if case .item(let item) = $0.payload { item } else { nil } }
            .last { $0.id == id }
    }
    func advance(_ fake: FakeGateway, _ clock: TestClock, _ seconds: TimeInterval) {
        clock.advance(seconds); fake.advance(to: clock.now)
    }
    /// The refusal that `call` ends in, or `nil` (and a recorded issue) when it ends any other way.
    func refused<R>(_ call: () async throws -> R, line: UInt = #line) async -> (status: Int, body: GatewayErrorBody)? {
        do { _ = try await call(); Issue.record("expected a refusal (line \(line))"); return nil }
        catch let GatewayError.refused(status, body) { return (status, body) }
        catch { Issue.record("\(error) (line \(line))"); return nil }
    }
    /// The status, code and line of a refusal, as one string.
    func summary(_ refusal: (status: Int, body: GatewayErrorBody)?) -> String? {
        refusal.map { "\($0.status) \($0.body.error.code) \($0.body.error.reason)" }
    }
    /// An answer `key` to the manifest's item `id`, under a new `answer_id`, against the item's own digest, given now, with
    /// a hold of 3 s.
    func answer(
        _ id: String, _ key: String, _ clock: TestClock, condition: String? = nil, outbox: Bool = false,
        path: AnswerPath = .screen
    ) -> AnswerBody {
        AnswerBody(answerId: Ids.newUUID(), choice: key, condition: condition, displayDigest: declaredItem(id).displayDigest,
                   givenAt: WireTime(date: clock.now), holdMs: 3000, outbox: outbox, path: path)
    }
    /// A message of John's with `text`, under a new `message_id`, with a hold of 3 s.
    func message(_ text: String) -> MessageBody {
        MessageBody(messageId: Ids.newUUID(), text: text, asCommand: false, confirm: nil, holdMs: 3000)
    }
    /// The newest event of the hold `holdId`.
    func hold(_ c: GatewayClient, _ holdId: String) async throws -> Hold? {
        try await sync(c).events.compactMap(\.value).compactMap { if case .hold(let hold) = $0.payload { hold } else { nil } }
            .last { $0.holdId == holdId }
    }
    /// How many events after `seq` are of the item `id` or of the hold `holdId`.
    func events(_ c: GatewayClient, after seq: Int, of id: String, or holdId: String) async throws -> Int {
        try await sync(c, after: seq).events.compactMap(\.value).filter {
            switch $0.payload {
            case .item(let item): item.id == id
            case .hold(let hold): hold.holdId == holdId
            default: false
            }
        }.count
    }
    /// The events after `seq`, each as one string: an item's id, state and its answer's receipt state and whether the
    /// answer still names a hold; a hold's op and state.
    func trail(_ c: GatewayClient, after seq: Int) async throws -> [String] {
        try await sync(c, after: seq).events.compactMap(\.value).compactMap {
            switch $0.payload {
            case .item(let item):
                let answer = item.answer.map { " \($0.receipt.state.rawValue) \($0.holdId == nil ? "unheld" : "held")" } ?? ""
                return "item \(item.id) \(item.state.rawValue)\(answer)"
            case .hold(let hold): return "hold \(hold.op.rawValue) \(hold.state.rawValue)"
            default: return nil
            }
        }
    }
    /// The code and the text of a reason, as one string.
    func words(_ reason: Reason?) -> String? {
        reason.map { "\($0.code): \($0.text)" }
    }
    /// The state, the code and the text of a receipt, as one string.
    func words(_ receipt: Receipt?) -> String? {
        receipt.map { "\($0.state.rawValue) \($0.code ?? "nil"): \($0.text ?? "nil")" }
    }

    @Test func theFixturesAreTheContractsItems() async throws {
        let items = Fixtures.manifestItems("declared-basic")
        for item in items { #expect(DisplayDigest.compute(for: item) == item.displayDigest, "\(item.id)") }
        let poll = declaredItem(DeclaredIDs.poll), menu = declaredItem(DeclaredIDs.menu), chat = declaredItem(DeclaredIDs.chat)
        #expect(poll.kind == .poll && poll.source == .declared && poll.shape == "declared" && !poll.hasUnknownValues)
        #expect(poll.options?.map(\.key) == ["A", "B"] && poll.options?.map(\.label) == ["Push now", "Hold"])
        #expect(poll.options?.map(\.description) == ["CI starts", "nothing changes"] && poll.options?.map(\.recommended) == [true, false])
        #expect(poll.escapes.reply == nil && poll.escapes.chat == Escape(enabled: true, via: .conductor, reason: nil))
        #expect(poll.blocking == Blocking(value: true, how: "declared", blocks: nil) && poll.fingerprint == nil && poll.native.routerId == nil)
        #expect(poll.deadline == WireTime(string: "2026-11-08T00:08:05.412Z") && poll.defaultAction == ItemDefault(text: "Hold", byText: nil))
        #expect(poll.risk.level == .protected && poll.risk.rule == "declared-protected")
        #expect(menu.source == .menu && menu.shape == "declared" && menu.blocking.how == "modal")
        #expect(menu.options?.map(\.recommended) == [false, true, false] && menu.defaultAction == ItemDefault(text: "Wait for tonight", byText: nil))
        #expect(menu.timeSensitive == TimeSensitive(value: true, how: "declared") && menu.risk.rule == "declared-risky")
        #expect(chat.kind == .chat && chat.shape == "declared" && chat.stream == .blocking)
        #expect(chat.blocking == Blocking(value: true, how: "declared", blocks: nil))
        let held = declaredItem(DeclaredIDs.held)
        #expect(!held.hasUnknownValues)   // `native.kind` `held` is read past
        // A notice with no context has no format for one, as hera's `shape_page` serves it (M7).
        #expect(held.context == nil && held.contextFormat == nil)
        let (_, c, _) = setup()
        let synced = try await sync(c)
        #expect(synced.counts.unread == 5 && synced.counts.blocking == 3 && synced.counts.rest == 2 && synced.counts.badge == 3)
        let served = synced.events.compactMap(\.value).compactMap { if case .item(let item) = $0.payload { item } else { nil } }
        #expect(synced.events.count == 6 && served.map(\.id) == items.map(\.id) && synced.head == 1006)
    }

    @Test func aDeclaredPollsAnswerIsTheAnswerCalls() async throws {
        let (fake, c, clock) = setup()
        let held = try await c.call(.answer(itemId: DeclaredIDs.poll, body: answer(DeclaredIDs.poll, "A", clock)))
        #expect(held.receipt?.state == .held && held.receipt?.text == "Answered A · ares-pipeline · Undo")
        let inHold = try await latest(c, DeclaredIDs.poll)
        #expect(inHold?.state == .held && inHold?.stream == nil)
        advance(fake, clock, 3)
        let after = try await latest(c, DeclaredIDs.poll)
        #expect(after?.state == .answered && words(after?.reason) == "answered: Answered A · 3 s")
        #expect(after?.answer?.receipt.state == .recorded && after?.answer?.receipt.text == "✓ Recorded")
        #expect(after?.answer?.choice == "A" && after?.answer?.path == "screen")

        // Each on a fresh fake.
        let refusals: [(AnswerBody, String)] = [
            (answer(DeclaredIDs.poll, "A", clock, condition: "only after CI"),
             "422 condition_not_allowed A condition goes only with a steward's letter."),
            (answer(DeclaredIDs.poll, "C", clock), "422 invalid_choice Not one of its options."),
            (answer(DeclaredIDs.poll, "A", clock, path: .swipe), "422 risky_path Risky: answer it on the item screen."),
            (answer(DeclaredIDs.poll, "A", clock, outbox: true), "422 risky_outbox Offline: answer it when hera is reachable."),
        ]
        for (body, line) in refusals {
            let (_, fresh, _) = setup()
            let refusal = await refused { try await fresh.call(.answer(itemId: DeclaredIDs.poll, body: body)) }
            #expect(summary(refusal) == line)
        }
    }

    @Test func eachOutcomeOfTheLabelsSendLeavesTheItemAsC812Says() async throws {
        struct Row {
            var outcome: DeclaredAnswerOutcome, state: ItemState, stream: StreamRun?, reason: String?, receipt: String
        }
        let rows = [
            Row(outcome: .uncertain, state: .uncertain, stream: .rest, reason: "uncertain: Uncertain: check the session",
                receipt: "uncertain nil: Uncertain: check the session"),
            Row(outcome: .notSent, state: .open, stream: .rest, reason: nil, receipt: "refused not_sent: Not sent"),
            Row(outcome: .changed, state: .refused, stream: nil, reason: "refused: Changed or answered in the pane; nothing sent",
                receipt: "refused changed: That question changed or was answered locally. No input sent."),
        ]
        for row in rows {
            let (fake, c, clock) = setup()
            fake.nextDeclaredAnswerOutcome(row.outcome)
            _ = try await c.call(.answer(itemId: DeclaredIDs.routine, body: answer(DeclaredIDs.routine, "B", clock)))
            advance(fake, clock, 3)
            let after = try await latest(c, DeclaredIDs.routine)
            #expect(after?.state == row.state && after?.stream == row.stream, "\(row.outcome)")
            #expect(words(after?.reason) == row.reason && words(after?.answer?.receipt) == row.receipt, "\(row.outcome)")
            switch row.outcome {
            case .notSent:
                // A second answer, a new `answer_id`, is taken and ends `answered`: the outcome was `recorded` again.
                let second = try await c.call(.answer(itemId: DeclaredIDs.routine, body: answer(DeclaredIDs.routine, "B", clock)))
                #expect(!second.replayed && second.receipt?.state == .held)
                advance(fake, clock, 3)
                #expect(try await latest(c, DeclaredIDs.routine)?.state == .answered)
            case .uncertain:
                let second = await refused {
                    try await c.call(.answer(itemId: DeclaredIDs.routine, body: answer(DeclaredIDs.routine, "B", clock)))
                }
                #expect(second?.status == 409 && second?.body.error.code == "already_answered")
            case .changed:
                // Its question gone, the item is decided with no winner known, as hera's `_taken` reads an `ask:` item
                // `refused` out of the stream on which no declaration stands (C8.12; F3, M6): a later answer, from
                // another screen or the outbox, is refused, holds nothing and leaves the item as it is.
                let head = try await sync(c).head
                let second = await refused {
                    try await c.call(.answer(itemId: DeclaredIDs.routine, body: answer(DeclaredIDs.routine, "A", clock)))
                }
                #expect(summary(second) == "409 already_answered Already answered in the pane.")
                let winner = second?.body.winner
                #expect(winner?.by == .unknown && winner?.deviceId == nil && winner?.via == nil && winner?.choice == nil)
                #expect(winner?.at == after?.reason?.at && winner?.at == WireTime(date: clock.now))
                // That reading is the answer call's alone (hera passes its store to `_taken` there and nowhere else; G5
                // of the fix wave's re-review): a Reply and a held Chat on the item fall to their own escape checks,
                // a closed item's Reply being none and its Chat no held one.
                let digest = declaredItem(DeclaredIDs.routine).displayDigest
                let reply = await refused {
                    try await c.call(.reply(itemId: DeclaredIDs.routine, body: ReplyBody(
                        messageId: Ids.newUUID(), text: "Neither.", displayDigest: digest, holdMs: 3000)))
                }
                #expect(summary(reply) == "422 not_answerable Needs the pane for now.")
                let chat = await refused {
                    try await c.call(.heldChat(itemId: DeclaredIDs.routine, body: HeldChatBody(
                        messageId: Ids.newUUID(), displayDigest: digest, text: nil, asCommand: false, holdMs: 3000)))
                }
                #expect(summary(chat) == "409 item_changed Item changed: look again.")
                advance(fake, clock, 3)
                #expect(try await sync(c).head == head)
                #expect(try await latest(c, DeclaredIDs.routine) == after)
            default:
                break
            }
        }
    }

    /// Review Focus 1, as hera does it (C8.12 "Pinned in the chat as a menu is", "The winner of an `ask:` item").
    @Test func aMessageOfJohnsClosesTheSessionsDeclaredPollsAndEndsAChatsDeclaration() async throws {
        let said = "Hold it until the release is tagged."
        let undeclared = { (chat: Item?) in
            chat?.shape == "derived" && chat?.blocking == Blocking(value: false, how: nil, blocks: nil)
                && chat?.timeSensitive == TimeSensitive(value: false, how: nil) && chat?.deadline == nil && chat?.stream == .rest
        }
        do {
            let (fake, c, clock) = setup()
            let opened = try await c.call(.chatFromItem(itemId: DeclaredIDs.poll))
            #expect(opened == ChatOpened(chatId: DeclaredIDs.aresChat, created: true))
            let body = message(said)
            let accepted = try await c.call(.postMessage(chatId: opened.chatId, body: body))
            #expect(accepted.op == .message && !accepted.replayed)
            // Inside the hold nothing of the poll has moved.
            let inHold = try await latest(c, DeclaredIDs.poll)
            #expect(inHold?.state == .open && inHold?.stream == .blocking)
            advance(fake, clock, 3)
            let sent = try await c.call(.messages(chatId: opened.chatId)).messages.compactMap(\.value)
                .first { $0.messageId == body.messageId }
            #expect(sent?.delivery?.state == .sent)
            let poll = try await latest(c, DeclaredIDs.poll)
            #expect(poll?.state == .answered && poll?.stream == nil && poll?.answer == nil)
            #expect(words(poll?.reason) == "answered_text: Answered (text)")
            // Another session's declared poll is as it was.
            let routine = try await latest(c, DeclaredIDs.routine)
            #expect(routine?.state == .open && routine?.stream == .rest)
            let later = await refused { try await c.call(.answer(itemId: DeclaredIDs.poll, body: answer(DeclaredIDs.poll, "A", clock))) }
            #expect(summary(later) == "409 already_answered Already answered on iPhone.")
            #expect(later?.body.winner?.by == .app && later?.body.winner?.deviceId == "7c1e2b9a40d3")
            #expect(later?.body.winner?.choice == nil)

            // A message in a chat that a declaration made blocking ends the declaration when it is sent.
            let declared = try await latest(c, DeclaredIDs.chat)
            #expect(declared?.shape == "declared" && declared?.stream == .blocking)
            _ = try await c.call(.postMessage(chatId: DeclaredIDs.chat, body: message(said)))
            #expect(try await latest(c, DeclaredIDs.chat)?.shape == "declared")
            advance(fake, clock, 3)
            #expect(undeclared(try await latest(c, DeclaredIDs.chat)))
        }
        do {
            // The agent's next message ends it the same way.
            let (fake, c, _) = setup()
            fake.sessionReplies("d5e6f7a8-1794050000", text: "Noted.")
            #expect(undeclared(try await latest(c, DeclaredIDs.chat)))
        }
        do {
            // A tap in its hold when the message is sent (C8.12, C11.2).
            let (fake, c, clock) = setup()
            let opened = try await c.call(.chatFromItem(itemId: DeclaredIDs.poll))
            _ = try await c.call(.postMessage(chatId: opened.chatId, body: message(said)))
            advance(fake, clock, 1)
            let tap = try await c.call(.answer(itemId: DeclaredIDs.poll, body: answer(DeclaredIDs.poll, "A", clock)))
            #expect(tap.receipt?.state == .held)
            #expect(try await latest(c, DeclaredIDs.poll)?.state == .held)
            advance(fake, clock, 2)
            let dropped = try await hold(c, tap.holdId)
            #expect(dropped?.state == .dropped && words(dropped?.reason) == "resolved: Not sent: already answered on iPhone")
            let poll = try await latest(c, DeclaredIDs.poll)
            #expect(poll?.state == .answered && poll?.stream == nil)
            #expect(words(poll?.reason) == "answered_text: Answered (text)")
            #expect(words(poll?.answer?.receipt) == "dropped resolved: Not sent: already answered on iPhone")
            #expect(poll?.answer?.holdId == nil && poll?.answer?.dueAt == nil)
            // A hold dropped applies nothing when its due time comes.
            let head = try await sync(c).head
            advance(fake, clock, 3)
            #expect(try await events(c, after: head, of: DeclaredIDs.poll, or: tap.holdId) == 0)
            let later = await refused { try await c.call(.answer(itemId: DeclaredIDs.poll, body: answer(DeclaredIDs.poll, "A", clock))) }
            #expect(summary(later) == "409 already_answered Already answered on iPhone.")
            #expect(later?.body.winner?.by == .app && later?.body.winner?.choice == nil)
        }
    }

    /// M22 of phase 2D's whole-branch review: the parts of C8.12's sentence that the fake follows as hera does and that
    /// no test held. A message of John's closes a poll that is `open` or `held` under a pending hold and no other
    /// (ruling 17: one `uncertain` or marked read is left for the session's own evidence); a message that a working
    /// session queued was sent, and closes it too; and the outcome set for a declared poll's answer is taken by an
    /// `ask:` item's answer alone.
    @Test func aMessageOfJohnsLeavesAnUncertainAndAMarkedReadPollAndAQueuedOneClosesAnOpenOne() async throws {
        let said = "Hold it until the release is tagged."
        /// Sends `said` in the poll's session's chat, opened already as `chatId`, and returns the message as sent.
        func say(_ fake: FakeGateway, _ c: GatewayClient, _ clock: TestClock, in chatId: String) async throws -> ChatMessage? {
            let body = message(said)
            _ = try await c.call(.postMessage(chatId: chatId, body: body))
            advance(fake, clock, 3)
            return try await c.call(.messages(chatId: chatId)).messages.compactMap(\.value).first { $0.messageId == body.messageId }
        }
        do {
            let (fake, c, clock) = setup()
            let opened = try await c.call(.chatFromItem(itemId: DeclaredIDs.poll))
            fake.nextDeclaredAnswerOutcome(.uncertain)
            _ = try await c.call(.answer(itemId: DeclaredIDs.poll, body: answer(DeclaredIDs.poll, "B", clock)))
            advance(fake, clock, 3)
            let uncertain = try await latest(c, DeclaredIDs.poll)
            #expect(uncertain?.state == .uncertain && uncertain?.stream == .blocking)
            #expect(try await say(fake, c, clock, in: opened.chatId)?.delivery?.state == .sent)
            #expect(try await latest(c, DeclaredIDs.poll) == uncertain)
        }
        do {
            let (fake, c, clock) = setup()
            let opened = try await c.call(.chatFromItem(itemId: DeclaredIDs.poll))
            _ = try await c.call(.read(itemId: DeclaredIDs.poll, body: ReadBody(read: true, reason: "read", holdMs: 3000)))
            advance(fake, clock, 3)
            let read = try await latest(c, DeclaredIDs.poll)
            #expect(read?.state == .markedRead && read?.stream == nil && words(read?.reason) == "marked_read: Marked read")
            #expect(try await say(fake, c, clock, in: opened.chatId)?.delivery?.state == .sent)
            #expect(try await latest(c, DeclaredIDs.poll) == read)
        }
        do {
            let (fake, c, clock) = setup()
            let opened = try await c.call(.chatFromItem(itemId: DeclaredIDs.poll))
            fake.nextSendOutcome(.queued)
            let queued = try await say(fake, c, clock, in: opened.chatId)
            #expect(queued?.delivery?.state == .sent && queued?.delivery?.line == "Queued; the session is working")
            let poll = try await latest(c, DeclaredIDs.poll)
            #expect(poll?.state == .answered && poll?.stream == nil && words(poll?.reason) == "answered_text: Answered (text)")
        }
        do {
            // A send that was not made closes nothing.
            let (fake, c, clock) = setup()
            let opened = try await c.call(.chatFromItem(itemId: DeclaredIDs.poll))
            fake.nextSendOutcome(.notSentWorking)
            #expect(try await say(fake, c, clock, in: opened.chatId)?.delivery?.state == .heldUnsent)
            let poll = try await latest(c, DeclaredIDs.poll)
            #expect(poll?.state == .open && poll?.stream == .blocking)
        }
        do {
            // The outcome set for a declared poll's answer waits for one: a card's answer is recorded and spends none.
            let (fake, c, clock) = setup()
            fake.nextDeclaredAnswerOutcome(.changed)
            _ = try await c.call(.answer(itemId: DeclaredIDs.menu, body: answer(DeclaredIDs.menu, "2", clock)))
            advance(fake, clock, 3)
            let menu = try await latest(c, DeclaredIDs.menu)
            #expect(menu?.state == .answered && words(menu?.answer?.receipt) == "recorded nil: ✓ Recorded")
            _ = try await c.call(.answer(itemId: DeclaredIDs.routine, body: answer(DeclaredIDs.routine, "B", clock)))
            advance(fake, clock, 3)
            let routine = try await latest(c, DeclaredIDs.routine)
            #expect(routine?.state == .refused && routine?.stream == nil && routine?.answer?.receipt.code == "changed")
        }
    }

    @Test func aWithdrawalClosesTheItemDropsItsHoldAndNamesItsWinner() async throws {
        do {
            // Rule 7 on the decorated card, an answer in its hold.
            let (fake, c, clock) = setup()
            let tap = try await c.call(.answer(itemId: DeclaredIDs.menu, body: answer(DeclaredIDs.menu, "2", clock)))
            let before = try await sync(c).head
            fake.withdraws(DeclaredIDs.menu, .answeredInPane)
            // hera's order (M13): the engine's close of the item, its answer as the hold left it; then the drop, which
            // writes the answer's receipt on the item, held no more, before the hold's own event.
            #expect(try await trail(c, after: before) == [
                "item \(DeclaredIDs.menu) resolved_elsewhere held held",
                "item \(DeclaredIDs.menu) resolved_elsewhere dropped unheld",
                "hold answer dropped",
            ])
            let dropped = try await hold(c, tap.holdId)
            #expect(dropped?.state == .dropped && words(dropped?.reason) == "resolved: Not sent: already answered in the pane")
            let menu = try await latest(c, DeclaredIDs.menu)
            #expect(menu?.state == .resolvedElsewhere && menu?.stream == nil)
            #expect(menu?.reason == Reason(code: "answered_in_pane", text: "Answered in the pane", at: WireTime(date: clock.now)))
            #expect(words(menu?.answer?.receipt) == "dropped resolved: Not sent: already answered in the pane")
            #expect(menu?.answer?.holdId == nil && menu?.answer?.dueAt == nil)
            // An Undo of the hold that the withdrawal dropped finds nothing to undo, as hera's `Holds.cancel` answers
            // one that the gateway dropped (C3.3; M4, M8, M14), and changes nothing.
            let dropHead = try await sync(c).head
            let undo = await refused { try await c.call(.cancelHold(id: tap.holdId)) }
            #expect(summary(undo) == "404 hold_not_found Nothing to undo.")
            #expect(try await sync(c).head == dropHead)
            let head = try await sync(c).head
            advance(fake, clock, 3)
            #expect(try await events(c, after: head, of: DeclaredIDs.menu, or: tap.holdId) == 0)
            #expect(try await latest(c, DeclaredIDs.menu) == menu)
            let later = await refused { try await c.call(.answer(itemId: DeclaredIDs.menu, body: answer(DeclaredIDs.menu, "2", clock))) }
            #expect(summary(later) == "409 already_answered Already answered in the pane.")
            #expect(later?.body.winner?.by == .pane && later?.body.winner?.choice == nil)
        }
        do {
            // The session moved on under the declared poll, an answer in its hold: no winner is known.
            let (fake, c, clock) = setup()
            let tap = try await c.call(.answer(itemId: DeclaredIDs.poll, body: answer(DeclaredIDs.poll, "B", clock)))
            fake.withdraws(DeclaredIDs.poll, .resolvedInSession)
            let dropped = try await hold(c, tap.holdId)
            #expect(dropped?.state == .dropped && words(dropped?.reason) == "resolved: Not sent")
            let poll = try await latest(c, DeclaredIDs.poll)
            #expect(poll?.state == .resolvedElsewhere && words(poll?.reason) == "resolved_in_session: Resolved in the session")
            let later = await refused { try await c.call(.answer(itemId: DeclaredIDs.poll, body: answer(DeclaredIDs.poll, "B", clock))) }
            #expect(summary(later) == "409 already_answered Already answered in the pane.")
            #expect(later?.body.winner?.by == .unknown)
        }
        do {
            // Rule 6 on the held page: its hold ended.
            let (fake, c, _) = setup()
            fake.withdraws(DeclaredIDs.held, .holdEnded)
            let page = try await latest(c, DeclaredIDs.held)
            #expect(page?.state == .cleared && page?.stream == nil && words(page?.reason) == "cleared: Hold ended 14:20")
        }
    }

    /// M5 and M9 of phase 2D's whole-branch review: hera's batch of notices marked read is one hold that no notice's end
    /// drops (`Applier.drop_when_resolved` false), and its applier passes over the notice that left.
    @Test func aBatchsHoldStaysWhenOneOfItsNoticesIsWithdrawn() async throws {
        let stall = "page:0123456789abcdef0123456789abcdef"
        /// A fake whose stream holds a second notice, `notice-stall`, beside the held page, and a batch over both.
        func batched() async throws -> (FakeGateway, GatewayClient, TestClock, HoldAccepted) {
            let (fake, c, clock) = setup()
            let notice = String(decoding: Fixtures.data("notice-stall"), as: UTF8.self)
                .replacingOccurrences(of: #""seq": 1008"#, with: #""seq": 1007"#)
            fake.emit(#"{"seq": 1007, "at": "2026-11-07T22:20:05.000Z", "type": "item", "data": \#(notice)}"#)
            let batch = try await c.call(.readBatch(body: ReadBatchBody(ids: [DeclaredIDs.held, stall], holdMs: 3000)))
            #expect(batch.op == .readBatch && batch.target == DeclaredIDs.held)
            #expect(try await latest(c, DeclaredIDs.held)?.state == .held)
            #expect(try await latest(c, stall)?.state == .held)
            return (fake, c, clock, batch)
        }
        do {
            let (fake, c, clock, batch) = try await batched()
            let before = try await sync(c).head
            fake.withdraws(DeclaredIDs.held, .holdEnded)
            // The page alone moved: the hold stands, and the other notice is still held by it.
            #expect(try await trail(c, after: before) == ["item \(DeclaredIDs.held) cleared"])
            #expect(try await hold(c, batch.holdId)?.state == .held)
            #expect(try await latest(c, stall)?.state == .held)
            advance(fake, clock, 3)
            let applied = try await hold(c, batch.holdId)
            #expect(applied?.state == .applied && applied?.reason == nil)
            let other = try await latest(c, stall)
            #expect(other?.state == .markedRead && other?.stream == nil && words(other?.reason) == "marked_read: Marked read")
            let page = try await latest(c, DeclaredIDs.held)
            #expect(page?.state == .cleared && page?.stream == nil && words(page?.reason) == "cleared: Hold ended 14:20")
        }
        do {
            // An Undo after the withdrawal is taken, and gives back the notice the hold still holds, alone.
            let (fake, c, _, batch) = try await batched()
            fake.withdraws(DeclaredIDs.held, .holdEnded)
            let undone = try await c.call(.cancelHold(id: batch.holdId))
            #expect(undone.state == .cancelled && undone.op == .readBatch)
            let other = try await latest(c, stall)
            #expect(other?.state == .open && other?.stream == .rest && other?.reason == nil)
            #expect(try await latest(c, DeclaredIDs.held)?.state == .cleared)
        }
    }

    /// M11 of phase 2D's whole-branch review: what was declared on a chat ends in each of C8.12's four cases ("What was
    /// declared stands while the declared question does"), John's next message sent, the agent's next message joined,
    /// the chat out of the stream, and the session's last response no longer the one that asked; and the risk that
    /// stood on the declared floor goes with it, as hera's `undecorate` puts back the chat's own.
    @Test func aChatsDeclarationEndsInEachOfC812sFourCasesAndItsDeclaredRiskWithIt() async throws {
        let session = "d5e6f7a8-1794050000"
        let routine = Risk(level: .routine, rule: nil, contextWord: nil)
        let derived = { (chat: Item?) in
            chat?.shape == "derived" && chat?.blocking == Blocking(value: false, how: nil, blocks: nil)
                && chat?.timeSensitive == TimeSensitive(value: false, how: nil) && chat?.deadline == nil
        }
        /// A fake whose declared chat has the risk `level` under `rule`, emitted as hera would serve it.
        func setup(_ level: RiskLevel, _ rule: String) async throws -> (FakeGateway, GatewayClient, TestClock) {
            let (fake, c, clock) = self.setup()
            let chat = String(decoding: Fixtures.data("declared-chat"), as: UTF8.self)
                .replacingOccurrences(of: #""seq": 1004, "rev": 1"#, with: #""seq": 1007, "rev": 2"#)
                .replacingOccurrences(of: #""risk": {"level": "routine", "rule": null"#,
                                      with: #""risk": {"level": "\#(level.rawValue)", "rule": "\#(rule)""#)
            fake.emit(#"{"seq": 1007, "at": "2026-11-07T22:20:05.000Z", "type": "item", "data": \#(chat)}"#)
            let served = try await latest(c, DeclaredIDs.chat)
            #expect(served?.risk == Risk(level: level, rule: rule, contextWord: nil) && served?.shape == "declared")
            #expect(served?.stream == .blocking && served?.rev == 2)
            return (fake, c, clock)
        }
        do {
            // John's next message in the chat is sent.
            let (fake, c, clock) = try await setup(.protected, "declared-protected")
            _ = try await c.call(.postMessage(chatId: DeclaredIDs.chat, body: message("Ninety, as last quarter.")))
            #expect(try await latest(c, DeclaredIDs.chat)?.risk.rule == "declared-protected")   // in its hold, nothing ended
            advance(fake, clock, 3)
            let chat = try await latest(c, DeclaredIDs.chat)
            #expect(derived(chat) && chat?.state == .open && chat?.stream == .rest && chat?.risk == routine)
        }
        do {
            // The agent's next message joins it.
            let (fake, c, _) = try await setup(.risky, "declared-risky")
            fake.sessionReplies(session, text: "Noted.")
            let chat = try await latest(c, DeclaredIDs.chat)
            #expect(derived(chat) && chat?.state == .open && chat?.stream == .rest && chat?.risk == routine)
        }
        do {
            // The chat leaves the stream, by Done for now: the declaration stands through the hold, an Undo ends nothing,
            // and the chat put down is derived, so that a turn that said nothing brings it back into the rest.
            let (fake, c, clock) = try await setup(.protected, "declared-protected")
            let undone = try await c.call(.done(chatId: DeclaredIDs.chat, body: HoldBody(holdMs: 3000)))
            let inHold = try await latest(c, DeclaredIDs.chat)
            #expect(inHold?.state == .held && inHold?.shape == "declared" && inHold?.risk.rule == "declared-protected")
            _ = try await c.call(.cancelHold(id: undone.holdId))
            let back = try await latest(c, DeclaredIDs.chat)
            #expect(back?.state == .open && back?.stream == .blocking && back?.shape == "declared")
            #expect(back?.blocking == Blocking(value: true, how: "declared", blocks: nil) && back?.risk.rule == "declared-protected")
            _ = try await c.call(.done(chatId: DeclaredIDs.chat, body: HoldBody(holdMs: 3000)))
            advance(fake, clock, 3)
            let done = try await latest(c, DeclaredIDs.chat)
            #expect(derived(done) && done?.state == .doneForNow && done?.stream == nil && done?.risk == routine)
            #expect(words(done?.reason) == "done_for_now: Done for now 14:20")
            fake.sessionReplies(session, text: nil)
            let again = try await latest(c, DeclaredIDs.chat)
            #expect(derived(again) && again?.state == .open && again?.stream == .rest && again?.risk == routine)
        }
        do {
            // The session's last response is no longer the one that asked: the chat leaves as a chat does, `Answered in
            // the pane`, and comes back, derived, with the session's next message.
            let (fake, c, _) = try await setup(.protected, "declared-protected")
            fake.withdraws(DeclaredIDs.chat, .resolvedInSession)
            let left = try await latest(c, DeclaredIDs.chat)
            #expect(derived(left) && left?.state == .resolvedElsewhere && left?.stream == nil && left?.risk == routine)
            #expect(words(left?.reason) == "answered_in_pane: Answered in the pane")
            fake.sessionReplies(session, text: "The next thing.")
            let again = try await latest(c, DeclaredIDs.chat)
            #expect(derived(again) && again?.state == .open && again?.stream == .rest && again?.reason == nil)
        }
        do {
            // A risk under a rule of the chat's own is the chat's own, and stays when the declaration ends.
            let (fake, c, _) = try await setup(.protected, "vocab:git push")
            fake.sessionReplies(session, text: "Noted.")
            let chat = try await latest(c, DeclaredIDs.chat)
            #expect(derived(chat) && chat?.risk == Risk(level: .protected, rule: "vocab:git push", contextWord: nil))
        }
        do {
            // A card that a declaration decorates is no chat: its close leaves what was declared on it as it is.
            let (fake, c, _) = self.setup()
            fake.withdraws(DeclaredIDs.menu, .answeredInPane)
            let menu = try await latest(c, DeclaredIDs.menu)
            #expect(menu?.shape == "declared" && menu?.risk.rule == "declared-risky" && menu?.timeSensitive.value == true)
        }
    }

    /// The app stream's ledger, Task 1 ("the fake's kept winner is never cleared"): the winner that the fake keeps for
    /// an item closed on outside evidence goes when the item is in its run again, as hera names a winner from the item
    /// as it stands (`_winner`) and never from a close that is over.
    @Test func aKeptWinnerGoesWhenItsItemComesBack() async throws {
        let (fake, c, clock) = setup()
        fake.withdraws(DeclaredIDs.menu, .answeredInPane)
        let first = await refused { try await c.call(.answer(itemId: DeclaredIDs.menu, body: answer(DeclaredIDs.menu, "2", clock))) }
        #expect(summary(first) == "409 already_answered Already answered in the pane.")
        // The card is in its run again, as hera's engine stores one whose source shows it open once more.
        let head = try await sync(c).head
        let card = String(decoding: Fixtures.data("declared-menu"), as: UTF8.self)
            .replacingOccurrences(of: #""seq": 1042, "rev": 1"#, with: #""seq": \#(head + 1), "rev": 9"#)
        fake.emit(#"{"seq": \#(head + 1), "at": "2026-11-07T22:20:05.000Z", "type": "item", "data": \#(card)}"#)
        let back = try await latest(c, DeclaredIDs.menu)
        #expect(back?.state == .open && back?.stream == .blocking && back?.rev == 9)
        _ = try await c.call(.answer(itemId: DeclaredIDs.menu, body: answer(DeclaredIDs.menu, "2", clock)))
        advance(fake, clock, 3)
        #expect(try await latest(c, DeclaredIDs.menu)?.state == .answered)
        let later = await refused { try await c.call(.answer(itemId: DeclaredIDs.menu, body: answer(DeclaredIDs.menu, "1", clock))) }
        #expect(summary(later) == "409 already_answered Already answered on iPhone: 2.")
        #expect(later?.body.winner?.by == .app && later?.body.winner?.deviceId == "7c1e2b9a40d3" && later?.body.winner?.choice == "2")

        // The same for an item that a write of the fake's own brings back: a chat withdrawn, back with its session's
        // next message and put down by Done for now, is no longer the withdrawal's.
        fake.withdraws(DeclaredIDs.chat, .resolvedInSession)
        fake.sessionReplies("d5e6f7a8-1794050000", text: "The next thing.")
        _ = try await c.call(.done(chatId: DeclaredIDs.chat, body: HoldBody(holdMs: 3000)))
        advance(fake, clock, 3)
        let done = try await latest(c, DeclaredIDs.chat)
        let again = await refused { try await c.call(.done(chatId: DeclaredIDs.chat, body: HoldBody(holdMs: 3000))) }
        #expect(again?.status == 409 && again?.body.error.code == "already_answered")
        #expect(again?.body.winner?.at == done?.reason?.at && done?.state == .doneForNow)
    }

    /// What hera serves since this wave's F4 (C1.2): a declared poll that comes back into its run, here by Mark unread,
    /// has no Reply to take back, so its `reply` stays `null`; its Chat is present and disabled until the next tick,
    /// which serves it as its session's chat again.
    @Test func aDeclaredPollThatComesBackHasNoReplyAndItsChatAgainAtTheNextTick() async throws {
        let (fake, c, clock) = setup()
        let chat = Escape(enabled: true, via: .conductor, reason: nil)
        _ = try await c.call(.read(itemId: DeclaredIDs.poll, body: ReadBody(read: true, reason: "read", holdMs: 3000)))
        advance(fake, clock, 3)
        let read = try await latest(c, DeclaredIDs.poll)
        #expect(read?.state == .markedRead && read?.escapes.reply == nil && read?.escapes.chat == chat)
        _ = try await c.call(.read(itemId: DeclaredIDs.poll, body: ReadBody(read: false, reason: nil, holdMs: 3000)))
        advance(fake, clock, 3)
        let back = try await latest(c, DeclaredIDs.poll)
        #expect(back?.state == .open && back?.stream == .blocking)
        #expect(back?.escapes.reply == nil)
        #expect(back?.escapes.chat == Escape(enabled: false, via: nil, reason: "Needs the pane for now"))
        advance(fake, clock, 1)
        let shaped = try await latest(c, DeclaredIDs.poll)
        #expect(shaped?.state == .open && shaped?.escapes.reply == nil && shaped?.escapes.chat == chat)
    }
}
