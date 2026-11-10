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
        // The item's screen: the window on an iPhone, the detail column on an iPad.
        XCTAssertTrue(app.itemScreenBar.exists)
        XCTAssertGreaterThan(app.buttons["option-1"].frame.width, app.itemScreenBar.frame.width * 0.8)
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
        XCTAssertTrue(app.itemScreenBar.exists)
        let width = app.itemScreenBar.frame.width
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
        app.backOnTheStack()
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
            app.backOnTheStack()
            XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 5))
        }
        let notice = app.row("page:0123456789abcdef0123456789abcdef"), chat = app.row("chat:48d63b54-1793914207")
        for _ in 0..<3 where !(notice.exists && chat.exists) { app.swipeUp() }
        notice.tap()
        XCTAssertTrue(app.staticTexts["notice-text"].waitForExistence(timeout: 5))
        assertButtonsAreAtLeast44PointsSquare(on: "the notice")
        app.backOnTheStack()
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

    /// In light mode the accent's words keep 4.5:1 with what they stand on (§15), on each ground its controls stand on in the
    /// Simulator's settings as they stand: the white words of a filled button and of the recommended option's swipe on the
    /// accent, and the accent on a bordered button's fill, on the pinned panel's and the strip's glass and on the bar above the
    /// list. With Reduce Transparency on, the panels and the strip stand on a solid ground instead, and on a bordered button's
    /// fill there the accent reads lowest (README, "Increase Contrast and Reduce Transparency"). Dark mode's accent waits for
    /// John's word (README, "The dark-mode accent").
    func testTheAccentKeepsItsContrastInLightMode() {
        keepTheAppearance()
        XCUIDevice.shared.appearance = .light
        var measured = accentContrasts()
        app.launch()
        let poll = app.row("qna:2b3b5c56de32")
        XCTAssertTrue(poll.waitForExistence(timeout: 10))
        poll.swipeRight()
        measured.append(reading("the recommended option's swipe", app.buttons["Answer 1: File (2) only, recommended"]))
        XCTAssertEqual(Self.under4_5(measured), [], "The accent's words under 4.5:1 in light mode")
    }

    /// In both appearances the white words of the rows' other swipe buttons keep 4.5:1 on their gray (§15): another option's
    /// and Mark read on the stream, and Undo D-3 and Chat on the history.
    func testTheSwipesWordsKeepTheirContrastInBothAppearances() {
        keepTheAppearance()
        let stream = app.launchArguments
        for appearance in [XCUIDevice.Appearance.light, .dark] {
            XCUIDevice.shared.appearance = appearance
            app.launchArguments = stream
            app.launch()
            let poll = app.row("qna:2b3b5c56de32")
            XCTAssertTrue(poll.waitForExistence(timeout: 10))
            poll.swipeRight()
            var measured = [reading("another option's swipe", app.buttons["Answer 2: Both files — one migration"])]
            app.launch()
            XCTAssertTrue(poll.waitForExistence(timeout: 10))
            poll.swipeLeft()
            measured.append(reading("Mark read's swipe", app.buttons["Mark read"]))
            app.launchArguments = ["-AIFixture", "history-actions", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
            app.launch()
            XCTAssertTrue(app.buttons["history"].waitForExistence(timeout: 10))
            app.buttons["history"].tap()
            XCTAssertTrue(app.staticTexts["Today"].waitForExistence(timeout: 5))
            app.staticTexts["Answered A · D-3"].swipeLeft()
            measured.append(reading("the history's Undo D-3", app.buttons["Undo D-3"]))
            measured.append(reading("the history's Chat", app.buttons["Chat"]))
            let mode = appearance == .light ? "light" : "dark"
            XCTAssertEqual(Self.under4_5(measured), [], "The swipes' words under 4.5:1 in \(mode) mode")
        }
    }

    /// The contrast of the words on each of the controls in the accent the fixture shows on the grounds they stand on, in the
    /// appearance the device is in: Select on the bar above the list; on the steward's question, the recommended option
    /// (filled), the other (bordered) and Reply and Chat on the pinned panel's glass; a chat's Done for now (bordered); and on
    /// the conductors, a steward's Digest (bordered, in a list) and the Undo its strip shows on its glass.
    private func accentContrasts(file: StaticString = #filePath, line: UInt = #line) -> [(name: String, contrast: Contrast)] {
        app.launch()
        var measured = [reading("Select, on the bar above the list", app.buttons["select"], timeout: 10, file: file, line: line)]
        app.row("stq:ingest-steward:ingest-2").tap()
        measured.append(reading("option A, filled", app.buttons["option-A"], file: file, line: line))
        measured.append(reading("option B, bordered", app.buttons["option-B"], file: file, line: line))
        measured.append(reading("Reply, on the panel's glass", app.buttons["Reply (letter, condition)"], file: file, line: line))
        measured.append(reading("Chat, on the panel's glass", app.buttons["Chat"], file: file, line: line))
        app.backOnTheStack()
        let chat = app.row("chat:48d63b54-1793914207")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 5), file: file, line: line)
        for _ in 0..<3 where !chat.exists { app.swipeUp() }
        chat.tap()
        measured.append(reading("Done for now, bordered", app.buttons["done-for-now"], file: file, line: line))
        app.backOnTheStack()
        app.buttons["more-menu"].tap(); app.buttons["Conductors"].tap()
        measured.append(reading("Digest, bordered in a list", app.buttons["Digest"], file: file, line: line))
        app.buttons["Digest"].tap()
        measured.append(reading("Undo, on the strip's glass", app.buttons["Undo"], file: file, line: line))
        return measured
    }

    /// The contrast of the words on `control`, named `name`, once it shows.
    private func reading(
        _ name: String, _ control: XCUIElement, timeout: TimeInterval = 5, file: StaticString = #filePath, line: UInt = #line
    ) -> (name: String, contrast: Contrast) {
        XCTAssertTrue(control.waitForExistence(timeout: timeout), name, file: file, line: line)
        return (name: name, contrast: Contrast(of: control))
    }

    /// Each of `measured` under 4.5:1, with its reading.
    private static func under4_5(_ measured: [(name: String, contrast: Contrast)]) -> [String] {
        measured.filter { $0.contrast.ratio < 4.5 }.map { "\($0.name): \($0.contrast)" }
    }

    /// Puts the device's appearance back as it was when the test began, once the test ends, for the tests that set it.
    private func keepTheAppearance() {
        let before = XCUIDevice.shared.appearance
        addTeardownBlock { @MainActor in
            if before != .unspecified { XCUIDevice.shared.appearance = before }
        }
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
