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
    /// F4: while John writes in a chat that pins its session's risky dialogs, the collapsed panels keep what §6.7 guards: the
    /// permission dialog's command whole with its warning, and the risky yes/no's question whole. `chat-risky` is
    /// `stream-basic` with a discussion chat of the session that asks both.
    func testACollapsedPanelKeepsARiskyDialogsCommand() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "chat-risky", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launch()
        let chat = app.row("chat:c3d4e5f6-1794010000")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        for _ in 0..<3 where !chat.exists || !chat.isHittable { app.swipeUp() }
        chat.tap()
        let composer = app.textFields["composer"]
        let command = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "sudo systemctl restart ingest-worker"))
            .firstMatch
        let warning = app.staticTexts["Runs as root on andoria-08"]
        let question = app.staticTexts["Shall I restart ingest-worker on andoria-08 now?"]
        let defaultLine = app.staticTexts["default-line"]
        XCTAssertTrue(composer.waitForExistence(timeout: 5) && command.waitForExistence(timeout: 5))
        XCTAssertTrue(warning.exists && question.exists && defaultLine.exists)
        composer.tap()
        // The panels collapse, their default lines going, and the command, its warning and the risky question stay.
        XCTAssertTrue(defaultLine.waitForNonExistence(timeout: 5))
        XCTAssertTrue(command.exists && warning.exists && question.exists)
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
    /// M46: the chat's messages, which `stream-basic` carries, show as their formats say. The agent's older message is
    /// Markdown: its asterisks are read as emphasis and its link shows its words, and at 14 lines it folds to its first three,
    /// which Show more opens whole. John's message is plain: its asterisks and brackets show as he sent them. Undo still shows
    /// under a message of his in its hold.
    func testTheChatsMessagesShowAsTheirFormatsSay() {
        app.row("chat:48d63b54-1793914207").tap()
        let rendered = NSPredicate(format: "label CONTAINS %@",
                                   "Two layouts would work for the archive: day segments or one file per source.")
        XCTAssertTrue(app.staticTexts.containing(rendered).firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "**day segments** or")).firstMatch.exists)
        XCTAssertTrue(app.staticTexts["Take **day segments**, as in [archive layouts](https://example.com/archive-layouts)."].exists)
        XCTAssertTrue(app.staticTexts["Day segments it is."].exists)
        let rest = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "rotation needs its own job")).firstMatch
        XCTAssertFalse(rest.exists, "folded to its first three lines")
        app.buttons["Show more"].tap()
        XCTAssertTrue(rest.waitForExistence(timeout: 5))
        let composer = app.textFields["composer"]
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
