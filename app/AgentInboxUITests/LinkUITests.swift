import XCTest

/// Links (C7.1): each one opens what it names, though the app's route already names it (review 1 of Task 32): an item's link
/// again after John went back from the item, or on an iPad went from it to another row, and the stream's while he is in an
/// item he opened from its row.
@MainActor
final class LinkUITests: XCTestCase {
    func testAnItemsLinkOpensItAgainAfterBack() {
        let app = launched()
        let link = URL(string: "agentinbox://item/2805c8d5d9dfcc11")!
        XCUIDevice.shared.system.open(link)
        let item = app.navigationBars["ares-pipeline"]
        XCTAssertTrue(item.waitForExistence(timeout: 10))
        if app.showsColumns {
            // The iPad's stream stays beside the item: John goes from it by opening another row.
            app.row("qna:4a5b6c7d8e9f").tap()
        } else {
            item.buttons["BackButton"].tap()
        }
        XCTAssertTrue(item.waitForNonExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 5))
        XCUIDevice.shared.system.open(link)
        XCTAssertTrue(item.waitForExistence(timeout: 10))
    }

    func testTheStreamsLinkLeavesAnItemOpenedFromItsRow() {
        let app = launched()
        app.row("qna:2b3b5c56de32").tap()
        let item = app.navigationBars["ares-pipeline"]
        XCTAssertTrue(item.waitForExistence(timeout: 5))
        XCUIDevice.shared.system.open(URL(string: "agentinbox://stream")!)
        XCTAssertTrue(item.waitForNonExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 5))
    }

    /// The app on `stream-basic`, its stream shown.
    private func launched() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 10))
        return app
    }
}
