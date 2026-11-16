import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The fake gateway's side of the handover of what the chat showed (C3.4, C8.3, C8.4, C8.9), on the manifest
/// `handover-basic`: the form of `shown_message_id`, what hera captures at acceptance, with its kind, the director's
/// tick, which takes a turn written under the surface's newest question and holds one written under any other
/// message, and the direct route for a reply under a message that the director does not hold (CC-75).
///
/// It imports `AgentInboxCore` without `@testable`, as `FakeGatewayContractTests` does, so it compiles only against the
/// public API.
@Suite struct HandoverFakeGatewayTests {
    let chat = HandoverIDs.chat, D = HandoverIDs.discussion
    /// `dialog-basic`'s chat of the direct route, and its message that offers Send again.
    let directChat = "chat:0a1b2c3d-1794000000", directUnsent = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e"

    func setup(_ fixture: String = "handover-basic") -> (FakeGateway, GatewayClient, TestClock) {
        let clock = TestClock(); let fake = FakeGateway(fixture: fixture, now: { clock.now })
        return (fake, GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now }), clock)
    }
    func sync(_ c: GatewayClient) async throws -> SyncResponse {
        try await c.call(.sync(after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
    }
    func latest(_ c: GatewayClient, _ id: String) async throws -> Item? {
        try await sync(c).events.compactMap(\.value).compactMap { if case .item(let item) = $0.payload { item } else { nil } }
            .last { $0.id == id }
    }
    func advance(_ fake: FakeGateway, _ clock: TestClock, _ seconds: TimeInterval) {
        clock.advance(seconds); fake.advance(to: clock.now)
    }
    /// The messages of `chatId` whose events came after `seq`, oldest first.
    func messages(_ c: GatewayClient, _ chatId: String, after seq: Int = 0) async throws -> [ChatMessage] {
        try await c.call(.messages(chatId: chatId)).messages.compactMap(\.value).filter { $0.seq > seq }.sorted { $0.seq < $1.seq }
    }
    /// A request as it travels, answered by the fake: its status and its body as JSON.
    func raw(_ fake: FakeGateway, _ method: String, _ path: String, _ json: String) async throws -> (status: Int, body: [String: Any]) {
        let request = HTTPRequest(method: method, path: path, query: "", headers: [:], body: Data(json.utf8))
        let response = try await fake.send(request, via: .lan, timeout: .seconds(1))
        return (response.status, (try? JSONSerialization.jsonObject(with: response.body) as? [String: Any]) ?? [:])
    }
    func code(_ answer: (status: Int, body: [String: Any])) -> String {
        let error = answer.body["error"] as? [String: Any]
        return "\(answer.status) \(error?["code"] as? String ?? "")"
    }
    func body(_ text: String = "Migrate tonight.", shown: String?, id: String = Ids.newUUID()) -> MessageBody {
        MessageBody(messageId: id, text: text, asCommand: false, confirm: nil, holdMs: 3000, shownMessageId: shown)
    }
    /// The message `id` of `chatId` as the chat serves it now.
    func message(_ c: GatewayClient, _ id: String, in chatId: String = HandoverIDs.chat) async throws -> ChatMessage {
        try #require(try await messages(c, chatId).first { $0.messageId == id })
    }
    /// The ids of the chat's agent messages, oldest first.
    func agents(_ c: GatewayClient) async throws -> [String] {
        try await messages(c, chat).filter { $0.from == .agent }.map(\.messageId)
    }
    func time(_ string: String) -> WireTime? {
        WireTime(string: string)
    }

    @Test func theManifestIsADiscussionChatWithALaterAndAShownMessage() async throws {
        let item = try #require(Fixtures.manifestItems("handover-basic").first)
        #expect(Fixtures.manifestItems("handover-basic").count == 1 && DisplayDigest.compute(for: item) == item.displayDigest)
        #expect(item.id == chat && item.kind == .chat && item.source == .discussion && item.stream == .rest)
        #expect(item.chat?.route == .discussion && item.chat?.binding == D && item.chat?.quickReplies == ["Yes", "No"])
        #expect(item.ask == "Migrate tonight without those three?")
        let (fake, c, _) = setup(); let page = try await sync(c)
        #expect(page.head == 2005 && page.events.count == 5)
        #expect(page.counts.unread == 1 && page.counts.blocking == 0 && page.counts.rest == 1 && page.counts.badge == 0)
        #expect(page.health?.routerCopy?.capabilities
            == RouterCapabilities(r1: true, r2: true, r6: true, r8: true, noThenChat: true, handover: true))
        let all = try await messages(c, chat)
        #expect(all.map(\.messageId) == [HandoverIDs.opening, HandoverIDs.later, HandoverIDs.heldTurn, HandoverIDs.shown])
        let rows = all.filter { $0.from == .agent }
        #expect(rows.map(\.ask) == ["Shall I migrate it tonight?", "Shall I skip those three and migrate the rest?",
                                   "Migrate tonight without those three?"])
        #expect(rows.allSatisfy { $0.via == nil && $0.format == .markdown && $0.binding == D && $0.delivery == nil && !$0.withheld })
        let held = try #require(all.first { $0.messageId == HandoverIDs.heldTurn })
        #expect(held.from == .john && held.text == "Migrate tonight." && held.binding == D)
        #expect(held.delivery?.state == .heldUnsent && held.delivery?.line == "Held: nothing sent" && held.delivery?.resend == true)
        #expect(ChatModel.entries(from: all, timeZone: losAngeles).map(\.id)
            == [HandoverIDs.opening, HandoverIDs.later, HandoverIDs.heldTurn, HandoverIDs.shown])
        // No served message carries a "source": the manifest's is the fake's own, and the wire's message has no such field.
        let served = try await raw(fake, "GET", "/v1/chats/\(chat)/messages", "")
        let wire = try #require(served.body["messages"] as? [[String: Any]])
        #expect(served.status == 200 && wire.count == 4 && wire.allSatisfy { $0["source"] == nil })
    }

    /// C3.4 "What the gateway captures".
    @Test func theCaptureIsTheDirectorsNameForTheMessageNamed() async throws {
        let rows: [(named: String?, name: String, kind: String)] = [
            ("m-2001", HandoverIDs.openingName, "own_discussion"), ("m-2002", HandoverIDs.laterName, "own_discussion"),
            ("m-2004", HandoverIDs.shownName, "own_discussion"),
            (nil, "other", "none"), ("m-2999", "other", "unknown"),                // m-2999 names no message of this chat
        ]
        for row in rows {
            let (fake, c, _) = setup()
            let sent = body(shown: row.named)
            let held = try await c.call(.postMessage(chatId: chat, body: sent))
            #expect(held.op == .message && held.messageId == sent.messageId && !held.replayed, "\(row.named ?? "null")")
            #expect(fake.captured(sent.messageId) == row.name, "\(row.named ?? "null")")
            #expect(fake.capturedKind(sent.messageId) == row.kind, "\(row.named ?? "null")")
        }
        do {
            // The session's reply to a turn: the director names it by that turn's event.
            let (fake, c, _) = setup()
            let event = "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
            let reply = fake.discussionSays(chat, source: "reply:\(event)", text: "Migrating.")
            let sent = body(shown: reply)
            _ = try await c.call(.postMessage(chatId: chat, body: sent))
            #expect(try await message(c, reply).binding == D)
            #expect(fake.captured(sent.messageId) == "answer:\(event)" && fake.capturedKind(sent.messageId) == "own_discussion")
        }
        do {
            // A director's row whose name C8.4's pattern refuses is `other`, and held: never the direct route's kind.
            let (fake, c, _) = setup()
            let reply = fake.discussionSays(chat, source: "reply:app:not-a-device:x", text: "Migrating.")
            let sent = body(shown: reply)
            _ = try await c.call(.postMessage(chatId: chat, body: sent))
            #expect(fake.captured(sent.messageId) == "other" && fake.capturedKind(sent.messageId) == "unnamed")
        }
        do {
            // A post of another discussion than the turn's is named as it is, for the director to hold.
            let (fake, c, _) = setup()
            let elsewhere = fake.discussionSays(chat, source: "disc:0f1e2d3c4b5a69788796a5b4", text: "Which host?")
            let sent = body(shown: elsewhere)
            _ = try await c.call(.postMessage(chatId: chat, body: sent))
            #expect(fake.captured(sent.messageId) == "opening:0f1e2d3c4b5a69788796a5b4")
            #expect(fake.capturedKind(sent.messageId) == "another_discussion")
        }
        /// The prose page of `fake`'s session, outside its discussion: the chat's newest agent message.
        func page(_ fake: FakeGateway, _ c: GatewayClient) async throws -> ChatMessage {
            fake.proseQuestion(session: HandoverIDs.session, detail: "Which window, 22:00 or 02:00?",
                               ask: "Which window, 22:00 or 02:00?")
            let newest = try #require(try await messages(c, chat).last { $0.from == .agent })
            #expect(newest.binding == nil && newest.ask == "Which window, 22:00 or 02:00?" && newest.messageId != HandoverIDs.shown)
            return newest
        }
        do {
            let (fake, c, _) = setup()
            let sent = body(shown: try await page(fake, c).messageId)
            _ = try await c.call(.postMessage(chatId: chat, body: sent))
            #expect(fake.captured(sent.messageId) == "other" && fake.capturedKind(sent.messageId) == "not_directors")
        }
        do {
            // The same page once the session has said more: no longer the chat's newest agent message.
            let (fake, c, _) = setup()
            let named = try await page(fake, c).messageId
            fake.discussionSays(chat, source: "later:\(D):0a1b2c3d4e5f6a7b", text: "Stop the migration?", ask: "Stop the migration?")
            let sent = body(shown: named)
            _ = try await c.call(.postMessage(chatId: chat, body: sent))
            #expect(fake.captured(sent.messageId) == "other" && fake.capturedKind(sent.messageId) == "not_newest")
        }
        /// A body without the key, as a build that names no message sends it.
        func keyless(_ id: String) -> String {
            #"{"message_id":"\#(id)","text":"Migrate tonight.","as_command":false,"confirm":null,"hold_ms":3000}"#
        }
        do {
            // hera's own newest agent message of the chat stands for what the body does not say.
            let (fake, _, _) = setup()
            let id = Ids.newUUID()
            #expect(try await raw(fake, "POST", "/v1/chats/\(chat)/messages", keyless(id)).status == 202)
            #expect(fake.captured(id) == HandoverIDs.shownName)
        }
        do {
            let (fake, c, _) = setup()
            _ = try await page(fake, c)
            let id = Ids.newUUID()
            #expect(try await raw(fake, "POST", "/v1/chats/\(chat)/messages", keyless(id)).status == 202)
            #expect(fake.captured(id) == "other" && fake.capturedKind(id) == "not_directors")
        }
        do {
            // A chat that no discussion binds captures nothing.
            let (fake, c, _) = setup("dialog-basic")
            let sent = body("Keep it greppable.", shown: "m-1007")
            let held = try await c.call(.postMessage(chatId: directChat, body: sent))
            #expect(held.op == .message && held.messageId == sent.messageId)
            #expect(fake.captured(sent.messageId) == nil && fake.capturedKind(sent.messageId) == nil)
            #expect(fake.captured(Ids.newUUID()) == nil)                           // an id never accepted
        }
    }

    @Test func aNameOutOfItsFormIsMalformedOnEitherRouteAndBindsNothing() async throws {
        let outOfForm = [#""48213""#, #""m-0""#, #""m-01""#, #""m-1 ""#, #""M-1""#, "48213", "true", "[]", "{}"]
        func message(_ shown: String?, holdMs: Int = 3000) -> String {
            let key = shown.map { #","shown_message_id":\#($0)"# } ?? ""
            return #"{"message_id":"\#(Ids.newUUID())","text":"Yes.","as_command":false,"confirm":null,"hold_ms":\#(holdMs)\#(key)}"#
        }
        func again(_ shown: String?) -> String {
            let key = shown.map { #","shown_message_id":\#($0)"# } ?? ""
            return #"{"resend_id":"\#(Ids.newUUID())","hold_ms":3000\#(key)}"#
        }
        let (fake, c, _) = setup()
        let messagesPath = "/v1/chats/\(chat)/messages", resendPath = "/v1/chats/\(chat)/messages/\(HandoverIDs.heldTurn)/resend"
        for x in outOfForm {
            #expect(code(try await raw(fake, "POST", messagesPath, message(x))) == "400 malformed", "\(x)")
            #expect(code(try await raw(fake, "POST", resendPath, again(x))) == "400 malformed", "\(x)")
        }
        // The form is judged with the body's shape, before the hold.
        #expect(code(try await raw(fake, "POST", messagesPath, message(#""m-0""#, holdMs: 20_000))) == "400 malformed")
        #expect(code(try await raw(fake, "POST", messagesPath, message(#""m-2004""#, holdMs: 20_000))) == "422 invalid_hold")
        #expect(try await sync(c).head == 2005)

        // On the direct route too, where nothing is captured.
        let (direct, dc, _) = setup("dialog-basic")
        let head = try await sync(dc).head
        for x in outOfForm {
            #expect(code(try await raw(direct, "POST", "/v1/chats/\(directChat)/messages", message(x))) == "400 malformed", "\(x)")
            #expect(code(try await raw(direct, "POST", "/v1/chats/\(directChat)/messages/\(directUnsent)/resend", again(x)))
                == "400 malformed", "\(x)")
        }
        #expect(try await sync(dc).head == head)

        // `null`, and the key left out, are both in the form.
        for shown in ["null", nil] {
            let (first, _, _) = setup()
            #expect(try await raw(first, "POST", messagesPath, message(shown)).status == 202, "\(shown ?? "no key")")
            let (second, _, _) = setup()
            #expect(try await raw(second, "POST", resendPath, again(shown)).status == 202, "\(shown ?? "no key")")
        }
    }

    /// C8.4 "A turn handed over with what the chat showed": bound only where the message named is the newest question.
    @Test func aTurnUnderTheNewestQuestionIsTakenAndOneUnderAnyOtherIsHeld() async throws {
        let three = [HandoverIDs.opening, HandoverIDs.later, HandoverIDs.shown]
        do {
            let (fake, c, clock) = setup()
            let sent = body(shown: "m-2004")
            _ = try await c.call(.postMessage(chatId: chat, body: sent))
            advance(fake, clock, 3)
            let saved = try await message(c, sent.messageId).delivery
            #expect(saved?.state == .saved && saved?.line == "Saved" && saved?.savedAt == time("2026-11-07T22:20:08.000Z"))
            #expect(saved?.resend == false && saved?.sentAt == nil)
            advance(fake, clock, 1)                                                 // the director's tick
            let taken = try await message(c, sent.messageId).delivery
            #expect(taken?.state == .sent && taken?.line == "Sent 14:20:09" && taken?.sentAt == time("2026-11-07T22:20:09.000Z"))
            #expect(taken?.savedAt == time("2026-11-07T22:20:08.000Z") && taken?.resend == false)
            let head = try await sync(c).head
            advance(fake, clock, 60)
            #expect(try await sync(c).head == head)
            #expect(try await agents(c) == three)
        }
        for named in ["m-2002", "m-2001", nil, "m-2999"] {
            let (fake, c, clock) = setup()
            let sent = body(shown: named)
            _ = try await c.call(.postMessage(chatId: chat, body: sent))
            advance(fake, clock, 3)
            #expect(try await message(c, sent.messageId).delivery?.state == .saved, "\(named ?? "null")")
            advance(fake, clock, 1)
            let held = try await message(c, sent.messageId).delivery
            #expect(held?.state == .heldUnsent && held?.line == "Held: nothing sent", "\(named ?? "null")")
            #expect(held?.resend == true && held?.sentAt == nil, "\(named ?? "null")")
            // The fake types nothing and shows nothing.
            #expect(try await agents(c) == three, "\(named ?? "null")")
        }
    }

    /// The capture is the acceptance's (C3.4); the binding is the tick's (C8.4).
    @Test func aMessageThatJoinsDuringTheHoldSupersedesAndAReplayChangesNothing() async throws {
        let (fake, c, clock) = setup()
        let first = body(shown: "m-2004")
        #expect(try await c.call(.postMessage(chatId: chat, body: first)).replayed == false)
        advance(fake, clock, 1)
        let newer = fake.discussionSays(chat, source: "later:\(D):0a1b2c3d4e5f6a7b", text: "Two more files fail.\n\nStop the migration?",
                                        ask: "Stop the migration?")
        #expect(Ids.isAgentMessageId(newer))
        let joined = try await message(c, newer)
        #expect(joined.from == .agent && joined.via == nil && joined.format == .markdown && joined.ask == "Stop the migration?")
        #expect(joined.binding == D && joined.at == time("2026-11-07T22:20:06.000Z"))
        #expect(joined.text == "Two more files fail.\n\nStop the migration?" && joined.delivery == nil && !joined.withheld)
        let item = try #require(try await latest(c, chat))
        #expect(item.ask == "Stop the migration?" && item.since == time("2026-11-07T22:20:06.000Z"))
        #expect(item.chat?.lastAgentAt == time("2026-11-07T22:20:06.000Z") && item.chat?.quickReplies == [])
        #expect(item.stream == .rest && DisplayDigest.compute(for: item) == item.displayDigest)

        #expect(fake.captured(first.messageId) == HandoverIDs.shownName)
        #expect(try await c.call(.postMessage(chatId: chat, body: first)).replayed)
        // The key is no part of the binding tuple: the same id and text under another name is the same write.
        #expect(try await c.call(.postMessage(chatId: chat, body: body(shown: newer, id: first.messageId))).replayed)
        #expect(fake.captured(first.messageId) == HandoverIDs.shownName)

        advance(fake, clock, 2)
        #expect(try await message(c, first.messageId).delivery?.state == .saved)
        advance(fake, clock, 1)
        let held = try await message(c, first.messageId).delivery
        #expect(held?.state == .heldUnsent && held?.line == "Held: nothing sent" && held?.resend == true)
    }

    /// Ruling 5, C3.4: Send again hands over what its own body names, never what the original did.
    @Test func sendAgainIsBoundByWhatItsOwnBodyNames() async throws {
        func again(_ c: GatewayClient, _ original: String, under id: String, shown: String?) async throws -> HoldAccepted {
            try await c.call(.resend(chatId: chat, messageId: original,
                                     body: ResendBody(resendId: id, holdMs: 3000, shownMessageId: shown)))
        }
        do {
            let (fake, c, clock) = setup()
            let r1 = Ids.newUUID()
            let held = try await again(c, HandoverIDs.heldTurn, under: r1, shown: "m-2004")
            #expect(held.op == .resend && held.messageId == r1)
            #expect(fake.captured(r1) == HandoverIDs.shownName)
            #expect(fake.captured(HandoverIDs.heldTurn) == nil)                    // no call of this fake accepted it
            advance(fake, clock, 3)
            let saved = try await message(c, r1)
            #expect(saved.delivery?.state == .saved && saved.text == "Migrate tonight." && saved.binding == D)
            advance(fake, clock, 1)
            let taken = try await message(c, r1).delivery
            #expect(taken?.state == .sent && taken?.line == "Sent 14:20:09")
            #expect(try await message(c, HandoverIDs.heldTurn).delivery?.resend == false)
        }
        do {
            // Under the opening, what the original was written under: held, and bound once it names the newest.
            let (fake, c, clock) = setup()
            let r1 = Ids.newUUID(), r2 = Ids.newUUID()
            _ = try await again(c, HandoverIDs.heldTurn, under: r1, shown: "m-2001")
            #expect(fake.captured(r1) == HandoverIDs.openingName)
            advance(fake, clock, 3); advance(fake, clock, 1)
            let held = try await message(c, r1).delivery
            #expect(held?.state == .heldUnsent && held?.line == "Held: nothing sent" && held?.resend == true)
            #expect(try await message(c, HandoverIDs.heldTurn).delivery?.resend == false)
            #expect(try await again(c, r1, under: r2, shown: "m-2004").op == .resend)
            advance(fake, clock, 3); advance(fake, clock, 1)
            let taken = try await message(c, r2).delivery
            #expect(taken?.state == .sent && taken?.line == "Sent 14:20:13")
            #expect(try await message(c, r1).delivery?.resend == false)
        }
        do {
            let (fake, c, clock) = setup()
            let r1 = Ids.newUUID()
            _ = try await again(c, HandoverIDs.heldTurn, under: r1, shown: nil)
            #expect(fake.captured(r1) == "other")
            advance(fake, clock, 3); advance(fake, clock, 1)
            let held = try await message(c, r1).delivery
            #expect(held?.state == .heldUnsent && held?.line == "Held: nothing sent" && held?.resend == true)
        }
    }

    /// John's decision of 2026-11-15 (C3.4, C8.6, CC-75), which takes the place of rulings 4 and 15: a reply under a
    /// message that the director does not hold, while that message is the chat's newest, goes by the direct route.
    @Test func aReplyUnderAMessageTheDirectorDoesNotHoldGoesByTheDirectRoute() async throws {
        let (fake, c, clock) = setup()
        fake.proseQuestion(session: HandoverIDs.session, detail: "Which window, 22:00 or 02:00?", ask: "Which window, 22:00 or 02:00?")
        let page = try #require(try await messages(c, chat).last { $0.from == .agent })
        #expect(page.binding == nil && page.messageId != HandoverIDs.shown && page.text == "Which window, 22:00 or 02:00?")

        let sent = body("22:00.", shown: page.messageId)
        _ = try await c.call(.postMessage(chatId: chat, body: sent))
        #expect(fake.captured(sent.messageId) == "other" && fake.capturedKind(sent.messageId) == "not_directors")
        #expect(try await message(c, sent.messageId).binding == nil)               // no turn of the discussion's
        advance(fake, clock, 3)
        let typed = try await message(c, sent.messageId).delivery                  // at the hold's end, and by no director's tick
        #expect(typed?.state == .sent && typed?.line == "Sent; no reply matched yet" && typed?.resend == false)
        #expect(typed?.sentAt == time("2026-11-07T22:20:08.000Z") && typed?.savedAt == nil)
        advance(fake, clock, 1); advance(fake, clock, 60)                          // the director's ticks: nothing of theirs
        #expect(try await message(c, sent.messageId).delivery?.state == .sent)
        let item = try #require(try await latest(c, chat))
        #expect(item.chat?.route == .discussion && item.chat?.binding == D && item.chat?.turn == .agent)

        // The session answers, and its reply, which is none of the director's either, is the chat's newest: the next
        // reply goes by the direct route too.
        fake.sessionReplies(HandoverIDs.session, text: "22:00 it is. Shall I also notify the list?", ask: "Shall I also notify the list?")
        #expect(try await message(c, sent.messageId).delivery?.state == .replied)
        let reply = try #require(try await messages(c, chat).last { $0.from == .agent })
        #expect(reply.binding == nil && reply.ask == "Shall I also notify the list?")
        let next = body("Yes.", shown: reply.messageId)
        _ = try await c.call(.postMessage(chatId: chat, body: next))
        #expect(fake.capturedKind(next.messageId) == "not_directors")
        advance(fake, clock, 3)
        #expect(try await message(c, next.messageId).delivery?.state == .sent)

        // A reply that names the director's own question is still a turn of the discussion.
        let turn = body("Migrate.", shown: HandoverIDs.shown)
        _ = try await c.call(.postMessage(chatId: chat, body: turn))
        #expect(fake.captured(turn.messageId) == HandoverIDs.shownName)
        #expect(try await message(c, turn.messageId).binding == D)
    }

    /// Ruling 22's second bullet: everything else that is `other` keeps the built path, and is held by the director.
    @Test func everyOtherCaptureOfOtherIsHeldAsBefore() async throws {
        for kind in ["none", "unknown", "not_newest", "unnamed"] {
            let (fake, c, clock) = setup()
            fake.proseQuestion(session: HandoverIDs.session, detail: "Which window, 22:00 or 02:00?", ask: "Which window, 22:00 or 02:00?")
            var shown = try #require(try await messages(c, chat).last { $0.from == .agent }).messageId as String?
            switch kind {
            case "none": shown = nil
            case "unknown": shown = "m-2999"
            case "not_newest": fake.discussionSays(chat, source: "later:\(D):0a1b2c3d4e5f6a7b", text: "Stop the migration?")
            default: shown = fake.discussionSays(chat, source: "reply:app:not-a-device:x", text: "Migrating.")
            }
            let sent = body("22:00.", shown: shown)
            _ = try await c.call(.postMessage(chatId: chat, body: sent))
            #expect(fake.captured(sent.messageId) == "other" && fake.capturedKind(sent.messageId) == kind, "\(kind)")
            #expect(try await message(c, sent.messageId).binding == D, "\(kind)")
            advance(fake, clock, 3)
            #expect(try await message(c, sent.messageId).delivery?.state == .saved, "\(kind)")
            advance(fake, clock, 1)
            let held = try await message(c, sent.messageId).delivery
            #expect(held?.state == .heldUnsent && held?.line == "Held: nothing sent" && held?.resend == true, "\(kind)")
        }
    }

    /// C3.4: Send again goes by the route that held the original, and a discussion's turn is judged at its own tap.
    @Test func sendAgainFollowsItsOriginalsRouteAndADiscussionsTurnIsJudgedAtItsOwnTap() async throws {
        func again(_ c: GatewayClient, _ original: String, under id: String, shown: String?) async throws -> HoldAccepted {
            try await c.call(.resend(chatId: chat, messageId: original,
                                     body: ResendBody(resendId: id, holdMs: 3000, shownMessageId: shown)))
        }
        func paged(_ fake: FakeGateway, _ c: GatewayClient) async throws -> String {
            fake.proseQuestion(session: HandoverIDs.session, detail: "Which window, 22:00 or 02:00?", ask: "Which window, 22:00 or 02:00?")
            return try #require(try await messages(c, chat).last { $0.from == .agent }).messageId
        }
        do {
            // The turn that the director held, sent again while the chat ends with a page: no turn could be bound to
            // it, and the words go by the direct route.
            let (fake, c, clock) = setup()
            let page = try await paged(fake, c), r1 = Ids.newUUID()
            _ = try await again(c, HandoverIDs.heldTurn, under: r1, shown: page)
            #expect(fake.captured(r1) == "other" && fake.capturedKind(r1) == "not_directors")
            #expect(try await message(c, r1).binding == nil)
            advance(fake, clock, 3)
            let typed = try await message(c, r1)
            #expect(typed.delivery?.state == .sent && typed.delivery?.line == "Sent; no reply matched yet" && typed.text == "Migrate tonight.")
            #expect(try await message(c, HandoverIDs.heldTurn).delivery?.resend == false)
        }
        do {
            // A reply that went by the direct route and was held there: its Send again is the direct route's, whatever
            // the chat shows by then, and captures nothing.
            let (fake, c, clock) = setup()
            let page = try await paged(fake, c)
            fake.nextSendOutcome(.notSentWorking)
            let sent = body("22:00.", shown: page)
            _ = try await c.call(.postMessage(chatId: chat, body: sent))
            advance(fake, clock, 3)
            let held = try await message(c, sent.messageId).delivery
            #expect(held?.state == .heldUnsent && held?.line == "Not sent: the session is working" && held?.resend == true)
            let r1 = Ids.newUUID()
            _ = try await again(c, sent.messageId, under: r1, shown: HandoverIDs.shown)
            #expect(fake.captured(r1) == nil)
            #expect(try await message(c, r1).binding == nil)
            advance(fake, clock, 3)
            #expect(try await message(c, r1).delivery?.state == .sent)
        }
    }

    /// C8.6 "One writer at a time", as far as the fake has it: while a message of John's to the discussion is on its
    /// way, the direct route types nothing, and the reply reads held with Send again.
    @Test func theDirectRouteWaitsForADiscussionMessageThatIsOnItsWay() async throws {
        let (fake, c, clock) = setup()
        fake.proseQuestion(session: HandoverIDs.session, detail: "Which window, 22:00 or 02:00?", ask: "Which window, 22:00 or 02:00?")
        let page = try #require(try await messages(c, chat).last { $0.from == .agent }).messageId
        let turn = body("Migrate.", shown: HandoverIDs.shown)                       // under the director's question: a turn
        _ = try await c.call(.postMessage(chatId: chat, body: turn))
        let reply = body("22:00.", shown: page)                                   // under the page: the direct route's
        _ = try await c.call(.postMessage(chatId: chat, body: reply))
        advance(fake, clock, 3)                                                    // both holds fall due: the turn is `saved`
        #expect(try await message(c, turn.messageId).delivery?.state == .saved)
        let held = try await message(c, reply.messageId).delivery
        #expect(held?.state == .heldUnsent && held?.line == "Held: nothing sent" && held?.resend == true)
        advance(fake, clock, 1)                                                    // the director's tick takes the turn
        #expect(try await message(c, turn.messageId).delivery?.state == .sent)
        #expect(try await message(c, reply.messageId).delivery?.state == .heldUnsent)   // and nothing sends the reply again
        let r1 = Ids.newUUID()
        _ = try await c.call(.resend(chatId: chat, messageId: reply.messageId,
                                     body: ResendBody(resendId: r1, holdMs: 3000, shownMessageId: page)))
        advance(fake, clock, 3)
        #expect(try await message(c, r1).delivery?.state == .sent)
    }

    /// C8.9: with `handover` false nothing is handed over.
    @Test func aCopyWithoutTheMarkerTakesEveryTurnAsBefore() async throws {
        let (fake, c, clock) = setup("stream-basic")
        let other = "chat:48d63b54-1793914207"
        let sent = body("Yes, migrate it.", shown: nil)
        let held = try await c.call(.postMessage(chatId: other, body: sent))
        #expect(held.op == .message && held.messageId == sent.messageId)
        #expect(fake.captured(sent.messageId) == "other")                          // captured whatever the copy carries
        advance(fake, clock, 3)
        #expect(try await message(c, sent.messageId, in: other).delivery?.state == .saved)
        advance(fake, clock, 1); advance(fake, clock, 60)
        let after = try await message(c, sent.messageId, in: other).delivery
        #expect(after?.state == .saved && after?.line == "Saved" && after?.resend == false)

        // Nor is anything routed by a capture (C3.4): a reply under a page goes to its discussion, as before.
        fake.proseQuestion(session: "48d63b54-1793914207", detail: "Which window, 22:00 or 02:00?", ask: "Which window, 22:00 or 02:00?")
        let page = try #require(try await messages(c, other).last { $0.from == .agent })
        let under = body("22:00.", shown: page.messageId)
        _ = try await c.call(.postMessage(chatId: other, body: under))
        #expect(fake.capturedKind(under.messageId) == "not_directors")
        advance(fake, clock, 3)
        let turn = try await message(c, under.messageId, in: other)
        #expect(turn.delivery?.state == .saved && turn.binding != nil)
    }
}
