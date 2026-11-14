import Foundation
import Testing
@testable import AgentInboxCore

/// The iPad's detail column as a stack (§11): the column's own screen is the first destination of the window's path, the
/// column's stack is bound to the one pushed over it alone, each pushed screen presents the one after it, and the row of the
/// item the column shows stays the selection of the stream beside it though the row has left.
@Suite struct DetailColumnTests {
    /// The stack is bound to the destination pushed over the column's own screen, alone: none for an empty column or a
    /// column showing its own screen only, and never what lies further up, which the pushed screens present themselves.
    @Test func theStackIsBoundToTheFirstPushedDestinationAlone() {
        #expect(SplitColumns.firstPushed(of: [String]()) == [])
        #expect(SplitColumns.firstPushed(of: ["item"]) == [])
        #expect(SplitColumns.firstPushed(of: ["item", "session"]) == ["session"])
        #expect(SplitColumns.firstPushed(of: ["item", "session", "pane"]) == ["session"])
    }

    /// What the stack sets: emptied, as by Back to the column's own screen, or when the selection of the list beside it
    /// changes, the path keeps the column's screen alone, whatever lay over it; a destination it pushes goes over the
    /// column's screen; and set to what it already is, the path stays whole, with what the pushed screens present.
    @Test func theStacksSetKeepsTheColumnsScreenAndWhatLiesFurtherUp() {
        #expect(SplitColumns.path(["item", "session", "pane"], settingFirstPushed: []) == ["item"])
        #expect(SplitColumns.path(["item", "session"], settingFirstPushed: []) == ["item"])
        #expect(SplitColumns.path(["item"], settingFirstPushed: []) == ["item"])
        #expect(SplitColumns.path(["item"], settingFirstPushed: ["pane"]) == ["item", "pane"])
        #expect(SplitColumns.path(["item", "session", "pane"], settingFirstPushed: ["session"]) == ["item", "session", "pane"])
        #expect(SplitColumns.path(["item", "session", "pane"], settingFirstPushed: ["chat"]) == ["item", "chat"])
        #expect(SplitColumns.path([String](), settingFirstPushed: []) == [])
    }

    /// A pushed screen presents the destination after its own in the path: a session's detail its pane or its chat, and a
    /// chat over that detail its pane. The last screen presents none, and neither does a screen the path no longer has
    /// where it was pushed, as once the column shows another item.
    @Test func aPushedScreenPresentsTheDestinationAfterItsOwn() {
        let path = ["item", "session", "chat", "pane"]
        #expect(SplitColumns.next(after: "session", at: 1, in: path) == "chat")
        #expect(SplitColumns.next(after: "chat", at: 2, in: path) == "pane")
        #expect(SplitColumns.next(after: "pane", at: 3, in: path) == nil)
        #expect(SplitColumns.next(after: "session", at: 1, in: ["item", "session"]) == nil)
        #expect(SplitColumns.next(after: "session", at: 1, in: ["other", "pane", "chat"]) == nil)
        #expect(SplitColumns.next(after: "session", at: 1, in: ["other"]) == nil)
        #expect(SplitColumns.next(after: "session", at: 1, in: [String]()) == nil)
        // The same destination twice in a path is told by where it was pushed.
        #expect(SplitColumns.next(after: "pane", at: 1, in: ["item", "pane", "chat", "pane"]) == "chat")
        #expect(SplitColumns.next(after: "pane", at: 3, in: ["item", "pane", "chat", "pane"]) == nil)
    }

    /// Back from the screen a pushed screen presents cuts the path after that pushed screen, with everything further up; a
    /// screen the path no longer has where it was pushed cuts nothing, and neither does the last screen.
    @Test func backFromThePresentedScreenCutsThePathAfterItsPresenter() {
        #expect(SplitColumns.path(["item", "session", "pane"], cutAfter: "session", at: 1) == ["item", "session"])
        #expect(SplitColumns.path(["item", "session", "chat", "pane"], cutAfter: "session", at: 1) == ["item", "session"])
        #expect(SplitColumns.path(["item", "session", "chat", "pane"], cutAfter: "chat", at: 2) == ["item", "session", "chat"])
        #expect(SplitColumns.path(["item", "session"], cutAfter: "session", at: 1) == ["item", "session"])
        #expect(SplitColumns.path(["other", "pane", "chat"], cutAfter: "session", at: 1) == ["other", "pane", "chat"])
        #expect(SplitColumns.path(["other"], cutAfter: "session", at: 1) == ["other"])
    }

    /// The stream's selection lets go of the rows that left it, but the row of the item the detail column still shows: John
    /// answered it from a screen pushed over its own there, its session's detail or a chat, and a change of the selection
    /// pops what is pushed in that column. On the iPhone, and while the detail shows no item, only the rows shown stay.
    @Test func theSelectionKeepsTheRowTheDetailStillShows() {
        #expect(SplitColumns.selection(["a", "n1"], amongRows: ["n1", "b"], shown: "a") == ["a", "n1"])
        #expect(SplitColumns.selection(["a", "n1"], amongRows: ["n1", "b"], shown: nil) == ["n1"])
        #expect(SplitColumns.selection(["a", "n1", "n2"], amongRows: ["a", "n1"], shown: "a") == ["a", "n1"])
        #expect(SplitColumns.selection(["n1"], amongRows: ["b"], shown: "a") == [])
        #expect(SplitColumns.selection([], amongRows: ["a"], shown: "a") == [])
    }
}
