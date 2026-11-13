import Foundation

/// A link that opens the app, under its scheme `agentinbox` (§3.3).
public enum DeepLink: Equatable, Sendable {
    /// `agentinbox://item/<tag>`: the item whose `tag` this is, 16 lowercase hex digits (C7.1, C0.5). The app syncs, then
    /// opens the item with that tag, or the stream when no item has it.
    case item(tag: String)
    /// `agentinbox://stream`, a summary's link: the stream (C7.1).
    case stream
    /// `agentinbox://pair?…`, the link the pairing QR code encodes (C6.1), whole; `PairingInvite.parse` reads and checks it.
    case pair(URL)

    /// The link `url` is, or `nil` for any other URL.
    ///
    /// `item` and `stream` follow C7.2's pattern for a notification's link, `^agentinbox://(?:item/[0-9a-f]{16}|stream)$`,
    /// matched against the whole link as written, so a query, a fragment, a trailing slash or another spelling is no link.
    /// Every link that starts `agentinbox://pair?` is a `pair`, so that `PairingInvite.parse` refuses a malformed or expired
    /// code with a line instead of the link being dropped here.
    public static func parse(_ url: URL) -> DeepLink? {
        let link = url.absoluteString
        if link == "agentinbox://stream" { return .stream }
        if link.hasPrefix("agentinbox://pair?") { return .pair(url) }
        if let tag = link.wholeMatch(of: #/agentinbox://item/([0-9a-f]{16})/#)?.1 { return .item(tag: String(tag)) }
        return nil
    }

    /// The pairing link pasted `text` is, as a terminal hands it over, or `nil` when it is none (C6.1): the text with the
    /// whitespace and newlines around it trimmed must be one `agentinbox://pair?` link and nothing else, so that a link broken
    /// by a newline inside it, or a prompt line before it, is no pairing link. It is read with `encodingInvalidCharacters`
    /// off, since a plain `URL(string:)` percent-encodes what it cannot take and would read such text as a link all the same.
    public static func pastedPairingLink(_ text: String) -> URL? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, t.rangeOfCharacter(from: CharacterSet.whitespacesAndNewlines.union(.controlCharacters)) == nil,
              let url = URL(string: t, encodingInvalidCharacters: false), case .pair = parse(url)
        else { return nil }
        return url
    }
}
