import Foundation

/// One block of an item's context when its `context_format` is `markdown` (§6.2). A block's text is its inline Markdown,
/// which the view renders as `MarkdownBlocks.inline(_:)` gives it; the mark that made it the block it is (a heading's `#`, a
/// bullet's `- `, a quote's `>`, the fences) has been taken out of it.
public enum MarkdownBlock: Equatable, Sendable {
    /// Its lines, joined with LF, as they were written.
    case paragraph(String)
    /// `level` is the number of `#`, 1 to 6.
    case heading(level: Int, text: String)
    /// What lies between the fences, verbatim: no line is read as Markdown, and the info string after the opening fence
    /// (the language) is dropped. For the view to set in SF Mono, not to render.
    case code(String)
    /// One item of a list. A numbered one keeps its marker in the text, `1. two`.
    case bullet(String)
    case quote(String)
    case rule
}

/// Splits a Markdown text into its blocks.
///
/// This reads the few blocks the item screen draws (§6.2) and nothing deeper: no nested lists, no tables, no indented code, no
/// setext headings, no links by reference. A line is read for its mark only from its first character, a fence's apart, so an
/// indented bullet is a line of the block above it, and the whitespace it keeps shows as it was written.
public enum MarkdownBlocks {
    /// The blocks of `text`, in order.
    ///
    /// Lines end at LF, which is the only line ending the gateway sends (C0.4), and a last LF ends the last line without
    /// starting another. A line is blank when it holds nothing but spaces and tabs. Each rule below is the first that applies
    /// to a line:
    /// - Inside fenced code every line is code, until the closing fence or the end of the text. A fence is three or more
    ///   backticks or tildes, indented or not, and the opening one's info string may not hold a backtick; the closing fence is
    ///   the same character, at least as many of it, and nothing else. The code is kept verbatim, joined with LF.
    /// - A blank line ends the paragraph, bullet or quote it falls in.
    /// - `#` to `######`, then a space: a heading, the marker and the spaces after it dropped. More than six `#`, or none
    ///   after them, is text.
    /// - Three or more `-`, or three or more `*`, and nothing else but trailing spaces: a rule.
    /// - `- ` or `* ` (the marker and the spaces after it dropped), or digits, `.` and a space (the whole line kept): a bullet.
    /// - `>`, and one space after it if there is one: a quote. Consecutive quote lines are one quote, joined with LF.
    /// - Any other line is text: it joins the paragraph, bullet or quote that is open, as a line after a bullet's first
    ///   does, and else starts a paragraph. The lines of a block are joined with LF.
    ///
    /// A heading, a rule, a fence and a bullet end the block that is open without a blank line, and so does a quote unless
    /// the open block is a quote. No character of the text is dropped other than the marks above, blank lines and the info
    /// string of a fence, and none is changed.
    public static func parse(_ text: String) -> [MarkdownBlock] {
        var lines = text.unicodeScalars.split(separator: "\n", omittingEmptySubsequences: false)
        // What follows the last LF is no line: the split gives an empty one there, and for no text at all.
        if lines.last?.isEmpty == true { lines.removeLast() }
        var parser = Parser()
        for line in lines {
            parser.read(line)
        }
        return parser.finish()
    }

    /// The inline Markdown of a block's text as the item screen renders it: `AttributedString(markdown:options:)` with
    /// `.inlineOnlyPreservingWhitespace`, each link kept only when `opens(_:)` lets it go to the system, and the words of every
    /// other link left as plain text; `nil` when the text cannot be read as Markdown, which then shows as written.
    ///
    /// A context is an agent's last response, which may repeat anything the agent read (§6.2). A link in it to the app's own
    /// scheme, such as `agentinbox://pair?…`, would come back to the app as a link to follow (C7.1) and could start a pairing,
    /// and a link to another app's scheme would act in that app; so neither is a link here (review 1 of Task 33).
    public static func inline(_ text: String) -> AttributedString? {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        guard var attributed = try? AttributedString(markdown: text, options: options) else { return nil }
        let refused = attributed.runs.compactMap { run in run.link.map(opens) == false ? run.range : nil }
        for range in refused {
            attributed[range].link = nil
        }
        return attributed
    }

    /// A folded chat message's Markdown (§7.2) as one run of text, for one `Text` to draw, so that the bound on the lines it
    /// draws holds for the whole of it, where a view of its blocks, a `Text` for each, would bound each block alone (ruling on
    /// Task 34's folded messages, Task 35b): the blocks of `text` in order, each on a line of its own; a paragraph's, a
    /// heading's and a quote's inline Markdown as `inline(_:)` renders it, else as written; a bullet's after `• `; a fenced
    /// block's as written, never read as Markdown; a rule left out.
    public static func folded(_ text: String) -> AttributedString {
        var folded = AttributedString(), first = true
        for block in parse(text) {
            let line: AttributedString
            switch block {
            case .paragraph(let text), .heading(_, let text), .quote(let text):
                line = inline(text) ?? AttributedString(text)
            case .bullet(let text):
                line = AttributedString("• ") + (inline(text) ?? AttributedString(text))
            case .code(let text):
                line = AttributedString(text)
            case .rule:
                continue
            }
            if !first { folded += AttributedString("\n") }
            folded += line
            first = false
        }
        return folded
    }

    /// Whether a link in a context may go to the system to open: an `https` URL, its scheme in either letter case, with a
    /// host, and nothing else.
    public static func opens(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && !(url.host() ?? "").isEmpty
    }
}

/// A line, read as its Unicode scalars: a mark is a code point, and a combining mark after a space does not hide the space.
private typealias Line = Substring.UnicodeScalarView

/// Assembles the blocks from the lines, one at a time.
private struct Parser {
    /// What a line of text adds to.
    private enum Run {
        case paragraph, bullet, quote
    }

    private var blocks: [MarkdownBlock] = []
    /// The paragraph, bullet or quote that goes on until a blank line or another block ends it.
    private var run: (kind: Run, lines: [String])?
    private var code: (fence: Mark.Fence, lines: [String])?

    mutating func read(_ line: Line) {
        if let fence = code?.fence {
            if Mark.closes(fence, line) {
                closeCode()
            } else {
                code?.lines.append(String(line))
            }
        } else if let fence = Mark.opening(line) {
            closeRun()
            code = (fence, [])
        } else if line.allSatisfy(Mark.isSpace) {
            closeRun()
        } else if let (level, text) = Mark.heading(line) {
            closeRun()
            blocks.append(.heading(level: level, text: text))
        } else if Mark.isRule(line) {
            closeRun()
            blocks.append(.rule)
        } else if let text = Mark.bullet(line) {
            closeRun()
            run = (.bullet, [text])
        } else if let text = Mark.quote(line) {
            if run?.kind == .quote {
                run?.lines.append(text)
            } else {
                closeRun()
                run = (.quote, [text])
            }
        } else if run != nil {
            run?.lines.append(String(line))
        } else {
            run = (.paragraph, [String(line)])
        }
    }

    /// The blocks, once every line has been read. A fence left open runs to the end of the text.
    mutating func finish() -> [MarkdownBlock] {
        closeRun()
        closeCode()
        return blocks
    }

    private mutating func closeRun() {
        guard let (kind, lines) = run else { return }
        run = nil
        let text = lines.joined(separator: "\n")
        switch kind {
        case .paragraph: blocks.append(.paragraph(text))
        case .bullet: blocks.append(.bullet(text))
        case .quote: blocks.append(.quote(text))
        }
    }

    private mutating func closeCode() {
        guard let (_, lines) = code else { return }
        code = nil
        blocks.append(.code(lines.joined(separator: "\n")))
    }
}

/// What a line says about itself, read from the line alone.
private enum Mark {
    /// An open fence: its character and how many of it opened it.
    struct Fence {
        let character: Unicode.Scalar
        let length: Int
    }

    static func isSpace(_ scalar: Unicode.Scalar) -> Bool {
        scalar == " " || scalar == "\t"
    }

    private static func isDigit(_ scalar: Unicode.Scalar) -> Bool {
        ("0"..."9").contains(scalar)
    }

    static func heading(_ line: Line) -> (level: Int, text: String)? {
        let hashes = line.prefix(while: { $0 == "#" })
        let rest = line.dropFirst(hashes.count)
        guard (1...6).contains(hashes.count), let next = rest.first, isSpace(next) else { return nil }
        return (hashes.count, String(rest.drop(while: isSpace)))
    }

    static func isRule(_ line: Line) -> Bool {
        guard let mark = line.first, mark == "-" || mark == "*" else { return false }
        let run = line.prefix(while: { $0 == mark })
        return run.count >= 3 && line.dropFirst(run.count).allSatisfy(isSpace)
    }

    /// The text of a bullet line: after `- ` or `* ` and the spaces that follow, or the whole line of a numbered one.
    static func bullet(_ line: Line) -> String? {
        guard let first = line.first else { return nil }
        if first == "-" || first == "*" {
            let rest = line.dropFirst()
            guard let next = rest.first, isSpace(next) else { return nil }
            return String(rest.drop(while: isSpace))
        }
        let digits = line.prefix(while: isDigit)
        let rest = line.dropFirst(digits.count)
        guard !digits.isEmpty, rest.first == ".", let next = rest.dropFirst().first, isSpace(next) else { return nil }
        return String(line)
    }

    /// The text of a quote line: after `>` and one space, if there is one.
    static func quote(_ line: Line) -> String? {
        guard line.first == ">" else { return nil }
        let rest = line.dropFirst()
        return String(rest.first == " " ? rest.dropFirst() : rest)
    }

    /// The fence a line opens: three or more backticks or tildes, indented or not, and for backticks an info string without
    /// one, since three on a line with more text after them are inline code.
    static func opening(_ line: Line) -> Fence? {
        let body = line.drop(while: isSpace)
        guard let character = body.first, character == "`" || character == "~" else { return nil }
        let length = body.prefix(while: { $0 == character }).count
        guard length >= 3 else { return nil }
        if character == "`", body.dropFirst(length).contains("`") { return nil }
        return Fence(character: character, length: length)
    }

    /// Whether a line is the closing fence of `fence`: its character, at least as many of it, and nothing else.
    static func closes(_ fence: Fence, _ line: Line) -> Bool {
        let body = line.drop(while: isSpace)
        let length = body.prefix(while: { $0 == fence.character }).count
        return length >= fence.length && body.dropFirst(length).allSatisfy(isSpace)
    }
}
