import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct ItemTextTests {
    let now = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    func item(_ id: String) -> Item { Fixtures.streamBasicItems().first { $0.id == id }! }

    @Test func headers() {
        let poll = HeaderLines.make(item: item("qna:2b3b5c56de32"), now: now, timeZone: tz)
        #expect(poll.first == "POLL · ares-pipeline · hera · 11m · q-2b3b5c" && poll.status == "Waiting at a menu for 11 min · Claude · my-sessions")
        #expect(HeaderLines.make(item: item("qna:4a5b6c7d8e9f"), now: now, timeZone: tz).first.hasPrefix("YES/NO ! · ingest-worker-2 · andoria-08"))
        #expect(HeaderLines.make(item: item("stq:nix-steward:nix-4"), now: now, timeZone: tz).status == "Q nix-4 · blocks 2 items")
        #expect(HeaderLines.make(item: item("page:0123456789abcdef0123456789abcdef"), now: now, timeZone: tz).status == "since 11:20")
        #expect(HeaderLines.make(item: item("qna:7d0e4b1c9a2f"), now: now, timeZone: tz).first.contains("Positron item"))
    }
    @Test func defaultLines() {
        #expect(DefaultLine.make(item: item("qna:2b3b5c56de32"), now: now, timeZone: tz) == "No deadline. The session waits.")
        #expect(DefaultLine.make(item: item("stq:ingest-steward:ingest-2"), now: now, timeZone: tz) == "Default by 17:00Z: hold · in 18 h 39 min")
        #expect(DefaultLine.make(item: item("stq:ingest-steward:ingest-2"), now: now + 86_400, timeZone: tz) == "Default by 17:00Z: hold · due now")
    }
    @Test func markdownBlocks() {
        let text = "# Plan\nFirst line\nsecond line\n\n- one\n1. two\n> quoted\n\n```swift\nlet x = 1\n```\n---"
        #expect(MarkdownBlocks.parse(text) == [.heading(level: 1, text: "Plan"), .paragraph("First line\nsecond line"), .bullet("one"),
                                               .bullet("1. two"), .quote("quoted"), .code("let x = 1"), .rule])
    }
}
