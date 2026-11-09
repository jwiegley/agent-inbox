import XCTest

@MainActor
final class PairingUITests: XCTestCase {
    func testAPairingLinkShowsTheComparisonCode() {
        let app = XCUIApplication()
        app.launchArguments = ["-AIFixture", "unpaired", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
        XCUIDevice.shared.system.open(URL(string: "agentinbox://pair?v=1&env=dev&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=192.168.1.10:7444&wg=10.100.0.1:7444&pin=2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6&exp=1794090305")!)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Confirm on hera: '")).firstMatch.waitForExistence(timeout: 10))
    }
}
