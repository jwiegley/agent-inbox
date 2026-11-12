import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct PackageTests {
    @Test func apiVersion() { #expect(CoreInfo.apiVersion == "v1") }

    @Test func fixturesLoad() throws {
        let object = try JSONSerialization.jsonObject(with: Fixtures.data("c17-poll")) as? [String: Any]
        #expect(object?["id"] as? String == "qna:2b3b5c56de32")
        let positron = try JSONSerialization.jsonObject(with: Fixtures.data("c17-positron")) as? [String: Any]
        #expect(positron?["withheld"] as? Bool == true)
    }
}
