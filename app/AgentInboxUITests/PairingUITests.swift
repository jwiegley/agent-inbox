import XCTest

@MainActor
final class PairingUITests: XCTestCase {
    func testAPairingLinkShowsTheComparisonCode() throws {
        try XCTSkipIf(onTheMac, "the Mac has no camera, so no Scan: MacUITests opens a pairing link there")
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", "unpaired", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
        // M57: before any step, the screen says what to scan and where it comes from, above Scan.
        let hint = app.staticTexts["Run agent-inbox pair on hera, then scan its code."]
        XCTAssertTrue(hint.waitForExistence(timeout: 60) && app.buttons["Scan"].exists)
        XCTAssertLessThan(hint.frame.maxY, app.buttons["Scan"].frame.minY)
        openLink(URL(string: "agentinbox://pair?v=1&env=dev&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=192.168.1.10:7444&wg=10.100.0.1:7444&pin=2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6&exp=1794090305")!, in: app)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Confirm on hera: '")).firstMatch.waitForExistence(timeout: 60))
    }

    /// While the device keeps a pairing, a pairing link asks before anything changes, and says when it is for another
    /// gateway; the dialog's closing, Cancel, leaves the stream as it was (ruling on Task 31's links, Task 35b; F7). iOS 26 draws the dialog over the screen with Replace alone:
    /// a tap outside it is its Cancel. On the Mac, should the dialog carry a Cancel of its own, that Cancel closes it.
    func testAPairingLinkWhilePairedAsksFirst() {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].waitForExistence(timeout: 60))
        openLink(URL(string: "agentinbox://pair?v=1&env=dev&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=192.168.1.10:7444&wg=10.100.0.1:7444&pin=2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6&exp=1794090305")!, in: app)
        XCTAssertTrue(app.staticTexts["Replace this device's pairing?"].waitForExistence(timeout: 60))
        // The fixture's pairing has another pin than the link's: the dialog says so, with the gateway and listeners the link
        // names (F7).
        // The Mac's dialog is its own alert, whose texts carry their words as values.
        let words = onTheMac ? "value" : "label"
        let warning = app.staticTexts.matching(NSPredicate(
            format: "\(words) BEGINSWITH 'This code is for a different gateway. Replace the pairing only if you just ran agent-inbox pair on hera.' AND \(words) CONTAINS 'hera · 192.168.1.10:7444 · 10.100.0.1:7444'"))
        XCTAssertTrue(warning.firstMatch.exists)
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].exists)
        XCTAssertTrue(app.buttons["Replace"].exists)
        if onTheMac, app.buttons["Cancel"].exists {
            // Escape is the alert's Cancel: a click on that Cancel found the app out of the front after the link's
            // opening, on hera, and the alert gone when XCTest tried it again.
            app.typeKey(XCUIKeyboardKey.escape.rawValue, modifierFlags: [])
        } else {
            app.surface.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.95)).press()
        }
        XCTAssertTrue(app.staticTexts["Replace this device's pairing?"].waitForNonExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].exists)
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Confirm on hera: '")).firstMatch.exists)
    }
}
