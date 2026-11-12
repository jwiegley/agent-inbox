import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct PositronTests {
    func positron(_ n: Int, withheld: Bool = true) throws -> Item {
        // Ruling on Task 26's fixture lookups (Task 30b): `try #require` fails one test, where `!` stopped the whole run.
        var i = try #require(Fixtures.streamBasicItems().first { $0.id == "qna:7d0e4b1c9a2f" })
        i.id = "qna:" + String(format: "%012x", n); i.withheld = withheld; if !withheld { i.ask = "Retry the shard on gpu-7?" }
        return i
    }
    @Test func keepsOnlyFetchedPositronCopies() async throws {
        let cache = PositronTextCache()
        let poll = Fixtures.streamBasicItems()[0]
        // Ruling on Task 26's replies after the purge (Task 30b): a fetch's copies carry the cache's epoch from when it began.
        try await cache.store([positron(1, withheld: false), positron(2), poll], epoch: cache.epoch)
        #expect(await cache.count == 1); #expect(await cache.item("qna:000000000001")?.ask == "Retry the shard on gpu-7?")
        await cache.purge(); #expect(await cache.count == 0)
    }
    @Test func fetchesVisibleRowsInPacedBatches() throws {
        var f = VisibleFetch(); let t = Date(timeIntervalSince1970: 1_794_090_005)
        let visible = try (1...60).map { try positron($0) } + [Fixtures.streamBasicItems()[0]]
        #expect(f.due(visible: visible, loaded: [], now: t)?.count == 50)
        #expect(f.due(visible: visible, loaded: [], now: t + 0.5) == nil)
        // M9: the pace is 2 s (this was a second on).
        #expect(f.due(visible: visible, loaded: Set(visible.prefix(50).map(\.id)), now: t + 1) == nil)
        #expect(f.due(visible: visible, loaded: Set(visible.prefix(50).map(\.id)), now: t + 2)?.count == 10)
    }
    @Test func aNewerSnapshotWinsOverAnOldCopy() throws {
        var stored = try positron(1); stored.rev = 2
        var cached = try positron(1, withheld: false); cached.rev = 1
        #expect(PositronMerge.display(stored, cached: cached).withheld)
        cached.rev = 2; #expect(!PositronMerge.display(stored, cached: cached).withheld)
    }
}
