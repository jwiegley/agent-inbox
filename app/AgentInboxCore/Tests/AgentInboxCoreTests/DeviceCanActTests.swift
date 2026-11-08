import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

/// `Item.deviceCanAct` (ruling on Task 17's queued rows, Task 20b): internal to the package, the one source of the three
/// conditions every path to an answer checks, so that the row's swipes, the item screen's answer bar and the flow's refusal
/// cannot drift apart. The device can act on an item that holds no value this build does not know, does not need the pane,
/// and whose digest it can compute. Risk is not among them: each path decides that for itself.
@Suite struct DeviceCanActTests {
    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.streamBasicItems().first { $0.id == id }!
        change(&item)
        return item
    }

    @Test func theDeviceCanActWithNoUnknownValueNoPaneAndADigest() {
        #expect(item("qna:2b3b5c56de32").deviceCanAct, "a routine poll")
        #expect(item("qna:4a5b6c7d8e9f").deviceCanAct, "a risky yes/no")
        #expect(!item("qna:2b3b5c56de32") { $0.kind = "survey" }.deviceCanAct, "a kind this build does not know")
        #expect(!item("qna:9f3c0d1e2a4b").deviceCanAct, "an item that needs the pane")
        #expect(!item("qna:7d0e4b1c9a2f").deviceCanAct, "a Positron item before its text is loaded")
        #expect(!item("qna:2b3b5c56de32") { $0.fingerprint = nil }.deviceCanAct, "a router card without its fingerprint")
    }
}
