import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct PassTests {
    let items = Dictionary(uniqueKeysWithValues: Fixtures.streamBasicItems().map { ($0.id, $0) })
    let order = ["qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "stq:ingest-steward:ingest-2",
                 "stq:nix-steward:nix-4", "qna:c1c2c3c4c5c6", "page:0123456789abcdef0123456789abcdef", "chat:48d63b54-1793914207",
                 "page:fedcba9876543210fedcba9876543210", "page:00112233445566778899aabbccddeeff"]

    @Test func nextFollowsTheOrder() {
        var pass = Pass()
        #expect(Advance.next(order: order, items: items, pass: pass, unreachable: ["clio"], excluded: []) == "qna:2b3b5c56de32")
        pass.skip("qna:2b3b5c56de32")
        #expect(Advance.next(order: order, items: items, pass: pass, unreachable: ["clio"], excluded: ["qna:7d0e4b1c9a2f"]) == "qna:4a5b6c7d8e9f")
        #expect(Advance.previous(of: "qna:4a5b6c7d8e9f", order: order) == "qna:7d0e4b1c9a2f")
        #expect(Advance.position(of: "qna:4a5b6c7d8e9f", order: order, total: 11) == "3 of 11")
    }
    @Test func nextPassesOverChatsTheAgentHolds() {
        var items = self.items; items["chat:48d63b54-1793914207"]?.chat?.turn = .agent
        var pass = Pass(); for id in order.prefix(8) { pass.skip(id) }
        #expect(Advance.next(order: order, items: items, pass: pass, unreachable: ["clio"], excluded: []) == "page:fedcba9876543210fedcba9876543210")
    }
    @Test func endLines() {
        var items = self.items; items["chat:48d63b54-1793914207"]?.chat?.turn = .agent
        var pass = Pass(); pass.skip("qna:2b3b5c56de32"); pass.skip("qna:4a5b6c7d8e9f")
        let left = ["qna:2b3b5c56de32", "qna:4a5b6c7d8e9f", "chat:48d63b54-1793914207", "qna:c1c2c3c4c5c6", "page:00112233445566778899aabbccddeeff"]
        let tz = TimeZone(identifier: "America/Los_Angeles")!
        #expect(Advance.endLine(order: left, items: items, pass: pass, unreachable: ["clio": 2], stillWaiting: 1, syncedAt: Date(timeIntervalSince1970: 1_794_090_005), timeZone: tz)
                == "End of stream · 1 chat waiting on an agent · 2 on clio · 2 skipped · 1 marked read, still waiting")
        #expect(Advance.endLine(order: [], items: items, pass: Pass(), unreachable: [:], stillWaiting: 0, syncedAt: Date(timeIntervalSince1970: 1_794_090_005), timeZone: tz)
                == "Stream clear · synced 14:20:05")
    }
}
