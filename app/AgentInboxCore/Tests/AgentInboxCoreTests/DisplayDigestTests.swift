import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct DisplayDigestTests {
    func item(_ name: String) throws -> Item { try WireCoding.decoder.decode(Item.self, from: Fixtures.data(name)) }

    @Test func d1() throws { #expect(DisplayDigest.compute(for: try item("c17-poll")) == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a") }
    @Test func d2() throws { #expect(DisplayDigest.compute(for: try item("c17-steward")) == "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53") }
    @Test func d3() throws { #expect(DisplayDigest.compute(for: try item("d3-permission")) == "c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53") }

    @Test func commandOnlyForPermissionDialogs() throws {
        var i = try item("d3-permission"); i.source = .proseYesno
        #expect(try #require(DisplayDigest.document(for: i))["command"] == .null)
    }
    @Test func routerCardWithoutFingerprintCannotBeAnswered() throws {
        var i = try item("c17-poll"); i.fingerprint = nil
        #expect(DisplayDigest.document(for: i) == nil)
    }
    @Test func withheldCannotBeAnswered() throws { #expect(DisplayDigest.document(for: try item("c17-positron")) == nil) }

    @Test func chatBindsItsBinding() throws {
        var i = try item("c17-poll")
        i.id = "chat:48d63b54-1793914207"; i.kind = .chat; i.source = .discussion; i.options = []; i.native.routerId = nil
        i.chat = ChatInfo(sessionId: "48d63b54-1793914207", route: .discussion, binding: "9a8b7c6d5e4f3a2b1c0d9e8f", turn: .john,
                          parked: false, liveLine: nil, quickReplies: [], lastAgentAt: nil)
        let doc = try #require(DisplayDigest.document(for: i))
        #expect(doc["binding"] == .string("9a8b7c6d5e4f3a2b1c0d9e8f") && doc["router"] == .null && doc["options"] == .array([]))
    }
}
