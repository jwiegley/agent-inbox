import Foundation
import Testing
@testable import AgentInboxCore

@Suite struct WirePrimitivesTests {
    @Test func wireTimeRoundTrips() throws {
        let t = try #require(WireTime(string: "2026-11-07T22:20:05.123Z"))
        #expect(t.millis == 1_794_090_005_123)
        #expect(t.string == "2026-11-07T22:20:05.123Z")
        #expect(WireTime(date: Date(timeIntervalSince1970: 1_794_090_005.1234)).millis == 1_794_090_005_123)
        let json = try JSONEncoder().encode([t])
        #expect(String(decoding: json, as: UTF8.self) == #"["2026-11-07T22:20:05.123Z"]"#)
    }

    @Test func wireTimeRejectsOtherForms() {
        for s in ["2026-11-07T22:20:05Z", "2026-11-07T22:20:05.12Z", "2026-11-07T22:20:05.123+00:00", "2026-11-07 22:20:05.123Z"] {
            #expect(WireTime(string: s) == nil, "\(s)")
        }
    }

    @Test func uuidsAreLowercaseV4() {
        let u = Ids.newUUID()
        #expect(Ids.isUUID(u) && u == u.lowercased())
        #expect(!Ids.isUUID("0F8E5A52-3C1D-4B8E-9A77-5D2C8E1F6B10"))
        #expect(Ids.isUUID("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"))
    }

    @Test func itemIdsAndShortIds() {
        let valid = ["qna:2b3b5c56de32", "chat:48d63b54-1793914207", "stq:nix-steward:nix-4",
                     "page:4f1c0e9b8a7d6c5b4a3928170f6e5d4c", "menu:48d63b54-1793914207", "pipe:scanner-silent:1",
                     "ask:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"]
        for id in valid { #expect(Ids.isItemId(id), "\(id)") }
        for id in ["qna:2B3B5C56DE32", "pipe:scanner-silent:0", "stq:nix:nix-4", "page:4f1c"] { #expect(!Ids.isItemId(id), "\(id)") }
        #expect(Ids.shortId("qna:2b3b5c56de32") == "q-2b3b5c")
        #expect(Ids.shortId("stq:nix-steward:nix-4") == "nix-4")
        #expect(Ids.shortId("page:4f1c0e9b8a7d6c5b4a3928170f6e5d4c") == "p-4f1c0e")
        #expect(Ids.shortId("chat:48d63b54-1793914207") == "c-48d63b")
        #expect(Ids.shortId("menu:48d63b54-1793914207") == "m-48d63b")
        #expect(Ids.shortId("pipe:scanner-silent:3") == "scanner-silent")
        #expect(Ids.shortId("ask:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10") == "a-0f8e5a")
    }

    @Test func openEnumsKeepUnknownValues() throws {
        let kind = try JSONDecoder().decode([ItemKind].self, from: Data(#"["survey","poll"]"#.utf8))
        #expect(kind[0].rawValue == "survey" && !kind[0].isKnown)
        #expect(kind[1] == .poll && kind[1].isKnown)
        #expect(ItemSource.goalDraft.rawValue == "goal-draft" && ItemState.awaitingConfirmation.rawValue == "awaiting_confirmation")
    }

    @Test func clockLines() {
        let tz = TimeZone(identifier: "America/Los_Angeles")!
        let d = Date(timeIntervalSince1970: 1_794_090_005)   // 22:20:05Z, 14:20:05 PST
        #expect(Lines.hm(d, tz) == "14:20" && Lines.hms(d, tz) == "14:20:05")
        #expect(Lines.offline(lastSynced: nil) == "Offline")
        #expect(Lines.notSentReview(2) == "Not sent (2) · Review")
        #expect(Lines.confirmOnHera("239 620") == "Confirm on hera: 239 620")
    }
}
