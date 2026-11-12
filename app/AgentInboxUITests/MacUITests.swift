import XCTest

/// Whether these tests run in the Mac's Catalyst build, where the tests of the Mac alone run and those that need an iPhone's
/// or an iPad's hardware, as the Home button, skip.
#if targetEnvironment(macCatalyst)
let onTheMac = true
#else
let onTheMac = false
#endif

/// The Mac (§11): the Catalyst build of the app, scaled to match the iPad, with the iPad's three columns and inspector. The
/// iPhone and the iPad skip these.
@MainActor
final class MacUITests: XCTestCase {
    /// The app launched in fixture mode on `fixture`, its clock standing at the fixtures' time.
    func launch(_ fixture: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", fixture, "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launch()
        return app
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
}
