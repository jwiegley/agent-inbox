import XCTest

@MainActor
final class ItemUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    func testAnswerAdvancesThenUndo() {
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].exists)
        app.buttons["option-1"].press()
        // The strip's line leaves off its ` · Undo` while the Undo button shows, one control (ruling on Task 33's strip, Task
        // 35b; the brief's `Answered 1 · ares-pipeline · Undo` amended).
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists && !app.staticTexts["Answered 1 · ares-pipeline · Undo"].exists)
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 60))
        app.buttons["Undo"].press()
        // M47: the strip is on screen as Undo is tapped, so its going is waited for, not its coming.
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForNonExistence(timeout: 60))
    }
    /// F1: a shake is the strip's Undo, and like it takes the pager back to the item it undid (§6.6). The Simulator's own
    /// Shake is a Darwin notification UIKit listens for in the app, which the test runner, in the same Simulator, posts.
    func testAShakeUndoesAndGoesBackToTheItem() throws {
        try XCTSkipIf(onTheMac, "the Mac has no shake: Z undoes there (MacUITests)")
        app.row("qna:2b3b5c56de32").press()
        let question = app.staticTexts["Write the migration for file (2) only, or both?"]
        XCTAssertTrue(question.waitForExistence(timeout: 60))
        app.buttons["option-1"].press()
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 60))
        XCTAssertTrue(question.waitForNonExistence(timeout: 60))
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName("com.apple.UIKit.SimulatorShake" as CFString),
            nil, nil, true)
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForNonExistence(timeout: 60))
        XCTAssertTrue(question.waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["1 of 11"].exists)
    }
    /// M58: an iPhone in landscape is a short window, whose pinned panel can take almost the whole height: the panel offers its
    /// Context button there too, below AX3, which opens the context in its sheet.
    func testAShortWindowOffersTheContextButton() throws {
        try XCTSkipIf(onTheMac, "the Mac has no orientation to turn")
        try XCTSkipIf(app.showsColumns, "an iPad's window is never this short")
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.buttons["option-1"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Context"].exists)
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        XCTAssertTrue(app.buttons["Context"].waitForExistence(timeout: 60))
        app.buttons["Context"].press()
        XCTAssertTrue(app.navigationBars["Context"].waitForExistence(timeout: 60))
    }
    func testRiskyYesNoPutsNoFirst() {
        app.row("qna:4a5b6c7d8e9f").press()
        XCTAssertTrue(app.buttons["option-2"].waitForExistence(timeout: 60))
        XCTAssertLessThan(app.buttons["option-2"].frame.minX, app.buttons["option-1"].frame.minX)
    }
    /// The item screen's Chat opens the steward's chat, as the row's does.
    func testChatOnAStewardsItemOpensTheStewardsChat() {
        app.row("stq:ingest-steward:ingest-2").press()
        XCTAssertTrue(app.buttons["Chat"].waitForExistence(timeout: 60))
        app.buttons["Chat"].press()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
    }
    func testStewardReplyCarriesACondition() {
        app.row("stq:ingest-steward:ingest-2").press()
        app.buttons["Reply (letter, condition)"].press()
        // The condition's field takes the keyboard as the sheet opens, and an iPad's sheet rises above it: the letter is
        // chosen once the keyboard is up, where the sheet rests.
        XCTAssertTrue(app.waitForTheKeyboard(timeout: 60))
        app.buttons["A"].press(); app.textFields["condition"].press(); app.textFields["condition"].typeText("only after 18:00")
        app.buttons["Send"].press()
        XCTAssertTrue(app.staticTexts["Answered A · ingest-steward"].waitForExistence(timeout: 60))
    }
}
