import AgentInboxCore
import Foundation

public enum Fixtures {
    /// The bytes of `<name>.json`, one of the files in `Sources/AgentInboxFixtures/Resources`. Traps when the file is missing, so a misspelt name fails at once.
    public static func data(_ name: String) -> Data {
        guard let url = Bundle.module.url(forResource: name, withExtension: "json") else {
            fatalError("Fixtures: \(name).json is not in the AgentInboxFixtures bundle; it belongs in Sources/AgentInboxFixtures/Resources")
        }
        return try! Data(contentsOf: url)
    }

    /// The items of `stream-basic.json` as a sync serves them (`manifestItems`).
    public static func streamBasicItems() -> [Item] {
        manifestItems("stream-basic")
    }

    /// The items of the manifest `<name>.json` (`stream-basic`, `dialog-basic`) as a sync serves them, in the order of its
    /// events: each event's item file with the event's `seq` as its own (C1.1) and `context` `nil`, since only
    /// `GET /v1/items/{id}` carries it (C2.1). This is what `FakeGateway` serves from the same manifest.
    public static func manifestItems(_ name: String) -> [Item] {
        decode(Manifest.self, name).events.map { event in
            var item = decode(Item.self, event.item)
            item.seq = event.seq
            item.context = nil
            return item
        }
    }

    /// The counts `stream-basic.json` serves with every sync (C2.6).
    public static var streamBasicCounts: Counts {
        streamBasic.counts
    }

    /// The health snapshot `stream-basic.json` serves with every sync (C10.1).
    public static var streamBasicHealth: Health {
        streamBasic.health
    }

    /// A manifest such as `stream-basic.json`: the log's events, each naming the file of its item, and what every sync serves
    /// beside them.
    private struct Manifest: Decodable {
        struct Event: Decodable {
            var seq: Int
            var item: String
        }

        var events: [Event]
        var counts: Counts
        var health: Health
    }

    private static var streamBasic: Manifest {
        decode(Manifest.self, "stream-basic")
    }

    /// `<name>.json` read as the wire reads it (C0.2). Traps when it does not read, so a broken fixture fails at once.
    fileprivate static func decode<T: Decodable>(_ type: T.Type, _ name: String) -> T {
        do {
            return try WireCoding.decoder.decode(type, from: data(name))
        } catch {
            fatalError("Fixtures: \(name).json does not read as \(type): \(error)")
        }
    }
}

extension Item {
    /// The item as `GET /v1/items/{id}` returns a Positron item (C1.6): the text set of the fixture `<name>.json`, whose flat
    /// form `positron-text.json` has, in place, its `title` as the asker's, `ask`, `context` and `options`, and `withheld`
    /// `false`. Traps when the file does not read, as every fixture does.
    public func withText(from name: String) -> Item {
        let text = Fixtures.decode(TextSet.self, name)
        var item = self
        item.asker.title = text.title
        item.ask = text.ask
        item.context = text.context
        item.options = text.options
        item.withheld = false
        return item
    }

    /// The flat text set of a fixture such as `positron-text.json`.
    private struct TextSet: Decodable {
        var title: String
        var ask: String
        var context: String?
        var options: [ItemOption]
    }
}
