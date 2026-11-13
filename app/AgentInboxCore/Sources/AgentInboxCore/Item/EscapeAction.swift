import Foundation

/// What Reply or Chat does on an item (C1.2, §6.4, §6.9, §7.8): one action for each `via` the app carries, so that no view
/// routes an escape by itself, and a menu's Reply never opens the steward's letter sheet (scope risk 1). The views only draw
/// what it names.
public enum EscapeAction: Equatable, Sendable {
    /// A steward's Reply, via `steward-condition`: the sheet of its letters and a condition (`StewardReplySheet`).
    case letterSheet
    /// A Reply via `router-text`: the one-line text sheet, sent as a held Reply (C3.3).
    case textSheet
    /// A Chat via `conductor` or `discussion`: the session's chat, opened by an unheld Chat (C3.4).
    case openChat
    /// Chat about this, via `router-chat`: a held Chat (C3.3).
    case heldChat
    /// No, then chat, via `no-then-chat`: the one-line text sheet, sent as a held Chat with John's text (C3.3).
    case noThenChatSheet
    /// Chat on a chat: the chat itself.
    case ownChat
    /// Nothing: the escape is null or disabled, its `via` is one the app does not carry for it, or the item holds a value
    /// this build does not know.
    case none
}

extension EscapeAction {
    /// What Reply does on `item`: `.letterSheet` via `steward-condition`, `.textSheet` via `router-text`, and `.none` for a
    /// null or disabled escape, an item that holds an unknown value, and any other `via`, `discussion` among them, which no
    /// item carries (C1.2).
    public static func reply(for item: Item) -> EscapeAction {
        switch carried(item.escapes.reply, on: item)?.via {
        case .stewardCondition: return .letterSheet
        case .routerText: return .textSheet
        default: return .none
        }
    }

    /// What Chat does on `item`: on a chat, `.ownChat`; else `.openChat` via `conductor` or `discussion`, `.heldChat` via
    /// `router-chat`, `.noThenChatSheet` via `no-then-chat`, and `.none` for a null or disabled escape, an item that holds an
    /// unknown value, and any other `via`.
    public static func chat(for item: Item) -> EscapeAction {
        guard let escape = carried(item.escapes.chat, on: item) else { return .none }
        if item.kind == .chat { return .ownChat }
        switch escape.via {
        case .conductor, .discussion: return .openChat
        case .routerChat: return .heldChat
        case .noThenChat: return .noThenChatSheet
        default: return .none
        }
    }

    /// `escape` when it is enabled on an item whose every value this build knows; else `nil`.
    private static func carried(_ escape: Escape?, on item: Item) -> Escape? {
        guard !item.hasUnknownValues, let escape, escape.enabled else { return nil }
        return escape
    }
}

/// The chat a held Chat on an item opened over that item's screen (§6.6, C3.3): Chat about this, or No, then chat, asked from
/// the item screen, whose 202 named `chatId`. The chat's screen keeps it from when it is pushed, so that the Undo of that
/// held Chat takes the screen back to the item, whichever item of the pass it is, and no other Undo does.
public struct HeldChatReturn: Equatable, Sendable {
    /// The item the held Chat was asked on, the item screen's item at the time.
    public let itemId: String
    /// The chat hera's 202 named, which was pushed over the item screen.
    public let chatId: String

    public init(itemId: String, chatId: String) {
        self.itemId = itemId
        self.chatId = chatId
    }

    /// Whether the Undo of the write to `target`, asked on the screen of the chat `chatId`, takes the screen back to the item
    /// beneath it: only when that chat's screen was opened by a held Chat, `opened`, on `target` itself, an item screen still
    /// lies beneath the chat (`itemScreenBeneath`), and the Undo took effect or waits for the 202 or a sync (`outcome`
    /// `undone` or `waiting`; M8). After `Too late to undo: already sent.`, or an Undo that undid nothing, the held Chat goes
    /// ahead in the chat, which stays. The Undo of another write, to that item or any other, as a Reply held on an earlier
    /// item under a chat opened unheld, leaves the screen as it is; so does the Undo of a pinned question's held Chat in its
    /// own session's chat, which pushed nothing (`opened` `nil`).
    public static func returns(
        _ opened: HeldChatReturn?, afterUndoOf target: String, on chatId: String, itemScreenBeneath: Bool,
        outcome: UndoOutcome
    ) -> Bool {
        guard outcome == .undone || outcome == .waiting else { return false }
        guard let opened, itemScreenBeneath, target != chatId else { return false }
        return opened.itemId == target && opened.chatId == chatId
    }
}
