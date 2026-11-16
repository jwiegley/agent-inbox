import Foundation

/// The identifiers of C0.5, and the short forms the header line shows.
///
/// Ids appear in URL paths without percent-encoding, so each check accepts exactly the contract's alphabet: lowercase
/// ASCII, no trailing newline, nothing else.
public enum Ids {
    /// A new `answer_id`, `message_id` or `resend_id`. `UUID().uuidString` is uppercase, and the gateway refuses that
    /// spelling, so this is lowercased.
    public static func newUUID() -> String {
        UUID().uuidString.lowercased()
    }

    /// A lowercase version 4 UUID.
    public static func isUUID(_ string: String) -> Bool {
        IdPattern.uuid.matches(string)
    }

    /// An item id of any family in C0.5: `qna:`, `chat:`, `stq:`, `page:`, `ask:`, `menu:` or `pipe:`.
    public static func isItemId(_ string: String) -> Bool {
        IdPattern.itemId.matches(string)
    }

    /// An agent message's id (C2.2): `m-` and a seq, `m-[1-9][0-9]{0,18}`, the one form `shown_message_id` takes besides
    /// `null` (C3.4).
    public static func isAgentMessageId(_ string: String) -> Bool {
        IdPattern.agentMessageId.matches(string)
    }

    /// A notification tag: 16 lowercase hex digits.
    public static func isTag(_ string: String) -> Bool {
        IdPattern.tag.matches(string)
    }

    /// A git commit: 40 lowercase hex digits.
    public static func isCommit(_ string: String) -> Bool {
        IdPattern.commit.matches(string)
    }

    /// The id as the row and the header line show it (§5.2, §6.2): the family's letter and the first six characters
    /// after the colon (`q-2b3b5c`; for `chat:` and `menu:` those come from the session id), a steward question's q-id
    /// (`nix-4`), and a notice's check (`scanner-silent`). An id of a family this build does not know comes back whole.
    public static func shortId(_ itemId: String) -> String {
        guard let colon = itemId.firstIndex(of: ":") else { return itemId }
        let family = itemId[..<colon]
        let rest = itemId[itemId.index(after: colon)...]
        switch family {
        case "qna": return "q-" + rest.prefix(6)
        case "page": return "p-" + rest.prefix(6)
        case "chat": return "c-" + rest.prefix(6)
        case "menu": return "m-" + rest.prefix(6)
        case "ask": return "a-" + rest.prefix(6)
        case "stq":
            // stq:<steward>:<q-id>
            guard let separator = rest.lastIndex(of: ":") else { return itemId }
            return String(rest[rest.index(after: separator)...])
        case "pipe":
            // pipe:<check>:<episode>
            guard let separator = rest.lastIndex(of: ":") else { return itemId }
            return String(rest[..<separator])
        default: return itemId
        }
    }
}

/// One of C0.5's patterns, matched against the whole string. `NSRegularExpression` and not `Regex`: a `Regex` is not
/// `Sendable`, so Swift 6 refuses it as a static constant.
private struct IdPattern {
    private let regex: NSRegularExpression

    /// `\A` and `\z`, not `^` and `$`: `$` also matches before a final line break, and an id that ends in one must not pass.
    init(_ pattern: String) {
        // The patterns are constants; a mistake in one fails every test that touches it.
        regex = try! NSRegularExpression(pattern: "\\A(?:\(pattern))\\z")
    }

    func matches(_ string: String) -> Bool {
        regex.firstMatch(in: string, range: NSRange(location: 0, length: string.utf16.count)) != nil
    }

    // C0.5's table, one row each.
    private static let uuidPattern = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    private static let sessionPattern = "[0-9a-f]{1,32}-[0-9]{1,12}"
    private static let stewardPattern = "[a-z0-9][a-z0-9-]{0,40}-steward"
    private static let questionPattern = "[a-z0-9][a-z0-9-]{0,40}-[1-9][0-9]{0,5}"

    static let uuid = IdPattern(uuidPattern)
    static let agentMessageId = IdPattern("m-[1-9][0-9]{0,18}")
    static let tag = IdPattern("[0-9a-f]{16}")
    static let commit = IdPattern("[0-9a-f]{40}")
    static let itemId = IdPattern([
        "qna:[0-9a-f]{12}",
        "chat:\(sessionPattern)",
        "stq:\(stewardPattern):\(questionPattern)",
        "page:[0-9a-f]{32}",
        "ask:\(uuidPattern)",
        "menu:\(sessionPattern)",
        "pipe:[a-z][a-z0-9-]{0,47}:[1-9][0-9]{0,8}",
    ].joined(separator: "|"))
}
