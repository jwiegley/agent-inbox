import XCTest

final class LaunchUITests: XCTestCase {
    @MainActor
    func testLaunchReadsTheBuildCommit() {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launch()
        XCTAssertTrue(app.staticTexts["build-commit"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.staticTexts["build-commit"].label, "dev")
    }
}
