import UIKit
import XCTest

/// The iPad's three columns (§11): the sidebar, the stream and the detail side by side, the list's selection following the
/// item the detail shows, the inspector beside them, and a chat's window of its own. The iPhone keeps its stack, and skips
/// these.
@MainActor
final class IPadUITests: XCTestCase {
    // XCTest's `setUpWithError()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`.
    // XCTest calls it and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUpWithError() throws {
        app = try MainActor.assumeIsolated {
            try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            return app
        }
    }
    /// The brief's test, its rows queried by their own elements (ruling on Task 32's row queries, Task 35b): a tap opens the
    /// row beside the stream, and an answer moves the list's selection to the next item, which the detail shows.
    func testStreamAndItemSideBySide() {
        XCTAssertTrue(app.staticTexts["Inbox 11"].waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60) && app.row("qna:2b3b5c56de32").exists)
        app.buttons["option-1"].press()
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.row("qna:7d0e4b1c9a2f").isSelected)
    }

    // MARK: Beyond the brief

    /// The sidebar's entry `section`, `inbox`, `read` or `conductors`: its words, which a tap picks it by.
    private func sidebar(_ section: String) -> XCUIElement {
        app.staticTexts.matching(identifier: "sidebar-\(section)").firstMatch
    }

    /// Waits until the question the detail column shows is `question`. A row's words are its own elements too, so the
    /// question is read from the pinned panel's element, not looked for anywhere on screen, where the stream beside it shows
    /// the same words.
    private func detailShows(_ question: String, file: StaticString = #filePath, line: UInt = #line) {
        let shown = NSPredicate(format: "label == %@", question)
        let result = XCTWaiter.wait(for: [expectation(for: shown, evaluatedWith: app.staticTexts["item-question"])], timeout: 60)
        XCTAssertEqual(result, .completed, question, file: file, line: line)
    }

    /// The detail column shows one item at a time, the one whose row is selected, and the strip shows John's write once,
    /// in the detail, whose Undo brings the pager back to the item, its row selected again.
    func testTheSelectionIsTheRowTheDetailShows() {
        let poll = app.row("qna:2b3b5c56de32"), steward = app.row("stq:ingest-steward:ingest-2")
        XCTAssertTrue(poll.waitForExistence(timeout: 60))
        poll.press()
        detailShows("Write the migration for file (2) only, or both?")
        XCTAssertTrue(poll.isSelected)
        steward.press()
        detailShows("no backlog, 2 workers idle: seed a backlog or wait?")
        XCTAssertTrue(steward.isSelected)
        XCTAssertFalse(poll.isSelected)
        app.buttons["option-A"].press()
        XCTAssertTrue(app.staticTexts["Answered A · ingest-steward"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Undo'")).count, 1)
        app.buttons["Undo"].press()
        detailShows("no backlog, 2 workers idle: seed a backlog or wait?")
        XCTAssertTrue(steward.waitForExistence(timeout: 60) && steward.isSelected)
    }

    /// A tap opens the row alone (ruling S1, Task 38): the notices picked beside the row shown go with it, as XCUITest cannot
    /// pick them by the iPad's own gestures and the Debug build's `-AIPicked` does.
    func testATapOpensTheRowAndLetsAPickGo() {
        let notice = "page:0123456789abcdef0123456789abcdef"
        app.terminate()
        app.launchArguments = [
            "-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AIPicked", notice,
        ]
        app.launchInFront()
        XCTAssertTrue(app.buttons["Mark read"].waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Mark read"].waitForNonExistence(timeout: 60))
        XCTAssertTrue(app.row("qna:2b3b5c56de32").isSelected)
        XCTAssertFalse(app.row(notice).isSelected)
        XCTAssertTrue(app.buttons["Select"].exists)
    }

    /// The sidebar shows the history and the conductors in the content column, beside what the detail shows, and a
    /// conductor's chat opens in the detail, the conductors staying where they were.
    func testTheSidebarsEntriesShowBesideTheDetail() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        sidebar("read").press()
        XCTAssertTrue(app.staticTexts["Today"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["1 of 11"].exists)
        sidebar("conductors").press()
        XCTAssertTrue(app.staticTexts["director"].waitForExistence(timeout: 60))
        // An older gateway's list is the conductors alone, which no order moves: it offers no sort menu (M15 of the
        // dashboard's whole-branch review).
        XCTAssertFalse(app.descendants(matching: .any).matching(identifier: "fleet-sort").firstMatch.exists)
        app.buttons["conductor-director"].press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["nix-steward"].exists)
        sidebar("inbox").press()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.field("composer").exists)
    }

    /// The health view opens in the detail column, beside the stream, which stays as it was.
    func testHealthOpensBesideTheStream() {
        XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 60))
        app.buttons["freshness"].press()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.row("qna:2b3b5c56de32").exists && app.staticTexts["BLOCKING 7"].exists)
    }

    /// A right-click on a row opens the menu the long press opens, the swipes' actions (§11).
    func testARightClickOpensTheRowsMenu() {
        let poll = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(poll.waitForExistence(timeout: 60))
        poll.rightClick()
        XCTAssertTrue(app.menuEntry("Answer 1: File (2) only, recommended").waitForExistence(timeout: 60))
        XCTAssertTrue(app.menuEntry("Open pane").exists && app.menuEntry("Copy id").exists)
    }

    /// The inspector shows the status line and the pane of the session of the item selected, and follows the selection.
    func testTheInspectorShowsTheSelectedItemsSession() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.buttons["inspector-button"].waitForExistence(timeout: 60))
        app.buttons["inspector-button"].press()
        let status = app.staticTexts["inspector-status"]
        XCTAssertTrue(status.waitForExistence(timeout: 60))
        XCTAssertEqual(status.label, "Waiting at a menu for 11 min · Claude · my-sessions")
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["pane-text"].label, "$ make test\nok  42 tests")
        app.rowInReach("chat:48d63b54-1793914207").press()
        let chatsStatus = NSPredicate(format: "label == 'Waiting for you for 48 min'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: chatsStatus, evaluatedWith: status)], timeout: 60), .completed)
        app.buttons["inspector-button"].press()
        XCTAssertTrue(status.waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["pane-text"].exists)
    }

    /// Ruling on Task 38's conductor chat: on the iPad a conductor's chat, opened beside the conductors, goes back to them as
    /// it is left, its detail left empty, where it went on to the pass's first item as a chat beside the stream does. The
    /// director's chat the conductors screen makes holds no message and is out of the stream (C3.4), so its bottom offers
    /// Next, not Done for now.
    func testAConductorsChatGoesBackToTheConductorsAtNext() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        sidebar("conductors").press()
        XCTAssertTrue(app.buttons["conductor-director"].waitForExistence(timeout: 60))
        app.buttons["conductor-director"].press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        app.buttons["Next"].press()
        XCTAssertTrue(app.field("composer").waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["item-question"].exists, "Next opened a pass")
        XCTAssertTrue(app.buttons["conductor-director"].exists)
    }

    /// A chat's ⋯ opens it in a window of its own beside the stream's, and going on from it there closes that window.
    func testAChatOpensInAWindowOfItsOwn() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        let chat = app.rowInReach("chat:48d63b54-1793914207")
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        let composers = app.descendants(matching: .any).matching(identifier: "composer")
        XCTAssertTrue(composers.firstMatch.waitForExistence(timeout: 60))
        app.buttons["chat-menu"].press()
        app.menuEntry("Open in New Window").press()
        let two = NSPredicate(format: "count == 2"), one = NSPredicate(format: "count == 1")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: two, evaluatedWith: composers)], timeout: 60), .completed)
        // M50: the chat's own window is found by what it holds, a chat with no stream beside it, never by its place among
        // the app's windows, which XCUITest does not promise.
        let own = app.windows.allElementsBoundByIndex.first {
            $0.descendants(matching: .any)["done-for-now"].exists && !$0.descendants(matching: .any)["title"].exists
        }
        guard let own else { return XCTFail("no window holds the chat alone") }
        own.buttons["done-for-now"].press()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: one, evaluatedWith: composers)], timeout: 60), .completed)
    }

    // MARK: A narrow window (§11)

    /// Launches the app again in a narrow window, as in Slide Over or a small Stage Manager window, where the columns collapse
    /// into the phone's stack with the stream in front. A Debug build launched with `-AINarrowWindow` draws its window at that
    /// width, which XCUITest cannot make.
    private func relaunchNarrow() {
        app.terminate()
        app.launchArguments = [
            "-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AINarrowWindow", "YES",
        ]
        app.launchInFront()
    }

    /// In a narrow window, Back from an item is the phone's Back to the list (review 1 of Task 38): the stream draws the strip
    /// of the answer given in the item, with the one Undo, and of each answer its rows give after it, and no row stays
    /// selected. The answer after it is given from the row's menu, which takes the swipe's action.
    func testBackFromAnItemInANarrowWindowGoesBackToTheList() {
        relaunchNarrow()
        let poll = app.row("qna:2b3b5c56de32"), answered = app.staticTexts["Answered 1 · ares-pipeline"]
        let undos = app.buttons.matching(NSPredicate(format: "label == 'Undo'"))
        XCTAssertTrue(poll.waitForExistence(timeout: 60))
        poll.press()
        detailShows("Write the migration for file (2) only, or both?")
        XCTAssertFalse(poll.exists && poll.isHittable, "The item shows beside the stream, not over it")
        app.buttons["option-1"].press()
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 60))
        XCTAssertTrue(answered.exists)
        app.itemScreenBar.buttons["BackButton"].press()
        XCTAssertTrue(answered.waitForExistence(timeout: 60), "The stream draws no strip after Back")
        XCTAssertEqual(undos.count, 1)
        XCTAssertFalse(app.row("qna:7d0e4b1c9a2f").isSelected)
        undos.firstMatch.press()
        XCTAssertTrue(poll.waitForExistence(timeout: 60))
        XCTAssertTrue(answered.waitForNonExistence(timeout: 60))
        poll.openMenu()
        app.menuEntry("Answer 1: File (2) only, recommended").press()
        XCTAssertTrue(answered.waitForExistence(timeout: 60), "The stream draws no strip for a row's answer")
        XCTAssertEqual(undos.count, 1)
    }

    /// In a narrow window Review, under the line a pass ends on, empties the detail in front and gives the stack back to the
    /// stream, as on the phone (§5.7): ∨ skips to the end of the pass, past clio's two items, as `ItemPassUITests` does.
    func testReviewInANarrowWindowGivesTheStackBackToTheStream() {
        relaunchNarrow()
        let poll = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(poll.waitForExistence(timeout: 60))
        poll.press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        for position in ["2 of 11", "3 of 11", "4 of 11", "5 of 11", "6 of 11", "8 of 11", "9 of 11", "10 of 11"] {
            app.buttons["next-button"].press()
            XCTAssertTrue(app.staticTexts[position].waitForExistence(timeout: 60), position)
        }
        app.buttons["next-button"].press()
        XCTAssertTrue(app.buttons["Review"].waitForExistence(timeout: 60))
        app.buttons["Review"].press()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        XCTAssertTrue(poll.isHittable)
        XCTAssertFalse(app.itemScreenBar.exists)
    }
}
