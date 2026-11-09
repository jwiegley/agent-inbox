import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct MeasureTests {
    @Test func timesWhatIsOnScreenOnly() throws {
        let clock = TestClock(); let log = TimingLog(store: try .inMemory(), now: { clock.now })
        let poll = Fixtures.streamBasicItems()[0]
        try log.opened(poll); clock.advance(4); try log.scrolled(poll.id, percent: 40); try log.scrolled(poll.id, percent: 25)
        try log.paused(); clock.advance(60); try log.resumed(); clock.advance(5.8)
        try log.closed(poll.id, outcome: "answered", key: "1", path: .screen)
        let r = try #require(try log.records(since: WireTime(millis: 0)).first)
        #expect(r.activeMs == 9_800 && r.maxScrollPercent == 40 && r.outcome == "answered" && r.key == "1")
        #expect(try log.todayAnswerDurationsMs(now: clock.now, timeZone: TimeZone(identifier: "America/Los_Angeles")!) == [9_800])
        let exported = try JSONSerialization.jsonObject(with: log.export()) as! [[String: Any]]
        #expect(Set(exported[0].keys) == ["item_id", "kind", "source", "risk", "opened_at", "active_ms", "max_scroll_percent", "outcome", "key", "path", "full_swipe", "corrected"])
    }
    @Test func fullSwipeRule() {
        func records(_ n: Int, corrected: Int) -> [TimingRecord] {
            (0..<n).map { TimingRecord(itemId: "qna:\(String(format: "%012x", $0))", kind: "poll", source: "menu", risk: "routine", openedAt: WireTime(millis: 0),
                                       activeMs: 0, maxScrollPercent: 0, outcome: "answered", key: "1", path: "swipe", fullSwipe: true, corrected: $0 < corrected) }
        }
        #expect(FullSwipeRule.enabled(.automatic, records: records(49, corrected: 5)))
        #expect(FullSwipeRule.enabled(.automatic, records: records(50, corrected: 1)))
        #expect(!FullSwipeRule.enabled(.automatic, records: records(50, corrected: 2)))
        #expect(!FullSwipeRule.enabled(.off, records: []) && FullSwipeRule.enabled(.on, records: records(50, corrected: 50)))
        #expect(Settings().holdSeconds == 3)
    }
}
