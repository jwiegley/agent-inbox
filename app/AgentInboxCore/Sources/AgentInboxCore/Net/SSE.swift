import Foundation

/// One message of the stream (C2.4): the `id:`, `event:` and `data:` fields of the lines before the blank line that ends it.
///
/// Every field is the message's own. A message with no `id:` line has no `id`, as the `health` and `counts` frames have
/// none, even when the message before it had one. The event-stream format keeps the last id for a `Last-Event-ID` header,
/// and the gateway ignores that header: the cursor travels in the query, where it is signed (C2.4).
public struct SSEMessage: Equatable, Sendable {
    /// The `id:` value, a log event's seq; `nil` when the message has no `id:` line.
    public var id: String?
    /// The `event:` value, a log event's type or the frame's name (`counts`, `health`, `fleet`); `nil` when the message has
    /// no `event:` line.
    public var event: String?
    /// The values of the `data:` lines, joined with LF, as received.
    public var data: String

    public init(id: String?, event: String?, data: String) {
        self.id = id
        self.event = event
        self.data = data
    }
}

/// What a line of the stream completes.
public enum SSEOutput: Equatable, Sendable {
    /// The message that a blank line ended.
    case message(SSEMessage)
    /// A line that starts with `:`, by what follows the colon, its leading space included: the gateway's keepalive every
    /// 15 s reads `" keepalive 2026-11-07T22:10:17.000Z"` (C2.4).
    case comment(String)
}

/// Reads the stream line by line, as the event-stream format interprets it (WHATWG HTML, "Interpreting an event stream").
///
/// - A blank line ends a message. A message with at least one `data:` line is dispatched, its data the lines' values joined
///   with LF; one without is dropped.
/// - A line that starts with `:` is a comment.
/// - Any other line is a field: its name is what comes before the first colon, and its value what comes after, less one
///   space when one follows the colon. A line with no colon names a field whose value is empty. `id`, `event` and `data`
///   are kept; any other field, `retry` included, is ignored, since C2.4 fixes the delays (`ReconnectPolicy`).
///
/// It reads Unicode scalars, not characters, so a colon or a space followed by a combining mark is still found, and every
/// value keeps the scalars it was sent with (C0.4). The lines come without their endings, as `GatewayClient.lines` gives them.
public struct SSEParser: Sendable {
    private var id: String?
    private var event: String?
    private var data: [String] = []

    public init() {}

    /// Takes the next line and returns the message it ends or the comment it is. A field line returns `nil`, and so does a
    /// blank line that ends no data.
    public mutating func feed(line: String) -> SSEOutput? {
        let scalars = line.unicodeScalars
        guard let first = scalars.first else { return dispatch() }
        if first == ":" {
            return .comment(String(scalars.dropFirst()))
        }
        let colon = scalars.firstIndex(of: ":") ?? scalars.endIndex
        var value = scalars[colon...].dropFirst()
        if value.first == " " {
            value = value.dropFirst()
        }
        switch String(scalars[..<colon]) {
        case "id": id = String(value)
        case "event": event = String(value)
        case "data": data.append(String(value))
        default: break
        }
        return nil
    }

    /// The message the fields since the last blank line make, when one of them was `data:`; the next message starts empty.
    private mutating func dispatch() -> SSEOutput? {
        defer {
            id = nil
            event = nil
            data = []
        }
        guard !data.isEmpty else { return nil }
        return .message(SSEMessage(id: id, event: event, data: data.joined(separator: "\n")))
    }
}

/// What a message of the stream carries (C2.4), by its `event:` name.
public enum StreamFrame: Sendable {
    /// `item`, `message`, `hold` or `roster`: a log event, whole (C2.1).
    case event(Event)
    /// `counts`: the numbers the screen shows (C2.6).
    case counts(Counts)
    /// `health`: C10.1's snapshot.
    case health(Health)
    /// `fleet`: the fleet's revision and the gateway's clock, and nothing else (CC-52).
    case fleet(FleetFrame)
    /// Any other name, which is all it carries: a frame this build does not know. Its data is not read.
    case other(String)
}

/// Reads the stream's messages as frames (C2.4).
public enum StreamFrames {
    /// `message` as the frame its `event:` names. A log event's type that this build lists (`EventType`) reads the data as an
    /// `Event`, whose own `type` decides its payload; `counts`, `health` and `fleet` read theirs; any other name is `.other`
    /// with that name, and a message with no `event:` line is `.other("")`. C2.4 names every frame the gateway sends, and
    /// the event-stream format's default name for an unnamed one, `message`, would read it as a chat event.
    ///
    /// Throws `GatewayError.decoding` when the data cannot be read as the frame's type, saying which type, the kind of error
    /// and where it arose, never the value (C1.6). The failure is that frame's alone: the parser keeps no state between
    /// messages, so the caller skips the frame and reads on. An event whose `data` cannot be read does not throw: its
    /// payload is `.undecodable`, and its seq still moves the cursor.
    public static func decode(_ message: SSEMessage) throws -> StreamFrame {
        let name = message.event ?? ""
        if EventType(rawValue: name).isKnown {
            return .event(try read(Event.self, from: message.data))
        }
        switch name {
        case "counts": return .counts(try read(Counts.self, from: message.data))
        case "health": return .health(try read(Health.self, from: message.data))
        case "fleet": return .fleet(try read(FleetFrame.self, from: message.data))
        default: return .other(name)
        }
    }

    /// `data`, the frame's JSON, as a `T`.
    private static func read<T: Decodable>(_ type: T.Type, from data: String) throws -> T {
        do {
            return try WireCoding.decoder.decode(type, from: Data(data.utf8))
        } catch {
            throw GatewayError.decoding("\(type): \(WireCoding.undecodableDescription(error))")
        }
    }
}
