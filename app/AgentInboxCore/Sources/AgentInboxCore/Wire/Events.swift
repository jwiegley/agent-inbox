/// An element that decodes as `T` or, when it cannot, as `nil`. One bad element then does not fail the array around it.
///
/// The list responses use it for the lists whose elements a newer or a damaged gateway can spoil one by one: events,
/// items and chat messages. A caller keeps what decoded and goes on, which is how the engine advances its cursor past
/// an event it cannot read (the plan's Review Focus 5).
///
/// It is `Encodable` and `Hashable` when `T` is, so that the responses that hold it are `Codable` and `Hashable` like
/// the others; an element that did not decode is written as `null`.
public struct Lossy<T: Decodable & Sendable>: Decodable, Sendable {
    /// `nil` when the element was not a `T`: a different JSON type, a missing key, a value `T` refuses.
    public let value: T?

    public init(value: T?) {
        self.value = value
    }

    /// Never throws. A failure inside `T`'s own decoding is this element's `nil`, and the array's container moves on
    /// to the next element because this initializer returned.
    public init(from decoder: Decoder) throws {
        value = try? T(from: decoder)
    }
}

extension Lossy: Encodable where T: Encodable {
    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(value)
    }
}

extension Lossy: Equatable where T: Equatable {}

extension Lossy: Hashable where T: Hashable {}

/// One entry of the gateway's event log (C2.1): `{"seq", "at", "type", "data"}`.
///
/// `data` is read by `type` into `payload`. A failure in `data` does not fail the event: the payload becomes
/// `.undecodable`, so a page of events still decodes and the cursor still moves (C2.4). Only an unreadable envelope
/// (`seq`, `at` or `type`) throws, and `Lossy<Event>` turns that into `nil`.
public struct Event: Decodable, Sendable {
    /// From 1, only increasing; compaction leaves gaps (C2.1).
    public var seq: Int
    public var at: WireTime
    public var type: EventType
    public var payload: EventPayload

    private enum CodingKeys: String, CodingKey {
        case seq, at, type, data
    }

    /// Reads `data` as an `Item`, a `ChatMessage`, a `Hold` or a `Device` for the type `item`, `message`, `hold` or
    /// `roster`. A type this build does not list is `.unknown` and its `data` is not read at all, whatever it holds.
    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        seq = try container.decode(Int.self, forKey: .seq)
        at = try container.decode(WireTime.self, forKey: .at)
        type = try container.decode(EventType.self, forKey: .type)
        switch type {
        case .item: payload = Self.payload(Item.self, in: container, as: EventPayload.item)
        case .message: payload = Self.payload(ChatMessage.self, in: container, as: EventPayload.message)
        case .hold: payload = Self.payload(Hold.self, in: container, as: EventPayload.hold)
        case .roster: payload = Self.payload(Device.self, in: container, as: EventPayload.roster)
        default: payload = .unknown(type.rawValue)
        }
    }

    /// `data` as a `Payload`, or `.undecodable` with where and how it failed.
    private static func payload<Payload: Decodable>(
        _ type: Payload.Type, in container: KeyedDecodingContainer<CodingKeys>, as wrap: (Payload) -> EventPayload
    ) -> EventPayload {
        do {
            return wrap(try container.decode(type, forKey: .data))
        } catch {
            return .undecodable(undecodableDescription(error))
        }
    }

    /// The kind of decoding error and the coding path where it arose, such as `dataCorrupted at data.since`, and nothing
    /// else. A decoding error's own description can quote the value it refused (`WireTime` quotes up to 40 characters of
    /// it), and that value can be a Positron item's text, which no log and no store may hold (C1.6). The payloads' only
    /// dictionaries are inside a `JSONValue`, which fails at its own key, so the path names only fields and indexes.
    private static func undecodableDescription(_ error: any Error) -> String {
        guard let error = error as? DecodingError else { return String(describing: Swift.type(of: error)) }
        let (kind, path): (String, [any CodingKey]) = switch error {
        case .typeMismatch(_, let context): ("typeMismatch", context.codingPath)
        case .valueNotFound(_, let context): ("valueNotFound", context.codingPath)
        case .keyNotFound(let key, let context): ("keyNotFound", context.codingPath + [key])
        case .dataCorrupted(let context): ("dataCorrupted", context.codingPath)
        @unknown default: ("decodingError", [])
        }
        let place = path.reduce(into: "") { place, key in
            if let index = key.intValue {
                place += "[\(index)]"
            } else {
                place += (place.isEmpty ? "" : ".") + key.stringValue
            }
        }
        return place.isEmpty ? kind : "\(kind) at \(place)"
    }
}

/// What an event carries (C2.1), by its `type`.
public enum EventPayload: Sendable {
    /// `type` `item`: an item snapshot, `context` `null`, the text set withheld for a Positron item.
    case item(Item)
    /// `type` `message`: a chat message, or a change to one.
    case message(ChatMessage)
    /// `type` `hold`: a hold placed, applied, cancelled or dropped.
    case hold(Hold)
    /// `type` `roster`: a pairing, an approval or a revocation.
    case roster(Device)
    /// A `type` this build does not list, by its name. The event is skipped; the cursor still moves.
    case unknown(String)
    /// A listed `type` whose `data` did not decode, with the kind of decoding error and where it arose
    /// (`dataCorrupted at data.since`), never the value it refused. Skipped like an unknown one.
    case undecodable(String)
}

/// A message in a chat (C2.2). The properties are the table's fields in its order under their camelCase names.
public struct ChatMessage: Codable, Hashable, Sendable {
    /// `chat:<session>`.
    public var chatId: String
    /// The device's UUID for John's own messages; for the gateway's, `m-` and the seq of the message's first event.
    public var messageId: String
    public var seq: Int
    public var rev: Int
    /// `agent`, `john`, or `other` (the muted line of §7.5).
    public var from: MessageFrom
    /// For John's messages `app`, `ha`, `discord` or `pane`; for `other`, `pane` or `session`.
    public var via: String?
    /// For John's messages sent from the app.
    public var deviceId: String?
    public var at: WireTime
    /// As received, never normalized (C0.4). `nil` when withheld.
    public var text: String?
    /// How `text` is written: only `markdown` is rendered as Markdown (C0.4).
    public var format: ContextFormat
    /// The question the agent's message ends with, shown bold. `nil` when withheld.
    public var ask: String?
    /// The message's discussion id.
    public var binding: String?
    /// `restarted`, `fresh-context` or `binding-lost`, for a message that stands for a break and has no text.
    public var divider: String?
    public var afterOtherInput: Bool
    /// John's messages only.
    public var delivery: Delivery?
    public var withheld: Bool

    public init(
        chatId: String, messageId: String, seq: Int, rev: Int, from: MessageFrom, via: String?, deviceId: String?,
        at: WireTime, text: String?, format: ContextFormat, ask: String?, binding: String?, divider: String?,
        afterOtherInput: Bool, delivery: Delivery?, withheld: Bool
    ) {
        self.chatId = chatId
        self.messageId = messageId
        self.seq = seq
        self.rev = rev
        self.from = from
        self.via = via
        self.deviceId = deviceId
        self.at = at
        self.text = text
        self.format = format
        self.ask = ask
        self.binding = binding
        self.divider = divider
        self.afterOtherInput = afterOtherInput
        self.delivery = delivery
        self.withheld = withheld
    }
}

/// Where a message of John's stands (C2.2, §7.6).
public struct Delivery: Codable, Hashable, Sendable {
    public var state: DeliveryState
    /// The turn's recorded wait, when it has one (C2.2).
    public var wait: String?
    /// The line shown under the message, from C11.4. The gateway composes it and the app shows it as it stands.
    public var line: String?
    public var holdId: String?
    public var dueAt: WireTime?
    public var savedAt: WireTime?
    public var sentAt: WireTime?
    public var repliedAt: WireTime?
    /// `true` when Send again is offered.
    public var resend: Bool

    public init(
        state: DeliveryState, wait: String?, line: String?, holdId: String?, dueAt: WireTime?, savedAt: WireTime?,
        sentAt: WireTime?, repliedAt: WireTime?, resend: Bool
    ) {
        self.state = state
        self.wait = wait
        self.line = line
        self.holdId = holdId
        self.dueAt = dueAt
        self.savedAt = savedAt
        self.sentAt = sentAt
        self.repliedAt = repliedAt
        self.resend = resend
    }
}

/// A write held for its Undo window (C2.3, §6.6).
public struct Hold: Codable, Hashable, Sendable {
    public var holdId: String
    public var deviceId: String
    public var op: HoldOp
    /// An item or chat id.
    public var target: String
    /// The ids of a batch, else `nil`.
    public var targets: [String]?
    public var state: HoldState
    public var dueAt: WireTime
    /// Why a hold was dropped (`Not sent: gateway restarted`); its `text` is shown as it stands.
    public var reason: Reason?

    public init(
        holdId: String, deviceId: String, op: HoldOp, target: String, targets: [String]?, state: HoldState, dueAt: WireTime,
        reason: Reason?
    ) {
        self.holdId = holdId
        self.deviceId = deviceId
        self.op = op
        self.target = target
        self.targets = targets
        self.state = state
        self.dueAt = dueAt
        self.reason = reason
    }
}
