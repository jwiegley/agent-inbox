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
            XCTAssertTrue(app.cells["row-qna:2b3b5c56de32"].waitForExistence(timeout: 10))
            let rows = [app.cells["row-chat:48d63b54-1793914207"], app.cells["row-page:fedcba9876543210fedcba9876543210"]]
            for _ in 0..<3 where !rows.allSatisfy(\.exists) { app.swipeUp() }
            XCTAssertTrue(app.cells["row-chat:48d63b54-1793914207"].waitForExistence(timeout: 10))
            return app
        }
    }
    func testChipsComposerAndNext() {
        app.cells["row-chat:48d63b54-1793914207"].tap()
        XCTAssertTrue(app.buttons["chip-Yes"].waitForExistence(timeout: 5) && app.buttons["done-for-now"].exists)
        // The composer is a vertical text field, which XCUITest types as a text field, though a text view draws it.
        app.textFields["composer"].tap(); app.textFields["composer"].typeText("Yes, migrate it.")
        app.buttons["send"].tap()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 5))
    }
    func testProsePagesNeedThePane() {
        app.cells["row-page:fedcba9876543210fedcba9876543210"].tap()
        XCTAssertTrue(app.staticTexts["Answer in the pane"].waitForExistence(timeout: 5) && app.buttons["Pane"].exists)
    }
}
