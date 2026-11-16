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
    func testLargestTextStacksThePanel() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument (AX5) does not take on the Mac, which draws at its own text size (tried on hera, 2026-11-16; README)")
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launchInFront()
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.buttons["Context"].waitForExistence(timeout: 60))
        // The item's screen: the window on an iPhone, the detail column on an iPad.
        XCTAssertTrue(app.itemScreenBar.exists)
        XCTAssertGreaterThan(app.buttons["option-1"].frame.width, app.itemScreenBar.frame.width * 0.8)
    }
    func testRowsSpeakKindRiskAndAsk() {
        app.launchInFront()
        XCTAssertTrue(app.row("qna:4a5b6c7d8e9f").waitForExistence(timeout: 60))
        XCTAssertTrue(app.row("qna:4a5b6c7d8e9f").label.hasPrefix("Yes or no, blocking, risky, ingest-worker-2, on andoria-08"))
    }

    // MARK: Beyond the brief

    /// AX3 is the first size at which the item screen stacks (§6.2): there a question's two options, side by side at the
    /// default size, stack at full width, in the producer's order. The fixture's Positron item has two; its bar has them once
    /// its whole copy, its text, has come.
    func testFromAX3TwoOptionsStackAtFullWidth() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument (AX3) does not take on the Mac, which draws at its own text size (tried on hera, 2026-11-16; README)")
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"]
        app.launchInFront()
        let positron = app.row("qna:7d0e4b1c9a2f")
        XCTAssertTrue(positron.waitForExistence(timeout: 60))
        for _ in 0..<3 where !positron.isHittable { app.swipeTheList(up: true) }
        positron.press()
        XCTAssertTrue(app.buttons["Context"].waitForExistence(timeout: 60))
        let first = app.buttons["option-1"].frame, second = app.buttons["option-2"].frame
        XCTAssertTrue(app.itemScreenBar.exists)
        let width = app.itemScreenBar.frame.width
        XCTAssertGreaterThan(first.width, width * 0.8)
        XCTAssertGreaterThan(second.width, width * 0.8)
        XCTAssertLessThanOrEqual(first.maxY, second.minY)
    }

    /// VoiceOver reads `unopened` after a row's label until John opens its item, and nothing more once he has (§5.2, §15).
    func testARowReadsUnopenedUntilItsItemIsOpened() {
        app.launchInFront()
        let row = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        XCTAssertEqual(row.value as? String, "unopened")
        row.press()
        XCTAssertTrue(app.buttons["option-1"].waitForExistence(timeout: 60))
        app.backOnTheStack()
        let opened = expectation(for: NSPredicate(format: "value == ''"), evaluatedWith: row)
        XCTAssertEqual(XCTWaiter.wait(for: [opened], timeout: 60), .completed)
    }

    /// Every button of the app's own on the stream, an item's screen, a steward's question, a notice and a chat is at least 44 by
    /// 44 pt (§15). The navigation bar's are the system's, on its glass, and so is a disclosure group's chevron, which has no
    /// name of its own and which the label's row beside it opens as well; the composer's field has a test of its own.
    func testTheAppsButtonsAreAtLeast44PointsSquare() throws {
        try XCTSkipIf(onTheMac, "the Mac draws the iPad's controls at 77 %: §15's 44 pt rule is read in the iPad's points")
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        assertButtonsAreAtLeast44PointsSquare(on: "the stream")
        for id in ["qna:2b3b5c56de32", "stq:ingest-steward:ingest-2"] {
            app.row(id).press()
            XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
            assertButtonsAreAtLeast44PointsSquare(on: id)
            app.backOnTheStack()
            XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 60))
        }
        let notice = app.row("page:0123456789abcdef0123456789abcdef"), chat = app.row("chat:48d63b54-1793914207")
        for _ in 0..<3 where !(notice.exists && chat.exists) { app.swipeTheList(up: true) }
        notice.press()
        XCTAssertTrue(app.staticTexts["notice-text"].waitForExistence(timeout: 60))
        assertButtonsAreAtLeast44PointsSquare(on: "the notice")
        app.backOnTheStack()
        XCTAssertTrue(chat.waitForExistence(timeout: 60))
        chat.press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        assertButtonsAreAtLeast44PointsSquare(on: "the chat")
    }

    /// The same of the dashboard's screens (M9 of the dashboard's whole-branch review): the Fleet's rows, a session's
    /// detail with its open item's panel and its foot, a steward's detail, and a topic with its steward's button. The
    /// Fleet's sort menu and a window's Done are the navigation bar's, the system's.
    func testTheFleetsButtonsAreAtLeast44PointsSquare() throws {
        try XCTSkipIf(onTheMac, "the Mac draws the iPad's controls at 77 %: §15's 44 pt rule is read in the iPad's points")
        app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.openFleet()
        func element(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
        let session = element("fleet-session-0a1b2c3d-1794000000")
        XCTAssertTrue(session.waitForExistence(timeout: 60))
        assertButtonsAreAtLeast44PointsSquare(on: "the Fleet")
        session.press()
        XCTAssertTrue(app.staticTexts["session-word"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["option-1"].waitForExistence(timeout: 60))
        assertButtonsAreAtLeast44PointsSquare(on: "a session's detail")
        app.backOnTheStack()
        let steward = element("conductor-nix-steward")
        for _ in 0..<4 where !steward.exists { app.swipeTheList(up: true) }
        bringClearOfTheFoot(steward)
        steward.press()
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60))
        assertButtonsAreAtLeast44PointsSquare(on: "a steward's detail")
        app.backOnTheStack()
        let topic = element("fleet-topic-nix-config")
        for _ in 0..<4 where !topic.exists { app.swipeTheList(up: true) }
        bringClearOfTheFoot(topic)
        topic.press()
        XCTAssertTrue(app.buttons["Steward nix-steward"].waitForExistence(timeout: 60))
        assertButtonsAreAtLeast44PointsSquare(on: "a topic")
    }

    /// Scrolls the list up, a quarter of the screen at a time, until `row` stands clear of the screen's last 100 pt. A
    /// `List` holds a row as soon as its top edge is drawn, and on an iPhone the Fleet's search field floats over the
    /// foot of the list: a row tapped there is tapped on the field, and opens nothing. Which rows stand there follows
    /// the height of the rows above them, which a row's layout changes.
    private func bringClearOfTheFoot(_ row: XCUIElement) {
        for _ in 0..<8 where row.exists && row.frame.maxY > app.frame.maxY - 100 {
            let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
            from.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45)))
        }
    }

    /// The composer's capsule is 44 pt tall about a field one line of text tall: a tap on the capsule above the field puts
    /// John in the field (§15), on the Mac as on an iPhone or an iPad.
    func testATapOnTheComposersCapsuleFocusesItsField() throws {
        app.launchInFront()
        let chat = app.row("chat:48d63b54-1793914207")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        for _ in 0..<3 where !chat.exists { app.swipeTheList(up: true) }
        chat.press()
        let composer = app.field("composer")
        XCTAssertTrue(composer.waitForExistence(timeout: 60))
        let field = composer.frame
        XCTAssertLessThan(field.height, 44)
        composer.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(CGVector(dx: 0, dy: -7)).press()
        XCTAssertTrue(app.waitForTheKeyboard(timeout: 60))
    }

    /// In light mode the accent's words keep 4.5:1 with what they stand on (§15), on each ground its controls stand on in the
    /// Simulator's settings as they stand: the white words of a filled button and of the recommended option's swipe on the
    /// accent, and the accent on a bordered button's fill, on the pinned panel's and the strip's glass and on the bar above the
    /// list. With Reduce Transparency on, the panels and the strip stand on a solid ground instead, and on a bordered button's
    /// fill there the accent reads lowest (README, "Increase Contrast and Reduce Transparency"). Dark mode's accent waits for
    /// John's word (README, "The dark-mode accent").
    func testTheAccentKeepsItsContrastInLightMode() throws {
        try skipWhereTheScreenReadsNoContrast()
        try keepTheAppearance()
        XCUIDevice.shared.appearance = .light
        var measured = accentContrasts()
        app.launchInFront()
        let poll = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(poll.waitForExistence(timeout: 60))
        // A row's swipe is touch's: on the Mac a right-click opens its actions (§11).
        if !onTheMac {
            poll.swipeRight()
            measured.append(reading("the recommended option's swipe", app.buttons["Answer 1: File (2) only, recommended"]))
        }
        XCTAssertEqual(Self.under4_5(measured), [], "The accent's words under 4.5:1 in light mode")
    }

    /// In both appearances the white words of the rows' other swipe buttons keep 4.5:1 on their gray (§15): another option's
    /// and Mark read on the stream, and Undo D-3 and Chat on the history.
    func testTheSwipesWordsKeepTheirContrastInBothAppearances() throws {
        try XCTSkipIf(onTheMac, "a row's swipe is touch's: on the Mac a right-click opens its actions (§11)")
        try keepTheAppearance()
        let stream = app.launchArguments
        for appearance in [XCUIDevice.Appearance.light, .dark] {
            XCUIDevice.shared.appearance = appearance
            app.launchArguments = stream
            app.launchInFront()
            let poll = app.row("qna:2b3b5c56de32")
            XCTAssertTrue(poll.waitForExistence(timeout: 60))
            poll.swipeRight()
            var measured = [reading("another option's swipe", app.buttons["Answer 2: Both files — one migration"])]
            app.launchInFront()
            XCTAssertTrue(poll.waitForExistence(timeout: 60))
            poll.swipeLeft()
            measured.append(reading("Mark read's swipe", app.buttons["Mark read"]))
            app.launchArguments = ["-AIFixture", "history-actions", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
            app.launchInFront()
            app.openHistory()
            XCTAssertTrue(app.staticTexts["Today"].waitForExistence(timeout: 60))
            app.staticTexts["Answered A · D-3"].swipeLeft()
            measured.append(reading("the history's Undo D-3", app.buttons["Undo D-3"]))
            measured.append(reading("the history's Chat", app.buttons["Chat"]))
            let mode = appearance == .light ? "light" : "dark"
            XCTAssertEqual(Self.under4_5(measured), [], "The swipes' words under 4.5:1 in \(mode) mode")
        }
    }

    /// The Mac's grounds (§15, MAC-16): in both appearances, the accent's words on its controls' grounds and the words in
    /// `Theme.secondary`, `Theme.deadline` and `Theme.confirmed` on theirs, each printed as a `mac-contrast` line for the
    /// README's record. Each keeps 4.5:1 but the accent in dark mode, which is recorded only, since it waits for John's word
    /// (README, "The dark-mode accent"). The appearance is the Mac's own, which the test puts back as it was. The accent and
    /// the theme's colours are read on two launches, and a pass whose bar above the list does not stand on the appearance's
    /// ground, light or dark, on either launch (under Select on the first, under the freshness line on the second) fails
    /// and records nothing: the app did not take it, as a launch in the iOS 26.4.1 Simulator was seen not to.
    func testTheMacsColoursKeepTheirContrastInBothAppearances() throws {
        try XCTSkipUnless(onTheMac, "the Mac only: the iPhone's and the iPad's are measured in the Simulator (README)")
        try skipWhereTheScreenReadsNoContrast()
        try keepTheAppearance()
        for appearance in [XCUIDevice.Appearance.light, .dark] {
            XCUIDevice.shared.appearance = appearance
            let mode = appearance == .light ? "light" : "dark"
            let accent = accentContrasts(), colours = themeContrasts()
            // Each helper launches the app, and a launch may not take the appearance: the bar's ground is read on both.
            let bars = [accent[0].contrast, colours[0].contrast]
            let took = bars.allSatisfy { ($0.ground.luminance > 0.5) == (appearance == .light) }
            XCTAssertTrue(took, "The app did not take the \(mode) appearance on both launches: the bar above the list reads "
                + "\(bars[0]) under Select and \(bars[1]) under the freshness line")
            guard took else { continue }
            for reading in accent + colours {
                print("mac-contrast \(mode) \(reading.name): \(reading.contrast)")
            }
            let held = appearance == .light ? accent + colours : colours
            XCTAssertEqual(Self.under4_5(held), [], "Words under 4.5:1 on the Mac in \(mode) mode")
        }
    }

    /// The Mac's control sizes beside §15's 44 pt rule, which is the iPhone's and the iPad's (MAC-16): each named button of
    /// the app's own on the stream and on the item beside it, printed as a `mac-size` line for the README's record. No size
    /// is asserted, since the Mac draws the iPad's controls at 77 %, and the rule is read in the iPad's points.
    func testTheMacsButtonSizesAreRecorded() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        app.launchInFront()
        let poll = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(poll.waitForExistence(timeout: 60))
        poll.press()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        let buttons = try XCTUnwrap(namedButtons(), "No snapshot of the stream and the item")
        XCTAssertFalse(buttons.isEmpty)
        for button in buttons {
            print("mac-size \(Self.size(button))")
        }
    }

    /// The contrast of the words in `Theme.secondary`, `Theme.deadline` and `Theme.confirmed` on the grounds they stand on, in
    /// the appearance the device is in: the freshness line on the bar above the list; the steward's question's deadline and
    /// a poll's `No deadline. The session waits.` on the pinned panel's glass; and `✓ Recorded` on the strip's glass, after an
    /// answer given with a hold of 0 s, which the fixture's gateway applies at once (C3.1).
    private func themeContrasts(file: StaticString = #filePath, line: UInt = #line) -> [(name: String, contrast: Contrast)] {
        app.launchInFront()
        let freshness = app.buttons["freshness"]
        var measured = [reading("Theme.secondary, the freshness line on the bar", freshness, timeout: 60, file: file, line: line)]
        app.row("stq:ingest-steward:ingest-2").press()
        let deadline = shown(app.staticTexts.matching(
            NSPredicate(format: "identifier == 'default-line' AND label != 'No deadline. The session waits.'")))
        measured.append(reading("Theme.deadline, the steward's deadline on the panel's glass", deadline, file: file, line: line))
        app.backOnTheStack()
        app.buttons["more-menu"].press(); app.menuEntry("Settings").press()
        XCTAssertTrue(app.staticTexts["Hold 3 s"].waitForExistence(timeout: 60), file: file, line: line)
        for _ in 0..<3 { app.steppers.buttons["Decrement"].press() }
        XCTAssertTrue(app.staticTexts["Hold 0 s"].waitForExistence(timeout: 60), file: file, line: line)
        app.backOnTheStack()
        let poll = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(poll.waitForExistence(timeout: 60), file: file, line: line)
        poll.press()
        let noDeadline = shown(app.staticTexts.matching(
            NSPredicate(format: "identifier == 'default-line' AND label == 'No deadline. The session waits.'")))
        measured.append(reading("Theme.secondary, a poll's default line on the panel's glass", noDeadline, file: file, line: line))
        app.buttons["option-1"].press()
        let recorded = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH '✓ Recorded'")).firstMatch
        measured.append(reading("Theme.confirmed, ✓ Recorded on the strip's glass", recorded, file: file, line: line))
        return measured
    }

    /// The first of `query`'s elements that is on screen, rather than in an item the pager draws ahead.
    private func shown(_ query: XCUIElementQuery) -> XCUIElement {
        _ = query.firstMatch.waitForExistence(timeout: 60)
        return query.allElementsBoundByIndex.first(where: \.isHittable) ?? query.firstMatch
    }

    /// The contrast of the words on each of the controls in the accent the fixture shows on the grounds they stand on, in the
    /// appearance the device is in: Select on the bar above the list; on the steward's question, the recommended option
    /// (filled), the other (bordered) and Reply and Chat on the pinned panel's glass; a chat's Done for now (bordered); and on
    /// the conductors, a steward's Digest (bordered, in a list) and the Undo its strip shows on its glass.
    private func accentContrasts(file: StaticString = #filePath, line: UInt = #line) -> [(name: String, contrast: Contrast)] {
        app.launchInFront()
        var measured = [reading("Select, on the bar above the list", app.buttons["select"], timeout: 60, file: file, line: line)]
        app.row("stq:ingest-steward:ingest-2").press()
        measured.append(reading("option A, filled", app.buttons["option-A"], file: file, line: line))
        measured.append(reading("option B, bordered", app.buttons["option-B"], file: file, line: line))
        measured.append(reading("Reply, on the panel's glass", app.buttons["Reply (letter, condition)"], file: file, line: line))
        measured.append(reading("Chat, on the panel's glass", app.buttons["Chat"], file: file, line: line))
        app.backOnTheStack()
        let chat = app.row("chat:48d63b54-1793914207")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60), file: file, line: line)
        for _ in 0..<3 where !chat.exists { app.swipeTheList(up: true) }
        chat.press()
        measured.append(reading("Done for now, bordered", app.buttons["done-for-now"], file: file, line: line))
        app.backOnTheStack()
        app.openFleet()
        measured.append(reading("Digest, bordered in a list", app.buttons["Digest"], file: file, line: line))
        app.buttons["Digest"].press()
        measured.append(reading("Undo, on the strip's glass", app.buttons["Undo"], file: file, line: line))
        return measured
    }

    /// The contrast of the words on `control`, named `name`, once it shows.
    private func reading(
        _ name: String, _ control: XCUIElement, timeout: TimeInterval = 60, file: StaticString = #filePath, line: UInt = #line
    ) -> (name: String, contrast: Contrast) {
        XCTAssertTrue(control.waitForExistence(timeout: timeout), name, file: file, line: line)
        return (name: name, contrast: Contrast(of: control))
    }

    /// Each of `measured` under 4.5:1, with its reading.
    private static func under4_5(_ measured: [(name: String, contrast: Contrast)]) -> [String] {
        measured.filter { $0.contrast.ratio < 4.5 }.map { "\($0.name): \($0.contrast)" }
    }

    /// Skips a test that reads contrast on a Mac whose screen draws under two pixels a point (`Contrast.pixelsAPoint(of:)`),
    /// before it changes the Mac's appearance: the readings there are no contrast, and holding them to 4.5:1 would say
    /// nothing of the app. The Simulators draw two and three.
    private func skipWhereTheScreenReadsNoContrast() throws {
        guard onTheMac else { return }
        app.launchInFront()
        let select = app.buttons["select"]
        XCTAssertTrue(select.waitForExistence(timeout: 60))
        let pixels = Contrast.pixelsAPoint(of: select)
        try XCTSkipIf(pixels < 1.5, "the Mac's screen draws \(String(format: "%.1f", pixels)) pixels a point: a stroke's middle does not reach its words' "
            + "colour there, so no contrast is read (README, \"The UI test pass\")")
    }

    /// Puts the device's appearance back as it was when the test began, once the test ends, for the tests that set it. On the
    /// Mac, whose appearance is the system's own, a start that reads `.unspecified` skips the test rather than leave the Mac
    /// in dark mode; a Mac set to Auto comes back fixed at the appearance it read, which the README's pass puts back by hand.
    private func keepTheAppearance() throws {
        let before = XCUIDevice.shared.appearance
        try XCTSkipIf(onTheMac && before == .unspecified, "the Mac's appearance reads unspecified, so it could not be put back")
        addTeardownBlock { @MainActor in
            if before != .unspecified { XCUIDevice.shared.appearance = before }
        }
    }

    /// Fails for each button on screen, outside the navigation bar and with a name, whose frame is under 44 pt either way.
    private func assertButtonsAreAtLeast44PointsSquare(on screen: String, file: StaticString = #filePath, line: UInt = #line) {
        guard let buttons = namedButtons() else { return XCTFail("No snapshot of \(screen)", file: file, line: line) }
        let small = buttons.filter { $0.frame.width < 43.5 || $0.frame.height < 43.5 }.map(Self.size)
        XCTAssertEqual(small, [], "Buttons under 44 pt on \(screen)", file: file, line: line)
    }

    /// Each button on screen, outside the navigation bar and with a name, with its frame; nil if the app gives no snapshot.
    private func namedButtons() -> [(label: String, frame: CGRect)]? {
        guard let snapshot = try? app.snapshot() else { return nil }
        let window = app.windows.firstMatch.frame
        var buttons: [(label: String, frame: CGRect)] = []
        func walk(_ element: any XCUIElementSnapshot) {
            if element.elementType == .navigationBar { return }
            if element.elementType == .button, !element.label.isEmpty, window.contains(element.frame) {
                buttons.append((label: element.label, frame: element.frame))
            }
            element.children.forEach(walk)
        }
        walk(snapshot)
        return buttons
    }

    /// A button's label and its size in points, as `Answer 1 120×44`.
    private static func size(_ button: (label: String, frame: CGRect)) -> String {
        "\(button.label) \(Int(button.frame.width))×\(Int(button.frame.height))"
    }
}

/// WCAG 2's contrast of the words on an element with what they stand on, read from the element's screenshot in sRGB inside
/// its shape: its frame less a capsule's round ends (half its height each side, or a quarter of its width if that is less)
/// and 3 pt above and below, so that what lies around a filled button is not taken for its words. There the colour on most
/// pixels is the ground, and of the colours on at least 12 pixels the one farthest from the ground in luminance is the
/// words', which the middle of each stroke reaches. An element is read until two screenshots agree, so that a control still
/// fading in is not taken for its colours.
struct Contrast: CustomStringConvertible {
    let ratio: Double
    let text: RGB
    let ground: RGB

    struct RGB: Hashable, CustomStringConvertible {
        let red: Int, green: Int, blue: Int

        var description: String { "(\(red), \(green), \(blue))" }

        /// WCAG 2's relative luminance.
        var luminance: Double {
            func linear(_ value: Int) -> Double {
                let s = Double(value) / 255
                return s <= 0.04045 ? s / 12.92 : pow((s + 0.055) / 1.055, 2.4)
            }
            return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
        }

        func contrast(with other: RGB) -> Double {
            (max(luminance, other.luminance) + 0.05) / (min(luminance, other.luminance) + 0.05)
        }
    }

    var description: String { String(format: "%.2f:1, ", ratio) + "\(text) on \(ground)" }

    @MainActor
    init(of element: XCUIElement) {
        let points = element.frame.width
        var reading = Self.read(element.screenshot().image, points: points)
        for _ in 0..<4 {
            let next = Self.read(element.screenshot().image, points: points)
            if next.text == reading.text, next.ground == reading.ground { break }
            reading = next
        }
        self = reading
    }

    private init(text: RGB, ground: RGB) {
        self.text = text
        self.ground = ground
        ratio = text.contrast(with: ground)
    }

    /// The pixels the screen draws a point of `element` with, each way, from its screenshot. Under two, a stroke of small
    /// text has no pixel wholly its own, so that its middle does not reach the words' colour and the reading is of the
    /// blend at its edge: on hera's screen, of one pixel a point, the accent's words on white read 1.01:1.
    @MainActor
    static func pixelsAPoint(of element: XCUIElement) -> CGFloat {
        let points = element.frame.width
        guard points > 0, let image = element.screenshot().image.cgImage else { return 0 }
        return CGFloat(image.width) / points
    }

    /// `image`, the screenshot of an element `points` wide, read.
    private static func read(_ image: UIImage, points: CGFloat) -> Contrast {
        let none = Contrast(text: RGB(red: 0, green: 0, blue: 0), ground: RGB(red: 0, green: 0, blue: 0))
        guard let whole = image.cgImage, points > 0, let image = inside(whole, scale: CGFloat(whole.width) / points),
              let sRGB = CGColorSpace(name: CGColorSpace.sRGB)
        else { return none }
        let width = image.width, height = image.height
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let drawn = bytes.withUnsafeMutableBytes { buffer in
            guard let context = CGContext(
                data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                space: sRGB, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
            else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard drawn else { return none }
        var counts: [RGB: Int] = [:]
        for i in stride(from: 0, to: bytes.count, by: 4) {
            counts[RGB(red: Int(bytes[i]), green: Int(bytes[i + 1]), blue: Int(bytes[i + 2])), default: 0] += 1
        }
        guard let ground = counts.max(by: { $0.value < $1.value })?.key else { return none }
        let text = counts.filter { $0.value >= 12 }.keys.max { $0.contrast(with: ground) < $1.contrast(with: ground) }
        return Contrast(text: text ?? ground, ground: ground)
    }

    /// The part of `image`, an element's screenshot, inside the element's shape.
    private static func inside(_ image: CGImage, scale: CGFloat) -> CGImage? {
        let width = CGFloat(image.width), height = CGFloat(image.height)
        let end = min(height / 2, width / 4), edge = 3 * scale
        return image.cropping(to: CGRect(x: end, y: edge, width: width - 2 * end, height: height - 2 * edge).integral)
    }
}
