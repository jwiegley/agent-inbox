import Foundation

/// The text of a Reply and of a No, then chat, judged at the tap as the gateway judges it (C3.3, CC-24, CC-50), so that a
/// text the gateway would refuse is refused on the device with every character kept.
public enum ReplyText {
    /// The most a Reply's or a No, then chat's text holds, in Unicode scalars, as `ChatModel` counts a message's.
    public static let limit = 2000

    /// Why `text` cannot be sent, or `nil` when it can, checked in the gateway's order: nothing but white space and line
    /// breaks, `Nothing to send.`; above 2,000 Unicode scalars, `Too long: at most 2000 characters.`; any line break (LF, VT,
    /// FF, CR, NEL, U+2028, U+2029) or a tab, `One line only: no line break or tab.`
    public static func refusal(_ text: String) -> String? {
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return Lines.nothingToSend }
        if text.unicodeScalars.count > limit { return Lines.replyTooLong }
        if text.unicodeScalars.contains(where: { $0 == "\t" || Character($0).isNewline }) { return Lines.oneLine }
        return nil
    }
}
