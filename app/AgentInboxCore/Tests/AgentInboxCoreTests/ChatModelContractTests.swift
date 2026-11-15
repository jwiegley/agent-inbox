import Foundation
import Synchronization
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What `ChatModelTests` leaves open about a chat (§7.2 to §7.8, §9.5, §13.13, C1.6, C2.2, C3.1, C3.4, C11.1, C11.7): every
/// divider and muted line, the order and the folding, an undone message, where reading resumes, the bottom, the chips and the
/// title, a chat that takes no text, a newer snapshot, the message body, the hold and the strip's title, the device's refusals,
/// confirmations and a new send over one, hera's refusals, Undo, also once the chat has closed, hera's copy of John's message,
/// one message per tap, offline and lost sends, how long the line under the composer lasts, a Positron chat's text held in
/// memory only and fetched again while a personal chat keeps its own, Send again, Done for now and Mark read, what the chat
/// showed at the tap of a send, a chip and Send again, the pinned answer bars, the draft, and the lines.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct ChatModelContractTests {
    let clock = TestClock()
    let zone = TimeZone(identifier: "America/Los_Angeles")!
    let chatId = "chat:48d63b54-1793914207"
    let pageId = "page:fedcba9876543210fedcba9876543210"

    /// What the flow reads at every write, changed between writes.
    @MainActor final class Knobs {
        var holdMs = 3000
        var connection: ConnectionState
        init(_ connection: ConnectionState) { self.connection = connection }
    }

    /// How many of a test's tasks have finished.
    @MainActor final class Finished {
        var count = 0
    }

    /// A chat model and what it was built from.
    struct Chat {
        let model: ChatModel
        let store: InboxStore
        let outbox: Outbox
        let flow: AnswerFlow
        let knobs: Knobs
    }

    // MARK: Helpers

    var messagesPath: String { "/v1/chats/\(chatId)/messages" }

    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.streamBasicItems().first { $0.id == id }!
        change(&item)
        return item
    }

    /// A chat model for `chat` over `t`, its store holding `messages`, loaded unless `load` is false; `inFront` says whether
    /// the app is in front.
    func open(
        _ chat: Item, _ t: any HTTPTransport, messages: [ChatMessage] = [], store: InboxStore? = nil, knobs: Knobs? = nil,
        load: Bool = true, inFront: @escaping @MainActor () -> Bool = { true }
    ) async throws -> Chat {
        let clock = self.clock, knobs = knobs ?? Knobs(.live(lastHeard: clock.now))
        let store = try store ?? InboxStore.inMemory(), outbox = Outbox(store: store)
        try store.apply(SyncBatch(items: [], messages: messages, holds: [], roster: nil, next: 0, counts: nil, health: nil, audit: nil))
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { clock.now })
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { knobs.holdMs }, connection: { knobs.connection }, now: { clock.now },
            timeZone: zone)
        let model = ChatModel(
            chat: chat, client: client, store: store, flow: flow, outbox: outbox, now: { clock.now }, timeZone: zone,
            inFront: inFront)
        if load { await model.load() }
        return Chat(model: model, store: store, outbox: outbox, flow: flow, knobs: knobs)
    }

    /// `2026-11-07T22:{minute}:00.000Z`, which is 14:{minute} in Los Angeles.
    func time(_ minute: Int) -> String { String(format: "2026-11-07T22:%02d:00.000Z", minute) }

    func message(
        _ id: String, seq: Int, at: String = "2026-11-07T22:02:00.000Z", from: MessageFrom = .agent, via: String? = nil,
        text: String? = "text", divider: String? = nil, delivery: Delivery? = nil, withheld: Bool = false, rev: Int = 1
    ) -> ChatMessage {
        ChatMessage(
            chatId: chatId, messageId: id, seq: seq, rev: rev, from: from, via: via, deviceId: nil, at: WireTime(string: at)!,
            text: text, format: from == .agent ? .markdown : .plain, ask: nil, binding: nil, divider: divider,
            afterOtherInput: false, delivery: delivery, withheld: withheld)
    }

    func delivery(_ state: DeliveryState, resend: Bool = false) -> Delivery {
        Delivery(state: state, wait: nil, line: nil, holdId: nil, dueAt: nil, savedAt: nil, sentAt: nil, repliedAt: nil, resend: resend)
    }

    /// `message` as the store keeps a Positron chat's: withheld, without its text and its ask (C1.6).
    func withheld(_ message: ChatMessage) -> ChatMessage {
        var copy = message
        copy.text = nil
        copy.ask = nil
        copy.withheld = true
        return copy
    }

    /// `n` lines: `1` to `n`, joined by LF.
    func lines(_ n: Int) -> String { (1...n).map(String.init).joined(separator: "\n") }

    func json(_ value: some Encodable) -> String { String(decoding: try! WireCoding.encoder.encode(value), as: UTF8.self) }

    /// `GET /v1/chats/{id}/messages`'s answer: `messages`, which hera serves newest first.
    func page(_ messages: [ChatMessage]) -> String {
        json(MessagesPage(messages: messages.sorted { $0.seq > $1.seq }.map { Lossy(value: $0) }, more: false))
    }

    func accepted(_ hold: String, op: String = "message", due: String = "2026-11-07T22:20:08.000Z") -> String {
        #"{"hold_id": "\#(hold)", "due_at": "\#(due)", "op": "\#(op)", "target": "\#(chatId)", "answer_id": null, "message_id": null, "replayed": false}"#
    }

    func refusal(_ code: String, _ reason: String, args: String = "{}") -> String {
        #"{"error": {"code": "\#(code)", "reason": "\#(reason)", "args": \#(args), "retry_after_s": null}}"#
    }

    /// Keeps `messages` in `store`, as a sync does.
    func keep(_ messages: [ChatMessage], in store: InboxStore) throws {
        try store.apply(SyncBatch(items: [], messages: messages, holds: [], roster: nil, next: 0, counts: nil, health: nil, audit: nil))
    }

    func body(_ r: HTTPRequest) -> [String: Any] { (try? JSONSerialization.jsonObject(with: r.body) as? [String: Any]) ?? [:] }

    func posts(_ t: ScriptedTransport) -> [HTTPRequest] { t.sent.map(\.request).filter { $0.method == "POST" } }

    func gets(_ t: ScriptedTransport) -> [String] { t.sent.map(\.request).filter { $0.method == "GET" }.map(\.path) }

    /// Waits up to 60 s for `condition`, which a fetch in the background makes true. The bound only ends a test that would
    /// hang; the expectations after it say what failed (F27).
    func eventually(_ condition: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while ContinuousClock.now < deadline {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(10))
        }
    }

    func folds(_ messages: [ChatMessage]) -> [Bool?] {
        ChatModel.entries(from: messages, timeZone: zone).map { entry -> Bool? in
            if case .message(_, let folded) = entry { folded } else { nil }
        }
    }

    // MARK: Entries (§7.2, §7.5, §7.7; C2.2)

    @Test func eachDividerShowsItsLineAtItsTime() {
        let at = time(40)
        let entries = ChatModel.entries(from: [
            message("m-1", seq: 1, at: at, text: nil, divider: "restarted"),
            message("m-2", seq: 2, at: at, text: nil, divider: "binding-lost"),
            message("m-3", seq: 3, at: at, text: nil, divider: "fresh-context"),
            message("m-4", seq: 4, at: at, text: nil, divider: "a-break-this-build-does-not-know"),
        ], timeZone: zone)
        #expect(entries == [
            .divider(id: "m-1", text: "Session restarted 14:40: new conversation"),
            .divider(id: "m-2", text: "Session restarted 14:40: new conversation"),
            .divider(id: "m-3", text: "Fresh context 14:40"),
            .divider(id: "m-4", text: "Session restarted 14:40: new conversation"),
        ])
        let utc = ChatModel.entries(from: [message("m-1", seq: 1, at: at, text: nil, divider: "fresh-context")], timeZone: .gmt)
        #expect(utc == [.divider(id: "m-1", text: "Fresh context 22:40")])
    }

    @Test func inputFromOutsideTheChatIsMutedAndKeptVerbatim() throws {
        let typed = "**not bold** `x`\u{2028}[a](b) e\u{301}"
        let entries = ChatModel.entries(from: [
            message("m-1", seq: 1, from: .other, via: "pane", text: typed),
            message("m-2", seq: 2, from: .other, via: "pane", text: nil, withheld: true),
            message("m-3", seq: 3, from: .other, via: "session", text: "hello"),
            message("m-4", seq: 4, from: .other, via: nil, text: "hello"),
        ], timeZone: zone)
        #expect(entries == [
            .muted(id: "m-1", text: "You, in the pane: " + typed),
            .muted(id: "m-2", text: "You, in the pane"),
            .muted(id: "m-3", text: "Another session sent a message"),
            .muted(id: "m-4", text: "Another session sent a message"),
        ])
        guard case .muted(_, let text) = try #require(entries.first) else { Issue.record("not muted"); return }
        #expect(Array(text.unicodeScalars) == Array(("You, in the pane: " + typed).unicodeScalars))
    }

    @Test func entriesRunByTheTimeEachWasMadeThenBySeq() {
        let entries = ChatModel.entries(from: [
            message("m-30", seq: 30, at: time(3)),
            message("m-50", seq: 50, at: time(1)),
            message("m-12", seq: 12, at: time(2)),
            message("m-11", seq: 11, at: time(2)),
        ], timeZone: zone)
        // m-50 was changed since it was made, so its seq is the highest: it still comes first, by its `at`.
        #expect(entries.map(\.id) == ["m-50", "m-11", "m-12", "m-30"])
    }

    @Test func onlyAnOlderAgentMessageOfMoreThanTwelveLinesFolds() {
        #expect(folds([
            message("m-1", seq: 1, at: time(1), text: lines(13)),
            message("m-2", seq: 2, at: time(2), text: lines(12)),
            message("m-3", seq: 3, at: time(3), text: lines(40)),
        ]) == [true, false, false])
        // John's messages never fold, and a newer one of his leaves the agent's newest open.
        #expect(folds([
            message("m-1", seq: 1, at: time(1), text: lines(13)),
            message("j-2", seq: 2, at: time(2), from: .john, via: "app", text: lines(20), delivery: delivery(.sent)),
        ]) == [false, false])
        // A divider is no agent message, so the agent's newest is the message before it.
        #expect(folds([
            message("m-1", seq: 1, at: time(1), text: lines(13)),
            message("m-2", seq: 2, at: time(2), text: lines(13)),
            message("m-3", seq: 3, at: time(3), text: nil, divider: "restarted"),
        ]) == [true, false, nil])
        // A message from a sender this build does not know is shown as it came, never folded.
        #expect(folds([
            message("x-1", seq: 1, at: time(1), from: "system", text: lines(30)),
            message("m-2", seq: 2, at: time(2), text: lines(2)),
        ]) == [false, false])
    }

    @Test func anUndoneMessageIsNotListed() {
        let entries = ChatModel.entries(from: [
            message("m-1", seq: 1, at: time(1)),
            message("j-2", seq: 2, at: time(2), from: .john, via: "app", delivery: delivery(.cancelled)),
            message("j-3", seq: 3, at: time(3), from: .john, via: "app", delivery: delivery(.inHold)),
            message("j-4", seq: 4, at: time(4), from: .john, via: "app", delivery: delivery(.heldUnsent, resend: true)),
        ], timeZone: zone)
        #expect(entries.map(\.id) == ["m-1", "j-3", "j-4"])
    }

    // MARK: Where reading resumes

    @Test func theChatOpensAtTheFirstAgentMessageNotSeen() async throws {
        let stored = [
            message("m-996", seq: 996, at: time(2)),
            message("j-998", seq: 998, at: time(20), from: .john, via: "app", delivery: delivery(.sent)),
            message("m-999", seq: 999, at: time(21), text: nil, divider: "restarted"),
            message("m-1000", seq: 1000, at: time(29)),
        ]
        let c = try await open(item(chatId), ScriptedTransport(), messages: stored)
        #expect(c.model.firstUnreadID == "m-996")
        try c.store.setLastReadSeq(996, chatId: chatId)
        await c.model.load()
        // John's message and the divider are passed over.
        #expect(c.model.firstUnreadID == "m-1000")
        try c.model.markSeen()
        #expect(try c.store.lastReadSeq(chatId: chatId) == 1000)
        // Where the chat opened stands until the next load.
        #expect(c.model.firstUnreadID == "m-1000")
        await c.model.load()
        #expect(c.model.firstUnreadID == nil)
    }

    @Test func markSeenNeverLowersTheMark() async throws {
        let c = try await open(item(chatId), ScriptedTransport(), messages: [message("m-1000", seq: 1000)])
        try c.store.setLastReadSeq(5000, chatId: chatId)
        try c.model.markSeen()
        #expect(try c.store.lastReadSeq(chatId: chatId) == 5000)
        let empty = try await open(item(pageId), ScriptedTransport())
        try empty.model.markSeen()
        #expect(try empty.store.lastReadSeq(chatId: pageId) == nil)
    }

    // MARK: The bottom, the chips and the live line (§7.2)

    @Test func theBottomFollowsTheComposer() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(item(chatId), t)
        #expect(c.model.bottom == .doneForNow)
        c.model.draft = "x"
        #expect(c.model.bottom == .send)
        c.model.draft = ""
        #expect(c.model.bottom == .doneForNow)
        c.model.draft = "Yes, migrate it."
        await c.model.send()
        #expect(c.model.bottom == .next)
        c.model.draft = "a"
        #expect(c.model.bottom == .send)
        c.model.draft = ""
        #expect(c.model.bottom == .doneForNow)
    }

    @Test func aChatThatTakesNoTextNeedsThePane() async throws {
        let t = ScriptedTransport()
        let cases: [(Item, String)] = [
            (item(pageId), "Answer in the pane"),
            (item(pageId) { $0.marks.needsPane = nil }, "Answer in the pane."),
            (item(chatId) { $0.marks.needsPane = "Answer in the pane: the binding was lost" },
             "Answer in the pane: the binding was lost"),
            (item(chatId) { $0.chat?.route = "telepathy"; $0.marks.needsPane = "a mark" }, "Answer in the pane."),
            (item(chatId) { $0.chat = nil }, "Answer in the pane."),
        ]
        for (chat, line) in cases {
            let c = try await open(chat, t)
            #expect(c.model.bottom == .needsPane(line), "\(line)")
            #expect(c.model.quickReplies.isEmpty)
            c.model.draft = "hello"
            #expect(c.model.bottom == .needsPane(line))
            await c.model.send()
            await c.model.sendQuickReply("Yes")
            #expect(c.model.line == "Answer in the pane." && c.model.draft == "hello")
        }
        #expect(t.sent.isEmpty)
    }

    @Test func chipsWhileTheComposerIsEmptyAndTheLiveLineWhileTheAgentWorks() async throws {
        let working = item(chatId) { $0.chat?.turn = .agent; $0.chat?.liveLine = "Working · running tests · 6m" }
        let c = try await open(working, ScriptedTransport())
        #expect(c.model.liveLine == "Working · running tests · 6m" && c.model.quickReplies == ["Yes", "No"])
        c.model.draft = " "
        #expect(c.model.quickReplies.isEmpty)
        let johns = try await open(item(chatId) { $0.chat?.liveLine = "idle" }, ScriptedTransport())
        #expect(johns.model.liveLine == nil)
    }

    @Test func forgettingLeavesAPersonalChatAsItIs() async throws {
        let working = item(chatId) { $0.chat?.turn = .agent; $0.chat?.liveLine = "Working · running tests · 6m" }
        let c = try await open(working, ScriptedTransport(), messages: [message("m-1000", seq: 1000)])
        c.model.forgetPositronText()
        #expect(c.model.entries.map(\.id) == ["m-1000"] && c.model.liveLine == "Working · running tests · 6m")
        #expect(c.model.quickReplies == ["Yes", "No"])
    }

    /// The chat's title, as the strip's lines name it (§7.2, C1.6): the asker's title as hera gave it; a Positron chat's only
    /// while its text is in memory, `Positron item` before it is fetched and once it is forgotten; and the chat's id when hera
    /// gives none.
    @Test func theTitleIsTheAskersWhileItsTextIsHeld() async throws {
        let personal = try await open(item(chatId), ScriptedTransport())
        #expect(personal.model.title == "ingest-worker-3")
        let t = ScriptedTransport()
        let whole = item(chatId) { $0.positron = true }
        t.on("GET", "/v1/items/\(chatId)", status: 200, json: json(ItemResponse(item: whole)))
        t.on("GET", messagesPath, status: 200, json: page([]))
        let positron = try await open(whole.withheldForm(), t, load: false)
        #expect(positron.model.title == "Positron item")
        await positron.model.load()
        #expect(positron.model.title == "ingest-worker-3")
        // F3: the navigation bar's title, which iPadOS hands to the system, never names the asker of a Positron chat.
        #expect(positron.model.navigationTitle == "Positron item" && personal.model.navigationTitle == "ingest-worker-3")
        positron.model.forgetPositronText()
        #expect(positron.model.title == "Positron item")
        let unnamed = try await open(item(chatId) { $0.asker.title = nil }, ScriptedTransport())
        #expect(unnamed.model.title == chatId)
    }

    @Test func aPersonalChatFollowsItsNewerStoredSnapshot() async throws {
        let c = try await open(item(chatId), ScriptedTransport())
        #expect(c.model.liveLine == nil && c.model.quickReplies == ["Yes", "No"])
        try c.store.upsert(items: [item(chatId) { $0.rev = 2; $0.chat?.turn = .agent; $0.chat?.liveLine = "Working · 1m" }])
        await c.model.load()
        #expect(c.model.liveLine == "Working · 1m")
        try c.store.upsert(items: [item(chatId) {
            $0.rev = 3; $0.chat?.turn = .agent; $0.chat?.liveLine = "Working · 2m"; $0.chat?.quickReplies = []
        }])
        c.model.messagesChanged([])
        #expect(c.model.liveLine == "Working · 2m" && c.model.quickReplies.isEmpty)
        // An older snapshot is not taken.
        try c.store.upsert(items: [item(chatId) { $0.rev = 1 }])
        c.model.messagesChanged([])
        #expect(c.model.liveLine == "Working · 2m")
    }

    // MARK: Sending (§7.4, C3.4)

    @Test func aSendCarriesTheMessageBodyAndShowsItsHold() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 202, json: accepted("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"))
        let c = try await open(item(chatId), t)
        c.knobs.holdMs = 6000
        let text = "Append *speed* most,\u{2028}size `least`. e\u{301}"
        c.model.draft = text
        #expect(try c.store.draft(chatId: chatId) == text)
        await c.model.send()
        let sent = try #require(posts(t).first)
        #expect(posts(t).count == 1 && sent.path == messagesPath)
        let b = body(sent)
        #expect(Set(b.keys) == ["message_id", "text", "as_command", "confirm", "hold_ms", "shown_message_id"])
        let id = try #require(b["message_id"] as? String)
        #expect(Ids.isUUID(id) && b["as_command"] as? Bool == false && b["confirm"] is NSNull && b["hold_ms"] as? Int == 6000)
        #expect((b["text"] as? String).map { Array($0.unicodeScalars) } == Array(text.unicodeScalars))
        guard case .message(let echo, let folded)? = c.model.entries.last else { Issue.record("no echo"); return }
        #expect(c.model.entries.count == 1 && echo.messageId == id && echo.from == .john && echo.via == "app" && !folded)
        #expect(echo.text.map { Array($0.unicodeScalars) } == Array(text.unicodeScalars))
        #expect(echo.delivery?.state == .inHold && echo.delivery?.holdId == "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b")
        #expect(echo.at == WireTime(date: clock.now))
        #expect(c.model.draft.isEmpty && c.model.bottom == .next && c.model.line == nil && c.model.prompt == nil)
        #expect(try c.store.draft(chatId: chatId) == nil)
        #expect(c.flow.strip?.text == "Message to ingest-worker-3 · Undo" && c.flow.strip?.undoable == true)
    }

    @Test func eachMessageHasItsOwnId() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        t.on("POST", messagesPath, status: 202, json: accepted("h-2"))
        let c = try await open(item(chatId), t)
        c.model.draft = "same words"
        await c.model.send()
        c.model.draft = "same words"
        await c.model.send()
        let ids = posts(t).compactMap { body($0)["message_id"] as? String }
        #expect(ids.count == 2 && ids[0] != ids[1] && c.model.entries.count == 2)
    }

    @Test func theDeviceRefusesWhatHeraWouldAndSendsNothing() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(item(chatId), t)
        await c.model.send()
        #expect(c.model.line == "Nothing to send." && t.sent.isEmpty)
        // Characters are counted as hera counts them, in code points: 2,001 of these are 4,002.
        c.model.draft = String(repeating: "👍🏽", count: 2001)
        await c.model.send()
        #expect(c.model.line == "Too long: at most 4000 characters." && t.sent.isEmpty && c.model.draft.count == 2001)
        c.model.draft = String(repeating: "a", count: 4001)
        await c.model.send()
        #expect(c.model.line == "Too long: at most 4000 characters." && t.sent.isEmpty)
        c.model.draft = String(repeating: "a", count: 4000)
        await c.model.send()
        #expect(posts(t).count == 1 && c.model.line == nil && c.model.draft.isEmpty)
    }

    /// Ruling on the chat's lines (Task 25b): text that is empty once its whitespace is trimmed is refused on the device as
    /// hera refuses it (`empty_text`, C11.1's `Nothing to send.`): nothing is sent or queued, and the composer keeps the text.
    @Test func whitespaceAloneIsNothingToSend() async throws {
        let t = ScriptedTransport()
        let c = try await open(item(chatId), t)
        for text in [" ", "\n", " \n\t ", "\u{3000}\u{2028}\u{00A0}"] {
            c.model.draft = text
            await c.model.send()
            #expect(c.model.line == "Nothing to send." && c.model.draft == text, "\(text.debugDescription)")
            await c.model.sendQuickReply(text)
            #expect(c.model.line == "Nothing to send.", "\(text.debugDescription) as a chip's word")
        }
        c.knobs.connection = .offline(lastSynced: clock.now)
        c.model.draft = " \n "
        await c.model.send()
        #expect(try t.sent.isEmpty && c.outbox.all().isEmpty && c.model.line == "Nothing to send." && c.model.draft == " \n ")
        // Words around the whitespace are something to send, kept as they stand.
        c.knobs.connection = .live(lastHeard: clock.now)
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        c.model.draft = " \u{2028}ok\t"
        await c.model.send()
        let sent = try #require(posts(t).first)
        #expect(posts(t).count == 1 && body(sent)["text"] as? String == " \u{2028}ok\t")
    }

    @Test func theStripNamesAChatWithoutATitleByItsId() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(item(chatId) { $0.asker.title = nil }, t)
        await c.model.sendQuickReply("Yes")
        #expect(c.flow.strip?.text == "Message to \(chatId) · Undo")
    }

    @Test func aChipSendsItsWordAsJohnsOwnMessage() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(item(chatId), t)
        await c.model.sendQuickReply("Yes")
        let b = body(try #require(posts(t).first))
        #expect(b["text"] as? String == "Yes" && b["as_command"] as? Bool == false && b["confirm"] is NSNull)
        guard case .message(let echo, _)? = c.model.entries.first else { Issue.record("no echo"); return }
        #expect(echo.text == "Yes" && c.model.draft.isEmpty && c.model.bottom == .next)
    }

    @Test func aCommandGoesAgainUnderItsIdOnceConfirmed() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 422, json: refusal("confirm_command", "Send as a command?"))
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(item(chatId), t)
        c.model.draft = "/compact"
        await c.model.send()
        #expect(c.model.prompt == .command && c.model.draft == "/compact" && c.model.line == nil && c.model.entries.isEmpty)
        await c.model.confirmPrompt()
        let sent = posts(t).map(body)
        try #require(sent.count == 2)
        #expect(sent[0]["message_id"] as? String == sent[1]["message_id"] as? String)
        #expect(sent[0]["as_command"] as? Bool == false && sent[1]["as_command"] as? Bool == true && sent[1]["confirm"] is NSNull)
        #expect(sent[1]["text"] as? String == "/compact")
        #expect(c.model.prompt == nil && c.model.draft.isEmpty && c.model.entries.count == 1 && c.model.bottom == .next)
    }

    @Test func confirmationsAddUpUnderOneId() async throws {
        let t = ScriptedTransport()
        let control = #"{"control": "pause", "effect": "pause ingest-steward: it stops nudging and offering"}"#
        t.on("POST", messagesPath, status: 422, json: refusal("confirm_control", "Confirm: pause.", args: control))
        t.on("POST", messagesPath, status: 422, json: refusal("confirm_command", "Send as a command?"))
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(item(chatId), t)
        c.model.draft = "/pause"
        await c.model.send()
        await c.model.confirmPrompt()
        #expect(c.model.prompt == .command)
        await c.model.confirmPrompt()
        let sent = posts(t).map(body)
        try #require(sent.count == 3)
        #expect(Set(sent.compactMap { $0["message_id"] as? String }).count == 1)
        #expect(sent[2]["confirm"] as? String == "pause" && sent[2]["as_command"] as? Bool == true)
    }

    @Test func cancellingAConfirmationSendsNothing() async throws {
        let t = ScriptedTransport()
        let control = #"{"control": "pause", "effect": "pause ingest-steward: it stops nudging and offering"}"#
        t.on("POST", messagesPath, status: 422, json: refusal("confirm_control", "Confirm: pause.", args: control))
        let c = try await open(item(chatId), t)
        c.model.draft = "pause"
        await c.model.send()
        #expect(c.model.prompt == .control(name: "pause", effect: "pause ingest-steward: it stops nudging and offering"))
        c.model.cancelPrompt()
        await c.model.confirmPrompt()
        #expect(c.model.prompt == nil && posts(t).count == 1 && c.model.draft == "pause" && c.model.entries.isEmpty)
    }

    @Test func aNewSendClosesAConfirmationStillOpen() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 422, json: refusal("confirm_command", "Send as a command?"))
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(item(chatId), t)
        c.model.draft = "/compact"
        await c.model.send()
        #expect(c.model.prompt == .command)
        c.model.draft = "compact it, please"
        await c.model.send()
        let sent = posts(t).map(body)
        try #require(sent.count == 2)
        #expect(c.model.prompt == nil && sent[1]["text"] as? String == "compact it, please" && sent[1]["as_command"] as? Bool == false)
        // The confirmation no longer stands: confirming now sends nothing.
        await c.model.confirmPrompt()
        #expect(posts(t).count == 2)
    }

    @Test func anyOtherRefusalShowsHerasLineAndKeepsTheText() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 422, json: refusal("use_answer_bar", "Use the answer bar."))
        t.on("POST", messagesPath, status: 422, json: refusal("confirm_control", "Confirm: pause."))
        t.on("POST", messagesPath, status: 503, json: refusal("writes_disabled", "Answers paused on hera."))
        let c = try await open(item(chatId), t)
        c.model.draft = "A, only if cheap"
        await c.model.send()
        #expect(c.model.line == "Use the answer bar." && c.model.prompt == nil && c.model.draft == "A, only if cheap")
        #expect(c.model.bottom == .send)
        // A confirmation hera asks for without naming the control cannot be confirmed: its line shows instead.
        await c.model.send()
        #expect(c.model.line == "Confirm: pause." && c.model.prompt == nil)
        await c.model.send()
        #expect(c.model.line == "Answers paused on hera." && c.model.draft == "A, only if cheap")
        #expect(try c.outbox.all().isEmpty)
        #expect(c.model.entries.isEmpty && c.flow.strip == nil && posts(t).count == 3)
    }

    @Test func undoPutsTheTextBackInTheComposer() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now })
        let c = try await open(item(chatId), fake)
        c.model.draft = "Append speed most."
        await c.model.send()
        #expect(c.model.entries.count == 1 && c.model.draft.isEmpty)
        await c.flow.undo()
        #expect(fake.requests.last?.method == "DELETE")
        #expect(c.model.draft == "Append speed most." && c.model.entries.isEmpty && c.model.bottom == .send)
        // What John typed since stays, after the text that comes back.
        await c.model.send()
        c.model.draft = "And keep it greppable."
        await c.flow.undo()
        #expect(c.model.draft == "Append speed most.\nAnd keep it greppable." && c.model.entries.isEmpty)
    }

    @Test func undoAfterTheChatClosedPutsTheTextInItsStoredDraft() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now })
        let store = try InboxStore.inMemory()
        var chat: Chat? = try await open(item(chatId), fake, store: store)
        let flow = try #require(chat?.flow)
        weak let closed = chat?.model
        chat?.model.draft = "Append speed most."
        await chat?.model.send()
        #expect(try store.draft(chatId: chatId) == nil)
        // The chat closes and nothing holds its model, while the strip still offers the message's Undo.
        chat = nil
        #expect(closed == nil && flow.strip?.text == "Message to ingest-worker-3 · Undo")
        await flow.undo()
        #expect(fake.requests.last?.method == "DELETE" && flow.strip == nil)
        #expect(try store.draft(chatId: chatId) == "Append speed most.")
        // The composer holds it when the chat opens again. Sent from there, and the chat closed with other words kept in its
        // draft, the text that comes back goes before them.
        var again: Chat? = try await open(item(chatId), fake, store: store)
        let againFlow = try #require(again?.flow)
        weak let closedAgain = again?.model
        #expect(again?.model.draft == "Append speed most." && again?.model.bottom == .send)
        await again?.model.send()
        again?.model.draft = "And keep it greppable."
        again = nil
        #expect(closedAgain == nil)
        #expect(try store.draft(chatId: chatId) == "And keep it greppable.")
        await againFlow.undo()
        #expect(try store.draft(chatId: chatId) == "Append speed most.\nAnd keep it greppable.")
    }

    @Test func aClosedPositronChatsUndoneTextIsNeverStored() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now })
        let store = try InboxStore.inMemory()
        var chat: Chat? = try await open(item(chatId) { $0.positron = true }, fake, store: store)
        let flow = try #require(chat?.flow)
        weak let closed = chat?.model
        chat?.model.draft = "Retry the shard on gpu-7."
        await chat?.model.send()
        chat = nil
        #expect(closed == nil)
        await flow.undo()
        // hera drops it, and the text does not reach the store: a Positron chat's draft lives in its model alone (C1.6).
        #expect(fake.requests.last?.method == "DELETE" && flow.strip == nil)
        #expect(try store.draft(chatId: chatId) == nil)
    }

    // MARK: Text put back (ruling on text put back into a chat, Task 25b)

    /// `takeBack` puts text into the composer before anything typed since, on a line of its own, shows the line it is given,
    /// `nil` clearing it, and keeps a personal chat's draft as a keystroke does; a Positron chat's stays in the model.
    @Test func takeBackPutsTheTextBeforeWhatWasTypedAndShowsItsLine() async throws {
        let c = try await open(item(chatId), ScriptedTransport())
        c.model.takeBack(text: "Keep it greppable.", line: "Not sent · Send")
        #expect(c.model.draft == "Keep it greppable." && c.model.line == "Not sent · Send" && c.model.bottom == .send)
        #expect(try c.store.draft(chatId: chatId) == "Keep it greppable.")
        c.model.draft = "And the 2025 archive."
        c.model.takeBack(text: "Append speed most.", line: nil)
        #expect(c.model.draft == "Append speed most.\nAnd the 2025 archive." && c.model.line == nil)
        #expect(try c.store.draft(chatId: chatId) == "Append speed most.\nAnd the 2025 archive.")
        let positron = try await open(item(chatId) { $0.positron = true }, ScriptedTransport(), load: false)
        positron.model.takeBack(text: "Retry the shard on gpu-7.", line: "Not sent · Send")
        #expect(positron.model.draft == "Retry the shard on gpu-7." && positron.model.line == "Not sent · Send")
        #expect(try positron.store.draft(chatId: chatId) == nil)
    }

    /// An Undo hera settles once the model that sent the message has gone goes through the flow's `putBack`, which
    /// `InboxApp` routes to the chat's open model: a chat opened again meanwhile takes the text before what John typed
    /// since, and its next keystroke keeps both (Task 24's New 1).
    @Test func anUndoAfterTheChatClosedReachesTheChatOpenedAgain() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now })
        let store = try InboxStore.inMemory(), id = chatId, clock = self.clock
        var first: Chat? = try await open(item(chatId), fake, store: store)
        let flow = try #require(first?.flow), outbox = try #require(first?.outbox)
        weak let closed = first?.model
        first?.model.draft = "Append speed most."
        await first?.model.send()
        first = nil
        #expect(closed == nil && flow.strip?.text == "Message to ingest-worker-3 · Undo")
        let client = GatewayClient(transport: fake, identity: TestIdentity(), journal: store, now: { clock.now })
        let again = ChatModel(chat: item(chatId), client: client, store: store, flow: flow, outbox: outbox, now: { clock.now }, timeZone: zone)
        await again.load()
        flow.putBack = { [weak again] chatId, text, line in
            guard chatId == id, let again else { return false }
            again.takeBack(text: text, line: line)
            return true
        }
        again.draft = "And keep it greppable."
        await flow.undo()
        #expect(fake.requests.last?.method == "DELETE")
        #expect(try again.draft == "Append speed most.\nAnd keep it greppable." && store.draft(chatId: chatId) == again.draft)
        again.draft += "!"
        #expect(try store.draft(chatId: chatId) == "Append speed most.\nAnd keep it greppable.!")
    }

    /// A message queued offline that hera refuses at the flush comes back to its open chat with `Not sent · Send` (ruling on
    /// Task 23's due messages), and the composer and the stored draft hold it again.
    @Test func aMessageRefusedAtTheFlushComesBackToItsOpenChat() async throws {
        let t = ScriptedTransport(), id = chatId
        let c = try await open(item(chatId), t, knobs: Knobs(.offline(lastSynced: clock.now)))
        c.flow.putBack = { [weak model = c.model] chatId, text, line in
            guard chatId == id, let model else { return false }
            model.takeBack(text: text, line: line)
            return true
        }
        c.model.draft = "Keep it greppable."
        await c.model.send()
        #expect(c.model.line == "Queued: sends when hera answers" && c.model.draft.isEmpty && t.sent.isEmpty)
        c.knobs.connection = .live(lastHeard: clock.now)
        t.on("POST", messagesPath, status: 422, json: refusal("use_answer_bar", "Use the answer bar."))
        await c.flow.flush()
        #expect(try c.outbox.all().isEmpty && posts(t).count == 1)
        #expect(c.model.draft == "Keep it greppable." && c.model.line == "Not sent · Send" && c.model.bottom == .send)
        #expect(try c.store.draft(chatId: chatId) == "Keep it greppable.")
    }

    @Test func herasCopyReplacesJohnsOwn() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now })
        let c = try await open(item(chatId), fake)
        c.model.draft = "Keep it greppable."
        await c.model.send()
        guard case .message(let echo, _)? = c.model.entries.first else { Issue.record("no echo"); return }
        let copy = ChatMessage(
            chatId: chatId, messageId: echo.messageId, seq: 1013, rev: 2, from: .john, via: "app", deviceId: "7c1e2b9a40d3",
            at: WireTime(date: clock.now), text: "Keep it greppable.", format: .plain, ask: nil, binding: "9a8b7c6d5e4f3a2b1c0d9e8f",
            divider: nil, afterOtherInput: false,
            delivery: Delivery(
                state: .saved, wait: nil, line: "Saved", holdId: nil, dueAt: nil, savedAt: WireTime(date: clock.now), sentAt: nil,
                repliedAt: nil, resend: false),
            withheld: false)
        try c.store.apply(SyncBatch(items: [], messages: [copy], holds: [], roster: nil, next: 0, counts: nil, health: nil, audit: nil))
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        #expect(c.model.entries == [.message(copy, folded: false)])
    }

    @Test func oneTapSendsOneMessage() async throws {
        let t = HeldBack()
        t.script.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        t.script.on("POST", messagesPath, status: 202, json: accepted("h-2"))
        t.script.on("POST", messagesPath, status: 202, json: accepted("h-3"))
        let c = try await open(item(chatId), t)
        c.model.draft = "once"
        let first = Task { await c.model.send() }
        try await eventually { t.arrived == 1 }
        // Two more taps while the first message is held. They are awaited only after the release, so that a model that sends
        // them fails this test instead of waiting forever on a held request.
        let finished = Finished()
        let again = Task { await c.model.send(); finished.count += 1 }
        let chip = Task { await c.model.sendQuickReply("Yes"); finished.count += 1 }
        try await eventually { finished.count == 2 || t.arrived > 1 }
        t.release()
        await first.value
        await again.value
        await chip.value
        #expect(t.arrived == 1 && c.model.draft.isEmpty && c.model.entries.count == 1)
    }

    /// M14: text John types while a message from the composer is on its way stays in the composer; the sent text leaves it,
    /// with the line break after it, once hera holds the message or the outbox keeps it. A draft John edited meanwhile, so
    /// that it no longer begins with the sent text, stays whole; and a chip's word leaves the composer alone.
    @Test func textTypedWhileAMessageIsOnItsWayStays() async throws {
        let t = HeldBack()
        t.script.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        t.script.on("POST", messagesPath, status: 202, json: accepted("h-2"))
        let c = try await open(item(chatId), t)
        c.model.draft = "Migrate it."
        let sending = Task { await c.model.send() }
        try await eventually { t.arrived == 1 }
        c.model.draft = "Migrate it.\nAnd the archive."
        t.release()
        await sending.value
        #expect(c.model.draft == "And the archive." && c.model.entries.count == 1)

        c.model.draft = "Done?"
        let again = Task { await c.model.send() }
        try await eventually { t.arrived == 2 }
        c.model.draft = "Is it done?"
        t.release()
        await again.value
        #expect(c.model.draft == "Is it done?", "edited meanwhile: it stays whole")

        // Kept by the outbox: the same.
        let u = ScriptedTransport()
        let posted = u.gate("POST", messagesPath)
        u.fail(.lan, with: .lost)
        u.fail(.wg, with: .lost)
        let d = try await open(item(chatId), u)
        d.model.draft = "Keep it greppable."
        let keeping = Task { await d.model.send() }
        try await posted.arrived()
        d.model.draft = "Keep it greppable. Please"
        posted.open()
        await keeping.value
        #expect(d.model.line == "Queued: sends when hera answers" && d.model.draft == " Please")
    }

    // MARK: Offline and lost sends (§9.5, CC-18)

    @Test func offlineAPersonalMessageWaitsInTheOutbox() async throws {
        let t = ScriptedTransport()
        let c = try await open(item(chatId), t, knobs: Knobs(.offline(lastSynced: clock.now)))
        c.knobs.holdMs = 6000
        c.model.draft = "Keep it greppable."
        await c.model.send()
        #expect(t.sent.isEmpty)
        let entry = try #require(try c.outbox.all().first)
        #expect(try c.outbox.all().count == 1)
        #expect(entry.kind == .message && entry.target == chatId && entry.text == "Keep it greppable." && Ids.isUUID(entry.id))
        #expect(entry.holdMs == 6000 && entry.givenAt == WireTime(date: clock.now) && entry.title == "ingest-worker-3")
        #expect(c.model.draft.isEmpty && c.model.line == "Queued: sends when hera answers" && c.model.bottom == .next)
        #expect(try c.store.draft(chatId: chatId) == nil && c.model.entries.isEmpty)
    }

    @Test func aLostSendWaitsInTheOutboxUnderItsId() async throws {
        let t = ScriptedTransport()
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        let c = try await open(item(chatId), t)
        c.model.draft = "Keep it greppable."
        await c.model.send()
        let ids = posts(t).compactMap { body($0)["message_id"] as? String }
        #expect(ids.count == 2 && Set(ids).count == 1)
        #expect(try c.outbox.all().map(\.id) == [ids[0]])
        #expect(c.model.line == "Queued: sends when hera answers" && c.model.draft.isEmpty)
    }

    @Test func theQueuedLineLastsWhileTheMessageWaitsInTheOutbox() async throws {
        /// hera's copy of John's message `id`, made at 14:`minute` and saved.
        func saved(_ id: String, seq: Int, minute: Int, _ text: String) -> ChatMessage {
            message(id, seq: seq, at: time(minute), from: .john, via: "app", text: text, delivery: delivery(.saved))
        }
        let c = try await open(item(chatId), ScriptedTransport(), knobs: Knobs(.offline(lastSynced: clock.now)))
        c.model.draft = "Keep it greppable."
        await c.model.send()
        let first = try #require(try c.outbox.all().first?.id)
        #expect(c.model.line == "Queued: sends when hera answers")
        // A sync that lists other messages leaves it.
        let reply = message("m-1000", seq: 1000)
        try keep([reply], in: c.store)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        #expect(c.model.line == "Queued: sends when hera answers")
        // The outbox's send reached hera, and a sync lists hera's copy.
        try keep([saved(first, seq: 1001, minute: 21, "Keep it greppable.")], in: c.store)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        #expect(c.model.line == nil && c.model.entries.map(\.id) == ["m-1000", first])
        // The line speaks of the last message queued: an earlier one listed leaves it, and a load that lists it clears it.
        c.model.draft = "And the 2025 archive."
        await c.model.send()
        let second = try #require(try c.outbox.all().first { $0.id != first }?.id)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        #expect(c.model.line == "Queued: sends when hera answers")
        try keep([saved(second, seq: 1002, minute: 22, "And the 2025 archive.")], in: c.store)
        await c.model.load()
        #expect(c.model.line == nil && c.model.entries.map(\.id) == ["m-1000", first, second])
        // A message that leaves the outbox unlisted, sent and not yet synced, or moved back to its composer after 600 s, no
        // longer waits there either.
        c.model.draft = "Then compact."
        await c.model.send()
        let third = try #require(try c.outbox.all().first { $0.id != first && $0.id != second }?.id)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        #expect(c.model.line == "Queued: sends when hera answers")
        try c.outbox.remove(id: third)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        #expect(c.model.line == nil && c.model.entries.map(\.id) == ["m-1000", first, second])
    }

    @Test func aSyncLeavesTheLineOfARefusedSend() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 422, json: refusal("use_answer_bar", "Use the answer bar."))
        let c = try await open(item(chatId), t)
        c.model.draft = "A, only if cheap"
        await c.model.send()
        try keep([message("m-1000", seq: 1000)], in: c.store)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        await c.model.load()
        #expect(c.model.line == "Use the answer bar." && c.model.entries.map(\.id) == ["m-1000"])
    }

    @Test func aLostConfirmedMessageStaysInTheComposerAndGoesAgainUnderItsId() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 422, json: refusal("confirm_command", "Send as a command?"))
        let c = try await open(item(chatId), t)
        c.model.draft = "/compact"
        await c.model.send()
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        await c.model.confirmPrompt()
        // The outbox keeps no confirmation, so the message stays with John.
        #expect(try c.outbox.all().isEmpty)
        #expect(c.model.draft == "/compact" && c.model.line == "Not sent · Send" && c.model.bottom == .send)
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        await c.model.send()
        let ids = posts(t).compactMap { body($0)["message_id"] as? String }
        #expect(ids.count == 4 && Set(ids).count == 1 && c.model.line == nil && c.model.draft.isEmpty)
    }

    @Test func offlineAPositronMessageStaysInTheComposer() async throws {
        let t = ScriptedTransport()
        t.on("GET", messagesPath, status: 200, json: page([]))
        let c = try await open(item(chatId) { $0.positron = true }, t)
        c.knobs.connection = .offline(lastSynced: clock.now)
        c.model.draft = "Retry the shard on gpu-7."
        await c.model.send()
        #expect(posts(t).isEmpty && c.model.draft == "Retry the shard on gpu-7.")
        #expect(c.model.line == "Not sent · Send" && c.model.bottom == .send)
        #expect(try c.outbox.all().isEmpty)
        #expect(try c.store.draft(chatId: chatId) == nil)
    }

    @Test func aPositronMessageLostOnItsWayGoesAgainUnderItsId() async throws {
        let t = ScriptedTransport()
        t.on("GET", messagesPath, status: 200, json: page([]))
        let c = try await open(item(chatId) { $0.positron = true }, t)
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        c.model.draft = "Retry the shard on gpu-7."
        await c.model.send()
        #expect(c.model.draft == "Retry the shard on gpu-7." && c.model.line == "Not sent · Send")
        #expect(try c.outbox.all().isEmpty)
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        t.on("POST", messagesPath, status: 202, json: accepted("h-2"))
        await c.model.send()
        // Other words are another message, with an id of its own.
        c.model.draft = "Retry it on gpu-8."
        await c.model.send()
        let ids = posts(t).compactMap { body($0)["message_id"] as? String }
        #expect(ids.count == 4 && ids[0] == ids[1] && ids[1] == ids[2] && ids[3] != ids[0])
        #expect(try c.store.draft(chatId: chatId) == nil)
    }

    // MARK: A Positron chat's text (C1.6, §13.13)

    @Test func aPositronChatsTextIsFetchedIntoMemoryOnly() async throws {
        let t = ScriptedTransport()
        let positron = item(chatId) { $0.positron = true }
        let messages = [
            message("m-996", seq: 996, at: time(2), text: "Which constraints matter to you?"),
            message("j-998", seq: 998, at: time(20), from: .john, via: "app", text: "Append speed most.", delivery: delivery(.sent)),
            message("m-1000", seq: 1000, at: time(29), text: "Shall I also migrate the 2025 archive now?"),
        ]
        t.on("GET", messagesPath, status: 200, json: page(messages))
        let store = try InboxStore.inMemory()
        try store.upsert(items: [positron])
        let c = try await open(positron, t, store: store)
        #expect(c.model.entries == messages.map { ChatEntry.message($0, folded: false) })
        #expect(c.model.firstUnreadID == "m-996")
        // The copy held is whole and as new as the store's, so only the messages are fetched.
        #expect(gets(t) == [messagesPath])
        #expect(try store.messages(chatId: chatId).isEmpty)
        c.model.draft = "Yes"
        #expect(try store.draft(chatId: chatId) == nil)
        // A seq is no text: where John's reading stands is kept.
        try c.model.markSeen()
        #expect(try store.lastReadSeq(chatId: chatId) == 1000)
        #expect(try c.outbox.all().isEmpty)
    }

    @Test func forgettingDropsThePositronTextAndLoadingFetchesItAgain() async throws {
        let t = ScriptedTransport()
        let positron = item(chatId) { $0.positron = true; $0.chat?.turn = .agent; $0.chat?.liveLine = "Working · running tests · 6m" }
        let reply = message("m-1000", seq: 1000, text: "Shall I also migrate the 2025 archive now?")
        t.on("GET", messagesPath, status: 200, json: page([reply]))
        let c = try await open(positron, t)
        #expect(c.model.entries.count == 1 && c.model.liveLine == "Working · running tests · 6m" && c.model.quickReplies == ["Yes", "No"])
        c.model.draft = "Yes, and"
        c.model.forgetPositronText()
        #expect(c.model.entries.isEmpty && c.model.liveLine == nil && c.model.draft == "Yes, and")
        c.model.draft = ""
        #expect(c.model.quickReplies.isEmpty)
        t.on("GET", "/v1/items/\(chatId)", status: 200, json: json(ItemResponse(item: positron)))
        t.on("GET", messagesPath, status: 200, json: page([reply]))
        await c.model.load()
        #expect(c.model.entries == [.message(reply, folded: false)])
        #expect(c.model.liveLine == "Working · running tests · 6m" && c.model.quickReplies == ["Yes", "No"])
        #expect(gets(t) == [messagesPath, "/v1/items/\(chatId)", messagesPath])
    }

    @Test func aFetchThatComesBackAfterForgettingIsDropped() async throws {
        let t = HeldBack()
        t.script.on("GET", messagesPath, status: 200, json: page([message("m-1000", seq: 1000)]))
        let c = try await open(item(chatId) { $0.positron = true }, t, load: false)
        let loading = Task { await c.model.load() }
        try await eventually { t.arrived == 1 }
        c.model.forgetPositronText()
        t.release()
        await loading.value
        #expect(t.arrived == 1 && c.model.entries.isEmpty && c.model.firstUnreadID == nil)
    }

    @Test func aWithheldPositronChatIsFetchedWholeWhenShown() async throws {
        let t = ScriptedTransport()
        let whole = item(chatId) { $0.positron = true }
        t.on("GET", "/v1/items/\(chatId)", status: 200, json: json(ItemResponse(item: whole)))
        t.on("GET", messagesPath, status: 200, json: page([]))
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(whole.withheldForm(), t)
        #expect(c.model.quickReplies == ["Yes", "No"])
        await c.model.sendQuickReply("Yes")
        #expect(c.flow.strip?.text == "Message to ingest-worker-3 · Undo")
        // A chat whose text cannot be fetched names no title.
        let bare = ScriptedTransport()
        bare.on("GET", messagesPath, status: 200, json: page([]))
        bare.on("POST", messagesPath, status: 202, json: accepted("h-2"))
        let unnamed = try await open(whole.withheldForm(), bare)
        #expect(unnamed.model.quickReplies.isEmpty && unnamed.model.line == nil)
        await unnamed.model.sendQuickReply("Yes")
        #expect(unnamed.flow.strip?.text == "Message to Positron item · Undo")
    }

    @Test func aFetchThatFailsSaysWhy() async throws {
        let t = ScriptedTransport()
        t.on("GET", messagesPath, status: 403, json: refusal("device_revoked", "This device was revoked."))
        let refused = try await open(item(chatId) { $0.positron = true }, t)
        #expect(refused.model.line == "This device was revoked." && refused.model.entries.isEmpty)
        let lost = ScriptedTransport()
        lost.fail(.lan, with: .notConnected)
        lost.fail(.wg, with: .notConnected)
        let offline = try await open(item(chatId) { $0.positron = true }, lost)
        #expect(offline.model.line == "Offline · last synced 14:20")
    }

    @Test func aFetchThatSucceedsClearsTheLineOfOneThatFailed() async throws {
        let t = ScriptedTransport()
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        let c = try await open(item(chatId) { $0.positron = true }, t)
        #expect(c.model.line == "Offline · last synced 14:20" && c.model.entries.isEmpty)
        let reply = message("m-1000", seq: 1000, text: "Shall I also migrate the 2025 archive now?")
        t.on("GET", messagesPath, status: 200, json: page([reply]))
        await c.model.load()
        #expect(c.model.line == nil && c.model.entries == [.message(reply, folded: false)])
        // A refusal's line too, here cleared by a fetch that the store's news asks for.
        t.on("GET", messagesPath, status: 403, json: refusal("device_revoked", "This device was revoked."))
        await c.model.load()
        #expect(c.model.line == "This device was revoked." && c.model.entries == [.message(reply, folded: false)])
        let newer = message("m-1001", seq: 1001, at: time(30), text: "Migrated.")
        t.on("GET", messagesPath, status: 200, json: page([newer, reply]))
        c.model.messagesChanged([withheld(reply), withheld(newer)])
        try await eventually { c.model.entries.count == 2 }
        #expect(c.model.line == nil && c.model.entries == [.message(reply, folded: false), .message(newer, folded: false)])
        // A send starts afresh: a failed fetch's line goes, as the last send's does.
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        await c.model.load()
        #expect(c.model.line == "Offline · last synced 14:20")
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        await c.model.sendQuickReply("Yes")
        #expect(c.model.line == nil && c.flow.strip?.text == "Message to ingest-worker-3 · Undo")
        // Send again too.
        let held = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        await c.model.load()
        #expect(c.model.line == "Offline · last synced 14:20")
        t.on("POST", "\(messagesPath)/\(held)/resend", status: 202, json: accepted("h-r", op: "resend"))
        await c.model.resend(held)
        #expect(c.model.line == nil)
    }

    @Test func aFetchLeavesTheLineOfAMessageStillInTheComposer() async throws {
        let t = ScriptedTransport()
        let reply = message("m-1000", seq: 1000, text: "Shall I also migrate the 2025 archive now?")
        t.on("GET", messagesPath, status: 200, json: page([reply]))
        let c = try await open(item(chatId) { $0.positron = true }, t)
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        c.model.draft = "Retry the shard on gpu-7."
        await c.model.send()
        #expect(c.model.line == "Not sent · Send")
        t.on("GET", messagesPath, status: 200, json: page([reply]))
        await c.model.load()
        #expect(c.model.line == "Not sent · Send" && c.model.draft == "Retry the shard on gpu-7.")
        // A fetch that fails since says so; once one succeeds, the line is the message's again, which still waits.
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        await c.model.load()
        #expect(c.model.line == "Offline · last synced 14:20")
        t.on("GET", messagesPath, status: 200, json: page([reply]))
        await c.model.load()
        #expect(c.model.line == "Not sent · Send" && c.model.bottom == .send)
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        await c.model.send()
        #expect(c.model.line == nil && c.model.draft.isEmpty)
    }

    @Test func aPositronChatFetchesWhatTheStoreShowsIsNew() async throws {
        let t = ScriptedTransport()
        let first = message("m-996", seq: 996, at: time(2), text: "Which constraints matter to you?")
        let reply = message("m-1000", seq: 1000, at: time(29), text: "Done: day segments in JSONL.")
        t.on("GET", messagesPath, status: 200, json: page([first]))
        let c = try await open(item(chatId) { $0.positron = true }, t)
        // The store's withheld copy of what is held: nothing new.
        c.model.messagesChanged([withheld(first)])
        t.on("GET", messagesPath, status: 200, json: page([reply, first]))
        c.model.messagesChanged([withheld(first), withheld(reply)])
        try await eventually { c.model.entries.count == 2 }
        #expect(c.model.entries == [.message(first, folded: false), .message(reply, folded: false)])
        #expect(gets(t) == [messagesPath, messagesPath])
        // The same list, and a message older than the oldest fetched, are no reason to fetch.
        c.model.messagesChanged([withheld(message("m-5", seq: 5, at: time(1))), withheld(first), withheld(reply)])
        // `load()` is the barrier, with no wait of a fixed length (M49). A fetch is a main-actor task, which one yield lets
        // begin; `load()` then awaits a fetch on its way, and asks for one more once that one ends, so that a fetch the same
        // list had started shows as one more.
        t.on("GET", messagesPath, status: 200, json: page([reply, first]))
        await Task.yield()
        await c.model.load()
        #expect(gets(t).count == 3, "the same list, or an older message, fetched")
        // A newer revision of one held is.
        var edited = reply
        edited.rev = 2
        edited.seq = 1001
        edited.text = "Done: day segments in JSONL, and tests pass."
        t.on("GET", messagesPath, status: 200, json: page([edited, first]))
        c.model.messagesChanged([withheld(first), withheld(edited)])
        try await eventually { gets(t).count == 4 }
        try await eventually { c.model.entries.last == .message(edited, folded: false) }
        #expect(c.model.entries.last == .message(edited, folded: false) && gets(t).count == 4)
        // Once forgotten, nothing is fetched until the next load, which is the barrier again: the chat's own copy, then one
        // page, and nothing a fetch started meanwhile would add.
        c.model.forgetPositronText()
        c.model.messagesChanged([withheld(first), withheld(edited), withheld(message("m-1002", seq: 1002, at: time(40)))])
        #expect(c.model.entries.isEmpty)
        t.on("GET", messagesPath, status: 200, json: page([edited, first]))
        await Task.yield()
        await c.model.load()
        #expect(gets(t) == Array(repeating: messagesPath, count: 4) + ["/v1/items/\(chatId)", messagesPath])
    }

    @Test func aPositronChatFetchesItsNewerSnapshot() async throws {
        let t = ScriptedTransport()
        let positron = item(chatId) { $0.positron = true }
        let store = try InboxStore.inMemory()
        try store.upsert(items: [positron])
        t.on("GET", messagesPath, status: 200, json: page([]))
        let c = try await open(positron, t, store: store)
        let working = item(chatId) { $0.positron = true; $0.rev = 2; $0.chat?.turn = .agent; $0.chat?.liveLine = "Working · 6m" }
        try store.upsert(items: [working])
        t.on("GET", "/v1/items/\(chatId)", status: 200, json: json(ItemResponse(item: working)))
        t.on("GET", messagesPath, status: 200, json: page([]))
        // Ruling on Task 35's timing (Task 35b): the gate holds the fetch's page of messages until the test has seen it asked
        // for, where waiting on the live line alone raced that request.
        let fetching = t.gate("GET", messagesPath)
        c.model.messagesChanged([])
        try await fetching.arrived()
        fetching.open()
        try await eventually { c.model.liveLine != nil }
        #expect(c.model.liveLine == "Working · 6m")
        // The store's copy is withheld, and it never stands in for the text.
        #expect(try store.item(id: chatId)?.chat?.liveLine == nil)
        #expect(gets(t) == [messagesPath, "/v1/items/\(chatId)", messagesPath])
    }

    // MARK: Send again, Done for now and Mark read (§7.3, §7.7)

    @Test func sendAgainGoesWithANewResendId() async throws {
        let t = ScriptedTransport()
        let held = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        t.on("POST", "\(messagesPath)/\(held)/resend", status: 202, json: accepted("h-r", op: "resend"))
        let c = try await open(item(chatId), t)
        c.knobs.holdMs = 6000
        await c.model.resend(held)
        let sent = try #require(posts(t).first)
        let b = body(sent)
        #expect(sent.path == "\(messagesPath)/\(held)/resend" && Set(b.keys) == ["resend_id", "hold_ms", "shown_message_id"])
        #expect((b["resend_id"] as? String).map(Ids.isUUID) == true && b["hold_ms"] as? Int == 6000)
        #expect(c.model.line == nil && c.flow.strip?.text == "Message to ingest-worker-3 · Undo")
        c.knobs.connection = .offline(lastSynced: clock.now)
        await c.model.resend(held)
        #expect(c.model.line == "Offline · last synced 14:20" && posts(t).count == 1)
        c.knobs.connection = .live(lastHeard: clock.now)
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        await c.model.resend(held)
        #expect(c.model.line == "Offline · last synced 14:20")
        let ids = posts(t).compactMap { body($0)["resend_id"] as? String }
        #expect(ids.count == 3 && ids[1] == ids[2] && ids[0] != ids[1])
    }

    /// Ruling on the chat's lines (Task 25b): Send again's offline line, offline at the tap or with no answer, speaks of the
    /// connection, so a fetch that succeeds or a sync clears it (Task 24's New 2); hera's refusal of Send again speaks of the
    /// send, and stays until the next.
    @Test func sendAgainsOfflineLineGoesOnceHeraAnswers() async throws {
        let held = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", offline = "Offline · last synced 14:20"
        // A Positron chat: a fetch that succeeds clears it.
        let t = ScriptedTransport()
        t.on("GET", messagesPath, status: 200, json: page([]))
        let positron = try await open(item(chatId) { $0.positron = true }, t)
        positron.knobs.connection = .offline(lastSynced: clock.now)
        await positron.model.resend(held)
        #expect(positron.model.line == offline)
        positron.knobs.connection = .live(lastHeard: clock.now)
        t.on("GET", messagesPath, status: 200, json: page([message("m-1000", seq: 1000)]))
        await positron.model.load()
        #expect(positron.model.line == nil && positron.model.entries.map(\.id) == ["m-1000"])
        // No answer came: the same.
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        await positron.model.resend(held)
        #expect(positron.model.line == offline)
        t.on("GET", messagesPath, status: 200, json: page([message("m-1000", seq: 1000)]))
        await positron.model.load()
        #expect(positron.model.line == nil)

        // A personal chat: a sync clears it.
        let personal = try await open(item(chatId), ScriptedTransport(), knobs: Knobs(.offline(lastSynced: clock.now)))
        await personal.model.resend(held)
        #expect(personal.model.line == offline)
        try keep([message("m-1001", seq: 1001)], in: personal.store)
        personal.model.messagesChanged(try personal.store.messages(chatId: chatId))
        #expect(personal.model.line == nil && personal.model.entries.map(\.id) == ["m-1001"])

        // A change that does not name the chat clears it too, and gives the chat no messages (`heardHera()`; review 1 of Task
        // 30b).
        let unnamed = try await open(item(chatId), ScriptedTransport(), knobs: Knobs(.offline(lastSynced: clock.now)))
        await unnamed.model.resend(held)
        #expect(unnamed.model.line == offline)
        try keep([message("m-1001", seq: 1001)], in: unnamed.store)
        unnamed.model.heardHera()
        #expect(unnamed.model.line == nil && unnamed.model.entries.isEmpty)

        // hera's refusal is the send's line, and a sync leaves it, whether it names the chat or not.
        let refusing = ScriptedTransport()
        refusing.on("POST", "\(messagesPath)/\(held)/resend", status: 422, json: refusal("resend_needs_pane", "Session restarted: answer in the pane."))
        let refused = try await open(item(chatId), refusing)
        await refused.model.resend(held)
        refused.model.messagesChanged(try refused.store.messages(chatId: chatId))
        #expect(refused.model.line == "Session restarted: answer in the pane.")
        refused.model.heardHera()
        #expect(refused.model.line == "Session restarted: answer in the pane.")
    }

    /// Ruling on Task 30b's Positron chat (Task 35b): a Positron chat whose fetch of its text got no answer shows the offline
    /// line, and fetches its text again once hera is heard (`heardHera()`), whose page then shows.
    @Test func aPositronChatWhoseFetchWasLostFetchesAgainOnceHeraIsHeard() async throws {
        let t = ScriptedTransport()
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        let positron = try await open(item(chatId) { $0.positron = true }, t)
        #expect(positron.model.line == "Offline · last synced 14:20" && positron.model.entries.isEmpty)
        t.on("GET", messagesPath, status: 200, json: page([message("m-1000", seq: 1000)]))
        positron.model.heardHera()
        #expect(positron.model.line == nil)
        try await eventually { !positron.model.entries.isEmpty }
        #expect(positron.model.entries.map(\.id) == ["m-1000"] && positron.model.line == nil)
        // Once the fetch has come, hera heard again fetches nothing more. `load()` is the barrier, with no wait of a fixed
        // length (ruling on Task 35b's 50 ms sleep, M49): a fetch is a main-actor task, which one yield lets begin, and
        // `load()` awaits one on its way and asks for one more, so that a fetch heardHera() had started shows as one more.
        let fetched = gets(t)
        positron.model.heardHera()
        t.on("GET", messagesPath, status: 200, json: page([message("m-1000", seq: 1000)]))
        await Task.yield()
        await positron.model.load()
        #expect(gets(t) == fetched + [messagesPath])
    }

    // MARK: The refill after a resync (C3.2, F12)

    func page(_ messages: [ChatMessage], more: Bool) -> String {
        json(MessagesPage(messages: messages.sorted { $0.seq > $1.seq }.map { Lossy(value: $0) }, more: more))
    }

    /// F12: a resync empties the stored messages, and a message the sync brings after it does not bring back those before. A
    /// chat opened after the resync pages `GET /v1/chats/{id}/messages` with `before` while `more`, stores what comes, and
    /// lists the conversation whole; opened again at the same resync, it fetches nothing.
    @Test func aChatOpenedAfterAResyncIsRefilledPageByPage() async throws {
        let t = ScriptedTransport(), store = try InboxStore.inMemory()
        let m1 = message("m-1", seq: 1, at: time(1)), m2 = message("m-2", seq: 2, at: time(2)), m3 = message("m-3", seq: 3, at: time(3))
        try keep([m1, m2], in: store)
        try store.replaceAll(open: [], history: [], head: 10)
        try keep([m3], in: store)
        t.on("GET", messagesPath, status: 200, json: page([m3, m2], more: true))
        t.on("GET", messagesPath, status: 200, json: page([m1], more: false))
        let c = try await open(item(chatId), t, store: store)
        #expect(c.model.entries.map(\.id) == ["m-1", "m-2", "m-3"])
        #expect(try store.messages(chatId: chatId).map(\.messageId) == ["m-1", "m-2", "m-3"])
        let queries = t.sent.map(\.request).filter { $0.method == "GET" }.map(\.query)
        #expect(queries.count == 2 && !queries[0].contains("before=") && queries[1].contains("before=2"))
        _ = try await open(item(chatId), t, store: store)
        #expect(gets(t).count == 2)
    }

    /// The re-review of slice A: a chat that left the stream more than 7 days ago, opened from the history after a resync,
    /// is refilled withheld: no text or ask of its messages reaches the store (§13.7), whether or not retention has run since.
    @Test func aChatPastItsContentDaysIsRefilledWithheld() async throws {
        for pruneFirst in [false, true] {
            let t = ScriptedTransport(), store = try InboxStore.inMemory()
            let old = item(chatId) {
                $0.stream = nil
                $0.reason = Reason(code: "marked_read", text: "Marked read", at: WireTime(date: clock.now - 8 * 86_400))
            }
            try store.replaceAll(open: [], history: [old], head: 10)
            if pruneFirst { try store.prune(now: WireTime(date: clock.now)) }
            t.on("GET", messagesPath, status: 200, json: page([message("m-1", seq: 1), message("m-2", seq: 2)]))
            _ = try await open(old, t, store: store)
            #expect(gets(t) == [messagesPath])
            let kept = try store.messages(chatId: chatId)
            #expect(kept.map(\.messageId) == ["m-1", "m-2"], "pruned first: \(pruneFirst)")
            #expect(kept.allSatisfy { $0.withheld && $0.text == nil && $0.ask == nil }, "pruned first: \(pruneFirst)")
        }
    }

    /// The re-review of slice A: a chat lists the messages the store holds at once, while the refill after a resync is on
    /// its way, and lists the refilled ones when it ends.
    @Test func aChatListsItsStoredMessagesWhileItsRefillIsOnItsWay() async throws {
        let t = ScriptedTransport(), store = try InboxStore.inMemory()
        try store.replaceAll(open: [], history: [], head: 10)
        let m1 = message("m-1", seq: 1, at: time(1)), m2 = message("m-2", seq: 2, at: time(2))
        try keep([m2], in: store)
        let gate = t.gate("GET", messagesPath)
        t.on("GET", messagesPath, status: 200, json: page([m2, m1], more: false))
        let c = try await open(item(chatId), t, store: store, load: false)
        let loading = Task { await c.model.load() }
        try await gate.arrived()
        #expect(c.model.entries.map(\.id) == ["m-2"])
        gate.open()
        await loading.value
        #expect(c.model.entries.map(\.id) == ["m-1", "m-2"])
    }

    /// The re-review of slice A (M37): a refill starts only while the app is in front; out of it, the chat is owed one, which
    /// runs once hera is heard in front. A refill stopped as the app leaves the front keeps nothing, shows no line, and leaves
    /// the chat's resync epoch unmarked, so that it runs again.
    @Test func aRefillStartsOnlyInFrontAndStopsWhenTheAppLeaves() async throws {
        @MainActor final class Front { var isIn = false }
        let t = ScriptedTransport(), store = try InboxStore.inMemory(), front = Front()
        try store.replaceAll(open: [], history: [], head: 10)
        let m1 = message("m-1", seq: 1, at: time(1))
        let c = try await open(item(chatId), t, store: store, inFront: { front.isIn })
        c.model.messagesChanged([])
        c.model.heardHera()
        #expect(gets(t).isEmpty)
        // In front, hera heard runs the refill owed; the app leaves while it is on its way. The page still comes back, as
        // hera's answer to a request already sent would, and the stopped refill keeps nothing of it.
        front.isIn = true
        t.on("GET", messagesPath, status: 200, json: page([m1], more: false), delay: .seconds(60))
        c.model.heardHera()
        try await eventually { gets(t).count == 1 }
        front.isIn = false
        await c.model.stopRefilling()
        #expect(try store.refillEpoch(chatId: chatId) != nil && store.messages(chatId: chatId).isEmpty)
        #expect(c.model.entries.isEmpty && c.model.line == nil)
        // In front again, the next load refills it.
        front.isIn = true
        t.on("GET", messagesPath, status: 200, json: page([m1], more: false))
        await c.model.load()
        #expect(c.model.entries.map(\.id) == ["m-1"])
        #expect(try store.refillEpoch(chatId: chatId) == nil)
    }

    /// F12: a chat no resync emptied fetches nothing on opening; a refill that fails leaves the chat marked, shows the line,
    /// and runs again once hera is heard.
    @Test func aChatIsRefilledOnlyAfterAResyncAndARefillThatFailedRunsAgain() async throws {
        let t = ScriptedTransport(), store = try InboxStore.inMemory()
        _ = try await open(item(chatId), t, messages: [message("m-1", seq: 1)], store: store)
        #expect(gets(t).isEmpty)
        try store.replaceAll(open: [], history: [], head: 10)
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        let c = try await open(item(chatId), t, store: store)
        #expect(c.model.entries.isEmpty && c.model.line != nil)
        t.on("GET", messagesPath, status: 200, json: page([message("m-1", seq: 1)], more: false))
        c.model.heardHera()
        try await eventually { c.model.entries.map(\.id) == ["m-1"] }
        #expect(c.model.entries.map(\.id) == ["m-1"] && c.model.line == nil)
    }

    @Test func leavingIsDoneForNowForAChatAndMarkReadForAPage() async throws {
        let fake = FakeGateway(now: { [clock] in clock.now })
        let chat = try await open(item(chatId), fake)
        await chat.model.leave()
        let done = try #require(fake.requests.last)
        #expect(done.method == "POST" && done.path == "/v1/chats/\(chatId)/done" && body(done)["hold_ms"] as? Int == 3000)
        #expect(chat.flow.strip?.text == "Done for now · ingest-worker-3 · Undo")
        let page = try await open(item(pageId), fake)
        await page.model.leave()
        let read = try #require(fake.requests.last)
        #expect(read.path == "/v1/items/\(pageId)/read" && body(read)["reason"] as? String == "read")
        #expect(page.flow.strip?.text == "Marked read · mail-dev · Undo")
    }

    // MARK: What the chat showed (C3.4; CC-74)

    /// Review Focus 4.
    @Test func whatTheChatShowedIsItsNewestAgentMessageAsListed() {
        func shown(_ m: [ChatMessage]) -> String? { ChatModel.shownMessageId(in: ChatModel.entries(from: m, timeZone: zone)) }
        let johns = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        #expect(shown([]) == nil)
        #expect(shown([message(johns, seq: 1, from: .john, delivery: delivery(.sent))]) == nil)
        // By `at`, then `seq`: the message that joined the log last is not the newest listed.
        #expect(shown([message("m-5", seq: 5, at: time(3)), message("m-7", seq: 7, at: time(1))]) == "m-5")
        #expect(shown([message("m-5", seq: 5, at: time(3)), message("m-7", seq: 7, at: time(3))]) == "m-7")
        // His own message, a divider, a line of other input and a sender this build does not know are no agent's message.
        #expect(shown([message("m-5", seq: 5, at: time(1)),
                       message(johns, seq: 6, at: time(2), from: .john, delivery: delivery(.inHold)),
                       message("m-7", seq: 7, at: time(3), from: .other, divider: "restarted"),
                       message("m-8", seq: 8, at: time(4), from: .other, via: "pane"),
                       message("m-9", seq: 9, at: time(5), from: MessageFrom(rawValue: "observer")),
                       message("m-10", seq: 10, at: time(6), divider: "fresh-context")]) == "m-5")
        // A message of his that was undone is not listed, and changes nothing.
        #expect(shown([message("m-5", seq: 5, at: time(1)),
                       message(johns, seq: 6, at: time(2), from: .john, delivery: delivery(.cancelled))]) == "m-5")
        // An id out of C3.4's form is not sent: hera would refuse the whole message, on the direct route too.
        #expect(shown([message("m-5", seq: 5, at: time(1)), message("a-6", seq: 6, at: time(2))]) == nil)
    }

    @Test func aSendAndAChipNameTheNewestAgentMessageListedAtTheirTap() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(
            item(chatId), t, messages: [message("m-995", seq: 995, at: time(1)), message("m-999", seq: 999, at: time(2))])
        c.model.draft = "Yes, migrate it."
        await c.model.send()
        await c.model.sendQuickReply("Yes")
        // His echo, listed last after the first send, is his own.
        #expect(posts(t).map { body($0)["shown_message_id"] as? String } == ["m-999", "m-999"])

        // A chat that lists no agent message names none: the key is there, as `null`.
        let t2 = ScriptedTransport()
        t2.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let none = try await open(item(chatId), t2)
        none.model.draft = "Yes, migrate it."
        await none.model.send()
        #expect(try posts(t2).count == 1 && body(#require(posts(t2).first))["shown_message_id"] is NSNull)

        // A Positron chat names the newest message it fetched, and none once its text is forgotten.
        let t3 = ScriptedTransport()
        t3.on("GET", messagesPath, status: 200, json: page([message("m-995", seq: 995)]))
        t3.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        t3.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let positron = try await open(item(chatId) { $0.positron = true }, t3)
        positron.model.draft = "Retry the shard on gpu-7."
        await positron.model.send()
        positron.model.forgetPositronText()
        #expect(positron.model.entries.isEmpty)
        positron.model.draft = "Retry it on gpu-8."
        await positron.model.send()
        let sent = posts(t3).map(body)
        try #require(sent.count == 2)
        #expect(sent[0]["shown_message_id"] as? String == "m-995" && sent[1]["shown_message_id"] is NSNull)
    }

    /// Review Focus 3; ruling 16.
    @Test func aConfirmationsSecondTapKeepsTheFirstTapsValue() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 422, json: refusal("confirm_command", "Send as a command?"))
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        let c = try await open(item(chatId), t, messages: [message("m-999", seq: 999, at: time(2))])
        c.model.draft = "/compact"
        await c.model.send()
        #expect(c.model.prompt == .command)
        // The confirmation stands open while a message joins the chat.
        try keep([message("m-1001", seq: 1001, at: time(3))], in: c.store)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        #expect(ChatModel.shownMessageId(in: c.model.entries) == "m-1001" && c.model.prompt == .command)
        await c.model.confirmPrompt()
        let sent = posts(t).map(body)
        try #require(sent.count == 2)
        #expect(sent[0]["message_id"] as? String == sent[1]["message_id"] as? String && sent[1]["as_command"] as? Bool == true)
        #expect(sent.map { $0["shown_message_id"] as? String } == ["m-999", "m-999"])
    }

    /// Ruling 16: a text that came back to the composer and is sent from it again is a new tap, under the id it kept.
    @Test func theSameTextSentAgainFromTheComposerIsANewTapUnderTheIdItKept() async throws {
        let t = ScriptedTransport()
        t.on("POST", messagesPath, status: 422, json: refusal("confirm_command", "Send as a command?"))
        let c = try await open(item(chatId), t, messages: [message("m-999", seq: 999, at: time(2))])
        c.model.draft = "/compact"
        await c.model.send()
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        await c.model.confirmPrompt()
        #expect(c.model.draft == "/compact" && c.model.line == "Not sent · Send")
        try keep([message("m-1001", seq: 1001, at: time(3))], in: c.store)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        await c.model.send()
        let sent = posts(t).map(body)
        #expect(sent.count == 4 && Set(sent.compactMap { $0["message_id"] as? String }).count == 1)
        #expect(sent.map { $0["shown_message_id"] as? String } == ["m-999", "m-999", "m-999", "m-1001"])
    }

    @Test func theOutboxKeepsTheTapsValueWhateverTheChatTakesSince() async throws {
        // Offline at the tap.
        let t = ScriptedTransport()
        let c = try await open(
            item(chatId), t, messages: [message("m-999", seq: 999, at: time(2))], knobs: Knobs(.offline(lastSynced: clock.now)))
        c.model.draft = "Keep it greppable."
        await c.model.send()
        let entry = try #require(try c.outbox.all().first)
        #expect(posts(t).isEmpty && entry.shownMessageId == "m-999")
        try keep([message("m-1001", seq: 1001, at: time(3))], in: c.store)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        c.knobs.connection = .live(lastHeard: clock.now)
        t.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        await c.flow.flush()
        let flushed = body(try #require(posts(t).first))
        #expect(posts(t).count == 1 && flushed["shown_message_id"] as? String == "m-999")
        #expect(flushed["message_id"] as? String == entry.id)

        // A second message, tapped now that the chat lists "m-1001", and lost on its way: the entry it leaves names its own
        // tap's value.
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        c.model.draft = "And the 2025 archive."
        await c.model.send()
        #expect(try c.outbox.all().map(\.shownMessageId) == ["m-1001"])

        // A chat that lists none, offline: its entry names none, and its flush sends `null`.
        let u = ScriptedTransport()
        let none = try await open(item(chatId), u, knobs: Knobs(.offline(lastSynced: clock.now)))
        none.model.draft = "Keep it greppable."
        await none.model.send()
        #expect(try none.outbox.all().map(\.shownMessageId) == [nil])
        none.knobs.connection = .live(lastHeard: clock.now)
        u.on("POST", messagesPath, status: 202, json: accepted("h-1"))
        await none.flow.flush()
        #expect(try posts(u).count == 1 && body(#require(posts(u).first))["shown_message_id"] is NSNull)
    }

    /// Review Focus 1: the value is the tap's also for a send lost on its way; what joins while the POST is out changes nothing.
    @Test func aSendLostOnItsWayLeavesTheTapsValueInTheOutbox() async throws {
        let t = ScriptedTransport()
        let posted = t.gate("POST", messagesPath)
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        let c = try await open(item(chatId), t, messages: [message("m-999", seq: 999, at: time(2))])
        c.model.draft = "Keep it greppable."
        let sending = Task { await c.model.send() }
        try await posted.arrived()
        try keep([message("m-1001", seq: 1001, at: time(3))], in: c.store)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        #expect(ChatModel.shownMessageId(in: c.model.entries) == "m-1001")
        posted.open()
        await sending.value
        #expect(c.model.line == "Queued: sends when hera answers")
        #expect(try c.outbox.all().map(\.shownMessageId) == ["m-999"])
        #expect(posts(t).map { body($0)["shown_message_id"] as? String } == ["m-999", "m-999"])
    }

    /// Ruling 5.
    @Test func sendAgainNamesWhatTheChatListsAtItsOwnTap() async throws {
        let held = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
        let t = ScriptedTransport()
        t.on("POST", "\(messagesPath)/\(held)/resend", status: 202, json: accepted("h-r", op: "resend"))
        t.on("POST", "\(messagesPath)/\(held)/resend", status: 202, json: accepted("h-r", op: "resend"))
        let c = try await open(item(chatId), t, messages: [
            message("m-999", seq: 999, at: time(1)),
            message(held, seq: 1000, at: time(2), from: .john, delivery: delivery(.heldUnsent, resend: true)),
            message("m-1001", seq: 1001, at: time(3)),
        ])
        await c.model.resend(held)
        // Not "m-999", under which he wrote it.
        #expect(try posts(t).count == 1 && body(#require(posts(t).last))["shown_message_id"] as? String == "m-1001")
        try keep([message("m-1002", seq: 1002, at: time(4))], in: c.store)
        c.model.messagesChanged(try c.store.messages(chatId: chatId))
        await c.model.resend(held)
        #expect(try posts(t).count == 2 && body(#require(posts(t).last))["shown_message_id"] as? String == "m-1002")
        // Offline at the tap: nothing is posted, as now.
        c.knobs.connection = .offline(lastSynced: clock.now)
        await c.model.resend(held)
        #expect(posts(t).count == 2)

        // A chat that lists no agent message names none.
        let u = ScriptedTransport()
        u.on("POST", "\(messagesPath)/\(held)/resend", status: 202, json: accepted("h-r", op: "resend"))
        let none = try await open(item(chatId), u)
        await none.model.resend(held)
        #expect(try posts(u).count == 1 && body(#require(posts(u).first))["shown_message_id"] is NSNull)
    }

    // MARK: Pinned answer bars (§7.1, §7.8)

    @Test func pinnedBarsAreTheOpenQuestionsOfTheSessionOrTheSteward() {
        let items = Fixtures.streamBasicItems()
        func pinned(_ chat: Item, _ items: [Item]) -> [String] { ChatModel.pinnedItems(for: chat, in: items).map(\.id) }
        // A session's polls and yes/no items, in the order given.
        #expect(pinned(item(chatId) { $0.asker.sessionId = "c3d4e5f6-1794010000" }, items) == ["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"])
        // Not its notices.
        #expect(pinned(item(chatId) { $0.asker.sessionId = "d4e5f6a7-1794012000" }, items) == ["qna:c1c2c3c4c5c6"])
        // Not a question that left the stream: the page's session has only an answered one.
        #expect(pinned(item(pageId), items).isEmpty)
        let left = items.map { item in
            var copy = item
            if copy.id == "qna:4a5b6c7d8e9f" { copy.stream = nil }
            if copy.id == "qna:9f3c0d1e2a4b" { copy.state = .refused }
            return copy
        }
        // A question refused while still in the stream stays pinned.
        #expect(pinned(item(chatId) { $0.asker.sessionId = "c3d4e5f6-1794010000" }, left) == ["qna:9f3c0d1e2a4b"])
        // A steward's chat pins its own questions only, whatever its session, and only while they are in the stream.
        #expect(pinned(item(chatId) { $0.asker.steward = "nix-steward"; $0.asker.sessionId = "c3d4e5f6-1794010000" }, items)
            == ["stq:nix-steward:nix-4"])
        let decided = items.map { item in
            var copy = item
            if copy.id == "stq:ingest-steward:ingest-2" { copy.stream = nil; copy.state = .answered }
            return copy
        }
        #expect(pinned(item(chatId) { $0.asker.steward = "ingest-steward" }, decided).isEmpty)
        #expect(pinned(item(chatId) { $0.asker.sessionId = nil }, items).isEmpty)
    }

    /// The chat screen keeps of a Positron chat only its withheld form, so that no text of it outlives the app's leaving the
    /// front in the screen's own state (C1.6, §13.13; review 1 of Task 34, I2). The form keeps the chat's session and its
    /// steward, so it pins the same questions as the whole copy.
    ///
    /// Ruling on Task 34's pinned questions (Task 35b): a question pinned while John reads the chat keeps its place once it
    /// leaves the stream, as the store holds it, its bar `.resolved` with Next (§6.8), until the screen closes, or until
    /// a question is pinned after it (the ruling on surprise 3 of the second run on the development gateway, below);
    /// questions pinned later come after the ones drawn.
    @Test func aPinnedQuestionThatResolvesKeepsItsPlaceWithNext() throws {
        let items = Fixtures.streamBasicItems()
        let chat = item(chatId) { $0.asker.sessionId = "c3d4e5f6-1794010000" }
        let open = ChatModel.pinnedItems(for: chat, in: items)
        #expect(open.map(\.id) == ["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"])
        #expect(ChatModel.pinned(open: open, drawn: [], stored: []) == open)

        // The first resolves elsewhere: it leaves the stream, and the store holds it answered.
        var answered = try #require(open.first)
        answered.stream = nil
        answered.state = .answered
        answered.reason = Reason(code: "answered_in_pane", text: "Answered in the pane: B", at: WireTime(date: clock.now))
        let rest = ChatModel.pinnedItems(for: chat, in: items.map { $0.id == answered.id ? answered : $0 })
        #expect(rest.map(\.id) == ["qna:9f3c0d1e2a4b"])
        let kept = ChatModel.pinned(open: rest, drawn: open, stored: [answered])
        #expect(kept == [answered, open[1]])
        let screen = ItemScreen.make(
            item: answered, displayedDigest: answered.displayDigest, now: clock.now, timeZone: zone, size: .standard)
        #expect(screen.bar == .resolved(line: "Answered in the pane: B"))

        // It stays while nothing follows it, however often the stream is read again.
        #expect(ChatModel.pinned(open: rest, drawn: kept, stored: [answered]) == kept)
        // A question pinned later comes after the ones drawn, and the question that had resolved before it leaves the
        // pinned place; one the store no longer holds out of the stream goes too.
        let later = item("qna:4a5b6c7d8e9f") { $0.id = "qna:0a0b0c0d0e0f" }
        #expect(ChatModel.pinned(open: [later] + rest, drawn: kept, stored: [answered]) == [open[1], later])
        #expect(ChatModel.pinned(open: rest, drawn: kept, stored: []) == [open[1]])
        #expect(ChatModel.pinned(open: rest, drawn: kept, stored: [open[0]]) == [open[1]])
    }

    /// Surprise 3 of the second run on the development gateway: after two polls answered in one chat, two answered bars
    /// stood over the composer, each with a Next, and with the keyboard up no message was in sight. Ruling (b): at most
    /// one resolved question keeps its place above the composer, the newest. A question that resolved earlier leaves the
    /// pinned place when a later one resolves or when a new one is pinned; with nothing after it, it stays until the
    /// screen closes.
    @Test func atMostOneResolvedQuestionKeepsItsPlaceTheNewest() throws {
        let chat = item(chatId) { $0.asker.sessionId = "c3d4e5f6-1794010000" }
        let open = ChatModel.pinnedItems(for: chat, in: Fixtures.streamBasicItems())
        let first = try #require(open.first), second = try #require(open.last)
        #expect(open.count == 2 && first.id != second.id)
        func resolved(_ item: Item, seq: Int, _ text: String) -> Item {
            var item = item
            item.stream = nil
            item.state = .answered
            item.seq = seq
            item.reason = Reason(code: "answered", text: text, at: WireTime(date: clock.now))
            return item
        }
        let firstDone = resolved(first, seq: 2001, "Answered 1 · 4 s"), secondDone = resolved(second, seq: 2002, "Answered (text)")

        // Two resolved in order: the first keeps its place beside the open one; once the second resolves, it alone stays.
        let one = ChatModel.pinned(open: [second], drawn: open, stored: [firstDone])
        #expect(one == [firstDone, second])
        let two = ChatModel.pinned(open: [], drawn: one, stored: [firstDone, secondDone])
        #expect(two == [secondDone])
        // Nothing follows: it stays, read after read, until the screen closes.
        #expect(ChatModel.pinned(open: [], drawn: two, stored: [secondDone]) == two)
        #expect(ChatModel.pinned(open: [], drawn: two, stored: [firstDone, secondDone]) == two, "one that left never comes back")

        // A resolved one and a newly pinned open one: the resolved one leaves, and the new one is pinned alone.
        let asked = item("qna:4a5b6c7d8e9f") { $0.id = "qna:0a0b0c0d0e0f" }
        #expect(ChatModel.pinned(open: [asked], drawn: two, stored: [secondDone]) == [asked])
        #expect(ChatModel.pinned(open: [second, asked], drawn: one, stored: [firstDone]) == [second, asked])

        // Two that resolve between one reading of the stream and the next: the newest alone, by the `seq` of its last
        // change, and by its place where those are equal.
        #expect(ChatModel.pinned(open: [], drawn: open, stored: [firstDone, secondDone]) == [secondDone])
        let firstLater = resolved(first, seq: 2003, "Answered 1 · 4 s")
        #expect(ChatModel.pinned(open: [], drawn: open, stored: [firstLater, secondDone]) == [firstLater])
        let sameSeq = resolved(first, seq: 2002, "Answered 1 · 4 s")
        #expect(ChatModel.pinned(open: [], drawn: open, stored: [sameSeq, secondDone]) == [secondDone])

        // One that resolves as a new one is pinned has not been shown resolved yet: it keeps its place, as the newest,
        // beside the new one, and leaves when that one resolves or another is pinned.
        let both = ChatModel.pinned(open: [asked], drawn: [first], stored: [firstDone])
        #expect(both == [firstDone, asked])
        #expect(ChatModel.pinned(open: [asked], drawn: both, stored: [firstDone]) == both)
        let askedDone = resolved(asked, seq: 2004, "Answered in the pane: 2")
        #expect(ChatModel.pinned(open: [], drawn: both, stored: [firstDone, askedDone]) == [askedDone])
        #expect(ChatModel.pinned(open: [asked, second], drawn: both, stored: [firstDone]) == [asked, second])

        // A resolved question that returns to the stream, as after the Undo of its held answer, is open in its place again.
        #expect(ChatModel.pinned(open: [first, second], drawn: one, stored: []) == [first, second])
    }

    @Test func aPositronChatsWithheldFormPinsWhatItsWholeCopyPins() {
        let items = Fixtures.streamBasicItems()
        func pinned(_ chat: Item) -> [String] { ChatModel.pinnedItems(for: chat, in: items).map(\.id) }
        let session = item(chatId) {
            $0.positron = true
            $0.asker.title = "ingest-worker-3"
            $0.asker.sessionId = "c3d4e5f6-1794010000"
        }
        let steward = item(chatId) {
            $0.positron = true
            $0.asker.title = "nix-steward"
            $0.asker.steward = "nix-steward"
        }
        for whole in [session, steward] {
            let withheld = whole.withheldForm()
            #expect(withheld.withheld && withheld.asker.title == nil)
            #expect(!pinned(whole).isEmpty && pinned(withheld) == pinned(whole))
        }
    }

    // MARK: The draft

    @Test func aPersonalChatsDraftOutlivesItsModel() async throws {
        let store = try InboxStore.inMemory()
        let first = try await open(item(chatId), ScriptedTransport(), store: store)
        first.model.draft = "half a thought"
        let second = try await open(item(chatId), ScriptedTransport(), store: store)
        #expect(second.model.draft == "half a thought" && second.model.bottom == .send)
        // A message put back from the outbox is the composer's text when the chat loads.
        try store.setDraft("Keep it greppable.", chatId: chatId)
        let third = try await open(item(chatId), ScriptedTransport(), store: store)
        #expect(third.model.draft == "Keep it greppable.")
        third.model.draft = ""
        #expect(try store.draft(chatId: chatId) == nil)
        // A draft in the composer is not replaced by the stored one.
        third.model.draft = "typed"
        try store.setDraft("stored", chatId: chatId)
        await third.model.load()
        #expect(third.model.draft == "typed")
    }

    // MARK: The lines (C11.1, C11.4, C11.6, appendix A)

    /// The chat screen's own words: C11.4's mark on a reply that follows other input, and its controls' words.
    @Test func theChatScreensOwnWordsReadAsWritten() {
        #expect(Lines.afterOtherInput == "after other input")
        #expect(Lines.message == "Message")
        #expect(Lines.showMore == "Show more")
        #expect(Lines.sendAgain == "Send again")
    }

    @Test func theChatsLinesReadAsWritten() {
        #expect(Lines.sessionRestarted("14:40") == "Session restarted 14:40: new conversation")
        #expect(Lines.freshContext("14:40") == "Fresh context 14:40")
        #expect(Lines.youInThePane("git status") == "You, in the pane: git status")
        #expect(Lines.youInThePane(nil) == "You, in the pane")
        #expect(Lines.anotherSessionSentAMessage == "Another session sent a message")
        #expect(Lines.sendAsCommand == "Send as a command?")
        #expect(Lines.confirmControl("pause ingest-steward: it stops nudging and offering")
            == "Confirm: pause ingest-steward: it stops nudging and offering.")
        #expect(Lines.nothingToSend == "Nothing to send.")
        #expect(Lines.textTooLong == "Too long: at most 4000 characters.")
    }
}

/// A transport that holds each request as it arrives until the test lets them through, then answers it from `script`, so
/// that the test acts while a request is on its way however busy the main actor is, which a delay cannot promise.
private final class HeldBack: HTTPTransport {
    let script = ScriptedTransport()
    private let state = Mutex(State())

    private struct State {
        var arrived = 0
        var open = false
        var held: [CheckedContinuation<Void, Never>] = []
    }

    /// The requests that have arrived, held or let through.
    var arrived: Int {
        state.withLock { $0.arrived }
    }

    /// Lets every held request through, and every later one at once.
    func release() {
        let held = state.withLock { state in
            state.open = true
            defer { state.held = [] }
            return state.held
        }
        for request in held {
            request.resume()
        }
    }

    func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
        await withCheckedContinuation { continuation in
            let open = state.withLock { state in
                state.arrived += 1
                if !state.open { state.held.append(continuation) }
                return state.open
            }
            if open { continuation.resume() }
        }
        return try await script.send(request, via: listener, timeout: timeout)
    }

    func lines(_ request: HTTPRequest, via listener: Listener) async throws
        -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
    {
        try await script.lines(request, via: listener)
    }
}
