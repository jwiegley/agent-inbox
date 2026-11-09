import Foundation

/// The command that attaches a terminal to an agent-deck session, which the pane's Copy puts on the pasteboard for a terminal
/// app (§6.9). The app only builds the text: it never runs it, and the pane view never takes input.
public enum AttachCommand {
    /// `agent-deck session attach {id}` for a session on hera, where John's terminal app runs it, and
    /// `ssh -t {host} agent-deck session attach {id}` for a session on any other host. `host` is the session's `asker.host`
    /// and `sessionId` its agent-deck id (C0.5), both as the gateway sent them.
    ///
    /// An id holds only hex digits and `-` (C0.5), and the fleet's host names only letters, digits, `.`, `_` and `-`, and each
    /// of those stands in the command as it is. A value with anything else comes out in single quotes, so that a space, a quote
    /// or a `;` in it cannot split the line John pastes into a terminal.
    public static func make(host: String, sessionId: String) -> String {
        let attach = "agent-deck session attach \(word(sessionId))"
        return host == "hera" ? attach : "ssh -t \(word(host)) \(attach)"
    }

    /// `text` as one word of a shell command line: itself when it is plain, else in single quotes with each `'` in it closed,
    /// written as `\'` and opened again.
    private static func word(_ text: String) -> String {
        guard !text.isEmpty, text.unicodeScalars.allSatisfy(isPlain) else {
            return "'" + text.replacingOccurrences(of: "'", with: #"'\''"#) + "'"
        }
        return text
    }

    private static func isPlain(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar {
        case "a"..."z", "A"..."Z", "0"..."9", ".", "_", "-": true
        default: false
        }
    }
}
