import XCTest

/// Phase 2D's declared questions, on the fixture `declared-basic`: a declared poll answered on its screen and in its
/// session's chat, a menu's card that a declaration decorates, a chat a declaration makes blocking, and a held page
/// (C8.12, C8.10). Fixture mode's clock stands still, so no hold falls due here: receipts, withdrawals and a message's
/// close are Core tests' (`DeclaredFakeGatewayTests`, `DeclaredPollContractTests`, `DeclaredShapesContractTests`).
@MainActor
final class DeclaredUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    /// The declared poll, C8.12's example, and the menu's card that a declaration decorates.
    let poll = "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", menu = "qna:5d6e7f8a9b0c"
    let question = "Push the ingest fix to origin/main now?"
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "declared-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            XCTAssertTrue(app.row("ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14").waitForExistence(timeout: 60))
            return app
        }
    }

    /// A declared poll reads as a poll with letters (C8.12): its row, its header's status line, a prose card's, its default
    /// line, and its options with the recommended one marked; it offers no Reply, and its answer is held with its Undo.
    func testADeclaredPollIsAnsweredOnItsScreen() {
        XCTAssertEqual(app.row(poll).label, "Poll, blocking, protected, ares-pipeline, on hera, 11 minutes ago. Push the ingest fix to origin/main now?. ⏲ 16:08")
        app.row(poll).press()
        detailShows(question)
        XCTAssertTrue(app.staticTexts["Waiting at a prompt for 11 min · Claude · my-sessions"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["default-line"].label, "Default by 16:08: Hold · in 1 h 48 min")
        XCTAssertEqual(app.buttons["option-A"].label, "Answer A: Push now, recommended")
        XCTAssertEqual(app.buttons["option-B"].label, "Answer B: Hold")
        XCTAssertFalse(app.buttons["Reply"].exists)
        app.buttons["option-B"].press()
        XCTAssertTrue(app.staticTexts["Answered B · ares-pipeline"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
        app.buttons["Undo"].press()
        detailShows(question)   // back on the poll, its options offered again
        XCTAssertTrue(app.buttons["option-A"].waitForExistence(timeout: 60))
    }

    /// While its session's chat is on screen an open declared poll is an answer bar above the composer, the same item as
    /// its row, and is answered there (C8.12, §7.1).
    func testADeclaredPollIsPinnedInItsSessionsChatAndAnsweredThere() {
        app.row(poll).press()
        detailShows(question)
        app.buttons["Chat"].press()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["option-A"].waitForExistence(timeout: 60))   // the same item, above the composer
        app.buttons["option-A"].press()
        XCTAssertTrue(app.staticTexts["Answered A · ares-pipeline"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
    }

    /// A decorated card keeps its menu's status line, digit keys and escapes, and shows what its declaration adds: the
    /// time-sensitive mark, the deadline with its default, the recommendation and the raised risk (ruling 4, C8.12).
    func testADecoratedCardShowsWhatItsDeclarationAdds() {
        XCTAssertTrue(app.row(menu).waitForExistence(timeout: 60))
        XCTAssertEqual(app.row(menu).label, "Poll, blocking, risky, nix-rebuild, on hera, 6 minutes ago. Switch hera to the new generation now?. ⏲ 15:05. time-sensitive")
        app.row(menu).press()
        detailShows("Switch hera to the new generation now?")
        XCTAssertTrue(app.staticTexts["Waiting at a menu for 6 min · Claude · my-sessions"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["default-line"].label, "Default by 15:05: Wait for tonight · in 44 min")
        XCTAssertEqual(app.buttons["option-2"].label, "Answer 2: Wait for tonight, recommended")
        XCTAssertEqual(app.buttons["option-1"].label, "Answer 1: Switch now")
        XCTAssertTrue(app.buttons["Reply"].exists)   // the card's own escapes stand
    }

    /// A chat a declaration makes blocking reads `blocking` with its deadline, and a held page reads as a notice whose
    /// line is the gateway's, shown as it stands (C8.12, C8.10).
    func testAHeldPageAndABlockingChatReadAsTheirRows() {
        let held = app.row("page:95b451e65285445e2e6fbec520065016"), chat = app.row("chat:d5e6f7a8-1794050000")
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        XCTAssertEqual(chat.label, "Chat, blocking, ares-eval, on hera, 3 minutes ago. What should the eval's pass mark be, and why?. ⏲ 15:20")
        for _ in 0..<3 where !held.exists { app.swipeTheList(up: true) }   // the fifth row, in the rest run: the List may not have made it yet
        XCTAssertTrue(held.waitForExistence(timeout: 60))
        XCTAssertEqual(held.label, "Notice, nix-rebuild, on hera, 1 minute ago. Continue withheld: the composer or a live menu holds input; answer or recover it in the session.")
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
}
