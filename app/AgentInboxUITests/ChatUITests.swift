import XCTest

@MainActor
final class ChatUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
            // The chat's row and the page's are the rest run's second and third, below the fold of an iPhone's stream, where a
            // list has no cell for them: once the stream shows, it is swiped up until both are drawn.
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
            let rows = [app.row("chat:48d63b54-1793914207"), app.row("page:fedcba9876543210fedcba9876543210")]
            for _ in 0..<3 where !rows.allSatisfy(\.exists) { app.swipeUp() }
            XCTAssertTrue(app.row("chat:48d63b54-1793914207").waitForExistence(timeout: 10))
            return app
        }
    }
    func testChipsComposerAndNext() {
        app.row("chat:48d63b54-1793914207").tap()
        XCTAssertTrue(app.buttons["chip-Yes"].waitForExistence(timeout: 5) && app.buttons["done-for-now"].exists)
        // The composer is a vertical text field, which XCUITest types as a text field, though a text view draws it.
        app.textFields["composer"].tap(); app.textFields["composer"].typeText("Yes, migrate it.")
        app.buttons["send"].tap()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 5))
    }
    func testProsePagesNeedThePane() {
        app.row("page:fedcba9876543210fedcba9876543210").tap()
        XCTAssertTrue(app.staticTexts["Answer in the pane"].waitForExistence(timeout: 5) && app.buttons["Pane"].exists)
    }
    /// Ruling on Task 34's composing (Task 35b): while John writes, a question pinned in the chat collapses to its question's
    /// line and its bar, so that the messages keep their room: its default line goes, and its answers stay in reach.
    func testAPinnedQuestionCollapsesWhileJohnWrites() {
        let question = app.row("stq:ingest-steward:ingest-2")
        for _ in 0..<3 where !question.isHittable { app.swipeDown() }
        question.tap()
        // The steward question's Chat opens its steward's chat, which pins the question.
        app.buttons["Chat"].firstMatch.tap()
        let composer = app.textFields["composer"], defaultLine = app.staticTexts["default-line"]
        XCTAssertTrue(composer.waitForExistence(timeout: 5) && defaultLine.waitForExistence(timeout: 5))
        composer.tap()
        XCTAssertTrue(defaultLine.waitForNonExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["item-question"].exists && app.buttons["option-A"].exists && app.buttons["option-B"].exists)
    }
    /// Ruling on Task 34's Undo (Task 35b): John's message in its hold shows Undo under it while the strip's Undo is that
    /// hold's, found by the hold's id: the strip's Undo and the message's.
    func testAHeldMessageShowsTheUndoOfItsHold() {
        app.row("chat:48d63b54-1793914207").tap()
        let composer = app.textFields["composer"]
        XCTAssertTrue(composer.waitForExistence(timeout: 5))
        composer.tap(); composer.typeText("Yes, migrate it.")
        app.buttons["send"].tap()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Undo'")).count, 2)
    }
    /// §15 (ruling on Task 34's Send, Task 35b): the Send control's hit area is at least 44 by 44 points.
    func testTheSendControlIsAtLeast44PointsSquare() {
        app.row("chat:48d63b54-1793914207").tap()
        let send = app.buttons["send"]
        XCTAssertTrue(send.waitForExistence(timeout: 5))
        print("The Send control's frame: \(send.frame)")
        XCTAssertGreaterThanOrEqual(send.frame.width, 44)
        XCTAssertGreaterThanOrEqual(send.frame.height, 44)
    }
}
