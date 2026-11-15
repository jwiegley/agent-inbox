// The request bodies of C3, each the document its call takes. A body's `json` names every key its schema names and gives
// `null` for no value (C0.2); `CanonicalJSON.encode` turns it into the bytes that are sent and whose SHA-256 the
// request's signature covers (C4, C5.2). `hold_ms` is the setting's milliseconds, already doubled for VoiceOver and
// clamped to 0...10,000 by the caller (C3.1); a body carries it as given.

/// `POST /v1/items/{item_id}/answer` (C3.3), the body signed in vector S1.
public struct AnswerBody: JSONBody, Equatable {
    /// A new lowercase UUID, or the id of the answer being sent again.
    public var answerId: String
    /// An enabled option's key.
    public var choice: String
    /// A steward question's condition, one line of at most 300 characters; `nil` anywhere else.
    public var condition: String?
    /// The item's `display_digest` that the answer was given against (C5.1).
    public var displayDigest: String
    /// The tap, by the device's clock.
    public var givenAt: WireTime
    public var holdMs: Int
    /// `true` when the answer waited in the outbox (§9.5).
    public var outbox: Bool
    public var path: AnswerPath

    public init(
        answerId: String, choice: String, condition: String?, displayDigest: String, givenAt: WireTime, holdMs: Int, outbox: Bool,
        path: AnswerPath
    ) {
        self.answerId = answerId
        self.choice = choice
        self.condition = condition
        self.displayDigest = displayDigest
        self.givenAt = givenAt
        self.holdMs = holdMs
        self.outbox = outbox
        self.path = path
    }

    public var json: JSONValue {
        .object([
            "answer_id": .string(answerId),
            "choice": .string(choice),
            "condition": orNull(condition),
            "display_digest": .string(displayDigest),
            "given_at": .string(givenAt.string),
            "hold_ms": .int(Int64(holdMs)),
            "outbox": .bool(outbox),
            "path": .string(path.rawValue),
        ])
    }
}

/// `POST /v1/items/{item_id}/reply` (C3.3): John's own text, typed by the router into the question's free-text row. It
/// carries no `given_at`, no `outbox` and no `choice`: a Reply never waits in the outbox (§9.5).
public struct ReplyBody: JSONBody, Equatable {
    /// A new lowercase UUID, or the id of the Reply being sent again; it shares the device's message id space (C3.1).
    public var messageId: String
    /// One line of 1 to 2,000 characters, sent as John wrote it (CC-24, CC-50).
    public var text: String
    /// The item's `display_digest` that the Reply was written against (C5.1).
    public var displayDigest: String
    public var holdMs: Int

    public init(messageId: String, text: String, displayDigest: String, holdMs: Int) {
        self.messageId = messageId
        self.text = text
        self.displayDigest = displayDigest
        self.holdMs = holdMs
    }

    public var json: JSONValue {
        .object([
            "message_id": .string(messageId),
            "text": .string(text),
            "display_digest": .string(displayDigest),
            "hold_ms": .int(Int64(holdMs)),
        ])
    }
}

/// `POST /v1/items/{item_id}/chat` (C3.3) where the Chat types into a menu or a dialog, via `router-chat` or
/// `no-then-chat`: a held write, op `chat`, bound to the display digest (CC-46).
public struct HeldChatBody: JSONBody, Equatable {
    /// A new lowercase UUID, or the id of the Chat being sent again; it shares the device's message id space (C3.1).
    public var messageId: String
    /// The item's `display_digest` that the Chat was given against (C5.1).
    public var displayDigest: String
    /// `nil` for `router-chat`; John's one line of 1 to 2,000 characters for `no-then-chat`.
    public var text: String?
    /// `false` for `router-chat`; for `no-then-chat`, `true` only for text that starts with `!` or `/` once John has
    /// confirmed it as a command.
    public var asCommand: Bool
    public var holdMs: Int

    public init(messageId: String, displayDigest: String, text: String?, asCommand: Bool, holdMs: Int) {
        self.messageId = messageId
        self.displayDigest = displayDigest
        self.text = text
        self.asCommand = asCommand
        self.holdMs = holdMs
    }

    public var json: JSONValue {
        .object([
            "message_id": .string(messageId),
            "display_digest": .string(displayDigest),
            "text": orNull(text),
            "as_command": .bool(asCommand),
            "hold_ms": .int(Int64(holdMs)),
        ])
    }
}

/// The body of the writes that take nothing but their hold: `POST /v1/items/{item_id}/more`,
/// `POST /v1/chats/{chat_id}/done` and `POST /v1/stewards/{name}/digest` (C3.3, C3.4).
public struct HoldBody: JSONBody, Equatable {
    public var holdMs: Int

    public init(holdMs: Int) {
        self.holdMs = holdMs
    }

    public var json: JSONValue {
        .object(["hold_ms": .int(Int64(holdMs))])
    }
}

/// `POST /v1/items/{item_id}/drop` (C3.3). Always `confirmed: true`: the call without it is refused, and the app asks
/// John before it builds this body.
public struct DropBody: JSONBody, Equatable {
    public var displayDigest: String
    public var holdMs: Int

    public init(displayDigest: String, holdMs: Int) {
        self.displayDigest = displayDigest
        self.holdMs = holdMs
    }

    public var json: JSONValue {
        .object([
            "confirmed": .bool(true),
            "display_digest": .string(displayDigest),
            "hold_ms": .int(Int64(holdMs)),
        ])
    }
}

/// `POST /v1/items/{item_id}/read` (C3.3): `read` with a reason of `read` or `noise`, or `read: false` and no reason to
/// mark an item unread from the history.
public struct ReadBody: JSONBody, Equatable {
    public var read: Bool
    public var reason: String?
    public var holdMs: Int

    public init(read: Bool, reason: String?, holdMs: Int) {
        self.read = read
        self.reason = reason
        self.holdMs = holdMs
    }

    public var json: JSONValue {
        .object([
            "read": .bool(read),
            "reason": orNull(reason),
            "hold_ms": .int(Int64(holdMs)),
        ])
    }
}

/// `POST /v1/items/read` (C3.3): at most 200 notices under one hold and one Undo.
public struct ReadBatchBody: JSONBody, Equatable {
    public var ids: [String]
    public var holdMs: Int

    public init(ids: [String], holdMs: Int) {
        self.ids = ids
        self.holdMs = holdMs
    }

    public var json: JSONValue {
        .object([
            "ids": .array(ids.map(JSONValue.string)),
            "hold_ms": .int(Int64(holdMs)),
        ])
    }
}

/// `POST /v1/chats/{chat_id}/messages` (C3.4). Besides the message it says what the chat showed when John sent
/// (`shown_message_id`, CC-74), so that hera types his reply only under the message he had read.
public struct MessageBody: JSONBody, Equatable {
    /// A new lowercase UUID, or the id of the message being sent again.
    public var messageId: String
    /// 1 to 4,000 characters, sent as the person wrote them.
    public var text: String
    /// `true` for text that starts with `!` or `/` and is meant as a command (§7.4).
    public var asCommand: Bool
    /// The name of the control a steward message asks for, once John has confirmed its effect (C8.6); else `nil`.
    public var confirm: String?
    public var holdMs: Int
    /// The `message_id` of the newest agent message that the chat listed at the tap that sends, `m-` and a seq
    /// (`Ids.isAgentMessageId`); `nil` when it listed none. It is taken at the tap and kept with the message: every send
    /// of it carries the tap's value, a confirmation's second tap and the outbox's later send too. The key is always
    /// sent, as `null` for `nil` and never left out (C3.4).
    public var shownMessageId: String?

    public init(messageId: String, text: String, asCommand: Bool, confirm: String?, holdMs: Int, shownMessageId: String? = nil) {
        self.messageId = messageId
        self.text = text
        self.asCommand = asCommand
        self.confirm = confirm
        self.holdMs = holdMs
        self.shownMessageId = shownMessageId
    }

    public var json: JSONValue {
        .object([
            "message_id": .string(messageId),
            "text": .string(text),
            "as_command": .bool(asCommand),
            "confirm": orNull(confirm),
            "hold_ms": .int(Int64(holdMs)),
            "shown_message_id": orNull(shownMessageId),
        ])
    }
}

/// `POST /v1/chats/{chat_id}/messages/{message_id}/resend` (C3.4, CC-20). As a message's body does, it says what the chat
/// showed (`shown_message_id`, CC-74).
public struct ResendBody: JSONBody, Equatable {
    /// A new lowercase UUID; it becomes the new turn's message id.
    public var resendId: String
    public var holdMs: Int
    /// The `message_id` of the newest agent message that the chat lists at the tap of Send again, never what the original
    /// was written under; `nil` when it lists none. The key is always sent, as `null` for `nil` and never left out (C3.4).
    public var shownMessageId: String?

    public init(resendId: String, holdMs: Int, shownMessageId: String? = nil) {
        self.resendId = resendId
        self.holdMs = holdMs
        self.shownMessageId = shownMessageId
    }

    public var json: JSONValue {
        .object([
            "resend_id": .string(resendId),
            "hold_ms": .int(Int64(holdMs)),
            "shown_message_id": orNull(shownMessageId),
        ])
    }
}

/// `POST /v1/decisions/{steward}/{decision}/undo` (C3.4). Always `confirmed: true`.
public struct UndoDecisionBody: JSONBody, Equatable {
    public var holdMs: Int

    public init(holdMs: Int) {
        self.holdMs = holdMs
    }

    public var json: JSONValue {
        .object([
            "confirmed": .bool(true),
            "hold_ms": .int(Int64(holdMs)),
        ])
    }
}

/// `POST /v1/chats` (C3.4): the agent-deck session to open a chat with.
public struct OpenChatBody: JSONBody, Equatable {
    public var session: String

    public init(session: String) {
        self.session = session
    }

    public var json: JSONValue {
        .object(["session": .string(session)])
    }
}

/// `{}`: `POST /v1/items/{item_id}/chat` via `conductor` or `discussion`, `POST /v1/devices/{device_id}/approve` and
/// `POST /v1/breaker/reset` take nothing (C3.3, C3.6).
public struct EmptyBody: JSONBody, Equatable {
    public init() {}

    public var json: JSONValue {
        .object([:])
    }
}

/// `POST /v1/router/approve` and `POST /v1/builds/approve` (C3.5): a commit the matching `GET` listed.
public struct CommitBody: JSONBody, Equatable {
    /// 40 hex.
    public var commit: String

    public init(commit: String) {
        self.commit = commit
    }

    public var json: JSONValue {
        .object(["commit": .string(commit)])
    }
}

/// `POST /v1/refresh` (C3.5): when the embedded profile ends.
public struct RefreshBody: JSONBody, Equatable {
    public var profileExpiresAt: WireTime

    public init(profileExpiresAt: WireTime) {
        self.profileExpiresAt = profileExpiresAt
    }

    public var json: JSONValue {
        .object(["profile_expires_at": .string(profileExpiresAt.string)])
    }
}

/// `POST /v1/presence` (C2.4, CC-16): a touch while in front, and `foreground: false` with no touch on leaving it.
public struct PresenceBody: JSONBody, Equatable {
    public var foreground: Bool
    public var touchedAt: WireTime?

    public init(foreground: Bool, touchedAt: WireTime?) {
        self.foreground = foreground
        self.touchedAt = touchedAt
    }

    public var json: JSONValue {
        .object([
            "foreground": .bool(foreground),
            "touched_at": orNull(touchedAt),
        ])
    }
}

/// `POST /v1/devices/{device_id}/revoke` (C3.6). Always `confirmed: true`.
public struct RevokeBody: JSONBody, Equatable {
    public init() {}

    public var json: JSONValue {
        .object(["confirmed": .bool(true)])
    }
}

/// `text`, or `null` for none, so that the key is always there.
private func orNull(_ text: String?) -> JSONValue {
    text.map(JSONValue.string) ?? .null
}

/// `time` as its wire string, or `null` for none.
private func orNull(_ time: WireTime?) -> JSONValue {
    time.map { .string($0.string) } ?? .null
}
