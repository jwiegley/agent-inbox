import UIKit
import XCTest

/// The Fleet on the iPad's columns (§11). The iPhone skips these; the Mac compiles them and runs none (the plan's rule).
@MainActor
final class FleetIPadUITests: XCTestCase {
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUpWithError() throws {
        app = try MainActor.assumeIsolated {
            try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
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
            app.buttons["fleet-window-done"].tap()
        }
    }
    private func element(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    private func sidebar(_ part: String) -> XCUIElement { app.staticTexts.matching(identifier: "sidebar-\(part)").firstMatch }
    /// Types `key` with `modifiers` until `shown` shows, at most three times: in the iOS 26.4.1 Simulator XCTest now and
    /// then types a key without its modifier (`KeyMapUITests.command(_:_:until:)`, whose copy this is).
    private func command(_ key: String, _ modifiers: XCUIElement.KeyModifierFlags, until shown: XCUIElement) {
        for _ in 0..<3 {
            app.typeKey(key, modifierFlags: modifiers)
            if shown.waitForExistence(timeout: 3) { return }
        }
        XCTFail("\(key) with \(modifiers) showed nothing")
    }
    static let andoria = "fleet-session-7f6e5d4c-1794002400", positron = "fleet-session-9b8a7c6d-1794005000"

    func testTheSidebarsFleetGroupShowsTheFleetBesideTheDetail() {
        for (part, words) in [("needsYou", "Needs you"), ("conductors", "Stewards and conductors"), ("topics", "Topics"), ("hosts", "Hosts")] {
            XCTAssertEqual(sidebar(part).label, words)
        }
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        sidebar("hosts").tap()
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60) && app.staticTexts["item-question"].exists)
        element(Self.andoria).tap()
        XCTAssertTrue(app.staticTexts["session-word"].waitForExistence(timeout: 60))
        XCTAssertTrue(element(Self.andoria).isSelected && element("fleet-header").exists)
        sidebar("inbox").tap()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60) && app.staticTexts["session-word"].exists)
    }

    func testTheFleetSortsByStatusHostAndLastActivity() {
        sidebar("hosts").tap()
        XCTAssertTrue(element("fleet-sort").waitForExistence(timeout: 60))
        element("fleet-sort").tap(); app.buttons["Status"].tap()
        XCTAssertTrue(app.staticTexts["Sessions · hera"].waitForNonExistence(timeout: 60))
        // Unreachable, then the two at work in the snapshot's order: pi-translate, positron-eval-harness, ledger-semantics.
        let clio = element("fleet-session-1a2b3c4d-1794000600"), positron = element(Self.positron), andoria = element(Self.andoria)
        XCTAssertTrue(clio.waitForExistence(timeout: 60))
        XCTAssertLessThan(clio.frame.minY, positron.frame.minY); XCTAssertLessThan(positron.frame.minY, andoria.frame.minY)
        element("fleet-sort").tap(); app.buttons["Last activity"].tap()
        // Newest first: 22:19:58, 22:19:01, 20:05:40. The block is not the main actor's, so it says so, as
        // `KeyMapUITests.settled(_:)` does; without it the test does not compile under strict concurrency.
        let newestFirst = NSPredicate { _, _ in
            MainActor.assumeIsolated { positron.frame.minY < andoria.frame.minY && andoria.frame.minY < clio.frame.minY }
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: newestFirst, object: nil)], timeout: 60), .completed)
        element("fleet-sort").tap(); app.buttons["Host"].tap()
        XCTAssertTrue(app.staticTexts["Sessions · hera"].waitForExistence(timeout: 60))
    }

    func testCommand3ShowsTheFleetAndTheKeysMoveAndOpen() {
        command("3", .command, until: element("fleet-header"))
        // O opens, as Return does (`KeyMap`'s `open`, pinned in `KeyMapTests`): XCTest's Return reaches no app in the
        // iOS 26.4.1 Simulator (Conventions).
        app.typeKey("j", modifierFlags: []); app.typeKey("o", modifierFlags: [])
        // The first row drawn is Needs you's first, ares-pipeline.
        XCTAssertTrue(app.staticTexts["session-title"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-title"].label, "ares-pipeline")
        // The list keeps the keys beside a detail: the next row is Needs you's second, the steward's own session.
        app.typeKey("j", modifierFlags: []); app.typeKey("o", modifierFlags: [])
        let title = NSPredicate(format: "label == %@", "conductor-nix-steward")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: title, evaluatedWith: app.staticTexts["session-title"])], timeout: 60), .completed)
        // C acts on the selected session from the list.
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
    }

    func testTheInspectorShowsTheSessionsWordAndLastResponse() {
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        let word = element("inspector-word")
        command("i", [.command, .option], until: app.staticTexts["inspector-status"])
        XCTAssertTrue(word.waitForExistence(timeout: 60))                       // after the selection has rested 1 s
        XCTAssertTrue(word.label.contains("Needs you") && word.label.contains("1 waiting on you"))
        XCTAssertTrue(app.staticTexts["Last response 14:08"].waitForExistence(timeout: 60) && app.staticTexts["inspector-status"].exists)
    }

    /// The Fleet opens in a window of its own beside the main one, and that window's Done closes it. The windows are told
    /// by what they hold, never counted or indexed, which XCUITest does not promise (M50, `IPadUITests`' chat window): each
    /// Fleet shown has one header. The window is closed before the test ends, as the chat's test closes its own, so that
    /// no later launch finds it.
    func testTheFleetOpensInAWindowOfItsOwnAndDoneClosesIt() {
        sidebar("needsYou").tap()
        let headers = app.descendants(matching: .any).matching(identifier: "fleet-header")
        let two = NSPredicate(format: "count == 2"), one = NSPredicate(format: "count == 1")
        XCTAssertTrue(element("fleet-new-window").waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["fleet-window-done"].exists)                 // the main window's Fleet offers no Done
        element("fleet-new-window").tap()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: two, evaluatedWith: headers)], timeout: 60), .completed)
        // Only the Fleet's own window offers Done. Escape is not typed: XCTest's reaches no app in this Simulator.
        XCTAssertEqual(app.buttons.matching(identifier: "fleet-window-done").count, 1)
        app.buttons["fleet-window-done"].tap()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: one, evaluatedWith: headers)], timeout: 60), .completed)
    }

    // MARK: Beyond the brief

    /// The search field keeps the letters the keys use (§11): typed into it, C and O are text, which filters the list,
    /// and neither opens the selected session's chat nor opens a row again.
    func testTheSearchFieldKeepsTheLettersTheKeysUse() {
        sidebar("needsYou").tap()
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60))
        element(Self.andoria).tap()
        XCTAssertTrue(app.staticTexts["session-title"].waitForExistence(timeout: 60))
        let field = app.searchFields.firstMatch
        if !field.exists { element("fleet-header").swipeDown() }
        XCTAssertTrue(field.waitForExistence(timeout: 60)); field.tap(); field.typeText("clio")
        XCTAssertTrue(element(Self.andoria).waitForNonExistence(timeout: 60))
        XCTAssertTrue(element("fleet-session-1a2b3c4d-1794000600").exists)
        XCTAssertEqual(app.staticTexts["session-title"].label, "ledger-semantics")
        XCTAssertFalse(app.textFields["composer"].exists)
    }
}
