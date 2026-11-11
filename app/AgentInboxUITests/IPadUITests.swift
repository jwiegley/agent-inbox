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
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
            return app
        }
    }
    /// The brief's test, its rows queried by their own elements (ruling on Task 32's row queries, Task 35b): a tap opens the
    /// row beside the stream, and an answer moves the list's selection to the next item, which the detail shows.
    func testStreamAndItemSideBySide() {
        XCTAssertTrue(app.staticTexts["Inbox 11"].waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 5) && app.row("qna:2b3b5c56de32").exists)
        app.buttons["option-1"].tap()
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 5))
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
        let result = XCTWaiter.wait(for: [expectation(for: shown, evaluatedWith: app.staticTexts["item-question"])], timeout: 5)
        XCTAssertEqual(result, .completed, question, file: file, line: line)
    }

    /// The detail column shows one item at a time, the one whose row is selected, and the strip shows John's write once,
    /// in the detail, whose Undo brings the pager back to the item, its row selected again.
    func testTheSelectionIsTheRowTheDetailShows() {
        let poll = app.row("qna:2b3b5c56de32"), steward = app.row("stq:ingest-steward:ingest-2")
        XCTAssertTrue(poll.waitForExistence(timeout: 10))
        poll.tap()
        detailShows("Write the migration for file (2) only, or both?")
        XCTAssertTrue(poll.isSelected)
        steward.tap()
        detailShows("no backlog, 2 workers idle: seed a backlog or wait?")
        XCTAssertTrue(steward.isSelected)
        XCTAssertFalse(poll.isSelected)
        app.buttons["option-A"].tap()
        XCTAssertTrue(app.staticTexts["Answered A · ingest-steward"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Undo'")).count, 1)
        app.buttons["Undo"].tap()
        detailShows("no backlog, 2 workers idle: seed a backlog or wait?")
        XCTAssertTrue(steward.waitForExistence(timeout: 5) && steward.isSelected)
    }

    /// A tap opens the row alone (ruling S1, Task 38): the notices picked beside the row shown go with it, as XCUITest cannot
    /// pick them by the iPad's own gestures and the Debug build's `-AIPicked` does.
    func testATapOpensTheRowAndLetsAPickGo() {
        let notice = "page:0123456789abcdef0123456789abcdef"
        app.terminate()
        app.launchArguments = [
            "-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AIPicked", notice,
        ]
        app.launch()
        XCTAssertTrue(app.buttons["Mark read"].waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Mark read"].waitForNonExistence(timeout: 5))
        XCTAssertTrue(app.row("qna:2b3b5c56de32").isSelected)
        XCTAssertFalse(app.row(notice).isSelected)
        XCTAssertTrue(app.buttons["Select"].exists)
    }

    /// The sidebar shows the history and the conductors in the content column, beside what the detail shows, and a
    /// conductor's chat opens in the detail, the conductors staying where they were.
    func testTheSidebarsEntriesShowBesideTheDetail() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        sidebar("read").tap()
        XCTAssertTrue(app.staticTexts["Today"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["1 of 11"].exists)
        sidebar("conductors").tap()
        XCTAssertTrue(app.staticTexts["director"].waitForExistence(timeout: 5))
        app.buttons["conductor-director"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["nix-steward"].exists)
        sidebar("inbox").tap()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.textFields["composer"].exists)
    }

    /// The health view opens in the detail column, beside the stream, which stays as it was.
    func testHealthOpensBesideTheStream() {
        XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 10))
        app.buttons["freshness"].tap()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.row("qna:2b3b5c56de32").exists && app.staticTexts["BLOCKING 7"].exists)
    }

    /// A right-click on a row opens the menu the long press opens, the swipes' actions (§11).
    func testARightClickOpensTheRowsMenu() {
        let poll = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(poll.waitForExistence(timeout: 10))
        poll.rightClick()
        XCTAssertTrue(app.buttons["Answer 1: File (2) only, recommended"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Open pane"].exists && app.buttons["Copy id"].exists)
    }

    /// The inspector shows the status line and the pane of the session of the item selected, and follows the selection.
    func testTheInspectorShowsTheSelectedItemsSession() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.buttons["inspector-button"].waitForExistence(timeout: 5))
        app.buttons["inspector-button"].tap()
        let status = app.staticTexts["inspector-status"]
        XCTAssertTrue(status.waitForExistence(timeout: 5))
        XCTAssertEqual(status.label, "Waiting at a menu for 11 min · Claude · my-sessions")
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.staticTexts["pane-text"].label, "$ make test\nok  42 tests")
        app.row("chat:48d63b54-1793914207").tap()
        let chatsStatus = NSPredicate(format: "label == 'Waiting for you for 48 min'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: chatsStatus, evaluatedWith: status)], timeout: 5), .completed)
        app.buttons["inspector-button"].tap()
        XCTAssertTrue(status.waitForNonExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["pane-text"].exists)
    }

    /// M16: with the inspector open on an item, Pane pushed over the item shows that session's pane once, in the detail; the
    /// inspector keeps the item's status line and draws no second pane, which would read the session twice every 2 s.
    func testThePanePushedBesideTheInspectorIsReadOnce() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.buttons["inspector-button"].waitForExistence(timeout: 5))
        app.buttons["inspector-button"].tap()
        let panes = app.staticTexts.matching(identifier: "pane-text"), one = NSPredicate(format: "count == 1")
        XCTAssertTrue(panes.firstMatch.waitForExistence(timeout: 5))
        XCTAssertEqual(panes.count, 1)
        app.buttons["pane-button"].tap()
        XCTAssertTrue(app.buttons["Copy"].waitForExistence(timeout: 5))
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: one, evaluatedWith: panes)], timeout: 5), .completed)
        XCTAssertTrue(app.staticTexts["inspector-status"].exists)
    }

    /// Ruling on Task 38's conductor chat: on the iPad a conductor's chat, opened beside the conductors, goes back to them at
    /// Done for now, its detail left empty, where it went on to the pass's first item as a chat beside the stream does.
    func testAConductorsChatGoesBackToTheConductors() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        sidebar("conductors").tap()
        XCTAssertTrue(app.buttons["conductor-director"].waitForExistence(timeout: 5))
        app.buttons["conductor-director"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 5))
        app.buttons["done-for-now"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForNonExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["item-question"].exists, "Done for now opened a pass")
        XCTAssertTrue(app.buttons["conductor-director"].exists)
    }

    /// A chat's ⋯ opens it in a window of its own beside the stream's, and going on from it there closes that window.
    func testAChatOpensInAWindowOfItsOwn() {
        let chat = app.row("chat:48d63b54-1793914207")
        XCTAssertTrue(chat.waitForExistence(timeout: 10))
        chat.tap()
        let composers = app.textFields.matching(identifier: "composer")
        XCTAssertTrue(composers.firstMatch.waitForExistence(timeout: 5))
        app.buttons["chat-menu"].tap()
        app.buttons["Open in New Window"].tap()
        let two = NSPredicate(format: "count == 2"), one = NSPredicate(format: "count == 1")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: two, evaluatedWith: composers)], timeout: 10), .completed)
        // M50: the chat's own window is found by what it holds, a chat with no stream beside it, never by its place among
        // the app's windows, which XCUITest does not promise.
        let own = app.windows.allElementsBoundByIndex.first {
            $0.descendants(matching: .any)["done-for-now"].exists && !$0.descendants(matching: .any)["title"].exists
        }
        guard let own else { return XCTFail("no window holds the chat alone") }
        own.buttons["done-for-now"].tap()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: one, evaluatedWith: composers)], timeout: 10), .completed)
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
        app.launch()
    }

    /// In a narrow window, Back from an item is the phone's Back to the list (review 1 of Task 38): the stream draws the strip
    /// of the answer given in the item, with the one Undo, and of each answer its rows give after it, and no row stays
    /// selected. The answer after it is given from the row's menu, which takes the swipe's action.
    func testBackFromAnItemInANarrowWindowGoesBackToTheList() {
        relaunchNarrow()
        let poll = app.row("qna:2b3b5c56de32"), answered = app.staticTexts["Answered 1 · ares-pipeline"]
        let undos = app.buttons.matching(NSPredicate(format: "label == 'Undo'"))
        XCTAssertTrue(poll.waitForExistence(timeout: 10))
        poll.tap()
        detailShows("Write the migration for file (2) only, or both?")
        XCTAssertFalse(poll.exists && poll.isHittable, "The item shows beside the stream, not over it")
        app.buttons["option-1"].tap()
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 5))
        XCTAssertTrue(answered.exists)
        app.itemScreenBar.buttons["BackButton"].tap()
        XCTAssertTrue(answered.waitForExistence(timeout: 5), "The stream draws no strip after Back")
        XCTAssertEqual(undos.count, 1)
        XCTAssertFalse(app.row("qna:7d0e4b1c9a2f").isSelected)
        undos.firstMatch.tap()
        XCTAssertTrue(poll.waitForExistence(timeout: 5))
        XCTAssertTrue(answered.waitForNonExistence(timeout: 5))
        poll.press(forDuration: 1.2)
        app.buttons["Answer 1: File (2) only, recommended"].tap()
        XCTAssertTrue(answered.waitForExistence(timeout: 5), "The stream draws no strip for a row's answer")
        XCTAssertEqual(undos.count, 1)
    }

    /// In a narrow window Review, under the line a pass ends on, empties the detail in front and gives the stack back to the
    /// stream, as on the phone (§5.7): ∨ skips to the end of the pass, past clio's two items, as `ItemPassUITests` does.
    func testReviewInANarrowWindowGivesTheStackBackToTheStream() {
        relaunchNarrow()
        let poll = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(poll.waitForExistence(timeout: 10))
        poll.tap()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        for position in ["2 of 11", "3 of 11", "4 of 11", "5 of 11", "6 of 11", "8 of 11", "9 of 11", "10 of 11"] {
            app.buttons["next-button"].tap()
            XCTAssertTrue(app.staticTexts[position].waitForExistence(timeout: 5), position)
        }
        app.buttons["next-button"].tap()
        XCTAssertTrue(app.buttons["Review"].waitForExistence(timeout: 5))
        app.buttons["Review"].tap()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 5))
        XCTAssertTrue(poll.isHittable)
        XCTAssertFalse(app.itemScreenBar.exists)
    }
}
