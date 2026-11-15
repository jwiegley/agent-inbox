import Testing
import AgentInboxCore

/// The command palette's highlight (§11; M7 of the dashboard's whole-branch review): held by the entry's id, so that
/// what the fleet's read lists before it never moves Return to another entry.
@Suite struct PaletteHighlightTests {
    @Test func theFirstFoundIsHighlightedUntilAnArrowMovesIt() {
        var highlight = PaletteHighlight()
        #expect(highlight.place(in: []) == nil && highlight.entry(in: []) == nil)
        #expect(highlight.place(in: ["action-Chat", "item-qna:1"]) == 0, "before the list was noted, the first")
        highlight.found(["action-Chat", "item-qna:1", "item-qna:2"], for: "")
        #expect(highlight.id == "action-Chat")
        highlight.move(down: true, in: ["action-Chat", "item-qna:1", "item-qna:2"])
        #expect(highlight.entry(in: ["action-Chat", "item-qna:1", "item-qna:2"]) == "item-qna:1")
        highlight.move(down: true, in: ["action-Chat", "item-qna:1", "item-qna:2"])
        highlight.move(down: true, in: ["action-Chat", "item-qna:1", "item-qna:2"])
        #expect(highlight.place(in: ["action-Chat", "item-qna:1", "item-qna:2"]) == 2, "↓ stays at the last")
        for _ in 0..<3 { highlight.move(down: false, in: ["action-Chat", "item-qna:1", "item-qna:2"]) }
        #expect(highlight.place(in: ["action-Chat", "item-qna:1", "item-qna:2"]) == 0, "↑ stays at the first")
        highlight.move(down: true, in: [])
        #expect(highlight.id == "action-Chat", "an arrow over nothing found moves nothing")
    }

    /// M7: ⌘K, a few letters and Return before the fleet's read returns. The read lists a session and a conductor
    /// before the item that was highlighted; Return still takes the item.
    @Test func theFleetsArrivalLeavesTheHighlightOnTheEntryItWasOn() {
        var highlight = PaletteHighlight()
        highlight.found(["item-qna:2b3b5c56de32"], for: "ar")
        let after = ["conductor-ares-steward", "session-0a1b2c3d-1794000000", "item-qna:2b3b5c56de32"]
        #expect(highlight.entry(in: after) == "item-qna:2b3b5c56de32" && highlight.place(in: after) == 2)
        highlight.found(after, for: "ar")
        #expect(highlight.id == "item-qna:2b3b5c56de32")
        // An entry John moved to stays highlighted too, and ↓ goes on from where it now stands.
        highlight.move(down: false, in: after)
        #expect(highlight.id == "session-0a1b2c3d-1794000000")
        let more = ["action-Chat"] + after
        highlight.found(more, for: "ar")
        #expect(highlight.place(in: more) == 2)
        highlight.move(down: true, in: more)
        #expect(highlight.id == "item-qna:2b3b5c56de32")
    }

    @Test func anEntryThatIsGoneGivesTheHighlightToTheFirstAndANewTextDoesToo() {
        var highlight = PaletteHighlight()
        let found = ["session-a", "session-b", "item-c"]
        highlight.found(found, for: "")
        highlight.move(down: true, in: found)
        #expect(highlight.id == "session-b")
        // The session left the fleet: at the drawing the first is highlighted, and the list's change holds it.
        #expect(highlight.entry(in: ["session-a", "item-c"]) == "session-a")
        highlight.found(["session-a", "item-c"], for: "")
        #expect(highlight.id == "session-a")
        highlight.move(down: true, in: ["session-a", "item-c"])
        #expect(highlight.id == "item-c")
        // A new text highlights the first found, though the entry highlighted before is found again.
        highlight.found(["session-b", "item-c"], for: "c")
        #expect(highlight.id == "session-b")
        highlight.found([], for: "zz")
        #expect(highlight.id == nil && highlight.place(in: []) == nil)
        highlight.found(["item-c"], for: "zz")
        #expect(highlight.id == "item-c", "what is found later for the same text is highlighted from its first")
    }
}
