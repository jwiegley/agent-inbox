import XCTest

final class LaunchUITests: XCTestCase {
    @MainActor
    func testLaunchShowsTheStreamsTitle() {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        XCTAssertTrue(app.staticTexts["Inbox 11 · 2 on clio"].waitForExistence(timeout: 60))
    }

    /// A store that cannot open leaves the app running with its line in the window, not an empty one (review 1 of Task 30b).
    @MainActor
    func testAStoreThatCannotOpenSaysSo() {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", "unopenable", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        XCTAssertTrue(app.staticTexts["Store could not open: tries again at the app's next launch"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.state, .runningForeground)
    }
}
