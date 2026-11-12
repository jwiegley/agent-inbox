import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

final class TestClock: @unchecked Sendable {
    var now = Date(timeIntervalSince1970: 1_794_090_005)
    func advance(_ seconds: TimeInterval) { now += seconds }
}

@Suite struct FakeGatewayTests {
    func setup() -> (FakeGateway, GatewayClient, TestClock) {
        let clock = TestClock(); let fake = FakeGateway(now: { clock.now })
        return (fake, GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now }), clock)
    }
    func sync(_ c: GatewayClient, after: Int = 0) async throws -> SyncResponse {
        try await c.call(.sync(after: after, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
    }
    func latest(_ r: SyncResponse, _ id: String) -> Item? {
        r.events.compactMap(\.value).compactMap { if case .item(let i) = $0.payload, i.id == id { i } else { nil } }.last
    }

    @Test func servesTheFixture() async throws {
        let (_, c, _) = setup(); let r = try await sync(c)
        // Twelve items and the chat's three messages (M46).
        #expect(r.events.count == 15 && r.head == 1012 && r.counts.badge == 6 && r.counts.unreachable == ["clio": 2])
        for e in r.events.compactMap(\.value) { if case .item(let i) = e.payload, !i.withheld { #expect(DisplayDigest.compute(for: i) == i.displayDigest, "\(i.id)") } }
        let page = try await c.call(.items(ids: ["qna:7d0e4b1c9a2f"]))
        let fetched = try #require(page.items.first?.value)
        #expect(!fetched.withheld && DisplayDigest.compute(for: fetched) == latest(r, "qna:7d0e4b1c9a2f")?.displayDigest)
    }
    @Test func answerHoldsThenRecords() async throws {
        let (fake, c, clock) = setup()
        let body = AnswerBody(answerId: Ids.newUUID(), choice: "1", condition: nil, displayDigest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
                              givenAt: WireTime(date: clock.now), holdMs: 3000, outbox: false, path: .screen)
        let h = try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: body))
        #expect(h.receipt?.state == .held && h.receipt?.text == "Answered 1 · ares-pipeline · Undo")
        #expect(latest(try await sync(c), "qna:2b3b5c56de32")?.stream == nil)
        clock.advance(3.1); fake.advance(to: clock.now)
        let after = latest(try await sync(c), "qna:2b3b5c56de32")
        #expect(after?.state == .answered && after?.answer?.receipt.text == "✓ Recorded")
    }
    @Test func undoInsideAndAfterTheHold() async throws {
        let (fake, c, clock) = setup()
        func answer() async throws -> HoldAccepted {
            try await c.call(.answer(itemId: "qna:2b3b5c56de32", body: AnswerBody(answerId: Ids.newUUID(), choice: "1", condition: nil,
                displayDigest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a", givenAt: WireTime(date: clock.now), holdMs: 3000, outbox: false, path: .screen)))
        }
        let first = try await answer()
        #expect(try await c.call(.cancelHold(id: first.holdId)).state == .cancelled)
        #expect(latest(try await sync(c), "qna:2b3b5c56de32")?.stream == .blocking)
        let second = try await answer(); clock.advance(4); fake.advance(to: clock.now)
        await #expect(throws: (any Error).self) { _ = try await c.call(.cancelHold(id: second.holdId)) }
    }
}
