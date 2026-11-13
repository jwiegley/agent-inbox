import Foundation

/// The text John left in an item's Reply or No, then chat sheet, unsent (C3.3 "A Reply's and a held Chat's text in the app",
/// §9.5): offline, after a call that came back with no answer, after a refusal, or put back by an Undo, a dropped hold or a
/// refused receipt. `AnswerFlow` keeps it by item id.
public struct SheetDraft: Equatable, Sendable {
    /// The sheet the text belongs to.
    public enum Form: Equatable, Sendable {
        /// A Reply, via `router-text`.
        case reply
        /// A No, then chat, via `no-then-chat`.
        case noThenChat
    }

    public let form: Form
    /// John's text as he left it.
    public var text: String
    /// The `message_id` the text goes under when John sends it again while the item's `display_digest` is
    /// `displayDigest`, so that hera replays a call it took whose answer was lost (C3.1, CC-18). It lives in memory only.
    public var messageId: String
    /// The item's digest when the text was written against it.
    public var displayDigest: String
    /// Why it was not sent, shown under the field: the device's line or the gateway's, as it stands (C11.0); `nil` for none.
    public var line: String?
    /// Whether the draft is a Positron item's, judged from its item every time the flow sees it, so that a draft whose item
    /// turns Positron becomes one (S4): a Positron item's draft lives in memory only and goes when the app leaves the front
    /// (C1.6).
    public var positron: Bool

    public init(form: Form, text: String, messageId: String, displayDigest: String, line: String?, positron: Bool) {
        self.form = form
        self.text = text
        self.messageId = messageId
        self.displayDigest = displayDigest
        self.line = line
        self.positron = positron
    }
}
