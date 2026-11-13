import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What the app does with the gateway as its dialog branch's review left it (the integration ledger's slice F, F2 (a) to
/// (j)), each through the fake gateway, which follows hera there (`FakeFollowsHeraTests`): the refusals a Reply's and a
/// No, then chat's sheet shows as hera wrote them, the item read again after `item_changed`, a winner with no key, the
/// command question for every tool, a dialog that expired, a chat that follows its item events, the same question twice,
/// the direct route's delivery lines, and an item back in its run with its escapes disabled until hera's next tick.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct HeraAsFixedContractTests {
    let clock = TestClock()
    let zone = TimeZone(identifier: "America/Los_Angeles")!
    let poll = "qna:2b3b5c56de32"
    let permission = "qna:4e7a1c9b0d2f"
    let pollSession = "0a1b2c3d-1794000000"
    let dialogSession = "c3d4e5f6-1794010000"
    let proseChat = "chat:0a1b2c3d-1794000000"
    let dialogChat = "chat:c3d4e5f6-1794010000"
    let stewardSession = "5e6f7a8b-1794003600"
    /// John's message of the prose chat that the direct route did not send, `held_unsent` with Send again.
    let notSent = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e"
    let changedLine = "Item changed: look again."

    /// The fake gateway and what talks to it, over one store.
    struct World {
        let fake: FakeGateway
        let client: GatewayClient
        let store: InboxStore
        let outbox: Outbox
        let flow: AnswerFlow
    }

    // MARK: Helpers

    func world() throws -> World {
        let clock = self.clock
        let fake = FakeGateway(fixture: "dialog-basic", now: { clock.now })
        let store = try InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: fake, identity: TestIdentity(), journal: store, now: { clock.now })
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { 3000 }, connection: { .live(lastHeard: clock.now) },
            now: { clock.now }, timeZone: zone, deviceId: "7c1e2b9a40d3")
        flow.readAgain = { id in try? await client.call(.item(id: id)).item }
        return World(fake: fake, client: client, store: store, outbox: outbox, flow: flow)
    }

    /// One sync of hera's whole log into the store, as the app's would bring it, and the flow told of what it brought.
    func sync(_ w: World) async throws {
        let page = try await w.client.call(.sync(
            after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
        var items: [Item] = [], messages: [ChatMessage] = [], holds: [String: Hold] = [:]
        for event in page.events.compactMap(\.value) {
            switch event.payload {
            case .item(let item): items.append(item)
            case .message(let message): messages.append(message)
            case .hold(let hold): holds[hold.holdId] = hold
            default: break
            }
        }
        let latest = holds.keys.sorted().compactMap { holds[$0] }
        try w.store.apply(SyncBatch(
            items: items, messages: messages, holds: latest, roster: nil, next: page.next, counts: nil, health: nil, audit: nil))
        let watched = Set(w.flow.sending).union(w.flow.sheetDrafts.keys).union(w.flow.itemsToWatch)
        w.flow.itemsChanged(try watched.sorted().compactMap { try w.store.item(id: $0) })
        w.flow.holdsChanged(latest)
    }

    func item(_ w: World, _ id: String) throws -> Item {
        try #require(try w.store.item(id: id))
    }

    /// The chat `id`'s model over the world's store, loaded.
    func chat(_ w: World, _ id: String) async throws -> ChatModel {
        let clock = self.clock
        let model = ChatModel(
            chat: try item(w, id), client: w.client, store: w.store, flow: w.flow, outbox: w.outbox, now: { clock.now },
            timeZone: zone)
        await model.load()
        return model
    }

    /// Syncs, and hands `model` its chat's stored messages, as `InboxApp` does for a change that names the chat.
    func bring(_ w: World, to model: ChatModel, _ chatId: String) async throws {
        try await sync(w)
        model.messagesChanged(try w.store.messages(chatId: chatId))
    }

    func advance(_ w: World, _ seconds: TimeInterval) {
        clock.advance(seconds); w.fake.advance(to: clock.now)
    }

    func message(_ id: String, in entries: [ChatEntry]) -> ChatMessage? {
        for case .message(let message, _) in entries where message.messageId == id { return message }
        return nil
    }

    func texts(_ entries: [ChatEntry]) -> [String?] {
        entries.compactMap { if case .message(let message, _) = $0 { message.text } else { nil } }
    }

    func body(_ request: HTTPRequest) -> [String: Any] {
        (try? JSONSerialization.jsonObject(with: request.body) as? [String: Any]) ?? [:]
    }

    func posts(_ fake: FakeGateway, _ suffix: String) -> [HTTPRequest] {
        fake.requests.filter { $0.method == "POST" && $0.path.hasSuffix(suffix) }
    }

    /// The body of the last POST to a path ending in `suffix` that reached the fake.
    func lastBody(_ w: World, _ suffix: String) throws -> [String: Any] {
        body(try #require(posts(w.fake, suffix).last))
    }

    func isHeld(_ result: FlowResult) -> Bool {
        if case .held = result { true } else { false }
    }

    /// Emits the fixture item `name` as `change` leaves its JSON text, with the digest that goes with it.
    func emit(_ fake: FakeGateway, _ name: String, seq: Int = 1012, _ change: (String) -> String) throws {
        var text = change(String(decoding: Fixtures.data(name), as: UTF8.self))
        let item = try WireCoding.decoder.decode(Item.self, from: Data(text.utf8))
        text = text.replacingOccurrences(of: item.displayDigest, with: try #require(DisplayDigest.compute(for: item)))
        fake.emit(#"{"seq": \#(seq), "at": "2026-11-07T22:20:00.000Z", "type": "item", "data": \#(text)}"#)
    }

    // MARK: (b) item_changed reads the item again

    /// F2(b): 409 `item_changed` on a Reply reads the item again, as after a digest that no longer matches, and keeps the
    /// text: where the item did change, the sheet's item is the new version, which the next Send goes against; where only
    /// the router's row could not be read, the same item goes again under the same id.
    @Test func itemChangedReadsTheItemAgainAndKeepsTheText() async throws {
        let w = try world()
        try await sync(w)
        let read = try item(w, poll)
        // hera's copy moves on: the question's wording changes, and its digest with it.
        try emit(w.fake, "c17-poll-r6") { $0.replacingOccurrences(of: "for file (2) only, or both?", with: "for both files?") }
        let gets = { w.fake.requests.filter { $0.method == "GET" && $0.path == "/v1/items/\(self.poll)" }.count }
        #expect(gets() == 0 && w.flow.sheetItem(for: read) == read)
        #expect(await w.flow.reply(read, text: "Both, one migration.") == .refused(line: changedLine))
        #expect(gets() == 1)
        let draft = try #require(w.flow.sheetDrafts[poll])
        #expect(draft.text == "Both, one migration." && draft.line == changedLine)
        let now = w.flow.sheetItem(for: read)
        #expect(now.ask == "Write the migration for both files?" && now.displayDigest != read.displayDigest)
        #expect(isHeld(await w.flow.reply(now, text: "Both, one migration.")))
        #expect(w.flow.sheetDrafts[poll] == nil)

        let v = try world()
        try await sync(v)
        let dialog = try item(v, permission)
        v.fake.routerRow(of: permission, .unreadable)
        let refused = await v.flow.heldChat(on: dialog, text: "Skip the slow ones.", asCommand: false)
        #expect(refused.result == .refused(line: changedLine) && !refused.asksCommand)
        let kept = try #require(v.flow.sheetDrafts[permission])
        #expect(kept.text == "Skip the slow ones." && kept.line == changedLine)
        #expect(v.fake.requests.contains { $0.method == "GET" && $0.path == "/v1/items/\(permission)" })
        #expect(v.flow.sheetItem(for: dialog).displayDigest == dialog.displayDigest)
        v.fake.routerRow(of: permission, .marks(text: nil, chat: nil, no: "3"))
        let held = await v.flow.heldChat(on: v.flow.sheetItem(for: dialog), text: "Skip the slow ones.", asCommand: false)
        #expect(isHeld(held.result) && held.chatId == dialogChat)
        let ids = posts(v.fake, "/chat").map { body($0)["message_id"] as? String }
        #expect(ids.count == 2 && ids[0] == ids[1] && ids[0] == kept.messageId, "the refusal bound nothing")
    }

    /// F2(b): a Positron item's copy read again is held in memory only, and goes at the purge with its draft.
    @Test func aPositronItemReadAgainGoesAtThePurge() async throws {
        let w = try world()
        try await sync(w)
        let positron = "qna:7d0e4b1c9a2f"
        let shown = try item(w, positron).withText(from: "positron-text")
        w.fake.routerRow(of: positron, .unreadable)
        #expect(await w.flow.reply(shown, text: "Retry it once.") == .refused(line: changedLine))
        #expect(w.flow.sheetDrafts[positron]?.positron == true)
        w.flow.forgetPositronDrafts()
        #expect(try w.flow.sheetDrafts[positron] == nil && w.flow.sheetItem(for: item(w, positron)).withheld)
        #expect(try w.store.draft(chatId: positron) == nil)
    }

    // MARK: (f) a chat follows its item events

    /// F2(f): a chat's route, asker and escapes are those of its newest item event, never the first snapshot's: a chat
    /// that had no text path takes text once hera says the direct route carries it, under the session's new title.
    @Test func aChatTakesItsRouteAndItsAskerFromItemEvents() async throws {
        let w = try world()
        let session = "9f8e7d6c-1794030000", chatId = "chat:9f8e7d6c-1794030000"
        try emit(w.fake, "prose-chat") {
            $0.replacingOccurrences(of: pollSession, with: session)
                .replacingOccurrences(of: #""route": "conductor""#, with: #""route": "pane""#)
                .replacingOccurrences(of: #""chat": {"enabled": true, "via": "conductor", "reason": null}"#,
                                      with: #""chat": {"enabled": false, "via": null, "reason": "Needs the pane for now"}"#)
                .replacingOccurrences(of: #""needs_pane": null"#, with: #""needs_pane": "Answer in the pane""#)
                .replacingOccurrences(of: #""title": "ares-pipeline""#, with: #""title": "scratch""#)
        }
        try await sync(w)
        let model = try await chat(w, chatId)
        #expect(model.bottom == .needsPane("Answer in the pane") && model.title == "scratch")
        #expect(EscapeAction.chat(for: try item(w, chatId)) == .none)
        w.fake.catalogLists(session: session, title: "ares-scratch", tool: "codex")
        try await bring(w, to: model, chatId)
        #expect(model.bottom == .next || model.bottom == .doneForNow, "the composer is there")
        #expect(try model.title == "ares-scratch" && EscapeAction.chat(for: item(w, chatId)) == .ownChat)
        model.draft = "Go on."
        await model.send()
        #expect(model.line == nil && model.draft == "" && posts(w.fake, "/messages").count == 1)
    }

    /// F2(f): a chat pins by its asker as its newest item event gives it, not as the snapshot the screen opened with did:
    /// a steward's chat that lacked its steward's name pins as any session's chat does, every question of its session,
    /// and, once hera's item event names the steward, its steward's questions alone (§7.1). The screen asks the model.
    @Test func aChatPinsByItsAskerAsItStands() async throws {
        let w = try world()
        let session = "6f7a8b9c-1794003700", chatId = "chat:6f7a8b9c-1794003700", question = "stq:ingest-steward:ingest-2"
        let unnamed = { (text: String) in
            text.replacingOccurrences(of: self.pollSession, with: session)
                .replacingOccurrences(of: #""title": "ares-pipeline""#, with: #""title": "ingest-steward""#)
        }
        try emit(w.fake, "prose-chat", unnamed)
        try emit(w.fake, "c17-poll-r6", seq: 1013) { $0.replacingOccurrences(of: pollSession, with: session) }
        try await sync(w)
        let model = try await chat(w, chatId)
        #expect(Set(model.pinnedItems(in: try w.store.unreadItems()).map(\.id)) == [poll, question])
        try emit(w.fake, "prose-chat", seq: 1014) {
            unnamed($0).replacingOccurrences(of: #""conductor": null, "steward": null, "topic": null"#,
                                             with: #""conductor": "ingest-steward", "steward": "ingest-steward", "topic": "ingest""#)
                .replacingOccurrences(of: #""rev": 1"#, with: #""rev": 2"#)
        }
        try await bring(w, to: model, chatId)
        #expect(model.pinnedItems(in: try w.store.unreadItems()).map(\.id) == [question])
    }

    /// F2(f): a chat that turns Positron drops its text as an item's does: the store withholds the messages it kept, the
    /// stored draft goes, and the model holds the chat's text in memory only, fetched from hera while it may show it, and
    /// drops it at the purge; one that turns back is a personal chat again, listed from the store.
    @Test func aChatThatTurnsPositronDropsItsText() async throws {
        let w = try world()
        try await sync(w)
        let model = try await chat(w, proseChat), opened = try item(w, proseChat)
        model.draft = "Append speed, then."
        #expect(try w.store.draft(chatId: proseChat) == "Append speed, then.")
        #expect(texts(model.entries).contains("Append speed most.") && model.navigationTitle == "ares-pipeline")
        let fetches = { w.fake.requests.filter { $0.method == "GET" && $0.path == "/v1/chats/\(self.proseChat)/messages" }.count }
        let before = fetches()

        w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await bring(w, to: model, proseChat)
        #expect(try w.store.messages(chatId: proseChat).allSatisfy { $0.text == nil && $0.withheld })
        #expect(try w.store.draft(chatId: proseChat) == nil && w.store.item(id: proseChat)?.withheld == true)
        #expect(model.navigationTitle == "Positron item")
        // The composer keeps what John typed, in memory only, and nothing of it is stored again.
        model.draft = "Append speed, then, and size."
        #expect(try w.store.draft(chatId: proseChat) == nil)
        // Its text is hera's to give, while the model may show it: fetched, never read from the store.
        for _ in 0..<200 where fetches() == before { try await Task.sleep(for: .milliseconds(5)) }
        #expect(fetches() == before + 1)
        for _ in 0..<200 where !texts(model.entries).contains("Append speed most.") { try await Task.sleep(for: .milliseconds(5)) }
        #expect(texts(model.entries).contains("Append speed most."))
        model.forgetPositronText()
        #expect(model.entries.isEmpty || texts(model.entries).allSatisfy { $0 == nil })
        // A model made from the snapshot a screen still held from before the turn is a Positron chat's once it loads.
        let clock = self.clock
        let late = ChatModel(chat: opened, client: w.client, store: w.store, flow: w.flow, outbox: w.outbox,
                             now: { clock.now }, timeZone: zone, mayShowPositronText: { false })
        await late.load()
        #expect(late.navigationTitle == "Positron item" && late.entries.isEmpty)

        w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: false)
        try await bring(w, to: model, proseChat)
        #expect(model.navigationTitle == "ares-pipeline" && model.title == "ares-pipeline")
        model.draft = "Size least."
        #expect(try w.store.draft(chatId: proseChat) == "Size least.")
    }
}
