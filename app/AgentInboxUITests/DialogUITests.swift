import UIKit
import XCTest

/// Phase 2A's dialog, on the fixture `dialog-basic`.
@MainActor
final class DialogUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    /// The poll's question, qna:2b3b5c56de32's, and the prose yes/no's, qna:4a5b6c7d8e9f's.
    let poll = "Write the migration for file (2) only, or both?"
    let proseYesNo = "Shall I restart ingest-worker on andoria-08 now?"
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "dialog-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    /// The health view's router copy names the capabilities the approved copy carries (C10.1, C11.7; S7): `dialog-basic`'s
    /// serves the gateway's five keys, all true, No, then chat among them, so R8 is named plain, never `R8 (answers only)`.
    /// The router copy is below the fold on an iPhone, reached by swiping the view up.
    func testHealthShowsTheCopysCapabilities() {
        app.buttons["freshness"].press()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        let label = app.staticTexts["Capabilities"]
        for _ in 0..<6 where !label.exists { app.swipeTheDetail(up: true) }
        XCTAssertTrue(label.waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["R1 R2 R6 R8"].exists)
        XCTAssertFalse(app.staticTexts["R1 R2 R6 R8 (answers only)"].exists)
    }

    // MARK: Reply on a menu (Task 7)

    func testAMenusReplyOpensTheTextSheetAndHolds() {
        app.row("qna:2b3b5c56de32").press()
        detailShows(poll)
        app.buttons["Reply"].press()
        let field = app.field("reply-field")
        XCTAssertTrue(field.waitForExistence(timeout: 60) && app.staticTexts["One line, at most 2,000 characters"].exists)
        XCTAssertFalse(app.segmentedControls.firstMatch.exists)   // never the letter picker
        field.typeText("Rename the columns only; keep the index as it is.")
        app.buttons["reply-send"].press()
        XCTAssertTrue(app.staticTexts["Replied · ares-pipeline"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
        app.buttons["Undo"].press()
        detailShows(poll)   // the pager came back to the poll, not only its row beside it on the iPad (M13)
        XCTAssertTrue(app.buttons["Reply"].waitForExistence(timeout: 60))
        app.buttons["Reply"].press()
        XCTAssertEqual(app.field("reply-field").value as? String, "Rename the columns only; keep the index as it is.")
    }

    /// Review Focus 1 on the screen: the field keeps a typed line break, Send refuses it, and nothing goes.
    func testALineBreakTypedInTheSheetIsRefusedAndKept() {
        app.row("qna:2b3b5c56de32").press()
        detailShows(poll)   // M14: the item first, under hera's load
        let reply = app.buttons["Reply"]
        XCTAssertTrue(reply.waitForExistence(timeout: 60))
        reply.press()
        let field = app.field("reply-field")
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        field.typeText("a")
        field.typeText(XCUIKeyboardKey.return.rawValue)   // Return in the field is a line break, not a send
        field.typeText("b")
        app.buttons["reply-send"].press()
        XCTAssertTrue(app.staticTexts["One line only: no line break or tab."].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["reply-line"].label, "One line only: no line break or tab.")   // under the field
        XCTAssertEqual(field.value as? String, "a\nb")
        XCTAssertFalse(app.buttons["Undo"].exists)          // no strip: nothing was sent
        XCTAssertTrue(hasTheKeyboard(field))                // the field again, to correct the text at once (R5)
        app.typeText("c")                                   // with no tap on the field: XCTest refuses it without focus
        XCTAssertEqual(field.value as? String, "a\nbc")
    }

    /// A steward's Reply still opens the letter sheet, never the text sheet.
    func testAStewardsReplyStillOpensTheLetterSheet() {
        app.row("stq:ingest-steward:ingest-2").press()
        let reply = app.buttons["Reply (letter, condition)"]
        XCTAssertTrue(reply.waitForExistence(timeout: 60))
        reply.press()
        XCTAssertTrue(app.segmentedControls.firstMatch.waitForExistence(timeout: 60))
        XCTAssertTrue(app.segmentedControls.firstMatch.buttons["A"].exists)
        XCTAssertFalse(app.field("reply-field").exists)
    }

    /// The prose chat pins the poll of its session, whose Reply opens the text sheet over the chat.
    func testAPinnedMenusReplyInTheChatOpensTheTextSheet() {
        app.row("chat:0a1b2c3d-1794000000").press()
        let reply = app.buttons["Reply"]
        XCTAssertTrue(reply.waitForExistence(timeout: 60))
        reply.press()
        XCTAssertTrue(app.field("reply-field").waitForExistence(timeout: 60))
        XCTAssertFalse(app.segmentedControls.firstMatch.exists)
    }

    /// R opens the text sheet from the iPad's keyboard (§11), on a fresh launch each time, whose text then goes, or not. In the
    /// iOS 26.4.1 Simulator XCTest's Return reaches no app, a text field's included (`KeyMapUITests`), nor do its Escape,
    /// Enter and Tab, with ⌘ held or not, by the app's `typeKey` or the field's: the sheet's ⌘Return and Esc, its Send's
    /// `.keyboardShortcut(.return, modifiers: .command)` and its Cancel's `.cancelAction`, are stood in for by a tap on Send
    /// and on Cancel, the buttons they press. On the Mac XCTest's keys arrive, and the two keys themselves are typed:
    /// ⌘Return is the menu bar's Send there, which sends by the sheet's (`SheetSend`).
    func testRAndCommandReturnReplyFromTheKeyboard() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
        replyFromTheKeyboard()
        if onTheMac {
            app.typeKey(XCUIKeyboardKey.return.rawValue, modifierFlags: .command)
        } else {
            app.buttons["reply-send"].press()
        }
        XCTAssertTrue(app.staticTexts["Replied · ares-pipeline"].waitForExistence(timeout: 60))

        app.terminate()
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        replyFromTheKeyboard()
        if onTheMac {
            app.typeKey(XCUIKeyboardKey.escape.rawValue, modifierFlags: [])
        } else {
            app.buttons["Cancel"].press()
        }
        XCTAssertTrue(app.field("reply-field").waitForNonExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Undo"].exists)
    }

    // MARK: Chat from a card (Task 8)

    /// Chat about this on the poll is held, with its Undo on the strip, and opens the session's chat.
    func testChatAboutThisHoldsThenOpensTheChat() {
        chatAboutThePoll()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["ares-pipeline"].exists)
    }

    /// The Undo of a held Chat on the chat it opened goes back to the item, whose question shows again.
    func testUndoOfAHeldChatReturnsToTheItem() {
        chatAboutThePoll()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        app.buttons["Undo"].press()
        XCTAssertTrue(app.field("composer").waitForNonExistence(timeout: 60))   // the chat has gone, once it slides out
        detailShows(poll)
    }

    /// The Undo of a held Chat asked on an item of the pass other than the one the pass opened on goes back to that item
    /// (review 1 of Task 8). The pass opens on the prose yes/no, and ∧ goes back past the Positron poll to the poll.
    func testUndoOfAHeldChatOnAnotherItemOfThePassReturnsToIt() {
        app.row("qna:4a5b6c7d8e9f").press()
        detailShows(proseYesNo)
        app.buttons["prev-button"].press()
        detailShows("Retry the shard on gpu-7?")
        app.buttons["prev-button"].press()
        detailShows(poll)
        app.buttons["Chat"].press()
        XCTAssertTrue(app.staticTexts["Chat · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        app.buttons["Undo"].press()
        XCTAssertTrue(app.field("composer").waitForNonExistence(timeout: 60))   // the chat has gone, once it slides out
        detailShows(poll)
    }

    /// The Undo of a Reply held on the pass's first item, asked on a chat opened unheld from a later item, undoes the Reply
    /// and leaves the chat as it is: no held Chat opened it (review 1 of Task 8).
    func testUndoOfAnotherWriteLeavesAChatOpenedUnheld() {
        app.row("qna:2b3b5c56de32").press()
        detailShows(poll)
        app.buttons["Reply"].press()
        let field = app.field("reply-field")
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        field.typeText("Both.")
        app.buttons["reply-send"].press()
        XCTAssertTrue(app.staticTexts["Replied · ares-pipeline"].waitForExistence(timeout: 60))
        detailShows("Retry the shard on gpu-7?")   // the pass went on
        app.buttons["next-button"].press()
        detailShows(proseYesNo)
        app.buttons["Chat"].press()
        let composer = app.field("composer")
        XCTAssertTrue(composer.waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Replied · ares-pipeline"].exists)
        app.buttons["Undo"].press()
        XCTAssertTrue(app.buttons["Undo"].waitForNonExistence(timeout: 60))
        XCTAssertFalse(composer.waitForNonExistence(timeout: 5))   // the chat stays: no pop follows the Undo
    }

    /// No, then chat on the permission dialog takes John's text under the command, holds it, and opens the session's chat.
    /// Run on the iPad Pro 13-inch (M5) as well.
    func testNoThenChatTakesTextThenHolds() {
        app.row("qna:4e7a1c9b0d2f").press()
        let chat = app.buttons["Chat (No, then chat)"]
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        let field = app.field("reply-field")
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        XCTAssertTrue(replySheet.staticTexts["pytest -q gateway/tests"].exists)   // the sheet's own, not the item's beneath (M13)
        XCTAssertEqual(field.placeholderValue, "What should the agent do instead?")
        field.typeText("Run only the fast tests.")
        app.buttons["reply-send"].press()
        XCTAssertTrue(app.staticTexts["No, then chat · ingest-worker-2"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists)
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["ingest-worker-2"].exists)   // the chat chat:c3d4e5f6-1794010000
    }

    /// R8, R5: hera asks `Send as a command?` of a No, then chat's text that begins with `/`, once the text has gone out.
    /// No line under the field repeats the question while it is up, so that none is left however it closes; closed
    /// without Yes, by a tap outside its popover, or by its own Cancel where it has one, it leaves the sheet open on the
    /// text, nothing held, and the field with the keyboard again, though it took no typing while the send was out: what
    /// John types next, with no tap on the field, goes into it. Run on the iPad Pro 13-inch (M5) as well.
    func testTheCommandQuestionClosedWithoutYesLeavesNoLineAndTheKeyboard() {
        app.row("qna:4e7a1c9b0d2f").press()
        let chat = app.buttons["Chat (No, then chat)"]
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        let field = app.field("reply-field")
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        field.typeText("/compact")
        app.buttons["reply-send"].press()
        // The question's own title, never the line under the field.
        let asked = NSPredicate(format: "label == %@ AND identifier != %@", "Send as a command?", "reply-line")
        let question = onTheMac ? app.dialogText("Send as a command?") : app.staticTexts.matching(asked).firstMatch
        XCTAssertTrue(question.waitForExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["reply-line"].exists, "the line under the field repeats the question")   // R8
        // iOS 26 shows the question as a popover with no Cancel, on the iPhone too; the region outside it is the last of
        // those on screen, since an iPad has others beneath.
        let outside = app.otherElements.matching(identifier: "PopoverDismissRegion")
        if onTheMac {
            // The Mac's own alert, whose Cancel is Escape: after a click on that Cancel the first key typed was lost on
            // hera, ` now` coming as `now`.
            app.typeKey(XCUIKeyboardKey.escape.rawValue, modifierFlags: [])
        } else if outside.count > 0 {
            outside.element(boundBy: outside.count - 1).press()
        } else {
            // The sheet's own Cancel lies under the question's, which comes after it.
            let cancels = app.buttons.matching(identifier: "Cancel")
            XCTAssertEqual(cancels.count, 2)
            cancels.element(boundBy: cancels.count - 1).press()
        }
        XCTAssertTrue(question.waitForNonExistence(timeout: 60))
        XCTAssertTrue(field.exists, "the sheet stays open")
        XCTAssertFalse(app.staticTexts["reply-line"].exists)
        XCTAssertEqual(field.value as? String, "/compact")
        XCTAssertTrue(hasTheKeyboard(field))
        app.typeText(" now")                                // with no tap on the field
        XCTAssertEqual(field.value as? String, "/compact now")
        XCTAssertFalse(app.buttons["Undo"].exists)          // nothing is held
    }

    /// A pinned question's Chat in its own session's chat holds and stays in that chat: no second chat screen is stacked.
    func testChatAboutThisFromTheChatsOwnPinnedBarStaysInTheChat() {
        app.row("chat:0a1b2c3d-1794000000").press()
        let chat = app.buttons["Chat"]
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        XCTAssertTrue(app.staticTexts["Chat · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists)
        XCTAssertEqual(app.fields("composer").count, 1)
        XCTAssertTrue(app.navigationBars["ares-pipeline"].exists)
    }

    /// The prose yes/no's Chat, by the conductor, opens its session's empty chat at once: nothing is held. The chat is out of
    /// the stream until John sends (C3.4), so its bottom offers Next, not Done for now.
    func testAProseYesNosChatOpensItsSessionsEmptyChat() {
        app.row("qna:4a5b6c7d8e9f").press()
        let chat = app.buttons["Chat"]
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Undo"].exists)   // no strip: not held
        XCTAssertFalse(app.buttons["done-for-now"].exists)
        XCTAssertTrue(app.buttons["Next"].exists)
    }

    // MARK: Going back from a chat over the item screen (S2)

    /// Next in the chat Chat with the session opened over the prose yes/no goes back to the item screen, which shows the yes/no
    /// again, and the chat goes (S2). On the iPad the chat lies over the pager in the detail column, where a write to the path
    /// that kept the pager left the chat on screen; it is popped as the strip's Undo pops it. Run on the iPhone too.
    func testNextAfterChatWithTheSessionGoesBackToTheItem() {
        app.row("qna:4a5b6c7d8e9f").press()
        detailShows(proseYesNo)
        app.buttons["item-menu"].press()
        let entry = app.menuEntry("Chat with the session")
        XCTAssertTrue(entry.waitForExistence(timeout: 60))
        entry.press()
        let composer = app.field("composer"), next = app.buttons["Next"]
        XCTAssertTrue(composer.waitForExistence(timeout: 60) && next.waitForExistence(timeout: 60))
        next.press()
        XCTAssertTrue(composer.waitForNonExistence(timeout: 60), "Next left the chat on screen")
        detailShows(proseYesNo)
        XCTAssertTrue(app.itemScreenBar.exists)
    }

    /// Done for now in the prose chat a held Chat about this on the poll opened over the item screen goes back to the item
    /// screen, and the chat goes (S2). Run on the iPhone too.
    func testDoneForNowAfterAHeldChatGoesBackToTheItem() {
        chatAboutThePoll()
        let composer = app.field("composer"), done = app.buttons["done-for-now"]
        XCTAssertTrue(composer.waitForExistence(timeout: 60) && done.waitForExistence(timeout: 60))
        done.press()
        XCTAssertTrue(composer.waitForNonExistence(timeout: 60), "Done for now left the chat on screen")
        XCTAssertTrue(app.itemScreenBar.waitForExistence(timeout: 60))
        detailShows(poll)
    }

    // MARK: Positron (C1.6)

    /// M22, Review Focus 5 on the screen: the text typed into a Positron item's open sheet goes when the app leaves the front.
    /// The sheet on the Positron poll closes at background, and is gone once the app is back; opened again, its field is
    /// empty, since the flow kept the draft in memory only and dropped it. The Mac has no Home button, and its purges, the
    /// screen's lock and the idle purge among them, are the runbook's (README, rows L4 and L21).
    func testAPositronReplySheetClosesAndForgetsAtBackground() throws {
        try XCTSkipIf(onTheMac, "the Mac has no Home button: its purges are the runbook's (README, rows L4 and L21)")
        try XCTSkipIf(app.showsColumns, "iPhone only")
        app.row("qna:7d0e4b1c9a2f").press()
        detailShows("Retry the shard on gpu-7?")
        let reply = app.buttons["Reply"]
        XCTAssertTrue(reply.waitForExistence(timeout: 60))
        reply.press()
        let field = app.field("reply-field")
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        field.typeText("Shard 7 only.")
        XCTAssertEqual(field.value as? String, "Shard 7 only.")
        #if !targetEnvironment(macCatalyst)
        XCUIDevice.shared.press(.home)
        #endif
        XCTAssertTrue(app.wait(for: .runningBackground, timeout: 60) || app.wait(for: .runningBackgroundSuspended, timeout: 60))
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 60))
        XCTAssertTrue(field.waitForNonExistence(timeout: 60), "the Positron sheet stayed open across the background")
        detailShows("Retry the shard on gpu-7?")
        XCTAssertTrue(reply.waitForExistence(timeout: 60))
        reply.press()
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        XCTAssertNotEqual(field.value as? String, "Shard 7 only.")
    }

    // MARK: A chat with any session (Task 12)

    /// The ⋯ menu's Chat with the session on the prose yes/no opens ingest-worker-5's chat (`POST /v1/chats`, C3.4): nothing
    /// is held, and the chat, empty and out of the stream until John sends, offers Next, not Done for now.
    func testChatWithTheSessionFromTheItemMenu() {
        app.row("qna:4a5b6c7d8e9f").press()
        detailShows(proseYesNo)
        app.buttons["item-menu"].press()
        let entry = app.menuEntry("Chat with the session")
        XCTAssertTrue(entry.waitForExistence(timeout: 60))
        entry.press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["ingest-worker-5"].exists)
        XCTAssertFalse(app.buttons["Undo"].exists)   // no strip: not held
        XCTAssertFalse(app.buttons["done-for-now"].exists)
        XCTAssertTrue(app.buttons["Next"].exists)
    }

    // MARK: Permission dialogs (Task 10)

    /// On the iPad's keyboard Y arms the permission dialog's Yes, which reads `Return to confirm` under its command shown whole,
    /// and Return answers it from the item screen (§6.7, §11). In the iOS 26.4.1 Simulator XCTest's Return reaches no app
    /// (`KeyMapUITests`; typed here, it left the dialog armed and unanswered), so the palette's Confirm, the command Return runs
    /// (`KeyMap`'s `confirm`, pinned in `PermissionDialogContractTests`), confirms here.
    func testAPermissionDialogArmsWithYAndConfirmsWithReturn() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
        app.row("qna:4e7a1c9b0d2f").press()
        XCTAssertTrue(app.staticTexts["pytest -q gateway/tests"].waitForExistence(timeout: 60))
        app.typeKey("y", modifierFlags: [])
        let armed = app.staticTexts["armed-line"]
        XCTAssertTrue(armed.waitForExistence(timeout: 60))
        XCTAssertEqual(armed.label, "Return to confirm")
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Answered'")).firstMatch.exists)
        confirmFromThePalette()
        XCTAssertTrue(app.staticTexts["Answered 1 · ingest-worker-2"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists)
    }

    /// A risky row answers nothing from a swipe (§5.6, §6.7): its leading edge offers Open only, and its trailing edge Mark
    /// read without Chat, since its No, then chat is held and goes from the item screen.
    /// A row's swipe is touch's: on the Mac a right-click opens its actions in one menu (§11), which offers Open and Mark
    /// read, and neither an answer nor Chat.
    func testARiskyRowOffersOnlyOpen() {
        let row = app.row("qna:4e7a1c9b0d2f")
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        if onTheMac {
            row.openMenu()
            XCTAssertTrue(app.menuEntry("Open").waitForExistence(timeout: 60))
            XCTAssertFalse(app.menuEntries(beginningWith: "Answer ").firstMatch.exists)
            XCTAssertTrue(app.menuEntry("Mark read").exists)
            XCTAssertFalse(app.menuEntry("Chat").exists)
            app.typeKey(XCUIKeyboardKey.escape.rawValue, modifierFlags: [])
            return
        }
        row.swipeRight()
        XCTAssertTrue(app.buttons["Open"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Answer '")).firstMatch.exists)
        app.launchInFront()
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        row.swipeLeft()
        XCTAssertTrue(app.buttons["Mark read"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Chat"].exists)
        XCTAssertFalse(app.buttons["Open"].exists)
    }

    // MARK: Send again (Task 11)

    /// The prose chat's message under the restarted divider reads `Not sent: the session is working` and offers Send again,
    /// which goes as a held write: the strip says `Message to ares-pipeline`, with its Undo (C3.4, §7.7). On an iPhone the chat
    /// opens at its first unread message, the button under the pinned poll's panel, where XCTest still calls it hittable and
    /// a tap answers the poll: the messages are dragged up until the button is above the poll's question, so that the tap
    /// reaches the button.
    func testSendAgainUnderTheRestartedDivider() {
        app.row("chat:0a1b2c3d-1794000000").press()
        XCTAssertTrue(app.staticTexts["Session restarted 14:10: new conversation"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Not sent: the session is working"].waitForExistence(timeout: 60))
        let sendAgain = app.buttons["Send again"], question = app.staticTexts["item-question"]
        XCTAssertTrue(sendAgain.waitForExistence(timeout: 60) && question.waitForExistence(timeout: 60))
        let messages = app.scrollViews.firstMatch
        for _ in 0..<3 where sendAgain.frame.maxY >= question.frame.minY {
            // On the Mac the drag left the list where it was: the pointer's wheel moves it, turned over the messages above
            // the pinned question, since over the button it would be turned over the panel that covers it.
            if onTheMac {
                question.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 100, dy: -60)).scroll(byDeltaX: 0, deltaY: -100)
                continue
            }
            messages.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
                .press(forDuration: 0.1, thenDragTo: messages.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05)))
        }
        XCTAssertLessThan(sendAgain.frame.maxY, question.frame.minY)
        sendAgain.press()
        if onTheMac {
            // A defect of the Mac's build (README, "The UI test pass"): the click sends nothing, and the list goes back to
            // where the chat opened, the button under the panel again. With the composer focused first, which takes the
            // list to its end, the same click sends. An expected failure until it is mended, which then fails the test.
            XCTExpectFailure("On the Mac a click on Send again, brought over the pinned question by the wheel, sends nothing") {
                XCTAssertTrue(app.staticTexts["Message to ares-pipeline"].waitForExistence(timeout: 10))
            }
            return
        }
        XCTAssertTrue(app.staticTexts["Message to ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists)
    }

    /// Waits up to 60 s until the question the item screen shows is `question`, read from its pinned panel's `item-question`
    /// element (M13): on the iPad the stream beside the detail shows each row's question as its own text, so a question looked
    /// for anywhere on screen is found whatever the detail shows. Where a chat lies over the item screen and pins a question,
    /// the caller first waits for the chat to go.
    private func detailShows(_ question: String, file: StaticString = #filePath, line: UInt = #line) {
        let shown = NSPredicate(format: "label == %@", question)
        let result = XCTWaiter.wait(for: [expectation(for: shown, evaluatedWith: app.staticTexts["item-question"])], timeout: 60)
        XCTAssertEqual(result, .completed, question, file: file, line: line)
    }

    /// Whether `field` has the keyboard's focus, within 60 s: XCUITest's own `hasKeyboardFocus` attribute, read by key,
    /// since the Simulator shows no software keyboard while a hardware one is connected.
    private func hasTheKeyboard(_ field: XCUIElement) -> Bool {
        let focused = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: field)
        return XCTWaiter.wait(for: [focused], timeout: 60) == .completed
    }

    /// The text sheet, as one container (`ReplySheet`), whatever type XCUITest gives it.
    private var replySheet: XCUIElement {
        app.descendants(matching: .any)["reply-sheet"]
    }

    /// Opens the poll and taps its Chat, Chat about this: the strip says it is held, with its Undo.
    private func chatAboutThePoll() {
        app.row("qna:2b3b5c56de32").press()
        detailShows(poll)
        app.buttons["Chat"].press()
        XCTAssertTrue(app.staticTexts["Chat · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists)
    }

    /// Runs the palette's Confirm, the command Return runs on an armed answer. ⌘K is typed again, at most three times, until
    /// the palette's field shows: in the iOS 26.4.1 Simulator XCTest now and then types a key without its ⌘ (`KeyMapUITests`).
    private func confirmFromThePalette() {
        let field = app.field("palette-field")
        for _ in 0..<3 where !field.exists {
            app.typeKey("k", modifierFlags: .command)
            _ = field.waitForExistence(timeout: 3)
        }
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        field.typeText("Confirm")
        let confirm = app.buttons["palette-action-Confirm"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 60))
        confirm.press()
    }

    /// Opens the poll, types R, and writes `Both.` in the text sheet R opens.
    private func replyFromTheKeyboard() {
        app.row("qna:2b3b5c56de32").press()
        detailShows(poll)
        app.typeKey("r", modifierFlags: [])
        let field = app.field("reply-field")
        XCTAssertTrue(field.waitForExistence(timeout: 60))
        field.typeText("Both.")
    }
}
