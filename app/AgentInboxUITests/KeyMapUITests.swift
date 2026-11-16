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
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            return app
        }
    }
    /// The brief's test, the row queried by its own element (ruling on Task 32's row queries, Task 35b), and the strip's line
    /// without its ` · Undo` while the Undo button shows (ruling on Task 33's strip, Task 35b): a digit answers a routine
    /// poll on the key, and `?` shows the key map (`questionMark()`).
    func testDigitsAnswerAndQuestionMarkShowsTheMap() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        app.typeKey("1", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists)
        detailShows("Retry the shard on gpu-7?")
        questionMark()
        XCTAssertTrue(app.staticTexts["Key map"].waitForExistence(timeout: 60))
    }

    /// Types `?`, ⇧/, as the brief does. In the iOS 26.4.1 Simulator XCTest now and then leaves the ⇧ off, the app getting `/`
    /// with no ⇧ pressed before it, and `/` opens the history's search, whose field then has the keys: the test then goes back
    /// to the inbox and types `?` once more.
    private func questionMark() {
        app.typeKey("?", modifierFlags: [.shift])
        guard !app.staticTexts["Key map"].waitForExistence(timeout: 3), app.searchFields.firstMatch.exists else { return }
        app.staticTexts.matching(identifier: "sidebar-inbox").firstMatch.press()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        app.typeKey("?", modifierFlags: [.shift])
    }

    // MARK: Beyond the brief

    /// Waits until the question the detail column shows is `question`, read from the pinned panel's element, since the
    /// stream beside it shows the same words.
    private func detailShows(_ question: String, file: StaticString = #filePath, line: UInt = #line) {
        let shown = NSPredicate(format: "label == %@", question)
        let result = XCTWaiter.wait(for: [expectation(for: shown, evaluatedWith: app.staticTexts["item-question"])], timeout: 60)
        XCTAssertEqual(result, .completed, question, file: file, line: line)
    }

    /// Waits until `element` is selected, or is not.
    private func waitUntil(_ element: XCUIElement, selected: Bool, file: StaticString = #filePath, line: UInt = #line) {
        let state = NSPredicate(format: "isSelected == %@", NSNumber(value: selected))
        let result = XCTWaiter.wait(for: [expectation(for: state, evaluatedWith: element)], timeout: 60)
        XCTAssertEqual(result, .completed, "\(element) selected: \(selected)", file: file, line: line)
    }

    /// ⌘K opens the palette over where the keys are, and finds `text` in its field.
    private func palette(finding text: String) {
        let field = app.field("palette-field")
        app.command("k", .command, until: field)
        field.typeText(text)
    }

    /// A digit acts on each item the pass comes to (§6.7, §11): after `1` answers the routine poll, `2` arms the protected
    /// poll shown next, which reads `Return to confirm`. In the iOS 26.4.1 Simulator UIKit's focus came now and then to a
    /// control of the toolbar once the item showed, and the digits then reached only the menu bar's commands.
    func testADigitActsOnEachItemThePassComesTo() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        detailShows("Write the migration for file (2) only, or both?")
        app.typeKey("1", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 60))
        detailShows("Retry the shard on gpu-7?")
        app.typeKey("2", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["Return to confirm"].waitForExistence(timeout: 60))
        waitUntil(app.buttons["option-2"], selected: true)
    }

    /// On a risky item a key arms an option, which the panel marks and reads `Return to confirm`, and nothing is answered
    /// until it is confirmed, by path `keyboard` (§6.7): Y arms Yes, N arms No in its place, wherever the bar puts them. In the
    /// iOS 26.4.1 Simulator XCTest's Return reaches no app, a text field's included, so the palette's Confirm, the command
    /// Return runs (`KeyMap`'s `confirm`), confirms here.
    func testARiskyAnswerIsArmedAndConfirmed() {
        let risky = app.row("qna:4a5b6c7d8e9f"), armedLine = app.staticTexts["Return to confirm"]
        XCTAssertTrue(risky.waitForExistence(timeout: 60))
        risky.press()
        detailShows("Shall I restart ingest-worker on andoria-08 now?")
        app.typeKey("y", modifierFlags: [])
        XCTAssertTrue(armedLine.waitForExistence(timeout: 60))
        waitUntil(app.buttons["option-1"], selected: true)
        XCTAssertFalse(app.buttons["option-2"].isSelected)
        app.typeKey("n", modifierFlags: [])
        waitUntil(app.buttons["option-2"], selected: true)
        XCTAssertFalse(app.buttons["option-1"].isSelected)
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Answered'")).firstMatch.exists)
        palette(finding: "Confirm")
        app.buttons["palette-action-Confirm"].press()
        XCTAssertTrue(app.staticTexts["Answered 2 · ingest-worker-2"].waitForExistence(timeout: 60))
        XCTAssertTrue(armedLine.waitForNonExistence(timeout: 60))
    }

    /// J skips the item shown for the pass, and K shows it again, as ∨ and ∧ do (§6.10); ↓ and ↑ do the same.
    func testJKAndTheArrowsMoveThroughThePass() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["2 of 11"].waitForExistence(timeout: 60))
        app.typeKey("k", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        XCTAssertTrue(app.staticTexts["2 of 11"].waitForExistence(timeout: 60))
        app.typeKey(XCUIKeyboardKey.upArrow.rawValue, modifierFlags: [])
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        detailShows("Write the migration for file (2) only, or both?")
    }

    /// Space pages the item's text down and ⇧Space back up, here at AX3, where the poll's text is longer than what shows of it
    /// above the panel. What shows runs from the text's top edge at rest, 16 pt above its header, under the navigation bar,
    /// down to the panel's top edge, 16 pt above its question: a page moves the text by that less a line, 44 pt, so that
    /// none of it is skipped, and the last page leaves the text's end, 16 pt under its last line, on the panel's edge (review
    /// 1 of Task 39). Pages Space typed past the end move nothing.
    func testSpaceAndShiftSpacePageTheText() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument (AX3) does not take on the Mac, which draws at its own text size (tried on hera, 2026-11-16; README)")
        app.terminate()
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"]
        app.launchInFront()
        // The text's last line is the Options block's last description, `Stop and report back`, which the panel's button shows
        // as well.
        let poll = app.row("qna:2b3b5c56de32"), header = app.buttons["item-header"], end = app.staticTexts["options-detail-3"]
        XCTAssertTrue(poll.waitForExistence(timeout: 60))
        poll.press()
        XCTAssertTrue(header.waitForExistence(timeout: 60))
        settled(header)
        let top = header.frame.minY, shown = panelTop() - (top - 16)
        XCTAssertGreaterThan(end.frame.maxY, panelTop() + shown, "the poll's text is longer than two pages")
        space()
        XCTAssertEqual(top - header.frame.minY, shown - 44, accuracy: 1, "Space paged down by what shows less a line")
        var pages = 1, before = header.frame.minY
        repeat {
            before = header.frame.minY
            space()
            pages += 1
        } while abs(header.frame.minY - before) >= 1 && pages < 10
        XCTAssertEqual(end.frame.maxY, panelTop() - 16, accuracy: 1, "the last page shows the text's end on the panel's edge")
        for _ in 0..<(2 * pages) where abs(header.frame.minY - top) >= 1 {
            space(up: true)
        }
        XCTAssertEqual(header.frame.minY, top, accuracy: 1, "⇧Space paged back up to the top")
    }

    /// A page turned on one item stays with it (review 1 of Task 39): the item the pass comes to next opens at its top, as a
    /// mail message does (§6.2), however often Space was typed before. Here at AX5, where the poll's text is longer than the
    /// column. The bug showed only on a screen drawn ahead, so the test is built on one: the poll, the pass's first item,
    /// is opened and paged, and J skips it to the next item, the Positron poll, which is the one the pager draws ahead
    /// while the first shows (ruling on Task 39's page-turn premise). Every item's header stands at the same place at rest.
    func testAPageTurnStaysWithItsItem() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument (AX5) does not take on the Mac, which draws at its own text size (tried on hera, 2026-11-16; README)")
        app.terminate()
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launchInFront()
        let poll = app.row("qna:2b3b5c56de32"), header = app.buttons["item-header"]
        XCTAssertTrue(poll.waitForExistence(timeout: 60))
        poll.press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        detailShows("Write the migration for file (2) only, or both?")
        settled(header)
        let top = header.frame.minY
        space()
        XCTAssertLessThan(header.frame.minY, top - 20, "Space paged the poll")
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["2 of 11"].waitForExistence(timeout: 60))
        detailShows("Retry the shard on gpu-7?")
        settled(header)
        XCTAssertEqual(header.frame.minY, top, accuracy: 1, "the item drawn ahead opens at its top")
    }

    /// Space, or ⇧Space for `up`, then the page settled (`settled(_:)`).
    private func space(up: Bool = false) {
        app.typeKey(XCUIKeyboardKey.space.rawValue, modifierFlags: up ? .shift : [])
        settled(app.buttons["item-header"])
    }

    /// Waits until `element`'s top edge holds still across two reads, one of XCTest's polls apart, as a page's scroll ends,
    /// in place of a fixed sleep that could read a frame mid-scroll (M48).
    private func settled(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        let reads = Reads()
        let still = NSPredicate { _, _ in
            MainActor.assumeIsolated {
                reads.values.append(element.frame.minY)
                let last = reads.values.suffix(2)
                return last.count == 2 && abs(last.first! - last.last!) < 0.5
            }
        }
        let result = XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: still, object: nil)], timeout: 60)
        XCTAssertEqual(result, .completed, "\(element) kept moving", file: file, line: line)
    }

    /// The reads `settled(_:)` compares.
    private final class Reads {
        var values: [CGFloat] = []
    }

    /// The top edge of the pinned panel: its padding, 16 pt, above its first line, the question.
    private func panelTop() -> CGFloat {
        app.staticTexts["item-question"].frame.minY - 16
    }

    /// Z undoes the answer a key gave within its hold, and the pager goes back to the item (§6.6).
    func testZUndoesTheAnswer() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        app.typeKey("1", modifierFlags: [])
        let answered = app.staticTexts["Answered 1 · ares-pipeline"]
        XCTAssertTrue(answered.waitForExistence(timeout: 60))
        app.typeKey("z", modifierFlags: [])
        XCTAssertTrue(answered.waitForNonExistence(timeout: 60))
        detailShows("Write the migration for file (2) only, or both?")
    }

    /// With nothing selected, O, Return's other key, opens the stream's first row beside it, as a tap does; and J on the
    /// stream does too.
    func testOAndJOpenTheFirstRowWithNoneSelected() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.typeKey("o", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        detailShows("Write the migration for file (2) only, or both?")
        waitUntil(app.row("qna:2b3b5c56de32"), selected: true)
        app.terminate()
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        waitUntil(app.row("qna:2b3b5c56de32"), selected: true)
    }

    /// The palette finds an item by its title, and opens the one chosen beside the stream.
    func testThePaletteOpensAnItemFoundByItsTitle() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        palette(finding: "ingest-steward")
        XCTAssertTrue(app.buttons["palette-item-stq:ingest-steward:ingest-2"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["palette-item-qna:2b3b5c56de32"].exists)
        app.buttons["palette-item-stq:ingest-steward:ingest-2"].press()
        XCTAssertTrue(app.field("palette-field").waitForNonExistence(timeout: 60))
        detailShows("no backlog, 2 workers idle: seed a backlog or wait?")
    }

    /// §11's ⌘K, "any session": the palette finds a session of the fleet by its title and opens its detail beside the stream.
    func testThePaletteFindsASessionOfTheFleet() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        palette(finding: "ledger")
        XCTAssertTrue(app.buttons["palette-session-7f6e5d4c-1794002400"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["palette-session-0a1b2c3d-1794000000"].exists)
        app.buttons["palette-session-7f6e5d4c-1794002400"].press()
        XCTAssertTrue(app.field("palette-field").waitForNonExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["session-title"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-title"].label, "ledger-semantics")
        // F7 of the dashboard's whole-branch review: the palette leaves the session's detail beside the Inbox, and one
        // screen holds the keys there, the stream. The detail is drawn again, last, by Back from its pane; C is then
        // its session's chat, over it, and J, once Back has shown the detail again, opens the stream's first row.
        let back = app.navigationBars.buttons["BackButton"].firstMatch
        app.buttons["session-pane"].press()
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        back.press()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        back.press()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        waitUntil(app.row("qna:2b3b5c56de32"), selected: true)
    }

    /// §11's ⌘K, "any conductor", against a dashboard gateway (M42 of the dashboard's whole-branch review): the palette
    /// finds a conductor of the fleet's snapshot by its name, under Conductors, apart from the session of the same
    /// steward under Sessions, and opens its chat once hera holds it.
    func testThePaletteFindsAConductorOfTheFleetAndOpensItsChat() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        palette(finding: "nix-st")
        XCTAssertTrue(app.buttons["palette-conductor-nix-steward"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["palette-session-5e6f7a8b-1794003600"].exists)
        XCTAssertFalse(app.buttons["palette-conductor-director"].exists)
        app.buttons["palette-conductor-nix-steward"].press()
        XCTAssertTrue(app.field("palette-field").waitForNonExistence(timeout: 60))
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
    }

    /// The key map shows §11's table, and its Done closes it; here the palette's Key map opens it, as `?` does in the brief's
    /// test, since a `?` whose ⇧ XCTest leaves off is `/`, which opens the history's search.
    func testTheKeyMapShowsTheTable() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        palette(finding: "Key map")
        app.buttons["palette-action-Key map"].press()
        XCTAssertTrue(app.staticTexts["Key map"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Next or previous item, without marking anything read"].exists)
        XCTAssertTrue(app.staticTexts["Return, after an answer key on a risky or protected item"].exists)
        app.navigationBars["Key map"].buttons["Done"].press()
        XCTAssertTrue(app.staticTexts["Key map"].waitForNonExistence(timeout: 60))
    }

    /// In a chat's composer the bare keys stay text, and Send, ⌘Return's command, sends what it holds (§7.2). XCTest's
    /// Return, ⌘Return's among them, reaches no app in the iOS 26.4.1 Simulator, so the palette's Send sends here. The keys
    /// are typed into the composer, since a key XCTest types into the app goes where UIKit's focus is, which in that
    /// Simulator stayed now and then on a control of the toolbar after the composer was tapped.
    func testSendInAChatWhoseComposerKeepsItsLetters() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        let chat = app.rowInReach("chat:48d63b54-1793914207")
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        let composer = app.field("composer")
        XCTAssertTrue(composer.waitForExistence(timeout: 60))
        composer.press()
        composer.typeText("yes j1")
        XCTAssertEqual((composer.value as? String)?.lowercased(), "yes j1")
        XCTAssertTrue(composer.exists, "J left the chat")
        // ⌘K opens the palette. When XCTest leaves the ⌘ off, the bare K is the composer's, as every letter is while John
        // writes: it is taken out again before ⌘K is typed once more, so that what is sent is checked, not assumed (M48).
        let field = app.field("palette-field")
        for _ in 0..<3 where !field.exists {
            app.typeKey("k", modifierFlags: .command)
            if field.waitForExistence(timeout: 3) { break }
            if (composer.value as? String)?.lowercased() == "yes j1k" { composer.typeText(XCUIKeyboardKey.delete.rawValue) }
        }
        XCTAssertTrue(field.exists)
        field.typeText("Send")
        app.buttons["palette-action-Send"].press()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Message to ingest-worker-3"].exists)
        // The message sent is the composer's letters, J and 1 among them, as typed.
        let sent = NSPredicate(format: "label ==[c] %@", "yes j1")
        XCTAssertTrue(app.staticTexts.matching(sent).firstMatch.waitForExistence(timeout: 60))
    }

    /// ⌘2, ⌘3 and ⌘1 show the read history, the conductors and the stream, as the sidebar's entries do.
    func testCommandDigitsShowTheSidebarsEntries() {
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        app.command("2", .command, until: app.staticTexts["Today"])
        app.command("3", .command, until: app.staticTexts["director"])
        app.command("1", .command, until: app.staticTexts["BLOCKING 7"])
    }

    /// ⌥⌘I shows the inspector beside the item, and hides it again.
    func testOptionCommandIShowsAndHidesTheInspector() {
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.staticTexts["1 of 11"].waitForExistence(timeout: 60))
        let status = app.staticTexts["inspector-status"]
        app.command("i", [.command, .option], until: status)
        // One ⌥⌘I hides it: a second press is never typed, so that an inspector that hid only on a second would fail (M48).
        app.typeKey("i", modifierFlags: [.command, .option])
        XCTAssertTrue(status.waitForNonExistence(timeout: 60))
    }
}
