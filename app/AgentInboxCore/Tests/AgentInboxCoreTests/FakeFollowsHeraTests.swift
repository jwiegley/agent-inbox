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
        let (_, c, _) = setup()
        _ = try await c.call(.reply(itemId: poll, body: reply("Both.")))
        #expect(try await latest(c, poll)?.answer?.choice == "4")
        let (other, d, _) = setup()
        other.routerRow(of: poll, .marks(text: "6", chat: "7", no: nil))
        other.routerRow(of: permission, .marks(text: nil, chat: nil, no: "2"))
        _ = try await d.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest)))
        #expect(try await latest(d, poll)?.answer?.choice == "7")
        _ = try await d.call(.heldChat(itemId: permission, body: heldChat("Skip them.", digest: digest(permission))))
        #expect(try await latest(d, permission)?.answer?.choice == "2")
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

    // MARK: What a Reply or a held Chat ends as (lines 17 to 27)

    let positron = "qna:7d0e4b1c9a2f"
    let sentLine = "Sent; no reply matched yet"

    /// The events the log gained after `seq`, in order.
    func events(_ c: GatewayClient, after seq: Int) async throws -> [Event] {
        try await sync(c).events.compactMap(\.value).filter { $0.seq > seq }
    }
    /// Each delivery state the message `id` went through after `seq`, in order.
    func deliveries(_ c: GatewayClient, _ id: String, after seq: Int) async throws -> [DeliveryState?] {
        try await events(c, after: seq).compactMap { if case .message(let message) = $0.payload { message } else { nil } }
            .filter { $0.messageId == id }.map { $0.delivery?.state }
    }
    func noThenChat(_ text: String = "Run only the fast tests.") -> HeldChatBody {
        heldChat(text, digest: digest(permission))
    }

    /// Line 17: the router's `expired`: the receipt `refused`, `not_sent`, `Not sent`; the item closed
    /// `resolved_elsewhere`, `Question gone`, John's text left on its answer; no message written, and the session's chat
    /// taking messages again.
    @Test func line17_anExpiredDialogIsNotSentAndItsQuestionGone() async throws {
        let (fake, c, clock) = setup()
        fake.nextTextOutcome(.expired)
        let body = noThenChat()
        _ = try await c.call(.heldChat(itemId: permission, body: body))
        let head = try await sync(c).head
        advance(fake, clock, 3)
        let after = try #require(try await latest(c, permission))
        #expect(after.state == .resolvedElsewhere && after.stream == nil)
        #expect(after.reason?.code == "question_gone" && after.reason?.text == "Question gone")
        #expect(after.answer?.receipt == Receipt(state: .refused, code: "not_sent", text: "Not sent", at: WireTime(date: clock.now)))
        #expect(after.answer?.text == body.text && after.escapes.reply == nil)
        #expect(try await messages(c, dialogChat, after: head).isEmpty)
        #expect(try await c.call(.postMessage(chatId: dialogChat, body: message("Then skip them."))).op == .message)
        let (other, d, _) = setup()
        other.nextTextOutcome(.expired)
        _ = try await d.call(.reply(itemId: poll, body: reply("Both.")))
        advance(other, clock, 3)
        let reply = try #require(try await latest(d, poll))
        #expect(reply.state == .resolvedElsewhere && reply.reason?.code == "question_gone" && reply.answer?.text == "Both.")
        #expect(reply.answer?.receipt.code == "not_sent")
    }

    /// Lines 18 and 27: a write left `awaiting_confirmation` keeps its item out of the stream and the session's chat
    /// closed to messages, and the row settles it later: `recorded`, a No, then chat's message `sent` when the row says
    /// the text was typed, and `held_uncertain` when the row cannot tell.
    @Test func lines18and27_anAwaitedWriteIsSettledFromTheRow() async throws {
        for typed in [true, nil] as [Bool?] {
            let (fake, c, clock) = setup()
            fake.nextTextOutcome(.awaitingConfirmation)
            let body = noThenChat()
            _ = try await c.call(.heldChat(itemId: permission, body: body))
            let head = try await sync(c).head
            advance(fake, clock, 3)
            let awaited = try #require(try await latest(c, permission))
            #expect(awaited.state == .awaitingConfirmation && awaited.stream == nil)
            #expect(awaited.reason?.code == "awaiting_confirmation")
            #expect(awaited.answer?.receipt.state == .awaitingConfirmation)
            #expect(awaited.answer?.receipt.text == "Sent; the display has not caught up")
            #expect(awaited.escapes.chat?.via == .noThenChat, "an item awaiting confirmation keeps its escapes")
            #expect(try await messages(c, dialogChat, after: head).isEmpty)
            let waiting = await refused { try await c.call(.postMessage(chatId: dialogChat, body: message("Skip them."))) }
            #expect(waiting?.status == 409 && waiting?.body.error.code == "already_answered")
            fake.rowSettles(permission, typed: typed)
            let settled = try #require(try await latest(c, permission))
            #expect(settled.state == .answered && settled.reason?.text == "Answered 3, then chat")
            #expect(settled.answer?.receipt.state == .recorded && settled.answer?.receipt.text == "✓ Recorded")
            let john = try #require(try await messages(c, dialogChat, after: head).last)
            #expect(john.messageId == body.messageId && john.text == body.text)
            if typed == true {
                #expect(john.delivery?.state == .sent && john.delivery?.line == sentLine)
            } else {
                #expect(john.delivery?.state == .heldUncertain && john.delivery?.resend == false)
                #expect(john.delivery?.line == "Held: input may have landed; check the session")
            }
        }
        // A Reply awaited settles `recorded` likewise.
        let (fake, c, clock) = setup()
        fake.nextTextOutcome(.awaitingConfirmation)
        _ = try await c.call(.reply(itemId: poll, body: reply("Both.")))
        advance(fake, clock, 3)
        #expect(try await latest(c, poll)?.state == .awaitingConfirmation)
        fake.rowSettles(poll, typed: nil)
        let settled = try #require(try await latest(c, poll))
        #expect(settled.state == .answered && settled.reason?.text == "Answered (text)")
    }

    /// Lines 19 and 20: a refused write keeps its reason and its marks: `refused` with the reason `refused`, re-reading for
    /// a form that lost its text path or a session that changed, needs-pane for labels that differ, and an item that
    /// follows the row for one another answer claimed; `unconfirmed` leaves it `uncertain` with the reason `uncertain`.
    @Test func lines19and20_aRefusedWriteKeepsItsReasonAndMarks() async throws {
        let changed = "That question changed or was answered locally. No input sent."
        let rows: [(RouterRefusal, String, String, Bool, String?)] = [
            (.changed, "changed", changed, false, nil),
            (.noTextPath, "changed", changed, true, nil),
            (.sessionChanged, "session_changed", "Changed in the pane: re-reading", true, nil),
            (.labelMismatch, "label_mismatch", "Labels differ: answer in the pane", false, "Labels differ: answer in the pane"),
            (.alwaysAllow, "not_sent", "Not sent", false, nil),
        ]
        for (refusal, code, line, rereading, needsPane) in rows {
            let (fake, c, clock) = setup()
            fake.nextTextOutcome(.refused(refusal))
            _ = try await c.call(.reply(itemId: poll, body: reply("Both.")))
            advance(fake, clock, 3)
            let after = try #require(try await latest(c, poll))
            #expect(after.state == .refused && after.stream == .blocking, "\(refusal)")
            #expect(after.reason?.code == "refused" && after.reason?.text == "Changed or answered in the pane; nothing sent")
            #expect(after.answer?.receipt == Receipt(state: .refused, code: code, text: line, at: WireTime(date: clock.now)),
                    "\(refusal)")
            #expect(after.marks.rereading == rereading && after.marks.needsPane == needsPane, "\(refusal)")
            #expect(after.escapes.reply?.via == .routerText, "a refused item in its run keeps its escapes")
        }
        for (key, line, reason) in [("2", "Already answered in the pane (2).", "Answered in the pane: 2"),
                                    (nil, "Already answered in the pane", "Answered in the pane")] as [(String?, String, String)] {
            let (fake, c, clock) = setup()
            fake.nextTextOutcome(.refused(.claimed(key: key)))
            _ = try await c.call(.reply(itemId: poll, body: reply("Both.")))
            advance(fake, clock, 3)
            let after = try #require(try await latest(c, poll))
            #expect(after.state == .resolvedElsewhere && after.stream == nil)
            #expect(after.reason?.code == "answered_in_pane" && after.reason?.text == reason)
            #expect(after.answer?.receipt.state == .refused && after.answer?.receipt.code == "claimed")
            #expect(after.answer?.receipt.text == line)
        }
        let (fake, c, clock) = setup()
        fake.nextTextOutcome(.unconfirmed)
        _ = try await c.call(.reply(itemId: poll, body: reply("Both.")))
        advance(fake, clock, 3)
        let uncertain = try #require(try await latest(c, poll))
        #expect(uncertain.state == .uncertain && uncertain.stream == .blocking)
        #expect(uncertain.reason?.code == "uncertain" && uncertain.reason?.text == "Uncertain: check the session")
        fake.nextTextOutcome(.draftMismatch)
        _ = try await c.call(.heldChat(itemId: permission, body: noThenChat()))
        advance(fake, clock, 3)
        #expect(try await latest(c, permission)?.reason == nil, "a draft that did not verify is open again, with no reason")
    }

    /// Lines 21 and 33: a recorded held Chat whose chat is Positron's has both its messages withheld in their events,
    /// though the item is not; and John's text of a held write on a Positron item is on no stored or pushed form, and on
    /// the calls that return the text set.
    @Test func lines21and33_positronWordsAreWithheldAndServedByTheTextCalls() async throws {
        let (fake, c, clock) = setup()
        _ = try emit(fake, "chat-dialogs") { $0.replacingOccurrences(of: #""positron": false"#, with: #""positron": true"#) }
        let body = noThenChat()
        _ = try await c.call(.heldChat(itemId: permission, body: body))
        let head = try await sync(c).head
        advance(fake, clock, 3)
        let pushed: [ChatMessage] = try await events(c, after: head).compactMap {
            if case .message(let message) = $0.payload { message } else { nil }
        }
        #expect(pushed.count == 2 && pushed.allSatisfy { $0.withheld && $0.text == nil })
        let served = try await messages(c, dialogChat, after: head)
        #expect(served.map(\.text) == ["Do you want to proceed?\n\npytest -q gateway/tests", body.text])
        #expect(served.allSatisfy { !$0.withheld })

        let shown = try #require(Fixtures.manifestItems("dialog-basic").first { $0.id == positron }).withText(from: "positron-text")
        _ = try await c.call(.reply(itemId: positron, body: reply("Retry it once.", digest: shown.displayDigest)))
        #expect(try await latest(c, positron)?.answer?.text == nil)
        #expect(try await c.call(.item(id: positron)).item.answer?.text == "Retry it once.")
        #expect(try await c.call(.items(ids: [positron])).items.first?.value?.answer?.text == "Retry it once.")
    }

    /// Lines 22 to 24: on `recorded` the chat opens on the question, at its time, asking nothing and offering no chip, its
    /// turn the agent's while the session's next turn is awaited and its run its blocking's; that turn joins the chat as
    /// the agent's message, or adds none when the session said nothing more, and the turn is John's again.
    @Test func lines22to24_aRecordedChatOpensOnTheQuestionAndTakesTheNextTurn() async throws {
        for said in ["Then I will write both.", nil] as [String?] {
            let (fake, c, clock) = setup()
            let before = try #require(try await latest(c, proseChat))
            #expect(before.ask != nil)
            _ = try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest)))
            let head = try await sync(c).head
            advance(fake, clock, 3)
            let opened = try #require(try await latest(c, proseChat))
            #expect(opened.since == WireTime(date: clock.now) && opened.ask == nil && opened.chat?.quickReplies == [])
            #expect(opened.chat?.turn == .agent && opened.state == .open && opened.stream == .rest)
            #expect(opened.chat?.lastAgentAt == WireTime(date: clock.now))
            #expect(DisplayDigest.compute(for: opened) == opened.displayDigest && opened.displayDigest != before.displayDigest)
            #expect(try await messages(c, proseChat, after: head).map(\.text) == ["Write the migration for file (2) only, or both?"])
            clock.advance(20)
            fake.sessionReplies(pollSession, text: said, ask: said == nil ? nil : "Shall I start?", quickReplies: ["Yes", "No"])
            let after = try #require(try await latest(c, proseChat))
            #expect(after.chat?.turn == .john)
            let written = try await messages(c, proseChat, after: head)
            if let said {
                #expect(written.count == 2 && written.last?.from == .agent && written.last?.text == said)
                #expect(written.last?.format == .markdown && written.last?.ask == "Shall I start?")
                #expect(written.last?.at == WireTime(date: clock.now) && written.last?.messageId == "m-\(written.last?.seq ?? 0)")
                #expect(after.ask == "Shall I start?" && after.chat?.quickReplies == ["Yes", "No"])
                #expect(after.since == WireTime(date: clock.now) && DisplayDigest.compute(for: after) == after.displayDigest)
            } else {
                #expect(written.count == 1 && after.ask == nil && after.since == opened.since)
            }
        }
    }

    /// Line 24: the reply to a No, then chat that R8 typed turns John's message `replied`.
    @Test func line24_aTypedNoThenChatIsRepliedTo() async throws {
        let (fake, c, clock) = setup()
        let body = noThenChat()
        _ = try await c.call(.heldChat(itemId: permission, body: body))
        let head = try await sync(c).head
        advance(fake, clock, 3)
        #expect(try await latest(c, dialogChat)?.chat?.turn == .agent)
        clock.advance(5)
        fake.sessionReplies("c3d4e5f6-1794010000", text: "Understood: only the fast tests.")
        let written = try await messages(c, dialogChat, after: head)
        let john = try #require(written.first { $0.messageId == body.messageId })
        #expect(john.delivery?.state == .replied && john.delivery?.repliedAt == WireTime(date: clock.now))
        #expect(john.delivery?.line == nil && john.delivery?.sentAt != nil)
        #expect(written.last { $0.from == .agent }?.text == "Understood: only the fast tests.")
        #expect(try await latest(c, dialogChat)?.chat?.turn == .john)
    }

    /// Line 25: a No, then chat that R8 typed while the write kept no baseline is `held_no_reply` at once, the chat's turn
    /// John's.
    @Test func line25_aTypedNoThenChatWithNoBaselineIsHeldAtOnce() async throws {
        let (fake, c, clock) = setup()
        fake.nextTextOutcome(.recordedNoBaseline)
        let body = noThenChat()
        _ = try await c.call(.heldChat(itemId: permission, body: body))
        let head = try await sync(c).head
        advance(fake, clock, 3)
        #expect(try await deliveries(c, body.messageId, after: head) == [.heldNoReply])
        let john = try #require(try await messages(c, dialogChat, after: head).last)
        #expect(john.delivery?.line == "Held: no reply yet; check the session" && john.delivery?.sentAt == WireTime(date: clock.now))
        #expect(john.delivery?.resend == false)
        #expect(try await latest(c, dialogChat)?.chat?.turn == .john)
    }

    /// Line 26: a No, then chat that R8 did not type goes by the direct route and takes its outcome.
    @Test func line26_anUntypedNoThenChatTakesTheDirectRoutesOutcome() async throws {
        let rows: [(SendOutcome, DeliveryState, String, Bool, ChatTurn)] = [
            (.sent, .sent, sentLine, false, .agent),
            (.queued, .sent, "Queued; the session is working", false, .agent),
            (.notSentMenu, .heldUnsent, "Not sent: a menu or a draft is open in the session", true, .john),
            (.notSentWorking, .heldUnsent, "Not sent: the session is working", true, .john),
            (.sessionChanged, .heldUnsent, "Held: nothing sent", true, .john),
            (.uncertain, .heldUncertain, "Held: input may have landed; check the session", false, .john),
            (.sessionStopped, .sessionStopped, "Session stopped 14:20; your message was not sent", false, .john),
            (.refused, .refused, "Not sent", false, .john),
        ]
        for (outcome, state, line, resend, turn) in rows {
            let (fake, c, clock) = setup()
            fake.nextTextOutcome(.recordedNotTyped)
            fake.nextSendOutcome(outcome)
            let body = noThenChat()
            _ = try await c.call(.heldChat(itemId: permission, body: body))
            let head = try await sync(c).head
            advance(fake, clock, 3)
            #expect(try await deliveries(c, body.messageId, after: head) == [.sending, state], "\(outcome)")
            let john = try #require(try await messages(c, dialogChat, after: head).last)
            #expect(john.delivery?.line == line && john.delivery?.resend == resend, "\(outcome)")
            #expect(try await latest(c, dialogChat)?.chat?.turn == turn, "\(outcome)")
            #expect(try await latest(c, permission)?.state == .answered)
        }
    }

    // MARK: Messages after their hold (lines 29, 30, 32, 36, 38)

    /// Lines 29 and 30: a message on the direct route ends `sent`, the chat's turn the agent's, and `replied` once the
    /// session's next turn joins the chat, or as the session's state leaves it, `Not sent` with Send again; a message on
    /// the discussion route is `saved`.
    @Test func lines29and30_aDirectRouteMessageIsSentThenReplied() async throws {
        let (fake, c, clock) = setup()
        let body = message("Append speed, then.")
        _ = try await c.call(.postMessage(chatId: proseChat, body: body))
        let head = try await sync(c).head
        advance(fake, clock, 3)
        #expect(try await deliveries(c, body.messageId, after: head) == [.sending, .sent])
        let sent = try #require(try await messages(c, proseChat).first { $0.messageId == body.messageId })
        #expect(sent.delivery?.line == sentLine && sent.delivery?.sentAt == WireTime(date: clock.now))
        #expect(sent.delivery?.savedAt == nil)
        #expect(try await latest(c, proseChat)?.chat?.turn == .agent)
        clock.advance(30)
        fake.sessionReplies(pollSession, text: "Day segments it is.")
        let replied = try #require(try await messages(c, proseChat).first { $0.messageId == body.messageId })
        #expect(replied.delivery?.state == .replied && replied.delivery?.repliedAt == WireTime(date: clock.now))
        #expect(replied.delivery?.line == nil)
        #expect(try await latest(c, proseChat)?.chat?.turn == .john)

        fake.nextSendOutcome(.notSentMenu)
        let refusedBody = message("And keep it greppable.")
        _ = try await c.call(.postMessage(chatId: proseChat, body: refusedBody))
        advance(fake, clock, 3)
        let unsent = try #require(try await messages(c, proseChat).first { $0.messageId == refusedBody.messageId })
        #expect(unsent.delivery?.state == .heldUnsent && unsent.delivery?.resend == true)
        #expect(unsent.delivery?.line == "Not sent: a menu or a draft is open in the session")
        #expect(try await latest(c, proseChat)?.chat?.turn == .john)
        let again = try await c.call(.resend(chatId: proseChat, messageId: refusedBody.messageId,
                                             body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000)))
        #expect(again.op == .resend, "Send again is reachable from a message the fake refused")

        let bound = message("Skip the slow ones.")
        _ = try await c.call(.postMessage(chatId: dialogChat, body: bound))
        advance(fake, clock, 3)
        let saved = try #require(try await messages(c, dialogChat).first { $0.messageId == bound.messageId })
        #expect(saved.delivery?.state == .saved && saved.delivery?.line == "Saved")
    }

    /// Line 32: John's message to a Positron chat is withheld in its events, and served with its text by the chat's
    /// messages.
    @Test func line32_aMessageToAPositronChatIsWithheld() async throws {
        let (fake, c, clock) = setup()
        _ = try emit(fake, "prose-chat") { $0.replacingOccurrences(of: #""positron": false"#, with: #""positron": true"#) }
        let body = message("Append speed, then.")
        let head = try await sync(c).head
        _ = try await c.call(.postMessage(chatId: proseChat, body: body))
        advance(fake, clock, 3)
        let pushed: [ChatMessage] = try await events(c, after: head).compactMap {
            if case .message(let message) = $0.payload { message } else { nil }
        }
        #expect(pushed.count == 3 && pushed.allSatisfy { $0.withheld && $0.text == nil })
        let served = try #require(try await messages(c, proseChat).first { $0.messageId == body.messageId })
        #expect(served.text == body.text && !served.withheld && served.delivery?.state == .sent)
    }

    /// Line 36: a message, or a Send again, already in its hold when a held Chat begins is sent nothing: its hold is
    /// dropped, it reads `refused`, `Not sent`, and a Send again's original offers Send again once more.
    @Test func line36_aMessageInItsHoldIsNotSentIntoAHeldChat() async throws {
        let (fake, c, clock) = setup()
        let body = message("Append speed, then.")
        let held = try await c.call(.postMessage(chatId: proseChat, body: body))
        let resendId = Ids.newUUID()
        let again = try await c.call(.resend(chatId: proseChat, messageId: unsent, body: ResendBody(resendId: resendId, holdMs: 3000)))
        _ = try await c.call(.heldChat(itemId: poll, body: HeldChatBody(
            messageId: Ids.newUUID(), displayDigest: pollDigest, text: nil, asCommand: false, holdMs: 9000)))
        let head = try await sync(c).head
        advance(fake, clock, 3)
        let written = try await messages(c, proseChat)
        for id in [body.messageId, resendId] {
            let message = try #require(written.first { $0.messageId == id })
            #expect(message.delivery?.state == .refused && message.delivery?.line == "Not sent" && message.delivery?.resend == false)
            #expect(try await deliveries(c, id, after: head) == [.refused], "never `sending`")
        }
        #expect(written.first { $0.messageId == unsent }?.delivery?.resend == true)
        let holds: [Hold] = try await events(c, after: head).compactMap { if case .hold(let hold) = $0.payload { hold } else { nil } }
        for id in [held.holdId, again.holdId] {
            let dropped = try #require(holds.last { $0.holdId == id })
            #expect(dropped.state == .dropped && dropped.reason?.code == "not_sent" && dropped.reason?.text == "Not sent")
        }
        // Once the Chat is over, the original goes again.
        advance(fake, clock, 6)
        #expect(try await c.call(.resend(chatId: proseChat, messageId: unsent,
                                         body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000))).op == .resend)
    }

    /// Line 38: Send again ends as any direct-route send: by the session's state, and `replied` once its reply joins.
    @Test func line38_sendAgainEndsAsADirectRouteSend() async throws {
        let (fake, c, clock) = setup()
        fake.nextSendOutcome(.uncertain)
        let first = Ids.newUUID()
        _ = try await c.call(.resend(chatId: proseChat, messageId: unsent, body: ResendBody(resendId: first, holdMs: 3000)))
        advance(fake, clock, 3)
        let uncertain = try #require(try await messages(c, proseChat).first { $0.messageId == first })
        #expect(uncertain.delivery?.state == .heldUncertain)
        #expect(try await messages(c, proseChat).first { $0.messageId == unsent }?.delivery?.resend == false)

        let (other, d, _) = setup()
        let second = Ids.newUUID()
        _ = try await d.call(.resend(chatId: proseChat, messageId: unsent, body: ResendBody(resendId: second, holdMs: 3000)))
        advance(other, clock, 3)
        #expect(try await messages(d, proseChat).first { $0.messageId == second }?.delivery?.state == .sent)
        other.sessionReplies(pollSession, text: "Greppable it stays.")
        #expect(try await messages(d, proseChat).first { $0.messageId == second }?.delivery?.state == .replied)
    }

    // MARK: Chats and items that change after they are made (lines 39 to 41, 44)

    let off = Escape(enabled: false, via: nil, reason: "Needs the pane for now")

    /// Line 39: a chat made with no text path, while the catalog lacked its session, takes the direct route once the
    /// catalog lists it: its route, the asker of the catalog's row, `escapes.chat` enabled and no needs-pane mark, in an
    /// `item` event; and it then takes John's message.
    @Test func line39_aPaneChatTakesTheDirectRouteOnceItsSessionIsListed() async throws {
        let (fake, c, _) = setup()
        let session = "9f8e7d6c-1794030000", chatId = "chat:9f8e7d6c-1794030000"
        try emit(fake, "prose-chat") {
            $0.replacingOccurrences(of: pollSession, with: session)
                .replacingOccurrences(of: #""route": "conductor""#, with: #""route": "pane""#)
                .replacingOccurrences(of: #""chat": {"enabled": true, "via": "conductor", "reason": null}"#,
                                      with: #""chat": {"enabled": false, "via": null, "reason": "Needs the pane for now"}"#)
                .replacingOccurrences(of: #""needs_pane": null"#, with: #""needs_pane": "Answer in the pane""#)
                .replacingOccurrences(of: #""tool": "claude""#, with: #""tool": null"#)
        }
        let before = try #require(try await latest(c, chatId))
        #expect(before.chat?.route == .pane && before.escapes.chat == off && before.marks.needsPane == "Answer in the pane")
        let unsendable = await refused { try await c.call(.postMessage(chatId: chatId, body: message("Go on."))) }
        #expect(summary(unsendable) == "422 needs_pane Answer in the pane.")
        fake.catalogLists(session: session, title: "ares-scratch", tool: "codex", host: "andoria-08")
        let after = try #require(try await latest(c, chatId))
        #expect(after.rev == before.rev + 1 && after.chat?.route == .conductor && after.chat?.binding == nil)
        #expect(after.asker.title == "ares-scratch" && after.asker.tool == "codex" && after.asker.host == "andoria-08")
        #expect(after.escapes.chat == Escape(enabled: true, via: .conductor, reason: nil) && after.marks.needsPane == nil)
        #expect(after.state == before.state && DisplayDigest.compute(for: after) == after.displayDigest)
        #expect(try await c.call(.postMessage(chatId: chatId, body: message("Go on."))).op == .message)
    }

    /// Line 39: a stored chat's `positron` follows its session's row in either direction, the chat withheld while it is
    /// Positron's; and the chat of a steward's own session that lacked its steward's name takes it, with its topic, at the
    /// engine's next tick.
    @Test func line39_aChatFollowsItsSessionsPositronFlagAndItsSteward() async throws {
        let (fake, c, clock) = setup()
        fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: true)
        let turned = try #require(try await latest(c, proseChat))
        #expect(turned.positron && turned.withheld && turned.asker.title == nil && turned.ask == nil)
        #expect(turned.native.location == nil && turned.chat?.route == .conductor)
        fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: false)
        let back = try #require(try await latest(c, proseChat))
        #expect(!back.positron && !back.withheld && back.asker.title == "ares-pipeline" && back.rev == turned.rev + 1)
        #expect(back.ask == "Which constraints matter to you for the archive format: size, append speed, or ease of reading by hand?")
        let head = try await sync(c).head
        fake.catalogLists(session: pollSession, title: "ares-pipeline", positron: false)
        #expect(try await sync(c).head == head, "a row that moves nothing writes nothing")

        let stewardChat = "chat:\(stewardSession)"
        try emit(fake, "prose-chat", seq: head + 1) {
            $0.replacingOccurrences(of: pollSession, with: stewardSession)
                .replacingOccurrences(of: #""title": "ares-pipeline""#, with: #""title": "nix-steward""#)
        }
        #expect(try await latest(c, stewardChat)?.asker.steward == nil)
        advance(fake, clock, 1)
        let named = try #require(try await latest(c, stewardChat))
        #expect(named.asker.steward == "nix-steward" && named.asker.conductor == "nix-steward" && named.asker.topic == "nix-config")
    }

    /// Line 40: a prose question asked again in the same words joins the chat as a message of its own, at its own time,
    /// and brings the chat back.
    @Test func line40_aProseQuestionAskedAgainJoinsTheChatAgain() async throws {
        let (fake, c, clock) = setup()
        let ask = "Shall I also migrate the 2025 archive now?", detail = "⏺ Done. \(ask)"
        let head = try await sync(c).head
        fake.proseQuestion(session: pollSession, detail: detail, ask: ask, quickReplies: ["Yes", "No"])
        _ = try await c.call(.done(chatId: proseChat, body: HoldBody(holdMs: 3000)))
        advance(fake, clock, 3)
        #expect(try await latest(c, proseChat)?.state == .doneForNow)
        clock.advance(60)
        fake.proseQuestion(session: pollSession, detail: detail, ask: ask, quickReplies: ["Yes", "No"])
        let asked = try await messages(c, proseChat, after: head).filter { $0.from == .agent }
        #expect(asked.count == 2 && asked.allSatisfy { $0.text == detail && $0.ask == ask && $0.format == .pane })
        #expect(asked[0].messageId != asked[1].messageId && asked[1].at == WireTime(date: clock.now) && asked[0].at < asked[1].at)
        let chat = try #require(try await latest(c, proseChat))
        #expect(chat.state == .open && chat.stream == .rest && chat.reason == nil && chat.chat?.turn == .john)
        #expect(chat.ask == ask && chat.chat?.quickReplies == ["Yes", "No"] && chat.since == WireTime(date: clock.now))
        #expect(DisplayDigest.compute(for: chat) == chat.displayDigest)
    }

    /// Line 41: an item back in its run after a close has its Reply and its Chat present and disabled, with `Needs the pane
    /// for now`, until the engine's next tick shapes it again; a permission dialog's Reply stays null.
    @Test func line41_anItemBackInItsRunHasItsEscapesDisabledUntilTheNextTick() async throws {
        let (fake, c, clock) = setup()
        for id in [poll, permission] {
            let before = try #require(try await latest(c, id)).escapes
            _ = try await c.call(.read(itemId: id, body: ReadBody(read: true, reason: "read", holdMs: 3000)))
            advance(fake, clock, 3)
            _ = try await c.call(.read(itemId: id, body: ReadBody(read: false, reason: nil, holdMs: 3000)))
            advance(fake, clock, 3)
            let unread = try #require(try await latest(c, id))
            #expect(unread.state == .open && unread.stream == .blocking)
            #expect(unread.escapes.reply == (id == poll ? off : nil) && unread.escapes.chat == off, "\(id)")
            #expect(EscapeAction.reply(for: unread) == .none && EscapeAction.chat(for: unread) == .none)
            advance(fake, clock, 1)
            let shaped = try #require(try await latest(c, id))
            #expect(shaped.escapes == before && shaped.rev == unread.rev + 1 && shaped.state == .open, "\(id)")
            let head = try await sync(c).head
            advance(fake, clock, 1)
            #expect(try await sync(c).head == head, "shaped once")
        }
    }

    /// John's decision of 2026-11-14, as hera does it since e974c05 (C3.4, C2.2; `_resend`, `_resend_route`): Send again
    /// goes by the route that held its original. A discussion's turn held before its send, the message whose `binding`
    /// names its discussion, is sent again as a new turn of that same discussion, never by the direct route: the new
    /// message carries the original's binding and ends as a discussion's message does, `saved`, and the direct
    /// route's `resend_needs_pane` does not apply to it, a session the catalog no longer lists among them. A message
    /// the direct route held, which binds none, goes by the direct route as before, and is refused for such a session.
    @Test func sendAgainGoesByTheRouteThatHeldItsOriginal() async throws {
        let discussion = "chat:48d63b54-1793914207", session = "48d63b54-1793914207", binding = "9a8b7c6d5e4f3a2b1c0d9e8f"
        let turn = "7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a"
        /// A fake over `stream-basic`, whose discussion chat holds John's turn `turn`, held before its send.
        func held() async throws -> (FakeGateway, GatewayClient, TestClock) {
            let clock = TestClock(); let fake = FakeGateway(fixture: "stream-basic", now: { clock.now })
            let c = GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now })
            let head = try await sync(c).head
            fake.emit(#"""
                {"seq": \#(head + 1), "at": "2026-11-07T22:20:00.000Z", "type": "message", "data": {"chat_id": "\#(discussion)",
                 "message_id": "\#(turn)", "seq": \#(head + 1), "rev": 1, "from": "john", "via": "app",
                 "device_id": "7c1e2b9a40d3", "at": "2026-11-07T22:20:00.000Z", "text": "Use the second index.",
                 "format": "plain", "ask": null, "binding": "\#(binding)", "divider": null, "after_other_input": false,
                 "withheld": false,
                 "delivery": {"state": "held_unsent", "wait": null, "line": "Held: nothing sent", "hold_id": null,
                              "due_at": null, "saved_at": null, "sent_at": null, "replied_at": null, "resend": true}}}
                """#)
            return (fake, c, clock)
        }
        do {
            let (fake, c, clock) = try await held()
            // The direct route's next send would end held: a discussion's Send again never takes it.
            fake.nextSendOutcome(.notSentWorking)
            let body = ResendBody(resendId: Ids.newUUID(), holdMs: 3000)
            let accepted = try await c.call(.resend(chatId: discussion, messageId: turn, body: body))
            #expect(accepted.op == .resend && accepted.target == discussion && accepted.messageId == body.resendId)
            let written = try await messages(c, discussion)
            let new = try #require(written.first { $0.messageId == body.resendId })
            #expect(new.text == "Use the second index." && new.delivery?.state == .inHold && new.binding == binding)
            #expect(written.first { $0.messageId == turn }?.delivery?.resend == false)
            advance(fake, clock, 3)
            let sent = try #require(try await messages(c, discussion).first { $0.messageId == body.resendId })
            #expect(sent.delivery?.state == .saved && sent.delivery?.line == "Saved" && sent.delivery?.resend == false)
            #expect(sent.binding == binding)
            // The outcome set for the direct route is still unspent: its next send takes it.
            let again = await refused {
                try await c.call(.resend(chatId: discussion, messageId: turn, body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000)))
            }
            #expect(summary(again) == "409 resend_unavailable Nothing to send again.")
        }
        do {
            // A session the catalog no longer lists: the direct route's refusal is not a discussion's.
            let (fake, c, _) = try await held()
            fake.catalogDrops(session: session)
            let accepted = try await c.call(.resend(
                chatId: discussion, messageId: turn, body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000)))
            #expect(accepted.op == .resend)
        }
        do {
            // The direct route's own: by the direct route, and refused for a session no longer listed.
            let (fake, c, clock) = setup()
            fake.nextSendOutcome(.notSentWorking)
            let body = ResendBody(resendId: Ids.newUUID(), holdMs: 3000)
            _ = try await c.call(.resend(chatId: proseChat, messageId: unsent, body: body))
            #expect(try await messages(c, proseChat).first { $0.messageId == body.resendId }?.binding == nil)
            advance(fake, clock, 3)
            let sent = try await messages(c, proseChat).first { $0.messageId == body.resendId }
            #expect(sent?.delivery?.state == .heldUnsent && sent?.delivery?.line == "Not sent: the session is working")
            let (other, d, _) = setup()
            other.catalogDrops(session: pollSession)
            let unlisted = await refused {
                try await d.call(.resend(chatId: proseChat, messageId: unsent, body: ResendBody(resendId: Ids.newUUID(), holdMs: 3000)))
            }
            #expect(summary(unlisted) == "422 resend_needs_pane Not sent: the session is no longer listed.")
        }
    }

    /// Line 44: a stored `page:` item of a prose question serves its Chat present and disabled, with `via` null.
    @Test func line44_aProsePagesChatIsDisabledWithNoVia() throws {
        let page = try #require(Fixtures.streamBasicItems().first { $0.id == "page:fedcba9876543210fedcba9876543210" })
        #expect(page.escapes.chat == off && page.escapes.reply == nil)
        #expect(EscapeAction.chat(for: page) == .none && DisplayDigest.compute(for: page) == page.displayDigest)
    }
}
