import UIKit
import XCTest

/// Phase 2B's details, on the fixture `fleet-basic`: a session's, opened from the header of an item it asks (§10.6, §10.7).
@MainActor
final class FleetDetailUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    /// Opens the item of ares-pipeline, and its session's detail by the item's header. From AX3 up the pinned panel may cover
    /// the item's text, at the largest size all of it, and offers Context (§6.2): the header in reach is then the Context
    /// sheet's. The sheet's text begins 16 pt under its bar with the header, at least 44 pt tall, so the tap is made there,
    /// 38 pt under the bar, whichever of the two headers a query would name first.
    private func openAresDetail() {
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.buttons["item-header"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        if app.buttons["Context"].exists {
            app.buttons["Context"].tap()
            let bar = app.navigationBars["Context"]
            XCTAssertTrue(bar.waitForExistence(timeout: 60))
            bar.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 1)).withOffset(CGVector(dx: 40, dy: 38)).tap()
        } else {
            app.buttons["item-header"].tap()
        }
        XCTAssertTrue(app.staticTexts["session-word"].waitForExistence(timeout: 60))
    }

    /// §10.7: from an item, the session's name in the header opens its detail in one tap.
    func testAnItemsHeaderOpensItsSessionsDetail() {
        openAresDetail()
        XCTAssertEqual(app.staticTexts["session-word"].label, "Needs you")
        XCTAssertEqual(app.staticTexts["session-reason"].label, "1 waiting on you")
        XCTAssertEqual(app.staticTexts["session-title"].label, "ares-pipeline")
        XCTAssertTrue(app.navigationBars["ares-pipeline"].exists)
        XCTAssertTrue(app.staticTexts["Last response 14:08"].waitForExistence(timeout: 60))
        // The last response is Markdown (Task 8b): its table's cell is a text of its own, not a line of pipes.
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "session-last-response").firstMatch.exists)
        XCTAssertTrue(app.staticTexts["rewrites the index"].exists && app.staticTexts["about 4 min"].exists)
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS '|---|'")).firstMatch.exists)
        XCTAssertTrue(app.staticTexts["Open items"].exists && app.buttons["option-1"].exists)
    }

    /// §10.6: its open items with their answer bars; an answer shows the strip with its Undo.
    func testAnOpenItemIsAnsweredFromTheDetail() {
        openAresDetail()
        app.buttons["option-1"].tap()
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists && app.staticTexts["session-word"].exists)
    }

    /// The detail lies over its item, on the iPhone's stack and in the iPad's detail column alike (§10.7): Back goes back to
    /// the item, which the pager under it still shows. On the iPad the stream beside it keeps the item's row selected
    /// meanwhile, the pass going on from where it was.
    func testTheDetailLiesOverItsItem() {
        openAresDetail()
        if app.showsColumns { XCTAssertTrue(app.row("qna:2b3b5c56de32").isSelected) }
        app.navigationBars.buttons["BackButton"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["session-word"].waitForNonExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["item-question"].label, "Write the migration for file (2) only, or both?")
        if app.showsColumns { XCTAssertTrue(app.row("qna:2b3b5c56de32").isSelected) }
    }

    /// §11: on the detail P opens the pane and C the chat, as its buttons do, in the iPad's detail column too, where the
    /// detail, the screen on top there, holds the keys and the stream beside it does not. The chat lies over the detail
    /// and opens the pane over itself in its turn, and Back from each goes back to the screen under it, down to the item.
    func testTheKeysPAndCOpenThePaneAndTheChat() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
        let back = app.navigationBars.buttons["BackButton"].firstMatch
        openAresDetail()
        app.typeKey("p", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        back.tap()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        app.typeKey("p", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        back.tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["pane-text"].waitForNonExistence(timeout: 60))
        back.tap()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.textFields["composer"].waitForNonExistence(timeout: 60))
        back.tap()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["session-word"].waitForNonExistence(timeout: 60))
    }

    /// §10.6, ruling 1: Chat by the direct route, and the pane read-only.
    func testChatAndPaneOpenFromTheDetail() {
        openAresDetail()
        XCTAssertGreaterThanOrEqual(app.buttons["session-chat"].frame.height, 44)
        XCTAssertGreaterThanOrEqual(app.buttons["session-pane"].frame.height, 44)
        app.buttons["session-pane"].tap()
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        // The pane lies over the detail on the iPhone's stack and in the iPad's detail column alike.
        app.navigationBars.buttons["BackButton"].firstMatch.tap()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        app.buttons["session-chat"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
    }

    /// The text grows with Dynamic Type and the word stays whole (§15).
    func testAtTheLargestTextTheWordAndReasonStayWhole() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument is not yet tried on the Mac (README, the Mac's runbook)")
        app.terminate()
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        openAresDetail()
        XCTAssertEqual(app.staticTexts["session-word"].label, "Needs you")
        XCTAssertEqual(app.staticTexts["session-reason"].label, "1 waiting on you")
        XCTAssertGreaterThan(app.staticTexts["session-word"].frame.height, 30)
    }
}
