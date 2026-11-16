import UIKit
import XCTest

@MainActor
final class HistoryUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            XCTAssertTrue(app.row("page:0123456789abcdef0123456789abcdef").waitForExistence(timeout: 60))
            // The notices are the rest run's, which an iPhone's stream shows at its fold: the first one's row is mostly under
            // the screen's edge, where a tap does nothing, and the rest's unreachable group has no cell yet. Once the stream
            // shows, it is swiped up until the group is drawn. The iPad shows it at launch.
            for _ in 0..<3 where !app.buttons["unreachable-rest-clio"].exists { app.swipeTheList(up: true) }
            XCTAssertTrue(app.buttons["unreachable-rest-clio"].waitForExistence(timeout: 60))
            return app
        }
    }
    func testNoticeNextMarksItRead() {
        app.row("page:0123456789abcdef0123456789abcdef").press()
        app.buttons["Next"].press()
        // The strip's lines here leave off their ` · Undo` while the Undo button shows (ruling on Task 33's strip, Task 35b).
        XCTAssertTrue(app.staticTexts["Marked read · director"].waitForExistence(timeout: 60))
    }
    func testHistoryShowsTodayAndTheFooter() {
        app.openHistory()
        XCTAssertTrue(app.staticTexts["Today"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Answered 2 · 9 s"].exists)
        XCTAssertTrue(app.staticTexts["Discord pages today: 142 · in the app: 142 · menus not read by the scanner: 1"].exists)
    }
    func testNoticesBatch() {
        app.buttons["Select"].press()
        app.buttons["unreachable-rest-clio"].press()
        // The group's notice is drawn below the fold of an iPhone's stream once the group opens.
        app.swipeTheList(up: true)
        app.row("page:0123456789abcdef0123456789abcdef").press()
        // On the Mac a plain click in Select picks its row and lets go of the others, as a Mac's list does: ⌘-click adds.
        if onTheMac {
            XCTAssertTrue(app.row("page:00112233445566778899aabbccddeeff").waitForExistence(timeout: 60))
            XCUIElement.perform(withKeyModifiers: .command) { app.row("page:00112233445566778899aabbccddeeff").click() }
        } else {
            app.row("page:00112233445566778899aabbccddeeff").press()
        }
        app.buttons["Mark read"].press()
        XCTAssertTrue(app.staticTexts["Marked read: 2 notices"].waitForExistence(timeout: 60))
    }

    // MARK: Beyond the brief

    /// A notice's screen (§8.3): its text scrolls with the header and the context, and only Next is pinned, with no default
    /// to report, since a notice asks nothing; and having it open marks it read no more than scrolling it does. On an iPad the
    /// notice stays open beside the stream, its row selected and not picked.
    func testNoticeScreenHoldsItsTextAndOnlyNextIsPinned() {
        app.row("page:0123456789abcdef0123456789abcdef").press()
        XCTAssertTrue(app.staticTexts["notice-text"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["notice-text"].label, "ledger-semantics: no meaningful pane progress for 30 min")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'running 214 tests'")).firstMatch.exists)
        XCTAssertTrue(app.buttons["Next"].exists)
        XCTAssertFalse(app.staticTexts["No deadline. The session waits."].exists)
        XCTAssertFalse(app.staticTexts["item-question"].exists)
        app.swipeTheDetail(up: true)
        // A Mark read puts its strip up as the write begins, which a scroll that marked the notice read would have done by
        // the time XCTest has the app idle again after a second swipe, back down: no fixed wait decides it (M49).
        app.swipeTheDetail(up: false)
        XCTAssertTrue(app.staticTexts["notice-text"].exists)
        XCTAssertFalse(app.staticTexts["Marked read · director"].exists)
        app.backOnTheStack()
        XCTAssertTrue(app.row("page:0123456789abcdef0123456789abcdef").waitForExistence(timeout: 60))
        // Opening a notice picks nothing, nor does it leave Select on; it takes the notice's unopened dot off its row, as the item
        // screen does, though it marks it no more read: another row still has its dot.
        XCTAssertTrue(app.buttons["Select"].exists)
        XCTAssertFalse(app.buttons["Mark read"].exists)
        XCTAssertEqual(app.buttons["row-page:0123456789abcdef0123456789abcdef"].value as? String ?? "", "")
        XCTAssertEqual(app.buttons["row-chat:48d63b54-1793914207"].value as? String, "unopened")
    }

    /// Select picks notices and nothing else: a poll's row takes no pick, so Mark read, which waits for a batch of notices
    /// (`NoticeActions.canBatch`), stays off until a notice is picked; and a batch has one Undo, which brings both back.
    func testOnlyNoticesArePickedAndOneUndoBringsTheBatchBack() {
        app.buttons["Select"].press()
        XCTAssertFalse(app.buttons["Mark read"].isEnabled)
        app.row("stq:nix-steward:nix-4").press()
        XCTAssertFalse(app.buttons["Mark read"].isEnabled)
        app.row("page:0123456789abcdef0123456789abcdef").press()
        XCTAssertTrue(app.buttons["Mark read"].isEnabled)
        app.buttons["Mark read"].press()
        XCTAssertTrue(app.staticTexts["Marked read: 1 notice"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.row("page:0123456789abcdef0123456789abcdef").exists)
        XCTAssertTrue(app.buttons["Select"].exists)
        app.buttons["Undo"].press()
        XCTAssertTrue(app.row("page:0123456789abcdef0123456789abcdef").waitForExistence(timeout: 60))
    }

    // MARK: Picking outside Select (§8.3)

    /// The two notices of `stream-basic`: the director's, in the rest run, and clio's, in the rest run's unreachable group.
    private static let directorNotice = "page:0123456789abcdef0123456789abcdef"
    private static let clioNotice = "page:00112233445566778899aabbccddeeff"

    /// Launches the app again with `ids` picked and Select off, as the iPad's two-finger pan and ⇧- and ⌘-click leave a pick
    /// (`-AIPicked`, a Debug build's): XCUITest cannot make those gestures.
    private func launchWithPicked(_ ids: [String]) {
        app.terminate()
        app.launchArguments = [
            "-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AIPicked", ids.joined(separator: ","),
        ]
        app.launchInFront()
        XCTAssertTrue(app.row(Self.directorNotice).waitForExistence(timeout: 60))
    }

    /// A tap on a row opens its item once, in or out of Select's reach: Back, once, is the stream, with nothing picked and
    /// Select as it was. The list's selection is bound outside Select, for the iPad's gestures; with it bound, a poll's row, which
    /// cannot be picked, took a tap as two pushes when it was a `NavigationLink` the list could not select, so that Back showed
    /// the item again. On an iPad, whose stream stays beside the item, the item opens once in the detail column, in place of
    /// what it showed, and its row is the list's selection, not a pick.
    func testATapOnARowOpensItOnceWithTheSelectionBound() {
        app.row(Self.directorNotice).press()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 60))
        if app.showsColumns {
            XCTAssertTrue(app.row(Self.directorNotice).isSelected)
        } else {
            app.backOnTheStack()
            XCTAssertTrue(app.row(Self.directorNotice).waitForExistence(timeout: 60))
            XCTAssertFalse(app.buttons["Next"].exists)
        }
        XCTAssertTrue(app.buttons["Select"].exists)
        XCTAssertFalse(app.buttons["Mark read"].exists)
        app.swipeTheList(up: false)
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        if app.showsColumns {
            XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label == '1 of 11'")).count, 1)
            XCTAssertFalse(app.buttons["Next"].exists)
            XCTAssertTrue(app.row("qna:2b3b5c56de32").isSelected)
            XCTAssertFalse(app.buttons["Mark read"].exists)
        } else {
            app.backOnTheStack()
            XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
            XCTAssertFalse(app.staticTexts["1 of 11"].exists)
        }
    }

    /// A pointer's click on a row is the list's primary action as a tap is, for a notice's row, which can be picked, and for a
    /// poll's, which cannot: the item opens once, beside the stream, in place of the one before, its row the list's
    /// selection and nothing picked. The iPad has the pointer.
    func testAClickOnARowOpensItOnce() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
        app.row(Self.directorNotice).click()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.row(Self.directorNotice).isSelected)
        XCTAssertTrue(app.buttons["Select"].exists)
        XCTAssertFalse(app.buttons["Mark read"].exists)
        app.row("qna:2b3b5c56de32").click()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label == '1 of 11'")).count, 1)
        XCTAssertFalse(app.buttons["Next"].exists)
        XCTAssertTrue(app.row("qna:2b3b5c56de32").isSelected)
        XCTAssertFalse(app.row(Self.directorNotice).isSelected)
        XCTAssertTrue(app.buttons["Select"].exists)
        XCTAssertFalse(app.buttons["Mark read"].exists)
    }

    /// The group of an unreachable host opens with a tap outside Select, and its rows open with one.
    func testAnUnreachableGroupAndItsRowsOpenOutsideSelect() {
        app.buttons["unreachable-rest-clio"].press()
        app.swipeTheList(up: true)
        XCTAssertTrue(app.row(Self.clioNotice).waitForExistence(timeout: 60))
        app.row(Self.clioNotice).press()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 60))
        app.backOnTheStack()
        XCTAssertTrue(app.buttons["unreachable-rest-clio"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Select"].exists)
    }

    /// A pick made outside Select, as a gesture makes one, shows Mark read, and Select as Done; the two notices go in one
    /// write, with one Undo. The notice's row is the list's own selection: it is selected only when the list's selection is
    /// bound outside Select, which is also what lets the iPad's gestures pick rows.
    func testAPickMadeOutsideSelectOffersMarkReadAndOneUndo() {
        launchWithPicked([Self.directorNotice, Self.clioNotice])
        XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.row(Self.directorNotice).isSelected)
        XCTAssertFalse(app.buttons["Select"].exists)
        XCTAssertTrue(app.buttons["Mark read"].isEnabled)
        app.buttons["Mark read"].press()
        XCTAssertTrue(app.staticTexts["Marked read: 2 notices"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Select"].exists)
        XCTAssertFalse(app.buttons["Mark read"].exists)
        app.buttons["Undo"].press()
        XCTAssertTrue(app.row(Self.directorNotice).waitForExistence(timeout: 60))
    }

    /// Only notices stay in a pick: a gesture that reaches a poll's row too leaves the poll out, so that Mark read, which
    /// takes notices only, is still on for the notice.
    func testAPickMadeOutsideSelectKeepsOnlyNotices() {
        launchWithPicked([Self.directorNotice, "qna:2b3b5c56de32"])
        XCTAssertTrue(app.buttons["Mark read"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Mark read"].isEnabled)
        XCTAssertTrue(app.row(Self.directorNotice).isSelected)
        XCTAssertFalse(app.row("qna:2b3b5c56de32").isSelected)
        app.buttons["Mark read"].press()
        XCTAssertTrue(app.staticTexts["Marked read: 1 notice"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.row("qna:2b3b5c56de32").exists)
    }

    /// Done lets go of a pick made outside Select.
    func testDoneLetsGoOfAPickMadeOutsideSelect() {
        launchWithPicked([Self.directorNotice])
        XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: 60))
        app.buttons["Done"].press()
        XCTAssertTrue(app.buttons["Select"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Mark read"].exists)
        XCTAssertFalse(app.staticTexts["Marked read: 1 notice"].exists)
    }

    /// A tap on a row that is not in the pick opens it, and the pick goes with the stream's leaving the front: Back is the
    /// stream with nothing picked. On an iPad, whose stream stays, the tap opens the row alone, and the pick goes with it
    /// (ruling S1, Task 38).
    func testATapWhileAPickStandsOpensTheRowAndTheStreamComesBackWithNoPick() {
        launchWithPicked([Self.directorNotice])
        XCTAssertTrue(app.buttons["Mark read"].waitForExistence(timeout: 60))
        app.swipeTheList(up: false)
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        app.backOnTheStack()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Select"].exists)
        XCTAssertFalse(app.buttons["Mark read"].exists)
    }

    // MARK: The history's rows, on `history-actions`

    /// Launches the app again on `history-actions`: the answered poll of `stream-basic`, a steward's question answered with its
    /// decision `D-3`, a notice marked read and a notice reported as noise the day before, and no item in the stream.
    private func openHistoryOfEachKind() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "history-actions", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        app.openHistory()
        XCTAssertTrue(app.staticTexts["Today"].waitForExistence(timeout: 60))
    }

    /// The history's row that shows `reason`, which each has once.
    private func row(_ reason: String) -> XCUIElement {
        app.cells.containing(NSPredicate(format: "label == %@", reason)).firstMatch
    }

    /// The days, each row's reason as the gateway composed it, and the day's line, which counts the day's items whatever the
    /// list shows: Recently Answered keeps only what John answered.
    func testHistoryGroupsByDayAndRecentlyAnsweredKeepsWhatJohnAnswered() {
        openHistoryOfEachKind()
        let line = "Today: 3 handled · 2 answered · 0 elsewhere · 1 read"
        XCTAssertTrue(app.staticTexts[line].exists)
        XCTAssertTrue(app.staticTexts["Yesterday"].exists)
        for reason in ["Answered 2 · 9 s", "Answered A · D-3", "Marked read", "Noise"] {
            XCTAssertTrue(app.staticTexts[reason].exists, reason)
        }
        // A switch in a row spans the row, which a tap at its centre misses: the tap is where the control is.
        let toggle = app.switches["Recently Answered"]
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5)).withOffset(CGVector(dx: -35, dy: 0)).press()
        XCTAssertTrue(app.staticTexts["Marked read"].waitForNonExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Answered 2 · 9 s"].exists && app.staticTexts["Answered A · D-3"].exists)
        XCTAssertFalse(app.staticTexts["Noise"].exists || app.staticTexts["Yesterday"].exists)
        XCTAssertTrue(app.staticTexts[line].exists)
    }

    /// Mark unread is offered for an item John marked read and for nothing John answered, and goes through the flow: the strip
    /// reads as every held write does, with its Undo. The long press and the swipe offer the same. A poll whose chat escape is
    /// disabled offers no Chat (M8).
    func testMarkUnreadIsForWhatJohnMarkedReadAndGoesThroughTheFlow() throws {
        openHistoryOfEachKind()
        if onTheMac {
            // A row's swipe and its long press are touch's: on the Mac a right-click opens the same actions in one menu (§11).
            row("Answered A · D-3").openMenu()
            XCTAssertTrue(app.menuEntry("Chat").waitForExistence(timeout: 60))
            XCTAssertFalse(app.menuEntry("Mark unread").exists)
            app.closeTheMacsMenu()
            XCTAssertTrue(app.menuEntry("Chat").waitForNonExistence(timeout: 60))
            row("Answered 2 · 9 s").openMenu()
            XCTAssertFalse(app.menuEntry("Chat").waitForExistence(timeout: 2) || app.menuEntry("Mark unread").exists)
            app.closeTheMacsMenu()
            row("Marked read").openMenu()
            XCTAssertTrue(app.menuEntry("Mark unread").waitForExistence(timeout: 60))
            XCTAssertFalse(app.menuEntry("Chat").exists)
            app.menuEntry("Mark unread").press()
            XCTAssertTrue(app.staticTexts["Marked unread · director"].waitForExistence(timeout: 60))
            return
        }
        row("Answered A · D-3").press(forDuration: 1.2)
        XCTAssertTrue(app.buttons["Chat"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Mark unread"].exists)
        app.press()
        XCTAssertTrue(app.buttons["Chat"].waitForNonExistence(timeout: 60))
        row("Answered 2 · 9 s").swipeLeft()
        XCTAssertFalse(app.buttons["Chat"].waitForExistence(timeout: 2) || app.buttons["Mark unread"].exists)
        row("Marked read").swipeLeft()
        XCTAssertTrue(app.buttons["Mark unread"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Chat"].exists)
        app.buttons["Mark unread"].press()
        XCTAssertTrue(app.staticTexts["Marked unread · director"].waitForExistence(timeout: 60))
    }

    /// `D-n undo` of a steward's decision waits for John's confirmation, `Confirm: undo decision D-3.`, and goes only once he
    /// has given it.
    func testUndoDecisionGoesOnlyAfterTheConfirmation() throws {
        openHistoryOfEachKind()
        if onTheMac {
            // The row's menu in place of its swipe (§11), and the Mac's own alert, whose Cancel is Escape and whose button
            // carries its word as a title.
            let asks = app.dialogText("Confirm: undo decision D-3.")
            row("Answered A · D-3").openMenu()
            XCTAssertTrue(app.menuEntry("Undo D-3").waitForExistence(timeout: 60))
            app.menuEntry("Undo D-3").press()
            XCTAssertTrue(asks.waitForExistence(timeout: 60))
            app.typeKey(XCUIKeyboardKey.escape.rawValue, modifierFlags: [])
            XCTAssertTrue(asks.waitForNonExistence(timeout: 60))
            XCTAssertFalse(app.staticTexts["D-3 undo · nix-steward"].exists)
            row("Answered A · D-3").openMenu()
            XCTAssertTrue(app.menuEntry("Undo D-3").waitForExistence(timeout: 60))
            app.menuEntry("Undo D-3").press()
            XCTAssertTrue(asks.waitForExistence(timeout: 60))
            app.sheets.buttons["Undo D-3"].firstMatch.press()
            XCTAssertTrue(app.staticTexts["D-3 undo · nix-steward"].waitForExistence(timeout: 60))
            return
        }
        row("Answered A · D-3").swipeLeft()
        app.buttons["Undo D-3"].press()
        XCTAssertTrue(app.staticTexts["Confirm: undo decision D-3."].waitForExistence(timeout: 60))
        // A sheet on the iPhone, a popover on the iPad, which has no Cancel: a tap outside closes it.
        if app.buttons["Cancel"].exists { app.buttons["Cancel"].press() } else { app.otherElements["PopoverDismissRegion"].press() }
        XCTAssertTrue(app.staticTexts["Confirm: undo decision D-3."].waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["D-3 undo · nix-steward"].exists)
        row("Answered A · D-3").swipeLeft()
        app.buttons["Undo D-3"].press()
        XCTAssertTrue(app.staticTexts["Confirm: undo decision D-3."].waitForExistence(timeout: 60))
        app.buttons["Undo D-3"].press()
        XCTAssertTrue(app.staticTexts["D-3 undo · nix-steward"].waitForExistence(timeout: 60))
    }

    /// Chat from the history is hera's: a steward's question opens the steward's chat, and a poll whose chat escape is
    /// disabled offers none (M8; it offered one hera refused before).
    func testChatFromTheHistoryOpensTheStewardsChat() throws {
        openHistoryOfEachKind()
        if onTheMac {
            // The row's menu in place of its swipe (§11): the steward's offers Chat, the poll's none.
            row("Answered A · D-3").openMenu()
            XCTAssertTrue(app.menuEntry("Chat").waitForExistence(timeout: 60))
            app.closeTheMacsMenu()
            XCTAssertTrue(app.menuEntry("Chat").waitForNonExistence(timeout: 60))
            row("Answered 2 · 9 s").openMenu()
            XCTAssertFalse(app.menuEntry("Chat").waitForExistence(timeout: 2))
            app.closeTheMacsMenu()
            XCTAssertTrue(app.staticTexts["Today"].exists)
            row("Answered A · D-3").openMenu()
            XCTAssertTrue(app.menuEntry("Chat").waitForExistence(timeout: 60))
            app.menuEntry("Chat").press()
            XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
            return
        }
        let chat = app.buttons["Chat"]
        // M19: no wait for something not to come. The steward's row shows its Chat; the poll's row, swiped in turn, closes it
        // and shows none of its own, which a Chat it offered would have shown as the swipe ended.
        row("Answered A · D-3").swipeLeft()
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        row("Answered 2 · 9 s").swipeLeft()
        XCTAssertTrue(chat.waitForNonExistence(timeout: 60))
        row("Answered 2 · 9 s").swipeLeft()
        XCTAssertFalse(chat.exists)
        XCTAssertTrue(app.staticTexts["Today"].exists)
        row("Answered A · D-3").swipeLeft()
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
    }

    /// ⌕ opens the history with its search field in use, and a search asks hera: what it finds shows, and what it does not
    /// says `Nothing found.` (`Lines.searchFoundNothing`), though the store's history holds the item; and the line goes with
    /// the text.
    func testSearchAsksHeraAndHasItsFieldInUseAtOnce() {
        app.buttons["search"].press()
        XCTAssertTrue(app.waitForTheKeyboard(timeout: 60))
        app.typeText("zebra")
        XCTAssertTrue(app.staticTexts["Nothing found."].waitForExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["Answered 2 · 9 s"].exists)
        app.buttons["Clear text"].press()
        XCTAssertTrue(app.staticTexts["Answered 2 · 9 s"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["Nothing found."].exists)
        // Only the item's ask, which a row does not show, holds the word: hera found it. The iPad's field gives up its keyboard
        // with the text.
        app.searchFields.firstMatch.press()
        XCTAssertTrue(app.waitForTheKeyboard(timeout: 60))
        app.typeText("suite")
        XCTAssertTrue(app.staticTexts["Today"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Answered 2 · 9 s"].exists)
        XCTAssertFalse(app.staticTexts["Nothing found."].exists)
    }

    /// The pages of a search follow one another: asked one item at a time, the four hits of `e` come in four pages, each asked
    /// for as the spinner after the rows comes on screen, which the page before it leaves on screen, and the last leaves none.
    func testTheLaterPagesOfASearchLoadAsTheSpinnerAfterTheRowsComesOnScreen() {
        app.terminate()
        app.launchArguments = [
            "-AIFixture", "history-actions", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AIHistoryPageSize", "1",
        ]
        app.launchInFront()
        XCTAssertTrue(app.buttons["search"].waitForExistence(timeout: 60))
        app.buttons["search"].press()
        XCTAssertTrue(app.waitForTheKeyboard(timeout: 60))
        app.typeText("e")
        // The keyboard covers the foot of an iPhone's list, which a spinner there does not ask from.
        if app.keyboards.buttons["Search"].exists { app.keyboards.buttons["Search"].press() }
        for reason in ["Answered 2 · 9 s", "Answered A · D-3", "Marked read", "Noise"] {
            XCTAssertTrue(app.staticTexts[reason].waitForExistence(timeout: 60), reason)
        }
        XCTAssertTrue(app.descendants(matching: .any)["search-more"].waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["Nothing found."].exists)
    }

    /// A search whose hits Recently Answered leaves out has found something, so it does not say `Nothing found.`: hera has the
    /// notice John marked read, which the filter hides, and which comes back with the filter off.
    func testHitsThatRecentlyAnsweredLeavesOutAreNotNothingFound() {
        openHistoryOfEachKind()
        // A switch in a row spans the row, which a tap at its centre misses: the tap is where the control is.
        let toggle = app.switches["Recently Answered"]
        let flip = toggle.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5)).withOffset(CGVector(dx: -35, dy: 0))
        flip.press()
        XCTAssertTrue(app.staticTexts["Marked read"].waitForNonExistence(timeout: 60))
        // In the iPad's content column the history opens with its search field folded into the bar, which a pull brings out.
        for _ in 0..<2 where !app.searchFields.firstMatch.exists { app.swipeTheList(up: false) }
        app.searchFields.firstMatch.press()
        XCTAssertTrue(app.waitForTheKeyboard(timeout: 60))
        // Only the notice John marked read has this word.
        app.typeText("ledger-sync")
        XCTAssertTrue(app.descendants(matching: .any)["search-progress"].waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["Nothing found."].exists)
        XCTAssertFalse(app.staticTexts["Marked read"].exists)
        flip.press()
        XCTAssertTrue(app.staticTexts["Marked read"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["Nothing found."].exists)
    }
}
