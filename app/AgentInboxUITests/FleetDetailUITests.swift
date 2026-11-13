import UIKit
import XCTest

/// Phase 2B's details, on the fixture `fleet-basic`: a session's, opened from the header of an item it asks (§10.6, §10.7),
/// and a steward's, opened from the header of a question of its own (§10.5).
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

    /// Opens the question of nix-steward, and the steward's detail by the item's header.
    private func openStewardDetail() {
        app.row("stq:nix-steward:nix-4").tap()
        XCTAssertTrue(app.buttons["item-header"].waitForExistence(timeout: 60))
        app.buttons["item-header"].tap()
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60))
    }

    /// §10.5: STATUS's fields, the purpose, the members and the newest decisions.
    func testAStewardsDetailShowsItsStatusMembersAndDecisions() {
        openStewardDetail()
        XCTAssertTrue(app.navigationBars["nix-steward"].exists)
        let status = app.descendants(matching: .any).matching(identifier: "steward-status").firstMatch
        XCTAssertTrue(status.label.contains("tick 15 · open 6 · active 2 · last post 19m ago"))
        XCTAssertTrue(status.label.contains("Needs you") && status.label.contains("1 waiting on you") && status.label.contains("+nix-config"))
        // In the screen's order, top to bottom, so that each swipe only goes on down.
        for text in ["Purpose", "Open questions", "Members", "nix-1 · hera · claude", "ares-1 · andoria-08 · claude", "Decisions",
                     "D-7 21:40Z · nix-4 A · by John", "D-6 19:05Z · by steward default"] {
            let found = app.staticTexts[text]
            for _ in 0..<4 where !found.exists { app.swipeTheDetail(up: true) }
            XCTAssertTrue(found.exists, text)
        }
    }

    /// §10.5: its open questions with their answer bars inline.
    func testAStewardsOpenQuestionIsAnsweredInItsDetail() {
        openStewardDetail()
        let option = app.buttons["option-A"]
        for _ in 0..<4 where !option.exists { app.swipeTheDetail(up: true) }
        option.tap()
        XCTAssertTrue(app.staticTexts["Answered A · nix-steward"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
    }

    /// Ruling 11: the typed Digest stays as built, and DIGEST.md is read only when John asks.
    func testDigestIsHeldAndDigestMdIsReadOnRequest() {
        openStewardDetail()
        let read = app.buttons["steward-read-digest"]
        for _ in 0..<6 where !read.isHittable { app.swipeTheDetail(up: true) }
        XCTAssertFalse(app.staticTexts["Two workers idle."].exists)
        read.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Two workers idle.'")).firstMatch.waitForExistence(timeout: 60))
        app.buttons["steward-digest"].tap()
        XCTAssertTrue(app.staticTexts["Digest · nix-steward"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
    }

    /// §10.6, §11: Chat by the direct route from a steward's detail, at least 44 pt tall (§15); and the key C does what the
    /// button does, in the iPad's detail column, where the detail holds the keys.
    func testChatOpensFromAStewardsDetail() {
        openStewardDetail()
        XCTAssertGreaterThanOrEqual(app.buttons["steward-chat"].frame.height, 44)
        app.buttons["steward-chat"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        guard UIDevice.current.userInterfaceIdiom == .pad else { return }
        app.navigationBars.buttons["BackButton"].firstMatch.tap()
        XCTAssertTrue(app.buttons["steward-chat"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.textFields["composer"].waitForNonExistence(timeout: 60))
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
    }

    /// C1.6, §13.13: the detail holds no DIGEST.md of its own, so the purge as the app leaves the front, which empties the
    /// fleet's model, leaves none on screen; back in front the detail is read again, and DIGEST.md only when John asks.
    func testAPurgeLeavesNoDigestOnScreen() throws {
        try XCTSkipIf(onTheMac, "the Mac has no Home button: its purges are the runbook's (README, rows L4 and L21)")
        openStewardDetail()
        let read = app.buttons["steward-read-digest"]
        for _ in 0..<6 where !read.isHittable { app.swipeTheDetail(up: true) }
        read.tap()
        let digest = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Two workers idle.'")).firstMatch
        XCTAssertTrue(digest.waitForExistence(timeout: 60))
        #if !targetEnvironment(macCatalyst)
        XCUIDevice.shared.press(.home)
        #endif
        XCTAssertTrue(app.wait(for: .runningBackground, timeout: 60) || app.wait(for: .runningBackgroundSuspended, timeout: 60))
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 60))
        XCTAssertTrue(read.waitForExistence(timeout: 60), "the detail was not read again")
        XCTAssertTrue(digest.waitForNonExistence(timeout: 60), "DIGEST.md stayed on screen across the background")
        XCTAssertTrue(app.staticTexts["D-7 21:40Z · nix-4 A · by John"].waitForExistence(timeout: 60))
    }
}
