import Foundation

/// How the strip reads: `success` beside a confirmed receipt's check mark, `warning` for an answer whose effect John must
/// check, `neutral` for everything else (§6.5, §15).
public enum StripTone: Equatable, Sendable {
    case neutral, success, warning
}

/// The line at the top of the screen about John's latest write (§6.5, §6.6, C11.2): `Answered 1 · ares-pipeline · Undo` while
/// the write is held, then its outcome, or why it was refused.
public struct Strip: Equatable, Sendable {
    /// The line, shown as it stands: the device's own (appendix A) until the gateway's `receipt.text`, `error.reason` or
    /// `reason.text` replaces it (C11.0).
    public let text: String
    /// Whether the strip offers Undo.
    public let undoable: Bool
    public let tone: StripTone
    /// What the write is to: an item or chat id, or, once the gateway has accepted it, the 202's `target` (C3.1).
    public let target: String
    /// When the strip goes: a held write's `due_at`, or 2 s after an outcome or a refusal. `nil` while the gateway has not yet
    /// said when a hold ends.
    public let until: Date?
    /// The hold the strip's Undo undoes, the 202's `hold_id` (C3.1), so that a screen finds what the Undo stands for by it,
    /// as a chat finds the message in that hold (`offersUndo(ofHold:)`); `nil` until hera has said, and for a queued answer
    /// and an outcome (ruling on Task 34's Undo, Task 35b).
    public let holdId: String?

    public init(text: String, undoable: Bool, tone: StripTone, target: String, until: Date?, holdId: String? = nil) {
        self.text = text
        self.undoable = undoable
        self.tone = tone
        self.target = target
        self.until = until
        self.holdId = holdId
    }

    /// Whether the strip's Undo undoes the hold `holdId`, as a chat's message in its hold names it (`Delivery.holdId`): only
    /// while the strip offers Undo, and once hera has said which hold its write is.
    public func offersUndo(ofHold holdId: String?) -> Bool {
        guard undoable, let holdId else { return false }
        return self.holdId == holdId
    }

    /// The line the strip draws: `text`, but while the strip offers Undo, whose button follows the line, without the
    /// ` · Undo` the held templates end in (C11.2, §6.6), so that Undo shows once, as the one control (ruling on Task 33's
    /// strip, Task 35b). A text that does not end so is drawn as it stands.
    public var line: String {
        undoable ? Self.withoutUndo(text) : text
    }

    /// `text` without the ` · Undo` a held write's line ends in, and as it stands when it does not end so: the strip's line
    /// beside its Undo button, and the answer bar's for an item whose write other than an answer is on its way, which has no
    /// Undo of its own (M11).
    static func withoutUndo(_ text: String) -> String {
        guard text.hasSuffix(undoSuffix) else { return text }
        return String(text.dropLast(undoSuffix.count))
    }

    /// The end of a held write's line, `Answered 1 · ares-pipeline · Undo`, which names the strip's Undo button.
    private static let undoSuffix = " · " + Lines.undo
}
