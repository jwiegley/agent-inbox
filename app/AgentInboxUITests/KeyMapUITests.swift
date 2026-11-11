import UIKit
import XCTest

/// The key map (§11), on the iPad, where keys come first: the keys reach the stream and the item that has the keyboard's
/// focus. The iPhone skips these.
@MainActor
final class KeyMapUITests: XCTestCase {
    // XCTest's `setUpWithError()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`.
    // XCTest calls it and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUpWithError() throws {
        app = try MainActor.assumeIsolated {
            try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
            return app
        }
    }
    /// The brief's test, the row queried by its own element (ruling on Task 32's row queries, Task 35b), and the strip's line
    /// without its ` · Undo` while the Undo button shows (ruling on Task 33's strip, Task 35b): a digit answers a routine
    /// poll on the key, and `?` shows the key map (`questionMark()`).
    func testDigitsAnswerAndQuestionMarkShowsTheMap() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 5))
        app.typeKey("1", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Undo"].exists)
        detailShows("Retry the shard on gpu-7?")
        questionMark()
        XCTAssertTrue(app.staticTexts["Key map"].waitForExistence(timeout: 5))
    }

    /// Types `?`, ⇧/, as the brief does. In the iOS 26.4.1 Simulator XCTest now and then leaves the ⇧ off, the app getting `/`
    /// with no ⇧ pressed before it, and `/` opens the history's search, whose field then has the keys: the test then goes back
    /// to the inbox and types `?` once more.
    private func questionMark() {
        app.typeKey("?", modifierFlags: [.shift])
        guard !app.staticTexts["Key map"].waitForExistence(timeout: 3), app.searchFields.firstMatch.exists else { return }
        app.staticTexts.matching(identifier: "sidebar-inbox").firstMatch.tap()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 5))
        app.typeKey("?", modifierFlags: [.shift])
    }

    // MARK: Beyond the brief

    /// Waits until the question the detail column shows is `question`, read from the pinned panel's element, since the
    /// stream beside it shows the same words.
    private func detailShows(_ question: String, file: StaticString = #filePath, line: UInt = #line) {
        let shown = NSPredicate(format: "label == %@", question)
        let result = XCTWaiter.wait(for: [expectation(for: shown, evaluatedWith: app.staticTexts["item-question"])], timeout: 5)
        XCTAssertEqual(result, .completed, question, file: file, line: line)
    }

    /// Waits until `element` is selected, or is not.
    private func waitUntil(_ element: XCUIElement, selected: Bool, file: StaticString = #filePath, line: UInt = #line) {
        let state = NSPredicate(format: "isSelected == %@", NSNumber(value: selected))
        let result = XCTWaiter.wait(for: [expectation(for: state, evaluatedWith: element)], timeout: 5)
        XCTAssertEqual(result, .completed, "\(element) selected: \(selected)", file: file, line: line)
    }

    /// Types `key` with `modifiers`, a command that does the same however often it is given, until `shown` shows, at most
    /// three times. In the iOS 26.4.1 Simulator XCTest now and then types a key without its modifier, the key reaching the
    /// app bare, with no ⌘ or ⌥ pressed before it; the command is then typed again.
    private func command(_ key: String, _ modifiers: XCUIElement.KeyModifierFlags, until shown: XCUIElement) {
        for _ in 0..<3 {
            app.typeKey(key, modifierFlags: modifiers)
            if shown.waitForExistence(timeout: 3) { return }
        }
        XCTFail("\(key) with \(modifiers) showed nothing")
    }

    /// ⌘K opens the palette over where the keys are, and finds `text` in its field.
    private func palette(finding text: String) {
        let field = app.textFields["palette-field"]
        command("k", .command, until: field)
        field.typeText(text)
    }

    /// A digit acts on each item the pass comes to (§6.7, §11): after `1` answers the routine poll, `2` arms the protected
    /// poll shown next, which reads `Return to confirm`. In the iOS 26.4.1 Simulator UIKit's focus came now and then to a
    /// control of the toolbar once the item showed, and the digits then reached only the menu bar's commands.
    func testADigitActsOnEachItemThePassComesTo() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        detailShows("Write the migration for file (2) only, or both?")
        app.typeKey("1", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 5))
        detailShows("Retry the shard on gpu-7?")
        app.typeKey("2", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["Return to confirm"].waitForExistence(timeout: 5))
        waitUntil(app.buttons["option-2"], selected: true)
    }

    /// On a risky item a key arms an option, which the panel marks and reads `Return to confirm`, and nothing is answered
    /// until it is confirmed, by path `keyboard` (§6.7): Y arms Yes, N arms No in its place, wherever the bar puts them. In the
    /// iOS 26.4.1 Simulator XCTest's Return reaches no app, a text field's included, so the palette's Confirm, the command
    /// Return runs (`KeyMap`'s `confirm`), confirms here.
    func testARiskyAnswerIsArmedAndConfirmed() {
        let risky = app.row("qna:4a5b6c7d8e9f"), armedLine = app.staticTexts["Return to confirm"]
        XCTAssertTrue(risky.waitForExistence(timeout: 10))
        risky.tap()
        detailShows("Shall I restart ingest-worker on andoria-08 now?")
        app.typeKey("y", modifierFlags: [])
        XCTAssertTrue(armedLine.waitForExistence(timeout: 5))
        waitUntil(app.buttons["option-1"], selected: true)
        XCTAssertFalse(app.buttons["option-2"].isSelected)
        app.typeKey("n", modifierFlags: [])
        waitUntil(app.buttons["option-2"], selected: true)
        XCTAssertFalse(app.buttons["option-1"].isSelected)
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Answered'")).firstMatch.exists)
        palette(finding: "Confirm")
        app.buttons["palette-action-Confirm"].tap()
        XCTAssertTrue(app.staticTexts["Answered 2 · ingest-worker-2"].waitForExistence(timeout: 5))
        XCTAssertTrue(armedLine.waitForNonExistence(timeout: 5))
    }

    /// J skips the item shown for the pass, and K shows it again, as ∨ and ∧ do (§6.10); ↓ and ↑ do the same.
    func testJKAndTheArrowsMoveThroughThePass() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["2 of 11"].waitForExistence(timeout: 5))
        app.typeKey("k", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        XCTAssertTrue(app.staticTexts["2 of 11"].waitForExistence(timeout: 5))
        app.typeKey(XCUIKeyboardKey.upArrow.rawValue, modifierFlags: [])
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        detailShows("Write the migration for file (2) only, or both?")
    }

    /// Space pages the item's text down and ⇧Space back up, here at a text size where the poll's text is longer than the
    /// detail column shows: the panel then covers most of the column, and a page, what shows less a line, is short.
    func testSpaceAndShiftSpacePageTheText() {
        app.terminate()
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        let poll = app.row("qna:2b3b5c56de32"), options = app.staticTexts["Options"]
        XCTAssertTrue(poll.waitForExistence(timeout: 10))
        poll.tap()
        XCTAssertTrue(options.waitForExistence(timeout: 5))
        sleep(1)
        let top = options.frame.minY
        app.typeKey(XCUIKeyboardKey.space.rawValue, modifierFlags: [])
        sleep(1)
        XCTAssertLessThan(options.frame.minY, top - 20, "Space paged down")
        app.typeKey(XCUIKeyboardKey.space.rawValue, modifierFlags: .shift)
        sleep(1)
        XCTAssertEqual(options.frame.minY, top, accuracy: 1, "⇧Space paged back up")
    }

    /// Z undoes the answer a key gave within its hold, and the pager goes back to the item (§6.6).
    func testZUndoesTheAnswer() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        app.typeKey("1", modifierFlags: [])
        let answered = app.staticTexts["Answered 1 · ares-pipeline"]
        XCTAssertTrue(answered.waitForExistence(timeout: 5))
        app.typeKey("z", modifierFlags: [])
        XCTAssertTrue(answered.waitForNonExistence(timeout: 5))
        detailShows("Write the migration for file (2) only, or both?")
    }

    /// With nothing selected, O, Return's other key, opens the stream's first row beside it, as a tap does; and J on the
    /// stream does too.
    func testOAndJOpenTheFirstRowWithNoneSelected() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.typeKey("o", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        detailShows("Write the migration for file (2) only, or both?")
        waitUntil(app.row("qna:2b3b5c56de32"), selected: true)
        app.terminate()
        app.launch()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        waitUntil(app.row("qna:2b3b5c56de32"), selected: true)
    }

    /// The palette finds an item by its title, and opens the one chosen beside the stream.
    func testThePaletteOpensAnItemFoundByItsTitle() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        palette(finding: "ingest-steward")
        XCTAssertTrue(app.buttons["palette-item-stq:ingest-steward:ingest-2"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["palette-item-qna:2b3b5c56de32"].exists)
        app.buttons["palette-item-stq:ingest-steward:ingest-2"].tap()
        XCTAssertTrue(app.textFields["palette-field"].waitForNonExistence(timeout: 5))
        detailShows("no backlog, 2 workers idle: seed a backlog or wait?")
    }

    /// The key map shows §11's table, and its Done closes it; here the palette's Key map opens it, as `?` does in the brief's
    /// test, since a `?` whose ⇧ XCTest leaves off is `/`, which opens the history's search.
    func testTheKeyMapShowsTheTable() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        palette(finding: "Key map")
        app.buttons["palette-action-Key map"].tap()
        XCTAssertTrue(app.staticTexts["Key map"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Next or previous item, without marking anything read"].exists)
        XCTAssertTrue(app.staticTexts["Return, after an answer key on a risky or protected item"].exists)
        app.navigationBars["Key map"].buttons["Done"].tap()
        XCTAssertTrue(app.staticTexts["Key map"].waitForNonExistence(timeout: 5))
    }

    /// In a chat's composer the bare keys stay text, and Send, ⌘Return's command, sends what it holds (§7.2). XCTest's
    /// Return, ⌘Return's among them, reaches no app in the iOS 26.4.1 Simulator, so the palette's Send sends here. The keys
    /// are typed into the composer, since a key XCTest types into the app goes where UIKit's focus is, which in that
    /// Simulator stayed now and then on a control of the toolbar after the composer was tapped.
    func testSendInAChatWhoseComposerKeepsItsLetters() {
        let chat = app.row("chat:48d63b54-1793914207")
        XCTAssertTrue(chat.waitForExistence(timeout: 10))
        chat.tap()
        let composer = app.textFields["composer"]
        XCTAssertTrue(composer.waitForExistence(timeout: 5))
        composer.tap()
        composer.typeText("yes j1")
        XCTAssertEqual((composer.value as? String)?.lowercased(), "yes j1")
        XCTAssertTrue(composer.exists, "J left the chat")
        palette(finding: "Send")
        app.buttons["palette-action-Send"].tap()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Message to ingest-worker-3"].exists)
    }

    /// ⌘2, ⌘3 and ⌘1 show the read history, the conductors and the stream, as the sidebar's entries do.
    func testCommandDigitsShowTheSidebarsEntries() {
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 10))
        command("2", .command, until: app.staticTexts["Today"])
        command("3", .command, until: app.staticTexts["director"])
        command("1", .command, until: app.staticTexts["BLOCKING 7"])
    }

    /// ⌥⌘I shows the inspector beside the item, and hides it again.
    func testOptionCommandIShowsAndHidesTheInspector() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 5))
        let status = app.staticTexts["inspector-status"]
        command("i", [.command, .option], until: status)
        app.typeKey("i", modifierFlags: [.command, .option])
        if !status.waitForNonExistence(timeout: 3), status.exists { app.typeKey("i", modifierFlags: [.command, .option]) }
        XCTAssertTrue(status.waitForNonExistence(timeout: 5))
    }
}
