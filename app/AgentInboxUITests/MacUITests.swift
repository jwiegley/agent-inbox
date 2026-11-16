import UIKit
import XCTest

#if targetEnvironment(macCatalyst)
private let macCatalyst = true
#else
private let macCatalyst = false
#endif

/// Whether these tests run in the Mac's Catalyst build, where the tests of the Mac alone run and those that need an iPhone's
/// or an iPad's hardware, as the Home button, skip.
let onTheMac = macCatalyst

/// Opens `url`, as a click on a link or `open '<link>'` does: on the Mac by the app under test, since the system would hand
/// the link to whichever build Launch Services names for the scheme; on an iPhone or an iPad by the system.
@MainActor
func openLink(_ url: URL, in app: XCUIApplication) {
    if onTheMac {
        app.open(url)
    } else {
        XCUIDevice.shared.system.open(url)
    }
}

extension XCUIElement {
    /// Opens the element's menu, a row's actions: a right-click on the Mac, whose pointer opens no menu by a long press, and
    /// a long press on an iPhone or an iPad.
    @MainActor
    func openMenu() {
        if onTheMac {
            rightClick()
        } else {
            press(forDuration: 1.2)
        }
    }
}

/// How far, in the Mac's points, one `swipeTheList(up:)` or `swipeTheDetail(up:)` turns the pointer's wheel on the Mac.
let macSwipe: CGFloat = 300

extension XCUIElement {
    /// Moves the list the element is, is in or shows, as a swipe up it (`up`) or down it does on an iPhone or an iPad, where
    /// it is that swipe. The Mac has no touch, and its application element no frame for a swipe to begin in (`Unable to
    /// find hit point for Application`): there the pointer's wheel is turned `macSwipe` points over the element or, for
    /// the application, over its first window, with a negative `deltaY` for a swipe up, which moves the content up as far
    /// (read on hera on 2026-11-16). A swipe that is a gesture of its own, a row's actions or a pull to refresh, is not
    /// this one's to make.
    @MainActor
    func swipeTheList(up: Bool) {
        guard onTheMac else { return up ? swipeUp() : swipeDown() }
        let list = (self as? XCUIApplication)?.surface ?? self
        list.scroll(byDeltaX: 0, deltaY: up ? -macSwipe : macSwipe)
    }
}

extension XCUIApplication {
    /// What the app draws on: an iPhone's or an iPad's screen, which the application element spans, and on the Mac, whose
    /// application element has no frame (`(inf, inf, 0, 0)`), the app's first window. A point or a frame of the screen
    /// is asked of it.
    @MainActor
    var surface: XCUIElement {
        onTheMac ? windows.firstMatch : self
    }
}

extension XCUIElement {
    /// Presses the element as John does: a tap on an iPhone or an iPad, and on the Mac a click. XCTest's `tap()` is no
    /// click there: read on hera on 2026-11-16, it took 5.4 s to synthesize and pressed neither a row nor a button of a
    /// window just launched, where `click()` pressed each within a second.
    @MainActor
    func press() {
        if onTheMac { click() } else { tap() }
    }
}

extension XCUICoordinate {
    /// Presses the point, as `XCUIElement.press()` presses an element: a tap, and on the Mac a click.
    @MainActor
    func press() {
        if onTheMac { click() } else { tap() }
    }
}

/// The Mac's screen, in the points XCTest gives frames in, read once from a screenshot of it: the runner's own
/// `UIScreen` is not the Mac's.
@MainActor
private enum MacScreen {
    static var size: CGSize?

    static func read() -> CGSize {
        if let size { return size }
        let read = XCUIScreen.main.screenshot().image.size
        size = read
        return read
    }
}

extension XCUIApplication {
    /// Launches the app as `launch()` does, and nothing more on an iPhone or an iPad. On the Mac a launch may leave the
    /// app behind another app or a prompt of macOS's, where its window is not the key one: a window that is not key may
    /// take the first click as its own activation, and a key typed goes to whatever is in front. So there the app is
    /// brought to the front, and the test goes on once its first window is there, in reach of the pointer and whole on
    /// the screen; a window that does not come within a minute fails the test at the launch, at `line`.
    @MainActor
    func launchInFront(file: StaticString = #filePath, line: UInt = #line) {
        launch()
        guard onTheMac else { return }
        activate()
        let window = windows.firstMatch
        XCTAssertTrue(window.waitForExistence(timeout: 60), "The app showed no window on the Mac", file: file, line: line)
        let inReach = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: window)
        let result = XCTWaiter.wait(for: [inReach], timeout: 60)
        XCTAssertEqual(result, .completed, "The app's window is not in reach of the pointer on the Mac", file: file, line: line)
        bringTheWindowOntoTheScreen(file: file, line: line)
    }

    /// Drags the app's first window by its title bar until the whole of it is on the Mac's screen, as John would. macOS
    /// may open a window with part of it past the screen's edge: on hera's screen, 1200 pt wide, the stream's window,
    /// 985 pt wide, came up at 400 pt, and the pane's button and the item's menu, at the right of its detail column,
    /// were out of the pointer's reach.
    @MainActor
    private func bringTheWindowOntoTheScreen(file: StaticString, line: UInt) {
        let window = windows.firstMatch, screen = MacScreen.read(), frame = window.frame
        guard frame.maxX > screen.width || frame.minX < 0 || frame.maxY > screen.height else { return }
        let to = CGPoint(x: max(0, (screen.width - frame.width) / 2), y: max(30, min(frame.minY, screen.height - frame.height)))
        // The title bar between the window's buttons and its title, where a press drags the window.
        let grip = window.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 120, dy: 14))
        grip.click(forDuration: 0.3, thenDragTo: grip.withOffset(CGVector(dx: to.x - frame.minX, dy: to.y - frame.minY)))
        let now = window.frame
        XCTAssertTrue(
            now.minX >= 0 && now.maxX <= screen.width + 1 && now.maxY <= screen.height + 1,
            "The app's window, \(now), is not whole on the Mac's screen, \(screen)", file: file, line: line)
    }

    /// Whether a text field takes typing within `timeout`: on an iPhone or an iPad its keyboard shows; the Mac shows none, and
    /// a text or search field holds the keyboard's focus instead.
    @MainActor
    func waitForTheKeyboard(timeout: TimeInterval) -> Bool {
        guard onTheMac else { return keyboards.firstMatch.waitForExistence(timeout: timeout) }
        let typing = NSPredicate(
            format: "(elementType == %d OR elementType == %d) AND hasFocus == true",
            XCUIElement.ElementType.textField.rawValue, XCUIElement.ElementType.searchField.rawValue)
        return descendants(matching: .any).matching(typing).firstMatch.waitForExistence(timeout: timeout)
    }
}

/// The Mac (§11): the Catalyst build of the app, scaled to match the iPad, with the iPad's three columns and inspector. The
/// iPhone and the iPad skip these.
@MainActor
final class MacUITests: XCTestCase {
    /// A pairing link of the development gateway's, as `agent-inbox --env dev pair` prints it.
    static let devLink = "agentinbox://pair?v=1&env=dev&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=192.168.1.10:7444&wg=10.100.0.1:7444&pin=2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6&exp=1794090305"

    // On the Mac the runner's `UIPasteboard.general` is John's own clipboard, which the paste tests replace: no test reads it,
    // since a read made without his gesture may raise macOS's pasteboard prompt mid-pass, and John copies what he needs
    // before the pass (README, "The UI test pass").

    /// The app launched in fixture mode on `fixture`, its clock standing at the fixtures' time.
    func launch(_ fixture: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", fixture, "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        return app
    }

    /// A Debug launch on the Mac passes `WindowOverrides.check()`, which runs in `AgentInboxApp.init` and asserts should
    /// Catalyst's UIWindow hold its own implementation of a selector the app overrides, and the menu bar holds the key map's
    /// Go and Item menus (`Lines.goMenu`, `Lines.itemMenu`) and neither Format nor Help (§11).
    func testADebugLaunchPassesTheWindowOverridesCheckAndShowsTheMenus() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")                   // WindowOverrides.check() runs in AgentInboxApp.init
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.menuBars.menuBarItems["Go"].exists && app.menuBars.menuBarItems["Item"].exists)
        XCTAssertFalse(app.menuBars.menuBarItems["Format"].exists)
        // Under macOS 27.2 the menu bar keeps a Help that holds the system's search field alone, though `MacMenus` takes
        // UIKit's Help out of the main menu (README, "The UI test pass"): an expected failure until §11 is ruled on, which
        // fails the test should the menu go.
        XCTExpectFailure("The Mac's menu bar keeps Help, with macOS's search field alone") {
            XCTAssertFalse(app.menuBars.menuBarItems["Help"].exists)
        }
    }

    /// The Mac has no shake: Z undoes, here John's answer to the routine poll that heads `stream-basic`, which J opens and
    /// 1 answers, as `KeyMapUITests.testADigitActsOnEachItemThePassComesTo` does by its row (§11).
    func testZUndoesOnTheMacWithNoShake() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        app.typeKey("j", modifierFlags: []); app.typeKey("1", modifierFlags: [])
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Answered 1'")).firstMatch.waitForExistence(timeout: 60))
        app.typeKey("z", modifierFlags: [])
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Answered 1'")).firstMatch.waitForNonExistence(timeout: 60))
    }

    /// The Mac shows the iPad's layout: the sidebar beside the stream, and the inspector on ⌥⌘I for the selected item.
    func testTheMacShowsTheThreeColumnsAndTheInspector() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts.matching(identifier: "sidebar-inbox").firstMatch.exists)   // the sidebar beside the stream
        app.row("qna:2b3b5c56de32").press()                                                        // the inspector shows a selection
        app.typeKey("i", modifierFlags: [.command, .option])
        XCTAssertTrue(app.staticTexts["inspector-status"].waitForExistence(timeout: 60))
    }

    /// The Mac's pairing screen has no scanner: a pairing link opened, as by `open '<link>'`, shows the comparison code.
    func testAnOpenedPairingLinkShowsTheComparisonCode() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("unpaired")
        XCTAssertTrue(app.staticTexts["Paste the pairing link from agent-inbox pair on hera."].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["Scan"].exists)
        app.open(URL(string: Self.devLink)!)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Confirm on hera: '")).firstMatch.waitForExistence(timeout: 60))
    }

    /// A pairing link pasted as a terminal hands it over, with whitespace around it, pairs as an opened one does.
    func testAPastedPairingLinkShowsTheComparisonCode() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("unpaired")
        UIPasteboard.general.string = "  \(Self.devLink)\n"
        app.buttons["Paste"].press()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Confirm on hera: '")).firstMatch.waitForExistence(timeout: 60))
    }

    /// ⌘V pastes a pairing link on the pairing screen as its Paste button does, the screen having no text field to take it.
    func testCommandVPastesAPairingLink() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("unpaired")
        XCTAssertTrue(app.buttons["Paste"].waitForExistence(timeout: 60))
        UIPasteboard.general.string = Self.devLink
        app.typeKey("v", modifierFlags: .command)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Confirm on hera: '")).firstMatch.waitForExistence(timeout: 60))
    }

    /// Pasted text that is no pairing link says so.
    func testPastedTextThatIsNoLinkSaysSo() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("unpaired")
        UIPasteboard.general.string = "agentinbox://stream"
        app.buttons["Paste"].press()
        XCTAssertTrue(app.staticTexts["Not a pairing link."].waitForExistence(timeout: 60))
    }

    /// Links opened again and again while the app runs reach the one stream window, and none adds a window.
    func testLinksReachTheOneStreamWindow() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        for link in ["agentinbox://stream", "agentinbox://item/2805c8d5d9dfcc11", "agentinbox://stream"] {
            app.open(URL(string: link)!)
            XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
            // The item's link opened the item in this window, as `LinkUITests` sees on an iPad.
            if link.contains("/item/") { XCTAssertTrue(app.navigationBars["ares-pipeline"].waitForExistence(timeout: 60)) }
        }
        XCTAssertEqual(app.children(matching: .window).count, 1)   // the Mac's own windows: each holds UIKit's within it
    }

    /// A link that launches the app opens one window.
    func testALinkThatLaunchesTheAppOpensOneWindow() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")                 // sets the fixture's launch arguments on `app`
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        app.terminate()
        app.open(URL(string: "agentinbox://stream")!)    // launches it, with the same arguments
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.children(matching: .window).count, 1)   // the Mac's own windows: each holds UIKit's within it
    }

    /// Another app in front leaves the inbox in sight on the Mac: no cover, the Positron row within reach and its text still
    /// drawn, which the iPhone's rule would drop with the cover over it (§9.4, §11, C1.6).
    func testAnotherAppInFrontLeavesTheInboxUncovered() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        let positron = app.row("qna:7d0e4b1c9a2f")
        let drawn = NSPredicate(format: "label CONTAINS 'Retry the shard on gpu-7?'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: drawn, evaluatedWith: positron)], timeout: 60), .completed)
        XCUIApplication(bundleIdentifier: "com.apple.finder").activate()
        XCTAssertFalse(app.inactiveCover.waitForExistence(timeout: 3))
        XCTAssertTrue(positron.isHittable)
        XCTAssertTrue(positron.label.contains("Retry the shard on gpu-7?"))
    }

    /// The inspector's pane goes on reading while another app is in front, so that John answers and watches it together
    /// (§11): a read made since Finder came to the front, whose `as of` is later than the one shown before.
    func testTheInspectorsPaneFollowsWithAnotherAppInFront() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press()
        app.typeKey("i", modifierFlags: [.command, .option])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        let asOf = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'as of '")).firstMatch
        XCTAssertTrue(asOf.waitForExistence(timeout: 60))
        let before = asOf.label
        XCUIApplication(bundleIdentifier: "com.apple.finder").activate()
        let later = NSPredicate(format: "label BEGINSWITH 'as of ' AND label > %@", before)
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: later, evaluatedWith: asOf)], timeout: 60), .completed)
        XCTAssertTrue(app.staticTexts["pane-text"].exists)
    }

    /// Hiding the app with ⌘H puts it in the background: the cover lies over the window, the Positron text goes, and showing
    /// the app again lifts the cover (§9.4, §11, C1.6). The row then shows that its text went, and the item's screen, which
    /// reads the item whole, that it comes back: the rows' own fetch is paced by the clock (`VisibleFetch`, once every
    /// 2 s), which stands still in fixture mode, so that no second fetch of theirs comes due here.
    func testHidingTheAppCoversItAndShowingItUncovers() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        let positron = app.row("qna:7d0e4b1c9a2f")
        let drawn = NSPredicate(format: "label CONTAINS 'Retry the shard on gpu-7?'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: drawn, evaluatedWith: positron)], timeout: 60), .completed)
        app.typeKey("h", modifierFlags: .command)
        XCTAssertTrue(app.inactiveCover.waitForExistence(timeout: 60))
        app.activate()
        XCTAssertTrue(app.inactiveCover.waitForNonExistence(timeout: 60))
        XCTAssertFalse(positron.label.contains("Retry the shard on gpu-7?"), "The row kept its Positron text across the background")
        positron.press()
        let question = NSPredicate(format: "label == 'Retry the shard on gpu-7?'")
        let shown = expectation(for: question, evaluatedWith: app.staticTexts["item-question"])
        XCTAssertEqual(XCTWaiter.wait(for: [shown], timeout: 60), .completed)
    }

    /// The pane reads again when the app comes back from the background, here after ⌘H, as the iPhone's does after the Home
    /// button (`SideUITests.testThePaneReadsAgainWhenTheAppComesBack`): a read made since, whose `as of` is later.
    func testThePaneReadsAgainWhenTheHiddenAppComesBack() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.row("qna:2b3b5c56de32").press(); app.buttons["pane-button"].press()
        let paneText = app.staticTexts["pane-text"]
        XCTAssertTrue(paneText.waitForExistence(timeout: 60))
        let asOf = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'as of '")).firstMatch
        XCTAssertTrue(asOf.waitForExistence(timeout: 60))
        let before = asOf.label
        app.typeKey("h", modifierFlags: .command)
        XCTAssertTrue(app.inactiveCover.waitForExistence(timeout: 60))
        app.activate()
        XCTAssertTrue(paneText.waitForExistence(timeout: 60))
        let later = NSPredicate(format: "label BEGINSWITH 'as of ' AND label > %@", before)
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: later, evaluatedWith: asOf)], timeout: 60), .completed)
    }
}
