import XCTest

@MainActor
final class ChatUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            // The chat's row and the page's are the rest run's second and third, below the fold of an iPhone's stream, where a
            // list has no cell for them: once the stream shows, it is swiped up until both are drawn.
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            let rows = [app.row("chat:48d63b54-1793914207"), app.row("page:fedcba9876543210fedcba9876543210")]
            for _ in 0..<3 where !rows.allSatisfy(\.exists) { app.swipeTheList(up: true) }
            XCTAssertTrue(app.row("chat:48d63b54-1793914207").waitForExistence(timeout: 60))
            return app
        }
    }
    func testChipsComposerAndNext() {
        app.row("chat:48d63b54-1793914207").press()
        XCTAssertTrue(app.buttons["chip-Yes"].waitForExistence(timeout: 60) && app.buttons["done-for-now"].exists)
        // The composer is a vertical text field, which XCUITest types as a text field, though a text view draws it.
        app.textFields["composer"].press(); app.textFields["composer"].typeText("Yes, migrate it.")
        app.buttons["send"].press()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 60))
    }
    func testProsePagesNeedThePane() {
        app.row("page:fedcba9876543210fedcba9876543210").press()
        XCTAssertTrue(app.staticTexts["Answer in the pane"].waitForExistence(timeout: 60) && app.buttons["Pane"].exists)
    }
    /// Ruling on Task 34's composing (Task 35b): while John writes, a question pinned in the chat collapses to its question's
    /// line and its bar, so that the messages keep their room: its default line goes, and its answers stay in reach.
    func testAPinnedQuestionCollapsesWhileJohnWrites() {
        let question = app.row("stq:ingest-steward:ingest-2")
        for _ in 0..<3 where !question.isHittable { app.swipeTheList(up: false) }
        question.press()
        // The steward question's Chat opens its steward's chat, which pins the question.
        app.buttons["Chat"].firstMatch.press()
        let composer = app.textFields["composer"], defaultLine = app.staticTexts["default-line"]
        XCTAssertTrue(composer.waitForExistence(timeout: 60) && defaultLine.waitForExistence(timeout: 60))
        composer.press()
        XCTAssertTrue(defaultLine.waitForNonExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["item-question"].exists && app.buttons["option-A"].exists && app.buttons["option-B"].exists)
    }
    /// F4: while John writes in a chat that pins its session's risky dialogs, the collapsed panels keep what §6.7 guards: the
    /// permission dialog's command whole with its warning, and the risky yes/no's question whole. `chat-risky` is
    /// `stream-basic` with a discussion chat of the session that asks both.
    func testACollapsedPanelKeepsARiskyDialogsCommand() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "chat-risky", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        let chat = app.row("chat:c3d4e5f6-1794010000")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        for _ in 0..<3 where !chat.exists || !chat.isHittable { app.swipeTheList(up: true) }
        chat.press()
        let composer = app.textFields["composer"]
        let command = app.staticTexts
            .containing(NSPredicate(format: "label CONTAINS %@", "sudo systemctl restart ingest-worker")).firstMatch
        let warning = app.staticTexts["Runs as root on andoria-08"]
        let question = app.staticTexts["Shall I restart ingest-worker on andoria-08 now?"]
        let defaultLine = app.staticTexts["default-line"]
        XCTAssertTrue(composer.waitForExistence(timeout: 60) && command.waitForExistence(timeout: 60))
        XCTAssertTrue(warning.exists && question.exists && defaultLine.exists)
        composer.press()
        // The panels collapse, their default lines going, and the command, its warning and the risky question stay.
        XCTAssertTrue(defaultLine.waitForNonExistence(timeout: 60))
        XCTAssertTrue(command.exists && warning.exists && question.exists)
    }
    /// Surprise 3 of the second run on the development gateway, rulings (a) and (c): after polls answered in a chat, each
    /// answered bar kept a Next over the composer's own, and with the keyboard up the bars' Next buttons were cut. A
    /// steward's question answered in its steward's chat leaves the stream and keeps its place, with Next, drawn whole
    /// within its panel. While John writes it is its line and its state alone: one Next is left, the chat's own under
    /// the composer, hittable and whole within the chat's panel, and the newest message is not under the pinned bottom
    /// where the screen has the height for it.
    func testAnAnsweredPinnedQuestionLeavesOneWholeNextWhileJohnWrites() {
        let question = app.row("stq:ingest-steward:ingest-2")
        for _ in 0..<3 where !question.isHittable { app.swipeTheList(up: false) }
        question.press()
        app.buttons["Chat"].firstMatch.press()
        let composer = app.textFields["composer"], defaultLine = app.staticTexts["default-line"]
        let answered = panel("pinned-stq:ingest-steward:ingest-2"), own = panel("chat-panel")
        XCTAssertTrue(composer.waitForExistence(timeout: 60) && answered.waitForExistence(timeout: 60))
        // Answered there: no option is left on its panel, which keeps its place with a Next of its own, whole.
        answered.buttons["option-A"].press()
        XCTAssertTrue(answered.buttons["Next"].waitForExistence(timeout: 60))
        XCTAssertFalse(answered.buttons["option-A"].exists || answered.buttons["option-B"].exists)
        assertWhole(answered.buttons["Next"], in: answered)
        // John writes: the panel collapses to its line and its state, and the one Next is the chat's own.
        composer.press()
        XCTAssertTrue(defaultLine.waitForNonExistence(timeout: 60))
        composer.typeText("Seed it after the deploy.")
        app.buttons["send"].press()
        let message = app.staticTexts["Seed it after the deploy."], next = own.buttons["Next"]
        XCTAssertTrue(message.waitForExistence(timeout: 60) && next.waitForExistence(timeout: 60))
        XCTAssertTrue(answered.staticTexts["item-question"].exists && answered.staticTexts["Sending A"].exists)
        XCTAssertFalse(answered.buttons["Next"].exists)
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Next'")).count, 1)
        XCTAssertTrue(next.isHittable)
        assertWhole(next, in: own)
        // The pinned bottom begins at the answered question's panel. Where it leaves the message its height under the
        // bars, the message is over it; on an iPhone with the keyboard up it does, with one answered question pinned.
        let top = answered.frame.minY, bars = app.navigationBars.firstMatch.frame.maxY
        if top - bars >= message.frame.height + 44 {
            XCTAssertLessThanOrEqual(message.frame.maxY, top + 1)
        }
    }
    /// Ruling (a) on the same surprise: a Next on a pinned panel is drawn whole wherever it is drawn. `chat-risky`'s chat
    /// pins a permission dialog and a risky yes/no, and at an accessibility size the two panels and the composer want
    /// more height than an iPhone has, so each panel scrolls what does not fit. The yes/no answered there keeps its
    /// place with Next, which stands under its panel's scrolling region, within the panel, and can be tapped.
    func testAPinnedPanelsNextIsWholeWhereThePanelsScroll() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "chat-risky", "-AIFixtureNow", "2026-11-07T22:20:05.000Z",
                               "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        app.launchInFront()
        let chat = app.row("chat:c3d4e5f6-1794010000")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        for _ in 0..<6 where !chat.exists || !chat.isHittable { app.swipeTheList(up: true) }
        chat.press()
        let answered = panel("pinned-qna:4a5b6c7d8e9f"), yes = answered.buttons["option-1"]
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60) && yes.waitForExistence(timeout: 60))
        // The option may lie in the part of its panel that scrolls: it is brought up before it is tapped.
        for _ in 0..<4 where !yes.isHittable { answered.swipeTheList(up: true) }
        yes.press()
        let next = answered.buttons["Next"]
        XCTAssertTrue(next.waitForExistence(timeout: 60))
        assertWhole(next, in: answered)
        XCTAssertTrue(next.isHittable)
    }
    /// Surprise 1 of the third run on the development gateway: with the keyboard up, the chat's newest messages lay under
    /// the composer's panel, and a held message's Send again could not be tapped. The composer focused, the list goes to its
    /// end: the newest message ends over the pinned bottom and Send again is in reach. Tapped, it sends again, and the list
    /// follows the message that joins, whose `Sent` line shows over the pinned bottom. `handover-basic`'s chat is longer
    /// than an iPhone's list with the keyboard up.
    func testTheNewestMessageIsInSightOverThePinnedBottomWhileJohnWrites() {
        let composer = openTheHandoverChat(), own = panel("chat-panel"), sendAgain = app.buttons["Send again"]
        composer.press()
        XCTAssertTrue(eventually { self.isOver(self.app.textsOfTheDetail("Migrate tonight without those three?").first, own) })
        XCTAssertTrue(eventually { self.isOver(sendAgain, own) })
        sendAgain.press()
        let sent = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Sent ")).firstMatch
        XCTAssertTrue(sent.waitForExistence(timeout: 120))
        XCTAssertTrue(eventually { self.isOver(sent, own) })
        XCTAssertFalse(sendAgain.exists)
    }
    /// The same after a message is sent, from wherever John read: he writes, scrolls the list back, and sends, and the list
    /// goes to its end, where his message joins in sight, over the pinned bottom, the keyboard still up. The held
    /// message's Send again, which the list has left behind on an iPhone, is scrolled back to; tapped, it sends again and
    /// takes the list to its end, where the message that joins, under the held one's words, shows over the pinned bottom.
    func testAMessageJohnSendsJoinsInSightAndSendAgainTakesTheListToItsEnd() {
        let composer = openTheHandoverChat(), own = panel("chat-panel"), sendAgain = app.buttons["Send again"]
        composer.press(); composer.typeText("Skip those three.")
        XCTAssertTrue(eventually { self.isOver(self.app.textsOfTheDetail("Migrate tonight without those three?").first, own) })
        scrollBack(over: own)
        app.buttons["send"].press()
        let mine = app.staticTexts["Skip those three."]
        XCTAssertTrue(mine.waitForExistence(timeout: 60))
        XCTAssertTrue(eventually { self.isOver(mine, own) })
        if !isOver(sendAgain, own) { scrollBack(over: own) }
        XCTAssertTrue(eventually { self.isOver(sendAgain, own) })
        sendAgain.press()
        XCTAssertTrue(sendAgain.waitForNonExistence(timeout: 120))
        XCTAssertTrue(eventually {
            let again = self.app.textsOfTheDetail("Migrate tonight.")
            return again.count == 2 && self.isOver(again.last, own)
        })
    }
    /// A chat longer than the screen, as `handover-basic`'s is on an iPhone at the largest of the standard sizes, opens at
    /// its first unread message with its newest under the pinned bottom. The composer taking the focus takes the list to
    /// its end, the newest message in sight over the pinned bottom; and from where John has scrolled back, so does a
    /// chip, whose message joins in sight.
    func testTakingTheComposerOrAChipTakesALongChatToItsEnd() throws {
        let composer = openTheHandoverChat(size: "UICTContentSizeCategoryXXXL"), own = panel("chat-panel")
        let newest = { self.app.textsOfTheDetail("Migrate tonight without those three?").first }
        XCTAssertTrue(app.staticTexts["Shall I migrate it tonight?"].firstMatch.waitForExistence(timeout: 60))
        try XCTSkipIf(isOver(newest(), own), "the chat shows whole on this screen")
        composer.press()
        XCTAssertTrue(eventually { self.isOver(newest(), own) })
        scrollBack(over: own)
        XCTAssertTrue(eventually { !self.isOver(newest(), own) })
        app.buttons["chip-Yes"].press()
        let yes = app.staticTexts.matching(NSPredicate(format: "label == %@", "Yes"))
        XCTAssertTrue(eventually { yes.allElementsBoundByIndex.contains { self.isOver($0, own) } })
    }
    /// Opens `handover-basic`'s chat, whose held message offers Send again under an agent message shown after it, with the
    /// fixture's gateway ticking, at the text size `size` where one is given, and answers its composer.
    private func openTheHandoverChat(size: String? = nil) -> XCUIElement {
        app.terminate()
        app.launchArguments = ["-AIFixture", "handover-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AIFixtureTicks", "YES"]
            + (size.map { ["-UIPreferredContentSizeCategoryName", $0] } ?? [])
        app.launchInFront()
        let chat = app.row("chat:e6f7a8b9-1794060000"), composer = app.textFields["composer"]
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        XCTAssertTrue(composer.waitForExistence(timeout: 60))
        return composer
    }
    /// Scrolls the list back a little, as John does to read: a drag down it, over the pinned bottom, which begins at
    /// `bottom`'s top, slow and held at its end, so that the list does not coast on. On the Mac, whose application
    /// element has no frame to place the drag by, the pointer's wheel scrolls the list back as far, at the drag's middle.
    private func scrollBack(over bottom: XCUIElement) {
        if onTheMac {
            let over = bottom.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(CGVector(dx: 0, dy: -95))
            return over.scroll(byDeltaX: 0, deltaY: 90)
        }
        let origin = app.coordinate(withNormalizedOffset: .zero), top = bottom.frame.minY, x = bottom.frame.midX
        origin.withOffset(CGVector(dx: x, dy: top - 140)).press(
            forDuration: 0.1, thenDragTo: origin.withOffset(CGVector(dx: x, dy: top - 50)), withVelocity: .slow,
            thenHoldForDuration: 0.5)
    }
    /// Whether `element` is in sight over the pinned bottom, which begins at `bottom`'s top: it ends above it and begins
    /// under the navigation bar, which an element of the list scrolled beneath it still counts as hittable under, and it
    /// can be tapped.
    private func isOver(_ element: XCUIElement?, _ bottom: XCUIElement) -> Bool {
        guard let element, element.exists, bottom.exists else { return false }
        let bars = app.navigationBars.allElementsBoundByIndex.map(\.frame.maxY).max() ?? 0
        return element.frame.minY >= bars && element.frame.maxY <= bottom.frame.minY + 1 && element.isHittable
    }
    /// Waits until `holds` does, asked four times a second, for a minute at most.
    private func eventually(_ holds: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(60)
        while !holds() {
            if Date() > end { return false }
            Thread.sleep(forTimeInterval: 0.25)
        }
        return true
    }
    /// The container `id` names: a pinned question's panel, `pinned-<item id>`, or the chat's own, `chat-panel`.
    private func panel(_ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }
    /// `button` is drawn whole within `panel`: its frame, which is the whole button's though a scrolling region cuts it,
    /// lies inside the panel's.
    private func assertWhole(_ button: XCUIElement, in panel: XCUIElement, line: UInt = #line) {
        XCTAssertTrue(
            panel.frame.insetBy(dx: -1, dy: -1).contains(button.frame),
            "\(button.frame) is not within \(panel.frame)", line: line)
    }
    /// Ruling on Task 34's Undo (Task 35b): John's message in its hold shows Undo under it while the strip's Undo is that
    /// hold's, found by the hold's id: the strip's Undo and the message's.
    func testAHeldMessageShowsTheUndoOfItsHold() {
        app.row("chat:48d63b54-1793914207").press()
        let composer = app.textFields["composer"]
        XCTAssertTrue(composer.waitForExistence(timeout: 60))
        composer.press(); composer.typeText("Yes, migrate it.")
        app.buttons["send"].press()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Undo'")).count, 2)
    }
    /// M46: the chat's messages, which `stream-basic` carries, show as their formats say. The agent's older message is
    /// Markdown: its asterisks are read as emphasis and its link shows its words, and at 14 lines it folds to its first three,
    /// which Show more opens whole. John's message is plain: its asterisks and brackets show as he sent them. Undo still shows
    /// under a message of his in its hold.
    func testTheChatsMessagesShowAsTheirFormatsSay() {
        app.row("chat:48d63b54-1793914207").press()
        let rendered = NSPredicate(format: "label CONTAINS %@",
                                   "Two layouts would work for the archive: day segments or one file per source.")
        XCTAssertTrue(app.staticTexts.containing(rendered).firstMatch.waitForExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "**day segments** or")).firstMatch.exists)
        XCTAssertTrue(app.staticTexts["Take **day segments**, as in [archive layouts](https://example.com/archive-layouts)."].exists)
        XCTAssertTrue(app.staticTexts["Day segments it is."].exists)
        let rest = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "rotation needs its own job")).firstMatch
        XCTAssertFalse(rest.exists, "folded to its first three lines")
        app.buttons["Show more"].press()
        XCTAssertTrue(rest.waitForExistence(timeout: 60))
        let composer = app.textFields["composer"]
        composer.press(); composer.typeText("Yes, migrate it.")
        app.buttons["send"].press()
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Undo'")).count, 2)
    }
    /// §15 (ruling on Task 34's Send, Task 35b): the Send control's hit area is at least 44 by 44 points.
    func testTheSendControlIsAtLeast44PointsSquare() {
        app.row("chat:48d63b54-1793914207").press()
        let send = app.buttons["send"]
        XCTAssertTrue(send.waitForExistence(timeout: 60))
        XCTAssertGreaterThanOrEqual(send.frame.width, 44)
        XCTAssertGreaterThanOrEqual(send.frame.height, 44)
    }
    /// Phase 2E (C3.4, C8.3; CC-74): a later message and a message shown after a hold are listed as the session's own, and Send
    /// again under them names the newest, so that hera's director takes the turn. Had the app named another message, or none,
    /// the new message would read `Held: nothing sent` again and never `Sent`. The launch has the fixture's gateway tick
    /// (`-AIFixtureTicks`), so that the hold falls due and the director's tick comes.
    func testSendAgainNamesTheNewestMessageTheChatLists() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "handover-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AIFixtureTicks", "YES"]
        app.launchInFront()
        let chat = app.row("chat:e6f7a8b9-1794060000")
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        XCTAssertTrue(app.staticTexts["Shall I skip those three and migrate the rest?"].firstMatch.waitForExistence(timeout: 60))
        let sendAgain = app.buttons["Send again"]
        // The list is lazy: the held turn and the message after it are drawn once they are scrolled to.
        for _ in 0..<3 where !sendAgain.isHittable { app.swipeTheList(up: true) }
        XCTAssertTrue(app.staticTexts["Held: nothing sent"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Migrate tonight without those three?"].firstMatch.waitForExistence(timeout: 60))
        // On an iPad the stream stays beside the chat, and the chat's row there reads the same ask: the chat's own texts
        // are asked, which hold the message shown after the hold once.
        XCTAssertEqual(app.textsOfTheDetail("Migrate tonight without those three?").count, 1)
        sendAgain.press()
        let sent = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Sent ")).firstMatch
        for _ in 0..<3 where !sent.waitForExistence(timeout: 20) { app.swipeTheList(up: true) }
        XCTAssertTrue(sent.waitForExistence(timeout: 120))
        XCTAssertFalse(sendAgain.exists)   // the original offers it no longer, and the new message was not held
    }
}
