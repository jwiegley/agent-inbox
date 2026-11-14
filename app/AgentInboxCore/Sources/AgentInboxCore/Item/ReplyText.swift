import Foundation

/// The text of a Reply and of a No, then chat, judged at the tap as the gateway judges it (C3.3, CC-24, CC-50; the ruling on
/// Task 2's parked one_line, hera's `sanitize.one_line`), so that a text the gateway would refuse is refused on the device
/// with every character kept. The text is sent as John typed it: hera trims it and makes each run of spaces one.
public enum ReplyText {
    /// The most a Reply's or a No, then chat's text holds, in Unicode scalars, as `ChatModel` counts a message's.
    public static let limit = 2000

    /// The most scalars a text may have as typed, before anything is taken out of it (hera's `_RAW_LIMIT`).
    static let rawLimit = 16_000

    /// The code points hera's sanitizer removes, C0.4's forbidden set as `sanitize._FORBIDDEN` prints it: every control but
    /// TAB and LF, every format character of Unicode 16.0 (the bidirectional and zero-width ones and the soft hyphen among
    /// them), and the whole Tags block.
    public static let removed: [ClosedRange<UInt32>] = [
        0x0000...0x0008, 0x000B...0x001F, 0x007F...0x009F, 0x00AD...0x00AD, 0x0600...0x0605, 0x061C...0x061C,
        0x06DD...0x06DD, 0x070F...0x070F, 0x0890...0x0891, 0x08E2...0x08E2, 0x180E...0x180E, 0x200B...0x200F,
        0x202A...0x202E, 0x2060...0x2064, 0x2066...0x206F, 0xFEFF...0xFEFF, 0xFFF9...0xFFFB, 0x110BD...0x110BD,
        0x110CD...0x110CD, 0x13430...0x1343F, 0x1BCA0...0x1BCA3, 0x1D173...0x1D17A, 0xE0000...0xE007F,
    ]

    /// Whether hera's sanitizer removes `scalar` (`removed`).
    public static func isRemoved(_ scalar: Unicode.Scalar) -> Bool {
        removed.contains { $0.contains(scalar.value) }
    }

    /// `text` as hera's `sanitize` leaves it, but for its credential masks: CRLF and CR made LF, then the removed set taken
    /// out. The masks are not modelled, and they change a value's length (hera's `_mask` puts `⟨masked N⟩` in place of the
    /// value, or between its first and last four characters from 16 on), so a text that holds a credential near the limit
    /// may be judged differently at the tap than on hera: hera's refusal then shows, with the same line.
    static func sanitized(_ text: String) -> String {
        var kept = String.UnicodeScalarView()
        var afterCR = false
        for scalar in text.unicodeScalars {
            defer { afterCR = scalar == "\r" }
            if scalar == "\r" {
                kept.append("\n")
            } else if scalar == "\n" && afterCR {
                continue
            } else if !isRemoved(scalar) {
                kept.append(scalar)
            }
        }
        return String(kept)
    }

    /// Why `text` cannot be sent, or `nil` when it can, checked in the gateway's order: more than 16,000 scalars as typed,
    /// `Too long: at most 2000 characters.`; with hera's removed set taken out (`sanitized`), nothing but white space and
    /// line breaks, `Nothing to send.`, and above 2,000 Unicode scalars, `Too long: at most 2000 characters.`; then, as
    /// typed, any control character (Unicode category Cc: LF, CR, TAB, VT, FF, NEL, ESC, DEL and the rest) or U+2028 or
    /// U+2029, `One line only: no line break or tab.`
    public static func refusal(_ text: String) -> String? {
        if text.unicodeScalars.count > rawLimit { return Lines.replyTooLong }
        let clean = sanitized(text)
        if clean.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return Lines.nothingToSend }
        if clean.unicodeScalars.count > limit { return Lines.replyTooLong }
        if text.unicodeScalars.contains(where: breaksTheLine) { return Lines.oneLine }
        return nil
    }

    /// Whether `scalar` makes a text more than one line, as hera's `one_line` reads it: U+2028, U+2029 or a control.
    private static func breaksTheLine(_ scalar: Unicode.Scalar) -> Bool {
        scalar == "\u{2028}" || scalar == "\u{2029}" || scalar.properties.generalCategory == .control
    }

    /// Whether a session's composer would take `text` as a command, as hera's `looks_like_command` reads the text `outbound`
    /// returned, for every tool alike, Claude's, Codex's, Pi's and one hera does not know by name (C3.4): its first
    /// character that is not white space, once hera's removed set is taken out, is `!` or `/` (§7.4).
    public static func looksLikeCommand(_ text: String) -> Bool {
        let first = sanitized(text).unicodeScalars.first { !$0.properties.isWhitespace }
        return first == "!" || first == "/"
    }
}
