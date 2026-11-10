import XCTest

@MainActor
final class AccessibilityUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks. Each test launches the app
    // itself, since some of them add the text size to the fixture's arguments.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
            return app
        }
    }
    func testLargestTextStacksThePanel() {
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.buttons["Context"].waitForExistence(timeout: 10))
        XCTAssertGreaterThan(app.buttons["option-1"].frame.width, app.windows.firstMatch.frame.width * 0.8)
    }
    func testRowsSpeakKindRiskAndAsk() {
        app.launch()
        XCTAssertTrue(app.row("qna:4a5b6c7d8e9f").waitForExistence(timeout: 10))
        XCTAssertTrue(app.row("qna:4a5b6c7d8e9f").label.hasPrefix("Yes or no, blocking, risky, ingest-worker-2, on andoria-08"))
    }

    // MARK: Beyond the brief

    /// AX3 is the first size at which the item screen stacks (§6.2): there a question's two options, side by side at the
    /// default size, stack at full width, in the producer's order. The fixture's Positron item has two; its bar has them once
    /// its whole copy, its text, has come.
    func testFromAX3TwoOptionsStackAtFullWidth() {
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"]
        app.launch()
        let positron = app.row("qna:7d0e4b1c9a2f")
        XCTAssertTrue(positron.waitForExistence(timeout: 10))
        for _ in 0..<3 where !positron.isHittable { app.swipeUp() }
        positron.tap()
        XCTAssertTrue(app.buttons["Context"].waitForExistence(timeout: 10))
        let first = app.buttons["option-1"].frame, second = app.buttons["option-2"].frame
        let width = app.windows.firstMatch.frame.width
        XCTAssertGreaterThan(first.width, width * 0.8)
        XCTAssertGreaterThan(second.width, width * 0.8)
        XCTAssertLessThanOrEqual(first.maxY, second.minY)
    }

    /// VoiceOver reads `unopened` after a row's label until John opens its item, and nothing more once he has (§5.2, §15).
    func testARowReadsUnopenedUntilItsItemIsOpened() {
        app.launch()
        let row = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        XCTAssertEqual(row.value as? String, "unopened")
        row.tap()
        XCTAssertTrue(app.buttons["option-1"].waitForExistence(timeout: 5))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        let opened = expectation(for: NSPredicate(format: "value == ''"), evaluatedWith: row)
        XCTAssertEqual(XCTWaiter.wait(for: [opened], timeout: 5), .completed)
    }

    /// Every button of the app's own on the stream, an item's screen, a steward's question, a notice and a chat is at least 44 by
    /// 44 pt (§15). The navigation bar's are the system's, on its glass, and so is a disclosure group's chevron, which has no
    /// name of its own and which the label's row beside it opens as well; the composer's field has a test of its own.
    func testTheAppsButtonsAreAtLeast44PointsSquare() {
        app.launch()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        assertButtonsAreAtLeast44PointsSquare(on: "the stream")
        for id in ["qna:2b3b5c56de32", "stq:ingest-steward:ingest-2"] {
            app.row(id).tap()
            XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 5))
            assertButtonsAreAtLeast44PointsSquare(on: id)
            app.navigationBars.buttons.element(boundBy: 0).tap()
            XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 5))
        }
        let notice = app.row("page:0123456789abcdef0123456789abcdef"), chat = app.row("chat:48d63b54-1793914207")
        for _ in 0..<3 where !(notice.exists && chat.exists) { app.swipeUp() }
        notice.tap()
        XCTAssertTrue(app.staticTexts["notice-text"].waitForExistence(timeout: 5))
        assertButtonsAreAtLeast44PointsSquare(on: "the notice")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(chat.waitForExistence(timeout: 5))
        chat.tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 5))
        assertButtonsAreAtLeast44PointsSquare(on: "the chat")
    }

    /// The composer's capsule is 44 pt tall about a field one line of text tall: a tap on the capsule above the field puts
    /// John in the field (§15).
    func testATapOnTheComposersCapsuleFocusesItsField() {
        app.launch()
        let chat = app.row("chat:48d63b54-1793914207")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        for _ in 0..<3 where !chat.exists { app.swipeUp() }
        chat.tap()
        let composer = app.textFields["composer"]
        XCTAssertTrue(composer.waitForExistence(timeout: 5))
        let field = composer.frame
        XCTAssertLessThan(field.height, 44)
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: field.midX, dy: field.minY - 7)).tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    }

    /// Fails for each button on screen, outside the navigation bar and with a name, whose frame is under 44 pt either way.
    private func assertButtonsAreAtLeast44PointsSquare(on screen: String, file: StaticString = #filePath, line: UInt = #line) {
        guard let snapshot = try? app.snapshot() else { return XCTFail("No snapshot of \(screen)", file: file, line: line) }
        let window = app.windows.firstMatch.frame
        var small: [String] = []
        func walk(_ element: any XCUIElementSnapshot) {
            if element.elementType == .navigationBar { return }
            let frame = element.frame
            if element.elementType == .button, !element.label.isEmpty, window.contains(frame),
               frame.width < 43.5 || frame.height < 43.5 {
                small.append("\(element.label) \(Int(frame.width))×\(Int(frame.height))")
            }
            element.children.forEach(walk)
        }
        walk(snapshot)
        XCTAssertEqual(small, [], "Buttons under 44 pt on \(screen)", file: file, line: line)
    }
}
