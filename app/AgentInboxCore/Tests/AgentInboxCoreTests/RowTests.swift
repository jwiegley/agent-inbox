import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct RowTests {
    let now = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    let none = LocalState(sending: [], queued: [], notSent: [:], opened: [])
    func item(_ id: String) -> Item { Fixtures.streamBasicItems().first { $0.id == id }! }
    func row(_ id: String) -> RowPresentation { RowPresentation.make(item: item(id), local: none, now: now, timeZone: tz) }

    @Test func ages() {
        let t = WireTime(date: now)
        #expect(Ages.short(since: WireTime(millis: t.millis - 30_000), now: now) == "now")
        #expect(Ages.short(since: WireTime(millis: t.millis - 715_000), now: now) == "11m" && Ages.spoken(since: WireTime(millis: t.millis - 715_000), now: now) == "11 minutes ago")
    }
    @Test func presentations() {
        let poll = row("qna:2b3b5c56de32")
        #expect(poll.kindLabel == "POLL" && !poll.bang && poll.title == "ares-pipeline" && poll.host == "hera" && poll.age == "11m" && poll.unopened)
        #expect(poll.accessibilityLabel == "Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for file (2) only, or both?")
        #expect(row("qna:4a5b6c7d8e9f").bang && row("qna:4a5b6c7d8e9f").kindLabel == "YES/NO")
        #expect(row("qna:9f3c0d1e2a4b").line?.hasPrefix("sudo systemctl restart ingest-worker") == true && row("qna:9f3c0d1e2a4b").marks == [.needsPane])
        #expect(row("stq:ingest-steward:ingest-2").marks == [.deadline("17:00Z")])
        #expect(row("qna:7d0e4b1c9a2f").title == "Positron item" && row("qna:7d0e4b1c9a2f").line == nil)
        var chat = item("chat:48d63b54-1793914207"); chat.chat?.turn = .agent
        #expect(RowPresentation.make(item: chat, local: none, now: now, timeZone: tz).dimmed == "waiting on agent")
    }
    @Test func swipes() {
        // Ruling on Task 17's queued rows (Task 20b): make takes the device's marks; none are set here.
        let poll = RowActions.make(item: item("qna:2b3b5c56de32"), local: none, fullSwipeEnabled: true)
        #expect(poll.leading == [.answer(key: "1", title: "1 · File (2) only ★", label: "File (2) only", recommended: true),
                                 .answer(key: "2", title: "2", label: "Both files — one migration", recommended: false),
                                 .answer(key: "3", title: "3", label: "Neither: leave café as is", recommended: false)] && poll.leadingFullSwipe)
        #expect(poll.leading[0].accessibilityName == "Answer 1: File (2) only, recommended" && poll.leading[1].accessibilityName == "Answer 2: Both files — one migration")
        #expect(poll.trailing == [.read] && !poll.trailingFullSwipe)
        #expect(!RowActions.make(item: item("qna:2b3b5c56de32"), local: none, fullSwipeEnabled: false).leadingFullSwipe)
        for id in ["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "stq:nix-steward:nix-4", "qna:7d0e4b1c9a2f"] {
            let a = RowActions.make(item: item(id), local: none, fullSwipeEnabled: true)
            #expect(a.leading == [.open] && !a.leadingFullSwipe, "\(id)")
        }
        #expect(RowActions.make(item: item("page:0123456789abcdef0123456789abcdef"), local: none, fullSwipeEnabled: true).trailingFullSwipe)
        let chat = RowActions.make(item: item("chat:48d63b54-1793914207"), local: none, fullSwipeEnabled: true)
        #expect(chat.trailing.first == .doneForNow && !chat.trailingFullSwipe)
        for withheld in [item("page:0123456789abcdef0123456789abcdef").withheldForm(), item("chat:48d63b54-1793914207").withheldForm()] {
            let a = RowActions.make(item: withheld, local: none, fullSwipeEnabled: true)
            #expect(!a.leadingFullSwipe && !a.trailingFullSwipe, "\(withheld.id)")
        }
        var many = item("qna:2b3b5c56de32")
        many.options = (1...6).map { ItemOption(key: "\($0)", label: "Option \($0)", description: nil, recommended: $0 == 5, enabled: true, disabledReason: nil) }
        let m = RowActions.make(item: many, local: none, fullSwipeEnabled: true)
        #expect(m.leading == [.answer(key: "5", title: "5 · Option 5 ★", label: "Option 5", recommended: true), .answer(key: "1", title: "1", label: "Option 1", recommended: false),
                              .answer(key: "2", title: "2", label: "Option 2", recommended: false), .more])
        #expect(poll.menu.suffix(3) == [.openPane, .notAQuestion, .copyId])
    }
}
