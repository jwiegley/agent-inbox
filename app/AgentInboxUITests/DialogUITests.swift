import XCTest

/// Phase 2A's dialog, on the fixture `dialog-basic`.
@MainActor
final class DialogUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "dialog-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    /// The health view's router copy names the capabilities the approved copy carries (C10.1, C11.7): `dialog-basic`'s carries
    /// all four. The router copy is below the fold on an iPhone, reached by swiping the view up.
    func testHealthShowsTheCopysCapabilities() {
        app.buttons["freshness"].tap()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        let label = app.staticTexts["Capabilities"]
        for _ in 0..<6 where !label.exists { app.swipeTheDetail(up: true) }
        XCTAssertTrue(label.waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["R1 R2 R6 R8"].exists)
    }
}
