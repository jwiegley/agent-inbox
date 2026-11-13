import UIKit
import XCTest

/// Phase 2A's dialog, on the fixture `dialog-basic`.
@MainActor
final class DialogUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "dialog-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    /// The health view's router copy names the capabilities the approved copy carries (C10.1, C11.7): `dialog-basic`'s carries
    /// all four. The router copy is below the fold on an iPhone, reached by swiping the view up.
    func testHealthShowsTheCopysCapabilities() {
        app.buttons["freshness"].tap()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        let label = app.staticTexts["Capabilities"]
        for _ in 0..<6 where !label.exists { app.swipeTheDetail(up: true) }
        XCTAssertTrue(label.waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["R1 R2 R6 R8"].exists)
    }

    // MARK: Reply on a menu (Task 7)

    func testAMenusReplyOpensTheTextSheetAndHolds() {
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 5))
        app.buttons["Reply"].tap()
        let field = app.textFields["reply-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 5) && app.staticTexts["One line, at most 2,000 characters"].exists)
        XCTAssertFalse(app.segmentedControls.firstMatch.exists)   // never the letter picker
        field.typeText("Rename the columns only; keep the index as it is.")
        app.buttons["reply-send"].tap()
        XCTAssertTrue(app.staticTexts["Replied · ares-pipeline"].waitForExistence(timeout: 5) && app.buttons["Undo"].exists)
        app.buttons["Undo"].tap()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 5))
        app.buttons["Reply"].tap()
        XCTAssertEqual(app.textFields["reply-field"].value as? String, "Rename the columns only; keep the index as it is.")
    }

    /// Review Focus 1 on the screen: the field keeps a typed line break, Send refuses it, and nothing goes.
    func testALineBreakTypedInTheSheetIsRefusedAndKept() {
        app.row("qna:2b3b5c56de32").tap()
        app.buttons["Reply"].tap()
        let field = app.textFields["reply-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.typeText("a")
        field.typeText(XCUIKeyboardKey.return.rawValue)   // Return in the field is a line break, not a send
        field.typeText("b")
        app.buttons["reply-send"].tap()
        XCTAssertTrue(app.staticTexts["One line only: no line break or tab."].waitForExistence(timeout: 5))
        XCTAssertEqual(field.value as? String, "a\nb")
        XCTAssertFalse(app.buttons["Undo"].exists)          // no strip: nothing was sent
    }

    /// A steward's Reply still opens the letter sheet, never the text sheet.
    func testAStewardsReplyStillOpensTheLetterSheet() {
        app.row("stq:ingest-steward:ingest-2").tap()
        let reply = app.buttons["Reply (letter, condition)"]
        XCTAssertTrue(reply.waitForExistence(timeout: 5))
        reply.tap()
        XCTAssertTrue(app.segmentedControls.firstMatch.waitForExistence(timeout: 5))
        XCTAssertTrue(app.segmentedControls.firstMatch.buttons["A"].exists)
        XCTAssertFalse(app.textFields["reply-field"].exists)
    }

    /// The prose chat pins the poll of its session, whose Reply opens the text sheet over the chat.
    func testAPinnedMenusReplyInTheChatOpensTheTextSheet() {
        app.row("chat:0a1b2c3d-1794000000").tap()
        let reply = app.buttons["Reply"]
        XCTAssertTrue(reply.waitForExistence(timeout: 5))
        reply.tap()
        XCTAssertTrue(app.textFields["reply-field"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.segmentedControls.firstMatch.exists)
    }

    /// R opens the text sheet from the iPad's keyboard (§11), on a fresh launch each time, whose text then goes, or not. In the
    /// iOS 26.4.1 Simulator XCTest's Return reaches no app, a text field's included (`KeyMapUITests`), nor do its Escape,
    /// Enter and Tab, with ⌘ held or not, by the app's `typeKey` or the field's: the sheet's ⌘Return and Esc, its Send's
    /// `.keyboardShortcut(.return, modifiers: .command)` and its Cancel's `.cancelAction`, are stood in for by a tap on Send
    /// and on Cancel, the buttons they press.
    func testRAndCommandReturnReplyFromTheKeyboard() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
        replyFromTheKeyboard()
        app.buttons["reply-send"].tap()
        XCTAssertTrue(app.staticTexts["Replied · ares-pipeline"].waitForExistence(timeout: 5))

        app.terminate()
        app.launch()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        replyFromTheKeyboard()
        app.buttons["Cancel"].tap()
        XCTAssertTrue(app.textFields["reply-field"].waitForNonExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Undo"].exists)
    }

    // MARK: Chat from a card (Task 8)

    /// Chat about this on the poll is held, with its Undo on the strip, and opens the session's chat.
    func testChatAboutThisHoldsThenOpensTheChat() {
        chatAboutThePoll()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["ares-pipeline"].exists)
    }

    /// The Undo of a held Chat on the chat it opened goes back to the item, whose question shows again.
    func testUndoOfAHeldChatReturnsToTheItem() {
        chatAboutThePoll()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        app.buttons["Undo"].tap()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.textFields["composer"].waitForNonExistence(timeout: 60))   // the chat has gone, once it slides out
    }

    /// The Undo of a held Chat asked on an item of the pass other than the one the pass opened on goes back to that item
    /// (review 1 of Task 8). The pass opens on the prose yes/no, and ∧ goes back past the Positron poll to the poll.
    func testUndoOfAHeldChatOnAnotherItemOfThePassReturnsToIt() {
        app.row("qna:4a5b6c7d8e9f").tap()
        XCTAssertTrue(app.staticTexts["Shall I restart ingest-worker on andoria-08 now?"].waitForExistence(timeout: 60))
        app.buttons["prev-button"].tap()
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 60))
        app.buttons["prev-button"].tap()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 60))
        app.buttons["Chat"].tap()
        XCTAssertTrue(app.staticTexts["Chat · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        app.buttons["Undo"].tap()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.textFields["composer"].waitForNonExistence(timeout: 60))   // the chat has gone, once it slides out
    }

    /// The Undo of a Reply held on the pass's first item, asked on a chat opened unheld from a later item, undoes the Reply
    /// and leaves the chat as it is: no held Chat opened it (review 1 of Task 8).
    func testUndoOfAnotherWriteLeavesAChatOpenedUnheld() {
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 60))
        app.buttons["Reply"].tap()
        let field = app.textFields["reply-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        field.typeText("Both.")
        app.buttons["reply-send"].tap()
        XCTAssertTrue(app.staticTexts["Replied · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Retry the shard on gpu-7?"].waitForExistence(timeout: 60))   // the pass went on
        app.buttons["next-button"].tap()
        XCTAssertTrue(app.staticTexts["Shall I restart ingest-worker on andoria-08 now?"].waitForExistence(timeout: 60))
        app.buttons["Chat"].tap()
        let composer = app.textFields["composer"]
        XCTAssertTrue(composer.waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Replied · ares-pipeline"].exists)
        app.buttons["Undo"].tap()
        XCTAssertTrue(app.buttons["Undo"].waitForNonExistence(timeout: 60))
        XCTAssertFalse(composer.waitForNonExistence(timeout: 5))   // the chat stays: no pop follows the Undo
    }

    /// No, then chat on the permission dialog takes John's text under the command, holds it, and opens the session's chat.
    /// Run on the iPad Pro 13-inch (M5) as well.
    func testNoThenChatTakesTextThenHolds() {
        app.row("qna:4e7a1c9b0d2f").tap()
        let chat = app.buttons["Chat (No, then chat)"]
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.tap()
        let field = app.textFields["reply-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["pytest -q gateway/tests"].exists)
        XCTAssertEqual(field.placeholderValue, "What should the agent do instead?")
        field.typeText("Run only the fast tests.")
        app.buttons["reply-send"].tap()
        XCTAssertTrue(app.staticTexts["No, then chat · ingest-worker-2"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists)
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["ingest-worker-2"].exists)   // the chat chat:c3d4e5f6-1794010000
    }

    /// A pinned question's Chat in its own session's chat holds and stays in that chat: no second chat screen is stacked.
    func testChatAboutThisFromTheChatsOwnPinnedBarStaysInTheChat() {
        app.row("chat:0a1b2c3d-1794000000").tap()
        let chat = app.buttons["Chat"]
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.tap()
        XCTAssertTrue(app.staticTexts["Chat · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists)
        XCTAssertEqual(app.textFields.matching(identifier: "composer").count, 1)
        XCTAssertTrue(app.navigationBars["ares-pipeline"].exists)
    }

    /// The prose yes/no's Chat, by the conductor, opens its session's empty chat at once: nothing is held.
    func testAProseYesNosChatOpensItsSessionsEmptyChat() {
        app.row("qna:4a5b6c7d8e9f").tap()
        let chat = app.buttons["Chat"]
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Undo"].exists)   // no strip: not held
        // An empty chat out of the stream offers Next, not Done for now, once Task 9 lands.
        XCTExpectFailure("Task 9")
        XCTAssertFalse(app.buttons["done-for-now"].exists)
        XCTAssertTrue(app.buttons["Next"].exists)
    }

    /// Opens the poll and taps its Chat, Chat about this: the strip says it is held, with its Undo.
    private func chatAboutThePoll() {
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 60))
        app.buttons["Chat"].tap()
        XCTAssertTrue(app.staticTexts["Chat · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists)
    }

    /// Opens the poll, types R, and writes `Both.` in the text sheet R opens.
    private func replyFromTheKeyboard() {
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 5))
        app.typeKey("r", modifierFlags: [])
        let field = app.textFields["reply-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.typeText("Both.")
    }
}
