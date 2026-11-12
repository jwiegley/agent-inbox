import Foundation
import Testing
@testable import AgentInboxCore

/// What `WirePrimitivesTests` leaves untested: the contracts' exact lists, strict parsing and decoding, and the edges of the
/// calendar. Expected times were computed with Python's `datetime`, and the lists are typed from the contracts' tables.
@Suite struct WirePrimitivesContractTests {
    @Test func wireTimeDecodingRefusesWhatParsingRefuses() {
        let refused = [
            "2026-11-07T22:20:05Z", "2026-11-07T22:20:05.123+00:00", "2026-11-07t22:20:05.123Z", "2026-11-07T22:20:05.123z", "",
            "2026-11-0:T22:20:05.123Z", "2026-11-/7T22:20:05.123Z", "202a-11-07T22:20:05.123Z",   // not digits: `:` and `/` flank 0 to 9
            "2026-02-30T00:00:00.000Z", "2026-11-07T24:00:00.000Z", "2026-11-07T22:60:05.000Z", "2026-11-07T22:20:60.000Z",   // not moments
        ]
        for string in refused {
            let json = Data("[\"\(string)\"]".utf8)
            #expect(throws: DecodingError.self, "\(string)") { try JSONDecoder().decode([WireTime].self, from: json) }
        }
    }

    @Test func wireTimeIsExactAtTheEdges() {
        let edges: [(String, Int64)] = [
            ("1970-01-01T00:00:00.000Z", 0), ("1969-12-31T23:59:59.999Z", -1), ("1969-07-20T20:17:40.000Z", -14_182_940_000),
            ("1600-02-29T00:00:00.000Z", -11_670_998_400_000), ("1999-12-31T23:59:59.999Z", 946_684_799_999),
            ("2000-01-01T00:00:00.000Z", 946_684_800_000), ("2000-02-29T12:34:56.789Z", 951_827_696_789),
            ("2026-11-07T22:20:05.123Z", 1_794_090_005_123), ("2026-12-31T23:59:59.999Z", 1_798_761_599_999),
            ("2028-02-29T00:00:00.000Z", 1_835_395_200_000), ("2100-02-28T23:59:59.999Z", 4_107_542_399_999),
            ("2100-03-01T00:00:00.000Z", 4_107_542_400_000), ("9999-12-31T23:59:59.999Z", 253_402_300_799_999),
        ]
        for (string, millis) in edges {
            let time = WireTime(millis: millis)
            #expect(time.string == string, "\(millis)")
            #expect(WireTime(string: string) == time, "\(string)")
            #expect(WireTime(date: time.date) == time, "\(string)")   // a Date is a Double; no millisecond may drift
        }
        #expect(WireTime(string: "2100-02-29T00:00:00.000Z") == nil)   // 2100 is not a leap year
        #expect([WireTime(millis: 9), WireTime(millis: -9), WireTime(millis: 0)].sorted().map(\.millis) == [-9, 0, 9])
    }

    @Test func wireEnumsListExactlyTheContractsValues() {
        func check<T: WireEnum>(_ members: [T], _ wire: [String], sourceLocation: SourceLocation = #_sourceLocation) {
            #expect(members.map(\.rawValue) == wire, "\(T.self) members", sourceLocation: sourceLocation)
            #expect(T.knownValues == Set(wire), "\(T.self) knownValues", sourceLocation: sourceLocation)
        }
        check([ItemKind.poll, .yesno, .chat, .notice], ["poll", "yesno", "chat", "notice"])
        check([ItemSource.menu, .review, .goalDraft, .proseYesno, .permission, .steward, .discussion, .conductor, .page, .pipeline, .declared],
              ["menu", "review", "goal-draft", "prose-yesno", "permission", "steward", "discussion", "conductor", "page", "pipeline", "declared"])
        check([ItemState.open, .held, .sending, .answered, .awaitingConfirmation, .uncertain, .refused, .notApplied, .resolvedElsewhere,
               .answeredOnDiscord, .defaulted, .policy, .markedRead, .doneForNow, .cleared],
              ["open", "held", "sending", "answered", "awaiting_confirmation", "uncertain", "refused", "not_applied", "resolved_elsewhere",
               "answered_on_discord", "defaulted", "policy", "marked_read", "done_for_now", "cleared"])
        check([StreamRun.blocking, .rest], ["blocking", "rest"])
        check([RiskLevel.routine, .risky, .protected], ["routine", "risky", "protected"])
        check([ContextFormat.markdown, .pane, .plain], ["markdown", "pane", "plain"])
        check([EscapeVia.routerText, .discussion, .stewardCondition, .routerChat, .conductor, .noThenChat],
              ["router-text", "discussion", "steward-condition", "router-chat", "conductor", "no-then-chat"])
        check([ChatRoute.discussion, .conductor, .pane], ["discussion", "conductor", "pane"])
        check([ChatTurn.agent, .john], ["agent", "john"])
        check([AnswerBy.app, .ha, .discord, .pane, .policy, .stewardDefault, .worker, .unknown],
              ["app", "ha", "discord", "pane", "policy", "steward-default", "worker", "unknown"])
        check([ReceiptState.accepted, .held, .sending, .recorded, .awaitingConfirmation, .unconfirmed, .uncertain, .refused, .sent, .applied,
               .notApplied, .dropped, .cancelled],
              ["accepted", "held", "sending", "recorded", "awaiting_confirmation", "unconfirmed", "uncertain", "refused", "sent", "applied",
               "not_applied", "dropped", "cancelled"])
        check([EventType.item, .message, .hold, .roster], ["item", "message", "hold", "roster"])
        check([MessageFrom.agent, .john, .other], ["agent", "john", "other"])
        check([DeliveryState.inHold, .saved, .waiting, .notPickedUp, .sending, .sent, .replied, .heldUnsent, .heldUncertain, .heldNoReply,
               .sessionStopped, .refused, .cancelled],
              ["in_hold", "saved", "waiting", "not_picked_up", "sending", "sent", "replied", "held_unsent", "held_uncertain", "held_no_reply",
               "session_stopped", "refused", "cancelled"])
        check([HoldState.held, .applied, .cancelled, .dropped], ["held", "applied", "cancelled", "dropped"])
        check([HoldOp.answer, .reply, .chat, .more, .drop, .read, .unread, .readBatch, .message, .resend, .done, .digest, .undoDecision],
              ["answer", "reply", "chat", "more", "drop", "read", "unread", "read-batch", "message", "resend", "done", "digest", "undo-decision"])
        check([DeviceState.pending, .active, .revoked], ["pending", "active", "revoked"])
        #expect([AnswerPath.screen, .swipe, .keyboard].map(\.rawValue) == ["screen", "swipe", "keyboard"])
    }

    @Test func wireEnumsCodeAsPlainStrings() throws {
        struct Row: Codable, Equatable { var kind: ItemKind; var route: ChatRoute? }
        let json = try JSONEncoder().encode(Row(kind: .poll, route: nil))
        #expect(String(decoding: json, as: UTF8.self) == #"{"kind":"poll"}"#)
        let row = try JSONDecoder().decode(Row.self, from: Data(#"{"kind":"survey","route":"pane"}"#.utf8))
        #expect(row.kind.rawValue == "survey" && !row.kind.isKnown && row.route == .pane)
        #expect(try JSONDecoder().decode(AnswerPath.self, from: Data(#""swipe""#.utf8)) == .swipe)
        // `AnswerPath` is closed: the values the gateway reports for answers from elsewhere are not paths the app sends
        for other in ["text", "notification", "watch"] {
            #expect(throws: DecodingError.self, "\(other)") { try JSONDecoder().decode(AnswerPath.self, from: Data("\"\(other)\"".utf8)) }
        }
        let literal: ItemState = "done_for_now"
        #expect(literal == .doneForNow)
    }

    @Test func idPatternsAreStrict() {
        // What a `$`-anchored or character-wise match would let through.
        for id in ["qna:2b3b5c56de32\n", "qna:2b3b5c56de3a\u{0301}", " qna:2b3b5c56de32", "pipe:scanner-silent:1\n", "stq:nix-steward:nix-4\u{2028}"] {
            #expect(!Ids.isItemId(id), "\(id.debugDescription)")
        }
        for id in ["chat:48d63b54", "chat:48D63B54-1793914207", "menu:-1", "ask:0F8E5A52-3C1D-4B8E-9A77-5D2C8E1F6B10",
                   "ask:0f8e5a52-3c1d-1b8e-9a77-5d2c8e1f6b10", "pipe:Scanner:1", "pipe:scanner-silent:01", "stq:nix-steward:nix-0", ""] {
            #expect(!Ids.isItemId(id), "\(id.debugDescription)")
        }
        #expect(!Ids.isUUID("0f8e5a52-3c1d-4b8e-ca77-5d2c8e1f6b10") && !Ids.isUUID("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10\n"))
        #expect(Ids.isTag("0123456789abcdef") && !Ids.isTag("0123456789ABCDEF") && !Ids.isTag("0123456789abcde") && !Ids.isTag("0123456789abcdef\n"))
        #expect(Ids.isCommit(String(repeating: "a", count: 40)) && !Ids.isCommit(String(repeating: "a", count: 39)) && !Ids.isCommit(String(repeating: "A", count: 40)))
    }

    @Test func shortIdNeverLosesAnId() {
        #expect(Ids.shortId("qna:abc") == "q-abc")                     // fewer than six characters follow the colon
        #expect(Ids.shortId("pipe:host-clio:12") == "host-clio")
        for id in ["", "nonsense", "foo:0123456789abcdef", "stq:nix-steward", "pipe:scanner-silent"] {
            #expect(Ids.shortId(id) == id, "\(id.debugDescription)")   // no known shape: shown whole
        }
    }

    @Test func deviceLinesAreC117Verbatim() {
        #expect(Lines.offlineSends == "Offline: sends within 10 min of reconnecting")
        #expect(Lines.queued == "Queued: sends when hera answers")
        #expect(Lines.notSentSend == "Not sent · Send")
        #expect(Lines.offline(lastSynced: "14:02") == "Offline · last synced 14:02")
        #expect(Lines.live(secondsAgo: 4) == "Live · synced 4 s ago")
        #expect(Lines.streamClear(timeS: "14:32:05") == "Stream clear · synced 14:32:05")
        #expect(Lines.faceIDChanged == "Face ID changed: re-pair to approve or revoke devices")
        #expect(Lines.buildExpires(days: 4) == "This build expires in 4 days")
        #expect(Lines.pairingCodesDiffer == "Pairing failed: codes differ")
        #expect(Lines.newBlocking(3) == "3 new blocking ↑")
        let d = Date(timeIntervalSince1970: 1_794_090_005)   // 22:20:05Z
        #expect(Lines.hm(d, TimeZone(identifier: "Asia/Kolkata")!) == "03:50")   // the zone's half hour reaches the minutes
        #expect(Lines.hms(d, TimeZone(identifier: "UTC")!) == "22:20:05")
    }
}
