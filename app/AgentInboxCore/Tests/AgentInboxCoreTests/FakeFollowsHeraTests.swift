import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The fake gateway against hera as its dialog branch left it (the integration ledger's slice F; `fake-vs-hera.md`): each
/// test names the line of that list it pins, on the manifest `dialog-basic`.
///
/// It imports `AgentInboxCore` without `@testable`, as `FakeGatewayContractTests` does, so it compiles only against the
/// public API.
@Suite struct FakeFollowsHeraTests {
    let poll = "qna:2b3b5c56de32"
    let permission = "qna:4e7a1c9b0d2f"
    let proseYesNo = "qna:4a5b6c7d8e9f"
    let pollDigest = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    let pollSession = "0a1b2c3d-1794000000"
    let proseChat = "chat:0a1b2c3d-1794000000"
    let dialogChat = "chat:c3d4e5f6-1794010000"
    /// The session of the fleet's `nix-steward`, which the fake's catalog names a steward's own.
    let stewardSession = "5e6f7a8b-1794003600"
    /// John's message of the prose chat that the direct route did not send, `held_unsent` with Send again.
    let unsent = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e"
    let placeholderLine = "422 placeholder_text That is the field's own placeholder: word it differently."
    let changedLine = "409 item_changed Item changed: look again."

    func setup() -> (FakeGateway, GatewayClient, TestClock) {
        let clock = TestClock(); let fake = FakeGateway(fixture: "dialog-basic", now: { clock.now })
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
    func digest(_ id: String) -> String {
        Fixtures.manifestItems("dialog-basic").first { $0.id == id }!.displayDigest
    }
    func reply(_ text: String, id: String = Ids.newUUID(), digest: String? = nil) -> ReplyBody {
        ReplyBody(messageId: id, text: text, displayDigest: digest ?? pollDigest, holdMs: 3000)
    }
    func heldChat(_ text: String?, asCommand: Bool = false, id: String = Ids.newUUID(), digest: String) -> HeldChatBody {
        HeldChatBody(messageId: id, displayDigest: digest, text: text, asCommand: asCommand, holdMs: 3000)
    }
    func message(_ text: String, asCommand: Bool = false, confirm: String? = nil, id: String = Ids.newUUID()) -> MessageBody {
        MessageBody(messageId: id, text: text, asCommand: asCommand, confirm: confirm, holdMs: 3000)
    }
    func refused<R>(_ call: () async throws -> R, line: UInt = #line) async -> (status: Int, body: GatewayErrorBody)? {
        do { _ = try await call(); Issue.record("expected a refusal (line \(line))"); return nil }
        catch let GatewayError.refused(status, body) { return (status, body) }
        catch { Issue.record("\(error) (line \(line))"); return nil }
    }
    func summary(_ refusal: (status: Int, body: GatewayErrorBody)?) -> String? {
        refusal.map { "\($0.status) \($0.body.error.code) \($0.body.error.reason)" }
    }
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
    /// Emits the fixture item `name` as `change` leaves its JSON text, with the digest that goes with it; returns the digest.
    @discardableResult
    func emit(_ fake: FakeGateway, _ name: String, seq: Int = 1012, _ change: (String) -> String) throws -> String {
        var text = change(String(decoding: Fixtures.data(name), as: UTF8.self))
        let item = try WireCoding.decoder.decode(Item.self, from: Data(text.utf8))
        let digest = try #require(DisplayDigest.compute(for: item))
        text = text.replacingOccurrences(of: item.displayDigest, with: digest)
        fake.emit(#"{"seq": \#(seq), "at": "2026-11-07T22:20:00.000Z", "type": "item", "data": \#(text)}"#)
        return digest
    }
    /// The poll and the permission dialog as cards of the steward's own session.
    func onStewardsSession(_ fake: FakeGateway) throws -> (poll: String, permission: String) {
        let poll = try emit(fake, "c17-poll-r6") { $0.replacingOccurrences(of: pollSession, with: stewardSession) }
        let permission = try emit(fake, "permission-r8", seq: 1013) {
            $0.replacingOccurrences(of: "c3d4e5f6-1794010000", with: stewardSession)
        }
        return (poll, permission)
    }

    // MARK: Reply (lines 1 to 8)

    /// Line 1: a Reply is taken only via `router-text`; any other enabled via but `steward-condition` is `not_answerable`.
    @Test func line1_aReplyByAnotherViaIsNotAnswerable() async throws {
        let (fake, c, _) = setup()
        let digest = try emit(fake, "c17-poll-r6") {
            $0.replacingOccurrences(of: #""via": "router-text""#, with: #""via": "discussion""#)
        }
        let refusal = await refused { try await c.call(.reply(itemId: poll, body: reply("Both.", digest: digest))) }
        #expect(summary(refusal) == "422 not_answerable Needs the pane for now.")
    }

    /// Lines 2 and 9: the answer's `choice` is the row the router's snapshot marks: "Type something." for a Reply, "Chat
    /// about this" for Chat on a menu and the dialog's No for No, then chat; the fake's stand-in for the row marks the rows
    /// after the options unless a test sets it.
    @Test func lines2and9_theChoiceIsTheRowTheSnapshotMarks() async throws {
        let (fake, c, _) = setup()
        _ = try await c.call(.reply(itemId: poll, body: reply("Both.")))
        #expect(try await latest(c, poll)?.answer?.choice == "4")
        let (other, d, _) = setup()
        other.routerRow(of: poll, .marks(text: "6", chat: "7", no: nil))
        other.routerRow(of: permission, .marks(text: nil, chat: nil, no: "2"))
        _ = try await d.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest)))
        #expect(try await latest(d, poll)?.answer?.choice == "7")
        _ = try await d.call(.heldChat(itemId: permission, body: heldChat("Skip them.", digest: digest(permission))))
        #expect(try await latest(d, permission)?.answer?.choice == "2")
        _ = fake
    }

    /// Lines 3 and 11: while the card's router row cannot be read, or marks no row for the call, 409 `item_changed`, after
    /// the text's own checks.
    @Test func lines3and11_aRowThatMarksNoRowIsItemChanged() async throws {
        let (fake, c, _) = setup()
        fake.routerRow(of: poll, .unreadable)
        fake.routerRow(of: permission, .marks(text: nil, chat: nil, no: nil))
        let unread = await refused { try await c.call(.reply(itemId: poll, body: reply("Both."))) }
        #expect(summary(unread) == changedLine)
        let chat = await refused { try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest))) }
        #expect(summary(chat) == changedLine)
        let noRow = await refused {
            try await c.call(.heldChat(itemId: permission, body: heldChat("Skip them.", digest: digest(permission))))
        }
        #expect(summary(noRow) == changedLine)
        let empty = await refused { try await c.call(.reply(itemId: poll, body: reply(" "))) }
        #expect(summary(empty) == "422 empty_text Nothing to send.", "the text's checks come before the row's mark")
        #expect(try await latest(c, poll)?.state == .open)
        fake.routerRow(of: poll, .marks(text: nil, chat: "5", no: nil))
        let unmarked = await refused { try await c.call(.reply(itemId: poll, body: reply("Both."))) }
        #expect(summary(unmarked) == changedLine)
    }

    /// Lines 4 and 12: a text that is exactly its field's placeholder, as it would be typed, is 422 `placeholder_text`.
    @Test func lines4and12_aPlaceholderTextIsRefused() async throws {
        let (_, c, _) = setup()
        for text in ["Type something.", "  Type   something. "] {
            let refusal = await refused { try await c.call(.reply(itemId: poll, body: reply(text))) }
            #expect(summary(refusal) == placeholderLine, "\(text)")
        }
        for text in ["and tell Claude what to do differently", "and tell Claude what to do differently (esc)"] {
            let refusal = await refused {
                try await c.call(.heldChat(itemId: permission, body: heldChat(text, digest: digest(permission))))
            }
            #expect(summary(refusal) == placeholderLine, "\(text)")
        }
        // Each field's placeholder is its own: the other's words go.
        let held = try await c.call(.reply(itemId: poll, body: reply("and tell Claude what to do differently")))
        #expect(held.op == .reply)
    }

    /// Lines 5 and 13: on a card of a steward's own session the text takes the steward's grammar, `use_answer_bar` for a
    /// line in its answer grammar and `confirm_control` with the control and its effect; a No, then chat's command gate
    /// comes first.
    @Test func lines5and13_aStewardsCardTakesTheStewardsGrammar() async throws {
        let (fake, c, _) = setup()
        let digests = try onStewardsSession(fake)
        let answer = await refused { try await c.call(.reply(itemId: poll, body: reply("nix-4 a", digest: digests.poll))) }
        #expect(summary(answer) == "422 use_answer_bar Use the answer bar.")
        let control = await refused { try await c.call(.reply(itemId: poll, body: reply("pause", digest: digests.poll))) }
        #expect(summary(control) == "422 confirm_control Confirm: pause nix-steward: it stops nudging and offering.")
        #expect(control?.body.error.args?["control"] == .string("pause"))
        #expect(control?.body.error.args?["effect"] == .string("pause nix-steward: it stops nudging and offering"))
        let rows: [(String, Bool, String)] = [
            ("digest", false, "422 use_answer_bar Use the answer bar."),
            ("D-4 undo", false, "422 confirm_control Confirm: undo decision D-4."),
            ("drop pi", false, "422 confirm_control Confirm: drop pi from the topic and orphan its items."),
            ("/pause", false, "422 confirm_command Send as a command?"),
        ]
        for (text, asCommand, line) in rows {
            let refusal = await refused {
                try await c.call(.heldChat(itemId: permission,
                                           body: heldChat(text, asCommand: asCommand, digest: digests.permission)))
            }
            #expect(summary(refusal) == line, "\(text)")
        }
        let held = try await c.call(.reply(itemId: poll, body: reply("Rename the columns only.", digest: digests.poll)))
        #expect(held.op == .reply, "an instruction goes")
    }

    /// Line 7: a held write whose body lacks `hold_ms`, or holds one that is no integer from 0 to 10,000, is 422
    /// `invalid_hold`.
    @Test func line7_aMissingHoldIsInvalidHold() async throws {
        let (fake, _, _) = setup()
        let id = Ids.newUUID()
        let bodies = [
            ("/v1/items/\(poll)/reply", #"{"message_id": "\#(id)", "text": "Both.", "display_digest": "\#(pollDigest)"}"#),
            ("/v1/items/\(poll)/chat", #"{"message_id": "\#(id)", "text": null, "as_command": false, "display_digest": "\#(pollDigest)"}"#),
            ("/v1/items/\(poll)/read", #"{"read": true, "reason": "read"}"#),
            ("/v1/chats/\(proseChat)/messages", #"{"message_id": "\#(id)", "text": "Go on.", "as_command": false, "confirm": null}"#),
            ("/v1/chats/\(proseChat)/messages/\(unsent)/resend", #"{"resend_id": "\#(id)"}"#),
            ("/v1/chats/\(proseChat)/done", "{}"),
            ("/v1/chats/\(proseChat)/done", #"{"hold_ms": "3000"}"#),
            ("/v1/chats/\(proseChat)/done", #"{"hold_ms": 10001}"#),
        ]
        for (path, body) in bodies {
            let answer = try await raw(fake, "POST", path, body)
            #expect(code(answer) == "422 invalid_hold", "\(path) \(body)")
            let error = answer.body["error"] as? [String: Any]
            #expect(error?["reason"] as? String == "The hold must be 0 to 10 seconds.")
        }
    }

    // MARK: Held Chat (lines 9 to 16)

    /// Line 10: hera's order for a held Chat's escape: null or disabled, `chat_unavailable`; a via that is now `conductor`
    /// or `discussion`, `item_changed`, with or without a session; a session the catalog no longer lists,
    /// `chat_unavailable`.
    @Test func line10_aHeldChatsEscapeIsCheckedInHerasOrder() async throws {
        let (fake, c, _) = setup()
        let unavailable = "422 chat_unavailable Chat with this session in the pane for now."
        let noSession = try emit(fake, "c17-poll-r6") {
            $0.replacingOccurrences(of: #""via": "router-chat""#, with: #""via": "conductor""#)
                .replacingOccurrences(of: #""session_id": "\#(pollSession)""#, with: #""session_id": null"#)
        }
        let moved = await refused { try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: noSession))) }
        #expect(summary(moved) == changedLine)
        let (other, d, _) = setup()
        other.catalogDrops(session: pollSession)
        let unlisted = await refused { try await d.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest))) }
        #expect(summary(unlisted) == unavailable)
        // The body's own form is judged after the session: a text for Chat about this is refused for the session first.
        let withText = await refused { try await d.call(.heldChat(itemId: poll, body: heldChat("x", digest: pollDigest))) }
        #expect(summary(withText) == unavailable)
    }

    /// Line 14: a `message_id` is bound to its call: one a Reply bound, used again by a held Chat over the same item, text
    /// and digest, is 422 `idempotency_mismatch`.
    @Test func line14_aReplayIsBoundToItsOp() async throws {
        let (_, c, _) = setup()
        let id = Ids.newUUID()
        _ = try await c.call(.reply(itemId: poll, body: reply("Both.", id: id)))
        let other = await refused { try await c.call(.heldChat(itemId: poll, body: heldChat("Both.", id: id, digest: pollDigest))) }
        #expect(summary(other) == "422 idempotency_mismatch That answer was already sent with different content.")
        #expect(try await c.call(.reply(itemId: poll, body: reply("Both.", id: id))).replayed)
    }

    /// Line 15: a replay whose hold is no longer stored is 202 with `due_at` null.
    @Test func line15_aReplayOfAPrunedHoldCarriesNoDueTime() async throws {
        let (fake, c, clock) = setup()
        let body = reply("Both.")
        let first = try await c.call(.reply(itemId: poll, body: body))
        advance(fake, clock, 3)
        fake.pruneHolds()
        let again = try await c.call(.reply(itemId: poll, body: body))
        #expect(again.replayed && again.dueAt == nil && again.holdId == first.holdId && again.op == .reply)
        #expect(again.receipt?.state == .recorded && again.messageId == body.messageId)
        let gone = await refused { try await c.call(.cancelHold(id: first.holdId)) }
        #expect(summary(gone) == "404 hold_not_found Nothing to undo.")
    }

    /// Line 16: an unheld Chat takes `{}` alone; any other body without a `message_id` is 400 `malformed`.
    @Test func line16_anUnheldChatTakesTheEmptyBodyAlone() async throws {
        let (fake, _, _) = setup()
        #expect(code(try await raw(fake, "POST", "/v1/items/\(proseYesNo)/chat", #"{"hold_ms": 3000}"#)) == "400 malformed")
        #expect(code(try await raw(fake, "POST", "/v1/items/\(proseYesNo)/chat", "[]")) == "400 malformed")
        #expect(try await raw(fake, "POST", "/v1/items/\(proseYesNo)/chat", "{}").status == 200)
    }

    /// Line 28: a Reply that wins, and a Chat on a menu, win with no choice, so the line names no key; a No, then chat
    /// keeps the key of the dialog's No.
    @Test func line28_aReplyAndAChatOnAMenuWinWithNoChoice() async throws {
        let (_, c, _) = setup()
        _ = try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest)))
        let afterChat = await refused { try await c.call(.reply(itemId: poll, body: reply("Both."))) }
        #expect(summary(afterChat) == "409 already_answered Already answered on iPhone.")
        #expect(afterChat?.body.winner?.by == .app && afterChat?.body.winner?.choice == nil)
        #expect(afterChat?.body.error.args?["key"] == .null)
        let (_, d, _) = setup()
        _ = try await d.call(.reply(itemId: poll, body: reply("Both.")))
        let afterReply = await refused { try await d.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest))) }
        #expect(summary(afterReply) == "409 already_answered Already answered on iPhone.")
        #expect(afterReply?.body.winner?.choice == nil)
        _ = try await d.call(.heldChat(itemId: permission, body: heldChat("Skip them.", digest: digest(permission))))
        let afterNo = await refused {
            try await d.call(.heldChat(itemId: permission, body: heldChat("Others.", digest: digest(permission))))
        }
        #expect(summary(afterNo) == "409 already_answered Already answered on iPhone: 3.")
        #expect(afterNo?.body.winner?.choice == "3")
    }

    // MARK: Chats and messages, at the call (lines 31, 34, 35, 37, 42)

    /// Line 31: a message's and a Send again's 202 carry no `receipt` key; an answer's, a Reply's and a held Chat's do.
    @Test func line31_aMessages202HasNoReceiptKey() async throws {
        let (fake, _, _) = setup()
        let sent = try await raw(fake, "POST", "/v1/chats/\(proseChat)/messages",
                                 #"{"message_id": "\#(Ids.newUUID())", "text": "Go on.", "as_command": false, "confirm": null, "hold_ms": 3000}"#)
        #expect(sent.status == 202 && sent.body["receipt"] == nil && sent.body["message_id"] != nil)
        let again = try await raw(fake, "POST", "/v1/chats/\(dialogChat)/done", #"{"hold_ms": 3000}"#)
        #expect(again.status == 202 && again.body["receipt"] == nil)
        let reply = try await raw(fake, "POST", "/v1/items/\(poll)/reply",
                                  #"{"message_id": "\#(Ids.newUUID())", "text": "Both.", "display_digest": "\#(pollDigest)", "hold_ms": 3000}"#)
        #expect(reply.status == 202 && reply.body["receipt"] is [String: Any])
    }

    /// Line 34: a message's text takes hera's checks: `empty_text`, `text_too_long` at 4,000, `confirm_command` for a
    /// first non-blank `!` or `/` whatever the session's tool and the chat's route, and to a steward's chat by the direct
    /// route the steward's grammar, a control going once `confirm` names it.
    @Test func line34_aMessagesTextIsChecked() async throws {
        let (_, c, _) = setup()
        let rows: [(String, String)] = [
            (" \n ", "422 empty_text Nothing to send."),
            (String(repeating: "a", count: 4001), "422 text_too_long Too long: at most 4000 characters."),
            ("  /compact", "422 confirm_command Send as a command?"),
            ("!ls", "422 confirm_command Send as a command?"),
        ]
        for chat in [proseChat, dialogChat] {
            for (text, line) in rows {
                let refusal = await refused { try await c.call(.postMessage(chatId: chat, body: message(text))) }
                #expect(summary(refusal) == line, "\(chat) \(text.prefix(12))")
            }
        }
        let long = await refused { try await c.call(.postMessage(chatId: proseChat, body: message(String(repeating: "a", count: 4001)))) }
        #expect(long?.body.error.args?["n"] == .int(4000))
        #expect(try await c.call(.postMessage(chatId: proseChat, body: message("/compact", asCommand: true))).op == .message)
        #expect(try await c.call(.postMessage(chatId: proseChat, body: message(String(repeating: "a", count: 4000)))).op == .message)

        let steward = try await c.call(.openChat(session: stewardSession)).chatId
        let answer = await refused { try await c.call(.postMessage(chatId: steward, body: message("Also:\nnix-4 A if green"))) }
        #expect(summary(answer) == "422 use_answer_bar Use the answer bar.")
        let rate = await refused { try await c.call(.postMessage(chatId: steward, body: message("rate D-3 useful"))) }
        #expect(summary(rate) == "422 use_answer_bar Use the answer bar.")
        let close = await refused { try await c.call(.postMessage(chatId: steward, body: message("close"))) }
        #expect(summary(close) == "422 confirm_control Confirm: close the topic +nix-config.")
        #expect(close?.body.error.args?["control"] == .string("close"))
        let other = await refused { try await c.call(.postMessage(chatId: steward, body: message("close", confirm: "pause"))) }
        #expect(other?.body.error.code == "confirm_control")
        #expect(try await c.call(.postMessage(chatId: steward, body: message("close", confirm: "close"))).op == .message)
        #expect(try await c.call(.postMessage(chatId: steward, body: message("Hold nix-4 until the build is green."))).op == .message)
        // The grammar is a steward's chat's alone: the same words go to any other session.
        #expect(try await c.call(.postMessage(chatId: proseChat, body: message("pause"))).op == .message)
    }

    /// Line 35: Send again while a held Chat on an item of the chat's session is under way is 409 `already_answered`, its
    /// winner that Chat.
    @Test func line35_sendAgainWaitsOutAHeldChat() async throws {
        let (_, c, _) = setup()
        _ = try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest)))
        let waiting = await refused {
            try await c.call(.resend(chatId: proseChat, messageId: unsent, body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000)))
        }
        #expect(summary(waiting) == "409 already_answered Already answered on iPhone.")
        #expect(waiting?.body.winner?.by == .app && waiting?.body.winner?.choice == nil)
    }

    /// Line 37: a second Send again of one original is 409 `resend_unavailable` while the first stands, whatever the
    /// original's delivery then says; an Undo of the first lets it go again.
    @Test func line37_oneSendAgainStandsForAnOriginal() async throws {
        let (fake, c, clock) = setup()
        let first = try await c.call(.resend(chatId: proseChat, messageId: unsent, body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000)))
        advance(fake, clock, 3)
        // The original's row read again offers Send again, as a discussion turn held before its send is served (C3.4).
        let original = try #require(try await messages(c, proseChat).first { $0.messageId == unsent })
        let head = try await sync(c).head
        fake.emit(#"""
            {"seq": \#(head + 1), "at": "2026-11-07T22:21:00.000Z", "type": "message", "data": {"chat_id": "\#(proseChat)",
             "message_id": "\#(unsent)", "seq": \#(head + 1), "rev": \#(original.rev + 1), "from": "john", "via": "app",
             "device_id": "7c1e2b9a40d3", "at": "2026-11-07T22:11:00.000Z", "text": "Keep it greppable.", "format": "plain",
             "ask": null, "binding": null, "divider": null, "after_other_input": false, "withheld": false,
             "delivery": {"state": "held_unsent", "wait": null, "line": "Not sent: the session is working", "hold_id": null,
                          "due_at": null, "saved_at": null, "sent_at": null, "replied_at": null, "resend": true}}}
            """#)
        #expect(try await messages(c, proseChat).first { $0.messageId == unsent }?.delivery?.resend == true)
        let second = await refused {
            try await c.call(.resend(chatId: proseChat, messageId: unsent, body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000)))
        }
        #expect(summary(second) == "409 resend_unavailable Nothing to send again.")
        _ = first

        let (_, d, _) = setup()
        let held = try await d.call(.resend(chatId: proseChat, messageId: unsent, body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000)))
        _ = try await d.call(.cancelHold(id: held.holdId))
        #expect(try await d.call(.resend(chatId: proseChat, messageId: unsent, body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000))).op == .resend)
    }

    /// Line 42: a key that is none of a needs-pane card's options, a permission dialog's always-allow row's among them, is
    /// 422 `invalid_choice`; one of its options is refused for the mark.
    @Test func line42_anUnservedKeyOnANeedsPaneCardIsInvalidChoice() async throws {
        let (fake, c, clock) = setup()
        let digest = try emit(fake, "permission-r8") {
            $0.replacingOccurrences(of: #""needs_pane": null"#, with: #""needs_pane": "Answer in the pane""#)
        }
        func answer(_ key: String) -> AnswerBody {
            AnswerBody(answerId: Ids.newUUID(), choice: key, condition: nil, displayDigest: digest,
                       givenAt: WireTime(date: clock.now), holdMs: 3000, outbox: false, path: .screen)
        }
        let always = await refused { try await c.call(.answer(itemId: permission, body: answer("2"))) }
        #expect(summary(always) == "422 invalid_choice Not one of its options.")
        let served = await refused { try await c.call(.answer(itemId: permission, body: answer("1"))) }
        #expect(summary(served) == "422 needs_pane Answer in the pane.")
    }
}
