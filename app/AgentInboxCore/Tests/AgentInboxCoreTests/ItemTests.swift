import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct ItemTests {
    func item(_ name: String) throws -> Item { try WireCoding.decoder.decode(Item.self, from: Fixtures.data(name)) }

    @Test func decodesThePoll() throws {
        let i = try item("c17-poll")
        #expect(i.kind == .poll && i.source == .menu && i.stream == .blocking && i.state == .open)
        #expect(i.options?.count == 3 && i.options?[0].recommended == true && i.options?[1].label == "Both files — one migration")
        #expect(i.escapes.reply?.enabled == false && i.escapes.reply?.reason == "Needs the pane for now" && i.escapes.more == nil)
        #expect(i.native.routerId == "2b3b5c56de32" && i.native.questionIndex == 0 && i.tag == "2805c8d5d9dfcc11")
        #expect(i.since.millis == 1_794_089_290_000 && !i.hasUnknownValues)
    }

    @Test func decodesThePositronSnapshot() throws {
        let i = try item("c17-positron")
        #expect(i.withheld && i.ask == nil && i.options == nil && i.asker.title == nil && i.risk.level == .protected)
    }

    @Test func withheldFormEmptiesTheTextSet() throws {
        var i = try item("c17-poll")
        i.defaultAction = ItemDefault(text: "hold", byText: "17:00Z")
        i.command = Command(text: "make test", warning: "Runs the suite", clipped: false)
        i.risk.rule = "prose-yesno"; i.risk.contextWord = "migration"
        i.answer = Answer(answerId: nil, by: .app, deviceId: nil, via: nil, path: "screen", choice: "1", condition: "only after 18:00", text: "File (2) only",
                          givenAt: WireTime(millis: 0), holdId: nil, dueAt: nil, receipt: Receipt(state: .held, code: nil, text: nil, at: nil), decision: nil)
        i.chat = ChatInfo(sessionId: "48d63b54-1793914207", route: .discussion, binding: nil, turn: .agent, parked: false,
                          liveLine: "Reading the schema", quickReplies: ["Yes", "No"], lastAgentAt: nil)
        let w = i.withheldForm()
        #expect(w.withheld && w.ask == nil && w.context == nil && w.options == nil && w.asker.title == nil)
        #expect(w.defaultAction == nil && w.command == nil && w.risk.rule == nil && w.risk.contextWord == nil && w.native.location == nil)
        #expect(w.answer?.text == nil && w.answer?.condition == nil && w.chat?.liveLine == nil && w.chat?.quickReplies == [])
        #expect(w.tag == "2805c8d5d9dfcc11" && w.displayDigest.hasPrefix("3ad37678"))
    }

    @Test func unknownValuesMeanNeedsPane() throws {
        for (key, value) in [("kind", "survey"), ("state", "frozen"), ("source", "telepathy")] {
            var object = try JSONSerialization.jsonObject(with: Fixtures.data("c17-poll")) as! [String: Any]
            object[key] = value
            let i = try WireCoding.decoder.decode(Item.self, from: JSONSerialization.data(withJSONObject: object))
            #expect(i.hasUnknownValues, "\(key)")
        }
    }

    @Test func missingKeysReadAsNull() throws {
        var object = try JSONSerialization.jsonObject(with: Fixtures.data("c17-poll")) as! [String: Any]
        object.removeValue(forKey: "notified"); object.removeValue(forKey: "form")
        let i = try WireCoding.decoder.decode(Item.self, from: JSONSerialization.data(withJSONObject: object))
        #expect(i.form == nil && i.notified == nil)
    }

    @Test func roundTripsThroughTheStoreEncoding() throws {
        for name in ["c17-poll", "c17-positron", "c17-steward", "d3-permission"] {
            let i = try item(name)
            #expect(try WireCoding.decoder.decode(Item.self, from: WireCoding.encoder.encode(i)) == i, "\(name)")
        }
    }
}
