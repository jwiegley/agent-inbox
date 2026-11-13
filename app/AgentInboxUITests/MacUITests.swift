import UIKit
import XCTest

/// Whether these tests run in the Mac's Catalyst build, where the tests of the Mac alone run and those that need an iPhone's
/// or an iPad's hardware, as the Home button, skip.
#if targetEnvironment(macCatalyst)
let onTheMac = true
#else
let onTheMac = false
#endif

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

extension XCUIApplication {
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

    // On the Mac the runner's `UIPasteboard.general` is John's own clipboard: what it held goes back after each test. XCTest's
    // `setUp()` and `tearDown()` are nonisolated, so the class's `@MainActor` does not reach their overrides, which XCTest
    // calls on the main thread.
    nonisolated(unsafe) private var pasteboardBefore: [[String: Any]] = []
    override func setUp() {
        super.setUp()
        pasteboardBefore = UIPasteboard.general.items
    }
    override func tearDown() {
        UIPasteboard.general.items = pasteboardBefore
        super.tearDown()
    }

    /// The app launched in fixture mode on `fixture`, its clock standing at the fixtures' time.
    func launch(_ fixture: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", fixture, "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launch()
        return app
    }

    /// A Debug launch on the Mac passes `WindowOverrides.check()`, which runs in `AgentInboxApp.init` and asserts should
    /// Catalyst's UIWindow hold its own implementation of a selector the app overrides, and the menu bar holds the key map's
    /// Go and Item menus (`Lines.goMenu`, `Lines.itemMenu`) and neither Format nor Help (§11).
    func testADebugLaunchPassesTheWindowOverridesCheckAndShowsTheMenus() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")                   // WindowOverrides.check() runs in AgentInboxApp.init
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.menuBars.menuBarItems["Go"].exists && app.menuBars.menuBarItems["Item"].exists)
        XCTAssertFalse(app.menuBars.menuBarItems["Format"].exists)
        XCTAssertFalse(app.menuBars.menuBarItems["Help"].exists)
    }

    /// The Mac has no shake: Z undoes, here John's answer to the routine poll that heads `stream-basic`, which J opens and
    /// 1 answers, as `KeyMapUITests.testADigitActsOnEachItemThePassComesTo` does by its row (§11).
    func testZUndoesOnTheMacWithNoShake() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 10))
        app.typeKey("j", modifierFlags: []); app.typeKey("1", modifierFlags: [])
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Answered 1'")).firstMatch.waitForExistence(timeout: 5))
        app.typeKey("z", modifierFlags: [])
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Answered 1'")).firstMatch.waitForNonExistence(timeout: 5))
    }

    /// The Mac shows the iPad's layout: the sidebar beside the stream, and the inspector on ⌥⌘I for the selected item.
    func testTheMacShowsTheThreeColumnsAndTheInspector() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts.matching(identifier: "sidebar-inbox").firstMatch.exists)   // the sidebar beside the stream
        app.row("qna:2b3b5c56de32").tap()                                                        // the inspector shows a selection
        app.typeKey("i", modifierFlags: [.command, .option])
        XCTAssertTrue(app.staticTexts["inspector-status"].waitForExistence(timeout: 5))
    }

    /// The Mac's pairing screen has no scanner: a pairing link opened, as by `open '<link>'`, shows the comparison code.
    func testAnOpenedPairingLinkShowsTheComparisonCode() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("unpaired")
        XCTAssertTrue(app.staticTexts["Paste the pairing link from agent-inbox pair on hera."].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Scan"].exists)
        app.open(URL(string: Self.devLink)!)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Confirm on hera: '")).firstMatch.waitForExistence(timeout: 10))
    }

    /// A pairing link pasted as a terminal hands it over, with whitespace around it, pairs as an opened one does.
    func testAPastedPairingLinkShowsTheComparisonCode() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("unpaired")
        UIPasteboard.general.string = "  \(Self.devLink)\n"
        app.buttons["Paste"].tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Confirm on hera: '")).firstMatch.waitForExistence(timeout: 10))
    }

    /// ⌘V pastes a pairing link on the pairing screen as its Paste button does, the screen having no text field to take it.
    func testCommandVPastesAPairingLink() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("unpaired")
        XCTAssertTrue(app.buttons["Paste"].waitForExistence(timeout: 10))
        UIPasteboard.general.string = Self.devLink
        app.typeKey("v", modifierFlags: .command)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Confirm on hera: '")).firstMatch.waitForExistence(timeout: 10))
    }

    /// Pasted text that is no pairing link says so.
    func testPastedTextThatIsNoLinkSaysSo() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("unpaired")
        UIPasteboard.general.string = "agentinbox://stream"
        app.buttons["Paste"].tap()
        XCTAssertTrue(app.staticTexts["Not a pairing link."].waitForExistence(timeout: 5))
    }

    /// Links opened again and again while the app runs reach the one stream window, and none adds a window.
    func testLinksReachTheOneStreamWindow() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 10))
        for link in ["agentinbox://stream", "agentinbox://item/2805c8d5d9dfcc11", "agentinbox://stream"] {
            app.open(URL(string: link)!)
            XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 5))
        }
        XCTAssertEqual(app.windows.count, 1)
    }

    /// A link that launches the app opens one window.
    func testALinkThatLaunchesTheAppOpensOneWindow() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")                 // sets the fixture's launch arguments on `app`
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 10))
        app.terminate()
        app.open(URL(string: "agentinbox://stream")!)    // launches it, with the same arguments
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.windows.count, 1)
    }

    /// Another app in front leaves the inbox in sight on the Mac: no cover, and the rows as they were (§9.4, §11).
    func testAnotherAppInFrontLeavesTheInboxUncovered() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 10))
        XCUIApplication(bundleIdentifier: "com.apple.finder").activate()
        XCTAssertFalse(app.otherElements["inactive-cover"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].exists)
    }

    /// The inspector's pane goes on showing while another app is in front, so that John answers and watches it together (§11).
    func testTheInspectorsPaneFollowsWithAnotherAppInFront() throws {
        try XCTSkipUnless(onTheMac, "the Mac only")
        let app = launch("stream-basic")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 10))
        app.row("qna:2b3b5c56de32").tap()
        app.typeKey("i", modifierFlags: [.command, .option])
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 5))
        XCUIApplication(bundleIdentifier: "com.apple.finder").activate()
        XCTAssertFalse(app.staticTexts["pane-text"].waitForNonExistence(timeout: 5))   // still there, with hera's pane beside
    }
}
