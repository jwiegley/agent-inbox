// The contracts' enumerated values (C0.2), each as a `WireEnum`. A static member's name is the wire value in camelCase
// (`goalDraft` for `goal-draft`), its raw value is the wire value, and `knownValues` lists them all.

/// An item's `kind` (C1.1).
public struct ItemKind: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let poll: ItemKind = "poll"
    public static let yesno: ItemKind = "yesno"
    public static let chat: ItemKind = "chat"
    public static let notice: ItemKind = "notice"
    public static let knownValues = Set([poll, yesno, chat, notice].map(\.rawValue))
}

/// An item's `source` (C1.3).
public struct ItemSource: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let menu: ItemSource = "menu"
    public static let review: ItemSource = "review"
    public static let goalDraft: ItemSource = "goal-draft"
    public static let proseYesno: ItemSource = "prose-yesno"
    public static let permission: ItemSource = "permission"
    public static let steward: ItemSource = "steward"
    public static let discussion: ItemSource = "discussion"
    public static let conductor: ItemSource = "conductor"
    public static let page: ItemSource = "page"
    public static let pipeline: ItemSource = "pipeline"
    public static let declared: ItemSource = "declared"
    public static let knownValues = Set([
        menu, review, goalDraft, proseYesno, permission, steward, discussion, conductor, page, pipeline, declared,
    ].map(\.rawValue))
}

/// An item's `state` (C1.4).
public struct ItemState: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let open: ItemState = "open"
    public static let held: ItemState = "held"
    public static let sending: ItemState = "sending"
    public static let answered: ItemState = "answered"
    public static let awaitingConfirmation: ItemState = "awaiting_confirmation"
    public static let uncertain: ItemState = "uncertain"
    public static let refused: ItemState = "refused"
    public static let notApplied: ItemState = "not_applied"
    public static let resolvedElsewhere: ItemState = "resolved_elsewhere"
    public static let answeredOnDiscord: ItemState = "answered_on_discord"
    public static let defaulted: ItemState = "defaulted"
    public static let policy: ItemState = "policy"
    public static let markedRead: ItemState = "marked_read"
    public static let doneForNow: ItemState = "done_for_now"
    public static let cleared: ItemState = "cleared"
    public static let knownValues = Set([
        open, held, sending, answered, awaitingConfirmation, uncertain, refused, notApplied, resolvedElsewhere,
        answeredOnDiscord, defaulted, policy, markedRead, doneForNow, cleared,
    ].map(\.rawValue))
}

/// The unread stream's two runs, an item's `stream` when it is in the stream (C1.1).
public struct StreamRun: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let blocking: StreamRun = "blocking"
    public static let rest: StreamRun = "rest"
    public static let knownValues = Set([blocking, rest].map(\.rawValue))
}

/// `risk.level` (C1.2).
public struct RiskLevel: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let routine: RiskLevel = "routine"
    public static let risky: RiskLevel = "risky"
    public static let protected: RiskLevel = "protected"
    public static let knownValues = Set([routine, risky, protected].map(\.rawValue))
}

/// How a `context` or a chat message's `text` is written: an item's `context_format` (C1.1) and a message's `format` (C2.2).
public struct ContextFormat: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let markdown: ContextFormat = "markdown"
    public static let pane: ContextFormat = "pane"
    public static let plain: ContextFormat = "plain"
    public static let knownValues = Set([markdown, pane, plain].map(\.rawValue))
}

/// How an escape is carried out, `escapes.<name>.via` (C1.2).
public struct EscapeVia: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let routerText: EscapeVia = "router-text"
    public static let discussion: EscapeVia = "discussion"
    public static let stewardCondition: EscapeVia = "steward-condition"
    public static let routerChat: EscapeVia = "router-chat"
    public static let conductor: EscapeVia = "conductor"
    public static let noThenChat: EscapeVia = "no-then-chat"
    public static let knownValues = Set([
        routerText, discussion, stewardCondition, routerChat, conductor, noThenChat,
    ].map(\.rawValue))
}

/// Where a chat's messages go, `chat.route` (C1.2).
public struct ChatRoute: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let discussion: ChatRoute = "discussion"
    public static let conductor: ChatRoute = "conductor"
    public static let pane: ChatRoute = "pane"
    public static let knownValues = Set([discussion, conductor, pane].map(\.rawValue))
}

/// Whose turn it is in a chat, `chat.turn` (C1.2).
public struct ChatTurn: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let agent: ChatTurn = "agent"
    public static let john: ChatTurn = "john"
    public static let knownValues = Set([agent, john].map(\.rawValue))
}

/// Who gave an answer, `answer.by` (C1.2).
public struct AnswerBy: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let app: AnswerBy = "app"
    public static let ha: AnswerBy = "ha"
    public static let discord: AnswerBy = "discord"
    public static let pane: AnswerBy = "pane"
    public static let policy: AnswerBy = "policy"
    public static let stewardDefault: AnswerBy = "steward-default"
    public static let worker: AnswerBy = "worker"
    public static let unknown: AnswerBy = "unknown"
    public static let knownValues = Set([app, ha, discord, pane, policy, stewardDefault, worker, unknown].map(\.rawValue))
}

/// Where an answer stands, `receipt.state` (C1.2).
public struct ReceiptState: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let accepted: ReceiptState = "accepted"
    public static let held: ReceiptState = "held"
    public static let sending: ReceiptState = "sending"
    public static let recorded: ReceiptState = "recorded"
    public static let awaitingConfirmation: ReceiptState = "awaiting_confirmation"
    public static let unconfirmed: ReceiptState = "unconfirmed"
    public static let uncertain: ReceiptState = "uncertain"
    public static let refused: ReceiptState = "refused"
    public static let sent: ReceiptState = "sent"
    public static let applied: ReceiptState = "applied"
    public static let notApplied: ReceiptState = "not_applied"
    public static let dropped: ReceiptState = "dropped"
    public static let cancelled: ReceiptState = "cancelled"
    public static let knownValues = Set([
        accepted, held, sending, recorded, awaitingConfirmation, unconfirmed, uncertain, refused, sent, applied,
        notApplied, dropped, cancelled,
    ].map(\.rawValue))
}

/// An event's `type` (C2.1).
public struct EventType: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let item: EventType = "item"
    public static let message: EventType = "message"
    public static let hold: EventType = "hold"
    public static let roster: EventType = "roster"
    public static let knownValues = Set([item, message, hold, roster].map(\.rawValue))
}

/// A chat message's `from` (C2.2).
public struct MessageFrom: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let agent: MessageFrom = "agent"
    public static let john: MessageFrom = "john"
    public static let other: MessageFrom = "other"
    public static let knownValues = Set([agent, john, other].map(\.rawValue))
}

/// Where a sent message stands, `delivery.state` (C2.2).
public struct DeliveryState: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let inHold: DeliveryState = "in_hold"
    public static let saved: DeliveryState = "saved"
    public static let waiting: DeliveryState = "waiting"
    public static let notPickedUp: DeliveryState = "not_picked_up"
    public static let sending: DeliveryState = "sending"
    public static let sent: DeliveryState = "sent"
    public static let replied: DeliveryState = "replied"
    public static let heldUnsent: DeliveryState = "held_unsent"
    public static let heldUncertain: DeliveryState = "held_uncertain"
    public static let heldNoReply: DeliveryState = "held_no_reply"
    public static let sessionStopped: DeliveryState = "session_stopped"
    public static let refused: DeliveryState = "refused"
    public static let cancelled: DeliveryState = "cancelled"
    public static let knownValues = Set([
        inHold, saved, waiting, notPickedUp, sending, sent, replied, heldUnsent, heldUncertain, heldNoReply,
        sessionStopped, refused, cancelled,
    ].map(\.rawValue))
}

/// A hold's `state` (C2.3).
public struct HoldState: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let held: HoldState = "held"
    public static let applied: HoldState = "applied"
    public static let cancelled: HoldState = "cancelled"
    public static let dropped: HoldState = "dropped"
    public static let knownValues = Set([held, applied, cancelled, dropped].map(\.rawValue))
}

/// The write a hold carries, a hold's `op` (C2.3).
public struct HoldOp: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let answer: HoldOp = "answer"
    public static let reply: HoldOp = "reply"
    /// A held Chat on an item, via `router-chat` or `no-then-chat` (C3.3).
    public static let chat: HoldOp = "chat"
    public static let more: HoldOp = "more"
    public static let drop: HoldOp = "drop"
    public static let read: HoldOp = "read"
    public static let unread: HoldOp = "unread"
    public static let readBatch: HoldOp = "read-batch"
    public static let message: HoldOp = "message"
    public static let resend: HoldOp = "resend"
    public static let done: HoldOp = "done"
    public static let digest: HoldOp = "digest"
    public static let undoDecision: HoldOp = "undo-decision"
    public static let knownValues = Set([
        answer, reply, chat, more, drop, read, unread, readBatch, message, resend, done, digest, undoDecision,
    ].map(\.rawValue))
}

/// A paired device's `state` (C6.5).
public struct DeviceState: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let pending: DeviceState = "pending"
    public static let active: DeviceState = "active"
    public static let revoked: DeviceState = "revoked"
    public static let knownValues = Set([pending, active, revoked].map(\.rawValue))
}

/// The `path` the app sends with an answer (C3.3). A closed set, because the app only writes these three; the gateway
/// also reports `text`, `notification` and `watch` on answers that came from elsewhere (C1.2).
public enum AnswerPath: String, Codable, Sendable {
    case screen, swipe, keyboard
}
