import XCTest

final class LaunchUITests: XCTestCase {
    @MainActor
    func testLaunchShowsTheStreamsTitle() {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launch()
        XCTAssertTrue(app.staticTexts["Inbox 11 · 2 on clio"].waitForExistence(timeout: 10))
    }
}
