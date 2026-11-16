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
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    /// Opens the item of ares-pipeline, and its session's detail by the item's header. From AX3 up the pinned panel may cover
    /// the item's text, at the largest size all of it, and offers Context (§6.2): the header in reach is then the Context
    /// sheet's, which is asked for inside the sheet (`context-sheet`), since the screen under it has a header of the
    /// same name.
    private func openAresDetail() {
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.buttons["item-header"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        if app.buttons["Context"].exists {
            app.buttons["Context"].press()
            let sheet = app.descendants(matching: .any).matching(identifier: "context-sheet").firstMatch
            XCTAssertTrue(sheet.waitForExistence(timeout: 60))
            sheet.buttons["item-header"].press()
        } else {
            app.buttons["item-header"].press()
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
        // What the head draws beside them: the host and the age since the session's last activity; and, the listing
        // being fresh, no `as of`.
        XCTAssertEqual(app.staticTexts["session-host"].label, "hera")
        XCTAssertEqual(app.staticTexts["session-age"].label, "11m")
        XCTAssertFalse(app.staticTexts["session-as-of"].exists || app.staticTexts["session-line"].exists)
        XCTAssertTrue(app.staticTexts["Last response 14:08"].waitForExistence(timeout: 60))
        // The last response is Markdown (Task 8b): its table's cell is a text of its own, not a line of pipes.
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "session-last-response").firstMatch.exists)
        XCTAssertTrue(app.staticTexts["rewrites the index"].exists && app.staticTexts["about 4 min"].exists)
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS '|---|'")).firstMatch.exists)
        XCTAssertTrue(app.staticTexts["Open items"].exists && app.buttons["option-1"].exists)
    }

    /// §10.6: its open items with their answer bars; an answer shows the strip with its Undo. The panel then reads how
    /// the answer stands and offers no Next: nothing follows a panel on a detail, and a button there would do nothing
    /// (the ruling on F5 of the dashboard's whole-branch review).
    func testAnOpenItemIsAnsweredFromTheDetail() {
        openAresDetail()
        app.buttons["option-1"].press()
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists && app.staticTexts["session-word"].exists)
        XCTAssertTrue(app.buttons["option-1"].waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Next"].exists)
    }

    /// The detail lies over its item, on the iPhone's stack and in the iPad's detail column alike (§10.7): Back goes back to
    /// the item, which the pager under it still shows. On the iPad the stream beside it keeps the item's row selected
    /// meanwhile, the pass going on from where it was.
    func testTheDetailLiesOverItsItem() {
        openAresDetail()
        if app.showsColumns { XCTAssertTrue(becomesSelected(app.row("qna:2b3b5c56de32"))) }
        app.navigationBars.buttons["BackButton"].firstMatch.press()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["session-word"].waitForNonExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["item-question"].label, "Write the migration for file (2) only, or both?")
        if app.showsColumns { XCTAssertTrue(becomesSelected(app.row("qna:2b3b5c56de32"))) }
    }

    /// Whether `row` reads selected within 60 s: at once on an iPad; on the Mac its row read unselected for a moment as
    /// the detail opened over its item and as Back left it, and selected within two seconds (seen on hera).
    private func becomesSelected(_ row: XCUIElement) -> Bool {
        let selected = expectation(for: NSPredicate(format: "isSelected == YES"), evaluatedWith: row)
        return XCTWaiter.wait(for: [selected], timeout: 60) == .completed
    }

    /// §11: on the detail P opens the pane and C the chat, as its buttons do, in the iPad's detail column too, where the
    /// stream beside the detail holds the keys and its C and P come to the session the detail shows (the ruling on F7
    /// of the dashboard's whole-branch review). The chat lies over the detail, holds the keys itself,
    /// and opens the pane over itself in its turn, and Back from each goes back to the screen under it, down to the item.
    func testTheKeysPAndCOpenThePaneAndTheChat() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
        let back = app.navigationBars.buttons["BackButton"].firstMatch
        openAresDetail()
        app.typeKey("p", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        back.press()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        app.typeKey("p", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        back.press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["pane-text"].waitForNonExistence(timeout: 60))
        back.press()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.field("composer").waitForNonExistence(timeout: 60))
        back.press()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["session-word"].waitForNonExistence(timeout: 60))
    }

    /// §10.6, ruling 1: Chat by the direct route, and the pane read-only.
    func testChatAndPaneOpenFromTheDetail() {
        openAresDetail()
        XCTAssertGreaterThanOrEqual(app.buttons["session-chat"].frame.height, hitTarget)
        XCTAssertGreaterThanOrEqual(app.buttons["session-pane"].frame.height, hitTarget)
        app.buttons["session-pane"].press()
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        // The pane lies over the detail on the iPhone's stack and in the iPad's detail column alike.
        app.navigationBars.buttons["BackButton"].firstMatch.press()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        app.buttons["session-chat"].press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
    }

    /// The text grows with Dynamic Type (§15): at the largest size the detail still opens, by the Context sheet's
    /// header, reads its word and its reason, and draws the word taller than a line of the default size. A label reads
    /// whole however its text is drawn, so this shows the growth and not that nothing is cut.
    func testAtTheLargestTextTheDetailOpensAndItsWordIsDrawnLarger() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument does not take on the Mac, which draws at its own text size (tried on hera, 2026-11-16; README)")
        app.terminate()
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        openAresDetail()
        XCTAssertEqual(app.staticTexts["session-word"].label, "Needs you")
        XCTAssertEqual(app.staticTexts["session-reason"].label, "1 waiting on you")
        XCTAssertGreaterThan(app.staticTexts["session-word"].frame.height, 30)
    }

    /// Opens the question of nix-steward, and the steward's detail by the item's header.
    private func openStewardDetail() {
        app.row("stq:nix-steward:nix-4").press()
        XCTAssertTrue(app.buttons["item-header"].waitForExistence(timeout: 60))
        app.buttons["item-header"].press()
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60))
    }

    /// §10.5: STATUS's fields, the purpose, the members and the newest decisions.
    func testAStewardsDetailShowsItsStatusMembersAndDecisions() {
        openStewardDetail()
        XCTAssertTrue(app.navigationBars["nix-steward"].exists)
        let status = app.descendants(matching: .any).matching(identifier: "steward-status").firstMatch
        XCTAssertTrue(status.label.contains("tick 15 · open 6 · active 2 · last post 19m ago"))
        XCTAssertTrue(status.label.contains("Needs you") && status.label.contains("1 waiting on you") && status.label.contains("+nix-config"))
        // In the screen's order, top to bottom, so that each swipe only goes on down: the purpose's own text under its
        // heading, and each decision's option under its line.
        for text in ["Purpose", "Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, 20261102T180000Z)",
                     "Open questions", "Members", "nix-1 · hera · claude", "ares-1 · andoria-08 · claude", "Decisions",
                     "D-7 21:40Z · nix-4 A · by John", "pin", "D-6 19:05Z · by steward default", "hold the rollout until Monday"] {
            let found = app.staticTexts[text]
            for _ in 0..<4 where !found.exists { app.swipeTheDetail(up: true) }
            XCTAssertTrue(found.exists, text)
        }
    }

    /// §10.5: its open questions with their answer bars inline; once answered, its panel offers no Next (F5).
    func testAStewardsOpenQuestionIsAnsweredInItsDetail() {
        openStewardDetail()
        let option = app.buttons["option-A"]
        for _ in 0..<4 where !option.exists { app.swipeTheDetail(up: true) }
        option.press()
        XCTAssertTrue(app.staticTexts["Answered A · nix-steward"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
        XCTAssertTrue(option.waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Next"].exists)
    }

    /// RR1 of the first runs on the development gateway: the steward's answer given inline is `Sent` when its hold
    /// ends and `✓ Applied` once the steward's turn has come, and the strip says so on the detail, where John gave it.
    /// The launch has the fixture's gateway tick (`-AIFixtureTicks`), so that the hold falls due and the steward
    /// applies the letter; the app's clock stays frozen, so the line stays on the strip once it is there.
    func testAStewardsInlineAnswerReadsAppliedOnceTheStewardHasAppliedIt() {
        app.terminate()
        app.launchArguments += ["-AIFixtureTicks", "YES"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        openStewardDetail()
        let option = app.buttons["option-A"]
        for _ in 0..<4 where !option.exists { app.swipeTheDetail(up: true) }
        option.press()
        XCTAssertTrue(app.staticTexts["✓ Applied"].waitForExistence(timeout: 120))
        XCTAssertFalse(app.buttons["Undo"].exists)
        XCTAssertTrue(option.waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Next"].exists)
    }

    /// F6 of the dashboard's whole-branch review: a Reply sheet opened on a personal question from a detail stays open
    /// across a purge, with the letter picked and the condition typed. The app leaves the front, which empties the
    /// fleet's model and with it everything the detail draws of the fleet; the question's panel stays, by its id, and
    /// its sheet with it (`InboxApp.sheetClosesAtPurge(on:)` closes a Positron item's alone).
    func testAStewardsReplySheetKeepsItsLetterAndConditionAcrossAPurge() throws {
        try XCTSkipIf(onTheMac, "the Mac has no Home button: its purges are the runbook's (README, rows L4 and L21)")
        openStewardDetail()
        let reply = app.buttons["Reply (letter, condition)"]
        for _ in 0..<4 where !reply.isHittable { app.swipeTheDetail(up: true) }
        reply.press()
        let condition = app.field("condition")
        XCTAssertTrue(condition.waitForExistence(timeout: 60))
        let letter = app.segmentedControls.buttons["A"]
        letter.press()
        condition.press(); condition.typeText("only on hera")
        XCTAssertEqual(condition.value as? String, "only on hera")
        #if !targetEnvironment(macCatalyst)
        XCUIDevice.shared.press(.home)
        #endif
        XCTAssertTrue(app.wait(for: .runningBackground, timeout: 60) || app.wait(for: .runningBackgroundSuspended, timeout: 60))
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 60))
        XCTAssertTrue(condition.waitForExistence(timeout: 60), "the sheet closed at the purge")
        XCTAssertEqual(condition.value as? String, "only on hera")
        XCTAssertTrue(letter.isSelected, "the letter was lost at the purge")
        // Under the sheet the detail, emptied at the purge, is read again.
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60), "the detail was not read again")
        // The sheet still answers: Send takes the letter and the condition to the strip.
        app.buttons["Send"].press()
        XCTAssertTrue(app.staticTexts["Answered A · nix-steward"].waitForExistence(timeout: 60))
    }

    /// Ruling 11: the typed Digest stays as built, and DIGEST.md is read only when John asks.
    func testDigestIsHeldAndDigestMdIsReadOnRequest() {
        openStewardDetail()
        let read = app.buttons["steward-read-digest"]
        for _ in 0..<6 where !read.isHittable { app.swipeTheDetail(up: true) }
        // One query for the negative and the positive: a text that only contains the words is found by both.
        let digest = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Two workers idle.'")).firstMatch
        XCTAssertFalse(digest.exists)
        read.press()
        XCTAssertTrue(digest.waitForExistence(timeout: 60))
        app.buttons["steward-digest"].press()
        XCTAssertTrue(app.staticTexts["Digest · nix-steward"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
    }

    /// §10.6, §11: Chat by the direct route from a steward's detail, at least 44 pt tall (§15); and the key C does what the
    /// button does, in the iPad's detail column, where the detail holds the keys.
    func testChatOpensFromAStewardsDetail() {
        openStewardDetail()
        XCTAssertGreaterThanOrEqual(app.buttons["steward-chat"].frame.height, hitTarget)
        app.buttons["steward-chat"].press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        guard UIDevice.current.userInterfaceIdiom == .pad else { return }
        app.navigationBars.buttons["BackButton"].firstMatch.press()
        XCTAssertTrue(app.buttons["steward-chat"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.field("composer").waitForNonExistence(timeout: 60))
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
    }

    /// C1.6, §13.13: the detail holds no DIGEST.md of its own, so the purge as the app leaves the front, which empties the
    /// fleet's model, leaves none on screen; back in front the detail is read again, and DIGEST.md only when John asks.
    func testAPurgeLeavesNoDigestOnScreen() throws {
        try XCTSkipIf(onTheMac, "the Mac has no Home button: its purges are the runbook's (README, rows L4 and L21)")
        openStewardDetail()
        let read = app.buttons["steward-read-digest"]
        for _ in 0..<6 where !read.isHittable { app.swipeTheDetail(up: true) }
        read.press()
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
