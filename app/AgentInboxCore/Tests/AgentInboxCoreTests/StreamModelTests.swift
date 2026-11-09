import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@MainActor @Suite struct StreamModelTests {
    let now = Date(timeIntervalSince1970: 1_794_090_005)
    func model(_ local: LocalState = LocalState(sending: [], queued: [], notSent: [:], opened: [])) -> StreamModel {
        let m = StreamModel(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        m.update(items: Fixtures.streamBasicItems(), counts: Fixtures.streamBasicCounts, health: Fixtures.streamBasicHealth, local: local)
        return m
    }
    func ids(_ rows: [StreamRow]) -> [String] {
        rows.map { switch $0 { case .item(let i): i.id; case .unreachable(let h, _, let items): "\(h):\(items.map(\.id))"; case .notSent(_, let n): "notSent:\(n)" } }
    }

    @Test func twoRunsOldestFirstUnreachableLast() {
        let m = model()
        #expect(ids(m.blocking) == ["qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b",
                                    "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4", #"clio:["qna:c1c2c3c4c5c6"]"#])
        #expect(ids(m.rest) == ["page:0123456789abcdef0123456789abcdef", "chat:48d63b54-1793914207",
                                "page:fedcba9876543210fedcba9876543210", #"clio:["page:00112233445566778899aabbccddeeff"]"#])
        #expect(m.title == "Inbox 11 · 2 on clio" && m.blockingHeader == "BLOCKING 7" && m.restHeader == "THE REST 4")
    }
    @Test func localMarks() {
        let m = model(LocalState(sending: ["qna:2b3b5c56de32"], queued: ["qna:4a5b6c7d8e9f"], notSent: [.blocking: 2], opened: []))
        #expect(ids(m.blocking).first == "notSent:2" && !m.orderedIDs.contains("qna:2b3b5c56de32") && m.orderedIDs.contains("qna:4a5b6c7d8e9f"))
    }
    @Test func filtersNeverHideSilently() {
        let m = model()
        m.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        #expect(m.orderedIDs == ["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"])
        #expect(m.filterBar == "Filtered: andoria-08 · 9 hidden (5 blocking) · Clear" && m.title == "Inbox 11 · 2 on clio")
        m.touched(at: now); m.expireFilter(now: now + 599); #expect(m.filter != nil)
        m.expireFilter(now: now + 600); #expect(m.filter == nil)
    }
    @Test func holdingKeepsWhatJohnSees() throws {
        let m = model(); m.setHolding(true)
        var items = Fixtures.streamBasicItems()
        items[0].rev = 2; items[0].ask = "Changed?"
        var arrival = items[0]; arrival.id = "qna:0a0a0a0a0a0a"; arrival.tag = "0a0a0a0a0a0a0a0a"
        m.update(items: items + [arrival], counts: Fixtures.streamBasicCounts, health: Fixtures.streamBasicHealth,
                 local: LocalState(sending: [], queued: [], notSent: [:], opened: []))
        // Ruling on Task 16's I1 (Task 20b): only the arrival is held; the change shows at once, and orderedIDs is the true order.
        // Ruling on the brief tests' hygiene (Task 25b): the first row through #require, so a model that shows nothing fails
        // here instead of trapping on an index.
        guard case .item(let shown) = try #require(m.blocking.first) else { Issue.record("row"); return }
        #expect(shown.rev == 2 && m.pill == "1 new blocking ↑" && !m.displayedIDs.contains("qna:0a0a0a0a0a0a") && m.orderedIDs.contains("qna:0a0a0a0a0a0a"))
        m.releaseHeld()
        guard case .item(let now) = try #require(m.blocking.first) else { Issue.record("row"); return }
        #expect(now.rev == 2 && m.pill == nil && m.displayedIDs.contains("qna:0a0a0a0a0a0a"))
    }
}
