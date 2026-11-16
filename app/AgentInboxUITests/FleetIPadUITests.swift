import UIKit
import XCTest

/// The Fleet on the iPad's columns (§11). The class runs wherever the idiom is the iPad's: on the iPad, and on the Mac,
/// whose Catalyst build has that idiom, in its supervised pass alone (app/README.md, "The UI test pass"); the iPhone
/// skips it. The Mac's check of every change compiles it and runs none (the plan's rule).
@MainActor
final class FleetIPadUITests: XCTestCase {
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUpWithError() throws {
        app = try MainActor.assumeIsolated {
            try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    /// A Fleet's window a failed test left open is closed by its Done, so that no later launch finds it. `tearDown()` is
    /// nonisolated, as `setUpWithError()` is, and XCTest calls it on the main thread.
    override func tearDown() {
        let app = app
        MainActor.assumeIsolated {
            guard let app, app.state == .runningForeground, app.buttons["fleet-window-done"].exists else { return }
            app.buttons["fleet-window-done"].press()
        }
    }
    private func element(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    private func sidebar(_ part: String) -> XCUIElement { app.staticTexts.matching(identifier: "sidebar-\(part)").firstMatch }
    static let andoria = "fleet-session-7f6e5d4c-1794002400", positron = "fleet-session-9b8a7c6d-1794005000"
    static let stewards = "fleet-session-5e6f7a8b-1794003600"
    /// Back in the detail column, from the screen on top there.
    private var back: XCUIElement { app.navigationBars.buttons["BackButton"].firstMatch }
    /// Waits until `element` is selected.
    private func selected(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        let is_ = expectation(for: NSPredicate(format: "isSelected == YES"), evaluatedWith: element)
        XCTAssertEqual(XCTWaiter.wait(for: [is_], timeout: 60), .completed, "\(element) is not selected", file: file, line: line)
    }

    func testTheSidebarsFleetGroupShowsTheFleetBesideTheDetail() {
        for (part, words) in [("needsYou", "Needs you"), ("conductors", "Stewards and conductors"), ("topics", "Topics"), ("hosts", "Hosts")] {
            XCTAssertEqual(sidebar(part).label, words)
        }
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        sidebar("hosts").press()
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60) && app.staticTexts["item-question"].exists)
        element(Self.andoria).press()
        XCTAssertTrue(app.staticTexts["session-word"].waitForExistence(timeout: 60))
        // The Fleet stays beside the detail: its header on an iPad, whose screen shows the Fleet from its top with its
        // hosts in sight; in the Mac's shorter window the list has scrolled to its hosts, whose heading then shows it.
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: NSPredicate(format: "isSelected == YES"), evaluatedWith: element(Self.andoria))], timeout: 60), .completed)
        XCTAssertTrue(element("fleet-header").exists || (onTheMac && element("fleet-section-host-hera").exists))
        sidebar("inbox").press()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60) && app.staticTexts["session-word"].exists)
    }

    func testTheFleetSortsByStatusHostAndLastActivity() {
        sidebar("hosts").press()
        XCTAssertTrue(element("fleet-sort").waitForExistence(timeout: 60))
        element("fleet-sort").press(); app.menuEntry("Status").press()
        XCTAssertTrue(app.staticTexts["Sessions · hera"].waitForNonExistence(timeout: 60))
        // Unreachable, then the two at work in the snapshot's order: pi-translate, positron-eval-harness, ledger-semantics.
        let clio = element("fleet-session-1a2b3c4d-1794000600"), positron = element(Self.positron), andoria = element(Self.andoria)
        XCTAssertTrue(clio.waitForExistence(timeout: 60))
        XCTAssertLessThan(clio.frame.minY, positron.frame.minY); XCTAssertLessThan(positron.frame.minY, andoria.frame.minY)
        element("fleet-sort").press(); app.menuEntry("Last activity").press()
        // Newest first: 22:19:58, 22:19:01, 20:05:40. The block is not the main actor's, so it says so, as
        // `KeyMapUITests.settled(_:)` does; without it the test does not compile under strict concurrency.
        let newestFirst = NSPredicate { _, _ in
            MainActor.assumeIsolated { positron.frame.minY < andoria.frame.minY && andoria.frame.minY < clio.frame.minY }
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: newestFirst, object: nil)], timeout: 60), .completed)
        element("fleet-sort").press(); app.menuEntry("Host").press()
        XCTAssertTrue(app.staticTexts["Sessions · hera"].waitForExistence(timeout: 60))
    }

    /// ⌘3 shows the Fleet, and on its list J and K move the selection, O opens the selected row, and P and C go to the
    /// session the detail column shows (§11). Each key is shown to do its own part: the first J selects the first row, as
    /// O alone would open it, so the second J is the one that proves J moves, and K then goes back over it (M38 of the
    /// dashboard's whole-branch review). Before P and C the selection is moved off the row the detail shows, so that the
    /// list's own row and the detail's session are two, and the test tells whose pane and chat open (M16, T14; the
    /// ruling on Task 12's parked finding).
    func testCommand3ShowsTheFleetAndJKOPAndCActOnItsList() {
        app.command("3", .command, until: element("fleet-header"))
        let title = app.staticTexts["session-title"]
        func titled(_ name: String, file: StaticString = #filePath, line: UInt = #line) {
            let shows = expectation(for: NSPredicate(format: "label == %@", name), evaluatedWith: title)
            XCTAssertEqual(XCTWaiter.wait(for: [shows], timeout: 60), .completed, name, file: file, line: line)
        }
        // O opens, as Return does (`KeyMap`'s `open`, pinned in `KeyMapTests`): XCTest's Return reaches no app in the
        // iOS 26.4.1 Simulator (Conventions). Two Js: the first row drawn, Needs you's first, then its second, the
        // steward's own session.
        app.typeKey("j", modifierFlags: []); app.typeKey("j", modifierFlags: []); app.typeKey("o", modifierFlags: [])
        XCTAssertTrue(title.waitForExistence(timeout: 60))
        titled("conductor-nix-steward")
        // The list keeps the keys beside a detail: K goes back to Needs you's first, ares-pipeline.
        app.typeKey("k", modifierFlags: []); app.typeKey("o", modifierFlags: [])
        titled("ares-pipeline")
        // J moves the selection to the steward's own session, and opens nothing: the detail still shows ares-pipeline.
        app.typeKey("j", modifierFlags: [])
        selected(element(Self.stewards))
        XCTAssertEqual(title.label, "ares-pipeline")
        // P is the pane of the session the detail shows, over that detail: Back from it is ares-pipeline's detail. The
        // selected row's own pane would have taken the detail's place, with nothing under it.
        app.typeKey("p", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        back.press()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        titled("ares-pipeline")
        // C likewise: the chat lies over ares-pipeline's detail and is no chat of the selected row's session.
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertFalse(app.navigationBars["conductor-nix-steward"].exists)
        // The chat on top holds the keys: its J goes on, back to the detail under it, and the list's selection stays.
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForNonExistence(timeout: 60))
        titled("ares-pipeline")
        XCTAssertTrue(element(Self.stewards).isSelected)
    }

    /// Beside the Fleet, with no detail in the detail column, P is the pane of the selected session's row, which takes
    /// that column (M16 of the whole-branch review: P from the list). And C on a steward's detail opens the chat of the
    /// steward's session, over the detail (the ruling on Task 12's parked finding: a key that did nothing on a screen
    /// John was looking at). The steward's row is the fourth the keys come to: Needs you's two, the director's, then
    /// nix-steward's.
    func testPIsTheSelectedRowsPaneAndCOnAStewardsDetailOpensItsChat() {
        app.command("3", .command, until: element("fleet-header"))
        app.typeKey("j", modifierFlags: [])
        selected(element("fleet-session-0a1b2c3d-1794000000"))
        app.typeKey("p", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["session-title"].exists)
        // The list keeps the keys beside the pane: three more Js come to the steward's row, and O opens its detail in
        // the pane's place.
        for _ in 0..<3 { app.typeKey("j", modifierFlags: []) }
        app.typeKey("o", modifierFlags: [])
        let status = element("steward-status")
        XCTAssertTrue(status.waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["pane-text"].waitForNonExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["nix-steward"].exists)
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        back.press()
        XCTAssertTrue(status.waitForExistence(timeout: 60))
        XCTAssertTrue(app.field("composer").waitForNonExistence(timeout: 60))
    }

    /// G7 of the fix wave's re-review, ruled as R6: the list's own C. Beside the Fleet with no session's or steward's
    /// detail on top of the detail column, here a pane, C is the chat of the selected session's row
    /// (`FleetKeyRows.chatAndPane`), asked of hera from the list, and it takes the column in the pane's place: the
    /// chat stands alone there, with nothing under it to go back to.
    func testCFromTheListIsTheSelectedRowsChatWhichTakesTheColumn() {
        app.command("3", .command, until: element("fleet-header"))
        app.typeKey("j", modifierFlags: [])
        selected(element("fleet-session-0a1b2c3d-1794000000"))
        app.typeKey("p", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["pane-text"].waitForNonExistence(timeout: 60))
        XCTAssertFalse(back.exists, "the chat lies over another screen")
        XCTAssertFalse(app.staticTexts["session-title"].exists)
        XCTAssertTrue(element("fleet-session-0a1b2c3d-1794000000").isSelected)
    }

    /// F7 of the dashboard's whole-branch review: with the Inbox beside a session's detail, reached by a Fleet row and
    /// then the sidebar's Inbox, one screen holds the keys, the stream. C and P go to the session the detail shows, a
    /// chat pushed over the detail holds them in its turn, and J opens the stream's first row. Before each key the
    /// detail is the screen drawn last, by Back from the pane or the chat over it: where two screens claimed the keys,
    /// the one drawn last had them, and J did nothing.
    func testBesideTheInboxTheStreamHoldsTheKeysUnderASessionsDetail() {
        sidebar("hosts").press()
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60))
        element(Self.andoria).press()
        let title = app.staticTexts["session-title"], chat = app.buttons["session-chat"]
        XCTAssertTrue(title.waitForExistence(timeout: 60))
        sidebar("inbox").press()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60) && title.exists)
        // The detail is drawn again, last: its Pane, and Back from it.
        app.buttons["session-pane"].press()
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        back.press()
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        // C is the detail's session's chat, over the detail. J there is the chat's: it goes back to the detail, and
        // the stream beside it opens no row.
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForNonExistence(timeout: 60))
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        XCTAssertEqual(title.label, "ledger-semantics")
        XCTAssertFalse(app.staticTexts["item-question"].exists)
        // P is its pane, over the detail.
        app.typeKey("p", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        back.press()
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        // And J is the stream's: its first row opens beside it, in the detail's place.
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        selected(app.row("qna:2b3b5c56de32"))
        XCTAssertTrue(title.waitForNonExistence(timeout: 60))
    }

    func testTheInspectorShowsTheSessionsWordAndLastResponse() {
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        let word = element("inspector-word")
        app.command("i", [.command, .option], until: app.staticTexts["inspector-status"])
        // The word comes once the session's detail has been read; that it waits for the selection to rest 1 s first
        // is not shown here (the rest is the inspector's own task, `InspectorView.rest(on:)`).
        XCTAssertTrue(word.waitForExistence(timeout: 60))
        XCTAssertTrue(word.label.contains("Needs you") && word.label.contains("1 waiting on you"))
        XCTAssertTrue(app.staticTexts["Last response 14:08"].waitForExistence(timeout: 60) && app.staticTexts["inspector-status"].exists)
    }

    /// The Fleet opens in a window of its own beside the main one, and that window's Done closes it. The windows are told
    /// by what they hold, never counted or indexed, which XCUITest does not promise (M50, `IPadUITests`' chat window): each
    /// Fleet shown has one header. The window is closed before the test ends, as the chat's test closes its own, so that
    /// no later launch finds it.
    func testTheFleetOpensInAWindowOfItsOwnAndDoneClosesIt() {
        sidebar("needsYou").press()
        let headers = app.descendants(matching: .any).matching(identifier: "fleet-header")
        let two = NSPredicate(format: "count == 2"), one = NSPredicate(format: "count == 1")
        XCTAssertTrue(element("fleet-new-window").waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["fleet-window-done"].exists)                 // the main window's Fleet offers no Done
        element("fleet-new-window").press()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: two, evaluatedWith: headers)], timeout: 60), .completed)
        // Only the Fleet's own window offers Done. Escape is not typed: XCTest's reaches no app in this Simulator.
        XCTAssertEqual(app.buttons.matching(identifier: "fleet-window-done").count, 1)
        app.buttons["fleet-window-done"].press()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: one, evaluatedWith: headers)], timeout: 60), .completed)
    }

    /// A launch under a fixture begins with one window, the stream's (the ruling on the UI baseline, U1): a Fleet's
    /// window left open on purpose, as a test that failed before its Done leaves one, is gone at the next launch, which
    /// shows the stream and, at the sidebar's Fleet, one Fleet with no Done.
    func testALaunchUnderAFixtureBeginsWithOneWindowWhateverWasLeftOpen() {
        sidebar("needsYou").press()
        let headers = app.descendants(matching: .any).matching(identifier: "fleet-header")
        let two = NSPredicate(format: "count == 2"), one = NSPredicate(format: "count == 1")
        XCTAssertTrue(element("fleet-new-window").waitForExistence(timeout: 60))
        element("fleet-new-window").press()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: two, evaluatedWith: headers)], timeout: 60), .completed)
        app.terminate()
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60), "the stream's window did not come back")
        sidebar("needsYou").press()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: one, evaluatedWith: headers)], timeout: 60), .completed)
        XCTAssertTrue(element("fleet-new-window").exists)
        XCTAssertFalse(app.buttons["fleet-window-done"].exists)
    }

    // MARK: Beyond the brief

    /// The search field keeps the letters the keys use (§11): typed into it, C and O are text, which filters the list,
    /// and neither opens the selected session's chat nor opens a row again.
    func testTheSearchFieldKeepsTheLettersTheKeysUse() {
        sidebar("needsYou").press()
        XCTAssertTrue(element("fleet-header").waitForExistence(timeout: 60))
        // The session's row is under the fold of the Mac's window, which is shorter than an iPad's screen: a list draws
        // its rows as they come on screen.
        for _ in 0..<6 where !element(Self.andoria).exists { app.swipeTheList(up: true) }
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60))
        element(Self.andoria).press()
        XCTAssertTrue(app.staticTexts["session-title"].waitForExistence(timeout: 60))
        let field = app.searchFields.firstMatch
        // The header may have left the list as it scrolled: the list is then scrolled by the application's own swipe.
        let list: XCUIElement = element("fleet-header").exists ? element("fleet-header") : app
        if !field.exists { list.swipeTheList(up: false) }
        XCTAssertTrue(field.waitForExistence(timeout: 60)); field.press(); field.typeText("clio")
        XCTAssertTrue(element(Self.andoria).waitForNonExistence(timeout: 60))
        XCTAssertTrue(element("fleet-session-1a2b3c4d-1794000600").exists)
        XCTAssertEqual(app.staticTexts["session-title"].label, "ledger-semantics")
        // Waited on (M16): a C the field had not kept would have asked hera for the chat of the session the detail
        // shows, which comes a moment later.
        XCTAssertFalse(app.field("composer").waitForExistence(timeout: 5))
    }

    /// ⌘K, then Back in the palette, which lists Escape's command of the screen the keys are in: XCTest's Escape
    /// reaches no app in the iOS 26.4.1 Simulator (Conventions).
    private func escapesBack(file: StaticString = #filePath, line: UInt = #line) {
        let field = app.field("palette-field")
        app.command("k", .command, until: field)
        field.typeText("Back")
        XCTAssertTrue(app.buttons["palette-action-Back"].waitForExistence(timeout: 60), file: file, line: line)
        app.buttons["palette-action-Back"].press()
        XCTAssertTrue(field.waitForNonExistence(timeout: 60), file: file, line: line)
    }

    /// The Fleet's own window is a stack with its own keys (§11): J and O select and open a row over the Fleet there,
    /// the detail holds the keys in its turn, its C opening the session's chat, and Escape's Back goes back from the
    /// detail to the Fleet (M16 and M11 of the whole-branch review: a key inside the Fleet's window, and a way out of
    /// a detail by the keys). The main window's detail column stays empty meanwhile, so that every screen found is
    /// the Fleet's window's. The window is closed before the test ends.
    func testTheFleetsOwnWindowTakesTheKeysAndEscapeGoesBack() {
        sidebar("needsYou").press()
        let headers = app.descendants(matching: .any).matching(identifier: "fleet-header")
        let two = NSPredicate(format: "count == 2"), one = NSPredicate(format: "count == 1")
        XCTAssertTrue(element("fleet-new-window").waitForExistence(timeout: 60))
        element("fleet-new-window").press()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: two, evaluatedWith: headers)], timeout: 60), .completed)
        let title = app.staticTexts["session-title"], done = app.buttons["fleet-window-done"]
        app.typeKey("j", modifierFlags: []); app.typeKey("o", modifierFlags: [])
        XCTAssertTrue(title.waitForExistence(timeout: 60))
        XCTAssertEqual(title.label, "ares-pipeline")
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        back.press()
        XCTAssertTrue(title.waitForExistence(timeout: 60))
        XCTAssertTrue(app.field("composer").waitForNonExistence(timeout: 60))
        escapesBack()
        XCTAssertTrue(title.waitForNonExistence(timeout: 60))
        XCTAssertTrue(done.waitForExistence(timeout: 60) && done.isHittable)
        done.press()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: one, evaluatedWith: headers)], timeout: 60), .completed)
    }
}
