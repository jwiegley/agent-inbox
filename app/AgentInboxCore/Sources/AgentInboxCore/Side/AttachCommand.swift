import Foundation

/// The command that attaches a terminal to an agent-deck session, which the pane's Copy puts on the pasteboard for a terminal
/// app (§6.9). The app only builds the text: it never runs it, and the pane view never takes input.
public enum AttachCommand {
    /// `agent-deck session attach {id}` for a session on hera, where John's terminal app runs it, and
    /// `ssh -t {host} agent-deck session attach {id}` for a session on any other host. `host` is the session's `asker.host`
    /// and `sessionId` its agent-deck id (C0.5), both as the gateway sent them.
    ///
    /// C0.5 gives an id only hex digits and `-`; the contract gives a host no pattern, and the fleet's own names (`hera`, `clio`,
    /// `andoria-08`) hold only letters, digits, `.`, `_` and `-`. Each of those characters stands in the command as it is. A
    /// value with anything else comes out in single quotes, so that a space, a quote or a `;` in it cannot split the line John
    /// pastes into a terminal.
    ///
    /// Two shells read the line for a host other than hera. John's terminal reads it and hands ssh its words; ssh joins the
    /// words after the host with spaces into one command, which the shell on the host reads again (ssh(1)). The id is therefore
    /// quoted for each of the two: the quoting for the shell on the host sits inside the quoting for John's. The host is quoted
    /// once, because only John's shell reads it: ssh takes it as the destination. A host that begins with `-` follows `--`, so
    /// that ssh takes it for the destination and not for an option; a `-` is among the characters that stand as they are, and
    /// no pattern keeps one out of a host. On hera one shell reads the line, and the id is quoted once.
    public static func make(host: String, sessionId: String) -> String {
        guard host != "hera" else { return "agent-deck session attach \(word(sessionId))" }
        // The first scalar, not `hasPrefix`: a `-` with a combining mark after it is one Character, which `hasPrefix("-")` passes
        // over, though ssh reads the `-`.
        let destination = host.unicodeScalars.first == "-" ? "-- \(word(host))" : word(host)
        return "ssh -t \(destination) agent-deck session attach \(word(word(sessionId)))"
    }

    /// `text` as one word of a shell command line: itself when it is plain, else in single quotes with each `'` in it closed,
    /// written as `\'` and opened again. Each `'` is found by its scalar: a `'` followed by a combining mark makes one Character
    /// with it, which a search by Character and `replacingOccurrences` do not find, and a `'` left as it stands ends the quoting.
    private static func word(_ text: String) -> String {
        if !text.isEmpty, text.unicodeScalars.allSatisfy(isPlain) { return text }
        var quoted = "'"
        for scalar in text.unicodeScalars {
            if scalar == "'" { quoted += #"'\''"# } else { quoted.unicodeScalars.append(scalar) }
        }
        return quoted + "'"
    }

    private static func isPlain(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar {
        case "a"..."z", "A"..."Z", "0"..."9", ".", "_", "-": true
        default: false
        }
    }
}
