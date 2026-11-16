import XCTest

/// The pager's edges beyond `ItemUITests` (review 1 of Task 33): ∨ through the pass to the line that accounts for the rest,
/// with Review back to the stream (§5.7); Undo on the strip back to the item it names (§6.6); and an item that comes back
/// after the pass has ended, which is shown in place of a line that no longer accounts for it (S1).
@MainActor
final class ItemPassUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication()
            app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
            app.launchInFront()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }

    /// Opens the top item, then skips with ∨ to the last item John can act on, `10 of 11`: clio's two are passed over.
    private func skipToTheLastItem() {
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        for position in ["2 of 11", "3 of 11", "4 of 11", "5 of 11", "6 of 11", "8 of 11", "9 of 11", "10 of 11"] {
            app.buttons["next-button"].press()
            XCTAssertTrue(app.staticTexts[position].waitForExistence(timeout: 60), position)
        }
    }

    func testSkippingThroughThePassEndsOnTheLineThatAccountsForTheRest() {
        skipToTheLastItem()
        app.buttons["next-button"].press()
        XCTAssertTrue(app.staticTexts["End of stream · 2 on clio · 9 skipped"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["next-button"].isEnabled)
        app.buttons["Review"].press()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
    }

    func testUndoGoesBackToTheAnsweredItem() {
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 60))
        app.buttons["option-1"].press()
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 60))
        app.buttons["Undo"].press()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["1 of 11"].exists)
    }

    /// The last item is a page's chat, which opens on the chat screen from the list, so the strip's Undo has no item screen to
    /// go back to; marked read, it ends the pass, and its Undo brings it back into the stream.
    func testAnItemBackInTheStreamAfterThePassEndedIsShownAgain() {
        skipToTheLastItem()
        app.buttons["item-menu"].press()
        app.menuEntry("Mark read").press()
        XCTAssertTrue(app.staticTexts["End of stream · 2 on clio · 8 skipped"].waitForExistence(timeout: 60))
        app.buttons["Undo"].press()
        XCTAssertTrue(app.staticTexts["10 of 11"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["End of stream · 2 on clio · 8 skipped"].exists)
        XCTAssertTrue(app.buttons["next-button"].isEnabled)
    }
}
