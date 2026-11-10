import XCTest

extension XCUIApplication {
    /// The stream's row of the item `id`: the row's own element, which carries the identifier `row-<id>`, whatever its type,
    /// rather than the list's cell, which SwiftUI gives no identifier (ruling on Task 32's row queries, Task 35b).
    @MainActor
    func row(_ id: String) -> XCUIElement {
        descendants(matching: .any).matching(identifier: "row-\(id)").firstMatch
    }
}

@MainActor
final class StreamUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
            return app
        }
    }
    func testRunsHeadersFreshnessAndRows() {
        XCTAssertTrue(app.staticTexts["Inbox 11 · 2 on clio"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].exists && app.staticTexts["THE REST 4"].exists)
        XCTAssertEqual(app.buttons["freshness"].label, "Live · synced 0 s ago · clio unreachable 1h")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").label.hasPrefix("Poll, blocking, ares-pipeline, on hera, 11 minutes ago."))
    }
    /// The menu closes by a tap outside it, near the top of the screen, which answers nothing; and the second menu offers no
    /// answer, the strip's `Answered …` aside (ruling on Task 32's menu test, Task 35b).
    func testMenusOfferWhatSwipesOffer() {
        app.row("qna:2b3b5c56de32").press(forDuration: 1.2)
        XCTAssertTrue(app.buttons["Answer 1: File (2) only, recommended"].waitForExistence(timeout: 5))
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).tap()
        XCTAssertTrue(app.buttons["Answer 1: File (2) only, recommended"].waitForNonExistence(timeout: 5))
        app.row("qna:4a5b6c7d8e9f").press(forDuration: 1.2)
        XCTAssertTrue(app.buttons["Open"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Answer '")).firstMatch.exists)
    }
    /// Chat is in the menu of a steward's question, where hera has a chat to open for it, and opens that chat.
    func testChatOnAStewardsRowOpensTheStewardsChat() {
        XCTAssertTrue(app.row("stq:ingest-steward:ingest-2").waitForExistence(timeout: 10))
        app.row("stq:ingest-steward:ingest-2").press(forDuration: 1.2)
        XCTAssertTrue(app.buttons["Chat"].waitForExistence(timeout: 5))
        app.buttons["Chat"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 5))
    }
    /// While the scene is not active, as when Control Center comes down over it, a cover hides the window, the Positron row's
    /// text drawn under it, which the screen drops only at `.background` (C1.6; ruling on Task 32's cover, Task 35b). Control
    /// Center comes down from the top right on an iPhone and an iPad alike, where a drag from the iPad's top centre, or left
    /// of it, left its scene active in the iOS 26.4.1 Simulator.
    func testTheWindowIsCoveredWhileItsSceneIsNotActive() {
        let positron = app.row("qna:7d0e4b1c9a2f")
        let drawn = NSPredicate(format: "label CONTAINS 'Retry the shard on gpu-7?'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: drawn, evaluatedWith: positron)], timeout: 10), .completed)
        let cover = app.descendants(matching: .any).matching(identifier: "inactive-cover").firstMatch
        XCTAssertFalse(cover.exists)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.001))
            .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.7)))
        XCTAssertTrue(cover.waitForExistence(timeout: 5))
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertTrue(cover.waitForNonExistence(timeout: 10))
    }
    func testFilterBarNamesWhatItHides() {
        app.buttons["more-menu"].tap(); app.buttons["Filter"].tap()
        app.buttons["host-andoria-08"].tap(); app.buttons["Done"].tap()
        XCTAssertTrue(app.buttons["Filtered: andoria-08 · 9 hidden (5 blocking) · Clear"].waitForExistence(timeout: 5))
        app.buttons["Filtered: andoria-08 · 9 hidden (5 blocking) · Clear"].tap()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 5))
    }
}
