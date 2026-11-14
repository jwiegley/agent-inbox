import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What the app does with the gateway as its dialog branch's review left it (the integration ledger's slice F, F2 (a) to
/// (j)), each through the fake gateway, which follows hera there (`FakeFollowsHeraTests`): the refusals a Reply's and a
/// No, then chat's sheet shows as hera wrote them, the item read again after `item_changed`, a winner with no key, the
/// command question for every tool, a dialog that expired, a chat that follows its item events, the same question twice,
/// the direct route's delivery lines, and an item back in its run with its escapes disabled until hera's next tick. And
/// what the slice's residual round ruled (FR1 to FR4): a Positron chat that stays Positron following its item events, the
/// strip's line for a message's hold dropped after it was applied, and the outbox's messages of a chat that turns
/// Positron, which go back to its composer and are never sent. And the round's closing fix (FR6, FR7): a queued
/// message already on its way when its chat turns, which hera's answer settles, and a message kept after the turn by a
/// model that has not heard of it, which the outbox refuses and the composer keeps.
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
        /// The last event the store has, as the engine's cursor would hold it.
        let cursor = Cursor()
    }

    @MainActor final class Cursor {
        var after = 0
    }

    // MARK: Helpers

    func world() throws -> World {
        let fake = gateway()
        return try world(fake, through: fake)
    }

    func gateway() -> FakeGateway {
        let clock = self.clock
        return FakeGateway(fixture: "dialog-basic", now: { clock.now })
    }

    /// What talks to `fake`, over one store, its requests going through `transport`: the fake itself, or the fake with a
    /// request held on its way (`world(holdingTheMessageTo:)`).
    func world(_ fake: FakeGateway, through transport: any HTTPTransport) throws -> World {
        let clock = self.clock
        let store = try InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: transport, identity: TestIdentity(), journal: store, now: { clock.now })
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { 3000 }, connection: { .live(lastHeard: clock.now) },
            now: { clock.now }, timeZone: zone, deviceId: "7c1e2b9a40d3")
        flow.readAgain = { id in try? await client.call(.item(id: id)).item }
        return World(fake: fake, client: client, store: store, outbox: outbox, flow: flow)
    }

    /// One sync of what hera's log gained since the last into the store, and the flow told of it as `InboxApp` tells it
    /// (`SyncEngine`, `InboxApp.refresh`): the stored snapshot of each item it watches, then every hold event the page
    /// brought, in its order, an `applied` before the `dropped` that may follow it (C2.3).
    func sync(_ w: World) async throws {
        let page = try await w.client.call(.sync(
            after: w.cursor.after, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
        var items: [Item] = [], messages: [ChatMessage] = [], holds: [Hold] = []
        for event in page.events.compactMap(\.value) {
            switch event.payload {
            case .item(let item): items.append(item)
            case .message(let message): messages.append(message)
            case .hold(let hold): holds.append(hold)
            default: break
            }
        }
        try w.store.apply(SyncBatch(
            items: items, messages: messages, holds: holds, roster: nil, next: page.next, counts: nil, health: nil, audit: nil))
        w.cursor.after = page.next
        let watched = Set(w.flow.sending).union(w.flow.sheetDrafts.keys).union(w.flow.itemsToWatch)
        w.flow.itemsChanged(try watched.sorted().compactMap { try w.store.item(id: $0) })
        w.flow.holdsChanged(holds)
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

    // MARK: (a) hera's refusals of a text, shown as they stand

    /// F2(a): hera's 422 `placeholder_text`, `use_answer_bar` and `confirm_control` on a Reply or a No, then chat show
    /// hera's line as it stands, on the sheet's draft and for 2 s on the strip, and keep the text under its id; a
    /// `confirm_control` asks nothing, since neither call can confirm a control: it goes by the steward's chat.
    @Test func herasRefusalOfATextShowsAsItStandsAndKeepsTheText() async throws {
        let w = try world()
        try emit(w.fake, "c17-poll-r6") { $0.replacingOccurrences(of: pollSession, with: stewardSession) }
        try emit(w.fake, "permission-r8", seq: 1013) { $0.replacingOccurrences(of: dialogSession, with: stewardSession) }
        try await sync(w)
        let placeholder = "That is the field's own placeholder: word it differently."
        let rows: [(String, String)] = [
            ("Type something.", placeholder),
            ("nix-4 a", "Use the answer bar."),
            ("pause", "Confirm: pause nix-steward: it stops nudging and offering."),
        ]
        for (text, line) in rows {
            #expect(await w.flow.reply(try item(w, poll), text: text) == .refused(line: line), "\(text)")
            let draft = try #require(w.flow.sheetDrafts[poll])
            #expect(draft.text == text && draft.line == line && draft.form == .reply)
            #expect(try lastBody(w, "/reply")["message_id"] as? String == draft.messageId)
            #expect(w.flow.strip?.text == line && w.flow.strip?.undoable == false && w.flow.sending.isEmpty)
            #expect(try w.store.draft(chatId: poll) == text)
        }
        let chatRows: [(String, String)] = [
            ("and tell Claude what to do differently", placeholder),
            ("drop pi", "Confirm: drop pi from the topic and orphan its items."),
            ("digest", "Use the answer bar."),
        ]
        for (text, line) in chatRows {
            let held = await w.flow.heldChat(on: try item(w, permission), text: text, asCommand: false)
            #expect(held.result == .refused(line: line) && !held.asksCommand && held.chatId == nil, "\(text)")
            let draft = try #require(w.flow.sheetDrafts[permission])
            #expect(draft.text == text && draft.line == line && draft.form == .noThenChat)
            #expect(w.flow.strip?.text == line)
        }
        #expect(try item(w, poll).state == .open && w.fake.requests.contains { $0.path.hasSuffix("/reply") })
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
        // The copy read again stands only against an item no newer than itself: a snapshot that came since wins (FR4).
        var newer = now
        newer.rev += 1
        #expect(w.flow.sheetItem(for: newer) == newer && w.flow.sheetItem(for: read) == now)
        #expect(isHeld(await w.flow.reply(now, text: "Both, one migration.")))
        #expect(w.flow.sheetDrafts[poll] == nil)
        // hera took the write: the copy read again goes with the draft, and the sheet's item is the one it is given.
        #expect(w.flow.sheetItem(for: read) == read)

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

    /// F2(b): a Positron item's copy read again is held in memory only, and goes at the purge with its draft; a copy that
    /// comes back withheld is not kept; and an item read again as Positron's turns the draft it has into a Positron
    /// item's (round FR, FR4).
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

        // A copy that comes back withheld could not be answered, and is not kept: the sheet stays on the item it has.
        let v = try world()
        try await sync(v)
        v.flow.readAgain = { _ in
            var later = shown.withheldForm()
            later.rev += 1
            return later
        }
        v.fake.routerRow(of: positron, .unreadable)
        #expect(await v.flow.reply(shown, text: "Retry it once.") == .refused(line: changedLine))
        #expect(v.flow.sheetItem(for: shown) == shown && v.flow.sheetDrafts[positron]?.text == "Retry it once.")

        // An item read again as Positron's turns the draft typed while it was personal: in memory only from then on,
        // the store's copy gone, and gone itself at the purge with the copy read.
        let t = try world()
        try await sync(t)
        let personal = try item(t, poll)
        var turned = personal
        turned.positron = true
        turned.rev += 1
        t.flow.readAgain = { [turned] _ in turned }
        t.fake.routerRow(of: poll, .unreadable)
        #expect(await t.flow.reply(personal, text: "Both.") == .refused(line: changedLine))
        #expect(t.flow.sheetDrafts[poll]?.text == "Both." && t.flow.sheetDrafts[poll]?.positron == true)
        #expect(try t.store.draft(chatId: poll) == nil && t.flow.sheetItem(for: personal) == turned)
        t.flow.forgetPositronDrafts()
        #expect(t.flow.sheetDrafts[poll] == nil && t.flow.sheetItem(for: personal) == personal)
    }

    // MARK: (c), (i) a winner's line

    /// F2(c): a winner with a null `choice`, a Chat on a menu or a Reply, draws hera's line, which names no key.
    @Test func aWinnerWithNoChoiceDrawsItsLineWithNoKey() async throws {
        let w = try world()
        try await sync(w)
        _ = try await w.client.call(.heldChat(itemId: poll, body: HeldChatBody(
            messageId: Ids.newUUID(), displayDigest: try item(w, poll).displayDigest, text: nil, asCommand: false, holdMs: 3000)))
        // The device has not heard of the Chat yet: its Reply goes, and hera names the winner.
        #expect(await w.flow.reply(try item(w, poll), text: "Both.") == .refused(line: "Already answered on iPhone."))
        #expect(w.flow.sheetDrafts[poll]?.line == "Already answered on iPhone." && w.flow.sheetDrafts[poll]?.text == "Both.")
        let answer = await w.flow.answer(try item(w, poll), key: "1", condition: nil, path: .screen)
        #expect(answer == .refused(line: "Already answered on iPhone.") && w.flow.strip?.text == "Already answered on iPhone.")
    }

    /// F2(i): Send again's 409 `already_answered`, while a held Chat on an item of the chat's session is under way, shows
    /// the winner's line under the composer, and so does a message's.
    @Test func sendAgainRefusedForAHeldChatShowsTheWinnersLine() async throws {
        let w = try world()
        try await sync(w)
        let model = try await chat(w, proseChat)
        _ = try await w.client.call(.heldChat(itemId: poll, body: HeldChatBody(
            messageId: Ids.newUUID(), displayDigest: try item(w, poll).displayDigest, text: nil, asCommand: false, holdMs: 3000)))
        await model.resend(notSent)
        #expect(model.line == "Already answered on iPhone." && w.flow.strip == nil)
        #expect(message(notSent, in: model.entries)?.delivery?.resend == true)
        model.draft = "Append speed, then."
        await model.send()
        #expect(model.line == "Already answered on iPhone." && model.draft == "Append speed, then." && model.prompt == nil)

        let v = try world()
        try await sync(v)
        let dialog = try await chat(v, dialogChat)
        _ = try await v.client.call(.heldChat(itemId: permission, body: HeldChatBody(
            messageId: Ids.newUUID(), displayDigest: try item(v, permission).displayDigest, text: "Skip them.",
            asCommand: false, holdMs: 3000)))
        dialog.draft = "And the slow ones?"
        await dialog.send()
        #expect(dialog.line == "Already answered on iPhone: 3.")
    }

    // MARK: (d) the command question, for every tool

    /// F2(d): text whose first non-blank character is `!` or `/` is asked about whatever the session's tool, hera's rule,
    /// in a No, then chat's sheet and in a chat's composer alike, and goes with `as_command` only once John says so; the
    /// device gates nothing by the tool itself.
    @Test func aCommandIsAskedAboutWhateverTheSessionsTool() async throws {
        for tool in ["codex", "pi", "aider"] {
            let w = try world()
            let named = #""tool": "\#(tool)""#
            try emit(w.fake, "permission-r8") { $0.replacingOccurrences(of: #""tool": "claude""#, with: named) }
            try emit(w.fake, "prose-chat", seq: 1013) { $0.replacingOccurrences(of: #""tool": "claude""#, with: named) }
            try await sync(w)
            #expect(try item(w, permission).asker.tool == tool && item(w, proseChat).asker.tool == tool)
            let asked = await w.flow.heldChat(on: try item(w, permission), text: " /compact", asCommand: false)
            #expect(asked.asksCommand && asked.result == .refused(line: "Send as a command?"), "\(tool)")
            #expect(w.flow.strip?.text == "Not sent · Send")
            let held = await w.flow.heldChat(on: try item(w, permission), text: " /compact", asCommand: true)
            #expect(isHeld(held.result), "\(tool)")
            let sent = posts(w.fake, "/chat").map { body($0)["as_command"] as? Bool }
            #expect(sent == [false, true])

            let model = try await chat(w, proseChat)
            model.draft = "!ls"
            await model.send()
            #expect(model.prompt == .command && model.draft == "!ls", "\(tool)")
            await model.confirmPrompt()
            #expect(model.prompt == nil && model.draft == "" && model.line == nil)
            let messages = posts(w.fake, "/messages").map { body($0)["as_command"] as? Bool }
            #expect(messages == [false, true])
        }
    }

    // MARK: (e) a dialog that expired

    /// F2(e): a write that ends `refused`, `not_sent`, while its item closes `Question gone`, puts John's text back in the
    /// sheet as after any refused receipt, under a new id; the strip says hera's `Not sent`, and the item hera's `Question
    /// gone`, with Next.
    @Test func anExpiredDialogPutsTheTextBackAndSaysWhatHeraSays() async throws {
        let w = try world()
        try await sync(w)
        w.fake.nextTextOutcome(.expired)
        let held = await w.flow.heldChat(on: try item(w, permission), text: "Run only the fast tests.", asCommand: false)
        #expect(isHeld(held.result) && w.flow.sending == [permission])
        let sent = try lastBody(w, "/chat")["message_id"] as? String
        advance(w, 3)
        try await sync(w)
        #expect(w.flow.sending.isEmpty && w.flow.strip?.text == "Not sent" && w.flow.strip?.undoable == false)
        let back = try #require(w.flow.sheetDrafts[permission])
        #expect(back.text == "Run only the fast tests." && back.line == "Not sent" && back.messageId != sent)
        #expect(try w.store.draft(chatId: permission) == "Run only the fast tests.")
        let gone = try item(w, permission)
        #expect(gone.state == .resolvedElsewhere && gone.stream == nil && gone.reason?.text == "Question gone")
        let screen = ItemScreen.make(item: gone, displayedDigest: gone.displayDigest, now: clock.now, timeZone: zone, size: .standard)
        #expect(screen.bar == .resolved(line: "Question gone"))
        // After a relaunch the text is put back from the item's own answer, once.
        let later = try world()
        #expect(later.flow.sheetDraft(for: gone, form: .noThenChat)?.text == "Run only the fast tests.")
        // The session's chat takes his messages again, and nothing of the dialog's is in it.
        let model = try await chat(w, dialogChat)
        #expect(!texts(model.entries).contains("Run only the fast tests."))
        model.draft = "Then skip the slow ones."
        await model.send()
        #expect(model.line == nil && model.draft == "")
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
        // A second window's model of the chat, in an app that may show no Positron text, as once it has idled.
        let clock = self.clock
        let quiet = ChatModel(chat: opened, client: w.client, store: w.store, flow: w.flow, outbox: w.outbox,
                              now: { clock.now }, timeZone: zone, mayShowPositronText: { false })
        await quiet.load()
        #expect(texts(quiet.entries).contains("Append speed most."))
        model.draft = "Append speed, then."
        #expect(try w.store.draft(chatId: proseChat) == "Append speed, then.")
        #expect(texts(model.entries).contains("Append speed most.") && model.navigationTitle == "ares-pipeline")
        let fetches = { w.fake.requests.filter { $0.method == "GET" && $0.path == "/v1/chats/\(self.proseChat)/messages" }.count }
        let before = fetches()

        w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await bring(w, to: model, proseChat)
        quiet.messagesChanged(try w.store.messages(chatId: proseChat))
        // A model that may show no Positron text lists none of what the chat said while it was personal (FR4).
        #expect(quiet.entries.isEmpty || texts(quiet.entries).allSatisfy { $0 == nil })
        #expect(quiet.navigationTitle == "Positron item" && quiet.title == "Positron item")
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
        let late = ChatModel(chat: opened, client: w.client, store: w.store, flow: w.flow, outbox: w.outbox,
                             now: { clock.now }, timeZone: zone, mayShowPositronText: { false })
        await late.load()
        #expect(late.navigationTitle == "Positron item" && late.entries.isEmpty)

        w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: false)
        try await bring(w, to: model, proseChat)
        #expect(model.navigationTitle == "ares-pipeline" && model.title == "ares-pipeline")
        // A personal chat's again: what the composer held in memory while it was Positron's is its stored draft (FR4).
        #expect(try w.store.draft(chatId: proseChat) == "Append speed, then, and size.")
        model.draft = "Size least."
        #expect(try w.store.draft(chatId: proseChat) == "Size least.")
    }

    /// Round FR, FR3 (F2(f)): a Positron chat that stays Positron follows its item events too. While the app may show no
    /// Positron text the model holds the chat withheld and fetches nothing, so it takes the store's newer snapshot, which
    /// has no text to lose: a chat made with no text path takes text once hera's item event gives it the direct route. A
    /// copy that holds its text is left to the fetch, as before, and the withheld snapshot never takes its place.
    @Test func aPositronChatThatStaysPositronFollowsItsItemEvents() async throws {
        let w = try world()
        let session = "9f8e7d6c-1794030000", chatId = "chat:9f8e7d6c-1794030000"
        /// The prose chat's fixture as the Positron chat of `session`, withheld, at `rev`; with no text path when `pane`.
        func event(_ seq: Int, rev: Int, pane: Bool) -> String {
            let ask = #""ask": "Which constraints matter to you for the archive format: size, append speed, or ease of reading by hand?""#
            var text = String(decoding: Fixtures.data("prose-chat"), as: UTF8.self)
                .replacingOccurrences(of: pollSession, with: session)
                .replacingOccurrences(of: #""positron": false, "withheld": false"#, with: #""positron": true, "withheld": true"#)
                .replacingOccurrences(of: #""title": "ares-pipeline""#, with: #""title": null"#)
                .replacingOccurrences(of: #""location": "local/ares-pipeline""#, with: #""location": null"#)
                .replacingOccurrences(of: ask, with: #""ask": null"#)
                .replacingOccurrences(of: #""rev": 1"#, with: #""rev": \#(rev)"#)
            if pane {
                text = text.replacingOccurrences(of: #""route": "conductor""#, with: #""route": "pane""#)
                    .replacingOccurrences(of: #""chat": {"enabled": true, "via": "conductor", "reason": null}"#,
                                          with: #""chat": {"enabled": false, "via": null, "reason": "Needs the pane for now"}"#)
                    .replacingOccurrences(of: #""needs_pane": null"#, with: #""needs_pane": "Answer in the pane""#)
            }
            return #"{"seq": \#(seq), "at": "2026-11-07T22:20:00.000Z", "type": "item", "data": \#(text)}"#
        }
        w.fake.emit(event(1012, rev: 1, pane: true))
        try await sync(w)
        let first = try item(w, chatId)
        #expect(first.positron && first.withheld && first.chat?.route == .pane)
        let clock = self.clock
        let model = ChatModel(chat: first, client: w.client, store: w.store, flow: w.flow, outbox: w.outbox,
                              now: { clock.now }, timeZone: zone, mayShowPositronText: { false })
        await model.load()
        #expect(model.bottom == .needsPane("Answer in the pane") && model.navigationTitle == "Positron item")
        let fetches = { w.fake.requests.filter { $0.method == "GET" && $0.path.hasPrefix("/v1/chats/\(chatId)/") }.count }
        w.fake.emit(event(1013, rev: 2, pane: false))
        try await bring(w, to: model, chatId)
        #expect(try item(w, chatId).chat?.route == .conductor)
        #expect(model.bottom == .next || model.bottom == .doneForNow, "the composer is there")
        await model.load()
        #expect(model.bottom == .next || model.bottom == .doneForNow, "and after a load")
        #expect(fetches() == 0 && model.title == "Positron item" && model.entries.isEmpty, "nothing of its text is fetched or shown")

        // A copy with its text, as a screen that may show Positron text holds it, keeps it against the withheld snapshot.
        var whole = first
        whole.withheld = false
        whole.asker.title = "ares-scratch"
        let shown = ChatModel(chat: whole, client: w.client, store: w.store, flow: w.flow, outbox: w.outbox,
                              now: { clock.now }, timeZone: zone)
        await shown.load()
        #expect(shown.title == "ares-scratch" && shown.bottom == .needsPane("Answer in the pane"))
        shown.messagesChanged(try w.store.messages(chatId: chatId))
        #expect(shown.title == "ares-scratch")

        // A model that may hold the text, and holds the chat withheld still, fetches again as it takes a newer snapshot.
        let holding = ChatModel(chat: try item(w, chatId), client: w.client, store: w.store, flow: w.flow, outbox: w.outbox,
                                now: { clock.now }, timeZone: zone)
        await holding.load()
        let before = fetches()
        #expect(before > 0)
        w.fake.emit(event(1014, rev: 3, pane: true))
        try await bring(w, to: holding, chatId)
        #expect(holding.bottom == .needsPane("Answer in the pane"))
        for _ in 0..<200 where fetches() == before { try await Task.sleep(for: .milliseconds(5)) }
        #expect(fetches() == before + 1)
    }

    // MARK: (g) the same question twice, and a reply that never comes

    /// F2(g): the same prose question asked twice in one chat draws twice, each at its own time; and after a Chat on a
    /// menu the chat stands as hera left it, on the question alone, when no reply of the agent's ever comes.
    @Test func theSameQuestionDrawsTwiceAndAMissingReplyChangesNothing() async throws {
        let w = try world()
        try await sync(w)
        let model = try await chat(w, proseChat)
        let ask = "Shall I also migrate the 2025 archive now?", detail = "⏺ Done. \(ask)"
        w.fake.proseQuestion(session: pollSession, detail: detail, ask: ask)
        clock.advance(90)
        w.fake.proseQuestion(session: pollSession, detail: detail, ask: ask)
        try await bring(w, to: model, proseChat)
        let asked = model.entries.compactMap { entry -> ChatMessage? in
            if case .message(let message, _) = entry, message.text == detail { message } else { nil }
        }
        #expect(asked.count == 2 && Set(model.entries.map(\.id)).count == model.entries.count)
        #expect(asked[0].at < asked[1].at && asked.allSatisfy { $0.ask == ask })

        let held = await w.flow.heldChat(on: try item(w, poll), text: nil, asCommand: false)
        #expect(isHeld(held.result) && held.chatId == proseChat)
        advance(w, 3)
        try await bring(w, to: model, proseChat)
        let listed = model.entries
        #expect(texts(listed).last == "Write the migration for file (2) only, or both?")
        #expect(model.liveLine == nil && model.quickReplies.isEmpty)
        // Time passes and nothing joins: the chat is as it stood, the agent's turn, and takes John's message all the same.
        advance(w, 3600)
        try await bring(w, to: model, proseChat)
        #expect(try model.entries == listed && item(w, proseChat).chat?.turn == .agent)
        w.fake.sessionReplies(pollSession, text: nil)
        try await bring(w, to: model, proseChat)
        #expect(try model.entries == listed && item(w, proseChat).chat?.turn == .john)
    }

    // MARK: (h) the direct route's lines

    /// F2(h): a No, then chat's message written `held_no_reply` at once, and a message and a Send again that end
    /// `refused`, `Not sent`, because a held Chat began while they were in their hold, each list with hera's line under
    /// them, and with Send again exactly where hera offers it.
    @Test func theDirectRoutesEndingsDrawHerasLines() async throws {
        let w = try world()
        try await sync(w)
        w.fake.nextTextOutcome(.recordedNoBaseline)
        let held = await w.flow.heldChat(on: try item(w, permission), text: "Run only the fast tests.", asCommand: false)
        let id = try #require(try lastBody(w, "/chat")["message_id"] as? String)
        #expect(isHeld(held.result))
        advance(w, 3)
        try await sync(w)
        let dialog = try await chat(w, dialogChat)
        let typed = try #require(message(id, in: dialog.entries))
        #expect(typed.delivery?.state == .heldNoReply && typed.delivery?.line == "Held: no reply yet; check the session")
        #expect(typed.delivery?.resend == false && typed.text == "Run only the fast tests.")

        let model = try await chat(w, proseChat)
        model.draft = "Append speed, then."
        await model.send()
        await model.resend(notSent)
        let ids = (posts(w.fake, "/messages") + posts(w.fake, "/resend")).compactMap {
            body($0)["message_id"] as? String ?? body($0)["resend_id"] as? String
        }
        #expect(ids.count == 2)
        // A Chat about this begins on the session's menu while both are in their holds, and outlasts them.
        _ = try await w.client.call(.heldChat(itemId: poll, body: HeldChatBody(
            messageId: Ids.newUUID(), displayDigest: try item(w, poll).displayDigest, text: nil, asCommand: false, holdMs: 9000)))
        advance(w, 3)
        try await bring(w, to: model, proseChat)
        for id in ids {
            let dropped = try #require(message(id, in: model.entries))
            #expect(dropped.delivery?.state == .refused && dropped.delivery?.line == "Not sent" && dropped.delivery?.resend == false)
        }
        #expect(message(notSent, in: model.entries)?.delivery?.resend == true, "hera offers Send again on the original once more")
        // The line is the message's own: its text stays in the chat, and nothing goes back into the composer (C2.2).
        #expect(model.draft == "" && w.flow.sending.isEmpty)
        // A send the session's state refused offers Send again on the message itself.
        advance(w, 6)
        w.fake.nextSendOutcome(.notSentMenu)
        model.draft = "Size least."
        await model.send()
        let last = try #require(try lastBody(w, "/messages")["message_id"] as? String)
        advance(w, 3)
        try await bring(w, to: model, proseChat)
        let unsent = try #require(message(last, in: model.entries))
        #expect(unsent.delivery?.line == "Not sent: a menu or a draft is open in the session" && unsent.delivery?.resend == true)
    }

    /// The states the sync after `w`'s cursor brings of the hold `holdId`, in hera's order, read without moving the cursor.
    func holdStates(_ w: World, _ holdId: String?) async throws -> [HoldState] {
        let page = try await w.client.call(.sync(
            after: w.cursor.after, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
        return page.events.compactMap(\.value).compactMap { event in
            if case .hold(let hold) = event.payload, hold.holdId == holdId { hold.state } else { nil }
        }
    }

    /// Round FR, FR2 (F2(h); design §9.5: no outcome is silent): a message's hold, and a Send again's, that hera drops
    /// after it applied it, because a held Chat began on the session meanwhile, says hera's line, the dropped hold's own
    /// reason, on the strip for 2 s, whether or not the chat is on screen. Nothing goes back into the composer: the
    /// message stays in the chat as hera marks it, with Send again where hera offers it. The flow hears the hold's events
    /// in hera's order, `applied`, then `dropped` (C2.3).
    @Test func aHoldDroppedAfterItWasAppliedSaysHerasLineOnTheStrip() async throws {
        let w = try world()
        try await sync(w)
        let model = try await chat(w, proseChat)
        model.draft = "Append speed, then."
        await model.send()
        let sent = try #require(try lastBody(w, "/messages")["message_id"] as? String)
        let hold = try #require(w.flow.strip?.holdId)
        #expect(w.flow.strip?.text == "Message to ares-pipeline · Undo" && w.flow.strip?.undoable == true)
        // A Chat about this begins on the session's menu while the message is in its hold, and outlasts it.
        _ = try await w.client.call(.heldChat(itemId: poll, body: HeldChatBody(
            messageId: Ids.newUUID(), displayDigest: try item(w, poll).displayDigest, text: nil, asCommand: false, holdMs: 9000)))
        advance(w, 3)
        #expect(try await holdStates(w, hold) == [.held, .applied, .dropped])
        try await bring(w, to: model, proseChat)
        #expect(w.flow.strip == Strip(
            text: "Not sent", undoable: false, tone: .neutral, target: proseChat, until: clock.now.addingTimeInterval(2)))
        let dropped = try #require(message(sent, in: model.entries))
        #expect(dropped.delivery?.line == "Not sent" && dropped.text == "Append speed, then.")
        #expect(model.draft == "" && model.line == nil && w.flow.sending.isEmpty, "nothing goes back into the composer")
        #expect(try w.store.draft(chatId: proseChat) == nil)
        // The same events again, as a sync after the stream brings them, say nothing a second time.
        clock.advance(2)
        w.flow.tick(now: clock.now)
        #expect(w.flow.strip == nil)
        w.cursor.after = 0
        try await sync(w)
        #expect(w.flow.strip == nil)

        // Send again, with no screen of the chat open: the strip says it all the same.
        let v = try world()
        try await sync(v)
        let closed = try await chat(v, proseChat)
        await closed.resend(notSent)
        let again = try #require(v.flow.strip?.holdId)
        #expect(v.flow.strip?.undoable == true && closed.line == nil)
        _ = try await v.client.call(.heldChat(itemId: poll, body: HeldChatBody(
            messageId: Ids.newUUID(), displayDigest: try item(v, poll).displayDigest, text: nil, asCommand: false, holdMs: 9000)))
        advance(v, 3)
        #expect(try await holdStates(v, again) == [.held, .applied, .dropped])
        try await sync(v)
        #expect(v.flow.strip?.text == "Not sent" && v.flow.strip?.undoable == false && v.flow.strip?.target == proseChat)
        #expect(closed.draft == "" && closed.line == nil)
        #expect(try v.store.messages(chatId: proseChat).first { $0.messageId == notSent }?.delivery?.resend == true)

        // The line never takes the place of a newer write's live Undo.
        let u = try world()
        try await sync(u)
        let third = try await chat(u, proseChat)
        third.draft = "Size least."
        await third.send()
        advance(u, 1)
        #expect(isHeld(await u.flow.write(.read, item: try item(u, permission))))
        let undo = try #require(u.flow.strip)
        #expect(undo.undoable && undo.target == permission)
        _ = try await u.client.call(.heldChat(itemId: poll, body: HeldChatBody(
            messageId: Ids.newUUID(), displayDigest: try item(u, poll).displayDigest, text: nil, asCommand: false, holdMs: 9000)))
        advance(u, 2)
        try await sync(u)
        #expect(u.flow.strip == undo)

        // A hold the flow never tracked, dropped the same way, is not its to speak of; nor is an answer's, which its
        // receipt settles and speaks for.
        let t = try world()
        try await sync(t)
        _ = try await t.client.call(.postMessage(chatId: proseChat, body: MessageBody(
            messageId: Ids.newUUID(), text: "Size least.", asCommand: false, confirm: nil, holdMs: 3000)))
        _ = try await t.client.call(.heldChat(itemId: poll, body: HeldChatBody(
            messageId: Ids.newUUID(), displayDigest: try item(t, poll).displayDigest, text: nil, asCommand: false, holdMs: 9000)))
        advance(t, 3)
        try await sync(t)
        #expect(t.flow.strip == nil)
        guard case .held(let answered) = await t.flow.answer(try item(t, permission), key: "1", condition: nil, path: .screen)
        else {
            Issue.record("the answer was not held")
            return
        }
        func ended(_ state: HoldState, _ reason: Reason?) -> Hold {
            Hold(holdId: answered, deviceId: "7c1e2b9a40d3", op: .answer, target: permission, targets: nil, state: state,
                 dueAt: WireTime(date: clock.now), reason: reason)
        }
        t.flow.holdsChanged([ended(.applied, nil)])
        t.flow.holdsChanged([ended(.dropped, Reason(code: "not_sent", text: "Not sent", at: WireTime(date: clock.now)))])
        #expect(t.flow.strip == nil && t.flow.sending == [permission])
    }

    // MARK: Round FR: the outbox and a chat that turns Positron (C1.6, C3.4)

    /// Routes the text the flow puts back into the chat `chatId` to `model`, as `InboxApp` routes it to the chat's open
    /// model.
    func route(_ w: World, _ chatId: String, to model: ChatModel) {
        w.flow.putBack = { [weak model] id, text, line in
            guard let model, id == chatId else { return false }
            model.takeBack(text: text, line: line)
            return true
        }
    }

    /// Keeps `text` in the outbox as a message to the chat `chatId`, given now, as the chat's model keeps one while hera
    /// cannot be reached, from the snapshot `chat` it holds.
    @discardableResult
    func queue(_ w: World, _ text: String, to chat: Item) throws -> String {
        let id = Ids.newUUID()
        try w.outbox.enqueueMessage(chat: chat, messageId: id, text: text, givenAt: WireTime(date: clock.now), holdMs: 3000)
        return id
    }

    func messagePosts(_ w: World, _ chatId: String) -> [HTTPRequest] {
        w.fake.requests.filter { $0.method == "POST" && $0.path == "/v1/chats/\(chatId)/messages" }
    }

    /// Round FR, FR1: a message that waits in the outbox for a chat that then turns Positron leaves the outbox as the
    /// store writes the chat's first Positron snapshot, and its text goes back to the chat's composer, in memory only,
    /// with `Not sent · Send` under it and on the strip; nothing of the chat's is sent from the outbox, and John sends
    /// it again by hand. Another chat's message waits on.
    @Test func aMessageQueuedForAChatThatTurnsPositronGoesBackToItsComposer() async throws {
        let w = try world()
        try await sync(w)
        let model = try await chat(w, proseChat)
        route(w, proseChat, to: model)
        // Two sends whose calls come back with no answer: each waits in the outbox under its id.
        for text in ["Append speed, then.", "And size least."] {
            w.fake.fail(.lan, with: .lost, times: 1)
            w.fake.fail(.wg, with: .lost, times: 1)
            model.draft = text
            await model.send()
            #expect(model.line == "Queued: sends when hera answers" && model.draft == "")
            clock.advance(1)
        }
        let waiting = try w.outbox.all()
        #expect(waiting.map(\.text) == ["Append speed, then.", "And size least."] && messagePosts(w, proseChat).isEmpty)
        let other = try queue(w, "Skip the slow ones.", to: try item(w, dialogChat))
        model.draft = "Typed since."
        #expect(try w.store.draft(chatId: proseChat) == "Typed since.")

        w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        // The flow hears of the sync before the chat's model is handed its messages, as in `InboxApp`.
        try await sync(w)
        #expect(try w.outbox.all().map(\.id) == [other])
        #expect(model.draft == "Append speed, then.\nAnd size least.\nTyped since." && model.line == "Not sent · Send")
        #expect(try w.store.draft(chatId: proseChat) == nil, "the composer's text is in memory only")
        #expect(w.flow.strip == Strip(
            text: "Not sent · Send", undoable: false, tone: .neutral, target: proseChat, until: clock.now.addingTimeInterval(2)))
        model.messagesChanged(try w.store.messages(chatId: proseChat))
        #expect(model.navigationTitle == "Positron item" && model.line == "Not sent · Send")
        #expect(model.draft == "Append speed, then.\nAnd size least.\nTyped since.")
        #expect(try w.store.draft(chatId: proseChat) == nil)

        // The flush sends the other chat's message, and nothing to the chat that turned.
        await w.flow.flush()
        #expect(messagePosts(w, proseChat).isEmpty && messagePosts(w, dialogChat).count == 1)
        #expect(try w.outbox.all().isEmpty)
        // John sends it again by hand: it goes at once, under an id of its own, and never waits in the outbox.
        await model.send()
        let sent = messagePosts(w, proseChat).map { body($0) }
        #expect(sent.count == 1 && sent.first?["text"] as? String == "Append speed, then.\nAnd size least.\nTyped since.")
        #expect(!waiting.map(\.id).contains(sent.first?["message_id"] as? String ?? ""))
        #expect(try model.draft == "" && w.outbox.all().isEmpty && w.store.draft(chatId: proseChat) == nil)
    }

    /// The world, with the first request to the messages of the chat `chatId` held on its way until the test lets it
    /// through to the fake (`release()`) or fails it (`release(failing:)`): the outbox's POST of a message to the chat.
    func world(holdingTheMessageTo chatId: String) throws -> (World, Holding) {
        let fake = gateway(), held = Holding(fake, holding: "/v1/chats/\(chatId)/messages")
        return (try world(fake, through: held), held)
    }

    /// The store's write of the chat `chatId`'s first Positron snapshot, the flow told nothing of it yet, as between a
    /// sync's write and `InboxApp` hearing of it.
    func turnsInTheStoreAlone(_ w: World, _ chatId: String) throws {
        var turned = try item(w, chatId)
        turned.positron = true
        turned.rev += 1
        try w.store.upsert(items: [turned])
    }

    /// Round FR, FR6: a queued message whose POST is out when its chat turns Positron is settled by hera's answer
    /// (C3.4). The store's write takes it out of the outbox, and nothing is handed back while the call is out; hera's
    /// 202 holds the message, so its text is in no composer as not sent, at the 202 or at any later change, and its Undo
    /// puts the text back once.
    @Test func aQueuedMessageOnItsWayWhenItsChatTurnsPositronIsNotGivenBackWhenHeraTakesIt() async throws {
        let (w, held) = try world(holdingTheMessageTo: proseChat)
        try await sync(w)
        let model = try await chat(w, proseChat)
        route(w, proseChat, to: model)
        let id = try queue(w, "Append speed, then.", to: try item(w, proseChat))
        let flushing = Task { await w.flow.flush() }
        try await held.arrived()
        w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await sync(w)
        #expect(try w.outbox.all().isEmpty && w.store.item(id: proseChat)?.positron == true)
        #expect(model.draft == "" && model.line == nil && w.flow.strip == nil, "nothing is handed back while the call is out")
        held.release()
        await flushing.value
        let sent = messagePosts(w, proseChat).map { body($0) }
        #expect(sent.count == 1 && sent.first?["message_id"] as? String == id)
        #expect(w.flow.strip?.text == "Message to ares-pipeline · Undo" && w.flow.strip?.undoable == true)
        #expect(model.draft == "" && model.line == nil, "hera holds it: it is not `Not sent`")
        try await sync(w)
        #expect(model.draft == "" && model.line == nil && w.flow.strip?.text == "Message to ares-pipeline · Undo")
        #expect(await w.flow.undo() == .undone)
        #expect(model.draft == "Append speed, then." && model.line == nil, "the Undo puts the text back, once")
        #expect(try w.store.draft(chatId: proseChat) == nil && w.outbox.all().isEmpty)
    }

    /// Round FR, FR6: the same when the flow hears of the turn only after hera's answer has come back, a 202 or a 2xx
    /// the device cannot read: the store's write took the message out of the outbox while it was on its way, hera took
    /// it, and it is dropped from what the flow gives back when it hears of the turn.
    @Test func aQueuedMessageHeraTookIsNotGivenBackWhenTheFlowHearsOfTheTurnLater() async throws {
        let (w, held) = try world(holdingTheMessageTo: proseChat)
        try await sync(w)
        try queue(w, "Append speed, then.", to: try item(w, proseChat))
        let flushing = Task { await w.flow.flush() }
        try await held.arrived()
        try turnsInTheStoreAlone(w, proseChat)
        #expect(try w.outbox.all().isEmpty)
        held.release()
        await flushing.value
        #expect(messagePosts(w, proseChat).count == 1 && w.flow.strip?.text == "Message to ares-pipeline · Undo")
        w.flow.holdsChanged([])
        #expect(w.flow.strip?.text == "Message to ares-pipeline · Undo")
        let model = try await chat(w, proseChat)
        #expect(model.draft == "" && model.line == nil, "hera took it: it is not given back as not sent")

        // hera's 2xx cannot be read: hera took the message all the same.
        let (v, late) = try world(holdingTheMessageTo: proseChat)
        try await sync(v)
        try queue(v, "Append speed, then.", to: try item(v, proseChat))
        let unread = Task { await v.flow.flush() }
        try await late.arrived()
        try turnsInTheStoreAlone(v, proseChat)
        v.fake.script("POST", "/v1/chats/\(proseChat)/messages", status: 202, json: "{}")
        late.release()
        await unread.value
        #expect(v.flow.strip?.text == "Uncertain: check the session" && v.flow.strip?.target == proseChat)
        v.flow.holdsChanged([])
        #expect(v.flow.strip?.text == "Uncertain: check the session")
        let other = try await chat(v, proseChat)
        #expect(try other.draft == "" && other.line == nil && v.outbox.all().isEmpty)
    }

    /// Round FR, FR6: when hera did not take the message, no answer or a refusal, its text goes back to the chat's
    /// composer once the call has returned, once, with `Not sent · Send`, whether the flow heard of the turn while the
    /// call was out or hears of it as the call returns, and though the app's purge of Positron text came meanwhile. The
    /// strip never says the message is queued: it is no longer in the outbox.
    @Test func aQueuedMessageOnItsWayWhenItsChatTurnsPositronComesBackOnceWhenHeraDoesNotTakeIt() async throws {
        let notSent = Strip(
            text: "Not sent · Send", undoable: false, tone: .neutral, target: proseChat, until: clock.now.addingTimeInterval(2))
        /// A message queued for the chat, its POST held on its way, and the chat's turn meanwhile, which the flow hears
        /// of by a sync when `heard`; then `ending` the call. Returns the world and the chat's open model.
        func turnedWhileOnItsWay(
            heard: Bool, ending: (World, Holding) async throws -> Void
        ) async throws -> (World, ChatModel) {
            let (w, held) = try world(holdingTheMessageTo: proseChat)
            try await sync(w)
            let model = try await chat(w, proseChat)
            route(w, proseChat, to: model)
            try queue(w, "Append speed, then.", to: try item(w, proseChat))
            let flushing = Task { await w.flow.flush() }
            try await held.arrived()
            if heard {
                w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
                try await sync(w)
                #expect(model.draft == "" && model.line == nil && w.flow.strip == nil, "nothing while the call is out")
            } else {
                try turnsInTheStoreAlone(w, proseChat)
            }
            #expect(try w.outbox.all().isEmpty)
            try await ending(w, held)
            await flushing.value
            return (w, model)
        }
        func lost(_ w: World, _ held: Holding) {
            w.fake.fail(.wg, with: .lost, times: 1)
            held.release(failing: .lost)
        }
        /// The text is in the composer once, with its line, and stays so at the flow's next change and flush.
        func cameBackOnce(_ w: World, _ model: ChatModel) async throws {
            for _ in 0..<2 {
                #expect(model.draft == "Append speed, then." && model.line == "Not sent · Send")
                #expect(try model.navigationTitle == "Positron item" && w.store.draft(chatId: proseChat) == nil)
                #expect(try w.outbox.all().isEmpty && messagePosts(w, proseChat).isEmpty)
                w.flow.holdsChanged([])
                await w.flow.flush()
            }
        }

        // No answer comes, and the flow heard of the turn while the call was out.
        let (w, heard) = try await turnedWhileOnItsWay(heard: true, ending: lost)
        #expect(w.flow.strip == notSent, "not `Queued: sends when hera answers`")
        try await cameBackOnce(w, heard)

        // No answer comes, and the flow hears of the turn as the call returns.
        let (v, unheard) = try await turnedWhileOnItsWay(heard: false, ending: lost)
        #expect(v.flow.strip == notSent)
        try await cameBackOnce(v, unheard)

        // The app's purge of Positron text comes while the call is out, before the flow has heard of the turn.
        let (u, purged) = try await turnedWhileOnItsWay(heard: false) { u, held in
            u.flow.forgetPositronDrafts()
            lost(u, held)
        }
        #expect(u.flow.strip == notSent)
        try await cameBackOnce(u, purged)

        // hera refuses it, for a reason that would have kept it in the outbox: the strip says hera's line.
        let (t, refused) = try await turnedWhileOnItsWay(heard: true) { t, held in
            t.fake.script("POST", "/v1/chats/\(proseChat)/messages", status: 429, json: #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 5 s.", "args": {}, "retry_after_s": 5}}"#)
            held.release()
        }
        #expect(t.flow.strip?.text == "Too many requests: wait 5 s." && t.flow.strip?.undoable == false)
        #expect(refused.draft == "Append speed, then." && refused.line == "Not sent · Send")
        #expect(try t.outbox.all().isEmpty && t.store.draft(chatId: proseChat) == nil)
        t.flow.holdsChanged([])
        #expect(refused.draft == "Append speed, then.")

        // The chat turns back while the call is still out, and hera refuses the message itself: its text comes back
        // once all the same, and a personal chat's stored draft follows.
        let (s, personal) = try await turnedWhileOnItsWay(heard: true) { s, held in
            s.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: false)
            try await sync(s)
            s.fake.script("POST", "/v1/chats/\(proseChat)/messages", status: 422, json: #"{"error": {"code": "empty_text", "reason": "Nothing to send.", "args": {}, "retry_after_s": null}}"#)
            held.release()
        }
        #expect(s.flow.strip?.text == "Nothing to send." && personal.navigationTitle == "ares-pipeline")
        #expect(personal.draft == "Append speed, then." && personal.line == "Not sent · Send")
        #expect(try s.outbox.all().isEmpty && s.store.draft(chatId: proseChat) == "Append speed, then.")
    }

    /// Round FR, FR1: with no screen of the chat open, the flow holds the text in memory, for the chat's composer to take
    /// when it opens, once, and lets go of it at the app's next purge of Positron text, heard of or not; the store keeps
    /// none of it either way.
    @Test func aQueuedMessageOfAChatWithNoScreenWaitsInMemoryForItsComposer() async throws {
        let w = try world()
        try await sync(w)
        try queue(w, "Append speed, then.", to: try item(w, proseChat))
        clock.advance(1)
        try queue(w, "And size least.", to: try item(w, proseChat))
        w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await sync(w)
        #expect(try w.outbox.all().isEmpty && w.store.draft(chatId: proseChat) == nil)
        #expect(w.flow.strip?.text == "Not sent · Send" && w.flow.strip?.undoable == false && w.flow.strip?.target == proseChat)
        await w.flow.flush()
        #expect(messagePosts(w, proseChat).isEmpty)
        let model = try await chat(w, proseChat)
        #expect(model.draft == "Append speed, then.\nAnd size least." && model.line == "Not sent · Send")
        #expect(try model.navigationTitle == "Positron item" && w.store.draft(chatId: proseChat) == nil)
        await model.load()
        #expect(model.draft == "Append speed, then.\nAnd size least.")
        #expect(try await chat(w, proseChat).draft == "", "the text goes to one composer, once")

        // The purge comes first: nothing is left for the chat when it opens.
        let v = try world()
        try await sync(v)
        try queue(v, "Append speed, then.", to: try item(v, proseChat))
        v.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await sync(v)
        v.flow.forgetPositronDrafts()
        let late = try await chat(v, proseChat)
        #expect(try late.draft == "" && late.line == nil && v.outbox.all().isEmpty && v.store.draft(chatId: proseChat) == nil)

        // The purge comes before the flow has heard of the sync that turned the chat: the text goes all the same.
        let u = try world()
        try await sync(u)
        var turned = try item(u, proseChat)
        try queue(u, "Append speed, then.", to: turned)
        turned.positron = true
        turned.rev += 1
        try u.store.upsert(items: [turned])
        #expect(try u.outbox.all().isEmpty)
        u.flow.forgetPositronDrafts()
        u.flow.holdsChanged([])
        #expect(try await chat(u, proseChat).draft == "" && u.flow.strip == nil)

        // The chat turns back before it opens: a personal chat's composer takes the text, and its stored draft follows.
        let t = try world()
        try await sync(t)
        try queue(t, "Append speed, then.", to: try item(t, proseChat))
        t.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await sync(t)
        t.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: false)
        try await sync(t)
        #expect(try t.outbox.all().isEmpty && t.store.draft(chatId: proseChat) == nil)
        let back = try await chat(t, proseChat)
        #expect(back.draft == "Append speed, then." && back.line == "Not sent · Send" && back.navigationTitle == "ares-pipeline")
        #expect(try t.store.draft(chatId: proseChat) == "Append speed, then.")
    }

    /// Round FR, FR1: an outbox message whose chat the store holds as Positron is never sent (C3.4). The outbox takes
    /// none, even from a snapshot that has not yet heard of the turn (FR7), so the flush finds none of the chat's and
    /// sends another chat's; one left there all the same, as by a build before FR7, the flush takes out and gives back
    /// in memory (`AnswerFlowTests.aMessageLeftInTheOutboxForAChatTheStoreHoldsAsPositronIsNeverSent`). And a message
    /// that went from the outbox while its chat was personal, undone after the chat turned, puts no text in the store.
    @Test func anOutboxMessageToAChatTheStoreHoldsAsPositronIsNeverSent() async throws {
        let w = try world()
        try await sync(w)
        let personal = try item(w, proseChat)
        w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await sync(w)
        #expect(try w.store.item(id: proseChat)?.positron == true && w.flow.strip == nil)
        #expect(throws: OutboxRefusal.positron) { try queue(w, "Append speed, then.", to: personal) }
        let other = try queue(w, "Skip the slow ones.", to: try item(w, dialogChat))
        #expect(try w.outbox.all().map(\.id) == [other])
        await w.flow.flush()
        #expect(messagePosts(w, proseChat).isEmpty && messagePosts(w, dialogChat).count == 1)
        #expect(try w.outbox.all().isEmpty && w.store.draft(chatId: proseChat) == nil)
        #expect(body(try #require(messagePosts(w, dialogChat).first))["message_id"] as? String == other)
        // The outbox kept nothing of it, so nothing comes back: the text stayed with whoever asked.
        let model = try await chat(w, proseChat)
        #expect(model.draft == "" && model.line == nil && w.flow.strip?.target != proseChat)
        #expect(try w.store.draft(chatId: proseChat) == nil)

        let v = try world()
        try await sync(v)
        try queue(v, "Append speed, then.", to: try item(v, proseChat))
        await v.flow.flush()
        #expect(messagePosts(v, proseChat).count == 1 && v.flow.strip?.text == "Message to ares-pipeline · Undo")
        v.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await sync(v)
        #expect(await v.flow.undo() == .undone)
        #expect(try v.store.draft(chatId: proseChat) == nil && v.outbox.all().isEmpty)
    }

    /// Round FR, FR7: the outbox takes no message for a chat the store's own row holds as Positron, whatever the
    /// snapshot its caller holds says (C1.6). A model that has not been handed the turn keeps the text in its composer
    /// with `Not sent · Send`, the composer's own or a chip's word, is the kind the store says from then on, and writes
    /// no draft.
    @Test func aMessageKeptAfterItsChatTurnedPositronStaysInTheComposer() async throws {
        let w = try world()
        try await sync(w)
        let personal = try item(w, proseChat)
        let model = try await chat(w, proseChat)
        model.draft = "Append speed, then."
        #expect(try w.store.draft(chatId: proseChat) == "Append speed, then.")
        // The store takes the turn and the flow hears of it; the chat's model has not been handed it yet.
        w.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await sync(w)
        #expect(try w.store.item(id: proseChat)?.positron == true && model.navigationTitle == "ares-pipeline")
        #expect(throws: OutboxRefusal.positron) { try queue(w, "Append speed, then.", to: personal) }
        #expect(try w.outbox.all().isEmpty)
        // The send's call comes back with no answer: the message would wait in the outbox, were the chat personal.
        w.fake.fail(.lan, with: .lost, times: 1)
        w.fake.fail(.wg, with: .lost, times: 1)
        await model.send()
        #expect(model.draft == "Append speed, then." && model.line == "Not sent · Send")
        #expect(try w.outbox.all().isEmpty && w.store.draft(chatId: proseChat) == nil)
        #expect(model.navigationTitle == "Positron item" && messagePosts(w, proseChat).isEmpty)

        // A chip's word goes into the composer, in memory only.
        let v = try world()
        try await sync(v)
        let chip = try await chat(v, proseChat)
        v.fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        try await sync(v)
        v.fake.fail(.lan, with: .lost, times: 1)
        v.fake.fail(.wg, with: .lost, times: 1)
        await chip.sendQuickReply("Go on.")
        #expect(chip.draft == "Go on." && chip.line == "Not sent · Send" && chip.navigationTitle == "Positron item")
        #expect(try v.outbox.all().isEmpty && v.store.draft(chatId: proseChat) == nil)
    }

    // MARK: (j) back in its run, its escapes disabled until the next tick

    /// F2(j): an item back in its run after Mark unread has its Reply and its Chat drawn disabled, under hera's reason,
    /// until hera's next tick; the item event that tick brings enables them.
    @Test func anItemBackInItsRunDrawsItsEscapesDisabledUntilTheItemEventComes() async throws {
        let w = try world()
        try await sync(w)
        func bar() throws -> AnswerBar {
            let item = try item(w, poll)
            return ItemScreen.make(item: item, displayedDigest: item.displayDigest, now: clock.now, timeZone: zone, size: .standard).bar
        }
        func escapes(_ bar: AnswerBar) -> (reply: EscapeButton?, chat: EscapeButton?) {
            if case .options(_, _, let reply, let chat, _, _, _) = bar { (reply, chat) } else { (nil, nil) }
        }
        let enabled = escapes(try bar())
        #expect(enabled.reply == EscapeButton(title: "Reply", enabled: true, reason: nil) && enabled.chat?.enabled == true)
        #expect(isHeld(await w.flow.write(.read, item: try item(w, poll))))
        advance(w, 3)
        try await sync(w)
        #expect(isHeld(await w.flow.write(.unread, item: try item(w, poll))))
        advance(w, 3)
        try await sync(w)
        let back = try item(w, poll)
        #expect(back.state == .open && back.stream == .blocking)
        let disabled = escapes(try bar())
        #expect(disabled.reply == EscapeButton(title: "Reply", enabled: false, reason: "Needs the pane for now"))
        #expect(disabled.chat?.enabled == false && disabled.chat?.reason == "Needs the pane for now")
        #expect(EscapeAction.reply(for: back) == .none && EscapeAction.chat(for: back) == .none)
        // The device refuses at the tap what hera would refuse, with hera's reason, and keeps the text.
        #expect(await w.flow.reply(back, text: "Both.") == .refused(line: "Needs the pane for now"))
        #expect(posts(w.fake, "/reply").isEmpty && w.flow.sheetDrafts[poll]?.text == "Both.")
        advance(w, 1)
        try await sync(w)
        let shaped = escapes(try bar())
        #expect(shaped.reply == enabled.reply && shaped.chat == enabled.chat)
        #expect(EscapeAction.reply(for: try item(w, poll)) == .textSheet)
        #expect(isHeld(await w.flow.reply(try item(w, poll), text: "Both.")))
    }
}
