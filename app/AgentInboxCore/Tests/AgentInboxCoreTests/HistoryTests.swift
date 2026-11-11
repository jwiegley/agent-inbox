import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct HistoryTests {
    let now = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    func left(_ code: String, hoursAgo: Double, decision: String? = nil) -> Item {
        var i = Fixtures.streamBasicItems().first { $0.id == "qna:e1e2e3e4e5e6" }!
        i.id = "qna:" + String(format: "%012x", Int(hoursAgo * 10))
        i.reason = Reason(code: code, text: code, at: WireTime(date: now - hoursAgo * 3600))
        if let decision { i.answer?.decision = decision; i.asker.steward = "nix-steward" }
        return i
    }

    @Test func daysAndTheTodayLine() {
        let items = [left("answered", hoursAgo: 1), left("answered", hoursAgo: 2), left("answered_in_pane", hoursAgo: 3),
                     left("marked_read", hoursAgo: 4), left("policy", hoursAgo: 5), left("noise", hoursAgo: 30)]
        #expect(History.days(items, now: now, timeZone: tz).map(\.title) == ["Today", "Yesterday"])
        #expect(History.todayLine(items, answerDurationsMs: [9_000, 10_600], now: now, timeZone: tz)
                == "Today: 4 handled · 2 answered (median 9.8 s) · 1 elsewhere · 1 read")
        #expect(History.todayLine([], answerDurationsMs: [], now: now, timeZone: tz) == "Today: 0 handled · 0 answered · 0 elsewhere · 0 read")
    }
    @Test func actions() {
        var read = left("marked_read", hoursAgo: 1); read.state = .markedRead
        #expect(History.actions(for: read) == [.markUnread])
        var cleared = left("cleared", hoursAgo: 1); cleared.state = .cleared
        #expect(History.actions(for: cleared) == [])
        // The fixture's poll has its chat escape disabled, so Chat is offered only once it is enabled (M8).
        var decided = left("answered", hoursAgo: 1, decision: "D-3")
        #expect(History.actions(for: decided) == [.undoDecision(steward: "nix-steward", decision: "D-3")])
        decided.escapes.chat = Escape(enabled: true, via: .conductor, reason: nil)
        #expect(History.actions(for: decided) == [.chat, .undoDecision(steward: "nix-steward", decision: "D-3")])
        #expect(History.undoConfirmation("D-3") == "Confirm: undo decision D-3.")
    }
    @Test func batches() {
        let items = Fixtures.streamBasicItems()
        let notices = items.filter { $0.kind == .notice }
        #expect(NoticeActions.canBatch(notices) && !NoticeActions.canBatch(notices + [items[0]]))
    }
}
