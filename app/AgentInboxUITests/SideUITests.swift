import XCTest

@MainActor
final class SideUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    func testPaneReadsOnly() {
        app.row("qna:2b3b5c56de32").press(); app.buttons["pane-button"].press()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'make test'")).firstMatch.waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Copy"].exists && app.textFields.count == 0 && app.textViews.count == 0)
    }
    func testHealthAndRouterReview() {
        app.buttons["freshness"].press()
        // The health view is the whole snapshot, about five screens on an iPhone, and a list has no cell below its fold: the
        // reconciliation, then "This device" past it, are reached by swiping the view up, and the router copy's Review back
        // down (the swipe-to-reach rule of Tasks 34 and 35). The iPad shows it in its detail column, beside the stream.
        let reconciliation = app.staticTexts["Discord pages today: 142 · in the app: 142 · menus not read by the scanner: 1"]
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        for _ in 0..<6 where !reconciliation.exists { app.swipeTheDetail(up: true) }
        XCTAssertTrue(reconciliation.waitForExistence(timeout: 60))
        for _ in 0..<3 where !app.staticTexts["software"].exists { app.swipeTheDetail(up: true) }
        XCTAssertTrue(app.staticTexts["software"].exists)
        for _ in 0..<6 where !app.buttons["Review router"].exists { app.swipeTheDetail(up: false) }
        app.buttons["Review router"].press()
        XCTAssertTrue(app.staticTexts["fix(discord): route contextual prose questions into source discussions"].waitForExistence(timeout: 60) && app.buttons["Approve"].exists)
    }
    /// F19 and F22 (as amended): a health block with the nulls C10.1 allows, which `health-nulls` serves, shows a dash for
    /// each, the gateway's commit, whether the scanner's last pass succeeded and how long it has been silent among them.
    func testTheHealthBlocksNullsShowAsADash() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "health-nulls", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.buttons["freshness"].press()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        let dash = app.staticTexts.matching(NSPredicate(format: "label == %@", "\u{2014}"))
        XCTAssertTrue(dash.firstMatch.waitForExistence(timeout: 60))
        XCTAssertGreaterThanOrEqual(dash.count, 3)
    }
    /// F2: an alarm the device raised stands in the freshness line as its second segment, and the health view the line opens
    /// shows it first, with Acknowledge, which takes it out of both.
    func testAStandingAlarmShowsInTheFreshnessLineAndFirstInHealth() {
        app.terminate()
        app.launchArguments = [
            "-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AIFixtureAlarm", "YES",
        ]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        XCTAssertEqual(app.buttons["freshness"].label, "Live · synced 0 s ago · 1 alarm · clio unreachable 1h")
        app.buttons["freshness"].press()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        let alarm = app.descendants(matching: .any).matching(identifier: "alarm-stranger:6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b")
            .firstMatch
        // First in the view: on screen as it opens, with no swipe, above the gateway's section.
        XCTAssertTrue(alarm.waitForExistence(timeout: 60) && alarm.isHittable)
        XCTAssertTrue(app.staticTexts["Alarms"].exists)
        alarm.buttons["Acknowledge"].press()
        XCTAssertTrue(alarm.waitForNonExistence(timeout: 60))
        app.backOnTheStack()
        XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.buttons["freshness"].label, "Live · synced 0 s ago · clio unreachable 1h")
    }
    /// CC-66: a notifier that is `ok` and limited to summaries, which `notifier-limited` serves, says so in the freshness
    /// line, after the hosts, with the day's count against its limit (C10.2).
    func testALimitedNotifierShowsInTheFreshnessLine() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "notifier-limited", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        XCTAssertEqual(app.buttons["freshness"].label, "Live · synced 0 s ago · clio unreachable 1h · Notifications limited to summaries: 312 of 500 today")
    }
    func testConductorsAndSettings() {
        app.openFleet()
        app.buttons["conductor-director"].press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        if app.showsColumns {
            // The iPad shows the conductors in the stream's place, and the sidebar's Inbox brings the stream back.
            app.staticTexts.matching(identifier: "sidebar-inbox").firstMatch.press()
        } else {
            app.backOnTheStack(); app.backOnTheStack()
        }
        app.buttons["more-menu"].press(); app.menuEntry("Settings").press()
        XCTAssertTrue(app.staticTexts["Hold 3 s"].waitForExistence(timeout: 60))
        app.steppers.buttons["Increment"].press(); XCTAssertTrue(app.staticTexts["Hold 4 s"].exists)
    }

    // MARK: Beyond the brief

    /// The pane's text, as `pane.json` gives it for every session.
    private var paneText: XCUIElement {
        app.staticTexts["pane-text"]
    }

    /// The needs-the-pane bar's Pane opens the pane of the item's session, as the navigation bar's does (ruling on Task 33's
    /// pane buttons, Task 35b). The bar's button is the one that is not the navigation bar's.
    func testTheNeedsThePaneBarOpensThePane() {
        app.row("qna:9f3c0d1e2a4b").press()
        XCTAssertTrue(app.staticTexts["Answer in the pane"].waitForExistence(timeout: 60))
        app.buttons.matching(NSPredicate(format: "label == 'Pane' AND identifier != 'pane-button'")).firstMatch.press()
        XCTAssertTrue(paneText.waitForExistence(timeout: 60))
        XCTAssertEqual(paneText.label, "$ make test\nok  42 tests")
    }

    /// A chat that takes no text has the needs-the-pane bar, whose Pane opens the pane of the chat's session (ruling on Task
    /// 33's pane buttons, Task 35b). The page's chat is the rest run's third row, below the fold of an iPhone's stream.
    func testAChatsPaneOpensThePane() {
        let page = app.row("page:fedcba9876543210fedcba9876543210")
        for _ in 0..<3 where !page.exists { app.swipeTheList(up: true) }
        page.press()
        XCTAssertTrue(app.staticTexts["Answer in the pane"].waitForExistence(timeout: 60))
        app.buttons["Pane"].press()
        XCTAssertTrue(paneText.waitForExistence(timeout: 60))
    }

    /// The row's Open pane, in its long-press menu, opens the pane over the stream (§5.6).
    func testARowsOpenPaneOpensThePane() {
        app.row("qna:2b3b5c56de32").openMenu()
        XCTAssertTrue(app.menuEntry("Open pane").waitForExistence(timeout: 60))
        app.menuEntry("Open pane").press()
        XCTAssertTrue(paneText.waitForExistence(timeout: 60) && app.buttons["Copy"].exists)
    }

    /// The pane opened over an item, then closed, leaves the pager on that item, which takes its answer, and Back then leaves
    /// the pager for the stream: the pager keeps the item open under the pane, and closes the item it shows only once it has
    /// gone (review 1 of Task 36). The time log's records cannot be read from here, and the fixtures' clock stands still;
    /// `aLookAtThePaneBeforeAnAnswerLeavesOneRecord` holds the calls the pager makes. On an iPad the pane opens over the item
    /// in the detail column, and the stream stays beside them.
    func testThePaneOverAnItemGoesBackToItForItsAnswer() {
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        app.buttons["pane-button"].press()
        XCTAssertTrue(paneText.waitForExistence(timeout: 60))
        app.navigationBars["Pane"].buttons["BackButton"].press()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["1 of 11"].exists)
        app.buttons["option-1"].press()
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 60))
        app.backOnTheStack()
        XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 60))
    }

    /// The pane forgets its text when the app goes to the background, which ends its reads, and reads again when the app comes
    /// back (C1.6, §13.13; ruling on Task 28's pane, Task 30b): the text is there again once the app is in front, from a read
    /// made since, whose `as of` is later than the last one shown before (ruling on Task 36's pane test; the fake's captures
    /// follow each other by a second at least though fixture mode's clock stands still).
    func testThePaneReadsAgainWhenTheAppComesBack() throws {
        try XCTSkipIf(onTheMac, "the Mac has no Home button")
        app.row("qna:2b3b5c56de32").press(); app.buttons["pane-button"].press()
        XCTAssertTrue(paneText.waitForExistence(timeout: 60))
        let asOf = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'as of '")).firstMatch
        XCTAssertTrue(asOf.waitForExistence(timeout: 60))
        let before = asOf.label
        #if !targetEnvironment(macCatalyst)
        XCUIDevice.shared.press(.home)
        #endif
        app.activate()
        XCTAssertTrue(paneText.waitForExistence(timeout: 60))
        let later = NSPredicate(format: "label BEGINSWITH 'as of ' AND label > %@", before)
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: later, evaluatedWith: asOf)], timeout: 60), .completed)
    }

    /// A steward's Digest is a held write with no item: the strip says so, with its Undo (C3.4, §6.6). The director has none.
    func testAStewardsDigestIsHeldWithItsUndo() {
        app.openFleet()
        XCTAssertTrue(app.staticTexts["nix-steward"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.buttons.matching(identifier: "Digest").count, 1)
        app.buttons["Digest"].press()
        XCTAssertTrue(app.staticTexts["Digest · nix-steward"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
    }

    /// The builds' review (§14.3): its commit as hera listed it, and its one diff, as sent. The fixture's diff is altered, so
    /// no Approve is offered, and C11.1's `review_altered` line says that hera's terminal approves it (F5).
    func testTheBuildsReviewShowsItsCommitAndItsDiff() {
        app.buttons["freshness"].press()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        for _ in 0..<6 where !app.buttons["Review builds"].exists { app.swipeTheDetail(up: true) }
        app.buttons["Review builds"].press()
        XCTAssertTrue(app.staticTexts["app: note how to regenerate the project after editing project.yml"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'diff --git a/app/README.md b/app/README.md'")).firstMatch.exists)
        XCTAssertTrue(app.staticTexts["e4a6c8b"].exists)
        XCTAssertTrue(app.staticTexts["Masked or invisible content in the diff: approve it at hera's terminal."].exists)
        XCTAssertFalse(app.buttons["Approve"].exists)
        XCTAssertFalse(app.staticTexts["Diff truncated at 256 KiB"].exists)
    }

    /// Opens the router copy's review from the health view.
    private func openTheRouterReview() {
        app.buttons["freshness"].press()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        for _ in 0..<6 where !app.buttons["Review router"].exists { app.swipeTheDetail(up: true) }
        app.buttons["Review router"].press()
        XCTAssertTrue(app.buttons["Approve"].waitForExistence(timeout: 60))
    }

    /// Approve asks about the review's head by its first 7 hex before anything goes (§12.1, C3.5): the fixture's head is a
    /// commit outside the six files, which the review lists no row for (F5). Its closing, Cancel, sends nothing: the commit
    /// is still listed and Approve still offered, as they would not be once hera took an approval (M19).
    func testApproveAsksAboutTheCommitFirst() {
        openTheRouterReview()
        app.buttons["Approve"].press()
        XCTAssertTrue(app.staticTexts["Approve 9e8d7c6?"].waitForExistence(timeout: 60))
        // A sheet or a popover, as iOS 26 draws it, which has no Cancel: a tap outside closes it (as in HistoryUITests).
        if app.buttons["Cancel"].exists { app.buttons["Cancel"].press() } else { app.otherElements["PopoverDismissRegion"].press() }
        XCTAssertTrue(app.staticTexts["Approve 9e8d7c6?"].waitForNonExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Approve"].exists)
        XCTAssertTrue(app.staticTexts["fix(discord): route contextual prose questions into source discussions"].exists)
        XCTAssertTrue(app.staticTexts["2f9b1d6"].exists)
    }

    /// The dialog's own Approve approves the head, and the review, read again, lists what is left: nothing, so the commit
    /// row and Approve go (F5, M19, M45).
    func testApprovingTheHeadLeavesNothingToReview() {
        openTheRouterReview()
        app.buttons["Approve"].press()
        XCTAssertTrue(app.staticTexts["Approve 9e8d7c6?"].waitForExistence(timeout: 60))
        // iOS 26 may draw the dialog's button more than once, as a sheet's and its popover's: the first is tapped. The
        // Mac's dialog is its own alert, whose button carries the word as its title and none of the app's identifiers.
        if onTheMac {
            app.sheets.buttons["Approve"].firstMatch.press()
        } else {
            app.buttons.matching(identifier: "confirm-approve").firstMatch.press()
        }
        XCTAssertTrue(app.staticTexts["fix(discord): route contextual prose questions into source discussions"].waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Approve"].exists)
        XCTAssertFalse(app.staticTexts["2f9b1d6"].exists)
    }
}
